import {
  newPositionSchema,
  orgUpdateSchema,
  roleChangeSchema,
  type OrgMembership,
  type Role,
} from '@kitnidoor/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { findMembership, updateOrganization } from '../repositories/organizations.ts';
import type { SessionStore } from '../security/sessions.ts';
import { recordPosition } from '../services/live.ts';
import {
  createInvite,
  createResetLink,
  getMemberPage,
  removeMember,
  setMemberRole,
} from '../services/members.ts';
import { addSampleRoute } from '../services/sample.ts';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Which roles may call a workspace endpoint. */
    allow?: readonly Role[];
  }
  interface FastifyRequest {
    org: (OrgMembership & { orgId: string }) | null;
  }
  interface FastifyInstance {
    /** Every workspace endpoint, so the isolation test can prove that it covers them all. */
    orgEndpoints: { method: string; url: string; allow: readonly Role[] }[];
  }
}

const EVERYONE: readonly Role[] = ['owner', 'dispatcher', 'driver', 'parent', 'viewer'];
const slugParams = z.object({ slug: z.string().max(60) });
const memberParams = z.object({ userId: z.uuid() });
const routeParams = z.object({ routeId: z.uuid() });
const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });

function orgOf(request: FastifyRequest) {
  if (!request.org) throw new Error('This endpoint is outside the workspace guard');
  return request.org;
}

export async function orgRoutes(
  app: FastifyInstance,
  db: Database,
  sessions: SessionStore,
): Promise<void> {
  app.decorateRequest('org', null);
  app.decorate('orgEndpoints', []);

  await app.register(
    (scope, _options, done) => {
      scope.addHook('onRoute', ({ method, url, config }) => {
        // Refusing to start is safer than an endpoint that nobody decided the access for.
        if (!config?.allow) throw new Error(`${String(method)} ${url} does not say who may use it`);
        if (method !== 'HEAD') {
          app.orgEndpoints.push({ method: String(method), url, allow: config.allow });
        }
      });

      scope.addHook('onRequest', async (request) => {
        const user = await sessions.requireUser(request);
        const org = await findMembership(db, slugParams.parse(request.params).slug, user.id);
        // The same answer as for a workspace that does not exist, so outsiders learn nothing.
        if (!org) throw notFound('This workspace');
        if (!request.routeOptions.config.allow?.includes(org.role)) {
          throw new AppError(403, 'not_allowed', 'Your role does not allow this.');
        }
        request.org = org;
      });

      const allow = (...roles: Role[]) => ({ config: { allow: roles } });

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
        return updateOrganization(db, org.orgId, update);
      });

      scope.get('/members', allow('owner'), (request) =>
        getMemberPage(db, orgOf(request).orgId, pageQuery.parse(request.query).page),
      );

      scope.post('/invites', allow('owner'), async (request, reply) => {
        const { role } = roleChangeSchema.parse(request.body);
        return reply.status(201).send(await createInvite(db, orgOf(request).orgId, role));
      });

      scope.patch('/members/:userId', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        const { role } = roleChangeSchema.parse(request.body);
        await setMemberRole(db, orgOf(request).orgId, userId, role);
        return reply.status(204).send();
      });

      scope.delete('/members/:userId', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        await removeMember(db, orgOf(request).orgId, userId);
        return reply.status(204).send();
      });

      scope.post('/members/:userId/reset-link', allow('owner'), async (request, reply) => {
        const { userId } = memberParams.parse(request.params);
        return reply.status(201).send(await createResetLink(db, orgOf(request).orgId, userId));
      });

      scope.post('/routes/sample', allow('owner', 'dispatcher'), async (request, reply) =>
        reply.status(201).send(await addSampleRoute(db, orgOf(request).orgId)),
      );

      scope.post(
        '/routes/:routeId/positions',
        allow('owner', 'dispatcher', 'driver'),
        (request) => {
          const { routeId } = routeParams.parse(request.params);
          const position = newPositionSchema.parse(request.body);
          return recordPosition(db, orgOf(request).orgId, routeId, position, new Date());
        },
      );
      done();
    },
    { prefix: '/api/orgs/:slug' },
  );
}
