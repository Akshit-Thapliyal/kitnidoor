import { expect, it } from 'vitest';
import { widthFor } from './places.ts';

it('writes "door" wider for a longer way, within what the letters allow', () => {
  expect(widthFor(300)).toBe(75);
  expect(widthFor(200_000)).toBe(125);
  const widths = [2000, 4000, 8000, 16_000, 32_000].map(widthFor);
  expect(widths).toEqual(widths.toSorted((a, b) => a - b));
  // Each time twice as far adds the same width.
  expect(widths[1]! - widths[0]!).toBeCloseTo(widths[4]! - widths[3]!, -0.5);
});
