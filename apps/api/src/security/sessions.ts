import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Database } from '../db/client.ts';
import { AppError } from '../errors.ts';
import {
  deleteSession,
  findSessionUser,
  insertSession,
  type SessionUser,
} from '../repositories/accounts.ts';
import { hashToken, newToken } from './tokens.ts';

const LIFETIME_S = 30 * 24 * 60 * 60;

export class SessionStore {
  readonly #db: Database;
  readonly #cookieName: string;
  readonly #cookie;

  constructor(db: Database, isProduction: boolean) {
    this.#db = db;
    // Browsers accept a __Host- cookie only over HTTPS and only from this exact host.
    this.#cookieName = isProduction ? '__Host-session' : 'session';
    this.#cookie = { path: '/', httpOnly: true, sameSite: 'lax', secure: isProduction } as const;
  }

  async start(reply: FastifyReply, userId: string): Promise<void> {
    const token = newToken();
    const expiresAt = new Date(Date.now() + LIFETIME_S * 1000);
    await insertSession(this.#db, { tokenHash: hashToken(token), userId, expiresAt });
    reply.setCookie(this.#cookieName, token, { ...this.#cookie, maxAge: LIFETIME_S });
  }

  async end(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const token = request.cookies[this.#cookieName];
    if (token) await deleteSession(this.#db, hashToken(token));
    reply.clearCookie(this.#cookieName, this.#cookie);
  }

  async findUser(request: FastifyRequest): Promise<SessionUser | undefined> {
    const token = request.cookies[this.#cookieName];
    return token ? findSessionUser(this.#db, hashToken(token), new Date()) : undefined;
  }

  async requireUser(request: FastifyRequest): Promise<SessionUser> {
    const user = await this.findUser(request);
    if (!user) throw new AppError(401, 'signed_out', 'Log in to continue.');
    return user;
  }
}
