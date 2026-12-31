import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  headingAtDeg,
  judgeIncidents,
  learnHistory,
  measureLine,
  newTrip,
  placeStops,
  positionAt,
  timeBucket,
  type IncidentKind,
  type PastTrip,
  type StopTimes,
} from '@kitnidoor/eta';
import {
  DEMO_RECORDED_SLUG,
  DEMO_SCHOOL_SLUG,
  DEMO_SLUG,
  type Board,
  type Incident,
  type LiveLine,
  type LiveOrg,
  type LiveTrip,
  type RiderHome,
  type RouteDetail,
} from '@kitnidoor/shared';
import { predictTrip } from '../services/predictions.ts';

const TIME_ZONE = 'Asia/Kolkata';
const BOARD_ROWS = 5;

interface RecordedTrip {
  plannedStart: string;
  times: [arrivedS: number | null, departedS: number | null][];
}
interface Sample {
  from: string;
  to: string;
  routes: {
    code: string;
    color: string;
    path: [number, number][];
    stops: { name: string; location: [number, number]; plannedOffsetS: number }[];
    past: RecordedTrip[];
    replayed: RecordedTrip[];
  }[];
}

const readSample = (file: string) =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as Sample;
/** Real trips, cut out of an archive by `npm run demo:sample`. */
const recorded = readSample('./recorded-trips.json');
/** Invented trips on real roads at their usual speeds, made by `npm run demo:delhi`. */
const delhi = readSample('./delhi-trips.json');
// Both files hold the same three hours, so one clock is enough.
const FROM_MS = Date.parse(recorded.from);
const LENGTH_MS = Date.parse(recorded.to) - FROM_MS;
if (delhi.from !== recorded.from || delhi.to !== recorded.to) {
  throw new Error('The two demo files must cover the same hours');
}

/** The same name always gives the same ID, so links to the demo stay valid. */
function idOf(name: string): string {
  const hex = createHash('sha256').update(`kitnidoor demo ${name}`).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

const toTimes = ({ plannedStart, times }: RecordedTrip): StopTimes[] => {
  const at = (seconds: number | null) =>
    seconds === null ? null : Date.parse(plannedStart) + seconds * 1000;
  return times.map(([arrived, departed]) => ({ arrivedMs: at(arrived), departedMs: at(departed) }));
};
const firstSeenMs = (times: readonly StopTimes[]) =>
  times.map(({ arrivedMs, departedMs }) => arrivedMs ?? departedMs).find((at) => at !== null);

const prepare = ({ code, color, path, stops, past, replayed }: Sample['routes'][number]) => {
  const line = measureLine(path);
  const placed = placeStops(
    line,
    stops.map(({ location }) => location),
  );
  if (!placed.ok) throw new Error(`The demo route ${code} does not fit its road`);
  const measured = stops.map((stop, seq) => ({
    ...stop,
    id: idOf(`${code} stop ${seq}`),
    seq,
    distanceM: placed.distancesM[seq] ?? 0,
  }));
  return {
    id: idOf(code),
    code,
    color,
    path,
    line,
    name: `${stops[0]?.name} – ${stops.at(-1)?.name}`,
    to: stops.at(-1)?.name ?? '',
    stops: measured,
    history: learnHistory(
      past.flatMap((trip): PastTrip[] => {
        const times = toTimes(trip);
        const seenMs = firstSeenMs(times);
        return seenMs === undefined
          ? []
          : [{ bucket: timeBucket(new Date(seenMs), TIME_ZONE), times }];
      }),
      stops.length,
    ),
    trips: replayed.map((trip, index) => {
      const times = toTimes(trip);
      return {
        id: idOf(`${code} trip ${index}`),
        vehicle: `Bus ${code}-${index + 1}`,
        plannedMs: Date.parse(trip.plannedStart),
        times,
        /** Every moment at which the archive says where the bus was. */
        places: times.flatMap(({ arrivedMs, departedMs }, seq) =>
          [arrivedMs, departedMs].flatMap((atMs) =>
            atMs === null ? [] : [{ atMs, distanceM: measured[seq]?.distanceM ?? 0 }],
          ),
        ),
      };
    }),
  };
};
type DemoRoute = ReturnType<typeof prepare>;
type DemoTrip = DemoRoute['trips'][number];

/** The recorded morning repeats all day. Times are shown as if it happened now. */
function clockAt(now: Date) {
  const recordedMs = FROM_MS + ((((now.getTime() - FROM_MS) % LENGTH_MS) + LENGTH_MS) % LENGTH_MS);
  const shiftMs = now.getTime() - recordedMs;
  return { recordedMs, shown: (atMs: number) => new Date(atMs + shiftMs).toISOString() };
}

/** Between two recorded moments, the bus is drawn as if it drove evenly. */
function distanceAt({ places }: DemoTrip, atMs: number): number | null {
  const next = places.findIndex((place) => place.atMs > atMs);
  const [before, after] = [places[next - 1], places[next]];
  if (!before || !after) return null;
  const share = (atMs - before.atMs) / (after.atMs - before.atMs);
  return before.distanceM + share * (after.distanceM - before.distanceM);
}

/** Only what had happened by then, so that predictions cannot see the future. */
const timesUntil = ({ times }: DemoTrip, atMs: number): StopTimes[] => {
  const known = (at: number | null) => (at !== null && at <= atMs ? at : null);
  return times.map(({ arrivedMs, departedMs }) => ({
    arrivedMs: known(arrivedMs),
    departedMs: known(departedMs),
  }));
};

const running = (route: DemoRoute, atMs: number) =>
  route.trips.flatMap((trip) => {
    const distanceM = distanceAt(trip, atMs);
    const location = distanceM === null ? null : positionAt(route.line, distanceM);
    if (distanceM === null || !location) return [];
    return [
      {
        trip,
        distanceM,
        bus: {
          id: trip.id,
          vehicle: trip.vehicle,
          position: {
            location: [location[0], location[1]] as [number, number],
            headingDeg: headingAtDeg(route.line, distanceM),
            ageS: 0,
          },
          distanceM,
          isOffRoute: false,
        },
      },
    ];
  });

function liveTrips(route: DemoRoute, now: Date): LiveTrip[] {
  const { recordedMs, shown } = clockAt(now);
  return running(route, recordedMs).map(({ trip, distanceM, bus }) => {
    const times = timesUntil(trip, recordedMs);
    const { predictions, basis } = predictTrip({
      stops: route.stops,
      history: route.history,
      roads: null,
      timeZone: TIME_ZONE,
      now: new Date(recordedMs),
      progress: { distanceM, distanceAtMs: recordedMs },
      plannedStartAt: new Date(trip.plannedMs),
      times,
    });
    return {
      ...bus,
      basis,
      arrivals: predictions.flatMap(({ stopIndex, ...arrival }) => {
        const stop = route.stops[stopIndex];
        return stop ? [{ stopId: stop.id, ...arrival }] : [];
      }),
      passed: times.flatMap(({ arrivedMs }, seq) => {
        const stop = route.stops[seq];
        return arrivedMs !== null && stop ? [{ stopId: stop.id, at: shown(arrivedMs) }] : [];
      }),
    };
  });
}

/** Judges the delay at each stop so far with the app's own rule. */
function openIncidents(route: DemoRoute, trip: DemoTrip, now: Date): Incident[] {
  const { recordedMs, shown } = clockAt(now);
  const open = new Map<IncidentKind, number>();
  for (const [seq, { arrivedMs }] of timesUntil(trip, recordedMs).entries()) {
    const plannedMs = trip.plannedMs + (route.stops[seq]?.plannedOffsetS ?? 0) * 1000;
    if (arrivedMs === null) continue;
    const { opened, closed } = judgeIncidents(new Set(open.keys()), {
      silentS: 0,
      progress: newTrip(),
      firstStopM: 0,
      lastStopM: route.line.lengthM,
      lateS: (arrivedMs - plannedMs) / 1000,
    });
    for (const kind of opened) open.set(kind, arrivedMs);
    for (const kind of closed) open.delete(kind);
  }
  return [...open].map(([kind, atMs]) => ({ kind, openedAt: shown(atMs), closedAt: null }));
}

interface DemoWorkspace {
  org: RiderHome['org'];
  routes: DemoRoute[];
}
const recordedRoutes = recorded.routes.map(prepare);
const delhiRoutes = delhi.routes.map(prepare);

/** The school is invented. Its one bus route is a route of the Delhi demo under another name. */
export const demoWorkspaces = {
  [DEMO_SLUG]: {
    org: {
      slug: DEMO_SLUG,
      name: 'Sample city buses, Delhi',
      kind: 'other',
      visibility: 'public',
    },
    routes: delhiRoutes,
  },
  [DEMO_RECORDED_SLUG]: {
    org: {
      slug: DEMO_RECORDED_SLUG,
      name: 'City buses, Visakhapatnam',
      kind: 'other',
      visibility: 'public',
    },
    routes: recordedRoutes,
  },
  [DEMO_SCHOOL_SLUG]: {
    org: {
      slug: DEMO_SCHOOL_SLUG,
      name: 'Sample School (invented)',
      kind: 'school',
      visibility: 'private',
    },
    routes: delhiRoutes
      .filter(({ code }) => code === 'D4')
      .map((route) => ({ ...route, code: 'S3', name: 'School bus 3' })),
  },
} satisfies Record<string, DemoWorkspace>;

export const demoHome = ({ org, routes: own }: DemoWorkspace, now: Date): RiderHome => ({
  org,
  routes: own.map((route) => ({
    id: route.id,
    name: route.name,
    code: route.code,
    color: route.color,
    lengthM: route.line.lengthM,
    isLive: running(route, clockAt(now).recordedMs).length > 0,
  })),
});

export function demoRoute(route: DemoRoute, now: Date): RouteDetail {
  const { recordedMs, shown } = clockAt(now);
  const next = route.trips.map(({ plannedMs }) => plannedMs).filter((at) => at > recordedMs);
  const { id, name, code, color, path, line, stops } = route;
  return {
    id,
    name,
    code,
    color,
    lengthM: line.lengthM,
    path,
    stops,
    timeZone: TIME_ZONE,
    nextDepartureAt: next.length > 0 ? shown(Math.min(...next)) : null,
  };
}

export const demoLine = (route: DemoRoute, now: Date): LiveLine => ({
  trips: liveTrips(route, now),
});

export function demoOrg({ routes }: DemoWorkspace, now: Date): LiveOrg {
  const { recordedMs, shown } = clockAt(now);
  return {
    trips: routes.flatMap((route) =>
      running(route, recordedMs).map(({ trip, bus }) => ({
        ...bus,
        trip: {
          id: trip.id,
          lineId: route.id,
          routeName: route.name,
          routeCode: route.code,
          routeColor: route.color,
          vehicle: trip.vehicle,
          driver: route.name,
          plannedStartAt: shown(trip.plannedMs),
          startedAt: shown(firstSeenMs(trip.times) ?? trip.plannedMs),
          lastPointAt: now.toISOString(),
          endedAt: null,
          endReason: null,
        },
        incidents: openIncidents(route, trip, now),
      })),
    ),
  };
}

/** The sign for one stop where several routes meet. */
export function demoBoard({ routes }: DemoWorkspace, stopName: string, now: Date): Board {
  const { recordedMs, shown } = clockAt(now);
  const rows = routes.flatMap((route) => {
    const stop = route.stops.find(({ name }) => name === stopName);
    // Nobody waits for a bus at its last stop.
    if (!stop || stop === route.stops.at(-1)) return [];
    const live = liveTrips(route, now);
    return route.trips.flatMap((trip) => {
      const plannedMs = trip.plannedMs + stop.plannedOffsetS * 1000;
      const bus = live.find(({ id }) => id === trip.id);
      const etaS = bus?.arrivals.find(({ stopId }) => stopId === stop.id)?.etaS ?? null;
      const row = (atMs: number) => ({
        tripId: trip.id,
        lineId: route.id,
        stopId: stop.id,
        code: route.code,
        color: route.color,
        to: route.to,
        etaS,
        plannedAt: shown(atMs),
        /** For the order of the rows. */
        inS: etaS ?? (atMs - recordedMs) / 1000,
      });
      if (etaS !== null) return [row(plannedMs)];
      // The morning starts again after its end, and so does its timetable.
      const isToCome = !bus && plannedMs > recordedMs;
      if (isToCome) return [row(plannedMs)];
      return plannedMs >= FROM_MS ? [row(plannedMs + LENGTH_MS)] : [];
    });
  });
  return {
    stop: stopName,
    timeZone: TIME_ZONE,
    rows: rows
      .sort((a, b) => a.inS - b.inS)
      .slice(0, BOARD_ROWS)
      .map(({ inS, ...row }) => row),
  };
}
