import type { Trip } from '@kitnidoor/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { fetchTrip, fetchTrips } from '../api.ts';
import { INCIDENTS } from '../components/incidents.ts';
import { Icon } from '../components/Icon.tsx';
import { Loading, LoadError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { formatTime } from '../formatDeparture.ts';

const ENDINGS = {
  driver: 'Ended by the driver',
  dispatcher: 'Ended by a dispatcher',
  silent: 'Ended by itself after 20 minutes without signal',
} as const;

const formatDay = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(at));
const clock = (at: string, timeZone: string) => formatTime(new Date(at), timeZone, 'en');

/** Minutes after the planned time. Negative if early. */
const lateBy = ({ plannedStartAt, startedAt }: Trip) =>
  plannedStartAt === null
    ? null
    : Math.round((Date.parse(startedAt) - Date.parse(plannedStartAt)) / 60_000);

function startText(trip: Trip): string {
  const minutes = lateBy(trip);
  if (minutes === null) return 'extra trip';
  if (Math.abs(minutes) < 2) return 'started on time';
  return minutes > 0 ? `started ${minutes} min late` : `started ${-minutes} min early`;
}

/** Staff screens are in English only. */
export function TripsPage() {
  const { slug = '' } = useParams();
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['trips', slug, page],
    queryFn: () => fetchTrips(slug, page),
    placeholderData: keepPreviousData,
  });
  const timeZone = query.data?.timeZone ?? 'UTC';
  return (
    <div className="page">
      <Link className="back" to={`/w/${slug}`} viewTransition>
        <Icon name="back" />
        Workspace
      </Link>
      <h1>Trips</h1>
      {query.isPending && <Loading />}
      {query.isError && <LoadError error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.trips.length === 0 && (
        <p className="notice">No trips yet. A driver starts one on the Drive page.</p>
      )}
      <ul className="members">
        {query.data?.trips.map((trip) => (
          <li key={trip.id}>
            <Link className="trip-link" to={`/w/${slug}/trips/${trip.id}`} viewTransition>
              <RouteBadge code={trip.routeCode} color={trip.routeColor} />
              <span>
                <strong>
                  {formatDay(trip.startedAt, timeZone)}, {clock(trip.startedAt, timeZone)}
                </strong>
                <br />
                {trip.vehicle} · {trip.driver} · {startText(trip)}
                {!trip.endedAt && ' '}
                {!trip.endedAt && <span className="live-tag">Running</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {(page > 1 || query.data?.hasMore) && (
        <div className="actions">
          <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Newer
          </button>
          <button type="button" disabled={!query.data?.hasMore} onClick={() => setPage(page + 1)}>
            Older
          </button>
        </div>
      )}
    </div>
  );
}

export function TripPage() {
  const { slug = '', tripId = '' } = useParams();
  const query = useQuery({
    queryKey: ['trip', slug, tripId],
    queryFn: () => fetchTrip(slug, tripId),
    refetchInterval: ({ state }) => (state.data?.endedAt === null ? 15_000 : false),
  });
  if (query.isPending) return <Loading />;
  if (!query.data) return <LoadError error={query.error} onRetry={() => void query.refetch()} />;
  const trip = query.data;
  const { timeZone } = trip;
  const time = (at: string | null) => (at ? clock(at, timeZone) : '–');
  return (
    <div className="page">
      <Link className="back" to={`/w/${slug}/trips`} viewTransition>
        <Icon name="back" />
        All trips
      </Link>
      <h1 className="route-title">
        <RouteBadge code={trip.routeCode} color={trip.routeColor} />
        {trip.routeName}
      </h1>
      <p>
        {formatDay(trip.startedAt, timeZone)} · {trip.vehicle} · {trip.driver}
      </p>
      <p>
        {clock(trip.startedAt, timeZone)}
        {trip.endedAt ? ` to ${clock(trip.endedAt, timeZone)}` : ', still running'},{' '}
        {startText(trip)}
      </p>
      {trip.endReason && <p className="muted">{ENDINGS[trip.endReason]}</p>}
      {trip.incidents.length > 0 && (
        <section>
          <h2>Problems on this trip</h2>
          <ul className="plain">
            {trip.incidents.map(({ kind, openedAt, closedAt }) => (
              <li key={kind + openedAt}>
                {INCIDENTS[kind]} {clock(openedAt, timeZone)}
                {closedAt ? ` to ${clock(closedAt, timeZone)}` : ', still going on'}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="table-frame">
        <table>
          <caption className="visually-hidden">When the bus was at each stop</caption>
          <thead>
            <tr>
              <th scope="col">Stop</th>
              <th scope="col">Arrived</th>
              <th scope="col">Left</th>
            </tr>
          </thead>
          <tbody>
            {trip.stops.map(({ name, arrivedAt, departedAt }, index) => (
              <tr key={index}>
                <th scope="row">{name}</th>
                <td>{time(arrivedAt)}</td>
                <td>{time(departedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        A dash means that no GPS point showed the bus there, for example after a detour.
      </p>
    </div>
  );
}
