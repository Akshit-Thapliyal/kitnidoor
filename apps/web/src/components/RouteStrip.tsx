import type { Stop } from '@kitnidoor/shared';
import { type CSSProperties } from 'react';
import { useI18n } from '../i18n/index.tsx';
import type { Bus } from '../live/buses.ts';

interface Props {
  stops: Stop[];
  selectedStopId: string | null;
  onSelect: (stopId: string) => void;
  /** Buses whose place on the route is not known are left out. */
  buses: Pick<Bus, 'id' | 'distanceM' | 'freshness'>[];
  /** Replaces the distance next to a stop, for example with an arrival time. */
  noteFor?: (stop: Stop) => string | null;
}

/** Where the bus is, counted in rows: 1.5 is halfway between the second and third stop. */
export function busRow(stops: Pick<Stop, 'distanceM'>[], busDistanceM: number): number {
  const next = stops.findIndex((stop) => stop.distanceM > busDistanceM);
  if (next === -1) return stops.length - 1;
  const from = stops[next - 1];
  const to = stops[next];
  if (!from || !to) return 0;
  return next - 1 + (busDistanceM - from.distanceM) / (to.distanceM - from.distanceM);
}

/** The signature of the app: the same line of stops on every screen, with the bus moving along it. */
export function RouteStrip({ stops, selectedStopId, onSelect, buses, noteFor }: Props) {
  const { t } = useI18n();
  const rows = buses.flatMap(({ id, distanceM, freshness }) =>
    distanceM === null ? [] : [{ id, row: busRow(stops, distanceM), isLive: freshness === 'live' }],
  );
  // A stop is behind only if no bus is still to come.
  const lastRow = Math.min(...rows.map(({ row }) => row));
  return (
    <div className="strip-frame">
      <ol className="strip">
        {stops.map((stop, index) => (
          <li
            key={stop.id}
            className={Number.isFinite(lastRow) && index < lastRow ? 'passed' : undefined}
          >
            <button
              type="button"
              aria-pressed={stop.id === selectedStopId}
              onClick={() => onSelect(stop.id)}
            >
              <span className="stop-name">{stop.name}</span>
              <span className="muted">
                {noteFor?.(stop) ?? t('route.length', { km: (stop.distanceM / 1000).toFixed(1) })}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {rows.map(({ id, row, isLive }) => (
        <span
          key={id}
          className={`strip-bus ${isLive ? '' : 'strip-bus-stale'}`}
          style={{ '--row': row } as CSSProperties}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
