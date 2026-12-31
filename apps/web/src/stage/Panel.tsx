import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import { useStage } from './stage.ts';

interface Props {
  title: string;
  /** Stands before the title, such as the sign of a route. */
  sign?: ReactNode;
  back: { to: string; label: string };
  /** The panel goes back to its top when this changes, to show what is new there. */
  topic?: string | undefined;
  children: ReactNode;
}
/** The panel of a page on the map: beside it on a computer, a sheet from below on a phone. */
export function Panel({ title, sign, back, topic, children }: Props) {
  const { t, language, setLanguage } = useI18n();
  const { isTall, setIsTall } = useStage();
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [title]);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sheet.current) sheet.current.scrollTop = 0;
  }, [topic]);
  return (
    <>
      <header className="city-top" data-panel>
        <div className="city-bar stage-bar">
          <Link to={back.to} className="city-round" aria-label={back.label}>
            <Icon name="back" />
          </Link>
          <h1>
            {sign}
            <span>{title}</span>
          </h1>
          <button
            type="button"
            className="city-round"
            lang={language === 'en' ? 'hi' : 'en'}
            aria-label={t('nav.language')}
            onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
          >
            {language === 'en' ? 'हि' : 'EN'}
          </button>
        </div>
      </header>
      <div ref={sheet} className="city-sheet stage-sheet" data-panel>
        <button
          type="button"
          className="city-handle"
          aria-label={t(isTall ? 'city.shorter' : 'city.taller')}
          aria-expanded={isTall}
          onClick={() => setIsTall(!isTall)}
        />
        {children}
      </div>
    </>
  );
}
