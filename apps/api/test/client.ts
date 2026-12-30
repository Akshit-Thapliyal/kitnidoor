import { randomInt, randomUUID } from 'node:crypto';
import type { Member, Role, RouteDraft } from '@kitnidoor/shared';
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
    [77.2, 28.6],
    [77.21, 28.6],
    [77.22, 28.6],
  ],
  stops: [
    { name: 'First', location: [77.2, 28.6], plannedOffsetS: 0 },
    { name: 'Middle', location: [77.21, 28.6], plannedOffsetS: 180 },
    { name: 'Last', location: [77.22, 28.6], plannedOffsetS: 360 },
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
