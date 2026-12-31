import { DEMO_SCHOOL_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { Link } from 'react-router';
import results from '../../../../tools/evaluate/results.json';
import { DepartureBoard } from '../components/DepartureBoard.tsx';
import { HeroMap } from '../components/HeroMap.tsx';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';

const { counts, methods, ranges } = results;
const STEPS = ['drive', 'learn', 'leave'] as const;
const STEP_ICONS = { drive: 'phone', learn: 'chart', leave: 'walk' } as const;
const PEOPLE = [
  { who: 'rider', icon: 'bus', to: `/r/${DEMO_SLUG}` },
  { who: 'parent', icon: 'lock', to: `/r/${DEMO_SCHOOL_SLUG}` },
  { who: 'dispatcher', icon: 'view', to: '/demo' },
] as const;

/** What a visitor without an account sees first. */
export function LandingPage() {
  const { t, language } = useI18n();
  const trips = counts.testTrips.toLocaleString(language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN');
  return (
    <div className="landing">
      <section className="hero">
        <HeroMap />
        <div className="hero-text">
          <h1>{t('landing.title')}</h1>
          <p className="lead">{t('home.intro')}</p>
          <div className="actions">
            <Link className="button primary" to="/demo" viewTransition>
              {t('demo.try')}
              <Icon name="forward" />
            </Link>
            <Link className="button" to="/dehradun">
              {t('landing.map')}
            </Link>
            <Link className="button" to="/signup" viewTransition>
              {t('home.create')}
            </Link>
          </div>
          <p className="hero-note">{t('landing.anywhere')}</p>
        </div>
      </section>

      <div className="landing-row">
        <DepartureBoard />
        <section className="proof" aria-labelledby="proof">
          <h2 id="proof">{t('landing.measured')}</h2>
          <dl>
            <div>
              <dd>{t('landing.seconds', { n: Math.round(methods.D.all) })}</dd>
              <dt>{t('landing.error', { trips, old: Math.round(methods.B.all) })}</dt>
            </div>
            <div>
              <dd>{ranges.learned.caughtPercent}%</dd>
              <dt>{t('landing.caught')}</dt>
            </div>
          </dl>
          <Link className="more" to="/accuracy" viewTransition>
            {t('accuracy.title')}
            <Icon name="forward" />
          </Link>
        </section>
      </div>

      <section className="landing-part" aria-labelledby="how">
        <h2 id="how">{t('landing.how')}</h2>
        <ol className="steps">
          {STEPS.map((step) => (
            <li key={step}>
              <Icon name={STEP_ICONS[step]} />
              <h3>{t(`landing.${step}`)}</h3>
              <p>{t(`landing.${step}Text`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-part" aria-labelledby="people">
        <h2 id="people">{t('landing.people')}</h2>
        <ul className="people">
          {PEOPLE.map(({ who, icon, to }) => (
            <li key={who}>
              <Link to={to} viewTransition>
                <Icon name={icon} />
                <h3>{t(`demo.${who}`)}</h3>
                <p>{t(`landing.${who}Text`)}</p>
                <span className="more">
                  {t('landing.open')}
                  <Icon name="forward" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="hint">{t('home.findBus')}</p>
      </section>
    </div>
  );
}
