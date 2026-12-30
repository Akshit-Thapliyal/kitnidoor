import {
  apiErrorSchema,
  linkInfoSchema,
  memberPageSchema,
  meSchema,
  newLinkSchema,
  orgMembershipSchema,
  orgSummarySchema,
  positionResultSchema,
  riderHomeSchema,
  routeDetailSchema,
  type AcceptInvite,
  type Login,
  type NewOrg,
  type NewPosition,
  type OrgUpdate,
  type Role,
  type Signup,
} from '@kitnidoor/shared';
import { z } from 'zod';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  /** Names of the details that were wrong. */
  readonly fields: string[];

  constructor(status: number, code: string, message: string, fields: string[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** Checks every answer against the shared schema, so a changed API fails here and not in a screen. */
async function request<T>(
  schema: z.ZodType<T>,
  method: Method,
  url: string,
  body?: object,
): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const answer: unknown =
    response.status === 204 ? undefined : await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(answer);
    // An answer that is not ours comes from a proxy while the server wakes up. Treat it like a
    // network fault, so it is retried.
    if (!parsed.success) throw new Error(`Unexpected answer with status ${response.status}`);
    const { code, message, fields = {} } = parsed.data.error;
    throw new ApiRequestError(response.status, code, message, Object.keys(fields));
  }
  return schema.parse(answer);
}

const nothing = z.undefined();
const org = (slug: string) => `/api/orgs/${encodeURIComponent(slug)}`;
const rider = (slug: string) => `/api/rider/${encodeURIComponent(slug)}`;

export const fetchMe = () => request(meSchema, 'GET', '/api/auth/me');
export const signUp = (input: Signup) => request(meSchema, 'POST', '/api/auth/signup', input);
export const logIn = (input: Login) => request(meSchema, 'POST', '/api/auth/login', input);
export const logOut = () => request(nothing, 'POST', '/api/auth/logout');
export const createWorkspace = (input: NewOrg) =>
  request(z.object({ slug: z.string() }), 'POST', '/api/workspaces', input);

export const inspectLink = (token: string) =>
  request(linkInfoSchema, 'POST', '/api/links/inspect', { token });
export const acceptInvite = (input: AcceptInvite) =>
  request(meSchema, 'POST', '/api/links/accept', input);
export const resetPassword = (token: string, password: string) =>
  request(nothing, 'POST', '/api/links/reset', { token, password });

export const fetchWorkspace = (slug: string) => request(orgMembershipSchema, 'GET', org(slug));
export const updateWorkspace = (slug: string, update: OrgUpdate) =>
  request(orgSummarySchema, 'PATCH', org(slug), update);
export const addSampleRoute = (slug: string) =>
  request(z.object({ id: z.uuid() }), 'POST', `${org(slug)}/routes/sample`);
export const fetchMembers = (slug: string, page: number) =>
  request(memberPageSchema, 'GET', `${org(slug)}/members?page=${page}`);
export const inviteMember = (slug: string, role: Role) =>
  request(newLinkSchema, 'POST', `${org(slug)}/invites`, { role });
export const changeRole = (slug: string, userId: string, role: Role) =>
  request(nothing, 'PATCH', `${org(slug)}/members/${userId}`, { role });
export const removeMember = (slug: string, userId: string) =>
  request(nothing, 'DELETE', `${org(slug)}/members/${userId}`);
export const createResetLink = (slug: string, userId: string) =>
  request(newLinkSchema, 'POST', `${org(slug)}/members/${userId}/reset-link`);

export const fetchRiderHome = (slug: string) => request(riderHomeSchema, 'GET', rider(slug));
export const fetchRoute = (slug: string, routeId: string) =>
  request(routeDetailSchema, 'GET', `${rider(slug)}/routes/${encodeURIComponent(routeId)}`);
export const sendPosition = (slug: string, routeId: string, position: NewPosition) =>
  request(
    positionResultSchema,
    'POST',
    `${org(slug)}/routes/${encodeURIComponent(routeId)}/positions`,
    position,
  );
