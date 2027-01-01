import { DEMO_SCHOOL_SLUG, DEMO_SLUG } from '@kitnidoor/shared';
import { Link } from 'react-router';
import { DepartureBoard } from '../components/DepartureBoard.tsx';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';

const DOORS = [
  { who: 'ride', to: `/r/${DEMO_SLUG}` },
  { who: 'parent', to: `/r/${DEMO_SCHOOL_SLUG}` },
  { who: 'run', to: '/demo' },
  { who: 'help', to: '/dehradun/ride' },
] as const;

/** The other meaning of the name: a way in for each kind of visitor. */
export function Doors() {
  const { t } = useI18n();
  return (
    <section className="doors" aria-labelledby="doors">
      <h2 id="doors">{t('home.doors')}</h2>
      <ul>
        {DOORS.map(({ who, to }) => (
          <li key={who}>
            <Link to={to}>
              <strong>{t(`home.${who}`)}</strong>
              <span>{t(`home.${who}Text`)}</span>
              <Icon name="forward" />
            </Link>
          </li>
        ))}
      </ul>
      <p className="doors-note">{t('home.doorsNote')}</p>
      <div className="doors-own">
        <DepartureBoard />
        <p>{t('landing.fleetsText')}</p>
        <Link className="button primary" to="/signup">
          {t('home.create')}
        </Link>
      </div>
    </section>
  );
}
