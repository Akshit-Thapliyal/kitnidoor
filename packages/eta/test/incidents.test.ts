import { describe, expect, it } from 'vitest';
import { judgeIncidents, type IncidentKind, type TripState } from '../src/incidents.ts';
import { measureLine } from '../src/line.ts';
import { advanceTrip, newTrip } from '../src/track.ts';
import { at } from './at.ts';

const line = measureLine([at(0), at(5000)]);
const STOPS = [0, 2500, 5000];

/** Replays a drive, one point every 10 seconds, and lists every change with its second. */
function replay(
  drive: (second: number) => { metres: number; northM?: number } | null,
  untilS: number,
  lateS: (second: number) => number | null = () => null,
) {
  let progress = newTrip();
  const open = new Set<IncidentKind>();
  const changes: string[] = [];
  for (let second = 0; second <= untilS; second += 10) {
    const place = drive(second);
    if (place) {
      const location = at(place.metres, place.northM ?? 0);
      progress = advanceTrip(line, STOPS, progress, {
        location,
        accuracyM: 8,
        atMs: second * 1000,
      }).progress;
    }
    const state: TripState = {
      silentS: second - (progress.lastFix?.atMs ?? 0) / 1000,
      progress,
      firstStopM: 0,
      lastStopM: 5000,
      lateS: lateS(second),
    };
    const { opened, closed } = judgeIncidents(open, state);
    for (const kind of opened) open.add(kind);
    for (const kind of closed) open.delete(kind);
    changes.push(
      ...opened.map((kind) => `${second} +${kind}`),
      ...closed.map((kind) => `${second} -${kind}`),
    );
  }
  return changes;
}

describe('a replayed trip', () => {
  it('has no incident while it drives normally', () => {
    expect(replay((second) => ({ metres: second * 8 }), 600)).toEqual([]);
  });

  it('is stalled after 4 minutes on the road, and not any more once it moves', () => {
    // Drives 1000 m, stands for 5 minutes with GPS noise of 10 m, then goes on.
    const drive = (second: number) => {
      if (second <= 100) return { metres: second * 10 };
      if (second <= 400) return { metres: 1000 + (second % 20) / 2 };
      return { metres: 1000 + (second - 400) * 10 };
    };
    expect(replay(drive, 500)).toEqual(['340 +stalled', '410 -stalled']);
  });

  it('may wait at the first and the last stop', () => {
    expect(replay(() => ({ metres: 20 }), 900)).toEqual([]);
    expect(replay((second) => ({ metres: Math.min(4990, second * 10) }), 1200)).toEqual([]);
  });

  it('is off route after a minute, and is not called stalled as well', () => {
    const drive = (second: number) => ({
      metres: 1000 + second * 5,
      northM: second >= 100 && second < 500 ? 200 : 0,
    });
    expect(replay(drive, 600)).toEqual(['160 +off_route', '500 -off_route']);
  });

  it('is silent after 2 minutes without a point, and keeps what was known before', () => {
    const drive = (second: number) =>
      second > 100 && second < 400 ? null : { metres: second * 5 };
    expect(replay(drive, 500, () => 400)).toEqual(['0 +late', '220 +silent', '400 -silent']);
  });

  it('does not flap when it hovers around the limit for being late', () => {
    const hovering = (second: number) => (second % 20 ? 290 : 310);
    expect(replay((second) => ({ metres: second * 5 }), 600, hovering)).toEqual(['0 +late']);
    const recovering = (second: number) => 310 - second / 2;
    const changes = replay((second) => ({ metres: second * 5 }), 600, recovering);
    expect(changes).toEqual(['0 +late', '270 -late']);
  });
});
