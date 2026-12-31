import {
  savedRideSchema,
  type NewRide,
  pushKeySchema,
  type NewAlert,
  apiErrorSchema,
  batchResultSchema,
  deviceCodeSchema,
  deviceSchema,
  driverHomeSchema,
  editorSummarySchema,
  lineIdsSchema,
  linkedDeviceSchema,
  linkInfoSchema,
  memberPageSchema,
  meSchema,
  newLinkSchema,
  orgMembershipSchema,
  orgSummarySchema,
  riderHomeSchema,
  routeDetailSchema,
  routeVersionSchema,
  tripDetailSchema,
  tripPageSchema,
  tripSchema,
  vehicleSchema,
  type AcceptInvite,
  type LinkDevice,
  type Login,
  type NewOrg,
  type NewRouteInput,
  type NewPosition,
  type NewTrip,
  type OrgUpdate,
  type Role,
  type RouteDraft,
  type Signup,
  type VehicleUpdate,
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

/** The driver app talks to a server at another address, with a token in place of a cookie. */
let server: { origin: string; token: string | null } = { origin: '', token: null };
export const setServer = (origin: string, token: string | null) => {
  server = { origin, token };
};

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Checks every answer against the shared schema, so a changed API fails here and not in a screen. */
async function request<T>(
  schema: z.ZodType<T>,
  method: Method,
  url: string,
  body?: object,
): Promise<T> {
  const headers = {
    ...(body && { 'content-type': 'application/json' }),
    ...(server.token && { authorization: `Bearer ${server.token}` }),
  };
  const response = await fetch(server.origin + url, {
    method,
    headers,
    ...(body && { body: JSON.stringify(body) }),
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

export const get = <T>(schema: z.ZodType<T>, url: string) => request(schema, 'GET', url);

const nothing = z.undefined();
const org = (slug: string) => `/api/orgs/${encodeURIComponent(slug)}`;
const rider = (slug: string) => `/api/rider/${encodeURIComponent(slug)}`;

export const fetchPushKey = () => request(pushKeySchema, 'GET', '/api/push-key');
const alertOf = (slug: string, lineId: string) => `${rider(slug)}/routes/${lineId}/alert`;
export const saveAlert = (slug: string, lineId: string, input: NewAlert) =>
  request(nothing, 'PUT', alertOf(slug, lineId), input);
export const deleteAlert = (slug: string, lineId: string, endpoint: string) =>
  request(nothing, 'DELETE', alertOf(slug, lineId), { endpoint });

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
  request(z.object({ lineId: z.uuid() }), 'POST', `${org(slug)}/routes/sample`);

const created = z.object({ id: z.uuid() });
const version = (slug: string, routeId: string) =>
  `${org(slug)}/routes/${encodeURIComponent(routeId)}`;
export const fetchRoutes = (slug: string) =>
  request(z.object({ routes: z.array(editorSummarySchema) }), 'GET', `${org(slug)}/routes`);
export const createRoute = (slug: string, input: NewRouteInput) =>
  request(created, 'POST', `${org(slug)}/routes`, input);
export const fetchVersion = (slug: string, routeId: string) =>
  request(routeVersionSchema, 'GET', version(slug, routeId));
export const saveRoute = (slug: string, routeId: string, draft: RouteDraft) =>
  request(nothing, 'PUT', version(slug, routeId), draft);
export const deleteDraft = (slug: string, routeId: string) =>
  request(nothing, 'DELETE', version(slug, routeId));
export const publishRoute = (slug: string, routeId: string) =>
  request(nothing, 'POST', `${version(slug, routeId)}/publish`);
export const retireRoute = (slug: string, routeId: string) =>
  request(nothing, 'POST', `${version(slug, routeId)}/retire`);
export const startNewVersion = (slug: string, routeId: string) =>
  request(created, 'POST', `${version(slug, routeId)}/new-version`);

export const fetchVehicles = (slug: string) =>
  request(z.object({ vehicles: z.array(vehicleSchema) }), 'GET', `${org(slug)}/vehicles`);
export const addVehicle = (slug: string, label: string) =>
  request(vehicleSchema, 'POST', `${org(slug)}/vehicles`, { label });
export const changeVehicle = (slug: string, vehicleId: string, update: VehicleUpdate) =>
  request(vehicleSchema, 'PATCH', `${org(slug)}/vehicles/${vehicleId}`, update);

const access = (slug: string, userId: string) => `${org(slug)}/members/${userId}/route-access`;
export const fetchParentRoutes = (slug: string, userId: string) =>
  request(z.object({ lineIds: lineIdsSchema }), 'GET', access(slug, userId));
export const setParentRoutes = (slug: string, userId: string, lineIds: string[]) =>
  request(nothing, 'PUT', access(slug, userId), { lineIds });

export const fetchMembers = (slug: string, page: number) =>
  request(memberPageSchema, 'GET', `${org(slug)}/members?page=${page}`);
export const inviteMember = (slug: string, role: Role, lineIds: string[]) =>
  request(newLinkSchema, 'POST', `${org(slug)}/invites`, { role, lineIds });
export const changeRole = (slug: string, userId: string, role: Role) =>
  request(nothing, 'PATCH', `${org(slug)}/members/${userId}`, { role });
export const removeMember = (slug: string, userId: string) =>
  request(nothing, 'DELETE', `${org(slug)}/members/${userId}`);
export const createResetLink = (slug: string, userId: string) =>
  request(newLinkSchema, 'POST', `${org(slug)}/members/${userId}/reset-link`);

export const fetchRiderHome = (slug: string) => request(riderHomeSchema, 'GET', rider(slug));
export const fetchRoute = (slug: string, routeId: string) =>
  request(routeDetailSchema, 'GET', `${rider(slug)}/routes/${encodeURIComponent(routeId)}`);
export const riderLive = (slug: string, lineId: string) =>
  `${rider(slug)}/routes/${encodeURIComponent(lineId)}/live`;
export const DEMO_LIVE = '/api/demo/live';
export const DEMO_BOARD = '/api/demo/board';
export const orgLive = (slug: string) => `${org(slug)}/live`;

const trip = (slug: string, tripId: string) => `${org(slug)}/trips/${encodeURIComponent(tripId)}`;
export const fetchDriverHome = (slug: string) =>
  request(driverHomeSchema, 'GET', `${org(slug)}/driver`);
export const startTrip = (slug: string, input: NewTrip) =>
  request(tripSchema, 'POST', `${org(slug)}/trips`, input);
export const sendPoints = (slug: string, tripId: string, points: NewPosition[]) =>
  request(batchResultSchema, 'POST', `${trip(slug, tripId)}/points`, { points });
export const endTrip = (slug: string, tripId: string) =>
  request(nothing, 'POST', `${trip(slug, tripId)}/end`);
export const fetchTrips = (slug: string, page: number) =>
  request(tripPageSchema, 'GET', `${org(slug)}/trips?page=${page}`);
export const fetchTrip = (slug: string, tripId: string) =>
  request(tripDetailSchema, 'GET', trip(slug, tripId));

export const createDeviceCode = (slug: string) =>
  request(deviceCodeSchema, 'POST', `${org(slug)}/devices/code`);
export const linkDevice = (input: LinkDevice) =>
  request(linkedDeviceSchema, 'POST', '/api/devices/link', input);
export const fetchDevices = (slug: string) =>
  request(z.object({ devices: z.array(deviceSchema) }), 'GET', `${org(slug)}/devices`);
export const revokeDevice = (slug: string, deviceId: string) =>
  request(nothing, 'DELETE', `${org(slug)}/devices/${deviceId}`);

export const shareRide = (ride: NewRide) =>
  request(savedRideSchema, 'POST', '/api/city/rides', ride);
export const withdrawRide = (id: string, deleteCode: string) =>
  request(nothing, 'DELETE', `/api/city/rides/${id}`, { deleteCode });
