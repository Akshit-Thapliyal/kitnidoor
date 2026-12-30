import type { RiderHome } from '@kitnidoor/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { notFound } from '../errors.ts';
import { findMemberRole, findOrganization } from '../repositories/organizations.ts';
import { listRoutes } from '../repositories/routes.ts';
import type { SessionStore } from '../security/sessions.ts';
import { getRouteDetail } from '../services/live.ts';

const homeParams = z.object({ slug: z.string().max(60) });
const routeParams = homeParams.extend({ routeId: z.uuid() });

export function riderRoutes(app: FastifyInstance, db: Database, sessions: SessionStore): void {
  /** Anyone may read a public workspace. A private one looks missing to everyone but its members. */
  async function openWorkspace(request: FastifyRequest, slug: string) {
    const org = await findOrganization(db, slug);
    if (!org) throw notFound('This page');
    if (org.visibility === 'public') return { org, seesAllRoutes: true };
    const user = await sessions.findUser(request);
    const role = user && (await findMemberRole(db, org.id, user.id));
    if (!role) throw notFound('This page');
    // Parents see only routes they were given. Until Stage 3 adds that, they see none.
    return { org, seesAllRoutes: role !== 'parent' };
  }

  app.get('/api/rider/:slug', async (request): Promise<RiderHome> => {
    const { org, seesAllRoutes } = await openWorkspace(
      request,
      homeParams.parse(request.params).slug,
    );
    const { slug, name, kind, visibility } = org;
    return {
      org: { slug, name, kind, visibility },
      routes: seesAllRoutes ? await listRoutes(db, org.id) : [],
    };
  });

  app.get('/api/rider/:slug/routes/:routeId', async (request) => {
    const { slug, routeId } = routeParams.parse(request.params);
    const { org, seesAllRoutes } = await openWorkspace(request, slug);
    if (!seesAllRoutes) throw notFound('This route');
    return getRouteDetail(db, org.id, routeId, new Date());
  });
}
