import { describe, expect, it } from 'vitest';
import { nextDeparture } from '../src/schedule.ts';

const IST = 'Asia/Kolkata';
const WEEKDAYS = [1, 2, 3, 4, 5];
const next = (now: string, departures: Parameters<typeof nextDeparture>[0], zone = IST) =>
  nextDeparture(departures, new Date(now), zone)?.toISOString() ?? null;

describe('nextDeparture', () => {
  const morning = { weekdays: WEEKDAYS, localTime: '07:30' };

  it('finds a bus later today', () => {
    // Friday 1 January 2027, 06:00 in India.
    expect(next('2027-01-01T00:30:00Z', [morning])).toBe('2027-01-01T02:00:00.000Z');
  });

  it('skips the weekend once Friday’s bus has left', () => {
    expect(next('2027-01-01T02:00:00Z', [morning])).toBe('2027-01-04T02:00:00.000Z');
  });

  it('uses the date in India, where it is already Friday while UTC says Thursday', () => {
    const friday = { weekdays: [5], localTime: '00:10' };
    // 00:05 on Friday in India is 18:35 on Thursday in UTC.
    expect(next('2026-12-31T18:35:00Z', [friday])).toBe('2026-12-31T18:40:00.000Z');
    // 23:55 on Thursday in India: the bus leaves in 15 minutes.
    expect(next('2026-12-31T18:25:00Z', [friday])).toBe('2026-12-31T18:40:00.000Z');
    // 00:15 on Friday: the next one is a week away.
    expect(next('2026-12-31T18:45:00Z', [friday])).toBe('2027-01-07T18:40:00.000Z');
  });

  it('picks the earliest of several departures, in any order', () => {
    const evening = { weekdays: WEEKDAYS, localTime: '16:00' };
    expect(next('2027-01-01T03:00:00Z', [evening, morning])).toBe('2027-01-01T10:30:00.000Z');
  });

  it('gives nothing for a route without departures', () => {
    expect(next('2027-01-01T00:00:00Z', [])).toBeNull();
  });

  it('keeps the local time where clocks change for summer', () => {
    // London moves from UTC to UTC+1 on 28 March 2027.
    const daily = { weekdays: [1, 2, 3, 4, 5, 6, 7], localTime: '08:00' };
    expect(next('2027-03-27T09:00:00Z', [daily], 'Europe/London')).toBe('2027-03-28T07:00:00.000Z');
  });
});
