import {
  DEMO_SCHOOL_SLUG,
  isDemo,
  liveLineSchema,
  type Coordinates,
  type RouteDetail,
  type Stop,
} from '@kitnidoor/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { ApiRequestError, fetchRoute, riderLive } from '../api.ts';
import { ArrivalTime } from '../components/ArrivalTime.tsx';
import { LeaveBy } from '../components/LeaveBy.tsx';
import { DemoNotice } from '../components/DemoNotice.tsx';
import { BusStatus } from '../components/BusStatus.tsx';
import { AccessError } from '../components/AccessError.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { RouteStrip } from '../components/RouteStrip.tsx';
import { StopCard } from '../components/StopCard.tsx';
import { formatTime } from '../formatDeparture.ts';
import { useI18n } from '../i18n/index.tsx';
import { arrivalsAt, busNow, minutesOf, type Bus } from '../live/buses.ts';
import { useLive } from '../live/useLive.ts';
import { BusPins } from '../stage/BusPins.tsx';
import { Panel } from '../stage/Panel.tsx';
import { routeScene } from '../stage/routeScene.ts';
import { isOnMap, NOTHING, useMapAnswers, useScene, useStage } from '../stage/stage.ts';
import { useNow } from '../useNow.ts';
import { riderQuery } from './RiderPage.tsx';

/** A finger covers more than one pixel. */
const FINGER_PX = 26;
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

/** The route on the map. A touch chooses the closest stop. */
function useRouteOnMap(
  route: RouteDetail | undefined,
  stop: Stop | undefined,
  buses: Bus[],
  onSelect: (stopId: string) => void,
) {
  const { map } = useStage();
  /** The bus that comes to the stop next, or else the stops around it. */
  const around = useRef<Coordinates[]>([]);
  useEffect(() => {
    const [next] = buses
      .filter(({ distanceM }) => stop && distanceM !== null && distanceM <= stop.distanceM)
      .sort((a, b) => (b.distanceM ?? 0) - (a.distanceM ?? 0));
    const seq = stop?.seq ?? 0;
    around.current = next?.location
      ? [next.location]
      : (route?.stops.slice(Math.max(0, seq - 1), seq + 2) ?? []).map(({ location }) => location);
  });
  // The camera moves for a new choice or a new bus, but never because a bus drove on. That would
  // pull the map away from someone who is looking around.
  const hasBus = buses.some(({ location }) => location);
  const [fit, setFit] = useState<Coordinates[]>([]);
  const at = stop?.location;
  const [path, place] = [JSON.stringify(route?.path ?? []), JSON.stringify(at ?? null)];
  useEffect(() => {
    const chosen = JSON.parse(place) as Coordinates | null;
    const wanted = chosen ? [chosen, ...around.current] : (JSON.parse(path) as Coordinates[]);
    setFit(wanted.filter(isOnMap));
  }, [path, place, hasBus]);

  const scene = useMemo(
    () => (route ? { ...routeScene(route, stop?.id ?? null), fit } : NOTHING),
    [route, stop?.id, fit],
  );
  useScene(scene);
  useMapAnswers({
    onTap: (_, px, py) => {
      const [closest] = (route?.stops ?? [])
        .flatMap(({ id, location }) => {
          const seen = map.current?.screenOf(...location);
          return seen ? [{ id, awayPx: Math.hypot(seen.x - px, seen.y - py) }] : [];
        })
        .sort((a, b) => a.awayPx - b.awayPx);
      if (closest && closest.awayPx < FINGER_PX) onSelect(closest.id);
      return true;
    },
  });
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

  const route = query.data;
  const sinceS = Math.max(0, (now - live.dataUpdatedAt) / 1000);
  const buses = live.data?.trips.map((trip) => busNow(trip, sinceS)) ?? [];
  const stop = route?.stops.find((candidate) => candidate.id === selectedId);
  useRouteOnMap(route, stop, buses, select);
  const back = { to: `/r/${slug}`, label: home.data?.org.name ?? t('nav.home') };

  // An answer such as "not found" means that access was taken away while the page was open.
  const error = live.error instanceof ApiRequestError ? live.error : query.error;
  if (!route || error instanceof ApiRequestError) {
    return (
      <Panel title={t(error ? 'nav.home' : 'common.loading')} back={back}>
        {error ? (
          <AccessError error={error} onRetry={() => void query.refetch()} />
        ) : (
          <div role="status">
            <span className="visually-hidden">{t('common.loading')}</span>
            <div className="skeleton skeleton-title" />
            <div className="skeleton skeleton-block" />
          </div>
        )}
      </Panel>
    );
  }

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

  const status = live.data ? (
    <BusStatus buses={buses} departure={route} now={now} />
  ) : (
    <div className="skeleton skeleton-block" />
  );

  return (
    <Panel
      title={route.name}
      sign={<RouteBadge code={route.code} color={route.color} />}
      back={back}
      topic={stop?.id}
    >
      <BusPins buses={buses} />
      {live.isError && (
        <p className="notice notice-error" role="alert">
          {t('route.reconnecting')}
        </p>
      )}
      {!route.path.every(isOnMap) && <p className="notice">{t('route.outside')}</p>}
      {stop ? (
        <>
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
          {status}
        </>
      ) : (
        <>
          {status}
          <p className="hint">{t('stop.choose')}</p>
        </>
      )}
      {isDemo(slug) && <DemoNotice view={slug === DEMO_SCHOOL_SLUG ? 'parent' : 'rider'} isShort />}
      <h2>{t(departsAt ? 'departure.planned' : 'common.stops')}</h2>
      <div style={{ '--route': route.color } as CSSProperties}>
        <RouteStrip
          stops={route.stops}
          selectedStopId={stop?.id ?? null}
          onSelect={select}
          buses={buses}
          noteFor={noteFor}
        />
      </div>
    </Panel>
  );
}
