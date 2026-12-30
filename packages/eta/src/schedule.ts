export interface Departure {
  /** 1 is Monday and 7 is Sunday, as in ISO 8601. */
  weekdays: readonly number[];
  /** Local time as "HH:MM", 24-hour. */
  localTime: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The local wall clock at a moment, written as if it were UTC so that it can be calculated with. */
function wallClockMs(at: number, timeZone: string): number {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(
    formatter.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
  );
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = parts;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** Turns a local wall clock time into a real moment. */
function toMoment(wallMs: number, timeZone: string): number {
  const guess = wallMs - (wallClockMs(wallMs, timeZone) - wallMs);
  // Where clocks change for summer, the offset may differ at the guessed moment. Correct it once.
  return guess - (wallClockMs(guess, timeZone) - wallMs);
}

/** The next time a bus leaves after `now`, or null if the route has no departures. */
export function nextDeparture(
  departures: readonly Departure[],
  now: Date,
  timeZone: string,
): Date | null {
  const localNow = wallClockMs(now.getTime(), timeZone);
  const localMidnight = Math.floor(localNow / DAY_MS) * DAY_MS;
  let next = Infinity;
  // The same weekday next week is included, for a service whose only bus today has left.
  for (let day = 0; day <= 7; day += 1) {
    const date = localMidnight + day * DAY_MS;
    const weekday = new Date(date).getUTCDay() || 7;
    for (const { weekdays, localTime } of departures) {
      if (!weekdays.includes(weekday)) continue;
      const [hours = 0, minutes = 0] = localTime.split(':').map(Number);
      const moment = toMoment(date + (hours * 60 + minutes) * 60_000, timeZone);
      if (moment > now.getTime()) next = Math.min(next, moment);
    }
  }
  return next === Infinity ? null : new Date(next);
}
