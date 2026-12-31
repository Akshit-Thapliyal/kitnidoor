/**
 * Saves the raw OpenStreetMap data of the area in data/map-raw, which git ignores. Everything
 * after this step is our own. Run with `npm run map:fetch`. © OpenStreetMap contributors, ODbL.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AREA } from './area.ts';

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
    'way[landuse];way[natural];way[leisure~"park|pitch|garden|golf_course"];way[waterway];' +
    'relation[type=multipolygon][landuse];relation[type=multipolygon][natural];',
  places:
    'node[place][name];node[amenity~"^(hospital|university|college|bus_station|marketplace)$"][name];' +
    'way[amenity~"^(hospital|university|college|bus_station)$"][name];node[railway=station][name];' +
    'node[tourism~"attraction|museum"][name];node[historic][name];node[natural=peak][name];' +
    'node[highway=bus_stop];way[historic][name];way[tourism~"attraction|museum|zoo"][name];',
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
const { south, west, north, east } = AREA;
const wanted = process.argv.slice(2);
for (const [name, selection] of Object.entries(PARTS)) {
  if (wanted.length > 0 && !wanted.includes(name)) continue;
  const settings = `[out:json][timeout:90][bbox:${south},${west},${north},${east}]`;
  const text = await ask(`${settings};(${selection});out geom;`);
  writeFileSync(path.join(FOLDER, `${name}.json`), text);
  const { elements } = JSON.parse(text) as { elements: unknown[] };
  console.log(`${name}: ${elements.length} objects, ${(text.length / 1e6).toFixed(1)} MB`);
}
