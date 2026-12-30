import type { TripProgress } from './track.ts';

export type IncidentKind = 'silent' | 'off_route' | 'stalled' | 'late';

export interface TripState {
  /** Seconds since the last usable GPS point, or since the start before the first one. */
  silentS: number;
  progress: TripProgress;
  firstStopM: number;
  lastStopM: number;
  /** Seconds behind the timetable at the next stop, or null if there is no way to know. */
  lateS: number | null;
}

/** Closer to an end of the route than this, a bus may stand as long as it likes. */
const END_ZONE_M = 100;
/** Older data says nothing about now, so only `silent` is judged. */
const FRESH_S = 60;

interface Rule {
  /** The seconds that the limits are about. Null keeps things as they are. */
  measure: (state: TripState) => number | null;
  opensAtS: number;
  /** Clearly lower, so that a trip near the limit does not open and close all the time. */
  closesBelowS: number;
}

const whenFresh = (measure: Rule['measure']) => (state: TripState) =>
  state.silentS > FRESH_S ? null : measure(state);

const RULES: Record<IncidentKind, Rule> = {
  silent: { measure: ({ silentS }) => silentS, opensAtS: 120, closesBelowS: 60 },
  off_route: {
    measure: whenFresh(({ progress: { lastFix, offRouteSinceMs } }) =>
      lastFix && offRouteSinceMs !== null ? (lastFix.atMs - offRouteSinceMs) / 1000 : 0,
    ),
    opensAtS: 60,
    closesBelowS: 1,
  },
  stalled: {
    measure: whenFresh(({ progress, firstStopM, lastStopM }) => {
      const { lastFix, distanceM, still, offRouteSinceMs } = progress;
      if (!lastFix || distanceM === null || !still || offRouteSinceMs !== null) return null;
      const isAtAnEnd = distanceM < firstStopM + END_ZONE_M || distanceM > lastStopM - END_ZONE_M;
      return isAtAnEnd ? 0 : (lastFix.atMs - still.sinceMs) / 1000;
    }),
    opensAtS: 240,
    closesBelowS: 60,
  },
  late: { measure: whenFresh(({ lateS }) => lateS), opensAtS: 300, closesBelowS: 180 },
};

/** Compares a trip with every rule. Returns only what changes. */
export function judgeIncidents(
  open: ReadonlySet<IncidentKind>,
  state: TripState,
): { opened: IncidentKind[]; closed: IncidentKind[] } {
  const opened: IncidentKind[] = [];
  const closed: IncidentKind[] = [];
  for (const [kind, rule] of Object.entries(RULES) as [IncidentKind, Rule][]) {
    const seconds = rule.measure(state);
    if (seconds === null) continue;
    if (open.has(kind)) {
      if (seconds < rule.closesBelowS) closed.push(kind);
    } else if (seconds >= rule.opensAtS) opened.push(kind);
  }
  return { opened, closed };
}
