import { DEMO_SLUG, liveOrgSchema, type Coordinates } from '@kitnidoor/shared';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo, type CSSProperties } from 'react';
import { demoLive, fetchRiderHome, fetchRoute } from '../api.ts';
import { useLive } from '../live/useLive.ts';

const SIZE = 1000;
const MARGIN = 60;

/** Flat drawing coordinates for a small area. Longitudes are closer together than latitudes. */
function fit(points: Coordinates[]) {
  const squeeze = Math.cos(((points[0]?.[1] ?? 0) * Math.PI) / 180);
  const xs = points.map(([lng]) => lng * squeeze);
  const ys = points.map(([, lat]) => lat);
  const west = Math.min(...xs);
  const north = Math.max(...ys);
  const width = Math.max(...xs) - west;
  const height = north - Math.min(...ys);
  const scale = (SIZE - 2 * MARGIN) / Math.max(width, height);
  const left = (SIZE - width * scale) / 2;
  const top = (SIZE - height * scale) / 2;
  return ([lng, lat]: Coordinates) => ({
    x: Math.round((left + (lng * squeeze - west) * scale) * 10) / 10,
    y: Math.round((top + (north - lat) * scale) * 10) / 10,
  });
}

/**
 * The demo's routes and buses as a drawing. It is the live state and not an animation, but far
 * lighter than a real map. For screen readers, the board beside it says the same in words.
 */
export function HeroMap() {
  const home = useQuery({
    queryKey: ['rider', DEMO_SLUG],
    queryFn: () => fetchRiderHome(DEMO_SLUG),
    staleTime: 60_000,
  });
  const routes = useQueries({
    queries: (home.data?.routes ?? []).map(({ id }) => ({
      queryKey: ['route', DEMO_SLUG, id],
      queryFn: () => fetchRoute(DEMO_SLUG, id),
      staleTime: 60_000,
    })),
    combine: (results) => results.flatMap(({ data }) => data ?? []),
  });
  const live = useLive(demoLive(DEMO_SLUG), liveOrgSchema);
  const isComplete = routes.length > 0 && routes.length === home.data?.routes.length;

  const drawing = useMemo(() => {
    if (!isComplete) return null;
    const place = fit(routes.flatMap(({ path }) => path));
    const lines = routes.map(({ id, color, path }) => ({
      id,
      color,
      points: path
        .map((point) => place(point))
        .map(({ x, y }) => `${x},${y}`)
        .join(' '),
    }));
    const stops = new Map(
      routes.flatMap(({ stops: own }) => own.map(({ name, location }) => [name, place(location)])),
    );
    return { place, lines, stops: [...stops] };
  }, [isComplete, routes]);

  return (
    <div className="hero-map" aria-hidden="true">
      {drawing && (
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} preserveAspectRatio="xMidYMid meet">
          {drawing.lines.map(({ id, color, points }, index) => (
            <g key={id} style={{ '--order': index, color } as CSSProperties}>
              <polyline className="hero-glow" points={points} />
              <polyline className="hero-line" points={points} pathLength={1} />
            </g>
          ))}
          {drawing.stops.map(([name, { x, y }]) => (
            <circle key={name} className="hero-stop" cx={x} cy={y} r={6} />
          ))}
          {live.data?.trips.map(({ id, position }) => {
            if (!position) return null;
            const { x, y } = drawing.place(position.location);
            return (
              <g key={id} className="hero-bus" style={{ transform: `translate(${x}px, ${y}px)` }}>
                <circle className="hero-ping" r={13} />
                <circle r={13} />
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
