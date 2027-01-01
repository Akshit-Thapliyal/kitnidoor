/**
 * Loads the building outlines that Microsoft found in satellite pictures (ODbL, no key), and keeps
 * those of our area. OpenStreetMap has only one house in fifteen here.
 */
import { createWriteStream, existsSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { boxOf, DETAIL_HALF_M } from './area.ts';

const FOLDER = path.resolve(import.meta.dirname, '../../../data/map-raw');
const LIST = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv';
/** Squares of the web map at zoom 9 that touch our area. */
const SQUARES = ['123121130', '123121131', '123121132', '123121133'];

const listFile = path.join(FOLDER, 'ms-links.csv');
const list = existsSync(listFile)
  ? readFileSync(listFile, 'utf8')
  : await (await fetch(LIST, { signal: AbortSignal.timeout(60_000) })).text();
const { west, south, east, north } = boxOf(DETAIL_HALF_M);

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
await Promise.all(SQUARES.map(filter));
