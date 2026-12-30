import { describe, expect, it } from 'vitest';
import {
  expectTimes,
  learnHistory,
  median,
  paceOf,
  predictFromTimes,
  timeBucket,
  type PastTrip,
} from '../src/learn.ts';

/** Three stops 1 km apart. 600 s for 2 km gives 3.33 m/s, so 300 s for each piece. */
const stops = [
  { distanceM: 0, plannedOffsetS: 0 },
  { distanceM: 1000, plannedOffsetS: 300 },
  { distanceM: 2000, plannedOffsetS: 600 },
];
const NOW = { bucket: 'weekday-morning', hour: 9, roads: null, stops };
/** A trip that needs these times on the road, and 20 s at the middle stop. */
const trip = (firstS: number, secondS: number, bucket = NOW.bucket): PastTrip => ({
  bucket,
  times: [
    { arrivedMs: null, departedMs: 0 },
    { arrivedMs: firstS * 1000, departedMs: (firstS + 20) * 1000 },
    { arrivedMs: (firstS + 20 + secondS) * 1000, departedMs: null },
  ],
});
const history = (trips: PastTrip[]) => learnHistory(trips, 3);
const idle = { measuredAgoS: 0, waitS: 0, pace: 1 };

it('takes the middle value, which one breakdown cannot move', () => {
  expect(median([])).toBeNull();
  expect(median([5])).toBe(5);
  expect(median([1, 3])).toBe(2);
  expect(median([100, 90, 5000])).toBe(100);
});

it('sorts times into the local part of the day', () => {
  // 03:00 UTC on Friday is 8:30 am in Delhi.
  expect(timeBucket(new Date('2027-01-01T03:00:00Z'), 'Asia/Kolkata')).toBe('weekday-morning');
  expect(timeBucket(new Date('2027-01-02T12:00:00Z'), 'Asia/Kolkata')).toBe('weekend-evening');
  expect(timeBucket(new Date('2027-01-02T19:00:00Z'), 'Asia/Kolkata')).toBe('weekend-night');
});

describe('expected times', () => {
  it('are distance only without history', () => {
    const expected = expectTimes({ ...NOW, history: null });
    expect(expected.travelS).toEqual([300, 300]);
    expect(expected.dwellS).toEqual([0, 0, 0]);
    expect(expected.basis).toBe('distance');
  });

  it('move only a little for one trip and nearly all the way for many', () => {
    const one = expectTimes({ ...NOW, history: history([trip(120, 300)]) });
    // First all trips: 1/6 of 120 + 5/6 of 300 = 270. Then the bucket: 1/6 of 120 + 5/6 of 270.
    expect(one.travelS[0]).toBeCloseTo(245, 6);
    const many = expectTimes({
      ...NOW,
      history: history(Array.from({ length: 100 }, () => trip(120, 300))),
    });
    expect(many.travelS[0]).toBeGreaterThan(120);
    expect(many.travelS[0]).toBeLessThan(122);
    expect(many.dwellS[1]).toBeCloseTo(20, 0);
  });

  it('learn rush hour apart from other times', () => {
    const past = Array.from({ length: 40 }, (_, index) =>
      index % 2 ? trip(400, 300) : trip(100, 300, 'weekend-night'),
    );
    const morning = expectTimes({ ...NOW, history: history(past) });
    const night = expectTimes({ ...NOW, bucket: 'weekend-night', history: history(past) });
    expect(morning.travelS[0]).toBeGreaterThan(350);
    expect(night.travelS[0]).toBeLessThan(160);
  });

  it('skip pieces with an unknown time, and times that run backwards', () => {
    const broken = trip(120, 300);
    const times = [{ arrivedMs: null, departedMs: null }, ...broken.times.slice(1)];
    expect(history([{ ...broken, times }]).travel[0]?.all).toEqual([]);
    expect(history([trip(-50, 300)]).travel[0]?.all).toEqual([]);
  });

  it('count only trips that taught something, and leave out waiting for the start', () => {
    const [first, second] = trip(120, 300).times;
    const early = { bucket: NOW.bucket, times: [{ arrivedMs: -600_000, departedMs: 0 }] };
    expect(history([early]).tripCount).toBe(0);
    expect(first && second && history([{ ...early, times: [first, second] }]).tripCount).toBe(1);
    expect(expectTimes({ ...NOW, history: history([early]) }).dwellS[0]).toBe(0);
  });

  it('use borrowed roads only if they cover enough of the route', () => {
    const segments = [Array.from({ length: 24 }, () => 10), Array.from({ length: 24 }, () => null)];
    const enough = expectTimes({ ...NOW, history: null, roads: { coverage: 0.5, segments } });
    expect(enough).toMatchObject({ basis: 'roads', travelS: [100, 300] });
    const little = expectTimes({ ...NOW, history: null, roads: { coverage: 0.4, segments } });
    expect(little).toMatchObject({ basis: 'distance', travelS: [300, 300] });
  });
});

describe('the pace of this trip', () => {
  const expected = expectTimes({ ...NOW, history: null });

  it('compares the last pieces of road with what was expected', () => {
    expect(paceOf(expected, [])).toBe(1);
    expect(paceOf(expected, trip(360, 0).times.slice(0, 2))).toBeCloseTo(1.2, 6);
    expect(paceOf(expected, trip(360, 240).times)).toBeCloseTo(1, 6);
  });

  it('is limited, so one long red light does not ruin the prediction', () => {
    expect(paceOf(expected, trip(3000, 0).times.slice(0, 2))).toBe(1.8);
    expect(paceOf(expected, trip(10, 0).times.slice(0, 2))).toBe(0.6);
  });
});

describe('predictions from times', () => {
  const expected = { travelS: [200, 400], dwellS: [0, 30, 0], basis: 'distance' as const };

  it('add the rest of this piece, the stop and the next piece', () => {
    const result = predictFromTimes(stops, expected, { ...idle, distanceM: 500 });
    expect(result.map(({ stopIndex, etaS }) => [stopIndex, etaS])).toEqual([
      [1, 100],
      [2, 530],
    ]);
  });

  it('let the pace fade with distance', () => {
    const slow = predictFromTimes(stops, expected, { ...idle, distanceM: 0, pace: 1.5 });
    expect(slow[1]?.etaS).toBe(300);
    // After 330 s the extra half has faded to exp(-330 / 900) of it: 400 * (1 + 0.5 * 0.693).
    expect(slow[2]?.etaS).toBe(330 + Math.round(400 * (1 + 0.5 * Math.exp(-330 / 900))));
  });

  it('take off the time since the last point, and wait for a planned start', () => {
    const moving = predictFromTimes(stops, expected, { ...idle, distanceM: 500, measuredAgoS: 40 });
    expect(moving[0]?.etaS).toBe(60);
    const waiting = { ...idle, distanceM: 0, measuredAgoS: 40, waitS: 120 };
    expect(predictFromTimes(stops, expected, waiting)[1]?.etaS).toBe(320);
  });
});
