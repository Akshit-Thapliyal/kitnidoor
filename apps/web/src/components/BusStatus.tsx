import { formatDeparture } from '../formatDeparture.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import type { Bus } from '../live/buses.ts';

interface Departure {
  nextDepartureAt: string | null;
  timeZone: string;
}
interface Props {
  buses: Bus[];
  departure: Departure;
  now: number;
}

/** One sentence about the buses that are out. */
export function BusStatus({ buses, departure, now }: Props) {
  const { t } = useI18n();
  // The bus with the newest point says the most.
  const [bus] = [...buses].sort((a, b) => (a.ageS ?? Infinity) - (b.ageS ?? Infinity));
  if (!bus) {
    return (
      <Status kind="none" title={t('route.none')}>
        <NextDeparture departure={departure} now={now} />
      </Status>
    );
  }
  if (bus.ageS === null) {
    return (
      <Status kind="none" title={t('route.finding')}>
        {t('route.findingDetail')}
      </Status>
    );
  }
  const ago = formatAgo(bus.ageS, t);
  if (bus.freshness === 'lost') {
    return (
      <Status kind="none" title={t('route.lost')}>
        {t('route.lostDetail', { ago })}
      </Status>
    );
  }
  if (bus.isOffRoute) {
    return (
      <Status kind={bus.freshness} title={t('route.offRoute')}>
        {t('route.offRouteDetail')}
      </Status>
    );
  }
  if (bus.freshness === 'stale')
    return <Status kind="stale" title={t('route.lastSeen', { ago })} />;
  const running = buses.filter(({ freshness }) => freshness === 'live').length;
  return (
    <Status kind="live" title={t('route.live')}>
      {running > 1 && `${t('route.buses', { n: running })} · `}
      {t('route.updated', { ago })}
    </Status>
  );
}

interface StatusProps {
  kind: 'live' | 'stale' | 'none';
  title: string;
  children?: React.ReactNode;
}

const Status = ({ kind, title, children }: StatusProps) => (
  <section className={`status status-${kind}`}>
    <h2>{title}</h2>
    {children && <p>{children}</p>}
  </section>
);

function NextDeparture({ departure, now }: { departure: Departure; now: number }) {
  const { t, language } = useI18n();
  if (!departure.nextDepartureAt) return t('route.noneDetail');
  const { text, isToday } = formatDeparture(
    new Date(departure.nextDepartureAt),
    new Date(now),
    departure.timeZone,
    language,
    t,
  );
  return t(isToday ? 'departure.next' : 'departure.nextLater', { when: text });
}
