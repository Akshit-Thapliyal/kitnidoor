import type { Point } from '@kitnidoor/map';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { By } from './address.ts';
import { askRoads } from './askRoads.ts';
import { planRouteOf, type CityLine } from './lines.ts';
import type { TrafficText } from './usualTraffic.ts';

/** The ways between two places, in the usual traffic of this hour. */
export function useRoutes(
  from: Point | null,
  to: Point | null,
  by: By,
  traffic: TrafficText | null,
  clockHour: number,
) {
  const hour = Math.floor(clockHour) % 24;
  return useQuery({
    queryKey: ['ways', from, to, by, traffic && `${traffic.key} ${hour}`],
    queryFn: () =>
      from && to && by !== 'transit' ? askRoads({ kind: 'ways', from, to, by, hour, traffic }) : [],
    enabled: from !== null && to !== null && by !== 'transit',
    staleTime: Infinity,
    retry: 1,
  });
}

/** Every road that rides have shown, as busy as it usually is at this hour. */
export function useBusyRoads(traffic: TrafficText | null, shownHour: number) {
  const hour = Math.floor(shownHour) % 24;
  return useQuery({
    queryKey: ['traffic', traffic?.key, hour],
    queryFn: () => (traffic ? askRoads({ kind: 'traffic', hour, traffic }) : []),
    enabled: traffic !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: 1,
  });
}

/** Trips by bus and Vikram that start now. They are worked out anew every two minutes. */
export function useTrips(
  from: Point | null,
  to: Point | null,
  lines: readonly CityLine[],
  hour: number,
) {
  const nowS = Math.floor(hour * 30) * 120;
  const wholeHour = Math.floor(hour) % 24;
  const routes = useMemo(
    () => lines.map((line) => planRouteOf(line, wholeHour)),
    [lines, wholeHour],
  );
  return useQuery({
    queryKey: ['trips', from, to, nowS, lines.map(({ id }) => id).join()],
    queryFn: () => (from && to ? askRoads({ kind: 'trips', from, to, nowS, routes }) : []),
    enabled: from !== null && to !== null && lines.length > 0,
    // The old answer stays until the new one is there, so nothing blinks.
    placeholderData: (before, query) =>
      query?.queryKey[1] === from && query.queryKey[2] === to ? before : undefined,
    staleTime: Infinity,
    retry: 1,
  });
}
