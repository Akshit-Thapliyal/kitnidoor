import { liveOrgSchema, type Trip } from '@kitnidoor/shared';
import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { endTrip, orgLive } from '../api.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { busNow, type Bus } from '../live/buses.ts';
import { useLive } from '../live/useLive.ts';
import { useNow } from '../useNow.ts';
import { ActionError, Loading, LoadError } from './QueryState.tsx';
import { RouteBadge } from './RouteBadge.tsx';

const LiveMap = lazy(() => import('./LiveMap.tsx'));

/** What dispatchers look at during the day. */
export function LiveBuses({ slug, canEnd }: { slug: string; canEnd: boolean }) {
  const now = useNow();
  const live = useLive(orgLive(slug), liveOrgSchema);
  const sinceS = Math.max(0, (now - live.dataUpdatedAt) / 1000);
  const rows = live.data?.trips.map((entry) => ({ trip: entry.trip, bus: busNow(entry, sinceS) }));
  return (
    <section>
      <div className="part-heading">
        <h2>On the road now</h2>
        <Link to={`/w/${slug}/trips`} viewTransition>
          All trips
        </Link>
      </div>
      {live.isPending && <Loading />}
      {!live.data && live.isError && (
        <LoadError error={live.error} onRetry={() => void live.refetch()} />
      )}
      {live.data && live.isError && (
        <p className="notice notice-error" role="alert">
          Connection lost. Showing the last known details.
        </p>
      )}
      {rows?.length === 0 && (
        <p className="muted">No bus is out. Buses appear here when a driver starts a trip.</p>
      )}
      {rows && rows.length > 0 && (
        <>
          <Suspense fallback={<div className="map-frame live-map skeleton" />}>
            <LiveMap
              slug={slug}
              buses={rows.map(({ bus }) => bus)}
              lineIds={[...new Set(rows.map(({ trip }) => trip.lineId))].sort()}
            />
          </Suspense>
          <ul className="members">
            {rows.map(({ trip, bus }) => (
              <LiveRow key={trip.id} slug={slug} trip={trip} bus={bus} canEnd={canEnd} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function LiveRow({
  slug,
  trip,
  bus,
  canEnd,
}: {
  slug: string;
  trip: Trip;
  bus: Bus;
  canEnd: boolean;
}) {
  const end = useMutation({ mutationFn: () => endTrip(slug, trip.id) });
  return (
    <li>
      <div className="part-heading">
        <Link className="trip-link" to={`/w/${slug}/trips/${trip.id}`} viewTransition>
          <RouteBadge code={trip.routeCode} color={trip.routeColor} />
          <span>
            <strong>{trip.vehicle}</strong> · {trip.driver}
            <br />
            <BusState bus={bus} />
          </span>
        </Link>
        {canEnd && (
          <button
            type="button"
            disabled={end.isPending}
            aria-label={`End the trip of ${trip.vehicle}`}
            onClick={() => {
              if (window.confirm(`End the trip of ${trip.vehicle}?`)) end.mutate();
            }}
          >
            End trip
          </button>
        )}
      </div>
      <ActionError error={end.error} />
    </li>
  );
}

function BusState({ bus }: { bus: Bus }) {
  const { t } = useI18n();
  if (bus.ageS === null) return <span className="muted">Waiting for the first position</span>;
  const ago = formatAgo(bus.ageS, t);
  if (bus.freshness !== 'live') return <span className="late-tag">No signal since {ago}</span>;
  if (bus.isOffRoute) return <span className="late-tag">Off the route, updated {ago}</span>;
  return (
    <span>
      <span className="live-tag">Live</span> <span className="muted">updated {ago}</span>
    </span>
  );
}
