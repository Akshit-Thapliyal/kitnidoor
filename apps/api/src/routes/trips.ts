import { randomUUID } from 'node:crypto';
import {
  nativePointSchema,
  newPositionSchema,
  newTripSchema,
  pointBatchSchema,
} from '@kitnidoor/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { findMemberRole } from '../repositories/organizations.ts';
import { createDeviceCode, getDevices, revokeDevice } from '../services/devices.ts';
import type { LiveHub } from '../services/hub.ts';
import { getLiveOrg } from '../services/live.ts';
import {
  endTrip,
  getDriverHome,
  getTrip,
  getTripPage,
  recordPoints,
  startTrip,
} from '../services/trips.ts';
import { allow, allowWithPhone, DRIVERS, orgOf, PLANNERS, WATCHERS } from './org-scope.ts';

const tripParams = z.object({ tripId: z.uuid() });
const deviceParams = z.object({ deviceId: z.uuid() });
const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });

/** Trips, the live map and drivers' phones. Runs inside the workspace guard. */
export function tripRoutes(scope: FastifyInstance, db: Database, hub: LiveHub): void {
  scope.get('/driver', allowWithPhone(...DRIVERS), (request) => {
    const org = orgOf(request);
    return getDriverHome(db, org, org.userId, new Date());
  });

  scope.post('/trips', allowWithPhone(...DRIVERS), async (request, reply) => {
    const org = orgOf(request);
    const input = newTripSchema.parse(request.body);
    return reply.status(201).send(await startTrip(db, hub, org, org.userId, input, new Date()));
  });

  scope.post('/trips/:tripId/points', allowWithPhone(...DRIVERS), (request) => {
    const { orgId, userId } = orgOf(request);
    const { tripId } = tripParams.parse(request.params);
    const { points } = pointBatchSchema.parse(request.body);
    return recordPoints(db, hub, orgId, userId, tripId, points, new Date());
  });

  /** For uploads by Android itself while the app is asleep. The app sends the same points again. */
  scope.post('/trips/:tripId/native-point', allowWithPhone(...DRIVERS), (request) => {
    const { orgId, userId } = orgOf(request);
    const { tripId } = tripParams.parse(request.params);
    const point = newPositionSchema.parse({
      id: randomUUID(),
      ...nativePointSchema.parse(request.body),
    });
    return recordPoints(db, hub, orgId, userId, tripId, [point], new Date());
  });

  scope.post('/trips/:tripId/end', allowWithPhone(...DRIVERS), async (request, reply) => {
    const { orgId, userId, role } = orgOf(request);
    const { tripId } = tripParams.parse(request.params);
    const by = { userId, isPlanner: PLANNERS.includes(role) };
    await endTrip(db, hub, orgId, tripId, by, new Date());
    return reply.status(204).send();
  });

  scope.get('/trips', allow(...WATCHERS), (request) =>
    getTripPage(db, orgOf(request), pageQuery.parse(request.query).page),
  );

  scope.get('/trips/:tripId', allow(...WATCHERS), (request) =>
    getTrip(db, orgOf(request), tripParams.parse(request.params).tripId),
  );

  scope.route({
    method: 'GET',
    url: '/live',
    ...allow(...WATCHERS),
    handler: (request) => getLiveOrg(db, orgOf(request).orgId, new Date()),
    wsHandler: (socket, request) => {
      const { orgId, userId } = orgOf(request);
      hub.watch(socket, {
        orgId,
        lineId: null,
        address: request.ip,
        isAllowed: async () => {
          const role = await findMemberRole(db, orgId, userId);
          return role !== undefined && WATCHERS.includes(role);
        },
        read: () => getLiveOrg(db, orgId, new Date()),
      });
    },
  });

  scope.post('/devices/code', allow(...DRIVERS), async (request, reply) => {
    const { orgId, userId } = orgOf(request);
    return reply.status(201).send(await createDeviceCode(db, orgId, userId));
  });

  scope.get('/devices', allow('owner'), (request) => getDevices(db, orgOf(request).orgId));

  scope.delete('/devices/:deviceId', allow('owner'), async (request, reply) => {
    const { deviceId } = deviceParams.parse(request.params);
    await revokeDevice(db, orgOf(request).orgId, deviceId);
    return reply.status(204).send();
  });
}
