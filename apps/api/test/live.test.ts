import { randomUUID } from 'node:crypto';
import { routeDetailSchema } from '@kitnidoor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newWorkspace, publishRoute, type Workspace } from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

let context: TestContext;
let workspace: Workspace;
let routeId: string;

beforeAll(async () => {
  context = await startTestApp();
  workspace = await newWorkspace(context);
  routeId = (await publishRoute(workspace)).lineId;
});
afterAll(() => context.close());

const routeAddress = (id: string) => `/api/rider/${workspace.slug}/routes/${id}`;

const readRoute = async () => {
  const response = await workspace.owner.get(routeAddress(routeId));
  expect(response.statusCode).toBe(200);
  return routeDetailSchema.parse(response.json());
};

describe('reading a route', () => {
  it('returns the line, its length and the stops in order', async () => {
    const route = await readRoute();
    expect(route.path).toHaveLength(3);
    // 0.02 degrees of longitude at latitude 28.6 is 111,320 m x cos(28.6) x 0.02 = about 1,955 m.
    expect(route.lengthM).toBeGreaterThan(1940);
    expect(route.lengthM).toBeLessThan(1970);
    expect(route.stops.map((stop) => stop.name)).toEqual(['First', 'Middle', 'Last']);
    expect(route.stops[1]?.distanceM).toBeCloseTo(route.lengthM / 2, 0);
  });

  it('returns 404 for an unknown route and 400 for a malformed id', async () => {
    expect((await workspace.owner.get(routeAddress(randomUUID()))).statusCode).toBe(404);
    expect((await workspace.owner.get(routeAddress('not-an-id'))).statusCode).toBe(400);
  });
});

describe('the server itself', () => {
  it('reports health', async () => {
    const response = await context.app.inject('/health');
    expect(response.json()).toEqual({ status: 'ok' });
    expect((await context.app.inject('/health/live')).statusCode).toBe(200);
  });

  it('answers broken JSON and unknown addresses in the standard error format', async () => {
    const broken = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{ nope',
    });
    expect(broken.statusCode).toBe(400);
    expect(broken.json()).toMatchObject({ error: { code: 'bad_request' } });
    const missing = await context.app.inject('/api/nothing');
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});
