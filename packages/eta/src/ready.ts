import type { Departure } from './schedule.ts';
import { measureLine, type Position } from './line.ts';
import { MAX_STOP_OFFSET_M, placeStops } from './stops.ts';

export interface PlannedRoute {
  path: readonly Position[];
  stops: readonly { name: string; location: Position; plannedOffsetS: number | null }[];
  departures: readonly Departure[];
}

export interface RouteProblem {
  /** Which part of the editor fixes it. */
  part: 'line' | 'stops' | 'times';
  message: string;
  stopIndex?: number;
}

/**
 * The first thing that stops a route from being published, or null if it is ready. The editor and
 * the server both use this, so they cannot disagree.
 */
export function findRouteProblem({ path, stops, departures }: PlannedRoute): RouteProblem | null {
  const line = measureLine(path);
  if (line.lengthM < 1) return { part: 'line', message: 'Draw the route line first.' };
  if (stops.length < 2) return { part: 'stops', message: 'Add at least 2 stops.' };

  const placed = placeStops(
    line,
    stops.map((stop) => stop.location),
  );
  if (!placed.ok) {
    const name = stops[placed.index]?.name ?? '';
    const message =
      placed.problem === 'too_far'
        ? `"${name}" is ${Math.round(placed.offsetM)} m from the line. Stops must be within ${MAX_STOP_OFFSET_M} m.`
        : `"${name}" is not further along the line than the stop before it.`;
    return { part: 'stops', message, stopIndex: placed.index };
  }

  const times = stops.map((stop) => stop.plannedOffsetS);
  if (times.every((time) => time === null)) {
    return departures.length > 0
      ? { part: 'times', message: 'Departures need a planned time for each stop.' }
      : null;
  }
  for (const [index, time] of times.entries()) {
    const problem = (message: string) => ({ part: 'times', message, stopIndex: index }) as const;
    if (time === null) return problem('Give every stop a planned time, or none of them.');
    if (index === 0 && time !== 0) return problem('The first stop must be at 0 minutes.');
    if (index > 0 && time <= (times[index - 1] ?? 0)) {
      return problem('Each stop must be later than the one before it.');
    }
  }
  return null;
}
