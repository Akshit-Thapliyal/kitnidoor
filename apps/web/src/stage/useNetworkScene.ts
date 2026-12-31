import type { RouteDetail } from '@kitnidoor/shared';
import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { fetchRoute } from '../api.ts';
import { inMetres, isOnMap, useScene, type Scene } from './stage.ts';

/** Each line is a question to the server, so a large network shows only its first ones. */
const MOST_LINES = 30;

const sceneOf = (routes: readonly RouteDetail[]): Scene => {
  const shown = routes.filter(({ path }) => path.length > 1 && path.every(isOnMap));
  return {
    paths: shown.map(({ id, path, color }) => ({
      id,
      line: inMetres(path),
      colour: color,
      style: 'solid',
      isQuiet: true,
    })),
    marks: [],
    pin: null,
    fit: shown.flatMap(({ path }) => path),
  };
};

/** Shows several routes at once, to see where they go. */
export function useNetworkScene(slug: string, lineIds: readonly string[]): void {
  const routes = useQueries({
    queries: lineIds.slice(0, MOST_LINES).map((lineId) => ({
      queryKey: ['route', slug, lineId],
      queryFn: () => fetchRoute(slug, lineId),
      staleTime: 60_000,
    })),
    combine: (results) => results.flatMap(({ data }) => (data ? [data] : [])),
  });
  useScene(useMemo(() => sceneOf(routes), [routes]));
}
