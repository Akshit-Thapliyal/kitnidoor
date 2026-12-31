import { Marker, type Map as MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import type { Bus } from '../live/buses.ts';
import { glide } from './baseMap.ts';

interface Shown {
  marker: Marker;
  stopGliding: () => void;
}

function createElement(): HTMLElement {
  const element = document.createElement('div');
  element.className = 'bus-marker';
  element.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l6 15-6-4-6 4z"/></svg><span></span>';
  return element;
}

/** Room that a bus's name takes on the map, in pixels. */
const NAME_WIDTH = 76;
const NAME_HEIGHT = 26;

/** Hides names that would cover each other. Zooming in brings them back. */
function separateNames(map: MapLibreMap, markers: Iterable<Shown>): void {
  const taken: { x: number; y: number }[] = [];
  for (const { marker } of markers) {
    const { x, y } = map.project(marker.getLngLat());
    const isFree = taken.every(
      (other) => Math.abs(other.x - x) > NAME_WIDTH || Math.abs(other.y - y) > NAME_HEIGHT,
    );
    marker.getElement().querySelector('span')?.classList.toggle('is-hidden', !isFree);
    if (isFree) taken.push({ x, y });
  }
}

/** Keeps one marker per bus on the map. Buses glide to their new place. */
export function useBusMarkers(map: MapLibreMap | null, buses: Bus[], withNames = false): void {
  const shown = useRef(new Map<string, Shown>());

  useEffect(() => {
    const markers = shown.current;
    return () => {
      for (const { marker, stopGliding } of markers.values()) {
        stopGliding();
        marker.remove();
      }
      markers.clear();
    };
  }, [map]);

  // Ages change every second. Only a change that can be seen should touch the map.
  const key = JSON.stringify(
    buses.flatMap(({ id, vehicle, location, headingDeg, freshness }) =>
      location ? [{ id, vehicle, location, headingDeg, isLive: freshness === 'live' }] : [],
    ),
  );
  useEffect(() => {
    if (!map) return;
    const markers = shown.current;
    const visible = JSON.parse(key) as (Pick<Bus, 'id' | 'vehicle' | 'headingDeg'> & {
      location: [number, number];
      isLive: boolean;
    })[];
    for (const [id, { marker, stopGliding }] of markers) {
      if (visible.some((bus) => bus.id === id)) continue;
      stopGliding();
      marker.remove();
      markers.delete(id);
    }
    for (const { id, vehicle, location, headingDeg, isLive } of visible) {
      const known = markers.get(id);
      const marker =
        known?.marker ?? new Marker({ element: createElement() }).setLngLat(location).addTo(map);
      known?.stopGliding();
      const isSamePlace =
        marker.getLngLat().lng === location[0] && marker.getLngLat().lat === location[1];
      const stopGliding = isSamePlace ? () => undefined : glide(marker, location);
      markers.set(id, { marker, stopGliding });

      const element = marker.getElement();
      element.classList.toggle('bus-marker-stale', !isLive);
      element.classList.toggle('bus-marker-turned', headingDeg !== null);
      element.style.setProperty('--heading', `${headingDeg ?? 0}deg`);
      const name = element.querySelector('span');
      if (name) name.textContent = withNames ? vehicle : '';
    }
    if (withNames) separateNames(map, markers.values());
  }, [map, key, withNames]);

  useEffect(() => {
    if (!map || !withNames) return;
    const separate = () => separateNames(map, shown.current.values());
    map.on('move', separate);
    return () => {
      map.off('move', separate);
    };
  }, [map, withNames]);
}
