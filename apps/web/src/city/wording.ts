import type { MapName, NameKind, Point } from '@kitnidoor/map';
import type { Step } from '@kitnidoor/routing';
import type { CityLine, Named } from './lines.ts';
import type { Language, Translate } from '../i18n/index.tsx';

export const inLanguage = (
  language: Language,
  { name, nameHi }: { name: string; nameHi: string },
) => (language === 'hi' && nameHi ? nameHi : name);

export function formatLength(lengthM: number, t: Translate): string {
  if (lengthM < 1000) return t('way.metres', { n: Math.max(10, Math.round(lengthM / 10) * 10) });
  return t('way.kilometres', { n: (lengthM / 1000).toFixed(lengthM < 20_000 ? 1 : 0) });
}
export function formatDuration(seconds: number, t: Translate): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return t('way.minutes', { m: minutes });
  return t('way.hours', { h: Math.floor(minutes / 60), m: minutes % 60 });
}

/** From the minutes as they are shown, so that the numbers on the page add up. */
export function slowerBy(seconds: number, fastest: number, t: Translate): string {
  const m = Math.round(seconds / 60) - Math.round(fastest / 60);
  return m > 0 ? t('way.slower', { m }) : t('way.equal');
}

/** What people really look for on the way. Many small roads of the city have no name. */
const LANDMARKS: NameKind[] = [
  ...(['station', 'busStation', 'sight', 'hospital', 'college', 'temple', 'fuel'] as const),
  ...(['park', 'hotel', 'bank', 'school', 'food', 'shop', 'office'] as const),
];
const NEAR_M = 55;

/** Something to look for at a turn, or null. The better known kind wins, then the closer place. */
export function landmarkNear(names: readonly MapName[], [x, y]: Point): MapName | null {
  let best: { name: MapName; score: number } | null = null;
  for (const name of names) {
    const awayM = Math.hypot(name.at[0] - x, name.at[1] - y);
    const rank = LANDMARKS.indexOf(name.kind);
    if (awayM > NEAR_M || rank < 0 || name.name === '') continue;
    const score = rank * 6 + awayM;
    if (!best || score < best.score) best = { name, score };
  }
  return best?.name ?? null;
}

/** One instruction in words: what to do, which road, and what to look for. */
export function wordsFor(
  step: Step,
  landmark: MapName | null,
  language: Language,
  t: Translate,
): { action: string; hint: string } {
  const road = inLanguage(language, step);
  const turn =
    step.turn === 'roundabout' ? t('turn.roundabout', { n: step.exit }) : t(`turn.${step.turn}`);
  const words = step.turn === 'start' ? 'turn.along' : 'turn.onto';
  const action = road ? t(words, { turn, road }) : turn;
  return {
    action,
    hint: landmark ? t('turn.near', { name: inLanguage(language, landmark) }) : '',
  };
}

export const stopName = (stop: Named, index: number, language: Language, t: Translate): string =>
  inLanguage(language, stop) || t('line.stop', { n: index + 1 });

/** "ISBT to Rajpur" */
export function endsOf({ stops }: CityLine, language: Language, t: Translate): string {
  return t('line.ends', {
    from: stopName(stops[0]!, 0, language, t),
    to: stopName(stops.at(-1)!, stops.length - 1, language, t),
  });
}
