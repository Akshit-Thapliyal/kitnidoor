import type { OrgMembership, Role } from '@kitnidoor/shared';
import type { FastifyRequest } from 'fastify';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Which roles may call a workspace endpoint. */
    allow?: readonly Role[];
    /** True if a linked driver's phone may call it too. */
    allowDevice?: boolean;
  }
  interface FastifyRequest {
    org: OrgContext | null;
  }
  interface FastifyInstance {
    /** Every workspace endpoint, so the isolation test can prove that it covers them all. */
    orgEndpoints: { method: string; url: string; allow: readonly Role[]; allowDevice: boolean }[];
  }
}

export interface OrgContext extends OrgMembership {
  orgId: string;
  timeZone: string;
  userId: string;
}

export const PLANNERS: readonly Role[] = ['owner', 'dispatcher'];
export const DRIVERS: readonly Role[] = [...PLANNERS, 'driver'];
export const WATCHERS: readonly Role[] = [...PLANNERS, 'viewer'];
export const EVERYONE: readonly Role[] = ['owner', 'dispatcher', 'driver', 'parent', 'viewer'];

export const allow = (...roles: Role[]) => ({ config: { allow: roles } });
export const allowWithPhone = (...roles: Role[]) => ({
  config: { allow: roles, allowDevice: true },
});

export function orgOf(request: FastifyRequest): OrgContext {
  if (!request.org) throw new Error('This endpoint is outside the workspace guard');
  return request.org;
}
