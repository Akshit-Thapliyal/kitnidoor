import { costsFor } from '@kitnidoor/routing';
import { describe, expect, it } from 'vitest';
import { learnTraffic, paceFromText, paceToText } from '../src/index.ts';
import { main, net, rideOver } from './rides.ts';

const costs = costsFor(net, 'car');
const at = (hour: number, slower: number, kind: 'bus' | 'vikram' = 'bus') =>
  rideOver(main(0, 8), { startS: hour * 3600 + 900, kind }, [], slower);
const many = (count: number, hour: number, slower: number, kind?: 'bus' | 'vikram') =>
  Array.from({ length: count }, () => at(hour, slower, kind));
const paceOf = (rides: Parameters<typeof learnTraffic>[2], way = main(3, 4)[0]) =>
  learnTraffic(net, costs, rides).find((pace) => pace.way === way);

describe('usual traffic', () => {
  it('says nothing about a road before three different rides used it', () => {
    expect(learnTraffic(net, costs, [])).toEqual([]);
    expect(learnTraffic(net, costs, many(2, 9, 2))).toEqual([]);
    const twice = [at(9, 1), at(9, 1), rideOver(main(8, 12), { startS: 9 * 3600 })];
    expect(learnTraffic(net, costs, twice)).toEqual([]);
  });

  it('learns the slow hour of a road, and leaves hours without rides open', () => {
    const pace = paceOf([...many(12, 9, 2), ...many(12, 14, 1)])!;
    expect(pace.byHour[9]! / pace.byHour[14]!).toBeGreaterThan(1.6);
    expect(pace.byHour[9]! / pace.byHour[14]!).toBeLessThan(2.05);
    expect(pace.calm).toBeLessThanOrEqual(pace.byHour[14]!);
    expect(pace.byHour[3]).toBeNull();
  });

  it('does not take one slow ride for a slow hour', () => {
    const pace = paceOf([...many(12, 14, 1), ...many(2, 9, 1), at(9, 3)])!;
    expect(pace.byHour[9]! / pace.byHour[14]!).toBeLessThan(1.45);
  });

  it('does not call an hour slow because more slow vehicles were recorded in it', () => {
    const rides = [...many(10, 9, 1.6, 'vikram'), ...many(10, 14, 1.6, 'vikram')];
    const pace = paceOf([...rides, ...many(10, 14, 1), ...many(10, 9, 1)].slice(0, 32))!;
    expect(pace.byHour[9]! / pace.byHour[14]!).toBeLessThan(1.1);
  });

  it('survives the way to the phone as 25 signs', () => {
    const byHour = Array.from({ length: 24 }, (_, hour) => (hour < 6 ? null : 0.8 + hour / 12));
    const text = paceToText({ way: 7, calm: 0.9, byHour });
    expect(text).toHaveLength(25);
    const back = paceFromText(7, text);
    expect(back.byHour[2]).toBeNull();
    for (const [hour, pace] of byHour.entries()) {
      if (pace !== null) expect(Math.abs(back.byHour[hour]! / pace - 1)).toBeLessThan(0.031);
    }
  });
});
