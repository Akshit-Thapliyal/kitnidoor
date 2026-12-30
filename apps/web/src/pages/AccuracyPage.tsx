import results from '../../../../tools/evaluate/results.json';
import { useI18n } from '../i18n/index.tsx';

const RULES = 'https://github.com/Akshit-Thapliyal/kitnidoor/blob/main/docs/eta-protocol.md';
const SOURCE = 'https://github.com/reclaimchennai/apsrtc';
const METHODS = ['A', 'T', 'B', 'C', 'D'] as const;
const { counts, methods, newRoute, ranges } = results;
/** What the app does: it borrows road speeds until a route has its own trips. */
const curve = newRoute.curve.map(({ trips, roads }) => ({ trips, errorS: roads }));

/** The numbers come from `npm run eta:evaluate`, so the page cannot claim more than was measured. */
export function AccuracyPage() {
  const { t, language } = useI18n();
  const count = (value: number) =>
    value.toLocaleString(language === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN');
  const [start] = newRoute.curve;
  const saved = start ? Math.round(100 * (1 - start.roads / start.distance)) : 0;
  return (
    <div className="page accuracy">
      <h1>{t('accuracy.title')}</h1>
      <p className="lead">{t('accuracy.lead', { n: Math.round(methods.D.all) })}</p>
      <p>
        {t('accuracy.data', {
          predictions: count(counts.predictions),
          trips: count(counts.testTrips),
        })}
      </p>
      <section>
        <h2>{t('accuracy.compare')}</h2>
        <p className="muted">{t('accuracy.compareHint')}</p>
        <dl className="bars">
          {METHODS.map((method) => (
            <div key={method} className={method === 'D' ? 'ours' : ''}>
              <dt>{t(`accuracy.${method}`)}</dt>
              <dd>
                <i
                  style={{
                    width: `calc((100% - 3.5rem) * ${methods[method].all / methods.A.all})`,
                  }}
                />
                {Math.round(methods[method].all)}
              </dd>
            </div>
          ))}
        </dl>
        <div className="table-frame">
          <table>
            <caption>{t('accuracy.ahead')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('accuracy.method')}</th>
                <th scope="col">{t('accuracy.upTo5')}</th>
                <th scope="col">{t('accuracy.upTo10')}</th>
                <th scope="col">{t('accuracy.upTo20')}</th>
              </tr>
            </thead>
            <tbody>
              {METHODS.map((method) => (
                <tr key={method}>
                  <th scope="row">{t(`accuracy.${method}`)}</th>
                  <td>{Math.round(methods[method].upTo5)}</td>
                  <td>{Math.round(methods[method].upTo10)}</td>
                  <td>{Math.round(methods[method].upTo20)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h2>{t('accuracy.new', { n: newRoute.reliableTrips })}</h2>
        <p className="muted">{t('accuracy.newHint')}</p>
        <Curve />
        <p>{t('accuracy.roads', { n: saved })}</p>
      </section>
      <section>
        <h2>{t('accuracy.leave', { n: ranges.learned.caughtPercent })}</h2>
        <p>{t('accuracy.leaveHint', { fresh: ranges.newRoute.caughtPercent })}</p>
      </section>
      <section>
        <h2>{t('accuracy.limits')}</h2>
        <ul>
          <li>{t('accuracy.limit1', { routes: counts.routes })}</li>
          <li>{t('accuracy.limit2')}</li>
          <li>{t('accuracy.limit3')}</li>
        </ul>
        <p>
          <a href={RULES}>{t('accuracy.rules')}</a>
        </p>
        <p>
          <a href={SOURCE}>{t('accuracy.source')}</a>
        </p>
      </section>
    </div>
  );
}

const WIDTH = 360;
const HEIGHT = 200;
const LEFT = 34;
const BOTTOM = 172;
const TOP = 12;
const MAX_S = 160;
const xOf = (index: number) => LEFT + 14 + (index * (WIDTH - LEFT - 32)) / (curve.length - 1);
const yOf = (seconds: number) => BOTTOM - (seconds / MAX_S) * (BOTTOM - TOP);

function Curve() {
  const { t } = useI18n();
  const limitS = 1.1 * (newRoute.curve.at(-1)?.distance ?? 0);
  const nameOf = (trips: number | null) => (trips === null ? t('accuracy.all') : String(trips));
  const describe = ({ trips, errorS }: (typeof curve)[number]) =>
    t('accuracy.point', { trips: nameOf(trips), n: Math.round(errorS) });
  return (
    <svg
      className="curve"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={curve.map(describe).join('. ')}
    >
      {[0, 50, 100, 150].map((seconds) => (
        <g key={seconds}>
          <line className="grid" x1={LEFT} x2={WIDTH} y1={yOf(seconds)} y2={yOf(seconds)} />
          <text x={LEFT - 6} y={yOf(seconds) + 4} textAnchor="end">
            {seconds}
          </text>
        </g>
      ))}
      <line className="limit" x1={LEFT} x2={WIDTH} y1={yOf(limitS)} y2={yOf(limitS)} />
      <text x={WIDTH} y={yOf(limitS) - 7} textAnchor="end">
        {t('accuracy.reliable', { n: Math.round(limitS) })}
      </text>
      <polyline points={curve.map(({ errorS }, i) => `${xOf(i)},${yOf(errorS)}`).join(' ')} />
      {curve.map((point, index) => {
        const { trips, errorS } = point;
        const isLabelled = index === 0 || trips === newRoute.reliableTrips;
        return (
          <g key={nameOf(trips)}>
            <circle cx={xOf(index)} cy={yOf(errorS)} r={5} />
            {isLabelled && (
              <text
                className="value"
                x={xOf(index) + (index === 0 ? 10 : 0)}
                y={yOf(errorS) + (index === 0 ? 0 : 20)}
                textAnchor={index === 0 ? 'start' : 'middle'}
              >
                {Math.round(errorS)}
              </text>
            )}
            <text x={xOf(index)} y={BOTTOM + 18} textAnchor="middle">
              {nameOf(trips)}
            </text>
            <circle className="hit" cx={xOf(index)} cy={yOf(errorS)} r={20}>
              <title>{describe(point)}</title>
            </circle>
          </g>
        );
      })}
    </svg>
  );
}
