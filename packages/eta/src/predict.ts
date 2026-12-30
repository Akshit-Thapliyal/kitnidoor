/** City buses in Delhi traffic, for a route whose timetable is not known. */
const DEFAULT_SPEED_MPS = 18 / 3.6;
const MIN_SPEED_MPS = 5 / 3.6;
const MAX_SPEED_MPS = 60 / 3.6;
/** How wide the range is until errors have been measured. */
const UNMEASURED_ERROR = 0.25;
const MIN_ERROR_S = 60;

export interface PlannedStop {
  distanceM: number;
  plannedOffsetS: number | null;
}

export interface Prediction {
  stopIndex: number;
  /** Seconds from now. Never negative. */
  etaS: number;
  earliestS: number;
  latestS: number;
}

/** The route's own average speed from its timetable, kept within what a bus can do. */
export function averageSpeedMps(stops: readonly PlannedStop[]): number {
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || last?.plannedOffsetS == null || first.plannedOffsetS === null) {
    return DEFAULT_SPEED_MPS;
  }
  const seconds = last.plannedOffsetS - first.plannedOffsetS;
  if (seconds <= 0) return DEFAULT_SPEED_MPS;
  const speed = (last.distanceM - first.distanceM) / seconds;
  return Math.min(MAX_SPEED_MPS, Math.max(MIN_SPEED_MPS, speed));
}

/**
 * Method B: the distance that is left, at the route's average speed. The learned method must beat
 * this one. `measuredAgoS` is the age of the bus's place, which it has used to drive further.
 */
export function predictByDistance(
  stops: readonly PlannedStop[],
  busDistanceM: number,
  measuredAgoS: number,
): Prediction[] {
  const speed = averageSpeedMps(stops);
  return stops.flatMap(({ distanceM }, stopIndex) => {
    const leftM = distanceM - busDistanceM;
    if (leftM < 0) return [];
    const etaS = Math.max(0, leftM / speed - measuredAgoS);
    return [{ stopIndex, ...withRange(etaS) }];
  });
}

/** Adds how early and how late the bus may be. */
export function withRange(etaS: number): Omit<Prediction, 'stopIndex'> {
  const errorS = Math.max(MIN_ERROR_S, etaS * UNMEASURED_ERROR);
  return {
    etaS: Math.round(etaS),
    earliestS: Math.round(Math.max(0, etaS - errorS)),
    latestS: Math.round(etaS + errorS),
  };
}
