import { DEMO_SCHOOL_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';

const VIEWS = [
  { to: `/r/${DEMO_SLUG}`, view: 'rider' },
  { to: `/r/${DEMO_SCHOOL_SLUG}`, view: 'parent' },
  { to: '/demo', view: 'dispatcher' },
] as const;

/**
 * On every page of the demo, so that nobody takes the replay for buses that run now. The short
 * form leaves room on a phone for the arrival time.
 */
export function DemoNotice({ slug, isShort = false }: { slug: string | null; isShort?: boolean }) {
  const { t } = useI18n();
  const current = slug === null ? '/demo' : `/r/${slug}`;
  const about = (
    <p>
      {slug === DEMO_SCHOOL_SLUG && `${t('demo.school')} `}
      {t('demo.about')} {t('demo.notOfficial')}{' '}
      <a href="https://github.com/reclaimchennai/apsrtc" target="_blank" rel="noreferrer">
        {t('demo.credit')}
      </a>
    </p>
  );
  if (isShort) {
    return (
      <details className="demo-notice">
        <summary>{t('demo.replay')}</summary>
        {about}
      </details>
    );
  }
  return (
    <aside className="demo-notice" aria-label={t('demo.replay')}>
      <strong>{t('demo.replay')}</strong>
      {about}
      <nav aria-label={t('demo.views')}>
        {VIEWS.map(({ to, view }) => (
          <Link
            key={view}
            to={to}
            aria-current={to === current ? 'page' : undefined}
            viewTransition
          >
            {t(`demo.${view}`)}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
