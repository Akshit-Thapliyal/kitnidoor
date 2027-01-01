/**
 * Loads the building outlines that Microsoft found in satellite pictures (ODbL, no key), and keeps
 * those of our area. OpenStreetMap has only one house in fifteen here.
 */
import { createWriteStream, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { boxOf, DETAIL_HALF_M } from './area.ts';

const FOLDER = path.resolve(import.meta.dirname, '../../../data/map-raw');
const LIST = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv';
const listFile = path.join(FOLDER, 'ms-links.csv');
const list = existsSync(listFile)
  ? readFileSync(listFile, 'utf8')
  : await (await fetch(LIST, { signal: AbortSignal.timeout(60_000) })).text();
const { west, south, east, north } = boxOf(DETAIL_HALF_M);

/** Squares of the web map at zoom 9 that touch our area. The list names them by quadkey. */
const ZOOM = 9;
function squareOf(lng: number, lat: number): [x: number, y: number] {
  const sine = Math.sin((lat * Math.PI) / 180);
  return [
    Math.floor(((lng + 180) / 360) * 2 ** ZOOM),
    Math.floor((0.5 - Math.atanh(sine) / (2 * Math.PI)) * 2 ** ZOOM),
  ];
}
const [firstX, firstY] = squareOf(west, north);
const [lastX, lastY] = squareOf(east, south);
const SQUARES: string[] = [];
for (let y = firstY; y <= lastY; y++) {
  for (let x = firstX; x <= lastX; x++) {
    const digits = Array.from({ length: ZOOM }, (_, at) => {
      const bit = ZOOM - 1 - at;
      return ((x >> bit) & 1) + ((y >> bit) & 1) * 2;
    });
    SQUARES.push(digits.join(''));
  }
}

async function filter(square: string): Promise<void> {
  const url = list
    .split('\n')
    .map((line) => line.split(','))
    .find((parts) => parts[1] === square)?.[2];
  if (!url) throw new Error(`No buildings are listed for ${square}`);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Buildings answered ${response.status}`);
  const file = path.join(FOLDER, `ms-${square}.jsonl`);
  const out = createWriteStream(`${file}.part`);
  const lines = createInterface({
    input: Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]).pipe(
      createGunzip(),
    ),
  });
  let kept = 0;
  for await (const line of lines) {
    const first = /\[\[\[?([\d.]+),\s*([\d.]+)/.exec(line);
    const [lng, lat] = [Number(first?.[1]), Number(first?.[2])];
    if (!(lng > west && lng < east && lat > south && lat < north)) continue;
    out.write(`${line}\n`);
    kept++;
  }
  await new Promise<void>((resolve) => out.end(resolve));
  renameSync(`${file}.part`, file);
  console.log(`${square}: ${kept} buildings`);
}
for (const square of SQUARES) await filter(square);
writeFileSync(path.join(FOLDER, 'ms-squares.json'), JSON.stringify(SQUARES));
