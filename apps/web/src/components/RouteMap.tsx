import 'maplibre-gl/dist/maplibre-gl.css';
import type { Coordinates, RouteDetail } from '@kitnidoor/shared';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef, useState } from 'react';
import { MAP_STYLE_URL } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';

// The map prepares its tiles in a background worker. Vite gives that file its final address.
maplibregl.setWorkerUrl(workerUrl);

interface Props {
  route: Pick<RouteDetail, 'id' | 'path' | 'stops' | 'color'>;
  bus: Coordinates | null;
  isLive: boolean;
}

export default function RouteMap({ route, bus, isLive }: Props) {
  const { t } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const busMarker = useRef<maplibregl.Marker | null>(null);
  const [failed, setFailed] = useState(false);

  // Polling gives a new route object every few seconds, but the line only changes with the id.
  const routeRef = useRef(route);
  routeRef.current = route;

  useEffect(() => {
    if (!container.current) return;
    const { path, stops, color } = routeRef.current;
    const bounds = new maplibregl.LngLatBounds();
    path.forEach((coordinates) => bounds.extend(coordinates));

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: container.current,
        style: MAP_STYLE_URL,
        bounds,
        fitBoundsOptions: { padding: 48 },
        cooperativeGestures: true,
      });
    } catch {
      // Old phones without WebGL cannot draw the map.
      setFailed(true);
      return;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));

    let loaded = false;
    map.on('error', () => {
      if (!loaded) setFailed(true);
    });
    map.on('load', () => {
      loaded = true;
      setFailed(false);
      map.addSource('route', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: path },
        },
      });
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      map.addLayer({
        id: 'route-outline',
        type: 'line',
        source: 'route',
        layout,
        paint: { 'line-color': '#fafaf7', 'line-width': 9 },
      });
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout,
        paint: { 'line-color': color, 'line-width': 5 },
      });
      map.addSource('stops', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: stops.map((stop) => ({
            type: 'Feature',
            properties: { name: stop.name },
            geometry: { type: 'Point', coordinates: stop.location },
          })),
        },
      });
      map.addLayer({
        id: 'stops',
        type: 'circle',
        source: 'stops',
        paint: {
          'circle-radius': 6,
          'circle-color': '#fafaf7',
          'circle-stroke-color': '#16181a',
          'circle-stroke-width': 3,
        },
      });
    });

    return () => {
      map.remove();
      mapRef.current = null;
      busMarker.current = null;
    };
  }, [route.id]);

  const lng = bus?.[0];
  const lat = bus?.[1];
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lng === undefined || lat === undefined) {
      busMarker.current?.remove();
      busMarker.current = null;
      return;
    }
    if (!busMarker.current) {
      const element = document.createElement('div');
      element.className = 'bus-marker';
      busMarker.current = new maplibregl.Marker({ element }).setLngLat([lng, lat]).addTo(map);
    }
    busMarker.current.setLngLat([lng, lat]);
    busMarker.current.getElement().classList.toggle('bus-marker-stale', !isLive);
  }, [lng, lat, isLive, route.id]);

  return (
    <div className="map-frame">
      {failed && <p className="notice map-notice">{t('route.mapFailed')}</p>}
      <div ref={container} className="map" role="region" aria-label={t('route.map')} />
    </div>
  );
}
