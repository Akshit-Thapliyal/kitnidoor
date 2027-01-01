import { useI18n } from '../i18n/index.tsx';

/** For the keyboard: past the header or the map, to the page itself. */
export function SkipLink() {
  const { t } = useI18n();
  return (
    <a className="skip-link" href="#main">
      {t('nav.skip')}
    </a>
  );
}
