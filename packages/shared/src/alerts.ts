import { z } from 'zod';

/** Browsers' push services. The server calls no other address, whatever a request says. */
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

const isPushAddress = (text: string) => {
  const url = URL.parse(text);
  return (
    url?.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    PUSH_HOSTS.test(url.hostname)
  );
};
export const pushEndpointSchema = z
  .string()
  .max(1000)
  .refine(isPushAddress, 'This browser uses an unknown push service.');

const base64Url = (bytes: number) =>
  z.string().regex(new RegExp(`^[A-Za-z0-9_-]{${Math.ceil((bytes * 4) / 3)}}=*$`));

/** An alert ends by itself, so that nobody gets messages for a bus they gave up long ago. */
export const ALERT_DAYS = 30;

/** Asks for one message when it is time to leave for this stop. */
export const newAlertSchema = z.strictObject({
  stopId: z.uuid(),
  walkS: z.number().int().min(0).max(3600),
  language: z.enum(['en', 'hi']),
  subscription: z.strictObject({
    endpoint: pushEndpointSchema,
    p256dh: base64Url(65),
    auth: base64Url(16),
  }),
});
export type NewAlert = z.infer<typeof newAlertSchema>;

export const alertAddressSchema = z.strictObject({ endpoint: pushEndpointSchema });
export const pushKeySchema = z.object({ publicKey: z.string() });

/** What the service worker of the web app receives. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** A newer message with the same tag replaces the old one. */
  tag: string;
}
