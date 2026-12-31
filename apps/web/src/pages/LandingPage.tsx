import { DEMO_SCHOOL_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import discovery from '../../../../tools/evaluate/discovery.json';
import matching from '../../../../tools/evaluate/matching.json';
import results from '../../../../tools/evaluate/results.json';
import traffic from '../../../../tools/evaluate/traffic.json';
import { DepartureBoard } from '../components/DepartureBoard.tsx';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import { FoundNetwork } from './FoundNetwork.tsx';
import './landing.css';

const HeroCity = lazy(() =>
  import('./HeroCity.tsx').then(({ HeroCity }) => ({ default: HeroCity })),
);

const CODE = 'https://github.com/Akshit-Thapliyal/kitnidoor';
/** Pictures of the app itself. The two with buses show the invented example, and say so. */
const PICTURES = [
  { key: 'does3d', file: 'hills', to: '/dehradun', isExample: false },
  { key: 'doesWay', file: 'way', to: '/dehradun', isExample: false },
  { key: 'doesLines', file: 'lines', to: '/dehradun#lines', isExample: true },
  { key: 'doesTraffic', file: 'traffic', to: '/dehradun#traffic', isExample: true },
] as const;
const PEOPLE = [
  { who: 'rider', icon: 'bus', to: `/r/${DEMO_SLUG}` },
  { who: 'parent', icon: 'lock', to: `/r/${DEMO_SCHOOL_SLUG}` },
  { who: 'dispatcher', icon: 'view', to: '/demo' },
] as const;

const percent = (share: number) => Math.round(share * 100);
const matched = matching.results.find(({ everyS, errorM }) => everyS === 5 && errorM === 8)!;
const found = discovery.results.find(({ ridesPerDirection }) => ridesPerDirection === 40)!;
const learned = traffic.results.find(({ ridesPerDirection }) => ridesPerDirection === 40)!;

/** What a visitor without an account sees first. */
export function LandingPage() {
  const { t, language } = useI18n();
  const trips = results.counts.testTrips.toLocaleString(
    language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN',
  );
  const numbers = [
    {
      value: `${(matched.ours * 100).toFixed(1)}%`,
      text: t('landing.nMatch', { old: percent(matched.simple) }),
      isReal: false,
    },
    {
      value: `${percent(found.found)}%`,
      text: t('landing.nFind', { wrong: percent(found.wrong) }),
      isReal: false,
    },
    {
      value: `${percent(1 - learned.learned / learned.clearRoads)}%`,
      text: t('landing.nTraffic'),
      isReal: false,
    },
    {
      value: t('landing.seconds', { n: Math.round(results.methods.D.all) }),
      text: t('landing.nEta', { trips, old: Math.round(results.methods.B.all) }),
      isReal: true,
    },
  ];
  return (
    <div className="landing">
      <section className="hero">
        <Suspense fallback={null}>
          <HeroCity />
        </Suspense>
        <div className="hero-text">
          <h1>{t('landing.title')}</h1>
          <p className="lead">{t('landing.lead')}</p>
          <div className="actions">
            <Link className="button primary" to="/dehradun">
              {t('landing.map')}
              <Icon name="forward" />
            </Link>
            <Link className="button hero-second" to="/demo">
              {t('demo.try')}
            </Link>
          </div>
          <p className="hero-note">{t('landing.drawn')}</p>
        </div>
      </section>

      <section className="landing-part" aria-labelledby="does">
        <h2 id="does">{t('landing.does')}</h2>
        <ul className="pictures">
          {PICTURES.map(({ key, file, to, isExample }) => (
            <li key={key}>
              <Link to={to}>
                <img
                  src={`/pictures/${file}.webp`}
                  alt=""
                  width="1200"
                  height="750"
                  loading="lazy"
                />
                {isExample && <small>{t('landing.example')}</small>}
                <h3>{t(`landing.${key}`)}</h3>
                <p>{t(`landing.${key}Text`)}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="landing-band" aria-labelledby="found">
        <div>
          <h2 id="found">{t('landing.found')}</h2>
          <p className="lead">{t('landing.foundLead')}</p>
          <FoundNetwork />
          <Link className="button primary" to="/dehradun/ride">
            {t('landing.share')}
            <Icon name="forward" />
          </Link>
        </div>
      </section>

      <section className="landing-part" aria-labelledby="measured">
        <h2 id="measured">{t('landing.measured')}</h2>
        <p className="lead">{t('landing.measuredLead')}</p>
        <dl className="numbers">
          {numbers.map(({ value, text, isReal }) => (
            <div key={text}>
              <dd>{value}</dd>
              <dt>
                <span className="muted">
                  {t(isReal ? 'landing.isReal' : 'landing.isSimulated')}
                </span>
                {text}
              </dt>
            </div>
          ))}
        </dl>
        <Link className="more" to="/accuracy">
          {t('accuracy.title')}
          <Icon name="forward" />
        </Link>
      </section>

      <section className="landing-part" aria-labelledby="fleets">
        <h2 id="fleets">{t('landing.fleets')}</h2>
        <p className="lead">{t('landing.fleetsText')}</p>
        <div className="fleets">
          <DepartureBoard />
          <ul className="people">
            {PEOPLE.map(({ who, icon, to }) => (
              <li key={who}>
                <Link to={to}>
                  <Icon name={icon} />
                  <span>
                    <strong>{t(`demo.${who}`)}</strong>
                    {t(`landing.${who}Text`)}
                  </span>
                  <Icon name="next" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="actions">
          <Link className="button primary" to="/signup">
            {t('home.create')}
          </Link>
          <p className="muted">{t('home.findBus')}</p>
        </div>
      </section>

      <footer className="landing-foot">
        <p>{t('landing.made')}</p>
        <p>
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
          <a href={CODE}>{t('landing.code')}</a>
        </p>
      </footer>
    </div>
  );
}
