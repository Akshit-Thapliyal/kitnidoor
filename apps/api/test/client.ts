import { randomInt, randomUUID } from 'node:crypto';
import type { Device, Member, NewPosition, Role, RouteDraft } from '@kitnidoor/shared';
import type { InjectOptions } from 'fastify';
import { expect } from 'vitest';
import type { TestContext } from './helpers.ts';

export type Method = NonNullable<InjectOptions['method']>;
export const PASSWORD = 'a long test password';
export const newEmail = () => `${randomUUID()}@example.test`;

/** Behaves like one browser: keeps its cookie, sends Origin and has its own network address. */
export class Browser {
  cookie = '';
  readonly #app: TestContext['app'];
  readonly #address = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`;

  constructor(context: TestContext) {
    this.#app = context.app;
  }

  async call(method: Method, url: string, payload?: object, headers: Record<string, string> = {}) {
    const response = await this.#app.inject({
      method,
      url,
      remoteAddress: this.#address,
      headers: {
        host: 'app.test',
        origin: 'http://app.test',
        ...(this.cookie && { cookie: this.cookie }),
        ...headers,
      },
      ...(payload && { payload }),
    });
    const session = response.cookies.find((cookie) => cookie.name === 'session');
    if (session) this.cookie = session.value ? `session=${session.value}` : '';
    return response;
  }

  get(url: string) {
    return this.call('GET', url);
  }
  post(url: string, payload?: object) {
    return this.call('POST', url, payload);
  }
}

export interface Workspace {
  slug: string;
  owner: Browser;
  ownerEmail: string;
}

export async function newWorkspace(
  context: TestContext,
  kind: 'school' | 'other' = 'other',
): Promise<Workspace> {
  const owner = new Browser(context);
  const ownerEmail = newEmail();
  const response = await owner.post('/api/auth/signup', {
    name: 'Owner',
    email: ownerEmail,
    password: PASSWORD,
    orgName: 'Test Workspace',
    kind,
  });
  expect(response.statusCode).toBe(201);
  const { orgs } = response.json<{ orgs: { slug: string }[] }>();
  return { slug: orgs[0]?.slug ?? '', owner, ownerEmail };
}

export async function invite(
  workspace: Workspace,
  role: Role,
  lineIds?: string[],
): Promise<string> {
  const { slug, owner } = workspace;
  const lines = lineIds ?? (role === 'parent' ? [(await publishRoute(workspace)).lineId] : []);
  const response = await owner.post(`/api/orgs/${slug}/invites`, { role, lineIds: lines });
  expect(response.statusCode).toBe(201);
  return response.json<{ token: string }>().token;
}

/** Joins through a real invite, so every test also uses the real path. */
export async function addMember(
  context: TestContext,
  workspace: Workspace,
  role: Role,
  lineIds?: string[],
) {
  const browser = new Browser(context);
  const email = newEmail();
  const response = await browser.post('/api/links/accept', {
    token: await invite(workspace, role, lineIds),
    account: { name: `Test ${role}`, email, password: PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return { browser, email, userId: await findUserId(workspace, email) };
}

export async function findUserId({ slug, owner }: Workspace, email: string): Promise<string> {
  const { members } = (await owner.get(`/api/orgs/${slug}/members`)).json<{ members: Member[] }>();
  const member = members.find((candidate) => candidate.email === email);
  if (!member) throw new Error('This member is not in the workspace');
  return member.userId;
}

/** A straight 2 km road with three stops, ready to publish. */
export const testDraft = (changes: Partial<RouteDraft> = {}): RouteDraft => ({
  name: 'Test route',
  code: 'T1',
  color: '#123456',
  path: [
    [78.0, 30.3],
    [78.01, 30.3],
    [78.02, 30.3],
  ],
  stops: [
    { name: 'First', location: [78.0, 30.3], plannedOffsetS: 0 },
    { name: 'Middle', location: [78.01, 30.3], plannedOffsetS: 180 },
    { name: 'Last', location: [78.02, 30.3], plannedOffsetS: 360 },
  ],
  departures: [],
  ...changes,
});

/** Creates, fills and publishes a route the way the editor does. */
export async function publishRoute({ slug, owner }: Workspace, draft = testDraft()) {
  const routes = `/api/orgs/${slug}/routes`;
  const { name, code, color } = draft;
  const { id } = (await owner.post(routes, { name, code, color })).json<{ id: string }>();
  expect((await owner.call('PUT', `${routes}/${id}`, draft)).statusCode).toBe(204);
  expect((await owner.post(`${routes}/${id}/publish`)).statusCode).toBe(204);
  const { lineId } = (await owner.get(`${routes}/${id}`)).json<{ lineId: string }>();
  return { id, lineId };
}

/** A point on the road of `testDraft`, this many metres from its start. */
export const testPoint = (metres = 0, changes: Partial<NewPosition> = {}): NewPosition => ({
  id: randomUUID(),
  location: [78.0 + metres / 96_194.748, 30.3],
  accuracyM: 8,
  recordedAt: new Date().toISOString(),
  ...changes,
});

/** Adds a bus and starts a trip with it. */
export async function startTrip({ slug, owner }: Workspace, lineId: string, driver = owner) {
  const label = `Bus ${randomUUID().slice(0, 8)}`;
  const vehicle = await owner.post(`/api/orgs/${slug}/vehicles`, { label });
  const vehicleId = vehicle.json<{ id: string }>().id;
  const response = await driver.post(`/api/orgs/${slug}/trips`, {
    lineId,
    vehicleId,
    plannedStartAt: null,
  });
  expect(response.statusCode).toBe(201);
  return { tripId: response.json<{ id: string }>().id, vehicleId, label };
}

/** Links a phone with a code from the web page. A phone has a token and no cookie or Origin. */
export async function linkPhone(context: TestContext, { slug, owner }: Workspace, driver: Browser) {
  const { code } = (await driver.post(`/api/orgs/${slug}/devices/code`)).json<{ code: string }>();
  const label = `Phone ${randomUUID().slice(0, 8)}`;
  const send = (method: Method, url: string, payload?: object, token?: string) =>
    context.app.inject({
      method,
      url,
      remoteAddress: `10.1.${randomInt(256)}.${randomInt(256)}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ...(payload && { payload }),
    });
  const link = (typed: string) => send('POST', '/api/devices/link', { code: typed, label });
  const { token } = (await link(code)).json<{ token: string }>();
  const { devices } = (await owner.get(`/api/orgs/${slug}/devices`)).json<{ devices: Device[] }>();
  return {
    code,
    deviceId: devices.find((device) => device.label === label)?.id ?? '',
    link,
    call: (method: Method, url: string, payload?: object) => send(method, url, payload, token),
  };
}
