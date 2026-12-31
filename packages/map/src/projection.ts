/** A place in metres east and north of the middle of the map. */
export type Point = readonly [x: number, y: number];

const EARTH_RADIUS_M = 6_378_137;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + toRadians(lat) / 2));

export interface Projection {
  toMetres: (lng: number, lat: number) => Point;
  toLngLat: (x: number, y: number) => [lng: number, lat: number];
}

/**
 * Mercator, scaled so that a metre in the middle of the map is a real metre. Across one city the
 * scale changes by less than 0.2%, and angles stay right, which matters for street corners.
 */
export function projectionAt(lng0: number, lat0: number): Projection {
  const scale = EARTH_RADIUS_M * Math.cos(toRadians(lat0));
  const y0 = mercatorY(lat0);
  return {
    toMetres: (lng, lat) => [scale * toRadians(lng - lng0), scale * (mercatorY(lat) - y0)],
    toLngLat: (x, y) => [
      lng0 + (x / scale) * (180 / Math.PI),
      (2 * Math.atan(Math.exp(y / scale + y0)) - Math.PI / 2) * (180 / Math.PI),
    ],
  };
}
