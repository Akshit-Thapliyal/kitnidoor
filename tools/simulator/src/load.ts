/**
 * Measures how long a position takes from a driver's phone to the riders' screens, against a
 * production build with its own temporary database. Run with `npm run load`.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import WebSocket from 'ws';
import { connect } from '../../../apps/api/src/db/client.ts';
import {
  insertMembership,
  insertOrganization,
} from '../../../apps/api/src/repositories/organizations.ts';
import { createUser } from '../../../apps/api/src/services/accounts.ts';

const { values } = parseArgs({
  options: {
    trips: { type: 'string', default: '20' },
    viewers: { type: 'string', default: '200' },
    seconds: { type: 'string', default: '20' },
  },
});
const TRIPS = Number(values.trips);
const VIEWERS = Number(values.viewers);
const SECONDS = Number(values.seconds);
const POINT_EVERY_MS = 5000;
const PORT = 3300;
/** What a socket reports after `terminate`. */
const CLOSED_BY_US = 1006;
const ORIGIN = `http://localhost:${PORT}`;
const LOGIN = { email: 'load@example.test', password: randomUUID() };

const folder = mkdtempSync(path.join(tmpdir(), 'kitnidoor-load-'));
const databaseUrl = process.env.TEST_DATABASE_URL ?? `pglite:${path.join(folder, 'db')}`;

// A person drives one bus at a time in a workspace, and may only create a few workspaces. So
// these are written directly.
const connection = await connect(databaseUrl);
await connection.migrate();
const owner = await createUser(connection.db, { name: 'Load', ...LOGIN });
for (let index = 0; index < TRIPS; index += 1) {
  const looks = { slug: `load-${index}`, name: `Load ${index}`, kind: 'other' } as const;
  const orgId = await insertOrganization(connection.db, looks);
  if (orgId) await insertMembership(connection.db, orgId, owner.id, 'owner');
}
await connection.close();

const server = spawn(
  process.execPath,
  [path.resolve(import.meta.dirname, '../../../apps/api/src/server.ts'), '--port', String(PORT)],
  { env: { ...process.env, DATABASE_URL: databaseUrl, LOG_LEVEL: 'error' }, stdio: 'inherit' },
);

let cookie = '';
async function send<T>(method: string, address: string, body?: object): Promise<T> {
  const response = await fetch(ORIGIN + address, {
    method,
    headers: { origin: ORIGIN, cookie, ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${method} ${address}: ${response.status}`);
  cookie ||= response.headers.get('set-cookie')?.split(';')[0] ?? '';
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const percentile = (list: number[], share: number) =>
  Math.round([...list].sort((a, b) => a - b)[Math.floor(list.length * share)] ?? NaN);
const describe = (name: string, list: number[]) =>
  console.log(
    `${name}: ${list.length} measured, median ${percentile(list, 0.5)} ms, ` +
      `95% below ${percentile(list, 0.95)} ms, longest ${Math.round(Math.max(...list))} ms`,
  );

async function prepareTrip(slug: string) {
  const org = `/api/orgs/${slug}`;
  await send('PATCH', org, { visibility: 'public' });
  const looks = { name: 'Load route', code: 'L1', color: '#0b6e4f' };
  const { id } = await send<{ id: string }>('POST', `${org}/routes`, looks);
  const longitudes = Array.from({ length: 12 }, (_, stop) => 77.2 + stop * 0.01);
  await send('PUT', `${org}/routes/${id}`, {
    ...looks,
    path: longitudes.map((longitude) => [longitude, 28.6]),
    stops: longitudes.map((longitude, stop) => ({
      name: `Stop ${stop}`,
      location: [longitude, 28.6],
      plannedOffsetS: stop * 120,
    })),
    departures: [],
  });
  await send('POST', `${org}/routes/${id}/publish`);
  const { lineId } = await send<{ lineId: string }>('GET', `${org}/routes/${id}`);
  const vehicle = await send<{ id: string }>('POST', `${org}/vehicles`, { label: 'Bus' });
  const trip = await send<{ id: string }>('POST', `${org}/trips`, {
    lineId,
    vehicleId: vehicle.id,
    plannedStartAt: null,
  });
  return { slug, lineId, tripId: trip.id, sentAt: 0, metres: 0 };
}

try {
  for (let tries = 0; ; tries += 1) {
    await sleep(250);
    if ((await fetch(`${ORIGIN}/health/live`).catch(() => null))?.ok) break;
    if (tries > 80) throw new Error('The server did not start');
  }
  const { orgs } = await send<{ orgs: { slug: string }[] }>('POST', '/api/auth/login', LOGIN);
  const buses: Awaited<ReturnType<typeof prepareTrip>>[] = [];
  for (const { slug } of orgs) buses.push(await prepareTrip(slug));

  const arrivals: number[] = [];
  const posts: number[] = [];
  const failures: string[] = [];
  let isMeasuring = false;
  const sockets: WebSocket[] = [];
  const allOpen = async () => {
    for (
      let tries = 0;
      sockets.some((socket) => socket.readyState !== WebSocket.OPEN);
      tries += 1
    ) {
      if (tries > 100)
        throw new Error(`Not every viewer could connect: ${[...new Set(failures)].join()}`);
      await sleep(200);
    }
  };
  for (let index = 0; index < VIEWERS; index += 1) {
    // In groups, because the operating system refuses a thousand new connections at once.
    if (index % 50 === 0) await allOpen();
    const bus = buses[index % buses.length];
    if (!bus) throw new Error('There is no bus');
    const socket = new WebSocket(
      `${ORIGIN.replace('http', 'ws')}/api/rider/${bus.slug}/routes/${bus.lineId}/live`,
    );
    socket.on('message', () => {
      if (isMeasuring && bus.sentAt > 0) arrivals.push(performance.now() - bus.sentAt);
    });
    socket.on('error', (error: NodeJS.ErrnoException) =>
      failures.push(error.code ?? error.message),
    );
    socket.on('close', (code, reason) => {
      if (code !== CLOSED_BY_US) failures.push(`closed ${code} ${reason.toString()}`);
    });
    sockets.push(socket);
  }
  await allOpen();
  console.log(`${buses.length} trips and ${sockets.length} viewers are connected.`);
  await sleep(1000);

  isMeasuring = true;
  const endsAt = performance.now() + SECONDS * 1000;
  await Promise.all(
    buses.map(async (bus, index) => {
      await sleep((index / buses.length) * POINT_EVERY_MS);
      while (performance.now() < endsAt) {
        bus.metres += 40;
        bus.sentAt = performance.now();
        const { sentAt } = bus;
        const point = {
          id: randomUUID(),
          location: [77.2 + bus.metres / 97_811, 28.6],
          accuracyM: 8,
          recordedAt: new Date().toISOString(),
        };
        const address = `/api/orgs/${bus.slug}/trips/${bus.tripId}/points`;
        await send('POST', address, { points: [point] }).catch((error: Error) =>
          failures.push(error.message.slice(-3)),
        );
        posts.push(performance.now() - sentAt);
        await sleep(Math.max(0, POINT_EVERY_MS - (performance.now() - sentAt)));
      }
    }),
  );
  await sleep(1000);
  describe('Position saved', posts);
  describe('Position on a rider’s screen', arrivals);
  console.log(
    `Expected messages: ${Math.round((posts.length * VIEWERS) / buses.length)}. Failures: ${failures.length} ${[...new Set(failures)].join()}`,
  );
  for (const socket of sockets) socket.terminate();
} finally {
  server.kill();
  await new Promise((resolve) => server.once('exit', resolve));
  rmSync(folder, { recursive: true, force: true });
}
