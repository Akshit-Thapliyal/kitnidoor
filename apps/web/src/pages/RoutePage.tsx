import { DEMO_SCHOOL_SLUG, isDemo, liveLineSchema, type Stop } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, type CSSProperties } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ApiRequestError, fetchRoute, riderLive } from '../api.ts';
import { ArrivalTime } from '../components/ArrivalTime.tsx';
import { LeaveBy } from '../components/LeaveBy.tsx';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { BusStatus } from '../components/BusStatus.tsx';
import { Icon } from '../components/Icon.tsx';
import { AccessError } from '../components/AccessError.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { RouteStrip } from '../components/RouteStrip.tsx';
import { StopCard } from '../components/StopCard.tsx';
import { formatTime } from '../formatDeparture.ts';
import { useI18n } from '../i18n/index.tsx';
import { arrivalsAt, busNow, minutesOf } from '../live/buses.ts';
import { useLive } from '../live/useLive.ts';
import { useNow } from '../useNow.ts';
import { riderQuery } from './RiderPage.tsx';

// The map library is large, so stops and bus status appear first and the map follows.
const RouteMap = lazy(() => import('../components/RouteMap.tsx'));

/** Often enough to notice a new timetable or the next departure. */
const ROUTE_INTERVAL_MS = 60_000;

/** The chosen stop is in the address, so it can be shared, and remembered on this device. */
function useSelectedStop(routeId: string) {
  const [params, setParams] = useSearchParams();
  const storageKey = `kitnidoor.stop.${routeId}`;
  const inAddress = params.get('stop');
  const select = useCallback(
    (stopId: string | null) => {
      if (stopId) localStorage.setItem(storageKey, stopId);
      else localStorage.removeItem(storageKey);
      setParams(stopId ? { stop: stopId } : {}, { replace: true, preventScrollReset: true });
    },
    [setParams, storageKey],
  );
  return { selectedId: inAddress ?? localStorage.getItem(storageKey), select };
}

export function RoutePage() {
  const { t, language } = useI18n();
  const { slug = '', routeId = '' } = useParams();
  const now = useNow();
  const { selectedId, select } = useSelectedStop(routeId);
  const home = useQuery(riderQuery(slug));
  const query = useQuery({
    queryKey: ['route', slug, routeId],
    queryFn: () => fetchRoute(slug, routeId),
    refetchInterval: ROUTE_INTERVAL_MS,
  });
  const live = useLive(riderLive(slug, routeId), liveLineSchema);

  // An answer such as "not found" means that access was taken away while the page was open.
  const error = live.error instanceof ApiRequestError ? live.error : query.error;
  if (!query.data || error instanceof ApiRequestError) {
    return error ? (
      <div className="page">
        <AccessError error={error} onRetry={() => void query.refetch()} />
      </div>
    ) : (
      <RouteSkeleton />
    );
  }

  const route = query.data;
  const sinceS = Math.max(0, (now - live.dataUpdatedAt) / 1000);
  const buses = live.data?.trips.map((trip) => busNow(trip, sinceS)) ?? [];
  // Once a bus is running, planned times would be about the bus after it.
  const departsAt = live.data?.trips.length === 0 ? route.nextDepartureAt : null;
  const plannedTime = ({ plannedOffsetS }: Stop) =>
    departsAt && plannedOffsetS !== null
      ? formatTime(
          new Date(Date.parse(departsAt) + plannedOffsetS * 1000),
          route.timeZone,
          language,
        )
      : null;
  const noteFor = (at: Stop) => {
    const [next] = live.data ? arrivalsAt(live.data, at.id, sinceS) : [];
    if (!next) return plannedTime(at);
    const minutes = minutesOf(next.etaS);
    return minutes < 1 ? t('eta.now') : t('eta.minutes', { n: minutes });
  };
  const stop = route.stops.find((candidate) => candidate.id === selectedId);

  return (
    <div className="route-page" style={{ '--route': route.color } as CSSProperties}>
      <Suspense fallback={<div className="map-frame skeleton" />}>
        <RouteMap
          route={route}
          buses={buses}
          selectedStopId={stop?.id ?? null}
          onSelectStop={select}
        />
      </Suspense>
      <div className="route-panel">
        <Link className="back" to={`/r/${slug}`} viewTransition>
          <Icon name="back" />
          {home.data?.org.name ?? t('nav.home')}
        </Link>
        <h1 className="route-title">
          <RouteBadge code={route.code} color={route.color} />
          {route.name}
        </h1>
        {live.isError && (
          <p className="notice notice-error" role="alert">
            {t('route.reconnecting')}
          </p>
        )}
        {live.data ? (
          <BusStatus buses={buses} departure={route} now={now} />
        ) : (
          <div className="skeleton skeleton-block" />
        )}
        {stop ? (
          <StopCard
            key={stop.id}
            stop={stop}
            canShare={home.data?.org.visibility === 'public'}
            onClose={() => select(null)}
          >
            <ArrivalTime
              live={live.data}
              sinceS={sinceS}
              stopId={stop.id}
              plannedAt={plannedTime(stop)}
            />
            <LeaveBy
              // Another stop starts with its own state.
              key={stop.id}
              live={live.data}
              sinceS={sinceS}
              stopId={stop.id}
              timeZone={route.timeZone}
              address={{ slug, lineId: route.id }}
            />
          </StopCard>
        ) : (
          <p className="hint">{t('stop.choose')}</p>
        )}
        {isDemo(slug) && (
          <DemoNotice slug={slug} view={slug === DEMO_SCHOOL_SLUG ? 'parent' : 'rider'} isShort />
        )}
        <h2>{t(departsAt ? 'departure.planned' : 'common.stops')}</h2>
        <RouteStrip
          stops={route.stops}
          selectedStopId={stop?.id ?? null}
          onSelect={select}
          buses={buses}
          noteFor={noteFor}
        />
      </div>
    </div>
  );
}

function RouteSkeleton() {
  const { t } = useI18n();
  return (
    <div className="route-page">
      <div className="map-frame skeleton" />
      <div className="route-panel">
        <p className="visually-hidden" role="status">
          {t('common.loading')}
        </p>
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-block" />
        <div className="skeleton skeleton-block" />
      </div>
    </div>
  );
}
