import {
  acceptInviteSchema,
  linkTokenSchema,
  linkDeviceSchema,
  resetPasswordSchema,
} from '@kitnidoor/shared';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../db/client.ts';
import type { SessionStore } from '../security/sessions.ts';
import { describeMe } from '../services/accounts.ts';
import { acceptInvite, describeLink, resetPassword } from '../services/members.ts';
import { linkDevice } from '../services/devices.ts';
import { strictLimit } from './auth.ts';

/** Tokens travel in the request body, because addresses end up in server logs. */
export function linkRoutes(app: FastifyInstance, db: Database, sessions: SessionStore): void {
  app.post('/api/links/inspect', strictLimit, (request) =>
    describeLink(db, linkTokenSchema.parse(request.body).token, new Date()),
  );

  app.post('/api/links/accept', strictLimit, async (request, reply) => {
    const { token, account } = acceptInviteSchema.parse(request.body);
    const joining = account ?? (await sessions.requireUser(request));
    const user = await acceptInvite(db, token, joining, new Date());
    if (account) await sessions.start(reply, user.id);
    return describeMe(db, user);
  });

  /** The driver app sends the code that its owner sees on the web page. */
  app.post('/api/devices/link', strictLimit, async (request, reply) =>
    reply.status(201).send(await linkDevice(db, linkDeviceSchema.parse(request.body), new Date())),
  );

  app.post('/api/links/reset', strictLimit, async (request, reply) => {
    const { token, password } = resetPasswordSchema.parse(request.body);
    await resetPassword(db, token, password, new Date());
    return reply.status(204).send();
  });
}
