import type { IncidentKind } from '@kitnidoor/eta';
import type { LiveTrip, NewAlert, PushMessage } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import {
  claimMessage,
  countOtherAlerts,
  deleteAlerts,
  listAlerts,
  listSent,
  saveAlert,
  type AlertRow,
} from '../repositories/alerts.ts';
import type { RunningTrip } from '../repositories/incidents.ts';
import { findMemberRole } from '../repositories/organizations.ts';
import { listAccess } from '../repositories/route-access.ts';
import { findByStatus, listRouteStops } from '../repositories/routes.ts';
import type { PushSender } from './push.ts';

const MAX_ROUTES_PER_BROWSER = 10;
/** Sent this much early, because the next check may only come this much later. */
const CHECK_EVERY_S = 15;
/** After "time to leave", other buses of the route stay quiet. A shuttle would send all day. */
const QUIET_MS = 3 * 60 * 60_000;
const AT_ONCE = 20;
/** Problems that change a rider's plan. A silent phone says nothing about the bus. */
const WORTH_TELLING = new Set<IncidentKind>(['late', 'stalled', 'off_route']);

export async function addAlert(
  db: Database,
  { orgId, lineId, userId }: { orgId: string; lineId: string; userId: string | null },
  { stopId, walkS, language, subscription }: NewAlert,
): Promise<void> {
  const route = await findByStatus(db, orgId, lineId, 'published');
  if (!route) throw notFound('This route');
  const stops = await listRouteStops(db, orgId, route.id);
  if (!stops.some(({ id }) => id === stopId)) throw notFound('This stop');
  if ((await countOtherAlerts(db, subscription.endpoint, lineId)) >= MAX_ROUTES_PER_BROWSER) {
    throw new AppError(409, 'too_many_alerts', 'This browser has alerts for 10 routes already.');
  }
  await saveAlert(db, { orgId, lineId, userId, stopId, walkS, language, ...subscription });
}

export async function mayRead(
  db: Database,
  { id: orgId, visibility }: RunningTrip['org'],
  lineId: string,
  userId: string | null,
): Promise<boolean> {
  if (visibility === 'public') return true;
  const role = userId && (await findMemberRole(db, orgId, userId));
  if (!role) return false;
  return role !== 'parent' || (await listAccess(db, orgId, userId)).includes(lineId);
}

const TEXTS = {
  en: {
    leave: 'Time to leave',
    leaveBody: (minutes: number) => `Your bus is about ${minutes} minutes away.`,
    now: 'Your bus is almost there.',
    problem: 'Your bus may be delayed',
    late: 'It is running late.',
    stalled: 'It has not moved for some minutes.',
    off_route: 'It has left its usual road.',
  },
  hi: {
    leave: 'निकलने का समय हो गया',
    leaveBody: (minutes: number) => `आपकी बस लगभग ${minutes} मिनट दूर है।`,
    now: 'आपकी बस बस पहुँचने वाली है।',
    problem: 'आपकी बस को देर हो सकती है',
    late: 'बस देरी से चल रही है।',
    stalled: 'बस कुछ मिनटों से रुकी हुई है।',
    off_route: 'बस अपनी आम सड़क से हट गई है।',
  },
};

type Notice = 'leave' | 'late' | 'stalled' | 'off_route';

/** A lock screen can be read by anyone nearby, so private workspaces never show which route it is. */
function writeMessage(
  alert: AlertRow,
  { org, lineId, routeCode, id }: RunningTrip,
  kind: Notice,
  etaS: number,
): PushMessage {
  const text = TEXTS[alert.language];
  const title = kind === 'leave' ? text.leave : text.problem;
  const minutes = Math.floor(etaS / 60);
  const leaveBody = minutes < 1 ? text.now : text.leaveBody(minutes);
  return {
    title: org.visibility === 'public' ? `${routeCode}: ${title}` : title,
    body: kind === 'leave' ? leaveBody : text[kind],
    url: `/r/${org.slug}/routes/${lineId}?stop=${alert.stopId}`,
    tag: id,
  };
}

/** Sends what is due for one trip: once when to leave, and once for each kind of problem. */
export async function sendAlerts(
  db: Database,
  push: PushSender,
  trip: RunningTrip,
  /** Off its road, a bus still has stops ahead, but nobody knows when it will be there. */
  { arrivals, ahead }: { arrivals: LiveTrip['arrivals']; ahead: ReadonlySet<string> },
  open: ReadonlySet<IncidentKind>,
  now: Date,
  onError: (error: unknown) => void,
): Promise<void> {
  const alerts = await listAlerts(db, trip.org.id, trip.lineId);
  const sent = await listSent(
    db,
    alerts.map(({ id }) => id),
    new Date(now.getTime() - QUIET_MS),
  );
  const problems = [...open].filter((kind) => WORTH_TELLING.has(kind)) as Notice[];

  const serve = async (alert: AlertRow) => {
    const arrival = arrivals.find(({ stopId }) => stopId === alert.stopId);
    if (!arrival && !ahead.has(alert.stopId)) return;
    const before = sent.filter(({ alertId }) => alertId === alert.id);
    // This person has left for another bus already.
    if (before.some(({ kind, tripId }) => kind === 'leave' && tripId !== trip.id)) return;
    const isDue = arrival && arrival.leaveS - alert.walkS <= CHECK_EVERY_S;
    // Someone who needs much longer than the bus would run for nothing.
    const isTooLate = arrival && arrival.etaS < alert.walkS / 2;
    const due: Notice[] = [...(isDue && !isTooLate ? (['leave'] as const) : []), ...problems];
    for (const kind of due) {
      if (before.some((message) => message.tripId === trip.id && message.kind === kind)) continue;
      if (!(await mayRead(db, trip.org, trip.lineId, alert.userId))) {
        await deleteAlerts(db, alert.endpoint, trip.lineId);
        return;
      }
      // Claimed before sending: after a crash, a missing message is better than a repeated one.
      if (!(await claimMessage(db, alert.id, trip.id, kind, now))) continue;
      if (
        (await push.send(alert, writeMessage(alert, trip, kind, arrival?.etaS ?? 0))) === 'gone'
      ) {
        await deleteAlerts(db, alert.endpoint);
        return;
      }
    }
  };
  for (let start = 0; start < alerts.length; start += AT_ONCE) {
    // One failing push service must not keep the message from everyone else.
    await Promise.all(
      alerts.slice(start, start + AT_ONCE).map((alert) => serve(alert).catch(onError)),
    );
  }
}
