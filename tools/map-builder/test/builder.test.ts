import type { Point } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import { blur } from '../src/blur.ts';
import { boxAround } from '../src/houses.ts';
import { toUtm } from '../src/imagery.ts';
import { undoFloatPredictor, undoPredictor } from '../src/tiff.ts';

describe('the box around a house', () => {
  const turned = (points: Point[], degrees: number): Point[] => {
    const turn = (degrees * Math.PI) / 180;
    return points.map(([x, y]) => [
      500 + x * Math.cos(turn) - y * Math.sin(turn),
      -200 + x * Math.sin(turn) + y * Math.cos(turn),
    ]);
  };
  const house: Point[] = [
    [-6, -4],
    [6, -4],
    [6, 4],
    [-6, 4],
  ];

  it.each([0, 30, 75, 90, 140, 200])('fits a house that is turned by %d degrees', (degrees) => {
    const box = boxAround(turned(house, degrees));
    expect(box.lengthM).toBeCloseTo(12);
    expect(box.widthM).toBeCloseTo(8);
    expect(Math.abs(Math.sin(((box.angleDeg - degrees) * Math.PI) / 180))).toBeLessThan(1e-6);
    expect(box.at[0]).toBeCloseTo(500);
    expect(box.at[1]).toBeCloseTo(-200);
  });

  it('covers every corner of a house with an L shape', () => {
    const shape: Point[] = [
      [0, 0],
      [20, 0],
      [20, 5],
      [5, 5],
      [5, 12],
      [0, 12],
    ];
    const box = boxAround(shape);
    expect(box).toMatchObject({ lengthM: 20, widthM: 12, at: [10, 6] });
  });
});

it('finds places in the grid of the satellite, in both zones', () => {
  // The Clock Tower. Checked against the corner that is written in the picture files.
  const [east43, north43] = toUtm(78.0419, 30.3244, 43);
  expect(east43).toBeCloseTo(792_493, -1);
  expect(north43).toBeCloseTo(3_358_655, -1);
  expect(toUtm(78.0419, 30.3244, 44)[0]).toBeCloseTo(215_568, -1);
  // On the middle line of a zone, east is 500 km by definition.
  expect(toUtm(75, 0, 43)).toEqual([500_000, 0]);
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
  expect([...undoFloatPredictor(packed, 4, 1)]).toEqual(heights);
});

it('reads colours that were packed with predictor 2', () => {
  // Two rows of two pixels with three colours. Each row starts anew.
  const packed = Uint8Array.from([10, 20, 30, 5, 250, 0, 1, 2, 3, 1, 1, 1]);
  expect([...undoPredictor(packed, 6, 3)]).toEqual([10, 20, 30, 15, 14, 30, 1, 2, 3, 2, 3, 4]);
});
