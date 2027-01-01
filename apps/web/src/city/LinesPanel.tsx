import { Link } from 'react-router';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import { KIND_COLOURS, wayBack, type CityLine, type CityStop } from './lines.ts';
import { formatHour } from './places.ts';
import type { Lines } from './useLines.ts';
import { endsOf, formatDuration, formatLength, stopName } from './wording.ts';

/** The colour of a kind by day and night, for style attributes. */
export const kindColour = (kind: CityLine['kind']) =>
  ({
    '--kind': `light-dark(${KIND_COLOURS.light[kind]}, ${KIND_COLOURS.dark[kind]})`,
  }) as CSSProperties;

export function LineSign({ line }: { line: CityLine }) {
  const { t } = useI18n();
  return (
    <span className="city-sign" style={kindColour(line.kind)}>
      <Icon name={line.kind} />
      <span className={line.sign ? '' : 'visually-hidden'}>
        {line.sign || t(`ride.${line.kind}`)}
      </span>
      {line.sign && <span className="visually-hidden">{t(`ride.${line.kind}`)}</span>}
    </span>
  );
}

/** Marks everything that comes from the invented example. */
export function ExampleNote({ state }: { state: Lines }) {
  const { t } = useI18n();
  if (!state.isExample) return null;
  return (
    <p className="city-example">
      <span className="city-badge">{t('ride.simulated')}</span>
      <span>{t('line.exampleHint')}</span>
      <button type="button" onClick={() => state.setIsExample(false)}>
        {t('line.exampleOff')}
      </button>
    </p>
  );
}

interface StateProps {
  state: Lines;
  /** Rides show the traffic of a road before they show a whole route, so either can be missing. */
  needs?: 'lines' | 'traffic';
  children: ReactNode;
}
/** What is shown instead of lines or traffic: waiting, a problem, or an empty city. */
export function LinesState({ state, needs = 'lines', children }: StateProps) {
  const { t } = useI18n();
  if (state.isError) {
    return (
      <div className="city-note" role="alert">
        <p>{t('line.failed')}</p>
        <button type="button" className="city-main" onClick={state.retry}>
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (state.isPending) {
    return (
      <div className="city-ghosts" role="status">
        <span className="visually-hidden">{t('line.loading')}</span>
        <i />
        <i />
      </div>
    );
  }
  if (needs === 'lines' ? state.lines.length === 0 : state.traffic === null) {
    return (
      <div className="city-note">
        <h2>{t(needs === 'lines' ? 'line.empty' : 'busy.empty')}</h2>
        <p>{t(needs === 'lines' ? 'line.emptyHint' : 'busy.emptyHint')}</p>
        <div className="city-actions">
          <Link to="/dehradun/ride" className="city-main">
            {t('ride.title')}
          </Link>
          <button type="button" onClick={() => state.setIsExample(true)}>
            {t('line.example')}
          </button>
        </div>
      </div>
    );
  }
  return (
    <>
      <ExampleNote state={state} />
      {children}
    </>
  );
}

interface PanelProps {
  state: Lines;
  chosen: CityLine | null;
  onChoose: (line: CityLine | null) => void;
  onStop: (stop: CityStop) => void;
  onClose: () => void;
}
/** All lines, or one line with its stops. */
export function LinesPanel({ state, chosen, onChoose, onStop, onClose }: PanelProps) {
  const { t, language } = useI18n();
  return (
    <section className="city-lines" aria-label={t('line.title')}>
      <header>
        {chosen && (
          <button
            type="button"
            className="city-round"
            aria-label={t('line.all')}
            onClick={() => onChoose(null)}
          >
            <Icon name="back" />
          </button>
        )}
        {chosen ? <LineSign line={chosen} /> : null}
        <h2>{chosen ? endsOf(chosen, language, t) : t('line.title')}</h2>
        <button type="button" className="city-round" aria-label={t('city.close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <LinesState state={state}>
        {chosen ? (
          <LineDetails
            line={chosen}
            back={wayBack(chosen, state.lines)}
            onChoose={onChoose}
            onStop={onStop}
          />
        ) : (
          <>
            <ul className="city-line-list">
              {state.lines.map((line) => (
                <li key={line.id}>
                  <button type="button" onClick={() => onChoose(line)}>
                    <LineSign line={line} />
                    <span>
                      <b>{endsOf(line, language, t)}</b>
                      <small>
                        {t('line.stops', { n: line.stops.length })}
                        {' · '}
                        {t(line.isWaitGuessed ? 'line.noWait' : 'line.wait', {
                          m: Math.max(1, Math.round(line.waitS / 60)),
                        })}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="city-fine">{t('line.proof', { n: state.rides })}</p>
          </>
        )}
      </LinesState>
    </section>
  );
}

function LineDetails({
  line,
  back,
  onChoose,
  onStop,
}: {
  line: CityLine;
  back: CityLine | null;
  onChoose: (line: CityLine) => void;
  onStop: (stop: CityStop) => void;
}) {
  const { t, language } = useI18n();
  const [first, last] = line.seenS;
  return (
    <>
      <dl className="city-facts">
        <div>
          <dt>{t('line.waitLabel')}</dt>
          <dd>{line.isWaitGuessed ? '–' : formatDuration(line.waitS, t)}</dd>
        </div>
        <div>
          <dt>{t('line.wholeWay')}</dt>
          <dd>{formatDuration(line.stops.at(-1)!.afterS, t)}</dd>
        </div>
        <div>
          <dt>{t('ride.length')}</dt>
          <dd>{formatLength(line.lengthM, t)}</dd>
        </div>
      </dl>
      <p className="city-fine">
        {t('line.seen', {
          first: formatHour(first / 3600, language),
          last: formatHour(last / 3600, language),
          n: line.rides,
        })}
      </p>
      {back && (
        <div className="city-actions">
          <button type="button" onClick={() => onChoose(back)}>
            <Icon name="swap" />
            {t('line.back')}
          </button>
        </div>
      )}
      <ol className="city-stops" style={kindColour(line.kind)}>
        {line.stops.map((stop, index) => (
          <li key={index}>
            <button type="button" onClick={() => onStop(stop)}>
              <span>{stopName(stop, index, language, t)}</span>
              <small>
                {index === 0 ? '' : t('line.after', { m: Math.round(stop.afterS / 60) })}
              </small>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
