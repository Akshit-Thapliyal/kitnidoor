import type { Point } from '@kitnidoor/map';
import type { MapView } from '@kitnidoor/map/view';
import { useEffect, useMemo, type RefObject } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { drawBusy, drawEnds, drawLines, drawTrip, drawWays, type Tone } from './drawn.ts';
import type { CityLine } from './lines.ts';
import type { CityTrip } from './router.worker.ts';
import { paddingOf } from './useMap.ts';
import type { BusyRoads, CityWay } from './usualTraffic.ts';

interface Wanted {
  isReady: boolean;
  /** Counts restarts of the map, which forgets what was drawn. */
  attempt: number;
  showing: 'ways' | 'trip' | 'lines' | 'traffic' | null;
  tone: Tone;
  start: Point | null;
  goal: Point | null;
  routes: CityWay[] | null;
  chosen: number;
  isWalk: boolean;
  trip: CityTrip | null;
  lines: readonly CityLine[];
  line: CityLine | null;
  busyRoads: readonly BusyRoads[] | undefined;
}

/** Draws what the reader asks for over the map, and flies to where all of it can be seen. */
export function useDrawing(
  map: RefObject<MapView | null>,
  page: RefObject<HTMLElement | null>,
  wanted: Wanted,
): void {
  const { t, language } = useI18n();
  const { isReady, attempt, showing, tone, start, goal } = wanted;
  const { routes, chosen, isWalk, trip, lines, line, busyRoads } = wanted;

  const drawn = useMemo(() => {
    const ends = drawEnds(start, goal, tone);
    if (showing === 'traffic') return { paths: [], marks: [] };
    if (showing === 'lines') return drawLines(lines, line, tone, language, t);
    if (showing === 'ways') {
      return { paths: drawWays(routes ?? [], chosen, isWalk, tone, t), marks: ends };
    }
    const ride = trip && drawTrip(trip, lines, tone, language, t);
    return { paths: ride?.paths ?? [], marks: [...ends, ...(ride?.marks ?? [])] };
  }, [showing, start, goal, tone, language, t, routes, chosen, isWalk, trip, lines, line]);
  useEffect(() => {
    if (isReady) map.current?.setPaths(drawn.paths, drawn.marks);
  }, [map, isReady, attempt, drawn]);

  const flows = useMemo(() => {
    if (showing === 'traffic') return drawBusy(busyRoads ?? []);
    return showing === 'ways' ? drawBusy(routes?.[chosen]?.slow ?? []) : [];
  }, [showing, busyRoads, routes, chosen]);
  useEffect(() => {
    if (isReady) map.current?.setFlows(flows);
  }, [map, isReady, attempt, flows]);
  useEffect(() => {
    if (isReady) map.current?.setQuiet(showing === 'traffic' || showing === 'lines');
  }, [map, isReady, attempt, showing]);

  // Another choice of the same way needs no flight, but another trip or line does.
  const places = useMemo((): Point[] => {
    if (showing === 'ways') return (routes ?? []).flatMap((route) => route.line);
    if (showing === 'lines') return line ? line.line : lines.flatMap((each) => each.line);
    if (showing === 'traffic') return lines.flatMap((each) => each.line);
    return (trip?.legs ?? []).flatMap((leg) => (leg.kind === 'walk' ? leg.line : []));
  }, [showing, routes, line, lines, trip]);
  useEffect(() => {
    if (!isReady || places.length === 0) return undefined;
    // The panel has its new size after the next frame.
    const frame = requestAnimationFrame(() => map.current?.fit(places, paddingOf(page.current)));
    return () => cancelAnimationFrame(frame);
  }, [map, page, isReady, places]);
}
