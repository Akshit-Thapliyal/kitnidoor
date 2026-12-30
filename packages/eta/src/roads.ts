import {
  distanceBetweenM,
  headingAtDeg,
  measureLine,
  placesOnLine,
  positionAt,
  type Line,
  type Position,
} from './line.ts';

/** A stretch of road with the usual speed of city buses for each hour, from an open data service. */
export interface RoadLink {
  path: readonly Position[];
  /** 24 entries. Null where no buses were seen. */
  kmhByHour: readonly (number | null)[];
}

export interface RoadSpeeds {
  /** The share of the route, 0 to 1, that runs on roads with known speeds. */
  coverage: number;
  /** For each piece between two stops, the speed in metres per second at each hour. */
  segments: (number | null)[][];
}

const SAMPLE_EVERY_M = 50;
/** Wider than a road, because the two maps are drawn slightly differently. */
const MAX_LINK_OFFSET_M = 35;
/** Tells the two directions of a road apart, and a road from the one that crosses it. */
const MAX_TURN_DEG = 40;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

const turnBetween = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

function boxOf(points: readonly Position[], marginDeg = 0) {
  const lngs = points.map(([lng]) => lng);
  const lats = points.map(([, lat]) => lat);
  return {
    west: Math.min(...lngs) - marginDeg,
    east: Math.max(...lngs) + marginDeg,
    south: Math.min(...lats) - marginDeg,
    north: Math.max(...lats) + marginDeg,
  };
}

/** The usual speeds on the closest road that leads the same way, or null. */
function speedsAt(
  position: Position,
  headingDeg: number,
  links: { line: Line; box: ReturnType<typeof boxOf>; kmhByHour: RoadLink['kmhByHour'] }[],
) {
  let best: { offsetM: number; kmhByHour: RoadLink['kmhByHour'] } | null = null;
  for (const { line, box, kmhByHour } of links) {
    const [lng, lat] = position;
    if (lng < box.west || lng > box.east || lat < box.south || lat > box.north) continue;
    for (const { distanceM, offsetM } of placesOnLine(line, position, MAX_LINK_OFFSET_M)) {
      const linkHeading = headingAtDeg(line, distanceM);
      if (linkHeading === null || turnBetween(linkHeading, headingDeg) > MAX_TURN_DEG) continue;
      if (!best || offsetM < best.offsetM) best = { offsetM, kmhByHour };
    }
  }
  return best?.kmhByHour ?? null;
}

/**
 * Borrows speeds from roads that other buses use, for a route that has no trips of its own. It
 * walks along the route in short steps and adds up the time that each step takes.
 */
export function borrowSpeeds(
  route: Line,
  stopsM: readonly number[],
  links: readonly RoadLink[],
): RoadSpeeds {
  const area = boxOf(route.points, 0.001);
  const nearby = links
    .map(({ path, kmhByHour }) => ({
      line: measureLine(path),
      box: boxOf(path, 0.0005),
      kmhByHour,
    }))
    .filter(
      ({ box }) =>
        box.west < area.east &&
        box.east > area.west &&
        box.south < area.north &&
        box.north > area.south,
    );
  let knownM = 0;
  let totalM = 0;
  const segments = stopsM.slice(1).map((endM, index) => {
    const startM = stopsM[index] ?? 0;
    const lengthM = endM - startM;
    const steps = Math.max(1, Math.round(lengthM / SAMPLE_EVERY_M));
    const samples = Array.from({ length: steps }, (_, step) => {
      const distanceM = startM + ((step + 0.5) / steps) * lengthM;
      const position = positionAt(route, distanceM);
      const heading = headingAtDeg(route, distanceM);
      return position && heading !== null ? speedsAt(position, heading, nearby) : null;
    });
    totalM += lengthM;
    knownM += (samples.filter(Boolean).length / steps) * lengthM;
    return HOURS.map((hour) => {
      const known = samples.flatMap((sample) => sample?.[hour] || []);
      // A few metres around a corner say nothing about the rest of the piece.
      if (known.length < steps / 2) return null;
      // Times add up, speeds do not. Half the way at 10 and half at 30 km/h averages 15, not 20.
      return known.length / known.reduce((sum, kmh) => sum + 1 / (kmh / 3.6), 0);
    });
  });
  return { coverage: totalM > 0 ? knownM / totalM : 0, segments };
}

/** True if a city's data can help this route at all, before downloading it. */
export const isNear = (path: readonly Position[], centre: Position, withinM: number) =>
  path.some((point) => distanceBetweenM(point, centre) < withinM);
