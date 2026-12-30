import 'maplibre-gl/dist/maplibre-gl.css';
import type { Coordinates } from '@kitnidoor/shared';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { DELHI, MAP_STYLE } from '../config.ts';
import type { Language } from '../i18n/index.tsx';

// The map prepares its tiles in a background worker. Vite gives that file its final address.
maplibregl.setWorkerUrl(workerUrl);

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Keeps the whole route clear of the buttons and of the map credits at the bottom. */
export const ROUTE_PADDING = { top: 40, right: 64, bottom: 56, left: 40 };

interface Options {
  container: HTMLElement;
  path: Coordinates[];
  /** True where the map sits inside a page that scrolls, so that one finger scrolls the page. */
  shareScrolling: boolean;
}

/** Throws on old phones without WebGL, which cannot draw the map. */
export function createMap({ container, path, shareScrolling }: Options): maplibregl.Map {
  const map = new maplibregl.Map({
    container,
    style: MAP_STYLE,
    ...(path.length >= 2
      ? { bounds: boundsOf(path), fitBoundsOptions: { padding: ROUTE_PADDING } }
      : { center: path[0] ?? DELHI, zoom: 11 }),
    cooperativeGestures: shareScrolling,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
  return map;
}

export function boundsOf(path: Coordinates[]): maplibregl.LngLatBounds {
  const bounds = new maplibregl.LngLatBounds();
  for (const coordinates of path) bounds.extend(coordinates);
  return bounds;
}

/** Shows place and road names in the reader's language, where OpenStreetMap has them. */
export function setLabelLanguage(map: maplibregl.Map, language: Language): void {
  for (const layer of map.getStyle().layers) {
    if (layer.type !== 'symbol') continue;
    // Road numbers such as "NH 44" are not names and stay as they are.
    if (!JSON.stringify(layer.layout?.['text-field'] ?? '').includes('"name')) continue;
    map.setLayoutProperty(layer.id, 'text-field', [
      'coalesce',
      ['get', language === 'hi' ? 'name:hi' : 'name:en'],
      ['get', 'name:latin'],
      ['get', 'name'],
    ]);
  }
}

const EMPTY = { type: 'FeatureCollection', features: [] } as const;

function arrowImage(): ImageData | null {
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.strokeStyle = '#fafaf7';
  context.lineWidth = 4;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(9, 6);
  context.lineTo(16, 12);
  context.lineTo(9, 18);
  context.stroke();
  return context.getImageData(0, 0, size, size);
}

/** Adds the empty route and stop layers. Call once, after the map has loaded. */
export function addRouteLayers(map: maplibregl.Map): void {
  map.addSource('route', { type: 'geojson', data: EMPTY });
  map.addSource('stops', { type: 'geojson', data: EMPTY });
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  const width = (base: number): maplibregl.ExpressionSpecification => [
    'interpolate',
    ['linear'],
    ['zoom'],
    10,
    base,
    16,
    base * 2,
  ];
  map.addLayer({
    id: 'route-outline',
    type: 'line',
    source: 'route',
    layout,
    paint: { 'line-color': '#fafaf7', 'line-width': width(8) },
  });
  map.addLayer({
    id: 'route',
    type: 'line',
    source: 'route',
    layout,
    paint: { 'line-color': ['get', 'color'], 'line-width': width(5) },
  });
  const arrow = arrowImage();
  if (arrow) {
    // The map style has its own image called "arrow".
    map.addImage('route-arrow', arrow, { pixelRatio: 2 });
    map.addLayer({
      id: 'route-direction',
      type: 'symbol',
      source: 'route',
      minzoom: 12,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 90,
        'icon-image': 'route-arrow',
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
      },
    });
  }
  map.addLayer({
    id: 'stops',
    type: 'circle',
    source: 'stops',
    paint: {
      'circle-radius': ['case', ['get', 'selected'], 10, 6],
      'circle-color': '#fafaf7',
      'circle-stroke-color': '#16181a',
      'circle-stroke-width': ['case', ['get', 'selected'], 5, 3],
      'circle-radius-transition': { duration: 200 },
    },
  });
}

function setData(
  map: maplibregl.Map,
  source: string,
  data: maplibregl.GeoJSONSourceSpecification['data'],
): void {
  const found = map.getSource(source);
  if (found instanceof maplibregl.GeoJSONSource) void found.setData(data);
}

export function showPaths(
  map: maplibregl.Map,
  routes: { path: Coordinates[]; color: string }[],
): void {
  setData(map, 'route', {
    type: 'FeatureCollection',
    features: routes
      .filter(({ path }) => path.length >= 2)
      .map(({ path, color }) => ({
        type: 'Feature',
        properties: { color },
        geometry: { type: 'LineString', coordinates: path },
      })),
  });
}

export function showStops(
  map: maplibregl.Map,
  stops: { id: string; location: Coordinates }[],
  selectedId: string | null,
): void {
  setData(map, 'stops', {
    type: 'FeatureCollection',
    features: stops.map(({ id, location }) => ({
      type: 'Feature',
      properties: { id, selected: id === selectedId },
      geometry: { type: 'Point', coordinates: location },
    })),
  });
}

/** Glides a marker to a new place, so that a bus moves instead of jumping. Returns a stop function. */
export function glide(marker: maplibregl.Marker, to: Coordinates, durationMs = 1500): () => void {
  const from = marker.getLngLat();
  const jumpDegrees = Math.hypot(to[0] - from.lng, to[1] - from.lat);
  // Gliding across a large gap would show the bus driving through buildings.
  if (prefersReducedMotion() || jumpDegrees > 0.02) {
    marker.setLngLat(to);
    return () => undefined;
  }
  const startedAt = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const share = Math.min(1, (now - startedAt) / durationMs);
    const eased = 1 - (1 - share) ** 3;
    marker.setLngLat([
      from.lng + (to[0] - from.lng) * eased,
      from.lat + (to[1] - from.lat) * eased,
    ]);
    if (share < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}
