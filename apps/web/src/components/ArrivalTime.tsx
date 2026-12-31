import { RELIABLE_TRIPS } from '@kitnidoor/eta';
import type { LiveLine } from '@kitnidoor/shared';
import { Link } from 'react-router';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { Rolling } from './Rolling.tsx';
import { arrivalsAt, busNow, hasPassed, minutesOf } from '../live/buses.ts';

interface Props {
  live: LiveLine | undefined;
  /** Seconds since the server sent `live`. */
  sinceS: number;
  stopId: string;
  /** The planned time of the next departure at this stop, if no bus is running. */
  plannedAt: string | null;
}

/** The answer people open the app for, so it is the largest thing on the page. */
export function ArrivalTime({ live, sinceS, stopId, plannedAt }: Props) {
  const { t } = useI18n();
  // "No arrival time" would be wrong while the answer is still on its way.
  if (!live) return <div className="skeleton skeleton-title" />;
  const [next, after] = arrivalsAt(live, stopId, sinceS);
  if (!next) {
    const passed = hasPassed(live, stopId);
    const text = passed ? t('stop.passed') : (plannedAt ?? t('eta.none'));
    return (
      <p className={passed || !plannedAt ? 'big-fact' : 'eta'} role="status">
        {text}
      </p>
    );
  }
  const trip = live.trips.find(({ id }) => id === next.tripId);
  const ageS = trip ? busNow(trip, sinceS).ageS : null;
  const basis = trip?.basis ?? { method: 'distance', tripCount: 0 };
  const isLearning = basis.method !== 'history' && basis.tripCount > 0;
  const minutes = minutesOf(next.etaS);
  const from = minutesOf(next.earliestS);
  const to = Math.max(1, Math.ceil(next.latestS / 60));
  return (
    <>
      <p className={`eta ${next.isLive ? 'eta-live' : ''}`} role="status">
        <Rolling text={minutes < 1 ? t('eta.now') : t('eta.minutes', { n: minutes })} />
      </p>
      <p>{from < 1 ? t('eta.upTo', { to }) : t('eta.range', { from, to })}</p>
      <p className="muted">
        {!next.isLive && ageS !== null
          ? t('eta.lastSeen', { ago: formatAgo(ageS, t) })
          : isLearning
            ? t('eta.learning', { n: basis.tripCount, needed: RELIABLE_TRIPS })
            : t(`eta.${basis.method}`, { n: basis.tripCount })}{' '}
        <Link to="/accuracy">{t('eta.accuracy')}</Link>
      </p>
      {basis.method === 'roads' && (
        <p className="muted">
          <a href="https://reclaim.city" target="_blank" rel="noreferrer">
            {t('eta.roadsCredit')}
          </a>
        </p>
      )}
      {after && <p>{t('eta.next', { n: minutesOf(after.etaS), bus: after.vehicle })}</p>}
    </>
  );
}
