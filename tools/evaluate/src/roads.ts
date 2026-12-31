import { Network, RoadIndex, Router } from '@kitnidoor/routing';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const FILE = path.resolve(import.meta.dirname, '../../../apps/web/public/map/roads.kdr');

/** The same road network that the app uses. */
export function loadRoads() {
  const net = new Network(gunzipSync(readFileSync(FILE)));
  return { net, index: new RoadIndex(net), router: new Router(net) };
}
