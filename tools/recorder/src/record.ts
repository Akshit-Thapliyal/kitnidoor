// Usage: npm run record -- --routes 641,3722 --minutes 180
// Without written permission in docs/data-licence.md, use --check, which stores nothing.
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { fileNameFor, NewRowsFilter, parseFeed } from './feed.ts';

const FEED_URL =
  process.env.VEHICLE_FEED_URL ?? 'https://maps.reclaim.city/delhi/rt/vehicle_positions.pb';
const POLL_MS = 20_000; // The source asks for one request every 15 to 30 seconds.

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const { values } = parseArgs({
  options: {
    routes: { type: 'string' },
    minutes: { type: 'string', default: '1' },
    check: { type: 'boolean', default: false },
  },
});
if (!values.routes) throw new Error('Name the routes to record: --routes 641,3722');
if (!values.check && !existsSync(path.join(repoRoot, 'docs/data-licence.md'))) {
  throw new Error(
    'Recording is locked until docs/data-licence.md records the permission to store positions.',
  );
}

const routeIds = new Set(values.routes.split(','));
const folder = path.join(repoRoot, 'data/recordings');
const endsAt = Date.now() + Number(values.minutes) * 60_000;
const filter = new NewRowsFilter();
let saved = 0;
let failedPolls = 0;

while (Date.now() < endsAt) {
  try {
    const response = await fetch(FEED_URL, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`The feed answered ${response.status}`);
    const rows = filter.keepNew(parseFeed(new Uint8Array(await response.arrayBuffer()), routeIds));
    if (rows.length > 0 && !values.check) {
      mkdirSync(folder, { recursive: true });
      const lines = rows.map((row) => `${JSON.stringify(row)}\n`).join('');
      // Gzip files may be joined end to end, so a crash can only lose the newest block.
      appendFileSync(path.join(folder, fileNameFor(new Date())), gzipSync(lines));
    }
    saved += rows.length;
    console.log(`${new Date().toISOString()} new positions: ${rows.length}, total: ${saved}`);
  } catch (error) {
    failedPolls += 1;
    console.warn(`${new Date().toISOString()} GAP: ${(error as Error).message}`);
  }
  await sleep(Math.min(POLL_MS, Math.max(0, endsAt - Date.now())));
}
console.log(
  `Finished. ${saved} positions ${values.check ? 'seen, none stored' : 'stored'}, ${failedPolls} failed polls.`,
);
