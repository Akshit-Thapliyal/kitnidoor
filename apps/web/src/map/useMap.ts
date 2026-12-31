import type { Coordinates } from '@kitnidoor/shared';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { addRouteLayers, calmColours, createMap, setLabelLanguage } from './baseMap.ts';

interface MapState {
  container: RefObject<HTMLDivElement | null>;
  /** Null until the map is ready to draw on. */
  map: MapLibreMap | null;
  failed: boolean;
}

/** Creates a map that lives as long as the component. A new `resetKey` makes a new map. */
export function useMap(path: Coordinates[], shareScrolling: boolean, resetKey = ''): MapState {
  const { language } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  const firstPath = useRef(path);
  useEffect(() => {
    firstPath.current = path;
  });

  useEffect(() => {
    if (!container.current) return;
    let created: MapLibreMap;
    try {
      created = createMap({
        container: container.current,
        path: firstPath.current,
        shareScrolling,
      });
    } catch {
      setFailed(true);
      return;
    }
    const frame = container.current.parentElement;
    frame?.classList.add('map-loading');
    void created.once('idle', () => frame?.classList.remove('map-loading'));
    let isLoaded = false;
    created.on('error', () => {
      // A single missing tile is not worth a message. A map that never starts is.
      if (!isLoaded) setFailed(true);
    });
    created.on('load', () => {
      isLoaded = true;
      calmColours(created);
      addRouteLayers(created);
      setFailed(false);
      setMap(created);
    });
    return () => {
      setMap(null);
      created.remove();
    };
  }, [shareScrolling, resetKey]);

  useEffect(() => {
    if (map) setLabelLanguage(map, language);
  }, [map, language]);

  return { container, map, failed };
}
