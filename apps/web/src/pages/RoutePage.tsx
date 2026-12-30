import { freshnessOf } from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { useParams } from 'react-router';
import { fetchRoute } from '../api.ts';
import { BusStatus } from '../components/BusStatus.tsx';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { POLL_INTERVAL_MS } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import { useNow } from '../useNow.ts';

// The map library is large, so stops and bus status appear first and the map follows.
const RouteMap = lazy(() => import('../components/RouteMap.tsx'));

export function RoutePage() {
  const { t } = useI18n();
  const { slug = '', routeId = '' } = useParams();
  const now = useNow();
  const query = useQuery({
    queryKey: ['route', slug, routeId],
    queryFn: () => fetchRoute(slug, routeId),
    refetchInterval: POLL_INTERVAL_MS,
  });

  if (!query.data) {
    return (
      <div className="page">
        {query.isError ? (
          <LoadError error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <Loading />
        )}
      </div>
    );
  }

  const route = query.data;
  const sinceFetchS = Math.max(0, (now - query.dataUpdatedAt) / 1000);
  const position = route.latestPosition;
  const freshness = position ? freshnessOf(position.ageS + sinceFetchS) : 'lost';

  return (
    <div className="route-page">
      <div className="route-panel">
        <h1 className="route-title">
          <RouteBadge code={route.code} color={route.color} />
          {route.name}
        </h1>
        {query.isError && (
          <p className="notice notice-error" role="alert">
            {t('route.reconnecting')}
          </p>
        )}
        <BusStatus position={position} sinceFetchS={sinceFetchS} />
        <h2>{t('common.stops')}</h2>
        <ol className="strip">
          {route.stops.map((stop) => (
            <li key={stop.id}>
              <span>{stop.name}</span>
              <span className="muted">
                {t('route.length', { km: (stop.distanceM / 1000).toFixed(1) })}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <Suspense fallback={<div className="map-frame" />}>
        <RouteMap
          route={route}
          bus={position && freshness !== 'lost' ? position.location : null}
          isLive={freshness === 'live'}
        />
      </Suspense>
    </div>
  );
}
