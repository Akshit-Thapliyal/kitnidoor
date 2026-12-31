import websocket from '@fastify/websocket';
import {
  boardSchema,
  DEMO_RECORDED_SLUG,
  DEMO_SCHOOL_SLUG,
  DEMO_SLUG,
  DEMO_SLUGS,
  liveLineSchema,
  liveOrgSchema,
  riderHomeSchema,
  routeDetailSchema,
} from '@kitnidoor/shared';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import {
  demoBoard,
  demoHome,
  demoLine,
  demoOrg,
  demoRoute,
  demoWorkspaces,
} from '../src/demo/replay.ts';
import { demoRoutes } from '../src/routes/demo.ts';
import { LiveHub } from '../src/services/hub.ts';
import { Browser } from './client.ts';
import { startTestApp, type TestContext } from './helpers.ts';

const START = Date.parse('2027-01-01T00:00:00Z');
/** Every 3 minutes of the 3 hours that repeat. */
const moments = Array.from({ length: 60 }, (_, index) => new Date(START + index * 180_000));
const { routes } = demoWorkspaces[DEMO_SLUG];

describe.each([
  ['Delhi', demoWorkspaces[DEMO_SLUG], 'India Gate'],
  ['Visakhapatnam', demoWorkspaces[DEMO_RECORDED_SLUG], 'RTC Complex'],
])('the replay of %s', (_city, workspace, boardStop) => {
  const { routes } = workspace;

  it('always has buses, valid answers and a filled board', () => {
    for (const now of moments) {
      const { trips } = liveOrgSchema.parse(demoOrg(workspace, now));
      expect(trips.length).toBeGreaterThan(0);
      for (const route of routes) liveLineSchema.parse(demoLine(route, now));
      const { rows } = boardSchema.parse(demoBoard(workspace, boardStop, now));
      expect(rows).toHaveLength(5);
      for (const { etaS, plannedAt } of rows) {
        if (etaS === null) expect(Date.parse(plannedAt)).toBeGreaterThan(now.getTime());
      }
    }
  });

  it('repeats after 3 hours and gives everyone the same state', () => {
    const [route] = routes;
    if (!route) throw new Error('No route');
    const now = new Date(START + 1_234_567);
    expect(demoLine(route, now)).toEqual(demoLine(route, new Date(now)));
    const later = demoLine(route, new Date(now.getTime() + 3 * 3600_000));
    expect(later.trips.map(({ position }) => position)).toEqual(
      demoLine(route, now).trips.map(({ position }) => position),
    );
  });

  it('predicts with what was known then, and is close to what happened', () => {
    const errorsS: number[] = [];
    for (const now of moments) {
      for (const route of routes) {
        for (const { id, arrivals, passed } of demoLine(route, now).trips) {
          for (const { at } of passed) expect(Date.parse(at)).toBeLessThanOrEqual(now.getTime());
          const [next] = arrivals;
          if (!next) continue;
          const later = demoLine(route, new Date(now.getTime() + 600_000)).trips;
          const real = later.find((trip) => trip.id === id)?.passed;
          const at = real?.find(({ stopId }) => stopId === next.stopId)?.at;
          if (at) errorsS.push(Math.abs((Date.parse(at) - now.getTime()) / 1000 - next.etaS));
        }
      }
    }
    expect(errorsS.length).toBeGreaterThan(100);
    const meanS = errorsS.reduce((sum, error) => sum + error, 0) / errorsS.length;
    expect(meanS).toBeGreaterThan(5);
    expect(meanS).toBeLessThan(120);
  });

  it('shows a real delay at some time', () => {
    const kinds = moments.flatMap((now) =>
      demoOrg(workspace, now).trips.flatMap(({ incidents }) => incidents.map(({ kind }) => kind)),
    );
    expect(kinds).toContain('late');
  });
});

describe('the demo pages', () => {
  let context: TestContext;
  let visitor: Browser;
  beforeAll(async () => {
    context = await startTestApp();
    visitor = new Browser(context);
  });
  afterAll(() => context.close());

  it('open without an account', async () => {
    for (const slug of DEMO_SLUGS) {
      const home = riderHomeSchema.parse((await visitor.get(`/api/rider/${slug}`)).json());
      for (const { id } of home.routes) {
        const address = `/api/rider/${slug}/routes/${id}`;
        routeDetailSchema.parse((await visitor.get(address)).json());
        liveLineSchema.parse((await visitor.get(`${address}/live`)).json());
      }
    }
  });

  it('open for a whole school behind one address in the same minute', async () => {
    const id = routes[0]?.id ?? '';
    // Each visitor reads the page, the session, the workspace, the route and its buses.
    const paths = ['/', '/api/auth/me', '/api/rider/demo', `/api/rider/demo/routes/${id}`];
    const codes = await Promise.all(
      Array.from({ length: 200 }, () => paths)
        .flat()
        .map(async (path) => (await visitor.get(path)).statusCode),
    );
    expect(codes).not.toContain(429);
  });

  it('cannot be written to', async () => {
    const id = routes[0]?.id ?? '';
    const body = {
      stopId: routes[0]?.stops[0]?.id,
      walkS: 60,
      language: 'en',
      subscription: {
        endpoint: 'https://fcm.googleapis.com/x',
        p256dh: 'B'.repeat(87),
        auth: 'a'.repeat(22),
      },
    };
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      for (const path of [
        '/api/rider/demo',
        `/api/rider/demo/routes/${id}`,
        '/api/demo/demo/live',
        '/api/orgs/demo',
        '/api/orgs/demo/trips',
      ]) {
        const { statusCode } = await visitor.call(method, path, {});
        expect([401, 404], `${method} ${path}`).toContain(statusCode);
      }
    }
    expect((await visitor.call('PUT', `/api/rider/demo/routes/${id}/alert`, body)).statusCode).toBe(
      404,
    );
  });

  it('keep their address when someone calls a workspace "Demo"', async () => {
    const owner = new Browser(context);
    const response = await owner.post('/api/auth/signup', {
      name: 'Asha',
      email: 'demo-name@example.test',
      password: 'a long test password',
      orgName: 'Demo',
      kind: 'other',
    });
    const { orgs } = response.json<{ orgs: { slug: string }[] }>();
    expect(orgs[0]?.slug).toMatch(/^demo-[0-9a-f]{6}$/);
  });

  it('look the same in the school, which says that it is invented', () => {
    const school = demoWorkspaces[DEMO_SCHOOL_SLUG];
    const home = demoHome(school, new Date());
    expect(home.org.name).toContain('invented');
    expect(home.routes).toHaveLength(1);
    expect(school.routes.map((route) => demoRoute(route, new Date()).name)).toEqual([
      'School bus 3',
    ]);
  });
});

it('sends updates only while someone is watching', async () => {
  const app = Fastify();
  const hub = new LiveHub(() => undefined);
  const publish = vi.spyOn(hub, 'publish');
  await app.register(websocket);
  await app.register((scope, _options, done) => {
    demoRoutes(scope, hub, 20);
    done();
  });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const open = () => new WebSocket(`${address.replace('http', 'ws')}/api/demo/board`);
  const messages: string[] = [];
  const first = open();
  const second = open();
  for (const socket of [first, second]) {
    socket.on('message', (data: Buffer) => messages.push(data.toString()));
  }
  await expect.poll(() => messages.length).toBeGreaterThan(3);
  first.close();
  await expect.poll(() => first.readyState).toBe(WebSocket.CLOSED);
  const before = publish.mock.calls.length;
  await expect.poll(() => publish.mock.calls.length).toBeGreaterThan(before);
  second.close();
  await expect.poll(() => second.readyState).toBe(WebSocket.CLOSED);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const after = publish.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(publish.mock.calls.length).toBe(after);
  hub.close();
  await app.close();
});
