import { describe, expect, it } from 'vitest';
import { measureLine, type Position } from '../src/line.ts';
import { advanceTrip, newTrip, type Fix, type StopEvent, type TripProgress } from '../src/track.ts';
import { at } from './at.ts';

/** 3 km to the east, with stops at the start, the middle and the end. */
const straight = measureLine([at(0), at(3000)]);
const STOPS = [0, 1500, 3000];

const fix = (seconds: number, location: Position, accuracyM = 5): Fix => ({
  location,
  accuracyM,
  atMs: seconds * 1000,
});

function drive(fixes: Fix[], line = straight, stops = STOPS, start: TripProgress = newTrip()) {
  let progress = start;
  const events: StopEvent[] = [];
  const rejected: (string | null)[] = [];
  const distances: (number | null)[] = [];
  for (const next of fixes) {
    const result = advanceTrip(line, stops, progress, next);
    progress = result.progress;
    events.push(...result.events);
    rejected.push(result.rejected);
    distances.push(progress.distanceM === null ? null : Math.round(progress.distanceM));
  }
  return { progress, events, rejected, distances };
}
const summary = (events: StopEvent[]) =>
  events.map(({ stopIndex, kind, atMs }) => `${stopIndex} ${kind} ${Math.round(atMs / 1000)}`);

describe('a straight route', () => {
  it('records each arrival and departure once, at the time in between two points', () => {
    // 10 metres each second, one point each 10 seconds.
    const fixes = Array.from({ length: 31 }, (_, step) => fix(step * 10, at(step * 100, 4)));
    const { events, distances } = drive(fixes);
    expect(distances.at(-1)).toBe(3000);
    expect(summary(events)).toEqual([
      '0 arrived 0',
      '0 departed 3',
      '1 arrived 148',
      '1 departed 153',
      '2 arrived 298',
    ]);
  });

  it('gives a stop one arrival, however long the bus stands there', () => {
    const waiting = [0, 8, -6, 3, -10, 5].map((drift, step) =>
      fix(130 + step * 10, at(1500 + drift)),
    );
    const { events } = drive([fix(0, at(1000)), ...waiting, fix(200, at(1700))]);
    expect(events.map(({ stopIndex, kind }) => `${stopIndex} ${kind}`)).toEqual([
      '1 arrived',
      '1 departed',
    ]);
  });

  it('starts in the middle without inventing the stops before', () => {
    expect(drive([fix(0, at(1900)), fix(10, at(2000))]).events).toEqual([]);
  });

  it('still records a stop that was passed between two far points, with the gap', () => {
    const { events } = drive([fix(0, at(1000)), fix(120, at(2000))]);
    expect(summary(events)).toEqual(['1 arrived 57', '1 departed 63']);
    expect(events[0]?.gapMs).toBe(120_000);
  });

  it('continues in the same way from stored progress', () => {
    const fixes = Array.from({ length: 31 }, (_, step) => fix(step * 10, at(step * 100)));
    const first = drive(fixes.slice(0, 15));
    const stored = JSON.parse(JSON.stringify(first.progress)) as TripProgress;
    const second = drive(fixes.slice(15), straight, STOPS, stored);
    expect([...first.events, ...second.events]).toEqual(drive(fixes).events);
  });
});

describe('bad points', () => {
  it('ignores a jump and carries on', () => {
    const { rejected, distances } = drive([
      fix(0, at(100)),
      fix(10, at(2800)),
      fix(20, at(300)),
      fix(30, at(400)),
    ]);
    expect(rejected).toEqual([null, 'jump', null, null]);
    expect(distances).toEqual([100, 100, 300, 400]);
  });

  it('believes a new place once a second point agrees, if the first was the wrong one', () => {
    const { rejected, distances } = drive([
      fix(0, at(20_000, 20_000)),
      fix(10, at(500)),
      fix(20, at(600)),
      fix(30, at(700)),
    ]);
    expect(rejected).toEqual([null, 'jump', null, null]);
    expect(distances).toEqual([null, null, 600, 700]);
  });

  it('ignores inexact, late and repeated points', () => {
    const { rejected } = drive([
      fix(10, at(100)),
      fix(20, at(200), 500),
      fix(5, at(50)),
      fix(10, at(100)),
    ]);
    expect(rejected).toEqual([null, 'low_accuracy', 'too_old', 'too_old']);
  });

  it('never moves the bus back', () => {
    const { distances } = drive([fix(0, at(1000)), fix(10, at(970)), fix(20, at(1010))]);
    expect(distances).toEqual([1000, 1000, 1010]);
  });
});

describe('leaving the route', () => {
  it('keeps the last place and remembers since when, until the bus is back', () => {
    const away = drive([fix(0, at(1000)), fix(20, at(1100, 200)), fix(40, at(1300, 200))]);
    expect(away.progress.offRouteSinceMs).toBe(20_000);
    expect(away.progress.distanceM).toBeCloseTo(1000, 0);
    const back = drive([fix(60, at(1600))], straight, STOPS, away.progress);
    expect(back.progress.offRouteSinceMs).toBeNull();
    expect(back.progress.distanceM).toBeCloseTo(1600, 0);
    // The stop at 1500 m was driven around, but the times on both sides still place it.
    expect(back.events.map((event) => event.stopIndex)).toEqual([1, 1]);
  });

  it('allows 100 m, because drawn lines and GPS are both inexact', () => {
    const { progress } = drive([fix(0, at(1000)), fix(20, at(1100, 90))]);
    expect(progress.offRouteSinceMs).toBeNull();
    expect(progress.distanceM).toBeCloseTo(1100, 0);
    expect(drive([fix(0, at(1000, 110))]).progress.offRouteSinceMs).toBe(0);
  });

  it('starts again when the driver goes back to the beginning', () => {
    const fixes = [fix(0, at(2500)), ...[1, 2, 3, 4, 5, 6].map((n) => fix(n * 100, at(n * 20)))];
    const { distances } = drive(fixes);
    expect(distances).toEqual([2500, 2500, 2500, 2500, 2500, 100, 120]);
  });
});

describe('roads that are used twice', () => {
  /** 1 km out, and back along the same road. */
  const there = measureLine([at(0), at(1000), at(0)]);

  it('knows the way out from the way back', () => {
    const metres = [0, 200, 400, 600, 800, 990, 850, 650, 450, 250, 0];
    const { distances, events } = drive(
      metres.map((east, step) => fix(step * 20, at(east))),
      there,
      [0, 1000, 2000],
    );
    expect(distances).toEqual([0, 200, 400, 600, 800, 990, 1150, 1350, 1550, 1750, 2000]);
    expect(events.filter((event) => event.kind === 'arrived').map((e) => e.stopIndex)).toEqual([
      0, 1, 2,
    ]);
  });

  it('finds the way back when a trip starts on it', () => {
    const outAndBack = measureLine([at(0), at(5000), at(0)]);
    // From 6 km to 9.5 km along the route, which is from 4 km back to 0.5 km on the map.
    const fixes = Array.from({ length: 71 }, (_, step) => fix(step * 5, at(4000 - step * 50)));
    const { distances } = drive(fixes, outAndBack, [0, 5000, 10_000]);
    expect(distances.slice(10).every((distance) => (distance ?? 0) > 6000)).toBe(true);
    expect(distances.at(-1)).toBeGreaterThan(9450);
  });

  it('starts a loop at its beginning, not at its end', () => {
    const loop = measureLine([at(0), at(500), at(500, 500), at(0, 500), at(0)]);
    const { distances } = drive(
      [fix(0, at(0, 2)), fix(20, at(200)), fix(60, at(500, 100))],
      loop,
      [0, 1000, 2000],
    );
    expect(distances).toEqual([0, 200, 600]);
  });
});
