/**
 * Turns the raw roads into the network for directions: junctions, and the roads between them with
 * what they allow, how they climb and how built-up they are. Run with `npm run map:roads`, after
 * `map:fetch` and `map:build`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { decodePart, heightIn, simplify, type Point } from '@kitnidoor/map';
import { ALLOWS, encodeRoads, type Road, type RoadKind, type RoadName } from '@kitnidoor/routing';
import { DETAIL_HALF_M, projection } from './area.ts';
import { plainLetters } from './letters.ts';
import { largestPart } from './parts.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const MAP = path.join(ROOT, 'apps/web/public/map');
const SHAPE_TOLERANCE_M = 1;
/** Satellite heights are uneven, so a climb is counted over pieces of this length. */
const CLIMB_PIECE_M = 180;

interface RawRoad {
  nodes: number[];
  geometry: { lat: number; lon: number }[];
  tags: Record<string, string>;
}
const KINDS: Record<string, RoadKind> = {
  motorway: 'motorway',
  trunk: 'trunk',
  primary: 'primary',
  secondary: 'secondary',
  tertiary: 'tertiary',
  unclassified: 'lane',
  road: 'lane',
  residential: 'residential',
  living_street: 'living',
  service: 'service',
  track: 'track',
  pedestrian: 'path',
  footway: 'path',
  path: 'path',
  bridleway: 'path',
  cycleway: 'path',
  steps: 'steps',
};
const ROUGH = /^(unpaved|ground|gravel|dirt|compacted|pebblestone|mud|earth)$/;

/** What a road allows, from its tags in OpenStreetMap. */
export function allowsOf(kind: RoadKind, tags: Record<string, string>): number {
  const isClosed = /^(private|no)$/.test(tags.access ?? '');
  const isPath = kind === 'path' || kind === 'steps';
  const isRoundabout = tags.junction === 'roundabout' || tags.junction === 'circular';
  const hasWheels =
    !isPath && !isClosed && !/^(no|private)$/.test(tags.motor_vehicle ?? tags.vehicle ?? '');
  const isOneWay =
    /^(yes|true|1)$/.test(tags.oneway ?? '') ||
    (tags.oneway !== 'no' && (isRoundabout || kind === 'motorway'));
  const isAgainst = tags.oneway === '-1';
  // A gate for cars rarely stops people on foot, unless the road says so.
  const isWalkable =
    /^(yes|designated|permissive)$/.test(tags.foot ?? '') ||
    (tags.foot !== 'no' && kind !== 'motorway' && tags.access !== 'no');
  return (
    (hasWheels && !isAgainst ? ALLOWS.wheelsForward : 0) +
    (hasWheels && (!isOneWay || isAgainst) ? ALLOWS.wheelsBackward : 0) +
    (isWalkable ? ALLOWS.foot : 0) +
    (isRoundabout ? ALLOWS.roundabout : 0) +
    (ROUGH.test(tags.surface ?? '') ? ALLOWS.rough : 0) +
    (tags.bridge === 'yes' ? ALLOWS.bridge : 0)
  );
}

function build(): void {
  const { elements } = JSON.parse(
    readFileSync(path.join(ROOT, 'data/map-raw/roads.json'), 'utf8'),
  ) as { elements: RawRoad[] };
  const readPart = (name: string) =>
    decodePart(gunzipSync(readFileSync(path.join(MAP, `${name}.kdm`))));
  const heights = readPart('fine').heights.find(({ halfSizeM }) => halfSizeM === DETAIL_HALF_M);
  if (!heights) throw new Error('Run `npm run map:build` first');
  const townAt = housesAround(
    readdirSync(path.join(MAP, 'blocks')).flatMap((file) => {
      const { boxes, buildings } = readPart(`blocks/${path.parse(file).name}`);
      return [...boxes.map(({ at }) => at), ...buildings.map(({ ring }) => ring[0]!)];
    }),
  );

  // A point that two roads share is a junction, and so is every end.
  const uses = new Map<number, number>();
  for (const { nodes } of elements) {
    for (const [index, node] of nodes.entries()) {
      const isEnd = index === 0 || index === nodes.length - 1;
      uses.set(node, (uses.get(node) ?? 0) + (isEnd ? 2 : 1));
    }
  }
  const names: RoadName[] = [{ name: '', nameHi: '' }];
  const nameIds = new Map<string, number>();
  const nameOf = (tags: Record<string, string>) => {
    const name = plainLetters(tags.name ?? tags['name:en'] ?? tags.ref?.split(';')[0] ?? '');
    if (name === '') return 0;
    const known = nameIds.get(name);
    if (known !== undefined) return known;
    names.push({ name, nameHi: tags['name:hi'] ?? '' });
    nameIds.set(name, names.length - 1);
    return names.length - 1;
  };

  interface Draft extends Omit<Road, 'from' | 'to'> {
    ends: [number, number];
  }
  const drafts: Draft[] = [];
  const places = new Map<number, Point>();
  for (const { nodes, geometry, tags } of elements) {
    const kind = KINDS[(tags.highway ?? '').replace(/_link$/, '')];
    if (!kind || tags.area === 'yes') continue;
    const allows = allowsOf(kind, tags);
    if ((allows & (ALLOWS.foot | ALLOWS.wheelsForward | ALLOWS.wheelsBackward)) === 0) continue;
    const points = geometry.map(({ lon, lat }) => projection.toMetres(lon, lat));
    let first = 0;
    const cut = (last: number) => {
      const [from, to] = [nodes[first], nodes[last]];
      const line = points.slice(first, last + 1);
      first = last;
      if (from === undefined || to === undefined || line.length < 2) return;
      if (!line.every(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) < DETAIL_HALF_M)) return;
      const shape = simplify(line, SHAPE_TOLERANCE_M);
      places.set(from, line[0]!);
      places.set(to, line.at(-1)!);
      const middle = shape[Math.floor(shape.length / 2)]!;
      drafts.push({
        ends: [from, to],
        kind,
        allows,
        name: nameOf(tags),
        ...climbOf(line, (x, y) => heightIn(heights, x, y)),
        town: townAt(middle),
        shape,
      });
    };
    for (let index = 1; index < nodes.length; index++) {
      if ((uses.get(nodes[index]!) ?? 0) > 1) cut(index);
    }
  }

  // A road that cannot be reached, or not be left again, would be a trap. Small islands lose the
  // permission, so that every start and goal can be joined to every other.
  for (const [forward, backward] of [
    [ALLOWS.wheelsForward, ALLOWS.wheelsBackward],
    [ALLOWS.foot, ALLOWS.foot],
  ] as const) {
    const links = drafts.flatMap(({ ends: [from, to], allows }): [number, number][] => [
      ...(allows & forward ? [[from, to] as [number, number]] : []),
      ...(allows & backward ? [[to, from] as [number, number]] : []),
    ]);
    const main = largestPart(links);
    for (const draft of drafts) {
      if (!draft.ends.every((end) => main.has(end))) draft.allows &= ~(forward | backward);
    }
  }
  const mask = ALLOWS.foot | ALLOWS.wheelsForward | ALLOWS.wheelsBackward;
  const kept = drafts.filter(({ allows }) => (allows & mask) !== 0);

  // Junctions that lie close together get numbers close together: small steps in the file, and
  // fewer waits for memory during a search.
  const used = [...new Set(kept.flatMap(({ ends }) => ends))];
  const order = (node: number) => {
    const [x, y] = places.get(node)!;
    const row = Math.floor(y / 400);
    return row * 200_000 + (row % 2 === 0 ? x : -x);
  };
  used.sort((a, b) => order(a) - order(b));
  const idOf = new Map(used.map((node, index) => [node, index]));
  const roads = kept
    .map(({ ends, ...road }): Road => ({
      ...road,
      from: idOf.get(ends[0])!,
      to: idOf.get(ends[1])!,
    }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const bytes = gzipSync(
    encodeRoads({ junctions: used.map((node) => places.get(node)!), roads, names }),
    { level: 9 },
  );
  writeFileSync(path.join(MAP, 'roads.kdr'), bytes);
  const version = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
  writeFileSync(
    path.join(ROOT, 'apps/web/src/city/roads-version.json'),
    `${JSON.stringify({ version })}\n`,
  );
  const count = (bit: number) => roads.filter(({ allows }) => allows & bit).length;
  console.log(
    `${used.length} junctions, ${roads.length} roads (${count(ALLOWS.wheelsForward)} for wheels, ` +
      `${count(ALLOWS.foot)} on foot, ${drafts.length - kept.length} islands left out), ` +
      `${names.length - 1} names, ${(bytes.length / 1e6).toFixed(2)} MB`,
  );
}

const CELL_M = 100;
/** So many houses in a square of 500 m are the densest quarters. */
const DENSEST = 700;
/** How built-up a place is, 0 to 15, from the houses in the 500 m around it. */
export function housesAround(houses: readonly Point[]): (place: Point) => number {
  const across = Math.ceil((2 * DETAIL_HALF_M) / CELL_M);
  const cell = (value: number) => Math.floor((value + DETAIL_HALF_M) / CELL_M);
  const counts = new Uint32Array(across ** 2);
  for (const [x, y] of houses) counts[cell(y) * across + cell(x)]!++;
  return ([x, y]) => {
    let sum = 0;
    for (let row = -2; row <= 2; row++) {
      for (let column = -2; column <= 2; column++) {
        sum += counts[(cell(y) + row) * across + cell(x) + column] ?? 0;
      }
    }
    return Math.min(15, Math.round((sum / DENSEST) * 15));
  };
}

/** Rise and fall along a line. Uneven spots shorter than a piece do not count. */
export function climbOf(line: readonly Point[], heightAt: (x: number, y: number) => number) {
  let [climbM, dropM, sinceM] = [0, 0, 0];
  let last = heightAt(...line[0]!);
  for (const [index, point] of line.entries()) {
    const before = line[index - 1];
    if (!before) continue;
    sinceM += Math.hypot(point[0] - before[0], point[1] - before[1]);
    if (sinceM < CLIMB_PIECE_M && index < line.length - 1) continue;
    const here = heightAt(...point);
    climbM += Math.max(0, here - last);
    dropM += Math.max(0, last - here);
    [last, sinceM] = [here, 0];
  }
  return { climbM, dropM };
}

if (process.argv[1] === import.meta.filename) build();
