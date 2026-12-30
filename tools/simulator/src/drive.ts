import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { measureLine, positionAt } from '@kitnidoor/eta';
import {
  driverHomeSchema,
  meSchema,
  routeDetailSchema,
  tripSchema,
  type NewPosition,
} from '@kitnidoor/shared';
import { SAMPLE_ACCOUNT } from '../../../apps/api/src/db/sample-account.ts';

/*
 * Drives an invented bus along a published route of the sample workspace, for development.
 * It uses the same requests as a driver's phone.
 */
const { values } = parseArgs({
  options: {
    server: { type: 'string', default: 'http://localhost:5173' },
    route: { type: 'string', default: '' },
    kmh: { type: 'string', default: '30' },
    from: { type: 'string', default: '0' },
    every: { type: 'string', default: '3' },
    seconds: { type: 'string', default: '600' },
  },
});
const server = new URL(values.server);
if (!['localhost', '127.0.0.1'].includes(server.hostname)) {
  throw new Error('This tool makes up positions, so it only talks to a server on this computer.');
}
const [kmh, fromM, everyS, forS] = [values.kmh, values.from, values.every, values.seconds].map(
  (text) => {
    const number = Number(text);
    if (!Number.isFinite(number) || number < 0) throw new Error(`"${text}" is not a number.`);
    return number;
  },
) as [number, number, number, number];

let cookie = '';
async function call(method: string, path: string, body?: object): Promise<unknown> {
  const response = await fetch(new URL(path, server), {
    method,
    headers: {
      origin: server.origin,
      cookie,
      ...(body && { 'content-type': 'application/json' }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  cookie = response.headers.getSetCookie()[0]?.split(';')[0] ?? cookie;
  if (!response.ok) throw new Error(`${method} ${path}: ${await response.text()}`);
  return response.status === 204 ? null : response.json();
}

const { email, password } = SAMPLE_ACCOUNT;
const slug = meSchema.parse(await call('POST', '/api/auth/login', { email, password })).orgs[0]
  ?.slug;
if (!slug) throw new Error('Run "npm run db:seed" first.');
const org = `/api/orgs/${slug}`;

const home = driverHomeSchema.parse(await call('GET', `${org}/driver`));
const chosen = values.route
  ? home.routes.find(({ code }) => code === values.route)
  : home.routes[0];
if (!chosen) throw new Error('There is no such published route.');
if (home.activeTrip) await call('POST', `${org}/trips/${home.activeTrip.id}/end`);
const vehicleId =
  home.vehicles[0]?.id ??
  ((await call('POST', `${org}/vehicles`, { label: 'Bus 4' })) as { id: string }).id;
const route = routeDetailSchema.parse(
  await call('GET', `/api/rider/${slug}/routes/${chosen.lineId}`),
);
const trip = tripSchema.parse(
  await call('POST', `${org}/trips`, { lineId: chosen.lineId, vehicleId, plannedStartAt: null }),
);
console.log(`${trip.vehicle} is driving ${trip.routeCode} at ${kmh} km/h. Stop with Ctrl+C.`);

const line = measureLine(route.path);
const endAt = Date.now() + forS * 1000;
/** About 5 m of error, as from a phone on an open road. */
const noise = () => (Math.random() - 0.5) * 0.0001;
for (let distanceM = fromM; Date.now() < endAt; distanceM += (kmh / 3.6) * everyS) {
  const position = positionAt(line, distanceM);
  if (!position) break;
  const point: NewPosition = {
    id: randomUUID(),
    location: [position[0] + noise(), position[1] + noise()],
    accuracyM: 6,
    recordedAt: new Date().toISOString(),
  };
  await call('POST', `${org}/trips/${trip.id}/points`, { points: [point] });
  if (distanceM > line.lengthM) break;
  await sleep(everyS * 1000);
}
await call('POST', `${org}/trips/${trip.id}/end`);
console.log('The trip has ended.');
