import { measureLine, placesOnLine } from '@kitnidoor/eta';
import { freshnessOf, type RouteDetail, type Stop } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useCallback, useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { fetchRoute } from '../api.ts';
import { BusStatus } from '../components/BusStatus.tsx';
import { Icon } from '../components/Icon.tsx';
import { LoadError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { RouteStrip } from '../components/RouteStrip.tsx';
import { StopCard } from '../components/StopCard.tsx';
import { POLL_INTERVAL_MS } from '../config.ts';
import { formatTime } from '../formatDeparture.ts';
import { useI18n } from '../i18n/index.tsx';
import { useNow } from '../useNow.ts';
import { riderQuery } from './RiderPage.tsx';

// The map library is large, so stops and bus status appear first and the map follows.
const RouteMap = lazy(() => import('../components/RouteMap.tsx'));

/** A bus further from its road than this is on a detour, so its place on the line is unknown. */
const MAX_BUS_OFFSET_M = 150;

function useBusDistance(route: RouteDetail | undefined): number | null {
  const position = route?.latestPosition?.location;
  const pathKey = JSON.stringify(route?.path ?? []);
  const line = useMemo(() => measureLine(JSON.parse(pathKey) as RouteDetail['path']), [pathKey]);
  if (!position) return null;
  const places = placesOnLine(line, position, MAX_BUS_OFFSET_M);
  const nearest = places.reduce<(typeof places)[number] | null>(
    (best, place) => (best && best.offsetM <= place.offsetM ? best : place),
    null,
  );
  return nearest?.distanceM ?? null;
}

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
    refetchInterval: POLL_INTERVAL_MS,
  });
  const busDistanceM = useBusDistance(query.data);

  if (!query.data) {
    return query.isError ? (
      <div className="page">
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      </div>
    ) : (
      <RouteSkeleton />
    );
  }

  const route = query.data;
  const sinceFetchS = Math.max(0, (now - query.dataUpdatedAt) / 1000);
  const position = route.latestPosition;
  const freshness = position ? freshnessOf(position.ageS + sinceFetchS) : 'lost';
  const shownDistanceM = freshness === 'lost' ? null : busDistanceM;
  // Once a bus is running, these times would be about the bus after it.
  const departsAt = freshness === 'lost' ? route.nextDepartureAt : null;
  const plannedTime = ({ plannedOffsetS }: Stop) =>
    departsAt && plannedOffsetS !== null
      ? formatTime(
          new Date(Date.parse(departsAt) + plannedOffsetS * 1000),
          route.timeZone,
          language,
        )
      : null;
  const stop = route.stops.find((candidate) => candidate.id === selectedId);

  return (
    <div className="route-page">
      <Suspense fallback={<div className="map-frame skeleton" />}>
        <RouteMap
          route={route}
          bus={position && freshness !== 'lost' ? position.location : null}
          isLive={freshness === 'live'}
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
        {query.isError && (
          <p className="notice notice-error" role="alert">
            {t('route.reconnecting')}
          </p>
        )}
        <BusStatus route={route} sinceFetchS={sinceFetchS} now={now} />
        {stop ? (
          <StopCard
            key={stop.id}
            stop={stop}
            busAwayM={shownDistanceM === null ? null : stop.distanceM - shownDistanceM}
            canShare={home.data?.org.visibility === 'public'}
            onClose={() => select(null)}
          />
        ) : (
          <p className="hint">{t('stop.choose')}</p>
        )}
        <h2>{t(departsAt ? 'departure.planned' : 'common.stops')}</h2>
        <RouteStrip
          stops={route.stops}
          selectedStopId={stop?.id ?? null}
          onSelect={select}
          busDistanceM={shownDistanceM}
          isLive={freshness === 'live'}
          noteFor={plannedTime}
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
