import type { Language, Translate } from './i18n/index.tsx';

/** "7:30 am", by the clock where the bus runs. */
export const formatTime = (at: Date, timeZone: string, language: Language): string =>
  new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(at);

/** "7:30 am", "tomorrow 7:30 am" or "Monday 7:30 am", by the clock where the bus runs. */
export function formatDeparture(
  at: Date,
  now: Date,
  timeZone: string,
  language: Language,
  t: Translate,
): { text: string; isToday: boolean } {
  const locale = language === 'hi' ? 'hi-IN' : 'en-IN';
  const time = formatTime(at, timeZone, language);
  const dateOf = (moment: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(moment);
  const days = Math.round((Date.parse(dateOf(at)) - Date.parse(dateOf(now))) / 86_400_000);
  if (days === 0) return { text: time, isToday: true };
  const day =
    days === 1
      ? t('departure.tomorrow')
      : new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long' }).format(at);
  return { text: `${day} ${time}`, isToday: false };
}
