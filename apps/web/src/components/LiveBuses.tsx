import { isDemo, liveOrgSchema, type Incident, type Trip } from '@kitnidoor/shared';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { DEMO_LIVE, endTrip, orgLive } from '../api.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { busNow, type Bus } from '../live/buses.ts';
import { useLive } from '../live/useLive.ts';
import { useNow } from '../useNow.ts';
import { INCIDENTS } from './incidents.ts';
import { Icon } from './Icon.tsx';
import { ActionError, Loading, LoadError } from './QueryState.tsx';
import { RouteBadge } from './RouteBadge.tsx';
import { BusPins } from '../stage/BusPins.tsx';
import { useNetworkScene } from '../stage/useNetworkScene.ts';

/** What dispatchers look at during the day. */
export function LiveBuses({ slug, canEnd }: { slug: string; canEnd: boolean }) {
  const now = useNow();
  // The demo has no trip history and nothing to change.
  const isSample = isDemo(slug);
  const live = useLive(isSample ? DEMO_LIVE : orgLive(slug), liveOrgSchema);
  const sinceS = Math.max(0, (now - live.dataUpdatedAt) / 1000);
  const rows = live.data?.trips
    .map((entry) => ({
      trip: entry.trip,
      incidents: entry.incidents,
      bus: busNow(entry, sinceS),
    }))
    // Problems first. The order of the others stays, so the list does not jump.
    .sort((a, b) => Number(b.incidents.length > 0) - Number(a.incidents.length > 0));
  const troubled = rows?.filter(({ incidents }) => incidents.length > 0).length ?? 0;
  return (
    <section className="live-buses">
      <div className="part-heading">
        <h2>On the road now</h2>
        {!isSample && <Link to={`/w/${slug}/trips`}>All trips</Link>}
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
        <div className="live-layout">
          <LiveLines
            slug={slug}
            lineIds={[...new Set(rows.map(({ trip }) => trip.lineId))].sort()}
          />
          <BusPins buses={rows.map(({ bus }) => bus)} withNames />
          <p role="status" className={troubled === 0 ? 'summary' : 'summary summary-trouble'}>
            {troubled === 0
              ? 'No problems right now.'
              : `${troubled} of ${rows.length} ${rows.length === 1 ? 'bus needs' : 'buses need'} attention.`}
          </p>
          <ul className="members">
            {rows.map(({ trip, bus, incidents }) => (
              <LiveRow
                key={trip.id}
                slug={slug}
                trip={trip}
                bus={bus}
                incidents={incidents}
                canEnd={canEnd}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** The routes of the buses that are out, on the map behind the panel. */
function LiveLines({ slug, lineIds }: { slug: string; lineIds: string[] }) {
  useNetworkScene(slug, lineIds);
  return null;
}

function LiveRow({
  slug,
  trip,
  bus,
  incidents,
  canEnd,
}: {
  slug: string;
  trip: Trip;
  bus: Bus;
  incidents: Incident[];
  canEnd: boolean;
}) {
  const { t } = useI18n();
  const now = useNow();
  const end = useMutation({ mutationFn: () => endTrip(slug, trip.id) });
  return (
    <li>
      <div className="part-heading">
        <Link
          className="trip-link"
          to={isDemo(slug) ? `/r/${slug}/routes/${trip.lineId}` : `/w/${slug}/trips/${trip.id}`}
        >
          <RouteBadge code={trip.routeCode} color={trip.routeColor} />
          <span>
            <strong>{trip.vehicle}</strong> · {trip.driver}
            <br />
            <BusState bus={bus} />
            {incidents.map(({ kind, openedAt }) => (
              <span key={kind} className="incident">
                <Icon name="warning" />
                {INCIDENTS[kind]} {formatAgo(Math.max(0, now - Date.parse(openedAt)) / 1000, t)}
              </span>
            ))}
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
