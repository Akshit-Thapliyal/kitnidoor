import { DEMO_RECORDED_SLUG, DEMO_SCHOOL_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { Icon } from './Icon.tsx';

type View = 'rider' | 'parent' | 'dispatcher';

export const dispatcherPage = (slug: string) =>
  slug === DEMO_RECORDED_SLUG ? '/demo?city=recorded' : '/demo';

/**
 * On every page of the demo, so that nobody takes these buses for real ones that run now. The
 * short form leaves room on a phone for the arrival time.
 */
export function DemoNotice({ slug, view, isShort = false }: Props) {
  const { t } = useI18n();
  const isRecorded = slug === DEMO_RECORDED_SLUG;
  const kind = isRecorded ? 'recorded' : 'simulated';
  const about = (
    <p>
      {view === 'parent' && `${t('demo.school')} `}
      {t(`demo.about.${kind}`)} {t('demo.notOfficial')}{' '}
      <a
        href={isRecorded ? 'https://github.com/reclaimchennai/apsrtc' : 'https://reclaim.city'}
        target="_blank"
        rel="noreferrer"
      >
        {t(`demo.credit.${kind}`)}
      </a>
    </p>
  );
  if (isShort) {
    return (
      <details className="demo-notice">
        <summary>{t(`demo.${kind}`)}</summary>
        {about}
      </details>
    );
  }
  const city = isRecorded ? DEMO_RECORDED_SLUG : DEMO_SLUG;
  const views: [View, string][] = [
    ['rider', `/r/${city}`],
    ['parent', `/r/${DEMO_SCHOOL_SLUG}`],
    ['dispatcher', dispatcherPage(city)],
  ];
  const pageIn = (other: string) => (view === 'dispatcher' ? dispatcherPage(other) : `/r/${other}`);
  const current = (isCurrent: boolean) => (isCurrent ? ('page' as const) : undefined);
  return (
    <aside className="demo-notice" aria-label={t(`demo.${kind}`)}>
      <strong>
        <Icon name="bus" />
        {t(`demo.${kind}`)}
      </strong>
      {about}
      <div className="demo-choices">
        <nav aria-label={t('demo.views')}>
          {views.map(([name, to]) => (
            <Link key={name} to={to} aria-current={current(name === view)} viewTransition>
              {t(`demo.${name}`)}
            </Link>
          ))}
        </nav>
        <nav aria-label={t('demo.cities')}>
          <Link to={pageIn(DEMO_SLUG)} aria-current={current(!isRecorded)} viewTransition>
            {t('demo.delhi')}
          </Link>
          <Link to={pageIn(DEMO_RECORDED_SLUG)} aria-current={current(isRecorded)} viewTransition>
            {t('demo.vizag')}
          </Link>
        </nav>
      </div>
    </aside>
  );
}

interface Props {
  slug: string;
  view: View;
  isShort?: boolean;
}
