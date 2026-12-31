import type { Point } from '@kitnidoor/map';
import { ALLOWS, encodeRoads, Network, type Road, type RoadSource } from '../src/index.ts';

export const BOTH = ALLOWS.wheelsForward + ALLOWS.wheelsBackward + ALLOWS.foot;
export const ONE_WAY = ALLOWS.wheelsForward + ALLOWS.foot;

export const roadBetween = (
  junctions: readonly Point[],
  from: number,
  to: number,
  more: Partial<Road> = {},
): Road => ({
  from,
  to,
  kind: 'residential',
  allows: BOTH,
  name: 0,
  climbM: 0,
  dropM: 0,
  town: 0,
  shape: [junctions[from]!, junctions[to]!],
  ...more,
});
export const networkOf = (source: Omit<RoadSource, 'names'>, names: string[] = []) =>
  new Network(
    encodeRoads({ ...source, names: ['', ...names].map((name) => ({ name, nameHi: '' })) }),
  );

/** Always the same numbers, so that a failure can be repeated. */
export function chances(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** A town with uneven streets, some one-way, some missing, of all kinds. */
export function randomTown(seed: number, across = 9): Network {
  const chance = chances(seed);
  const junctions: Point[] = Array.from({ length: across ** 2 }, (_, at) => [
    (at % across) * 100 + chance() * 60,
    Math.floor(at / across) * 100 + chance() * 60,
  ]);
  const kinds = ['trunk', 'secondary', 'residential', 'service', 'path'] as const;
  const roads: Road[] = [];
  for (let at = 0; at < junctions.length; at++) {
    for (const next of [at % across < across - 1 ? at + 1 : -1, at + across]) {
      if (next < 0 || next >= junctions.length || chance() < 0.15) continue;
      const isOneWay = chance() < 0.3;
      const flip = chance() < 0.5;
      roads.push(
        roadBetween(junctions, flip ? next : at, flip ? at : next, {
          kind: kinds[Math.floor(chance() * kinds.length)]!,
          allows: isOneWay ? ONE_WAY : BOTH,
          climbM: Math.floor(chance() * 20),
          town: Math.floor(chance() * 16),
        }),
      );
    }
  }
  return networkOf({ junctions, roads });
}
