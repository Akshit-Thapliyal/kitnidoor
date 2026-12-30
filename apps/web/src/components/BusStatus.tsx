import { freshnessOf, type RouteDetail } from '@kitnidoor/shared';
import { formatDeparture } from '../formatDeparture.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';

interface Props {
  route: Pick<RouteDetail, 'latestPosition' | 'nextDepartureAt' | 'timeZone'>;
  /** Seconds since the server worked out the age, so the text keeps counting between updates. */
  sinceFetchS: number;
  now: number;
}

export function BusStatus({ route, sinceFetchS, now }: Props) {
  const { t } = useI18n();
  const position = route.latestPosition;
  const ageS = position ? position.ageS + sinceFetchS : Infinity;
  const freshness = freshnessOf(ageS);
  if (!position || freshness === 'lost') {
    // A position from days ago says nothing about the next bus.
    const isRecent = position && ageS < 60 * 60;
    return (
      <section className="status status-none">
        <h2>{t(isRecent ? 'route.lost' : 'route.none')}</h2>
        {isRecent && <p>{t('route.lostDetail', { ago: formatAgo(ageS, t) })}</p>}
        <NextDeparture route={route} now={now} />
      </section>
    );
  }
  const ago = formatAgo(ageS, t);
  return (
    <section className={`status status-${freshness}`}>
      <h2>{freshness === 'live' ? t('route.live') : t('route.lastSeen', { ago })}</h2>
      {freshness === 'live' && <p>{t('route.updated', { ago })}</p>}
    </section>
  );
}

function NextDeparture({ route, now }: Pick<Props, 'route' | 'now'>) {
  const { t, language } = useI18n();
  if (!route.nextDepartureAt) return <p>{t('route.noneDetail')}</p>;
  const { text, isToday } = formatDeparture(
    new Date(route.nextDepartureAt),
    new Date(now),
    route.timeZone,
    language,
    t,
  );
  return <p>{t(isToday ? 'departure.next' : 'departure.nextLater', { when: text })}</p>;
}
