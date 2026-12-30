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

/** The local hour, 0 to 23, and weekday, 1 for Monday to 7 for Sunday. */
export function localClock(at: Date, timeZone: string): { hour: number; weekday: number } {
  const wall = new Date(wallClockMs(at.getTime(), timeZone));
  return { hour: wall.getUTCHours(), weekday: wall.getUTCDay() || 7 };
}

/** Turns a local wall clock time into a real moment. */
function toMoment(wallMs: number, timeZone: string): number {
  const guess = wallMs - (wallClockMs(wallMs, timeZone) - wallMs);
  // Where clocks change for summer, the offset may differ at the guessed moment. Correct it once.
  return guess - (wallClockMs(guess, timeZone) - wallMs);
}

/** Every departure from `from` up to `to`, earliest first. */
export function departuresBetween(
  departures: readonly Departure[],
  from: Date,
  to: Date,
  timeZone: string,
): Date[] {
  const localMidnight = Math.floor(wallClockMs(from.getTime(), timeZone) / DAY_MS) * DAY_MS;
  const lastDay = wallClockMs(to.getTime(), timeZone);
  const moments: number[] = [];
  for (let date = localMidnight; date <= lastDay; date += DAY_MS) {
    const weekday = new Date(date).getUTCDay() || 7;
    for (const { weekdays, localTime } of departures) {
      if (!weekdays.includes(weekday)) continue;
      const [hours = 0, minutes = 0] = localTime.split(':').map(Number);
      const moment = toMoment(date + (hours * 60 + minutes) * 60_000, timeZone);
      if (moment >= from.getTime() && moment <= to.getTime()) moments.push(moment);
    }
  }
  return moments.sort((a, b) => a - b).map((moment) => new Date(moment));
}

/** The next time a bus leaves after `now`, or null if the route has no departures. */
export function nextDeparture(
  departures: readonly Departure[],
  now: Date,
  timeZone: string,
): Date | null {
  // A week and a day, for a service whose only bus of the week has just left.
  const end = new Date(now.getTime() + 8 * DAY_MS);
  return departuresBetween(departures, new Date(now.getTime() + 1), end, timeZone)[0] ?? null;
}

/** The date at the bus's own place, as "2026-12-31". */
export const localDate = (at: Date, timeZone: string): string =>
  new Date(wallClockMs(at.getTime(), timeZone)).toISOString().slice(0, 10);
