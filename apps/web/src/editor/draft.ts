import { measureLine, placeStops } from '@kitnidoor/eta';
import type { Coordinates, RouteDraft } from '@kitnidoor/shared';
import { useCallback, useState } from 'react';

const MAX_UNDO = 100;
/** Slow enough for city traffic. The dispatcher is asked to check the result. */
const SUGGESTED_SPEED_KMH = 18;
const STOP_WAIT_S = 30;

interface History {
  past: RouteDraft[];
  draft: RouteDraft;
  lastTag: string | null;
}

/**
 * Holds the draft with undo. Changes with the same tag are one step, so that undo takes back a
 * whole name and not a single letter.
 */
export function useDraft(initial: RouteDraft) {
  const [{ past, draft }, setHistory] = useState<History>({
    past: [],
    draft: initial,
    lastTag: null,
  });
  const edit = useCallback((change: Partial<RouteDraft>, tag: string | null = null) => {
    setHistory(({ past: before, draft: current, lastTag }) => ({
      past: tag !== null && tag === lastTag ? before : [...before, current].slice(-MAX_UNDO),
      draft: { ...current, ...change },
      lastTag: tag,
    }));
  }, []);
  const undo = useCallback(() => {
    setHistory((history) => {
      const previous = history.past.at(-1);
      return previous
        ? { past: history.past.slice(0, -1), draft: previous, lastTag: null }
        : history;
    });
  }, []);
  return { draft, edit, undo, canUndo: past.length > 0 };
}

/** About 10 cm. More digits only make the draft larger. */
export const roundCoordinates = ([lng, lat]: Coordinates): Coordinates => [
  Number(lng.toFixed(6)),
  Number(lat.toFixed(6)),
];

/** Reads "28.6675, 77.2300", the order in which Google Maps copies a place. */
export function parseLatLng(text: string): Coordinates | null {
  const match = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!match) return null;
  const [lat, lng] = [Number(match[1]), Number(match[2])];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? roundCoordinates([lng, lat]) : null;
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const moved = [...items];
  const [item] = moved.splice(from, 1);
  if (item === undefined) return items;
  moved.splice(to, 0, item);
  return moved;
}

/** First guesses for the planned times, in whole minutes, or null if the stops do not fit yet. */
export function suggestTimes({ path, stops }: RouteDraft): RouteDraft['stops'] | null {
  if (path.length < 2 || stops.length < 2) return null;
  const placed = placeStops(
    measureLine(path),
    stops.map((stop) => stop.location),
  );
  if (!placed.ok) return null;
  const startM = placed.distancesM[0] ?? 0;
  let earliest = 0;
  return stops.map((stop, index) => {
    const drivingS = ((placed.distancesM[index] ?? 0) - startM) / (SUGGESTED_SPEED_KMH / 3.6);
    const minutes = Math.max(Math.round((drivingS + index * STOP_WAIT_S) / 60), earliest);
    earliest = minutes + 1;
    return { ...stop, plannedOffsetS: minutes * 60 };
  });
}
