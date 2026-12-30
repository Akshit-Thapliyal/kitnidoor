import type { Stop } from '@kitnidoor/shared';
import { type CSSProperties } from 'react';
import { useI18n } from '../i18n/index.tsx';

interface Props {
  stops: Stop[];
  selectedStopId: string | null;
  onSelect: (stopId: string) => void;
  /** How far along the route the bus is, or null to leave it out. */
  busDistanceM: number | null;
  isLive: boolean;
  /** Replaces the distance next to a stop, for example with a planned time. */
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
export function RouteStrip({
  stops,
  selectedStopId,
  onSelect,
  busDistanceM,
  isLive,
  noteFor,
}: Props) {
  const { t } = useI18n();
  const row = busDistanceM === null ? null : busRow(stops, busDistanceM);
  return (
    <div className="strip-frame">
      <ol className="strip">
        {stops.map((stop, index) => (
          <li key={stop.id} className={row !== null && index < row ? 'passed' : undefined}>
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
      {row !== null && (
        <span
          className={`strip-bus ${isLive ? '' : 'strip-bus-stale'}`}
          style={{ '--row': row } as CSSProperties}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
