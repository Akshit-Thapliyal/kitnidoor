import type { MapName, NameKind } from '@kitnidoor/map';

const MOST_RESULTS = 6;
/** Small words and spelling should not decide whether a place is found. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
/** Between equal matches, the place that more people look for comes first. */
const ORDER: NameKind[] = [
  ...([
    'city',
    'town',
    'suburb',
    'station',
    'busStation',
    'village',
    'road',
    'sight',
    'college',
  ] as const),
  ...(['hospital', 'peak', 'river', 'park', 'temple', 'school', 'hotel', 'food'] as const),
  ...(['shop', 'office', 'fuel', 'bank', 'busStop'] as const),
];

/**
 * The map reaches far into the hills, where names of the city repeat. A far village comes after a
 * road in the city that starts with the same word. A far town or peak is well known, so it does not.
 */
const CITY_M = 14_000;
const FAR_COSTS = 1.5;
const WELL_KNOWN: ReadonlySet<NameKind> = new Set([
  'city',
  'town',
  'peak',
  'station',
  'busStation',
]);
const isRemote = (name: MapName) => awayM(name) > CITY_M && !WELL_KNOWN.has(name.kind);
const awayM = ({ at }: MapName) => Math.hypot(...at);

/** Finds places in the map file itself. No search service is asked. */
export function findPlaces(names: readonly MapName[], wanted: string): MapName[] {
  const query = plain(wanted);
  if (query === '') return [];
  const best = new Map<string, { name: MapName; score: number }>();
  for (const name of names) {
    const scores = [name.name, name.nameHi].map((text) => {
      const candidate = plain(text);
      if (candidate === '') return Infinity;
      if (candidate === query) return 0;
      if (candidate.startsWith(query)) return 1;
      if (candidate.includes(` ${query}`)) return 2;
      return query.length > 2 && candidate.includes(query) ? 3 : Infinity;
    });
    let score = Math.min(...scores);
    if (score === Infinity) continue;
    score += isRemote(name) ? FAR_COSTS : 0;
    // A long road has its name in several places. One result is enough.
    const key = `${name.kind} ${plain(name.name)}`;
    const before = best.get(key);
    const isCloser = before && awayM(name) < awayM(before.name);
    if (!before || score < before.score || (score === before.score && isCloser)) {
      best.set(key, { name, score });
    }
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        a.score - b.score ||
        ORDER.indexOf(a.name.kind) - ORDER.indexOf(b.name.kind) ||
        a.name.name.length - b.name.name.length,
    )
    .slice(0, MOST_RESULTS)
    .map(({ name }) => name);
}

/** Day of the year and hour in India, whatever the clock of the device says. */
export function timeInIndia(now: Date): { dayOfYear: number; hour: number } {
  const local = new Date(now.getTime() + 5.5 * 3_600_000);
  const newYear = Date.UTC(local.getUTCFullYear(), 0, 1);
  return {
    dayOfYear: Math.floor((local.getTime() - newYear) / 86_400_000) + 1,
    hour: local.getUTCHours() + local.getUTCMinutes() / 60,
  };
}

export function formatHour(hour: number, language: 'en' | 'hi'): string {
  const minutes = Math.round(hour * 60) % 1440;
  return new Intl.DateTimeFormat(`${language}-IN`, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(minutes * 60_000);
}
