import type { MapName } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en.ts';
import type { Translate } from '../i18n/index.tsx';
import { formatDuration, formatLength, landmarkNear, wordsFor } from './wording.ts';

const t: Translate = (key, values = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
const named = (name: string, kind: MapName['kind'], x: number): MapName => ({
  name,
  nameHi: '',
  kind,
  at: [x, 0],
  angleDeg: 0,
  fame: 0,
});

describe('words for a way', () => {
  it('rounds lengths and times as people say them', () => {
    expect(formatLength(3, t)).toBe('10 m');
    expect(formatLength(347, t)).toBe('350 m');
    expect(formatLength(6840, t)).toBe('6.8 km');
    expect(formatLength(41_900, t)).toBe('42 km');
    expect(formatDuration(20, t)).toBe('1 min');
    expect(formatDuration(4300, t)).toBe('1 h 12 min');
  });
  it('points out what people know near a turn', () => {
    const names = [
      named('Bakery', 'food', 5),
      named('Clock Tower', 'sight', 30),
      named('Far', 'sight', 90),
    ];
    expect(landmarkNear(names, [0, 0])?.name).toBe('Clock Tower');
    expect(landmarkNear(names, [500, 0])).toBeNull();
  });
  it('names the road and the landmark', () => {
    const step = {
      turn: 'left' as const,
      exit: 0,
      name: 'Rajpur Road',
      nameHi: '',
      lengthM: 100,
      seconds: 10,
      at: [0, 0] as const,
    };
    expect(wordsFor(step, named('Clock Tower', 'sight', 0), 'en', t)).toEqual({
      action: 'Turn left onto Rajpur Road',
      hint: 'near Clock Tower',
    });
    expect(wordsFor({ ...step, name: '', turn: 'roundabout', exit: 2 }, null, 'en', t)).toEqual({
      action: 'At the roundabout, take exit 2',
      hint: '',
    });
  });
});
