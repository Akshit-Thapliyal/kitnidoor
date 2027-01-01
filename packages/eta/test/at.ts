import type { Position } from '../src/line.ts';

/** A position this many metres east and north of a point in Dehradun. The scale is from PostGIS. */
export const at = (east: number, north = 0): Position => [
  78.0 + east / 96_194.748,
  30.3 + north / 110_857.522,
];
