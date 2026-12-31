import type { Point } from '@kitnidoor/map';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { By } from './address.ts';
import { askRoads } from './askRoads.ts';
import { planRouteOf, type CityLine } from './lines.ts';

/** The ways between two places. Asked again only when a place or the vehicle changes. */
export function useRoutes(from: Point | null, to: Point | null, by: By) {
  return useQuery({
    queryKey: ['ways', from, to, by],
    queryFn: () => (from && to && by !== 'transit' ? askRoads({ kind: 'ways', from, to, by }) : []),
    enabled: from !== null && to !== null && by !== 'transit',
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
  const routes = useMemo(() => lines.map(planRouteOf), [lines]);
  const nowS = Math.floor(hour * 30) * 120;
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
