import { projectionAt } from '@kitnidoor/map';

/** The middle of the map, in Dehradun. */
export const CENTER = { lng: 78.04, lat: 30.33 } as const;
export const projection = projectionAt(CENTER.lng, CENTER.lat);

/** From the middle to the edge of the part with streets and houses: 61 km across. */
export const DETAIL_HALF_M = 30_720;
/** The ground goes on to here, with the high Himalaya, so that no view ever ends in nothing. */
export const WORLD_HALF_M = 122_880;

/** The corners of a square around the middle, in degrees. */
export function boxOf(halfM: number) {
  const [west, south] = projection.toLngLat(-halfM, -halfM);
  const [east, north] = projection.toLngLat(halfM, halfM);
  return { west, south, east, north };
}
