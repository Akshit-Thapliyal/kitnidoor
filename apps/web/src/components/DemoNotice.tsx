import { DEMO_SCHOOL_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './Icon.tsx';

type View = 'rider' | 'parent' | 'dispatcher';
const VIEWS: [View, string][] = [
  ['rider', `/r/${DEMO_SLUG}`],
  ['parent', `/r/${DEMO_SCHOOL_SLUG}`],
  ['dispatcher', '/demo'],
];

/**
 * On every page of the demo, so that nobody takes these buses for real ones. The short form leaves
 * room on a phone for the arrival time.
 */
export function DemoNotice({ view, isShort = false }: { view: View; isShort?: boolean }) {
  const { t } = useI18n();
  const about = (
    <p>
      {view === 'parent' && `${t('demo.school')} `}
      {t('demo.about')} {t('demo.notOfficial')}{' '}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        {t('demo.credit')}
      </a>
    </p>
  );
  if (isShort) {
    return (
      <details className="demo-notice">
        <summary>{t('demo.simulated')}</summary>
        {about}
      </details>
    );
  }
  return (
    <aside className="demo-notice" aria-label={t('demo.simulated')}>
      <strong>
        <Icon name="bus" />
        {t('demo.simulated')}
      </strong>
      {about}
      <nav className="tabs" aria-label={t('demo.views')}>
        {VIEWS.map(([name, to]) => (
          <Link key={name} to={to} aria-current={name === view ? 'page' : undefined}>
            {t(`demo.${name}`)}
          </Link>
        ))}
      </nav>
    </aside>
  );
}
