import type { Heights } from './format.ts';

/** Close to its edge, the fine ground turns softly into the coarse one. */
export const BLEND_FROM_M = 28_500;
export const BLEND_TO_M = 30_700;

/**
 * Heights of the whole world of the map: a coarse grid everywhere, and a fine one around the city.
 * The graphics card does the same sum in `shaders.ts`, so touches, names and houses agree with the
 * picture. `steepness` makes hills higher than they are, which the page tells its readers.
 */
export class Ground {
  readonly far: Heights;
  near: Heights;
  readonly steepness: number;

  constructor(far: Heights, near: Heights, steepness: number) {
    this.far = far;
    this.near = near;
    this.steepness = steepness;
  }

  heightAt(x: number, y: number): number {
    const edge = Math.max(Math.abs(x), Math.abs(y));
    if (edge >= BLEND_TO_M) return heightIn(this.far, x, y) * this.steepness;
    const near = heightIn(this.near, x, y);
    if (edge <= BLEND_FROM_M) return near * this.steepness;
    const share = (edge - BLEND_FROM_M) / (BLEND_TO_M - BLEND_FROM_M);
    const smooth = share * share * (3 - 2 * share);
    return (near + (heightIn(this.far, x, y) - near) * smooth) * this.steepness;
  }
}

/** Blends the four heights around a place. */
export function heightIn({ halfSizeM, size, metres }: Heights, x: number, y: number): number {
  const most = size - 1;
  const cell = (value: number) =>
    Math.min(most, Math.max(0, ((value + halfSizeM) / (2 * halfSizeM)) * most));
  const [column, row] = [cell(x), cell(y)];
  const left = Math.min(most - 1, Math.floor(column));
  const low = Math.min(most - 1, Math.floor(row));
  const [right, up] = [column - left, row - low];
  const at = low * size + left;
  const south = (metres[at] ?? 0) * (1 - right) + (metres[at + 1] ?? 0) * right;
  const north = (metres[at + size] ?? 0) * (1 - right) + (metres[at + size + 1] ?? 0) * right;
  return south * (1 - up) + north * up;
}
