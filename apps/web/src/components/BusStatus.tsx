import { freshnessOf, type RouteDetail } from '@kitnidoor/shared';
import { formatAgo, useI18n } from '../i18n/index.tsx';

interface Props {
  position: RouteDetail['latestPosition'];
  /** Seconds since the server worked out the age, so the text keeps counting between updates. */
  sinceFetchS: number;
}

export function BusStatus({ position, sinceFetchS }: Props) {
  const { t } = useI18n();
  if (!position) {
    return (
      <section className="status status-none">
        <h2>{t('route.none')}</h2>
        <p>{t('route.noneDetail')}</p>
      </section>
    );
  }

  const ageS = position.ageS + sinceFetchS;
  const ago = formatAgo(ageS, t);
  const freshness = freshnessOf(ageS);
  if (freshness === 'lost') {
    return (
      <section className="status status-none">
        <h2>{t('route.lost')}</h2>
        <p>{t('route.lostDetail', { ago })}</p>
      </section>
    );
  }
  return (
    <section className={`status status-${freshness}`}>
      <h2>{freshness === 'live' ? t('route.live') : t('route.lastSeen', { ago })}</h2>
      {freshness === 'live' && <p>{t('route.updated', { ago })}</p>}
    </section>
  );
}
