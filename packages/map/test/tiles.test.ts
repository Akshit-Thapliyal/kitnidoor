import { describe, expect, it } from 'vitest';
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
