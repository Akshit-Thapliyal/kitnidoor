import type { Position } from '../src/line.ts';

/** A position this many metres east and north of a point in Delhi. The scale is from PostGIS. */
export const at = (east: number, north = 0): Position => [
  77.2 + east / 97_811.668,
  28.6 + north / 110_829.202,
];
