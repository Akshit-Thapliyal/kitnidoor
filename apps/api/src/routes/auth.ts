import { loginSchema, newOrgSchema, signupSchema } from '@kitnidoor/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../db/client.ts';
import type { SessionStore } from '../security/sessions.ts';
import { addWorkspace, checkLogin, describeMe, signUp } from '../services/accounts.ts';

/** Checking a password is slow on purpose, so these are limited far below ordinary requests. */
export const strictLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

export function authRoutes(app: FastifyInstance, db: Database, sessions: SessionStore): void {
  app.get('/api/auth/me', async (request) => describeMe(db, await sessions.findUser(request)));

  app.post('/api/auth/signup', strictLimit, async (request, reply) => {
    const user = await signUp(db, signupSchema.parse(request.body));
    await sessions.start(reply, user.id);
    return reply.status(201).send(await describeMe(db, user));
  });

  app.post('/api/auth/login', strictLimit, async (request, reply) => {
    const user = await checkLogin(db, loginSchema.parse(request.body));
    await sessions.start(reply, user.id);
    return describeMe(db, user);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await sessions.end(request, reply);
    return reply.status(204).send();
  });

  app.post('/api/workspaces', strictLimit, async (request, reply) => {
    const user = await sessions.requireUser(request);
    const created = await addWorkspace(db, user.id, newOrgSchema.parse(request.body));
    return reply.status(201).send(created);
  });
}
