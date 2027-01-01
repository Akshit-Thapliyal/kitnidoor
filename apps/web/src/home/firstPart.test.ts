import { expect, it } from 'vitest';
import { firstPart } from './firstPart.ts';

const line = [
  [0, 0],
  [10, 0],
  [10, 30],
] as const satisfies [number, number][];

it('cuts a line by length and not by corners', () => {
  expect(firstPart(line, 0)).toEqual([[0, 0]]);
  expect(firstPart(line, 0.5)).toEqual([
    [0, 0],
    [10, 0],
    [10, 10],
  ]);
  expect(firstPart(line, 1)).toEqual(line);
});

it('does not fall over a point that comes twice', () => {
  expect(
    firstPart(
      [
        [1, 1],
        [1, 1],
      ],
      1,
    ),
  ).toEqual([[1, 1]]);
});
