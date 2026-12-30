import type { FastifyRequest } from 'fastify';
import type { Database } from '../db/client.ts';
import { AppError } from '../errors.ts';
import { findDevice, touchDevice } from '../repositories/devices.ts';
import { hashToken } from './tokens.ts';

/** The driver's phone that sent this request, or undefined if it came from a browser. */
export async function findPhone(
  db: Database,
  request: FastifyRequest,
): Promise<{ id: string; orgId: string } | undefined> {
  const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
  if (scheme !== 'Bearer' || !token) return undefined;
  const device = await findDevice(db, hashToken(token));
  if (!device) {
    throw new AppError(401, 'phone_unlinked', 'This phone is not linked any more. Link it again.');
  }
  await touchDevice(db, device.id, new Date());
  return { id: device.userId, orgId: device.orgId };
}
