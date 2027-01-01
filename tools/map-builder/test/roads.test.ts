import { ALLOWS } from '@kitnidoor/routing';
import { describe, expect, it } from 'vitest';
import { largestPart } from '../src/parts.ts';
import { allowsOf, climbOf, housesAround } from '../src/roads.ts';

const { wheelsForward, wheelsBackward, foot, roundabout } = ALLOWS;

describe('roads from OpenStreetMap', () => {
  it('reads one-way streets, roundabouts and closed roads', () => {
    expect(allowsOf('residential', {})).toBe(wheelsForward + wheelsBackward + foot);
    expect(allowsOf('residential', { oneway: 'yes' })).toBe(wheelsForward + foot);
    expect(allowsOf('residential', { oneway: '-1' })).toBe(wheelsBackward + foot);
    expect(allowsOf('primary', { junction: 'roundabout' })).toBe(wheelsForward + foot + roundabout);
    expect(allowsOf('service', { access: 'private' })).toBe(foot);
    expect(allowsOf('steps', {})).toBe(foot);
    expect(allowsOf('motorway', {})).toBe(wheelsForward);
  });
  it('counts a steady climb once and ignores uneven ground', () => {
    const line = Array.from({ length: 101 }, (_, at) => [at * 20, 0] as const);
    const bumpy = climbOf(line, (x) => x / 20 + ((x / 20) % 2));
    expect(bumpy.climbM).toBeGreaterThan(98);
    expect(bumpy.climbM).toBeLessThan(115);
    expect(bumpy.dropM).toBeLessThan(8);
  });
  it('knows town from country', () => {
    const houses = Array.from({ length: 1000 }, (_, at) => [(at % 25) * 10, at / 25] as const);
    const townAt = housesAround(houses);
    expect(townAt([100, 10])).toBe(15);
    expect(townAt([5000, 5000])).toBe(0);
  });
});

describe('largestPart', () => {
  it('leaves out places that cannot be left again', () => {
    const part = largestPart([
      [1, 2],
      [2, 3],
      [3, 1],
      [3, 4],
      [5, 6],
      [6, 5],
    ]);
    expect([...part].sort()).toEqual([1, 2, 3]);
  });
  it('manages a very long road', () => {
    const links = Array.from({ length: 50_000 }, (_, at): [number, number][] => [
      [at, at + 1],
      [at + 1, at],
    ]).flat();
    expect(largestPart(links).size).toBe(50_001);
  });
});
