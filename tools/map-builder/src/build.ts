/**
 * Turns the raw data into our map files. `base` is enough for a first picture, `fine` sharpens the
 * ground, and small files with streets and houses are loaded where the reader looks. Run with
 * `npm run map:build`, after `map:fetch` and `map:pictures`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  bitsOf,
  BLOCKS_M,
  emptyPart,
  encodePart,
  PICTURE_PIXELS,
  signedArea,
  simplify,
  STREETS_M,
  type Box,
  type Building,
  type LineKind,
  type MapLine,
  type MapName,
  type MapPart,
  type NameKind,
  type Point,
} from '@kitnidoor/map';
import { boxOf, DETAIL_HALF_M, projection, WORLD_HALF_M } from './area.ts';
import { blur } from './blur.ts';
import { boxAround } from './houses.ts';
import { openHeights } from './heights.ts';
import { plainLetters } from './letters.ts';

const RAW = path.resolve(import.meta.dirname, '../../../data/map-raw');
const OUT = path.resolve(import.meta.dirname, '../../../apps/web/public/map');
const LINE_TOLERANCE_M = 1;
const STOREY_M = 3.2;

interface Element {
  type: 'node' | 'way' | 'relation';
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}
const read = (name: string) =>
  (JSON.parse(readFileSync(path.join(RAW, `${name}.json`), 'utf8')) as { elements: Element[] })
    .elements;
const { toMetres, toLngLat } = projection;
const isOnMap = ([x, y]: Point) => Math.max(Math.abs(x), Math.abs(y)) < DETAIL_HALF_M;
const toPoints = (geometry: Element['geometry'] = []) =>
  geometry.map(({ lon, lat }) => toMetres(lon, lat));

/** Pieces of a line that are on the map. */
function onMap(line: readonly Point[]): Point[][] {
  const pieces: Point[][] = [[]];
  for (const point of line) {
    if (isOnMap(point)) pieces.at(-1)?.push(point);
    else if (pieces.at(-1)?.length) pieces.push([]);
  }
  return pieces.filter((piece) => piece.length > 1);
}

// --- Roads, rivers and rails ---
const ROADS: Record<string, LineKind> = {
  motorway: 'trunk',
  trunk: 'trunk',
  primary: 'primary',
  secondary: 'secondary',
  tertiary: 'tertiary',
  residential: 'street',
  unclassified: 'street',
  living_street: 'street',
  road: 'street',
  service: 'service',
  track: 'path',
  pedestrian: 'path',
  footway: 'path',
  path: 'path',
  steps: 'path',
  cycleway: 'path',
  bridleway: 'path',
};

const roads = read('roads');
const water = read('areas');
function linesFrom(elements: Element[], kindOf: (tags: Record<string, string>) => LineKind | null) {
  return elements.flatMap(({ tags = {}, geometry }): MapLine[] => {
    const kind = kindOf(tags);
    if (!kind) return [];
    return onMap(toPoints(geometry)).map((piece) => ({
      kind,
      points: simplify(piece, LINE_TOLERANCE_M),
    }));
  });
}
const roadLines = linesFrom(
  roads,
  ({ highway = '' }) => ROADS[highway.replace(/_link$/, '')] ?? null,
);
const waterLines = linesFrom(water, ({ waterway }) => {
  if (waterway === 'river') return 'river';
  return waterway ? 'stream' : null;
});
const railLines = linesFrom(read('rails'), ({ railway }) => (railway === 'rail' ? 'rail' : null));
const lines = [...waterLines, ...railLines, ...roadLines];
const isMain = ({ kind }: MapLine) => !['street', 'service', 'path', 'stream'].includes(kind);

// --- Houses ---
/** Squares of 4 m that hold a building of OpenStreetMap. */
const MASK_M = 4;
const maskSize = (2 * DETAIL_HALF_M) / MASK_M;
const cellOf = ([x, y]: Point, cellM: number, size: number) =>
  Math.floor((y + DETAIL_HALF_M) / cellM) * size + Math.floor((x + DETAIL_HALF_M) / cellM);
const isDrawn = new Uint8Array(maskSize ** 2);
const buildings = read('buildings').flatMap(({ tags = {}, geometry }): Building[] => {
  const corners = toPoints(geometry).slice(0, -1);
  const ring = simplify([...corners, ...corners.slice(0, 1)], 0.4).slice(0, -1);
  if (ring.length < 3 || !ring.every(isOnMap) || Math.abs(signedArea(ring)) < 12) return [];
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += MASK_M) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += MASK_M) {
      isDrawn[cellOf([x, y], MASK_M, maskSize)] = 1;
    }
  }
  const known = Number.parseFloat(tags.height ?? '');
  const storeys = Number.parseFloat(tags['building:levels'] ?? '');
  const guessed = storeysFor(Math.abs(signedArea(ring)), ring[0] ?? [0, 0]);
  const heightM = known > 0 ? known : (storeys > 0 ? storeys : guessed) * STOREY_M;
  return [{ heightM: Math.min(heightM, 80), ring }];
});
/** Neither source knows most heights. Larger houses get more storeys, and neighbours differ. */
function storeysFor(areaM2: number, [x, y]: Point): number {
  const chance = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43_758.5453) % 1;
  if (areaM2 < 45) return 1;
  if (areaM2 < 120) return chance < 0.45 ? 1 : 2;
  if (areaM2 < 400) return chance < 0.25 ? 1 : chance < 0.75 ? 2 : 3;
  return chance < 0.5 ? 2 : chance < 0.85 ? 3 : 4;
}
const boxes: Box[] = [];
for (const square of ['123121130', '123121131', '123121132', '123121133']) {
  for (const line of readFileSync(path.join(RAW, `ms-${square}.jsonl`), 'utf8').split('\n')) {
    const found = /"coordinates": (\[.*\])\}/.exec(line)?.[1];
    if (!found || line.includes('MultiPolygon')) continue;
    const [outline = []] = JSON.parse(found) as [number, number][][];
    const ring = outline.slice(0, -1).map(([lng, lat]) => toMetres(lng, lat));
    if (ring.length < 3 || !ring.every(isOnMap)) continue;
    const box = boxAround(ring);
    if (box.widthM < 2.5 || isDrawn[cellOf(box.at, MASK_M, maskSize)]) continue;
    boxes.push({ ...box, heightM: storeysFor(box.lengthM * box.widthM, box.at) * STOREY_M });
  }
}

// --- Trees: green pixels of the satellite picture that no road or house covers ---
const TREE_M = 10;
const treeSize = (2 * DETAIL_HALF_M) / TREE_M;
const isTaken = new Uint8Array(treeSize ** 2);
const take = (x: number, y: number) => {
  if (isOnMap([x, y])) isTaken[cellOf([x, y], TREE_M, treeSize)] = 1;
};
function* along(points: readonly Point[], everyM: number): Generator<Point> {
  for (const [index, to] of points.slice(1).entries()) {
    const from = points[index] ?? to;
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / everyM);
    for (let step = 0; step < steps; step++) {
      const share = (step + 0.5) / steps;
      yield [from[0] + share * (to[0] - from[0]), from[1] + share * (to[1] - from[1])];
    }
  }
}
for (const { kind, points } of lines) {
  if (kind === 'path' || kind === 'stream') continue;
  for (const [x, y] of along(points, 5)) {
    take(x, y);
    if (['trunk', 'primary', 'secondary', 'river'].includes(kind)) {
      for (const [dx, dy] of [
        [8, 0],
        [-8, 0],
        [0, 8],
        [0, -8],
      ] as const)
        take(x + dx, y + dy);
    }
  }
}
for (const { at, lengthM } of boxes) {
  take(...at);
  const reach = lengthM / 2;
  if (reach > 5) {
    for (const step of [-reach, reach]) {
      take(at[0] + step, at[1]);
      take(at[0], at[1] + step);
    }
  }
}
for (const { ring } of buildings) for (const [x, y] of ring) take(x, y);
const ground = readFileSync(path.join(RAW, 'ground.rgb'));
const groundSize = PICTURE_PIXELS * 16;
const isTree = (x: number, y: number) => {
  if (isTaken[cellOf([x, y], TREE_M, treeSize)]) return false;
  const pixel = (2 * DETAIL_HALF_M) / groundSize;
  const column = Math.floor((x + DETAIL_HALF_M) / pixel);
  const row = Math.floor((DETAIL_HALF_M - y) / pixel);
  const [red = 0, green = 0, blue = 0] = ground.subarray((row * groundSize + column) * 3);
  // Leaves are green and dark. Fields are green and bright, bare ground is red.
  return green > red * 1.02 && green > blue * 1.04 && green < 92;
};

// --- Light of the streets at night ---
const GLOW = 1024;
const light = new Float32Array(GLOW ** 2);
const LIT: Partial<Record<LineKind, number>> = {
  trunk: 2,
  primary: 2,
  secondary: 1.7,
  tertiary: 1.4,
  street: 1,
  service: 0.6,
};
const glowM = (2 * DETAIL_HALF_M) / GLOW;
for (const { kind, points } of roadLines) {
  const power = LIT[kind];
  if (!power) continue;
  for (const point of along(points, 15)) {
    const at = cellOf(point, glowM, GLOW);
    light[at] = (light[at] ?? 0) + power * 0.25;
  }
}
const glow = {
  size: GLOW,
  // Steps of 8 cannot be seen, and make the file a good deal smaller.
  pixels: Uint8Array.from(
    blur(light, GLOW, 1),
    (value) => Math.round((Math.min(1, value * 1.1) * 255) / 8) * 8 - (value > 0.98 ? 1 : 0),
  ),
};

// --- Heights ---
async function heightsOf(halfSizeM: number, size: number, level: number) {
  const heightAt = await openHeights(boxOf(halfSizeM), level);
  const stepM = (2 * halfSizeM) / (size - 1);
  const metres = new Float32Array(size * size);
  for (let at = 0; at < metres.length; at++) {
    const [lng, lat] = toLngLat(
      (at % size) * stepM - halfSizeM,
      Math.floor(at / size) * stepM - halfSizeM,
    );
    metres[at] = heightAt(lng, lat);
  }
  return { halfSizeM, size, metres };
}
const [far, fine] = await Promise.all([
  heightsOf(WORLD_HALF_M, 513, 2),
  heightsOf(DETAIL_HALF_M, 2049, 0),
]);
const half = {
  halfSizeM: DETAIL_HALF_M,
  size: 1025,
  metres: Float32Array.from({ length: 1025 ** 2 }, (_, at) => {
    const value = fine.metres[Math.floor(at / 1025) * 2 * 2049 + (at % 1025) * 2] ?? 0;
    return Math.round(value);
  }),
};

// --- Names ---
const PLACES: Record<string, NameKind> = {
  city: 'city',
  town: 'city',
  suburb: 'suburb',
  neighbourhood: 'suburb',
  quarter: 'suburb',
  village: 'village',
  hamlet: 'village',
  locality: 'village',
};
const AMENITIES: Record<string, NameKind> = {
  hospital: 'hospital',
  clinic: 'hospital',
  doctors: 'hospital',
  dentist: 'hospital',
  pharmacy: 'hospital',
  blood_bank: 'hospital',
  university: 'college',
  college: 'college',
  school: 'school',
  kindergarten: 'school',
  bus_station: 'busStation',
  marketplace: 'shop',
  restaurant: 'food',
  cafe: 'food',
  fast_food: 'food',
  bar: 'food',
  ice_cream: 'food',
  food_court: 'food',
  place_of_worship: 'temple',
  fuel: 'fuel',
  bank: 'bank',
  atm: 'bank',
  police: 'office',
  post_office: 'office',
  townhall: 'office',
  courthouse: 'office',
  library: 'office',
  community_centre: 'office',
  cinema: 'sight',
  theatre: 'sight',
};
function nameKindOf(tags: Record<string, string>): NameKind | null {
  if (tags.place) return PLACES[tags.place] ?? null;
  if (tags.railway === 'station' || tags.aeroway) return 'station';
  if (tags.highway === 'bus_stop') return 'busStop';
  if (tags.amenity) return AMENITIES[tags.amenity] ?? null;
  if (tags.shop) return 'shop';
  if (tags.natural === 'peak') return 'peak';
  if (/^(hotel|hostel|guest_house|motel|resort)$/.test(tags.tourism ?? '')) return 'hotel';
  if (tags.tourism || tags.historic) return 'sight';
  if (tags.leisure) return 'park';
  return tags.office ? 'office' : null;
}
const middle = (points: readonly Point[]): Point => [
  points.reduce((sum, [x]) => sum + x, 0) / points.length,
  points.reduce((sum, [, y]) => sum + y, 0) / points.length,
];
/** Some names are typed without capitals. */
const capitalized = (name: string) =>
  name.replace(
    /^\p{Ll}|(?<= )\p{Ll}{4,}/gu,
    (part) => part.charAt(0).toUpperCase() + part.slice(1),
  );
/** Notes that people typed into the name field of a landmark. */
const isNote = (name: string) => /^#|proposed|^(children|aeroplane|yes|shop)$/i.test(name);
/** Mistakes in the source that every reader would see. */
const SPELLING: Record<string, string> = { 'Clowk Tower': 'Clock Tower' };
const everyPlaceName = read('places').flatMap(({ tags = {}, lat, lon, center }): MapName[] => {
  const kind = nameKindOf(tags);
  const place = center ?? (lat !== undefined && lon !== undefined ? { lat, lon } : null);
  if (!kind || !place) return [];
  const at = toMetres(place.lon, place.lat);
  const written = capitalized(plainLetters(tags['name:en'] ?? tags.name ?? ''));
  const name = SPELLING[written] ?? written;
  if (!isOnMap(at) || name === '' || isNote(name)) return [];
  return [{ kind, at, name, nameHi: tags['name:hi'] ?? '', angleDeg: 0 }];
});
/** Some landmarks were drawn twice, as a point and as an outline. */
const placeNames = everyPlaceName.filter(
  ({ name, at }, index) =>
    !everyPlaceName
      .slice(0, index)
      .some(
        (other) =>
          other.name === name && Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) < 150,
      ),
);
/** One name for each 1.5 km of a road or river, in the middle of a straight piece. */
function namesAlong(
  elements: Element[],
  kind: NameKind,
  isWanted: (tags: Record<string, string>) => boolean,
) {
  const taken = new Map<string, Point[]>();
  const names: MapName[] = [];
  const pieces = elements
    .filter(({ tags = {} }) => tags.name && isWanted(tags))
    .flatMap(({ tags = {}, geometry }) =>
      onMap(toPoints(geometry)).flatMap((line) => {
        const straight = simplify(line, 12);
        return straight.slice(1).map((to, index) => ({ tags, from: straight[index] ?? to, to }));
      }),
    )
    .map((piece) => ({
      ...piece,
      lengthM: Math.hypot(piece.to[0] - piece.from[0], piece.to[1] - piece.from[1]),
    }))
    .filter(({ lengthM }) => lengthM > 60)
    .sort((a, b) => b.lengthM - a.lengthM);
  for (const { tags, from, to } of pieces) {
    const name = plainLetters(tags['name:en'] ?? tags.name ?? '');
    const at = middle([from, to]);
    const others = taken.get(name) ?? [];
    if (others.some(([x, y]) => Math.hypot(x - at[0], y - at[1]) < 1500)) continue;
    taken.set(name, [...others, at]);
    const angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
    names.push({ kind, at, name, nameHi: tags['name:hi'] ?? '', angleDeg: angle });
  }
  return names;
}

const roadNames = namesAlong(roads, 'road', ({ highway = '' }) =>
  /^(trunk|primary|secondary|tertiary|residential|unclassified)$/.test(highway),
);
const riverNames = namesAlong(water, 'river', ({ waterway }) => waterway === 'river');

// --- Files ---
rmSync(path.join(OUT, 'streets'), { recursive: true, force: true });
rmSync(path.join(OUT, 'blocks'), { recursive: true, force: true });
const hash = createHash('sha256');
const totals: Record<string, { files: number; bytes: number; largest: number }> = {};
function save(name: string, part: MapPart): void {
  const packed = gzipSync(encodePart(part), { level: 9 });
  const file = path.join(OUT, `${name}.kdm`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, packed);
  hash.update(packed);
  const total = (totals[name.split('/')[0] ?? name] ??= { files: 0, bytes: 0, largest: 0 });
  total.files++;
  total.bytes += packed.length;
  total.largest = Math.max(total.largest, packed.length);
}
function group<T>(things: readonly T[], sizeM: number, placeOf: (thing: T) => Point) {
  const across = (2 * DETAIL_HALF_M) / sizeM;
  const groups = Array.from({ length: across ** 2 }, (): T[] => []);
  for (const thing of things) groups[cellOf(placeOf(thing), sizeM, across)]?.push(thing);
  return { groups, across };
}
/** Things close together follow each other in the file, so the steps stay small. */
const near = ([x, y]: Point) => Math.floor(y / 60) * 100_000 + x;
const first = ({ points }: MapLine) => points[0] ?? [0, 0];

/** Cuts a long street where it leaves a tile. */
function perTile(line: MapLine, sizeM: number): MapLine[] {
  const cut: MapLine[] = [];
  let last = -1;
  for (const [index, to] of line.points.slice(1).entries()) {
    const from = line.points[index] ?? to;
    const cell = cellOf(middle([from, to]), sizeM, 1000);
    if (cell === last) cut.at(-1)?.points.push(to);
    else cut.push({ kind: line.kind, points: [from, to] });
    last = cell;
  }
  return cut;
}
const streets = group(
  lines.filter((line) => !isMain(line)).flatMap((line) => perTile(line, STREETS_M)),
  STREETS_M,
  ({ points }) => middle(points.slice(0, 2)),
);
for (const [index, members] of streets.groups.entries()) {
  const [x, y] = [index % streets.across, Math.floor(index / streets.across)];
  const origin: Point = [x * STREETS_M - DETAIL_HALF_M, y * STREETS_M - DETAIL_HALF_M];
  members.sort((a, b) => near(first(a)) - near(first(b)));
  save(`streets/${x}-${y}`, { ...emptyPart(origin), lines: members });
}
const byBox = group(boxes, BLOCKS_M, ({ at }) => at);
const byBuilding = group(buildings, BLOCKS_M, ({ ring }) => ring[0] ?? [0, 0]);
const hasBlock = new Set<number>();
let treeCount = 0;
for (const [index, members] of byBox.groups.entries()) {
  const [x, y] = [index % byBox.across, Math.floor(index / byBox.across)];
  const origin: Point = [x * BLOCKS_M - DETAIL_HALF_M, y * BLOCKS_M - DETAIL_HALF_M];
  let here = 0;
  const trees = bitsOf(BLOCKS_M / TREE_M, (column, row) => {
    const found = isTree(origin[0] + (column + 0.5) * TREE_M, origin[1] + (row + 0.5) * TREE_M);
    if (found) here++;
    return found;
  });
  treeCount += here;
  const shaped = byBuilding.groups[index] ?? [];
  if (members.length + shaped.length + here === 0) continue;
  hasBlock.add(index);
  members.sort((a, b) => near(a.at) - near(b.at));
  save(`blocks/${x}-${y}`, {
    ...emptyPart(origin),
    boxes: members,
    buildings: shaped,
    trees: here > 0 ? trees : null,
  });
}
save('base', {
  ...emptyPart(),
  heights: [far, half],
  glow,
  blocks: bitsOf(byBox.across, (x, y) => hasBlock.has(y * byBox.across + x)),
  lines: lines.filter(isMain),
  names: [...placeNames, ...riverNames, ...roadNames],
});
save('fine', { ...emptyPart(), heights: [fine] });
hash.update(readFileSync(path.join(OUT, 'pictures/3/3-3.webp')));
writeFileSync(
  path.resolve(import.meta.dirname, '../../../apps/web/src/city/map-version.json'),
  `${JSON.stringify({ version: hash.digest('hex').slice(0, 10) })}\n`,
);
console.log(
  `${boxes.length} houses, ${buildings.length} drawn buildings, ${treeCount} trees, ` +
    `${lines.length} lines, ${placeNames.length + riverNames.length + roadNames.length} names`,
);
for (const [name, { files, bytes, largest }] of Object.entries(totals)) {
  console.log(
    `${name}: ${files} files, ${(bytes / 1e6).toFixed(1)} MB, largest ${(largest / 1e3).toFixed(0)} KB`,
  );
}
