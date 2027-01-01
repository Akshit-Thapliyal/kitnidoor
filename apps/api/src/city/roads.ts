import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { projectionAt } from '@kitnidoor/map';
import { costsFor, Matcher, Network, RoadIndex, Router, type Fix } from '@kitnidoor/routing';
import { CITY_CENTER, type RidePoint } from '@kitnidoor/shared';
import roadsFile from '../../../web/src/city/roads-version.json' with { type: 'json' };

const FILE = path.resolve(import.meta.dirname, '../../../web/public/map/roads.kdr');

/** Phones must have the same road file to understand numbers of roads. */
export const ROADS_VERSION = roadsFile.version;
export const projection = projectionAt(CITY_CENTER.lng, CITY_CENTER.lat);

/** The phone sends places on roads, so they must lie on roads here too. */
const ON_ROAD_M = 6;
export const fixesOf = (points: readonly RidePoint[]): Fix[] =>
  points.map(([lng, lat, timeS]) => ({
    at: projection.toMetres(lng, lat),
    timeS,
    accuracyM: ON_ROAD_M,
  }));

async function load() {
  const net = new Network(await promisify(gunzip)(await readFile(FILE)));
  const index = new RoadIndex(net);
  const costs = costsFor(net, 'car');
  return { net, index, costs, router: new Router(net), matcher: new Matcher(net, index, costs) };
}
export type CityRoads = Awaited<ReturnType<typeof load>>;

let roads: Promise<CityRoads> | null = null;
/** Loaded when a ride first needs them. That takes a tenth of a second. */
export function cityRoads(): Promise<CityRoads> {
  roads ??= load().catch((error: unknown) => {
    roads = null;
    throw error;
  });
  return roads;
}
