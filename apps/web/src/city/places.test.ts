import type { MapName, NameKind } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import { findPlaces, formatHour, timeInIndia } from './places.ts';

const place = (kind: NameKind, name: string, nameHi = ''): MapName => ({
  kind,
  name,
  nameHi,
  at: [0, 0],
  angleDeg: 0,
});
const NAMES = [
  place('road', 'Old Rajpur Road'),
  place('road', 'Rajpur Road'),
  place('road', 'Rajpur Road'),
  place('suburb', 'Rajpur', 'राजपुर'),
  place('hospital', 'Dr. Mehta Hospital'),
];
const found = (query: string) => findPlaces(NAMES, query).map(({ name }) => name);

describe('finding a place', () => {
  it('puts the closest name first and lists a road once', () => {
    expect(found('rajpur')).toEqual(['Rajpur', 'Rajpur Road', 'Old Rajpur Road']);
  });
  it('puts places before roads, also while the name is still being typed', () => {
    const names = [place('road', 'Rajpur Road'), place('village', 'Rajpur')];
    expect(findPlaces(names, 'rajp').map(({ name }) => name)).toEqual(['Rajpur', 'Rajpur Road']);
  });
  it('ignores capitals, dots and spaces, and reads Hindi', () => {
    expect(found('  DR mehta')).toEqual(['Dr. Mehta Hospital']);
    expect(found('राज')).toEqual(['Rajpur']);
  });
  it('finds nothing for nothing', () => {
    expect(found('')).toEqual([]);
    expect(found('...')).toEqual([]);
    expect(found('Connaught')).toEqual([]);
  });
});

describe('time', () => {
  it('is Indian time, also around midnight at new year', () => {
    expect(timeInIndia(new Date('2026-12-31T19:00:00Z'))).toEqual({ dayOfYear: 1, hour: 0.5 });
    expect(timeInIndia(new Date('2026-02-01T06:30:00Z'))).toEqual({ dayOfYear: 32, hour: 12 });
  });
  it('is written for people', () => {
    expect(formatHour(18.75, 'en')).toMatch(/6:45\s?pm/i);
    expect(formatHour(24, 'en')).toMatch(/12:00\s?am/i);
  });
});
