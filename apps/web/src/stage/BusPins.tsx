import { useEffect } from 'react';
import type { Bus } from '../live/buses.ts';
import { Pin } from './Pin.tsx';
import { useStage } from './stage.ts';

/** Room that a bus's name takes on the map, in pixels. */
const [NAME_WIDTH, NAME_HEIGHT] = [84, 28];

/** Buses that glide along their road. Old positions are gray, dashed and say so in the panel. */
export function BusPins({ buses, withNames = false }: { buses: Bus[]; withNames?: boolean }) {
  const { map, pins, onMove } = useStage();
  const located = buses.flatMap((bus) =>
    bus.location ? [{ ...bus, location: bus.location }] : [],
  );
  const key = JSON.stringify(located.map(({ id, location }) => [id, location]));

  // Names that would cover each other are hidden. Coming closer brings them back.
  useEffect(() => {
    if (!withNames || !pins) return undefined;
    const places = JSON.parse(key) as [string, [number, number]][];
    const separate = () => {
      const taken: { x: number; y: number }[] = [];
      for (const [id, location] of places) {
        const seen = map.current?.screenOf(...location);
        const isFree =
          seen !== null &&
          seen !== undefined &&
          taken.every(
            ({ x, y }) => Math.abs(x - seen.x) > NAME_WIDTH || Math.abs(y - seen.y) > NAME_HEIGHT,
          );
        pins.querySelector(`[data-bus="${id}"]`)?.classList.toggle('is-hidden', !isFree);
        if (isFree) taken.push(seen);
      }
    };
    separate();
    return onMove(separate);
  }, [map, pins, onMove, withNames, key]);

  return located.map(({ id, vehicle, location, headingDeg, freshness }) => (
    <Pin
      key={id}
      at={location}
      className={freshness === 'live' ? 'bus-pin' : 'bus-pin bus-pin-old'}
      isGliding
    >
      <i aria-hidden="true">
        {headingDeg !== null && (
          <svg viewBox="0 0 24 24" style={{ rotate: `${headingDeg}deg` }}>
            <path d="M12 4l6 15-6-4-6 4z" />
          </svg>
        )}
      </i>
      {withNames && <span data-bus={id}>{vehicle}</span>}
    </Pin>
  ));
}
