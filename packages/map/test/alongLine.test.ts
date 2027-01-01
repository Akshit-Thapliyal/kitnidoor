import { describe, expect, it } from 'vitest';
import { anchorsAlong, lettersAlong } from '../src/alongLine.ts';

/** Five letters of 10 pixels each. */
const WORD = [10, 20, 30, 40, 50];

describe('writing along a road', () => {
  it('puts the letters side by side on a straight one', () => {
    const line = [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
    ];
    const letters = lettersAlong(line, 100, WORD)!;
    expect(letters.map(({ x }) => Math.round(x))).toEqual([80, 90, 100, 110, 120]);
    expect(letters.every(({ y, angle }) => y === 100 && angle === 0)).toBe(true);
  });

  it('never stands on its head when the road runs from right to left', () => {
    const line = [
      { x: 200, y: 0 },
      { x: 0, y: 40 },
    ];
    const letters = lettersAlong(line, 100, WORD)!;
    expect(letters[0]!.x).toBeLessThan(letters[4]!.x);
    for (const { angle } of letters) expect(Math.abs(angle)).toBeLessThan(Math.PI / 2);
  });

  it('follows a gentle bend, and leaves out a sharp corner or a short road', () => {
    const bend = Array.from({ length: 21 }, (_, step) => {
      const turn = -Math.PI / 2 + (step / 20 - 0.5) * 0.9;
      return { x: 200 * Math.cos(turn), y: 200 * Math.sin(turn) };
    });
    const letters = lettersAlong(bend, 90, WORD)!;
    expect(letters[0]!.angle).toBeLessThan(0);
    expect(letters[4]!.angle).toBeGreaterThan(0);
    for (const { x, y } of letters) expect(Math.hypot(x, y)).toBeCloseTo(200, 0);
    const corner = [
      { x: 0, y: 100 },
      { x: 100, y: 100 },
      { x: 100, y: 0 },
    ];
    expect(lettersAlong(corner, 100, WORD)).toBeNull();
    expect(lettersAlong(corner.slice(0, 2), 10, WORD)).toBeNull();
  });
});

it('repeats a name at places that do not change while the map moves', () => {
  expect(anchorsAlong(4000, 900, 0.5)).toEqual([512, 1536, 2560, 3584]);
  // Twice as close, twice as many, and never closer than asked for.
  expect(anchorsAlong(4000, 450, 0.5)).toHaveLength(8);
  expect(anchorsAlong(300, 900, 0.5)).toEqual([150]);
});
