import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';

/** One picture, cut in four: the camera stands still, and only the map changes. */
const SLICES = [
  { key: 'map', to: '/dehradun#30.3246,78.0480,2600m,0,0' },
  { key: 'traffic', to: '/dehradun#30.3246,78.0480,2600m,0,0&traffic' },
  { key: 'satellite', to: '/dehradun' },
  { key: 'night', to: '/dehradun' },
] as const;

export function FourWays() {
  const { t } = useI18n();
  return (
    <section className="four" aria-labelledby="four">
      <h2 id="four">{t('home.four')}</h2>
      <ul>
        {SLICES.map(({ key, to }) => (
          <li key={key}>
            <Link to={to}>
              <img
                src={`/pictures/four/${key}.webp`}
                alt=""
                width="480"
                height="820"
                loading="lazy"
              />
              <strong>{t(`home.${key}`)}</strong>
              <span>{t(`home.${key}Text`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
