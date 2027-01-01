import { Link } from 'react-router';
import discovery from '../../../../tools/evaluate/discovery.json';
import matching from '../../../../tools/evaluate/matching.json';
import results from '../../../../tools/evaluate/results.json';
import traffic from '../../../../tools/evaluate/traffic.json';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';

const matched = matching.results.find(({ everyS, errorM }) => everyS === 5 && errorM === 8)!;
const found = discovery.results.find(({ ridesPerDirection }) => ridesPerDirection === 40)!;
const learned = traffic.results.find(({ ridesPerDirection }) => ridesPerDirection === 40)!;
const percent = (share: number) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;

/** Our error beside the error of the simple way. Shorter is better in every row. */
export function Measured() {
  const { t, language } = useI18n();
  const trips = results.counts.testTrips.toLocaleString(
    language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN',
  );
  const seconds = (value: number) => t('landing.seconds', { n: Math.round(value) });
  const { B, D } = results.methods;
  const rows = [
    {
      key: 'eta',
      ours: D.all,
      simple: B.all,
      write: seconds,
      source: t('home.fromReal', { trips }),
    },
    {
      key: 'match',
      ours: matched.ours,
      simple: matched.simple,
      write: percent,
      source: t('landing.isSimulated'),
    },
    {
      key: 'slow',
      ours: learned.learned / 100,
      simple: learned.clearRoads / 100,
      write: percent,
      source: t('landing.isSimulated'),
    },
  ] as const;
  return (
    <section className="measured" aria-labelledby="measured">
      <header>
        <h2 id="measured">{t('home.measured')}</h2>
        <p>{t('home.measuredText')}</p>
      </header>
      <table>
        <thead>
          <tr>
            <th scope="col">{t('home.error')}</th>
            <th scope="col">KitniDoor</th>
            <th scope="col">{t('home.simple')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, ours, simple, write, source }) => (
            <tr key={key}>
              <th scope="row">
                {t(`home.${key}`)}
                <small>{source}</small>
              </th>
              <td>
                <strong>{write(ours)}</strong>
                <i style={{ inlineSize: `${(ours / Math.max(ours, simple)) * 100}%` }} />
              </td>
              <td>
                {write(simple)}
                <small>{t(`home.${key}Simple`)}</small>
                <i style={{ inlineSize: `${(simple / Math.max(ours, simple)) * 100}%` }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer>
        <p>{t('home.find', { found: percent(found.found), wrong: percent(found.wrong) })}</p>
        <Link to="/accuracy">
          {t('accuracy.title')}
          <Icon name="forward" />
        </Link>
      </footer>
    </section>
  );
}
