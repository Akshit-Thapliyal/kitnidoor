import { describe, expect, it } from 'vitest';
import type { MapLine } from '../src/format.ts';
import {
  cornerOf,
  cutDistanceM,
  groundTiles,
  hasPicture,
  parentOf,
  tileSizeM,
  WORLD_M,
  type Tile,
} from '../src/tiles.ts';
import { NUMBERS_PER_CAR, Traffic } from '../src/traffic.ts';

describe('ground tiles', () => {
  const all = (eye: [number, number], upM: number) => groundTiles(eye, upM, () => true);
  const views: [name: string, eye: [number, number], upM: number][] = [
    ['close above the city', [312, -845], 60],
    ['above a hill far out', [-29_000, 28_500], 900],
    ['high above', [5000, 5000], 60_000],
    ['outside the detail', [70_000, -90_000], 2000],
  ];

  it.each(views)('cover the world without holes or overlaps, %s', (_name, eye, upM) => {
    const area = all(eye, upM).reduce((sum, { level }) => sum + tileSizeM(level) ** 2, 0);
    expect(area).toBe(WORLD_M ** 2);
  });

  // The graphics card hides the change of size only if it happens between direct sizes, and only
  // where the larger tile's distance has fully taken over. Otherwise there are gaps to see through.
  it.each(views)('meet only neighbours of the next size, %s', (_name, eye, upM) => {
    const tiles = all(eye, upM);
    const edges = tiles.map((tile) => ({ tile, size: tileSizeM(tile.level), at: cornerOf(tile) }));
    for (const a of edges) {
      for (const b of edges) {
        const touches = [0, 1].every(
          (axis) =>
            (a.at[axis] ?? 0) <= (b.at[axis] ?? 0) + b.size &&
            (b.at[axis] ?? 0) <= (a.at[axis] ?? 0) + a.size,
        );
        if (touches) expect(Math.abs(a.tile.level - b.tile.level)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('are few enough to draw, and small near the eye', () => {
    const tiles = all([0, 0], 100);
    expect(tiles.length).toBeLessThan(600);
    expect(Math.max(...tiles.map(({ level }) => level))).toBe(8);
  });

  it('are left out where nobody looks', () => {
    expect(groundTiles([0, 0], 100, ({ level, x }) => level === 0 || x > 0).length).toBeGreaterThan(
      0,
    );
    expect(groundTiles([0, 0], 100, () => false)).toEqual([]);
  });

  it('get a picture from themselves or from a larger tile', () => {
    let tile: Tile = { level: 8, x: 128, y: 127 };
    while (!hasPicture(tile)) tile = parentOf(tile);
    expect(tile).toEqual({ level: 6, x: 32, y: 31 });
    expect(hasPicture({ level: 3, x: 0, y: 0 })).toBe(false);
    expect(hasPicture({ level: 2, x: 0, y: 0 })).toBe(true);
    expect(cutDistanceM(3)).toBe(2 * cutDistanceM(4));
  });
});

describe('cars', () => {
  const lines: MapLine[] = [
    {
      kind: 'primary',
      points: [
        [0, 0],
        [1000, 0],
      ],
    },
    {
      kind: 'primary',
      points: [
        [1000, 0],
        [1000, 1000],
      ],
    },
    {
      kind: 'street',
      points: [
        [0, 0],
        [0, 1000],
      ],
    },
  ];
  /** Always the same "random" numbers, so that a failure can be repeated. */
  const dice = () => {
    let seed = 7;
    return () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  };

  it('stay on the main roads, left of the middle, however long they drive', () => {
    const traffic = new Traffic(lines, dice());
    for (let moment = 0; moment < 400; moment++) {
      const cars = traffic.step(0.5, 500, 500, 2000, 30);
      expect(cars).toHaveLength(30 * NUMBERS_PER_CAR);
      for (let at = 0; at < cars.length; at += NUMBERS_PER_CAR) {
        const [x = 0, y = 0, dx = 0, dy = 0] = cars.subarray(at, at + 4);
        const isFirst = Math.abs(dy) < 0.01;
        const aside = isFirst ? y * dx : (1000 - x) * dy;
        expect(aside).toBeCloseTo(3.6, 1);
      }
    }
  });
  it('do nothing where there are no roads', () => {
    expect(new Traffic(lines, dice()).step(1, 90_000, 0, 1000, 20)).toHaveLength(0);
    expect(new Traffic([], dice()).step(1, 0, 0, 1000, 20)).toHaveLength(0);
  });
});
