import type { Point } from '@kitnidoor/map';
import { lazy, Suspense, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { toHash } from '../city/address.ts';
import { projection } from '../city/area.ts';
import { useRoutes } from '../city/useRoutes.ts';
import { formatDuration, formatLength } from '../city/wording.ts';
import { Icon } from '../components/Icon.tsx';
import { Rolling } from '../components/Rolling.tsx';
import { useI18n } from '../i18n/index.tsx';
import { placeOf, PLACES, widthFor, type PlaceKey } from './places.ts';

const HowFarMap = lazy(() =>
  import('./HowFarMap.tsx').then(({ HowFarMap }) => ({ default: HowFarMap })),
);
const MODES = ['car', 'scooter', 'foot'] as const;
/** In metres on the map. Kept, so that the same place is the same object each time. */
const POINTS = new Map<PlaceKey, Point>(
  PLACES.map(({ key, lng, lat }) => [key, projection.toMetres(lng, lat)]),
);

/** The name of the app is a question. Here it is asked, and our own router answers. */
export function HowFar() {
  const { t } = useI18n();
  const [{ from, to }, setTrip] = useState<{ from: PlaceKey; to: PlaceKey }>({
    from: 'city.clockTower',
    to: 'city.mussoorie',
  });
  const [start, goal] = [POINTS.get(from) ?? null, POINTS.get(to) ?? null];
  const car = useRoutes(start, goal, 'car', null, 0);
  const scooter = useRoutes(start, goal, 'scooter', null, 0);
  const foot = useRoutes(start, goal, 'foot', null, 0);
  const answers = { car, scooter, foot };
  const way = Array.isArray(car.data) ? car.data[0] : undefined;
  const hasFailed = car.isError || (car.data !== undefined && !way);

  /** Choosing the place on the other side turns the trip around. */
  const choose = (side: 'from' | 'to', key: PlaceKey) =>
    setTrip((old) =>
      old[side === 'from' ? 'to' : 'from'] === key
        ? { from: old.to, to: old.from }
        : { ...old, [side]: key },
    );
  const picker = (side: 'from' | 'to', chosen: PlaceKey) => (
    <div>
      <label htmlFor={`far-${side}`}>{t(`way.${side}`)}</label>
      <select
        id={`far-${side}`}
        value={chosen}
        onChange={(event) => choose(side, event.target.value as PlaceKey)}
      >
        {PLACES.map(({ key }) => (
          <option key={key} value={key}>
            {t(key)}
          </option>
        ))}
      </select>
    </div>
  );
  const place = (key: PlaceKey) => {
    const { lng, lat } = placeOf(key);
    return { lng, lat };
  };
  const address = toHash({
    view: null,
    from: place(from),
    to: place(to),
    by: 'car',
    hasLines: false,
    hasTraffic: false,
  });

  return (
    <section className="far">
      <Suspense fallback={null}>
        <HowFarMap way={way?.line ?? null} />
      </Suspense>
      <div className="far-text">
        <h1 style={{ '--far': `${widthFor(way?.lengthM ?? 30_000)}%` } as CSSProperties}>
          {t('home.kitni')} <span>{t('home.door')}</span>
        </h1>
        <p className="far-lead">{t('home.lead')}</p>
        <div className="far-trip">
          {picker('from', from)}
          {picker('to', to)}
        </div>
        <div className="far-answer" aria-live="polite" aria-busy={car.isPending}>
          {hasFailed ? (
            <p>
              {t('way.failed')}{' '}
              <button type="button" onClick={() => void car.refetch()}>
                {t('common.retry')}
              </button>
            </p>
          ) : (
            <>
              <p className="far-length">
                {way ? <Rolling text={formatLength(way.lengthM, t)} /> : t('home.asking')}
              </p>
              <dl>
                {MODES.map((mode) => {
                  const found = answers[mode].data;
                  const best = Array.isArray(found) ? found[0] : undefined;
                  return (
                    <div key={mode}>
                      <dt>{t(`mode.${mode}`)}</dt>
                      <dd>{best ? formatDuration(best.seconds, t) : '–'}</dd>
                    </div>
                  );
                })}
              </dl>
            </>
          )}
        </div>
        <p className="far-doors">
          <Link className="button primary" to={`/dehradun${address}`}>
            {t('home.openTrip')}
            <Icon name="forward" />
          </Link>
          <Link className="far-only" to="/dehradun">
            {t('landing.map')}
          </Link>
        </p>
      </div>
    </section>
  );
}
