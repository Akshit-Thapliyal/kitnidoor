import { ERROR_AT_S, ERRORS } from './errors.ts';

/** City buses in Indian traffic, for a route whose timetable is not known. */
const DEFAULT_SPEED_MPS = 18 / 3.6;
const MIN_SPEED_MPS = 5 / 3.6;
const MAX_SPEED_MPS = 60 / 3.6;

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
  /** Be at the stop by then, and 9 of 10 buses are caught. */
  leaveS: number;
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

/** The errors on validation days for one kind of prediction. All lists belong to `ERROR_AT_S`. */
export interface MeasuredErrors {
  /** 10% of the buses came earlier than this many seconds after the predicted time. */
  p10: readonly number[];
  p20: readonly number[];
  p80: readonly number[];
}

/** Between two measured points on a straight line, and beyond the last in proportion. */
export function errorAt(errors: readonly number[], etaS: number): number {
  const after = ERROR_AT_S.findIndex((point) => point >= etaS);
  const lastS = ERROR_AT_S.at(-1) ?? 1;
  if (after === -1) return ((errors.at(-1) ?? 0) * etaS) / lastS;
  const to = errors[after] ?? 0;
  if (after === 0) return to;
  const fromS = ERROR_AT_S[after - 1] ?? 0;
  const from = errors[after - 1] ?? 0;
  return from + ((etaS - fromS) / ((ERROR_AT_S[after] ?? 1) - fromS)) * (to - from);
}

/** Adds how early and how late the bus may be. 6 of 10 buses should come within this range. */
export function withRange(
  etaS: number,
  errors: MeasuredErrors = ERRORS.newRoute,
): Omit<Prediction, 'stopIndex'> {
  return {
    etaS: Math.round(etaS),
    earliestS: Math.round(Math.max(0, etaS + Math.min(0, errorAt(errors.p20, etaS)))),
    latestS: Math.round(etaS + Math.max(0, errorAt(errors.p80, etaS))),
    leaveS: Math.round(Math.max(0, etaS + Math.min(0, errorAt(errors.p10, etaS)))),
  };
}
