import type { Coordinates, RouteDraft } from '@kitnidoor/shared';
import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Pin } from '../stage/Pin.tsx';
import { inMetres, isOnMap, useMapAnswers, useScene, useStage } from '../stage/stage.ts';
import type { Tool } from './RouteEditor.tsx';

/** More handles than this make the map slow and impossible to use. */
const MAX_HANDLES = 150;

interface Props {
  draft: RouteDraft;
  tool: Tool;
  /** The map shows all of these again when they are a new list. */
  fit: Coordinates[];
  onAdd: (at: Coordinates) => void;
  onMove: (tool: Tool, index: number, to: Coordinates) => void;
}

/** Draws the draft on the map of the page, with handles to change it. */
export function EditorMap({ draft, tool, fit, onAdd, onMove }: Props) {
  const { map, isReady, pins } = useStage();
  const { path, stops, color } = draft;
  const scene = useMemo(
    () => ({
      paths:
        path.length > 1 && path.every(isOnMap)
          ? [
              {
                id: 'draft',
                line: inMetres(path),
                colour: color,
                style: 'solid' as const,
                isQuiet: false,
              },
            ]
          : [],
      marks: [],
      pin: null,
      fit: fit.filter(isOnMap),
    }),
    [path, color, fit],
  );
  useScene(scene);
  useMapAnswers({
    onTap: (at) => {
      if (at) onAdd(at);
      return true;
    },
  });

  /** The middle of the part of the map that no panel covers. For people without a mouse. */
  const addAtCross = () => {
    const box = pins?.getBoundingClientRect();
    const cross = pins?.querySelector('.crosshair')?.getBoundingClientRect();
    if (!box || !cross) return;
    const px = cross.left + cross.width / 2 - box.left;
    const py = cross.top + cross.height / 2 - box.top;
    const at = map.current?.placeAt(px, py);
    if (at) onAdd([at.lng, at.lat]);
  };

  if (!isReady || !pins) return null;
  return (
    <>
      {tool === 'line' &&
        path.length <= MAX_HANDLES &&
        path.map((at, index) => (
          <Pin
            key={`line ${index}`}
            at={at}
            className="line-handle"
            handle={{
              label: `Line point ${index + 1}`,
              onMove: (to) => onMove('line', index, to),
            }}
          />
        ))}
      {stops.map((stop, index) => (
        <Pin
          key={`stop ${index}`}
          at={stop.location}
          className="stop-handle"
          handle={{
            label: `${index + 1}: ${stop.name || 'stop without a name'}, on the map`,
            onMove: (to) => onMove('stops', index, to),
          }}
        >
          {index + 1}
        </Pin>
      ))}
      {createPortal(
        <>
          <span className="crosshair" aria-hidden="true" />
          <button type="button" className="map-add" onClick={addAtCross}>
            {tool === 'line' ? 'Add line point here' : 'Add stop here'}
          </button>
        </>,
        pins,
      )}
    </>
  );
}
