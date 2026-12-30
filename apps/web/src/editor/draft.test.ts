import type { RouteDraft } from '@kitnidoor/shared';
import { describe, expect, it } from 'vitest';
import { moveItem, parseLatLng, suggestTimes } from './draft.ts';

describe('parseLatLng', () => {
  it('reads latitude first, the way Google Maps copies a place', () => {
    expect(parseLatLng('28.6675, 77.2300')).toEqual([77.23, 28.6675]);
    expect(parseLatLng(' 28.6675 77.23 ')).toEqual([77.23, 28.6675]);
    expect(parseLatLng('-33.9,18.4')).toEqual([18.4, -33.9]);
  });
  it.each(['', '28.6', 'Kashmere Gate', '99, 77', '28.6, 200', '28.6, 77.2, 3'])(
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
    location: [lng, 28.6] as [number, number],
    plannedOffsetS: null,
  });
  const draft = (stops: RouteDraft['stops']): RouteDraft => ({
    name: 'Route',
    code: 'R',
    color: '#0b6e4f',
    path: [
      [77.2, 28.6],
      [77.24, 28.6],
    ],
    stops,
    departures: [],
  });

  it('assumes 18 km/h and half a minute at each stop', () => {
    // 0.02 degrees is 1956 m here: 6.5 minutes of driving, and then the wait.
    const times = suggestTimes(draft([stop(77.2), stop(77.22), stop(77.24)]));
    expect(times?.map((entry) => entry.plannedOffsetS)).toEqual([0, 7 * 60, 14 * 60]);
  });
  it('never gives two stops the same minute', () => {
    const times = suggestTimes(draft([stop(77.2), stop(77.2002), stop(77.2004)]));
    expect(times?.map((entry) => entry.plannedOffsetS)).toEqual([0, 60, 120]);
  });
  it('gives nothing while the stops do not fit the line', () => {
    expect(suggestTimes(draft([stop(77.22), stop(77.2)]))).toBeNull();
    expect(suggestTimes(draft([stop(77.2)]))).toBeNull();
  });
});
