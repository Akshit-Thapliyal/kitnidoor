/**
 * Turns the raw data into our two map files: `base` is enough for a first picture, and `detail`
 * adds small streets and buildings. Run with `npm run map:build`, after `npm run map:fetch`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  encodeCity,
  projectionAt,
  signedArea,
  simplify,
  type Building,
  type City,
  type LineKind,
  type MapLine,
  type MapName,
  type NameKind,
  type Point,
} from '@kitnidoor/map';
import { AREA } from './area.ts';
import { openHeights } from './heights.ts';
import { blur, paintArea } from './paint.ts';

const RAW = path.resolve(import.meta.dirname, '../../../data/map-raw');
const OUT = path.resolve(import.meta.dirname, '../../../apps/web/public/map');
const HEIGHT_POINTS = 1025;
const COVER_PIXELS = 1024;
const LINE_TOLERANCE_M = 1.2;
const STOREY_M = 3.2;

interface Element {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
  members?: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[];
}
const read = (name: string) =>
  (JSON.parse(readFileSync(path.join(RAW, `${name}.json`), 'utf8')) as { elements: Element[] })
    .elements;

const center = { lng: (AREA.west + AREA.east) / 2, lat: (AREA.south + AREA.north) / 2 };
const { toMetres, toLngLat } = projectionAt(center.lng, center.lat);
const [east, north] = toMetres(AREA.east, AREA.north);
/** The largest square that has data everywhere. */
const halfSizeM = Math.floor(Math.min(east, north));
const isOnMap = ([x, y]: Point) => Math.abs(x) <= halfSizeM && Math.abs(y) <= halfSizeM;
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
const areas = read('areas');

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
const waterLines = linesFrom(areas, ({ waterway }) => {
  if (waterway === 'river') return 'river';
  return waterway === 'stream' || waterway === 'canal' || waterway === 'drain' ? 'stream' : null;
});
const railLines = linesFrom(read('rails'), ({ railway }) => (railway === 'rail' ? 'rail' : null));

/** Points close together on the map follow each other in the file, so the steps stay small. */
const cellOf = ([x, y]: Point) => Math.floor(y / 500) * 1000 + Math.floor(x / 500);
const byPlace = (a: { points: Point[] }, b: { points: Point[] }) =>
  cellOf(a.points[0] ?? [0, 0]) - cellOf(b.points[0] ?? [0, 0]);

const buildings = read('buildings')
  .flatMap(({ tags = {}, geometry }): Building[] => {
    const corners = toPoints(geometry).slice(0, -1);
    const ring = simplify([...corners, ...corners.slice(0, 1)], 0.4).slice(0, -1);
    if (ring.length < 3 || !ring.every(isOnMap) || Math.abs(signedArea(ring)) < 12) return [];
    const known = Number.parseFloat(tags.height ?? '');
    const storeys = Number.parseFloat(tags['building:levels'] ?? '');
    // Most houses have no height in the data. Two storeys are usual here, and larger ones higher.
    const guessed = Math.abs(signedArea(ring)) > 900 ? 3 : 2;
    const heightM = known > 0 ? known : (storeys > 0 ? storeys : guessed) * STOREY_M;
    return [{ heightM: Math.min(heightM, 80), ring }];
  })
  .sort((a, b) => cellOf(a.ring[0] ?? [0, 0]) - cellOf(b.ring[0] ?? [0, 0]));

// --- What covers the ground ---
const pixelOf = ([x, y]: Point): Point => [
  ((x + halfSizeM) / (2 * halfSizeM)) * COVER_PIXELS,
  ((y + halfSizeM) / (2 * halfSizeM)) * COVER_PIXELS,
];
const cover = { size: COVER_PIXELS, pixels: new Uint8Array(COVER_PIXELS ** 2 * 4) };
const CHANNEL = { forest: 0, green: 1, water: 2, builtUp: 3 };
function channelOf({
  landuse = '',
  natural = '',
  leisure = '',
  waterway = '',
}: NonNullable<Element['tags']>) {
  if (natural === 'water' || waterway === 'riverbank' || landuse === 'reservoir') {
    return CHANNEL.water;
  }
  if (landuse === 'forest' || natural === 'wood') return CHANNEL.forest;
  if (/^(grassland|scrub|heath)$/.test(natural)) return CHANNEL.green;
  if (
    /^(grass|farmland|orchard|meadow|recreation_ground|village_green|plant_nursery)$/.test(landuse)
  ) {
    return CHANNEL.green;
  }
  return leisure ? CHANNEL.green : null;
}
for (const { tags = {}, geometry, members } of areas) {
  const channel = channelOf(tags);
  if (channel === null) continue;
  const rings = members ? members.map((member) => toPoints(member.geometry)) : [toPoints(geometry)];
  paintArea(
    cover,
    channel,
    rings.map((ring) => ring.map(pixelOf)),
  );
}
/** How dense the streets are. At night this becomes the light of the city. */
const streets = new Float32Array(COVER_PIXELS ** 2);
const LIT: Partial<Record<LineKind, number>> = {
  trunk: 1.6,
  primary: 1.6,
  secondary: 1.4,
  tertiary: 1.2,
  street: 1,
  service: 0.6,
};
for (const { kind, points } of roadLines) {
  const light = LIT[kind];
  if (!light) continue;
  for (const [index, to] of points.slice(1).entries()) {
    const from = points[index] ?? to;
    const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.ceil(lengthM / 14);
    for (let step = 0; step < steps; step++) {
      const share = (step + 0.5) / steps;
      const [column, row] = pixelOf([
        from[0] + share * (to[0] - from[0]),
        from[1] + share * (to[1] - from[1]),
      ]);
      const at = Math.floor(row) * COVER_PIXELS + Math.floor(column);
      streets[at] = (streets[at] ?? 0) + (light * lengthM) / steps / 28;
    }
  }
}
for (const [at, density] of blur(streets, COVER_PIXELS, 4).entries()) {
  // Steps of 8 cannot be seen, and make the file a good deal smaller.
  const value = Math.round((Math.min(1, density * 1.7) * 255) / 8) * 8;
  cover.pixels[at * 4 + CHANNEL.builtUp] = Math.min(255, value);
}

// --- Heights ---
const heightAt = await openHeights(AREA);
const metres = new Float32Array(HEIGHT_POINTS ** 2);
const stepM = (2 * halfSizeM) / (HEIGHT_POINTS - 1);
for (let row = 0; row < HEIGHT_POINTS; row++) {
  for (let column = 0; column < HEIGHT_POINTS; column++) {
    const [lng, lat] = toLngLat(column * stepM - halfSizeM, row * stepM - halfSizeM);
    metres[row * HEIGHT_POINTS + column] = heightAt(lng, lat);
  }
}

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
  university: 'college',
  college: 'college',
  bus_station: 'busStation',
  marketplace: 'sight',
};
function nameKindOf(tags: Record<string, string>): NameKind | null {
  if (tags.place) return PLACES[tags.place] ?? null;
  if (tags.railway === 'station') return 'station';
  if (tags.amenity) return AMENITIES[tags.amenity] ?? null;
  if (tags.highway === 'bus_stop') return 'busStop';
  if (tags.natural === 'peak') return 'peak';
  return tags.tourism || tags.historic ? 'sight' : null;
}
const middle = (points: readonly Point[]): Point => [
  points.reduce((sum, [x]) => sum + x, 0) / points.length,
  points.reduce((sum, [, y]) => sum + y, 0) / points.length,
];
const capitalized = (name: string) =>
  name.replace(
    /^\p{Ll}|(?<= )\p{Ll}{4,}/gu,
    (part) => part.charAt(0).toUpperCase() + part.slice(1),
  );
/** Notes that people typed into the name field of a landmark. */
const isNote = (name: string) => /^#|proposed|^(children|aeroplane)$/i.test(name);
const placeNames = read('places').flatMap(({ tags = {}, lat, lon, geometry }): MapName[] => {
  const kind = nameKindOf(tags);
  const at =
    lon !== undefined && lat !== undefined ? toMetres(lon, lat) : middle(toPoints(geometry));
  const name = capitalized(tags['name:en'] ?? tags.name ?? '');
  if (!kind || !isOnMap(at) || isNote(name) || (name === '' && kind !== 'busStop')) return [];
  return [{ kind, at, name, nameHi: tags['name:hi'] ?? '', angleDeg: 0 }];
});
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
    const name = tags['name:en'] ?? tags.name ?? '';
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
const riverNames = namesAlong(areas, 'river', ({ waterway }) => waterway === 'river');

// --- Files ---
const isMain = ({ kind }: MapLine) => !['street', 'service', 'path', 'stream'].includes(kind);
const lines = [...waterLines, ...roadLines, ...railLines].sort(byPlace);
const empty: City = {
  center,
  halfSizeM,
  heights: null,
  cover: null,
  lines: [],
  buildings: [],
  names: [],
};
const files: Record<string, City> = {
  base: {
    ...empty,
    heights: { size: HEIGHT_POINTS, metres },
    cover,
    lines: lines.filter(isMain),
    names: [...placeNames, ...riverNames, ...roadNames],
  },
  detail: { ...empty, lines: lines.filter((line) => !isMain(line)), buildings },
};
mkdirSync(OUT, { recursive: true });
for (const [name, city] of Object.entries(files)) {
  const packed = gzipSync(encodeCity(city), { level: 9 });
  writeFileSync(path.join(OUT, `dehradun-${name}.kdm`), packed);
  console.log(
    `${name}: ${(packed.length / 1024).toFixed(0)} KB, ${city.lines.length} lines, ` +
      `${city.buildings.length} buildings, ${city.names.length} names`,
  );
}
let low = Infinity;
let high = -Infinity;
for (const height of metres) [low, high] = [Math.min(low, height), Math.max(high, height)];
console.log(
  `${(halfSizeM / 500).toFixed(1)} km wide, ${low.toFixed(0)} to ${high.toFixed(0)} m high`,
);
