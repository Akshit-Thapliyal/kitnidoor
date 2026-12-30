/** [longitude, latitude], the same order as GeoJSON. */
export type Position = readonly [number, number];

export interface Line {
  points: readonly Position[];
  /** Distance from the start to each point, in metres. */
  distancesM: readonly number[];
  lengthM: number;
}

export interface PlaceOnLine {
  /** How far along the line, from its start. */
  distanceM: number;
  /** How far away from the line. */
  offsetM: number;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * Metres in one degree east and one degree north at this latitude, on the WGS84 globe that GPS
 * uses. Within one city the ground is flat enough for ordinary x and y after this step.
 */
function metresPerDegree(latitude: number): { east: number; north: number } {
  const angle = radians(latitude);
  return {
    east: 111_412.84 * Math.cos(angle) - 93.5 * Math.cos(3 * angle) + 0.118 * Math.cos(5 * angle),
    north: 111_132.92 - 559.82 * Math.cos(2 * angle) + 1.175 * Math.cos(4 * angle),
  };
}

/** The step from one position to another in metres: x to the east, y to the north. */
function stepM(from: Position, to: Position): { x: number; y: number } {
  const scale = metresPerDegree((from[1] + to[1]) / 2);
  return { x: (to[0] - from[0]) * scale.east, y: (to[1] - from[1]) * scale.north };
}

export function distanceBetweenM(from: Position, to: Position): number {
  const { x, y } = stepM(from, to);
  return Math.hypot(x, y);
}

export function measureLine(points: readonly Position[]): Line {
  const distancesM = [0];
  let lengthM = 0;
  for (const [index, point] of points.entries()) {
    const previous = points[index - 1];
    if (!previous) continue;
    lengthM += distanceBetweenM(previous, point);
    distancesM.push(lengthM);
  }
  return { points, distancesM, lengthM };
}

/**
 * Every place on the line that is close enough to a position. A road that is used twice, as on a
 * loop, gives a place for each pass, so the caller can choose the one that fits the trip.
 */
export function placesOnLine(line: Line, position: Position, maxOffsetM: number): PlaceOnLine[] {
  const places: PlaceOnLine[] = [];
  for (const [index, end] of line.points.entries()) {
    const start = line.points[index - 1];
    const startDistanceM = line.distancesM[index - 1];
    if (!start || startDistanceM === undefined) continue;
    const along = stepM(start, end);
    const away = stepM(start, position);
    const squaredLength = along.x ** 2 + along.y ** 2;
    // A point drawn twice has no direction. Its neighbours already cover the place.
    if (squaredLength === 0) continue;
    // How far along this piece the closest point is: 0 at its start, 1 at its end.
    const share = Math.min(1, Math.max(0, (away.x * along.x + away.y * along.y) / squaredLength));
    const offsetM = Math.hypot(away.x - share * along.x, away.y - share * along.y);
    if (offsetM > maxOffsetM) continue;
    const distanceM = startDistanceM + share * Math.sqrt(squaredLength);
    const last = places.at(-1);
    // Two pieces that meet at a corner both report that corner. Keep it once.
    if (last && distanceM - last.distanceM < 0.01) {
      last.offsetM = Math.min(last.offsetM, offsetM);
    } else {
      places.push({ distanceM, offsetM });
    }
  }
  return places;
}

/** The distance from a position to the nearest part of the line. */
export function offsetFromLineM(line: Line, position: Position): number {
  return placesOnLine(line, position, Infinity).reduce(
    (nearest, place) => Math.min(nearest, place.offsetM),
    Infinity,
  );
}
