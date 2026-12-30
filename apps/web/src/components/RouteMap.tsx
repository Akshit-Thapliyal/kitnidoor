import type { Coordinates, RouteDetail } from '@kitnidoor/shared';
import type { MapMouseEvent } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n/index.tsx';
import type { Bus } from '../live/buses.ts';
import {
  boundsOf,
  prefersReducedMotion,
  ROUTE_PADDING,
  showPaths,
  showStops,
} from '../map/baseMap.ts';
import { useBusMarkers } from '../map/useBusMarkers.ts';
import { useMap } from '../map/useMap.ts';

interface Props {
  route: Pick<RouteDetail, 'id' | 'path' | 'stops' | 'color'>;
  buses: Bus[];
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
}

export default function RouteMap({ route, buses, selectedStopId, onSelectStop }: Props) {
  const { t } = useI18n();
  const { container, map, failed } = useMap(route.path, true, route.id);
  useBusMarkers(map, buses);

  // Each refresh gives new arrays. Only a real change should redraw the map.
  const pathKey = JSON.stringify(route.path);
  const stopsKey = JSON.stringify(route.stops.map(({ id, location }) => ({ id, location })));

  useEffect(() => {
    if (map) showPaths(map, [{ path: JSON.parse(pathKey) as Coordinates[], color: route.color }]);
  }, [map, pathKey, route.color]);

  useEffect(() => {
    if (!map) return;
    const stops = JSON.parse(stopsKey) as { id: string; location: Coordinates }[];
    showStops(map, stops, selectedStopId);
  }, [map, stopsKey, selectedStopId]);

  // The camera moves for a new choice or a new bus, but never because a bus drove on. That would
  // pull the map away from someone who is looking around.
  const located = useRef<Coordinates[]>([]);
  useEffect(() => {
    located.current = buses.flatMap(({ location }) => (location ? [location] : []));
  });
  const hasBus = buses.some(({ location }) => location);
  useEffect(() => {
    if (!map || !selectedStopId) return;
    const stops = JSON.parse(stopsKey) as { id: string; location: Coordinates }[];
    const selected = stops.find((stop) => stop.id === selectedStopId);
    if (!selected) return;
    map.fitBounds(boundsOf([selected.location, ...located.current]), {
      padding: ROUTE_PADDING,
      maxZoom: 15,
      duration: prefersReducedMotion() ? 0 : 700,
    });
  }, [map, stopsKey, selectedStopId, hasBus]);

  useEffect(() => {
    if (!map) return;
    const select = ({ point }: MapMouseEvent) => {
      // A finger covers more than one pixel, so look around the place that was touched.
      const area: [[number, number], [number, number]] = [
        [point.x - 14, point.y - 14],
        [point.x + 14, point.y + 14],
      ];
      const id: unknown = map.queryRenderedFeatures(area, { layers: ['stops'] })[0]?.properties.id;
      if (typeof id === 'string') onSelectStop(id);
    };
    map.on('click', select);
    return () => {
      map.off('click', select);
    };
  }, [map, onSelectStop]);

  return (
    <div className="map-frame">
      {failed && <p className="notice map-notice">{t('route.mapFailed')}</p>}
      <div ref={container} className="map" role="region" aria-label={t('route.map')} />
    </div>
  );
}
