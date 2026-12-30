import {
  newInviteSchema,
  newRouteSchema,
  newVehicleSchema,
  orgUpdateSchema,
  roleChangeSchema,
  routeAccessSchema,
  routeDraftSchema,
  vehicleUpdateSchema,
} from '@kitnidoor/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { findMembership, updateOrganization } from '../repositories/organizations.ts';
import { listEditorRoutes } from '../repositories/routes.ts';
import { listVehicles } from '../repositories/vehicles.ts';
import { findPhone } from '../security/phones.ts';
import type { SessionStore } from '../security/sessions.ts';
import type { LiveHub } from '../services/hub.ts';
import {
  createInvite,
  createResetLink,
  getMemberPage,
  getParentRoutes,
  removeMember,
  setMemberRole,
  setParentRoutes,
} from '../services/members.ts';
import {
  createRoute,
  discardDraft,
  getVersion,
  publishDraft,
  retireRoute,
  saveDraft,
  startNewVersion,
} from '../services/routes.ts';
import { addSampleRoute } from '../services/sample.ts';
import { addVehicle, changeVehicle } from '../services/vehicles.ts';
import { allow, EVERYONE, orgOf, PLANNERS } from './org-scope.ts';
import { tripRoutes } from './trips.ts';

const slugParams = z.object({ slug: z.string().max(60) });
const memberParams = z.object({ userId: z.uuid() });
const vehicleParams = z.object({ vehicleId: z.uuid() });
const routeParams = z.object({ routeId: z.uuid() });
const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });

export async function orgRoutes(
  app: FastifyInstance,
  db: Database,
  sessions: SessionStore,
  hub: LiveHub,
): Promise<void> {
  app.decorateRequest('org', null);
  app.decorate('orgEndpoints', []);

  await app.register(
    (scope, _options, done) => {
      scope.addHook('onRoute', ({ method, url, config }) => {
        // Refusing to start is safer than an endpoint that nobody decided the access for.
        if (!config?.allow) throw new Error(`${String(method)} ${url} does not say who may use it`);
        if (method !== 'HEAD') {
          const { allow: roles, allowDevice = false } = config;
          app.orgEndpoints.push({ method: String(method), url, allow: roles, allowDevice });
        }
      });

      scope.addHook('onRequest', async (request) => {
        const { slug } = slugParams.parse(request.params);
        const phone = await findPhone(db, request);
        const { id: userId } = phone ?? (await sessions.requireUser(request));
        const org = await findMembership(db, slug, userId);
        // The same answer as for a workspace that does not exist, so outsiders learn nothing.
        if (!org || (phone && phone.orgId !== org.orgId)) throw notFound('This workspace');
        if (phone && !request.routeOptions.config.allowDevice) {
          throw new AppError(403, 'not_allowed', 'A phone cannot do this.');
        }
        if (!request.routeOptions.config.allow?.includes(org.role)) {
          throw new AppError(403, 'not_allowed', 'Your role does not allow this.');
        }
        request.org = { ...org, userId };
      });

      scope.get('/', { config: { allow: EVERYONE } }, (request) => {
        const { slug, name, kind, visibility, role } = orgOf(request);
        return { slug, name, kind, visibility, role };
      });

      scope.patch('/', allow('owner'), async (request) => {
        const org = orgOf(request);
        const update = orgUpdateSchema.parse(request.body);
        if (org.kind === 'school' && update.visibility === 'public') {
          throw new AppError(409, 'school_is_private', 'A school workspace is always private.');
        }
        const updated = await updateOrganization(db, org.orgId, update);
        await hub.recheck(org.orgId);
        return updated;
      });

      scope.get('/members', allow('owner'), (request) =>
        getMemberPage(db, orgOf(request).orgId, pageQuery.parse(request.query).page),
      );

      scope.post('/invites', allow('owner'), async (request, reply) => {
        const { role, lineIds } = newInviteSchema.parse(request.body);
        return reply.status(201).send(await createInvite(db, orgOf(request).orgId, role, lineIds));
      });

      scope.patch('/members/:userId', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        const { role } = roleChangeSchema.parse(request.body);
        await setMemberRole(db, orgOf(request).orgId, userId, role);
        await hub.recheck(orgOf(request).orgId);
        return reply.status(204).send();
      });

      scope.delete('/members/:userId', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        await removeMember(db, orgOf(request).orgId, userId);
        await hub.recheck(orgOf(request).orgId);
        return reply.status(204).send();
      });

      scope.post('/members/:userId/reset-link', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        return reply.status(201).send(await createResetLink(db, orgOf(request).orgId, userId));
      });

      scope.get('/members/:userId/route-access', allow('owner'), (request) =>
        getParentRoutes(db, orgOf(request).orgId, memberParams.parse(request.params).userId),
      );

      scope.put('/members/:userId/route-access', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        const { lineIds } = routeAccessSchema.parse(request.body);
        await setParentRoutes(db, orgOf(request).orgId, userId, lineIds);
        await hub.recheck(orgOf(request).orgId);
        return reply.status(204).send();
      });

      scope.get('/vehicles', allow('owner', 'dispatcher', 'driver'), async (request) => ({
        vehicles: await listVehicles(db, orgOf(request).orgId),
      }));

      scope.post('/vehicles', allow(...PLANNERS), async (request, reply) => {
        const { label } = newVehicleSchema.parse(request.body);
        return reply.status(201).send(await addVehicle(db, orgOf(request).orgId, label));
      });

      scope.patch('/vehicles/:vehicleId', allow(...PLANNERS), (request) => {
        const { vehicleId } = vehicleParams.parse(request.params);
        const update = vehicleUpdateSchema.parse(request.body);
        return changeVehicle(db, orgOf(request).orgId, vehicleId, update);
      });

      scope.get('/routes', allow(...PLANNERS), async (request) => ({
        routes: await listEditorRoutes(db, orgOf(request).orgId),
      }));

      scope.post('/routes', allow(...PLANNERS), async (request, reply) => {
        const input = newRouteSchema.parse(request.body);
        return reply.status(201).send(await createRoute(db, orgOf(request).orgId, input));
      });

      scope.get('/routes/:routeId', allow(...PLANNERS), (request) =>
        getVersion(db, orgOf(request).orgId, routeParams.parse(request.params).routeId),
      );

      // A long line needs more room than other requests.
      const forDrafts = { ...allow(...PLANNERS), bodyLimit: 128 * 1024 };
      scope.put('/routes/:routeId', forDrafts, async (request, reply) => {
        const { routeId } = routeParams.parse(request.params);
        await saveDraft(db, orgOf(request).orgId, routeId, routeDraftSchema.parse(request.body));
        return reply.status(204).send();
      });

      scope.delete('/routes/:routeId', allow(...PLANNERS), async (request, reply) => {
        const { routeId } = routeParams.parse(request.params);
        await discardDraft(db, orgOf(request).orgId, routeId);
        return reply.status(204).send();
      });

      scope.post('/routes/:routeId/publish', allow(...PLANNERS), async (request, reply) => {
        const { routeId } = routeParams.parse(request.params);
        await publishDraft(db, orgOf(request).orgId, routeId);
        return reply.status(204).send();
      });

      scope.post('/routes/:routeId/retire', allow(...PLANNERS), async (request, reply) => {
        const { routeId } = routeParams.parse(request.params);
        await retireRoute(db, orgOf(request).orgId, routeId);
        return reply.status(204).send();
      });

      scope.post('/routes/:routeId/new-version', allow(...PLANNERS), async (request, reply) => {
        const { routeId } = routeParams.parse(request.params);
        return reply.status(201).send(await startNewVersion(db, orgOf(request).orgId, routeId));
      });

      scope.post('/routes/sample', allow(...PLANNERS), async (request, reply) =>
        reply.status(201).send(await addSampleRoute(db, orgOf(request).orgId)),
      );

      tripRoutes(scope, db, hub);
      done();
    },
    { prefix: '/api/orgs/:slug' },
  );
}
