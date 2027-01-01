/**
 * Turns the raw data into our map files. `base` is enough for a first picture, `fine` sharpens the
 * ground, and small files with streets and houses are loaded where the reader looks. Run with
 * `npm run map:build`, after `map:fetch`, `map:pictures` and `map:cover`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  bitsOf,
  BLOCKS_M,
  boxAround,
  emptyPart,
  encodePart,
  signedArea,
  simplify,
  STREETS_M,
  type Area,
  type AreaKind,
  type Box,
  type Building,
  type Heights,
  type LineKind,
  type MapLine,
  type MapName,
  type MapPart,
  type NamedWay,
  type NameKind,
  type Point,
} from '@kitnidoor/map';
import { boxOf, DETAIL_HALF_M, projection, WORLD_HALF_M } from './area.ts';
import { blur } from './blur.ts';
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
  members?: { role: string; geometry?: { lat: number; lon: number }[] }[];
}
const read = (name: string) =>
  (JSON.parse(readFileSync(path.join(RAW, `${name}.json`), 'utf8')) as { elements: Element[] })
    .elements;
const { toMetres, toLngLat } = projection;
const isWithin = ([x, y]: Point, halfM: number) => Math.max(Math.abs(x), Math.abs(y)) < halfM;
const isOnMap = (point: Point) => isWithin(point, DETAIL_HALF_M);
const toPoints = (geometry: Element['geometry'] = []) =>
  geometry.map(({ lon, lat }) => toMetres(lon, lat));

/** Pieces of a line that are on the map. */
function onMap(line: readonly Point[], isIn = isOnMap): Point[][] {
  const pieces: Point[][] = [[]];
  for (const point of line) {
    if (isIn(point)) pieces.at(-1)?.push(point);
    else if (pieces.at(-1)?.length) pieces.push([]);
  }
  return pieces.filter((piece) => piece.length > 1);
}

const lengthOf = (line: readonly Point[]) =>
  line.slice(1).reduce((sum, [x, y], index) => {
    const [fromX, fromY] = line[index] ?? [x, y];
    return sum + Math.hypot(x - fromX, y - fromY);
  }, 0);
const isNear = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3;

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
function linesFrom(
  elements: Element[],
  kindOf: (tags: Record<string, string>) => LineKind | null,
  isIn = isOnMap,
) {
  return elements.flatMap(({ tags = {}, geometry }): MapLine[] => {
    const kind = kindOf(tags);
    if (!kind) return [];
    const isBackwards = tags.oneway === '-1';
    return onMap(toPoints(geometry), isIn).map((piece) => {
      const points = simplify(piece, LINE_TOLERANCE_M);
      return {
        kind,
        points: isBackwards ? points.toReversed() : points,
        isOneWay: isBackwards || tags.oneway === 'yes' || tags.junction === 'roundabout',
        isBridge: tags.bridge !== undefined && tags.bridge !== 'no',
      };
    });
  });
}
const roadKind = ({ highway = '' }) => ROADS[highway.replace(/_link$/, '')] ?? null;
const roadLines = linesFrom(roads, roadKind);
/** Some short pieces claim to be a highway, far from any other. They are streets like their neighbours. */
const MAIN_ROADS = new Set<LineKind>(['trunk', 'primary', 'secondary']);
const mainEnds = roadLines
  .filter(({ kind }) => MAIN_ROADS.has(kind))
  .flatMap((line) => [line.points[0]!, line.points.at(-1)!].map((at) => ({ at, line })));
for (const line of roadLines) {
  if (!MAIN_ROADS.has(line.kind) || lengthOf(line.points) > 80) continue;
  const isAlone = !mainEnds.some(
    (end) => end.line !== line && line.points.some((point) => isNear(point, end.at)),
  );
  if (isAlone) line.kind = 'tertiary';
}
const waterKind = ({ waterway }: Record<string, string>): LineKind | null => {
  if (waterway === 'river') return 'river';
  return waterway ? 'stream' : null;
};
const waterLines = linesFrom(water, waterKind);
const railLines = linesFrom(read('rails'), ({ railway }) => (railway === 'rail' ? 'rail' : null));
const lines = [...waterLines, ...railLines, ...roadLines];
/** Highways and rivers go on around the part with streets, so that it does not end in nothing. */
const isAround = (point: Point) =>
  isWithin(point, WORLD_HALF_M) && !isWithin(point, DETAIL_HALF_M - 400);
const around = read('far');
const farLines = [
  ...linesFrom(around, waterKind, isAround),
  ...linesFrom(around, roadKind, isAround),
];
const isMain = ({ kind }: MapLine) => !['street', 'service', 'path', 'stream'].includes(kind);

// --- Land and water ---
const LAND: Record<string, AreaKind> = {
  'leisure=park': 'park',
  'leisure=garden': 'park',
  'leisure=golf_course': 'park',
  'leisure=playground': 'park',
  'tourism=zoo': 'park',
  'landuse=grass': 'park',
  'landuse=village_green': 'park',
  'landuse=recreation_ground': 'park',
  'landuse=orchard': 'park',
  'landuse=cemetery': 'park',
  'leisure=pitch': 'pitch',
  'leisure=stadium': 'pitch',
  'leisure=sports_centre': 'pitch',
  'amenity=school': 'campus',
  'amenity=college': 'campus',
  'amenity=university': 'campus',
  'landuse=education': 'campus',
  'amenity=hospital': 'hospital',
  'landuse=industrial': 'works',
  'landuse=commercial': 'works',
  'landuse=retail': 'works',
  'landuse=railway': 'works',
  'amenity=marketplace': 'works',
  'aeroway=aerodrome': 'works',
  'landuse=military': 'military',
  'natural=sand': 'sand',
  'natural=wetland': 'wetland',
  'amenity=parking': 'square',
  'amenity=bus_station': 'square',
  'amenity=place_of_worship': 'square',
  'landuse=religious': 'square',
};
/** Large and quiet shapes first, so that the small ones lie on top. */
const AREA_ORDER: AreaKind[] = [
  ...(['military', 'works', 'campus', 'hospital', 'wetland', 'sand'] as const),
  ...(['park', 'square', 'pitch', 'water'] as const),
];
function areaKindOf(tags: Record<string, string>): AreaKind | null {
  if (tags.natural === 'water' || tags.landuse === 'reservoir') return 'water';
  for (const [key, value] of Object.entries(tags)) {
    const kind = LAND[`${key}=${value}`];
    if (kind) return kind;
  }
  return null;
}
const isSame = (a: Point | undefined, b: Point | undefined) =>
  a !== undefined && b !== undefined && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
/** Joins pieces of an outline where their ends meet. */
function ringsOf(pieces: readonly Point[][]): Point[][] {
  const left = pieces.filter((piece) => piece.length > 1).map((piece) => [...piece]);
  const rings: Point[][] = [];
  for (let ring = left.pop(); ring; ring = left.pop()) {
    while (!isSame(ring[0], ring.at(-1))) {
      const end = ring.at(-1);
      const at = left.findIndex((piece) => isSame(piece[0], end) || isSame(piece.at(-1), end));
      const [next] = at < 0 ? [] : left.splice(at, 1);
      if (!next) break;
      ring.push(...(isSame(next[0], end) ? next : next.toReversed()).slice(1));
    }
    if (isSame(ring[0], ring.at(-1))) rings.push(ring);
  }
  return rings;
}
function neat(ring: readonly Point[]): Point[] {
  return simplify(ring, 1).slice(0, -1);
}
/** Parks larger than this are whole forests, which the land cover draws better. */
const LARGEST_PARK_M2 = 5e6;
const isLarge = (ring: readonly Point[]) => ring.length > 2 && Math.abs(signedArea(ring)) > 150;
function contains(ring: readonly Point[], [x, y]: Point): boolean {
  let isIn = false;
  for (const [index, [ax, ay]] of ring.entries()) {
    const [bx, by] = ring[(index + 1) % ring.length] ?? [ax, ay];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) isIn = !isIn;
  }
  return isIn;
}
const areas = [...water, ...read('land')].flatMap((element): Area[] => {
  const kind = areaKindOf(element.tags ?? {});
  if (!kind) return [];
  const members = (role: string) =>
    ringsOf(
      (element.members ?? [])
        .filter((member) => member.role === role)
        .map((member) => toPoints(member.geometry)),
    )
      .map(neat)
      .filter(isLarge);
  const isWay = element.type === 'way';
  const outers = isWay ? ringsOf([toPoints(element.geometry)]).map(neat) : members('outer');
  const holes = isWay ? [] : members('inner');
  return outers
    .filter((ring) => isLarge(ring) && ring.some(isOnMap))
    .filter((ring) => kind !== 'park' || Math.abs(signedArea(ring)) < LARGEST_PARK_M2)
    .map((ring) => ({
      kind,
      rings: [ring, ...holes.filter(([first]) => first && contains(ring, first))],
    }));
});
areas.sort((a, b) => AREA_ORDER.indexOf(a.kind) - AREA_ORDER.indexOf(b.kind));

// --- Houses ---
/** Squares of 4 m that hold a building of OpenStreetMap. */
const MASK_M = 4;
const maskSize = (2 * DETAIL_HALF_M) / MASK_M;
const cellOf = ([x, y]: Point, cellM: number, size: number) =>
  Math.floor((y + DETAIL_HALF_M) / cellM) * size + Math.floor((x + DETAIL_HALF_M) / cellM);
/** One bit for each square. */
const drawn = new Uint8Array(maskSize ** 2 / 8);
const isDrawn = (at: number) => (((drawn[at >> 3] ?? 0) >> (at & 7)) & 1) === 1;
const buildings = read('buildings').flatMap(({ tags = {}, geometry }): Building[] => {
  const corners = toPoints(geometry).slice(0, -1);
  const ring = simplify([...corners, ...corners.slice(0, 1)], 0.4).slice(0, -1);
  if (ring.length < 3 || !ring.every(isOnMap) || Math.abs(signedArea(ring)) < 12) return [];
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += MASK_M) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += MASK_M) {
      const at = cellOf([x, y], MASK_M, maskSize);
      drawn[at >> 3] = (drawn[at >> 3] ?? 0) | (1 << (at & 7));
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
const squares = JSON.parse(readFileSync(path.join(RAW, 'ms-squares.json'), 'utf8')) as string[];
for (const square of squares) {
  for (const line of readFileSync(path.join(RAW, `ms-${square}.jsonl`), 'utf8').split('\n')) {
    const found = /"coordinates": (\[.*\])\}/.exec(line)?.[1];
    if (!found || line.includes('MultiPolygon')) continue;
    const [outline = []] = JSON.parse(found) as [number, number][][];
    const ring = outline.slice(0, -1).map(([lng, lat]) => toMetres(lng, lat));
    if (ring.length < 3 || !ring.every(isOnMap)) continue;
    const box = boxAround(ring);
    if (box.widthM < 2.5 || isDrawn(cellOf(box.at, MASK_M, maskSize))) continue;
    const areaM2 = Math.abs(signedArea(ring));
    const heightM = storeysFor(areaM2, box.at) * STOREY_M;
    // Most houses fill a rectangle, which takes 12 bytes. The others keep their true shape.
    const shape = simplify([...ring, ...ring.slice(0, 1)], 0.5).slice(0, -1);
    if (areaM2 < box.lengthM * box.widthM * 0.86 && shape.length > 4) {
      buildings.push({ heightM, ring: shape });
    } else boxes.push({ ...box, heightM });
  }
}

// --- Trees: woods of the land cover that no road or house covers ---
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
/** One class of ESA WorldCover for each square of 10 m, see `cover.ts`. */
const cover = readFileSync(path.join(RAW, 'cover.bin'));
const WOOD = 10;
const TOWN = 50;
const isTree = (x: number, y: number) => {
  const cell = cellOf([x, y], TREE_M, treeSize);
  return !isTaken[cell] && cover[cell] === WOOD;
};
/** How much of the land around a place is built on, from 0 to 1. */
function townShare([x, y]: Point): number {
  let found = 0;
  for (let step = 0; step < 441; step++) {
    const at: Point = [x + ((step % 21) - 10) * 40, y + (Math.floor(step / 21) - 10) * 40];
    if (isOnMap(at) && cover[cellOf(at, TREE_M, treeSize)] === TOWN) found++;
  }
  return found / 441;
}

// --- Light of the streets at night ---
const GLOW = 2048;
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
/** As much street as a place in the middle of the town has. Less than that is less light. */
const FULL_LIGHT = 3;
const glow = {
  size: GLOW,
  // Steps of 8 cannot be seen, and make the file a good deal smaller.
  pixels: Uint8Array.from(blur(light, GLOW, 1), (value) =>
    Math.min(255, Math.round((Math.min(1, value / FULL_LIGHT) * 255) / 8) * 8),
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
  heightsOf(WORLD_HALF_M, 1025, 2),
  heightsOf(DETAIL_HALF_M, 3073, 0),
]);
/**
 * On level ground half a metre shows, and on a steep slope even three do not. Leaving that out
 * there makes the largest file of the map much smaller.
 */
function roughened({ halfSizeM, size, metres }: Heights): Heights {
  const round = (value: number, at: number) => {
    const riseM = Math.max(
      Math.abs(value - (metres[at + 1] ?? value)),
      Math.abs(value - (metres[at + size] ?? value)),
    );
    const stepM = riseM > 14 ? 3 : riseM > 7 ? 2 : riseM > 3 ? 1 : 0.5;
    return Math.round(value / stepM) * stepM;
  };
  return { halfSizeM, size, metres: metres.map(round) };
}
/** Every second or third height in whole metres, for the first picture. */
function coarser({ halfSizeM, size, metres }: Heights, every: number): Heights {
  const fewer = (size - 1) / every + 1;
  const pick = (_: unknown, at: number) =>
    Math.round(metres[(Math.floor(at / fewer) * size + (at % fewer)) * every] ?? 0);
  return { halfSizeM, size: fewer, metres: Float32Array.from({ length: fewer ** 2 }, pick) };
}

// --- Names ---
const PLACES: Record<string, NameKind> = {
  city: 'city',
  town: 'town',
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
/** Census towns that nobody calls by this name. Readers took them for a mistake. */
const UNUSED_NAMES = new Set(['Central Hope Town']);
/** Towns with a town council that the source calls villages. */
const TOWNS = new Set(['Narendranagar']);
/** Mistakes in the source that every reader would see. */
const SPELLING: Record<string, string> = { 'Clowk Tower': 'Clock Tower' };
/** The best known places get their names first. There is no list of them, but there are hints. */
function fameOf(tags: Record<string, string>, type: Element['type']): number {
  let fame = tags.wikidata || tags.wikipedia ? 4 : 0;
  if (tags['name:hi']) fame += 1;
  if (type !== 'node') fame += 1;
  if (tags.website || tags.phone || tags.opening_hours) fame += 1;
  if (/^(mall|supermarket|department_store)$/.test(tags.shop ?? '')) fame += 2;
  if (/^(university|college|bus_station|hospital)$/.test(tags.amenity ?? '')) fame += 1;
  if (/^(attraction|museum|zoo)$/.test(tags.tourism ?? '') || tags.historic) fame += 1;
  return Math.min(9, fame);
}
const everyPlaceName = [...read('places'), ...around].flatMap((element): MapName[] => {
  const { type, tags = {}, lat, lon, center } = element;
  let kind = nameKindOf(tags);
  const place = center ?? (lat !== undefined && lon !== undefined ? { lat, lon } : null);
  if (!kind || !place) return [];
  const at = toMetres(place.lon, place.lat);
  const written = capitalized(plainLetters(tags['name:en'] ?? tags.name ?? ''));
  const name = SPELLING[written] ?? written;
  const isFarTown = (kind === 'city' || kind === 'town') && isWithin(at, WORLD_HALF_M);
  if (!isOnMap(at) && !isFarTown) return [];
  if (name === '' || isNote(name) || UNUSED_NAMES.has(name)) return [];
  if (kind === 'village' && TOWNS.has(name)) kind = 'town';
  // Old villages that the city has reached are its neighbourhoods now.
  if (kind === 'village' && townShare(at) > 0.42) kind = 'suburb';
  const fame = fameOf(tags, type) + (tags.place === 'city' ? 4 : 0);
  return [{ kind, at, name, nameHi: tags['name:hi'] ?? '', angleDeg: 0, fame }];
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
    names.push({ kind, at, name, nameHi: tags['name:hi'] ?? '', angleDeg: angle, fame: 0 });
  }
  return names;
}

const roadNames = namesAlong(roads, 'road', ({ highway = '' }) =>
  /^(trunk|primary|secondary|tertiary|residential|unclassified)$/.test(highway),
);
const riverNames = namesAlong(water, 'river', ({ waterway }) => waterway === 'river');

/** Roads and rivers with a name or number. Pieces that follow each other become one line. */
function namedWays(
  elements: Element[],
  kindOf: (tags: Record<string, string>) => LineKind | null,
  isIn = isOnMap,
): NamedWay[] {
  const groups = new Map<string, { way: NamedWay; pieces: Point[][] }>();
  for (const { tags = {}, geometry } of elements) {
    const kind = kindOf(tags);
    const name = capitalized(plainLetters(tags['name:en'] ?? tags.name ?? ''));
    // A piece can belong to two highways. One number on the map is enough.
    const ref = /^[A-Z]{2,3} ?\d+[A-Z]?/.exec(tags.ref ?? '')?.[0].replace(' ', '') ?? '';
    if (!kind || (name === '' && ref === '') || isNote(name)) continue;
    const key = `${kind}|${name}|${ref}`;
    const way = { kind, name, nameHi: tags['name:hi'] ?? '', ref, points: [] };
    const group = groups.get(key) ?? { way, pieces: [] };
    groups.set(key, group);
    group.pieces.push(...onMap(toPoints(geometry), isIn));
  }
  return [...groups.values()].flatMap(({ way, pieces }) => {
    const left = pieces.map((piece) => [...piece]);
    const found: NamedWay[] = [];
    for (let line = left.pop(); line; line = left.pop()) {
      for (let hasGrown = true; hasGrown;) {
        hasGrown = false;
        for (const [at, piece] of left.entries()) {
          const turned = piece.toReversed();
          const after = [piece, turned].find((next) => isSame(next[0], line?.at(-1)));
          const before = [piece, turned].find((next) => isSame(next.at(-1), line?.[0]));
          if (!after && !before) continue;
          line = after ? [...line, ...after.slice(1)] : [...(before ?? []).slice(0, -1), ...line];
          left.splice(at, 1);
          hasGrown = true;
          break;
        }
      }
      found.push({ ...way, points: simplify(line, 2) });
    }
    return found;
  });
}
const ways = [
  ...namedWays(roads, ({ highway = '' }) => {
    const kind = ROADS[highway] ?? null;
    return kind === 'path' || kind === 'service' ? null : kind;
  }),
  ...namedWays(water, waterKind),
];
const farWays = [
  ...namedWays(around, roadKind, isAround),
  ...namedWays(around, waterKind, isAround),
];

/**
 * Signs along the highway to a city that lies beyond the map. Each stands on the trunk road
 * closest to the given place, and points along it.
 */
const DELHI = toMetres(77.209, 28.614);
const signs = (
  [
    [78.0, 30.283],
    [77.9, 30.17],
    [77.75, 30.03],
    [77.62, 29.86],
  ] as const
).map(([lng, lat]): MapName => {
  const wanted = toMetres(lng, lat);
  const away = ([x, y]: Point) => Math.hypot(x - wanted[0], y - wanted[1]);
  let at = wanted;
  let bestM = Infinity;
  for (const { kind, points } of roadLines) {
    if (kind !== 'trunk') continue;
    for (const point of along(points, 50)) {
      if (away(point) < bestM) [at, bestM] = [point, away(point)];
    }
  }
  const angleDeg = (Math.atan2(DELHI[1] - at[1], DELHI[0] - at[0]) * 180) / Math.PI;
  return { kind: 'sign', at, name: 'Delhi', nameHi: 'दिल्ली', angleDeg, fame: 9 };
});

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
    else cut.push({ ...line, points: [from, to] });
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
  heights: [coarser(far, 2), coarser(fine, 3)],
  glow,
  blocks: bitsOf(byBox.across, (x, y) => hasBlock.has(y * byBox.across + x)),
  lines: [...farLines, ...lines.filter(isMain)],
  areas,
  ways: [...ways, ...farWays],
  names: [...signs, ...placeNames, ...riverNames, ...roadNames],
});
save('fine', { ...emptyPart(), heights: [far, fine].map(roughened) });
for (const picture of ['pictures/3/3-3', 'cover/near']) {
  hash.update(readFileSync(path.join(OUT, `${picture}.webp`)));
}
writeFileSync(
  path.resolve(import.meta.dirname, '../../../apps/web/src/city/map-version.json'),
  `${JSON.stringify({ version: hash.digest('hex').slice(0, 10), houses: boxes.length + buildings.length })}\n`,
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
