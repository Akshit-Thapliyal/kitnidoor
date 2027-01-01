import { setImmediate as nextTurn } from 'node:timers/promises';
import type { CityNetwork } from '@kitnidoor/shared';
import { discover, learnTraffic, paceToText, publish, type Ride } from '@kitnidoor/transit';
import { cityRoads, fixesOf, projection, ROADS_VERSION } from '../city/roads.ts';
import type { Database } from '../db/client.ts';
import { findRides, listRideIds } from '../repositories/city-rides.ts';

/** Routes change. What was true two years ago would only confuse. */
const OLDEST_MS = 540 * 24 * 3600_000;
/** So many fit into the memory of the free server, and are searched in half a second. */
const MOST_RIDES = 1500;
const AT_ONCE = 50;
/** Another server, or a change by hand, is noticed after this time. */
const FRESH_MS = 10 * 60_000;
/** New rides are not worth a search each. */
const LEAST_PAUSE_MS = 20_000;

/**
 * The network as the rides show it. It is worked out when somebody asks, and kept until rides come
 * or go. Only the matching of a ride is slow, so matched rides stay in memory.
 */
export class CityNetworks {
  readonly #db: Database;
  readonly #rides = new Map<string, Ride>();
  #known: { network: CityNetwork; atMs: number } | null = null;
  #work: Promise<CityNetwork> | null = null;
  #isStale = false;
  /** Counts deletions, so that a search from before one is not kept. */
  #deletions = 0;

  constructor(db: Database) {
    this.#db = db;
  }

  /** A ride was added. The next search may wait a little. */
  added(): void {
    this.#isStale = true;
  }
  /** A ride was deleted. Its traces must not be shown once more. */
  removed(id: string): void {
    this.#rides.delete(id);
    this.#known = null;
    this.#deletions++;
  }

  async now(nowMs = Date.now()): Promise<CityNetwork> {
    const age = this.#known ? nowMs - this.#known.atMs : Infinity;
    if (this.#known && age < (this.#isStale ? LEAST_PAUSE_MS : FRESH_MS)) {
      return this.#known.network;
    }
    this.#work ??= this.#search(nowMs).finally(() => {
      this.#work = null;
    });
    return this.#work;
  }

  async #search(nowMs: number): Promise<CityNetwork> {
    this.#isStale = false;
    const before = this.#deletions;
    const since = new Date(nowMs - OLDEST_MS).toISOString().slice(0, 10);
    const ids = await listRideIds(this.#db, since, MOST_RIDES);
    const wanted = new Set(ids);
    for (const id of this.#rides.keys()) if (!wanted.has(id)) this.#rides.delete(id);
    if (ids.length === 0) {
      const traffic = { roadsVersion: ROADS_VERSION, ways: [] };
      return this.#keep({ isSimulated: false, rides: 0, routes: [], traffic }, nowMs, before);
    }

    const { net, costs, matcher } = await cityRoads();
    const missing = ids.filter((id) => !this.#rides.has(id));
    for (let at = 0; at < missing.length; at += AT_ONCE) {
      const batch = await findRides(this.#db, missing.slice(at, at + AT_ONCE));
      for (const { points, ...ride } of batch) {
        this.#rides.set(ride.id, { ...ride, pieces: matcher.match(fixesOf(points)) });
        // Other requests get their turn between two rides.
        await nextTurn();
      }
    }
    // A ride may have been deleted meanwhile.
    const rides = ids.flatMap((id) => this.#rides.get(id) ?? []);
    const paces = learnTraffic(net, costs, rides);
    const toLngLat = (x: number, y: number) => projection.toLngLat(x, y);
    const routes = publish(net, discover(net, rides), toLngLat, costs, paces);
    const traffic = {
      roadsVersion: ROADS_VERSION,
      ways: paces.map((pace): [number, string] => [pace.way, paceToText(pace)]),
    };
    return this.#keep({ isSimulated: false, rides: rides.length, routes, traffic }, nowMs, before);
  }

  #keep(network: CityNetwork, atMs: number, deletions: number): CityNetwork {
    if (deletions === this.#deletions) this.#known = { network, atMs };
    return network;
  }
}
