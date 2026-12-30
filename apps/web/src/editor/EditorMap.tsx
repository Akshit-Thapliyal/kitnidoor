import type { Coordinates, RouteDraft } from '@kitnidoor/shared';
import { Marker, type MapMouseEvent } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { boundsOf, prefersReducedMotion, ROUTE_PADDING, showPaths } from '../map/baseMap.ts';
import { useMap } from '../map/useMap.ts';
import type { Tool } from './RouteEditor.tsx';

/** More handles than this make the map slow and impossible to use. */
const MAX_HANDLES = 150;

interface Props {
  draft: RouteDraft;
  tool: Tool;
  /** Changes when the map should move to show the whole route again. */
  fitKey: number;
  onAdd: (at: Coordinates) => void;
  onMove: (tool: Tool, index: number, to: Coordinates) => void;
}

export default function EditorMap({ draft, tool, fitKey, onAdd, onMove }: Props) {
  const { container, map, failed } = useMap(draft.path, false);
  const { path, stops, color } = draft;
  const handlers = useRef({ onAdd, onMove });
  useEffect(() => {
    handlers.current = { onAdd, onMove };
  });

  useEffect(() => {
    if (map) showPaths(map, [{ path, color }]);
  }, [map, path, color]);

  const latestPath = useRef(path);
  useEffect(() => {
    latestPath.current = path;
  }, [path]);
  useEffect(() => {
    if (!map || fitKey === 0 || latestPath.current.length < 2) return;
    map.fitBounds(boundsOf(latestPath.current), {
      padding: ROUTE_PADDING,
      duration: prefersReducedMotion() ? 0 : 700,
    });
  }, [map, fitKey]);

  useEffect(() => {
    if (!map) return;
    const add = ({ lngLat }: MapMouseEvent) => handlers.current.onAdd([lngLat.lng, lngLat.lat]);
    map.on('click', add);
    return () => {
      map.off('click', add);
    };
  }, [map]);

  useEffect(() => {
    if (!map) return;
    const place = (kind: Tool, index: number, at: Coordinates, element: HTMLElement) => {
      // Pressing a handle should not also add a point below it.
      element.addEventListener('click', (event) => event.stopPropagation());
      const marker = new Marker({ element, draggable: true }).setLngLat(at).addTo(map);
      marker.on('dragend', () => {
        const { lng, lat } = marker.getLngLat();
        handlers.current.onMove(kind, index, [lng, lat]);
      });
      return marker;
    };
    const handle = (className: string, text = '') => {
      const element = document.createElement('div');
      element.className = className;
      element.textContent = text;
      return element;
    };
    const points =
      tool === 'line' && path.length <= MAX_HANDLES
        ? path.map((at, index) => place('line', index, at, handle('line-handle')))
        : [];
    const stopMarkers = stops.map((stop, index) =>
      place('stops', index, stop.location, handle('stop-handle', String(index + 1))),
    );
    return () => {
      for (const marker of [...points, ...stopMarkers]) marker.remove();
    };
  }, [map, tool, path, stops]);

  const addAtCentre = () => {
    if (!map) return;
    const { lng, lat } = map.getCenter();
    onAdd([lng, lat]);
  };

  return (
    <div className="map-frame">
      {failed && (
        <p className="notice map-notice">
          The map could not load. You can still add places by their coordinates.
        </p>
      )}
      <div ref={container} className="map" role="region" aria-label="Map for drawing the route" />
      {map && (
        <>
          <span className="crosshair" aria-hidden="true" />
          <button type="button" className="map-add" onClick={addAtCentre}>
            {tool === 'line' ? 'Add line point here' : 'Add stop here'}
          </button>
        </>
      )}
    </div>
  );
}
