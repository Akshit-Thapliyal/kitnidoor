/**
 * Saves the raw OpenStreetMap data of the area in data/map-raw, which git ignores. Everything
 * after this step is our own. Run with `npm run map:fetch`. © OpenStreetMap contributors, ODbL.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boxOf, DETAIL_HALF_M, WORLD_HALF_M } from './area.ts';

const FOLDER = path.resolve(import.meta.dirname, '../../../data/map-raw');
const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const PARTS: Record<string, string> = {
  roads: 'way[highway][highway!~"^(proposed|construction|corridor|elevator|platform)$"];',
  rails: 'way[railway=rail];way[aeroway=runway];way[aeroway=taxiway];',
  buildings: 'way[building];',
  areas:
    'way[waterway~"^(river|stream|canal|drain)$"];way[natural=water];way[landuse=reservoir];' +
    'relation[type=multipolygon][natural=water];',
  land:
    'way[landuse];way[natural~"^(wood|scrub|grassland|heath|sand|shingle|bare_rock|wetland)$"];' +
    'way[leisure~"^(park|pitch|garden|golf_course|stadium|playground|nature_reserve|sports_centre)$"];' +
    'way[amenity~"^(school|college|university|hospital|place_of_worship|parking|bus_station|marketplace)$"];' +
    'way[tourism~"^(zoo|attraction|museum)$"];way[aeroway=aerodrome];way[military];' +
    'relation[type=multipolygon][landuse];relation[type=multipolygon][natural~"^(wood|scrub|sand|wetland)$"];' +
    'relation[type=multipolygon][leisure];' +
    'relation[type=multipolygon][amenity~"^(school|college|university|hospital)$"];' +
    'relation[boundary~"^(national_park|protected_area)$"];',
  places:
    'nwr[place][name];nwr[amenity][name];nwr[shop][name];nwr[tourism][name];nwr[historic][name];' +
    'nwr[leisure~"^(park|stadium|garden|sports_centre)$"][name];nwr[office][name];' +
    'node[natural=peak][name];node[railway=station][name];node[highway=bus_stop];nwr[aeroway=aerodrome][name];',
};

/** Around the part with streets, only what gives a large map its shape. */
const FAR =
  'way[highway~"^(motorway|trunk|primary)$"];way[waterway=river][name];' +
  'node[place~"^(city|town)$"][name];';

interface Found {
  type: string;
  id: number;
}
interface Square {
  south: number;
  west: number;
  north: number;
  east: number;
}
/** Large questions time out. So each is asked for small squares, one after the other. */
function cut({ south, west, north, east }: Square, across: number): Square[] {
  const [high, wide] = [(north - south) / across, (east - west) / across];
  return Array.from({ length: across ** 2 }, (_, at) => {
    const [column, row] = [at % across, Math.floor(at / across)];
    return {
      south: south + row * high,
      north: south + (row + 1) * high,
      west: west + column * wide,
      east: west + (column + 1) * wide,
    };
  });
}

async function ask(query: string): Promise<string> {
  let problem = 'no server was asked';
  for (const [attempt, server] of [...SERVERS, ...SERVERS, ...SERVERS].entries()) {
    // A busy server asks for a pause.
    await new Promise((resolve) => setTimeout(resolve, 1000 + attempt * 8000));
    try {
      const response = await fetch(server, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'open-map-builder',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(100_000),
      });
      const text = await response.text();
      // A query that ran out of time still answers 200, with a remark in place of the data.
      if (response.ok && !text.includes('"remark"')) return text;
      problem = `${server} answered ${response.status}`;
    } catch (error) {
      problem = `${server}: ${String(error)}`;
    }
  }
  throw new Error(`OpenStreetMap data could not be loaded: ${problem}`);
}

mkdirSync(FOLDER, { recursive: true });
const wanted = process.argv.slice(2);
for (const [name, selection] of Object.entries({ ...PARTS, far: FAR })) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  const isFar = name === 'far';
  const shape = name === 'places' ? 'center' : 'geom';
  // What crosses a border is in the answers for both squares.
  const found = new Map<string, Found>();
  for (const { south, west, north, east } of cut(boxOf(isFar ? WORLD_HALF_M : DETAIL_HALF_M), 3)) {
    const settings = `[out:json][timeout:90][bbox:${south},${west},${north},${east}]`;
    const { elements } = JSON.parse(await ask(`${settings};(${selection});out ${shape};`)) as {
      elements: Found[];
    };
    for (const element of elements) found.set(`${element.type}/${element.id}`, element);
  }
  const text = JSON.stringify({ elements: [...found.values()] });
  writeFileSync(path.join(FOLDER, `${name}.json`), text);
  console.log(`${name}: ${found.size} objects, ${(text.length / 1e6).toFixed(1)} MB`);
}
