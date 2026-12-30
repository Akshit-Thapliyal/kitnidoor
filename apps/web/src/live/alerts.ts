import { ALERT_DAYS } from '@kitnidoor/shared';
import { deleteAlert, fetchPushKey, saveAlert } from '../api.ts';

export type AlertSupport = 'yes' | 'blocked' | 'iphone' | 'unsupported';

export function alertSupport(): AlertSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return Notification.permission === 'denied' ? 'blocked' : 'yes';
  }
  // Safari on an iPhone has push messages only for pages on the Home Screen.
  return /iPhone|iPad/.test(navigator.userAgent) ? 'iphone' : 'unsupported';
}

export interface AlertAddress {
  slug: string;
  lineId: string;
}
const storageKey = ({ lineId }: AlertAddress) => `kitnidoor.alert.${lineId}`;

/** The stop that this browser has an alert for on this route. */
export function alertStop(address: AlertAddress): string | null {
  const [stopId, endsAt] = localStorage.getItem(storageKey(address))?.split(' ') ?? [];
  return stopId && Number(endsAt) > Date.now() ? stopId : null;
}

/** Returns false if the person did not allow notifications. */
export async function turnOnAlert(
  address: AlertAddress,
  alert: { stopId: string; walkS: number; language: 'en' | 'hi' },
): Promise<boolean> {
  // Asked first, because browsers allow the question only right after a press.
  if ((await Notification.requestPermission()) !== 'granted') return false;
  const { publicKey } = await fetchPushKey();
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const subscription =
    (await pushManager.getSubscription()) ??
    (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
  const { endpoint, keys = {} } = subscription.toJSON();
  await saveAlert(address.slug, address.lineId, {
    ...alert,
    subscription: { endpoint: endpoint ?? '', p256dh: keys.p256dh ?? '', auth: keys.auth ?? '' },
  });
  const endsAt = Date.now() + ALERT_DAYS * 86_400_000;
  localStorage.setItem(storageKey(address), `${alert.stopId} ${endsAt}`);
  return true;
}

export async function turnOffAlert(address: AlertAddress): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) await deleteAlert(address.slug, address.lineId, subscription.endpoint);
  localStorage.removeItem(storageKey(address));
}
