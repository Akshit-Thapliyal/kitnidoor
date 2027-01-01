/**
 * Saves the raw OpenStreetMap data of the area in data/map-raw, which git ignores. Everything
 * after this step is our own. Run with `npm run map:fetch`. © OpenStreetMap contributors, ODbL.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boxOf, DETAIL_HALF_M } from './area.ts';

const FOLDER = path.resolve(import.meta.dirname, '../../../data/map-raw');
const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const PARTS = {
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

async function ask(query: string): Promise<string> {
  let problem = 'no server was asked';
  for (const server of [...SERVERS, ...SERVERS]) {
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
const { south, west, north, east } = boxOf(DETAIL_HALF_M);
const wanted = process.argv.slice(2);
for (const [name, selection] of Object.entries(PARTS)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  const settings = `[out:json][timeout:90][bbox:${south},${west},${north},${east}]`;
  const text = await ask(
    `${settings};(${selection});out ${name === 'places' ? 'center' : 'geom'};`,
  );
  writeFileSync(path.join(FOLDER, `${name}.json`), text);
  const { elements } = JSON.parse(text) as { elements: unknown[] };
  console.log(`${name}: ${elements.length} objects, ${(text.length / 1e6).toFixed(1)} MB`);
}
