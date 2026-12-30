import type { Coordinates } from '@kitnidoor/shared';
import { useQueries } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchRoute } from '../api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Bus } from '../live/buses.ts';
import { boundsOf, ROUTE_PADDING, showPaths } from '../map/baseMap.ts';
import { useBusMarkers } from '../map/useBusMarkers.ts';
import { useMap } from '../map/useMap.ts';

interface Props {
  slug: string;
  buses: Bus[];
  lineIds: string[];
}

/** Every bus that is out, on the lines of their routes. */
export default function LiveMap({ slug, buses, lineIds }: Props) {
  const { t } = useI18n();
  const { container, map, failed } = useMap([], true);
  useBusMarkers(map, buses, true);
  const routes = useQueries({
    queries: lineIds.map((lineId) => ({
      queryKey: ['route', slug, lineId],
      queryFn: () => fetchRoute(slug, lineId),
      staleTime: 60_000,
    })),
    combine: (results) =>
      results.flatMap(({ data }) => (data ? [{ path: data.path, color: data.color }] : [])),
  });
  const key = JSON.stringify(routes);

  useEffect(() => {
    if (!map) return;
    const lines = JSON.parse(key) as { path: Coordinates[]; color: string }[];
    showPaths(map, lines);
    const all = lines.flatMap(({ path }) => path);
    if (all.length > 0) {
      map.fitBounds(boundsOf(all), { padding: ROUTE_PADDING, duration: 0, maxZoom: 15 });
    }
  }, [map, key]);

  return (
    <div className="map-frame live-map">
      {failed && <p className="notice map-notice">{t('route.mapFailed')}</p>}
      <div ref={container} className="map" role="region" aria-label="Map of buses on the road" />
    </div>
  );
}
