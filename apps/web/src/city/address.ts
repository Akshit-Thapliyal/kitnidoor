import type { ViewPoint } from '@kitnidoor/map/view';

/**
 * The view as the end of the page address, such as `#30.3246,78.0419,1700m,12,62`. A reload, the back
 * button or a shared link then shows the same view again. It never leaves the browser by itself.
 */
export const toHash = ({ lat, lng, distanceM, bearingDeg, pitchDeg }: ViewPoint): string =>
  `#${lat.toFixed(5)},${lng.toFixed(5)},${Math.round(distanceM)}m,${Math.round(bearingDeg)},${Math.round(pitchDeg)}`;

export function fromHash(hash: string): ViewPoint | null {
  const found = /^#(-?[\d.]+),(-?[\d.]+),(\d+)m,(-?\d+),(\d+)$/.exec(hash);
  const numbers = found?.slice(1).map(Number) ?? [];
  const [lat, lng, distanceM, bearingDeg, pitchDeg] = numbers;
  if (lat === undefined || lng === undefined || distanceM === undefined) return null;
  if (bearingDeg === undefined || pitchDeg === undefined || numbers.some(Number.isNaN)) return null;
  // An address from another part of the world would only show the edge of this map.
  if (Math.abs(lat - 30.33) > 0.3 || Math.abs(lng - 78.04) > 0.35) return null;
  return { lat, lng, distanceM, bearingDeg, pitchDeg };
}

/** A round length for the scale bar, at most `mostPx` wide. */
export function scaleFor(metresPerPx: number, mostPx: number): { metres: number; px: number } {
  const most = metresPerPx * mostPx;
  const power = 10 ** Math.floor(Math.log10(most));
  const metres = power * ([5, 2, 1].find((step) => step * power <= most) ?? 1);
  return { metres, px: metres / metresPerPx };
}
