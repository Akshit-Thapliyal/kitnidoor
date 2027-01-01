import type { Point } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import {
  ALLOWS,
  costsFor,
  MODES,
  Network,
  RoadIndex,
  Router,
  routesBetween,
  shareUntil,
  turnCost,
  turnDeg,
  type Costs,
  type OnRoad,
  type Route,
} from '../src/index.ts';
import { BOTH, chances, networkOf, ONE_WAY, randomTown, roadBetween } from './helpers.ts';

/** The answer in the simplest way there is: try to improve everything until nothing changes. */
function slowAnswer(net: Network, costs: Costs, from: OnRoad, to: OnRoad): number {
  const { ways, mode } = costs;
  const until = new Array<number>(ways.length).fill(Infinity);
  for (const way of [from.road * 2, from.road * 2 + 1]) {
    until[way] = ways[way]! * (1 - shareUntil(net, way, from.alongM));
  }
  for (let hasChanged = true; hasChanged;) {
    hasChanged = false;
    for (let way = 0; way < ways.length; way++) {
      for (let next = 0; next < ways.length; next++) {
        if (net.head[way] !== net.tail[next]) continue;
        const seconds = until[way]! + turnCost(net, mode, way, next) + ways[next]!;
        if (seconds < until[next]! - 1e-9) [until[next], hasChanged] = [seconds, true];
      }
    }
  }
  let best = Infinity;
  for (const goal of [to.road * 2, to.road * 2 + 1]) {
    if (ways[goal] === Infinity) continue;
    const into = ways[goal]! * shareUntil(net, goal, to.alongM);
    if (from.road === to.road) {
      const ahead = shareUntil(net, goal, to.alongM) - shareUntil(net, goal, from.alongM);
      if (ahead >= 0) best = Math.min(best, ahead * ways[goal]!);
    }
    for (let way = 0; way < ways.length; way++) {
      if (net.head[way] !== net.tail[goal]) continue;
      best = Math.min(best, until[way]! + turnCost(net, mode, way, goal) + into);
    }
  }
  return best;
}

describe('the search', () => {
  it.each(MODES)('finds the best way for %s, as the slowest and simplest method does', (mode) => {
    for (let seed = 1; seed <= 12; seed++) {
      const net = randomTown(seed, 6);
      const costs = costsFor(net, mode);
      const router = new Router(net);
      const index = new RoadIndex(net);
      const chance = chances(seed * 7);
      const isOpen = (road: number) =>
        costs.ways[road * 2]! < Infinity || costs.ways[road * 2 + 1]! < Infinity;
      for (let trip = 0; trip < 4; trip++) {
        const place = (): Point => [chance() * 600, chance() * 600];
        const [from, to] = [index.nearest(place(), isOpen)!, index.nearest(place(), isOpen)!];
        const wanted = slowAnswer(net, costs, from, to);
        const found = router.find(costs, from, to)?.seconds ?? Infinity;
        const plain = router.find(costs, from, to, 0)?.seconds ?? Infinity;
        if (wanted === Infinity) expect(found).toBe(Infinity);
        else expect(found).toBeCloseTo(wanted, 4);
        expect(plain).toBe(found === Infinity ? Infinity : plain);
        if (wanted !== Infinity) expect(plain).toBeCloseTo(wanted, 4);
      }
    }
  });

  it('keeps to the direction of a one-way road, and lets people on foot go both ways', () => {
    const junctions: Point[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ];
    const net = networkOf({
      junctions,
      roads: [
        roadBetween(junctions, 0, 1, { allows: ONE_WAY }),
        roadBetween(junctions, 1, 2),
        roadBetween(junctions, 2, 3),
        roadBetween(junctions, 3, 0),
      ],
    });
    const [router, index] = [new Router(net), new RoadIndex(net)];
    const lengthOfTrip = (mode: 'car' | 'foot') => {
      const routes = routesBetween(router, index, costsFor(net, mode), [80, 0], [20, 0]);
      return (routes as Route[])[0]?.lengthM ?? 0;
    };
    expect(lengthOfTrip('foot')).toBeCloseTo(60, 0);
    expect(lengthOfTrip('car')).toBeCloseTo(340, 0);
  });

  it('starts on the better side of a divided road', () => {
    // Two one-way roads 14 m apart. The nearer one leads the wrong way, with a long way round.
    const junctions: Point[] = [
      [0, 0],
      [1000, 0],
      [0, 14],
      [1000, 14],
    ];
    const net = networkOf({
      junctions,
      roads: [
        roadBetween(junctions, 0, 1, { allows: ONE_WAY }),
        roadBetween(junctions, 3, 2, { allows: ONE_WAY }),
        roadBetween(junctions, 1, 3),
        roadBetween(junctions, 2, 0),
      ],
    });
    const router = new Router(net);
    const costs = costsFor(net, 'car');
    const routes = routesBetween(router, new RoadIndex(net), costs, [500, 0], [100, 14]);
    expect((routes as Route[])[0]?.lengthM).toBeCloseTo(400, 0);
  });

  it('says why there is no way', () => {
    const junctions: Point[] = [
      [0, 0],
      [100, 0],
      [5000, 0],
      [5100, 0],
    ];
    const roads = [roadBetween(junctions, 0, 1), roadBetween(junctions, 2, 3)];
    const net = networkOf({ junctions, roads });
    const [router, index] = [new Router(net), new RoadIndex(net)];
    const costs = costsFor(net, 'car');
    expect(routesBetween(router, index, costs, [0, 0], [5050, 0])).toBe('noWay');
    expect(routesBetween(router, index, costs, [0, 9000], [50, 0])).toBe('noRoadAtStart');
    expect(routesBetween(router, index, costs, [0, 0], [50, 9000])).toBe('noRoadAtEnd');
  });
});

describe('costs', () => {
  const junctions: Point[] = [
    [0, 0],
    [1000, 0],
  ];
  const secondsOn = (more: Parameters<typeof roadBetween>[3], mode: 'car' | 'foot' = 'car') =>
    costsFor(networkOf({ junctions, roads: [roadBetween(junctions, 0, 1, more)] }), mode).ways;

  it('makes hills, dense streets and rough roads slower', () => {
    const plain = secondsOn({})[0]!;
    expect(secondsOn({ climbM: 100 })[0]).toBeGreaterThan(plain * 1.5);
    expect(secondsOn({ town: 15 })[0]).toBeGreaterThan(plain * 1.3);
    expect(secondsOn({ allows: BOTH + ALLOWS.rough })[0]).toBeGreaterThan(plain * 1.5);
  });
  it('adds ten minutes for 100 m of climb on foot, and nothing on the way down', () => {
    const [level, up, down] = [
      secondsOn({}, 'foot')[0]!,
      secondsOn({ climbM: 100 }, 'foot')[0]!,
      secondsOn({ climbM: 100 }, 'foot')[1]!,
    ];
    expect(up - level).toBeCloseTo(600, 0);
    expect(down).toBeCloseTo(level, 5);
  });
});

describe('directions', () => {
  /** A cross with a named road from south to north, and one to the east. */
  const junctions: Point[] = [
    [0, -300],
    [0, 0],
    [0, 300],
    [300, 0],
    [-300, 0],
  ];
  const net = networkOf(
    {
      junctions,
      roads: [
        roadBetween(junctions, 0, 1, { name: 1 }),
        roadBetween(junctions, 1, 2, { name: 1 }),
        roadBetween(junctions, 1, 3, { name: 2 }),
        roadBetween(junctions, 4, 1, { name: 3 }),
      ],
    },
    ['Rajpur Road', 'Lytton Road', 'Chakrata Road'],
  );
  const stepsTo = (to: Point) => {
    const routes = routesBetween(
      new Router(net),
      new RoadIndex(net),
      costsFor(net, 'car'),
      [0, -300],
      to,
    );
    return (routes as Route[])[0]!.steps;
  };

  it('names the turn and the road', () => {
    expect(stepsTo([300, 0]).map(({ turn, name }) => [turn, name])).toEqual([
      ['start', 'Rajpur Road'],
      ['right', 'Lytton Road'],
    ]);
    expect(stepsTo([-300, 0]).map(({ turn }) => turn)).toEqual(['start', 'left']);
  });
  it('is quiet where the road just goes on', () => {
    const steps = stepsTo([0, 300]);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.lengthM).toBeCloseTo(600, 0);
  });
  it('counts the exits of a roundabout', () => {
    // Driving on the left, a roundabout runs clockwise: in from the south, past west, out north.
    const places: Point[] = [
      ...([
        [0, -20],
        [-20, 0],
        [0, 20],
        [20, 0],
      ] as Point[]),
      ...([
        [0, -200],
        [-200, 0],
        [0, 200],
        [200, 0],
      ] as Point[]),
    ];
    const ring = { allows: ONE_WAY + ALLOWS.roundabout };
    const round = networkOf({
      junctions: places,
      roads: [
        ...[0, 1, 2, 3].map((at) => roadBetween(places, at, (at + 1) % 4, ring)),
        ...[0, 1, 2, 3].map((at) => roadBetween(places, at + 4, at)),
      ],
    });
    const routes = routesBetween(
      new Router(round),
      new RoadIndex(round),
      costsFor(round, 'car'),
      [0, -200],
      [200, 0],
    );
    const [, exit] = (routes as Route[])[0]!.steps;
    expect(exit).toMatchObject({ turn: 'roundabout', exit: 3 });
  });
  it('offers other ways only if they are really different and not much slower', () => {
    const town = randomTown(3, 12);
    const costs = costsFor(town, 'car');
    const routes = routesBetween(
      new Router(town),
      new RoadIndex(town),
      costs,
      [50, 50],
      [1100, 1100],
    );
    if (typeof routes === 'string') throw new Error(routes);
    expect(routes.length).toBeGreaterThan(1);
    for (const [at, route] of routes.entries()) {
      expect(route.seconds).toBeGreaterThanOrEqual(routes[at - 1]?.seconds ?? 0);
      expect(route.seconds).toBeLessThanOrEqual(routes[0]!.seconds * 1.4 + 120);
      const walked = route.steps.reduce((sum, { lengthM }) => sum + lengthM, 0);
      expect(walked).toBeCloseTo(route.lengthM, 0);
    }
  });
});

describe('the road file', () => {
  it('refuses other files and broken ones', () => {
    expect(() => new Network(new TextEncoder().encode('KDM2 something else'))).toThrow();
    expect(() => new Network(new TextEncoder().encode('KDR1'))).toThrow(RangeError);
  });
  it('knows directions around north', () => {
    expect(turnDeg(350, 10)).toBe(20);
    expect(turnDeg(10, 350)).toBe(-20);
  });
});
