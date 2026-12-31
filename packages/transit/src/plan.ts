import type { Point } from '@kitnidoor/map';

/** One direction of a route, as far as planning needs it. */
export interface PlanRoute {
  stops: readonly { at: Point; afterS: number }[];
  /** Usual time that somebody waits for the next vehicle. */
  waitS: number;
  /** Times of day between which it was seen, in seconds since midnight. */
  seenS: readonly [number, number];
}
export type Leg =
  | { kind: 'walk'; from: Point; to: Point; lengthM: number; seconds: number }
  | { kind: 'ride'; route: number; board: number; alight: number; waitS: number; seconds: number };
export interface Trip {
  legs: Leg[];
  /** Seconds since midnight. After 86,400 it is the next day. */
  departS: number;
  arriveS: number;
}

const DAY_S = 86_400;
/** A straight line is shorter than the streets between two places. */
const DETOUR = 1.32;
const WALK_MPS = 1.33;
const FURTHEST_WALK_M = 1500;
const FURTHEST_CHANGE_M = 400;
/** Nobody wants to change more than twice in one city. */
const MOST_RIDES = 3;
/** Getting off, looking around and finding the next stop. */
const CHANGE_S = 60;
/** A ride for a few hundred metres is worth less than its wait. */
const LEAST_RIDE_S = 60;
const MOST_TRIPS = 3;
/** Vehicles run a little before and after the times when somebody recorded them. */
const SPARE_S = 3600;
const WALK_WHOLE_WAY_M = 3500;

export const walkBetween = (from: Point, to: Point): { lengthM: number; seconds: number } => {
  const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]) * DETOUR;
  return { lengthM, seconds: lengthM / WALK_MPS };
};

interface Arrival {
  atS: number;
  /** How it was reached: by riding a route, or on foot from another stop. */
  by:
    | { kind: 'start' }
    | { kind: 'walk'; from: number }
    | { kind: 'ride'; route: number; board: number; alight: number; boardAtS: number };
}

/**
 * Finds the trips that arrive first, with walks at both ends and up to two changes. This is RAPTOR
 * (Delling and others, 2012): round one finds every stop that one ride can reach, round two adds a
 * second ride, and so on. Instead of a timetable, which nobody has, it uses the usual wait.
 */
export class Planner {
  readonly #routes: readonly PlanRoute[];
  readonly #stops: { at: Point; route: number; place: number }[] = [];
  /** Index of the first stop of each route in `#stops`. */
  readonly #firstOf: number[] = [];
  readonly #near: { stop: number; seconds: number }[][];

  constructor(routes: readonly PlanRoute[]) {
    this.#routes = routes;
    for (const [route, { stops }] of routes.entries()) {
      this.#firstOf.push(this.#stops.length);
      for (const [place, { at }] of stops.entries()) this.#stops.push({ at, route, place });
    }
    this.#near = this.#stops.map((from) =>
      this.#stops.flatMap((to, stop) => {
        if (to.route === from.route) return [];
        const { lengthM, seconds } = walkBetween(from.at, to.at);
        return lengthM < FURTHEST_CHANGE_M ? [{ stop, seconds: seconds + CHANGE_S }] : [];
      }),
    );
  }

  /** The best trips from now on, the earliest arrival first. */
  trips(from: Point, to: Point, nowS: number): Trip[] {
    const today = this.#tripsAt(from, to, nowS);
    if (today.some(({ legs }) => legs.some(({ kind }) => kind === 'ride'))) return today;
    // At night nothing runs. The first trip of the morning is more useful than "nothing found".
    const firstS = Math.min(...this.#routes.map(({ seenS }) => seenS[0]));
    if (!Number.isFinite(firstS)) return today;
    const nextS = firstS > nowS ? firstS : firstS + DAY_S;
    const later = this.#tripsAt(from, to, nextS);
    const rides = later.filter(({ legs }) => legs.some(({ kind }) => kind === 'ride'));
    return [...today, ...rides].slice(0, MOST_TRIPS);
  }

  #tripsAt(from: Point, to: Point, departS: number): Trip[] {
    const trips: Trip[] = [];
    const walk = walkBetween(from, to);
    if (walk.lengthM < WALK_WHOLE_WAY_M) {
      const legs: Leg[] = [{ kind: 'walk', from, to, ...walk }];
      trips.push({ legs, departS, arriveS: departS + walk.seconds });
    }
    // Other choices come from searching again without a route that was used already.
    const banned = new Set<number>();
    for (let attempt = 0; attempt < MOST_TRIPS + 1; attempt++) {
      const trip = this.#best(from, to, departS, banned);
      if (!trip) break;
      const rides = trip.legs.flatMap((leg) => (leg.kind === 'ride' ? [leg.route] : []));
      trips.push(trip);
      banned.add(rides[0]!);
    }
    trips.sort((a, b) => a.arriveS - b.arriveS);
    const firstS = trips[0]?.arriveS ?? 0;
    // Nobody takes a trip that lasts twice as long.
    return trips
      .filter(({ arriveS }) => arriveS - departS <= (firstS - departS) * 2 + 600)
      .slice(0, MOST_TRIPS);
  }

  #runs({ seenS }: PlanRoute, atS: number): boolean {
    const time = atS % DAY_S;
    return time >= seenS[0] - SPARE_S && time <= seenS[1] + SPARE_S;
  }

  #best(from: Point, to: Point, departS: number, banned: ReadonlySet<number>): Trip | null {
    const rounds: Map<number, Arrival>[] = [new Map<number, Arrival>()];
    const bestAt = new Float64Array(this.#stops.length).fill(Infinity);
    for (const [stop, { at }] of this.#stops.entries()) {
      const { lengthM, seconds } = walkBetween(from, at);
      if (lengthM > FURTHEST_WALK_M) continue;
      bestAt[stop] = departS + seconds;
      rounds[0]!.set(stop, { atS: departS + seconds, by: { kind: 'start' } });
    }
    const goalWalk = this.#stops.map(({ at }) => walkBetween(at, to));
    let best: { atS: number; round: number; stop: number } | null = null;

    for (let round = 1; round <= MOST_RIDES; round++) {
      const before = rounds[round - 1]!;
      const reached = new Map<number, Arrival>();
      for (const [route, plan] of this.#routes.entries()) {
        if (banned.has(route)) continue;
        // The best stop to have got on, so far along the route.
        let boarded: { board: number; boardAtS: number; zeroS: number } | null = null;
        for (const [place, { afterS }] of plan.stops.entries()) {
          const stop = this.#firstOf[route]! + place;
          if (boarded && afterS - plan.stops[boarded.board]!.afterS >= LEAST_RIDE_S) {
            const atS = boarded.zeroS + afterS;
            if (atS < bestAt[stop]!) {
              bestAt[stop] = atS;
              const { board, boardAtS } = boarded;
              reached.set(stop, {
                atS,
                by: { kind: 'ride', route, board, alight: place, boardAtS },
              });
            }
          }
          const here = before.get(stop);
          if (!here || !this.#runs(plan, here.atS)) continue;
          const boardAtS = here.atS + plan.waitS;
          if (!boarded || boardAtS - afterS < boarded.zeroS) {
            boarded = { board: place, boardAtS, zeroS: boardAtS - afterS };
          }
        }
      }
      for (const [stop, { atS }] of [...reached]) {
        const walk = goalWalk[stop]!;
        if (walk.lengthM <= FURTHEST_WALK_M && (!best || atS + walk.seconds < best.atS)) {
          best = { atS: atS + walk.seconds, round, stop };
        }
        for (const { stop: next, seconds } of this.#near[stop]!) {
          if (atS + seconds >= bestAt[next]!) continue;
          bestAt[next] = atS + seconds;
          reached.set(next, { atS: atS + seconds, by: { kind: 'walk', from: stop } });
        }
      }
      rounds.push(reached);
      if (reached.size === 0) break;
    }
    if (!best) return null;
    return { ...this.#legsTo(from, to, rounds, best), departS, arriveS: best.atS };
  }

  /** Follows the trip back from its last stop. */
  #legsTo(
    from: Point,
    to: Point,
    rounds: readonly Map<number, Arrival>[],
    { round, stop }: { round: number; stop: number },
  ): { legs: Leg[] } {
    const walk = (a: Point, b: Point): Leg => ({
      kind: 'walk',
      from: a,
      to: b,
      ...walkBetween(a, b),
    });
    const legs: Leg[] = [walk(this.#stops[stop]!.at, to)];
    let at = stop;
    while (round > 0) {
      const { by } = rounds[round]!.get(at)!;
      if (by.kind === 'walk') {
        legs.unshift(walk(this.#stops[by.from]!.at, this.#stops[at]!.at));
        at = by.from;
        continue;
      }
      if (by.kind === 'start') break;
      const { route, board, alight } = by;
      const { stops, waitS } = this.#routes[route]!;
      const seconds = stops[alight]!.afterS - stops[board]!.afterS;
      legs.unshift({ kind: 'ride', route, board, alight, waitS, seconds });
      at = this.#firstOf[route]! + board;
      round--;
    }
    legs.unshift(walk(from, this.#stops[at]!.at));
    return { legs };
  }
}
