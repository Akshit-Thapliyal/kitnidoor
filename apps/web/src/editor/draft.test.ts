import type { RouteDraft } from '@kitnidoor/shared';
import { describe, expect, it } from 'vitest';
import { moveItem, parseLatLng, suggestTimes } from './draft.ts';

describe('parseLatLng', () => {
  it('reads latitude first, the way Google Maps copies a place', () => {
    expect(parseLatLng('30.3675, 78.0300')).toEqual([78.03, 30.3675]);
    expect(parseLatLng(' 30.3675 78.03 ')).toEqual([78.03, 30.3675]);
    expect(parseLatLng('-33.9,18.4')).toEqual([18.4, -33.9]);
  });
  it.each(['', '30.3', 'Clock Tower', '99, 77', '30.3, 200', '30.3, 78.0, 3'])(
    'refuses "%s"',
    (text) => expect(parseLatLng(text)).toBeNull(),
  );
});

it('moves an item up or down', () => {
  expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
});

describe('suggestTimes', () => {
  const stop = (lng: number) => ({
    name: 'Stop',
    location: [lng, 30.3] as [number, number],
    plannedOffsetS: null,
  });
  const draft = (stops: RouteDraft['stops']): RouteDraft => ({
    name: 'Route',
    code: 'R',
    color: '#0b6e4f',
    path: [
      [78.0, 30.3],
      [78.04, 30.3],
    ],
    stops,
    departures: [],
  });

  it('assumes 18 km/h and half a minute at each stop', () => {
    // 0.02 degrees is 1956 m here: 6.5 minutes of driving, and then the wait.
    const times = suggestTimes(draft([stop(78.0), stop(78.02), stop(78.04)]));
    expect(times?.map((entry) => entry.plannedOffsetS)).toEqual([0, 7 * 60, 14 * 60]);
  });
  it('never gives two stops the same minute', () => {
    const times = suggestTimes(draft([stop(78.0), stop(78.0002), stop(78.0004)]));
    expect(times?.map((entry) => entry.plannedOffsetS)).toEqual([0, 60, 120]);
  });
  it('gives nothing while the stops do not fit the line', () => {
    expect(suggestTimes(draft([stop(78.02), stop(78.0)]))).toBeNull();
    expect(suggestTimes(draft([stop(78.0)]))).toBeNull();
  });
});
