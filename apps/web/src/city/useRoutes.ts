import type { Point } from '@kitnidoor/map';
import type { Mode } from '@kitnidoor/routing';
import { useQuery } from '@tanstack/react-query';
import { askRoads } from './askRoads.ts';

/** The ways between two places. Asked again only when a place or the vehicle changes. */
export function useRoutes(from: Point | null, to: Point | null, by: Mode) {
  return useQuery({
    queryKey: ['ways', from, to, by],
    queryFn: () => (from && to ? askRoads({ kind: 'ways', from, to, by }) : []),
    enabled: from !== null && to !== null,
    staleTime: Infinity,
    retry: 1,
  });
}
