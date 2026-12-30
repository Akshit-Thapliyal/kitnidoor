import type { Coordinates, RouteDetail } from '@kitnidoor/shared';
import { Marker, type MapMouseEvent } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { glide, prefersReducedMotion, showPath, showStops } from '../map/baseMap.ts';
import { useMap } from '../map/useMap.ts';

interface Props {
  route: Pick<RouteDetail, 'id' | 'path' | 'stops' | 'color'>;
  bus: Coordinates | null;
  isLive: boolean;
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
}

export default function RouteMap({ route, bus, isLive, selectedStopId, onSelectStop }: Props) {
  const { t } = useI18n();
  const { container, map, failed } = useMap(route.path, true, route.id);
  const busMarker = useRef<Marker | null>(null);

  // Polling gives new arrays every few seconds. Only a real change should redraw the map.
  const pathKey = JSON.stringify(route.path);
  const stopsKey = JSON.stringify(route.stops.map(({ id, location }) => ({ id, location })));

  useEffect(() => {
    if (map) showPath(map, JSON.parse(pathKey) as Coordinates[], route.color);
  }, [map, pathKey, route.color]);

  useEffect(() => {
    if (!map) return;
    const stops = JSON.parse(stopsKey) as { id: string; location: Coordinates }[];
    showStops(map, stops, selectedStopId);
    const selected = stops.find((stop) => stop.id === selectedStopId);
    if (selected) {
      map.easeTo({
        center: selected.location,
        zoom: Math.max(map.getZoom(), 14),
        duration: prefersReducedMotion() ? 0 : 700,
      });
    }
  }, [map, stopsKey, selectedStopId]);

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

  const lng = bus?.[0];
  const lat = bus?.[1];
  useEffect(() => {
    if (!map || lng === undefined || lat === undefined) {
      busMarker.current?.remove();
      busMarker.current = null;
      return;
    }
    let stopGliding: (() => void) | undefined;
    if (busMarker.current) {
      stopGliding = glide(busMarker.current, [lng, lat]);
    } else {
      const element = document.createElement('div');
      busMarker.current = new Marker({ element }).setLngLat([lng, lat]).addTo(map);
    }
    return stopGliding;
  }, [map, lng, lat]);

  useEffect(() => {
    const element = busMarker.current?.getElement();
    element?.classList.add('bus-marker');
    element?.classList.toggle('bus-marker-stale', !isLive);
  }, [map, lng, lat, isLive]);

  return (
    <div className="map-frame">
      {failed && <p className="notice map-notice">{t('route.mapFailed')}</p>}
      <div ref={container} className="map" role="region" aria-label={t('route.map')} />
    </div>
  );
}
