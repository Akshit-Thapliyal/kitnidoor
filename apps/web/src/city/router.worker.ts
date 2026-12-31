/**
 * Finds ways in the background, so that the map stays smooth. The road network is loaded once, when
 * somebody first asks. Where they go never leaves the browser.
 */
import type { Point } from '@kitnidoor/map';
import {
  costsFor,
  Network,
  RoadIndex,
  Router,
  routesBetween,
  type Costs,
  type Mode,
  type NoRoute,
  type Route,
} from '@kitnidoor/routing';

export interface Question {
  id: number;
  url: string;
  from: Point;
  to: Point;
  by: Mode;
}
export type Answer = { id: number; result: Route[] | NoRoute } | { id: number; problem: string };

interface Engine {
  router: Router;
  index: RoadIndex;
  costs: Map<Mode, Costs>;
}
let engine: Promise<Engine> | null = null;

async function start(url: string): Promise<Engine> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`The roads answered ${response.status}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream('gzip'));
  const net = new Network(new Uint8Array(await new Response(unpacked).arrayBuffer()));
  return { router: new Router(net), index: new RoadIndex(net), costs: new Map() };
}

async function answer({ url, from, to, by }: Question): Promise<Route[] | NoRoute> {
  engine ??= start(url);
  const { router, index, costs } = await engine;
  const known = costs.get(by) ?? costsFor(router.net, by);
  costs.set(by, known);
  return routesBetween(router, index, known, from, to);
}

self.onmessage = async ({ data }: MessageEvent<Question>) => {
  let reply: Answer;
  try {
    reply = { id: data.id, result: await answer(data) };
  } catch (error) {
    // The next question loads the roads again.
    engine = null;
    reply = { id: data.id, problem: String(error) };
  }
  self.postMessage(reply);
};
