import type { Point } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import { undoFloatPredictor } from '../src/heights.ts';
import { blur, paintArea } from '../src/paint.ts';

const picture = (size: number) => ({ size, pixels: new Uint8Array(size * size * 4) });
const square = (from: number, to: number): Point[] => [
  [from, from],
  [to, from],
  [to, to],
  [from, to],
  [from, from],
];

describe('painting the ground', () => {
  it('paints the right share of pixels at the edge, and only its own colour', () => {
    const paper = picture(6);
    paintArea(paper, 1, [square(1, 3.5)]);
    const at = (column: number, row: number) => paper.pixels[(row * 6 + column) * 4 + 1];
    expect(at(1, 1)).toBe(255);
    expect(at(3, 1)).toBe(128);
    expect(at(3, 3)).toBe(64);
    expect(at(4, 1)).toBe(0);
    expect(paper.pixels.filter((_, index) => index % 4 !== 1).every((value) => value === 0)).toBe(
      true,
    );
  });

  it('leaves holes open, whichever way round they were drawn', () => {
    for (const hole of [square(2, 4), square(2, 4).reverse()]) {
      const paper = picture(6);
      paintArea(paper, 0, [square(0, 6), hole]);
      expect(paper.pixels[(3 * 6 + 3) * 4]).toBe(0);
      expect(paper.pixels[(1 * 6 + 1) * 4]).toBe(255);
    }
  });

  it('ignores the part of a shape outside the picture', () => {
    const paper = picture(4);
    paintArea(paper, 0, [square(-50, 50)]);
    expect(paper.pixels.filter((value) => value === 255)).toHaveLength(16);
  });
});

it('spreads a point without losing any of it', () => {
  const values = new Float32Array(41 * 41);
  values[20 * 41 + 20] = 100;
  const soft = blur(values, 41, 3);
  expect(soft.reduce((sum, value) => sum + value, 0)).toBeCloseTo(100, 2);
  expect(soft[20 * 41 + 20]).toBeLessThan(10);
  expect(soft[20 * 41 + 17]).toBeCloseTo(soft[17 * 41 + 20] ?? 0);
});

it('reads heights that were packed with predictor 3', () => {
  const heights = [640.5, 641.25, -3, 2275.125];
  const planes = Buffer.alloc(16);
  for (const [column, height] of heights.entries()) {
    const bytes = Buffer.alloc(4);
    bytes.writeFloatBE(height);
    for (let part = 0; part < 4; part++) planes[part * 4 + column] = bytes[part] ?? 0;
  }
  const packed = Buffer.from(planes.map((byte, at) => byte - (at > 0 ? (planes[at - 1] ?? 0) : 0)));
  expect([...undoFloatPredictor(packed, 4)]).toEqual(heights);
});
