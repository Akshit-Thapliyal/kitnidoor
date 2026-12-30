import type { Device, DeviceCode, LinkDevice, LinkedDevice } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { deleteDevice, findDevice, insertDevice, listDevices } from '../repositories/devices.ts';
import { consumeLink, insertLink } from '../repositories/links.ts';
import { hashToken, newCode, newToken, readCode } from '../security/tokens.ts';

const CODE_LIFETIME_MS = 10 * 60 * 1000;

/** A short code to type into the driver app. It works once, for 10 minutes. */
export async function createDeviceCode(
  db: Database,
  orgId: string,
  userId: string,
): Promise<DeviceCode> {
  const code = newCode();
  const expiresAt = new Date(Date.now() + CODE_LIFETIME_MS);
  await insertLink(db, {
    purpose: 'device',
    tokenHash: hashToken(code),
    orgId,
    userId,
    expiresAt,
  });
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: expiresAt.toISOString() };
}

export function linkDevice(
  db: Database,
  { code, label }: LinkDevice,
  now: Date,
): Promise<LinkedDevice> {
  return db.transaction(async (tx) => {
    const link = await consumeLink(tx, 'device', hashToken(readCode(code)), now);
    if (!link?.orgId || !link.userId) {
      throw new AppError(410, 'code_expired', 'This code is wrong or has expired. Get a new one.');
    }
    const token = newToken();
    const tokenHash = hashToken(token);
    await insertDevice(tx, { orgId: link.orgId, userId: link.userId, tokenHash, label });
    const device = await findDevice(tx, tokenHash);
    if (!device) throw new Error('The linked phone was not saved');
    return { token, slug: device.slug };
  });
}

export async function getDevices(db: Database, orgId: string): Promise<{ devices: Device[] }> {
  const devices = await listDevices(db, orgId);
  return {
    devices: devices.map((device) => ({
      ...device,
      lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
    })),
  };
}

export async function revokeDevice(db: Database, orgId: string, id: string): Promise<void> {
  if (!(await deleteDevice(db, orgId, id))) throw notFound('This phone');
}
