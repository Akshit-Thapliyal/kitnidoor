import { expect, it } from 'vitest';
import { freshnessOf } from '../src/index.ts';

it.each([
  [0, 'live'],
  [60, 'live'],
  [61, 'stale'],
  [180, 'stale'],
  [181, 'lost'],
])('a position %i seconds old is %s', (ageS, expected) => {
  expect(freshnessOf(ageS)).toBe(expected);
});
