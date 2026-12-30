import type { PushMessage } from '@kitnidoor/shared';
import * as webPush from 'web-push';
import type { Database } from '../db/client.ts';
import { findOrCreatePushKeys } from '../repositories/alerts.ts';

const SITE = 'https://kitnidoor.onrender.com';
/** An alert that arrives later than this is no help any more. */
const KEEP_FOR_S = 5 * 60;
const TIMEOUT_MS = 10_000;

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSender {
  publicKey: () => Promise<string>;
  /** `gone` means that the browser took its permission back. */
  send: (target: PushTarget, message: PushMessage) => Promise<'sent' | 'gone'>;
}

/** Sends encrypted messages through the browsers' own push services. Free, and without an account. */
export function webPushSender(db: Database): PushSender {
  const keys = () => findOrCreatePushKeys(db, () => webPush.generateVAPIDKeys());
  return {
    publicKey: async () => (await keys()).publicKey,
    send: async ({ endpoint, p256dh, auth }, message) => {
      const { publicKey, privateKey } = await keys();
      try {
        await webPush.sendNotification(
          { endpoint, keys: { p256dh, auth } },
          JSON.stringify(message),
          {
            TTL: KEEP_FOR_S,
            urgency: 'high',
            timeout: TIMEOUT_MS,
            vapidDetails: { subject: SITE, publicKey, privateKey },
          },
        );
        return 'sent';
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) return 'gone';
        // The library's error holds the address of the browser, which must not reach the log.
        throw new Error(`A push service answered ${status ?? 'nothing'}`);
      }
    },
  };
}
