import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en, type MessageKey } from './en.ts';
import { hi } from './hi.ts';

const messages = { en, hi };
export type Language = keyof typeof messages;
export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const STORAGE_KEY = 'kitnidoor.language';

interface I18n {
  language: Language;
  setLanguage: (language: Language) => void;
  t: Translate;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() =>
    localStorage.getItem(STORAGE_KEY) === 'hi' ? 'hi' : 'en',
  );

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, language);
    // Screen readers use this to choose the right voice.
    document.documentElement.lang = language;
  }, [language]);

  const t = useCallback<Translate>(
    (key, values = {}) =>
      messages[language][key].replace(/\{(\w+)\}/g, (_, name: string) =>
        String(values[name] ?? ''),
      ),
    [language],
  );

  const value = useMemo(() => ({ language, setLanguage, t }), [language, t]);
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const value = use(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}

export function formatAgo(ageS: number, t: Translate): string {
  if (ageS < 60) return t('ago.seconds', { n: Math.round(ageS) });
  if (ageS < 3600) return t('ago.minutes', { n: Math.floor(ageS / 60) });
  if (ageS < 86_400) return t('ago.hours', { n: Math.floor(ageS / 3600) });
  return t('ago.days');
}
