import type { MapName, NameKind, Point } from '@kitnidoor/map';
import type { CityRoute, RideKind } from '@kitnidoor/shared';
import type { PlanRoute } from '@kitnidoor/transit';
import { projection } from './area.ts';

/** Blue and pink stay different for colour-blind readers. The kind is written as well. */
export const KIND_COLOURS = {
  light: { bus: '#1f63d8', vikram: '#c0356f' },
  dark: { bus: '#5c9dff', vikram: '#e8649a' },
} as const satisfies Record<string, Record<RideKind, string>>;

/** Counted when too few riders told how long they waited. The page says that it is a guess. */
const GUESSED_WAIT_S: Record<RideKind, number> = { bus: 720, vikram: 360 };

export interface Named {
  name: string;
  nameHi: string;
}
export interface CityStop extends Named {
  at: Point;
  afterS: number;
  /** Which point of the line it is. */
  index: number;
}
/** A route in metres of the map, with names for its stops. */
export interface CityLine {
  id: string;
  kind: RideKind;
  /** What is written on the front. Often empty. */
  sign: string;
  line: Point[];
  lengthM: number;
  rides: number;
  waitS: number;
  isWaitGuessed: boolean;
  seenS: [number, number];
  /** Slower and quicker hours of the day. */
  paceByHour: number[];
  stops: CityStop[];
}

const LANDMARKS: NameKind[] = [
  ...(['busStation', 'busStop', 'station', 'sight', 'hospital', 'college', 'temple'] as const),
  ...(['park', 'school', 'fuel', 'hotel', 'shop', 'bank', 'office', 'food'] as const),
];
/** What a whole route is called after. */
const ENDS: NameKind[] = ['busStation', 'sight', 'station', 'suburb', 'village'];
const AREAS: NameKind[] = ['suburb', 'village', 'town', 'city'];

/** Mappers write a Hindi name for the sights that the city knows, and not for every selfie wall. */
const isWellKnown = ({ kind, nameHi }: MapName) => kind !== 'sight' || nameHi !== '';

function nearest(
  names: readonly MapName[],
  [x, y]: Point,
  kinds: readonly NameKind[],
  mostM: number,
  /** Metres that a kind may be further away than the one after it. */
  worthM: number,
  isFit: (name: MapName) => boolean = () => true,
): MapName | null {
  let best: { name: MapName; score: number } | null = null;
  for (const name of names) {
    const rank = kinds.indexOf(name.kind);
    if (rank < 0 || name.name === '' || !isFit(name)) continue;
    const awayM = Math.hypot(name.at[0] - x, name.at[1] - y);
    const score = awayM + rank * worthM;
    if (awayM <= mostM && (!best || score < best.score)) best = { name, score };
  }
  return best?.name ?? null;
}

/**
 * Stops have no names in our data: rides only show where people get on and off. So a stop is
 * called after what stands beside it, as people in the city do it too.
 */
export function namedStops(
  stops: readonly { at: Point }[],
  names: readonly MapName[],
): (Named | null)[] {
  const used = new Set<string>();
  return stops.map(({ at }, index) => {
    const isEnd = index === 0 || index === stops.length - 1;
    const found =
      (isEnd && nearest(names, at, ENDS, 700, 90, isWellKnown)) ||
      nearest(names, at, LANDMARKS, 220, 9) ||
      nearest(names, at, AREAS, 1400, 0);
    if (!found || (used.has(found.name) && !isEnd)) return null;
    used.add(found.name);
    return { name: found.name, nameHi: found.nameHi };
  });
}

export function linesOf(routes: readonly CityRoute[], names: readonly MapName[]): CityLine[] {
  return routes.map((route) => {
    const stops = route.stops.map(({ at, afterS, index }) => ({
      at: projection.toMetres(...at),
      afterS,
      index,
    }));
    const found = namedStops(stops, names);
    return {
      id: route.id,
      kind: route.kind,
      sign: route.name,
      line: route.line.map(([lng, lat]) => projection.toMetres(lng, lat)),
      lengthM: route.lengthM,
      rides: route.rides,
      waitS: route.waitS ?? GUESSED_WAIT_S[route.kind],
      isWaitGuessed: route.waitS === null,
      seenS: route.seenS,
      paceByHour: route.paceByHour,
      stops: stops.map((stop, index) => ({
        ...stop,
        ...(found[index] ?? { name: '', nameHi: '' }),
      })),
    };
  });
}

/** A line as it usually runs at this hour. */
export const planRouteOf = (
  { stops, waitS, seenS, paceByHour }: CityLine,
  hour: number,
): PlanRoute => ({
  stops: stops.map(({ at, afterS }) => ({ at, afterS: afterS * (paceByHour[hour] ?? 1) })),
  waitS,
  seenS,
});

/** The same line back: the same vehicle, with its ends close to the other's ends. */
export function wayBack(line: CityLine, all: readonly CityLine[]): CityLine | null {
  const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const [start, end] = [line.stops[0]!.at, line.stops.at(-1)!.at];
  let best: { other: CityLine; awayM: number } | null = null;
  for (const other of all) {
    if (other.kind !== line.kind || other.sign !== line.sign || other === line) continue;
    const awayM = apart(other.stops[0]!.at, end) + apart(other.stops.at(-1)!.at, start);
    if (awayM < Math.max(1500, line.lengthM * 0.3) && (!best || awayM < best.awayM)) {
      best = { other, awayM };
    }
  }
  return best?.other ?? null;
}
