import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import { LinesState } from './LinesPanel.tsx';
import { TimeSlider, type Clock } from './panels.tsx';
import { formatHour } from './places.ts';
import type { Lines } from './useLines.ts';

/** When the evening is busiest. Shown if there is nothing to see at the chosen hour. */
const BUSY_HOUR = 18;

interface Props {
  state: Lines;
  clock: Clock;
  /** Undefined while the roads are being coloured. */
  roads: number | undefined;
  hasFailed: boolean;
  onRetry: () => void;
  onClose: () => void;
}
/** Usual traffic at any hour, and what its colours mean. */
export function TrafficPanel({ state, clock, roads, hasFailed, onRetry, onClose }: Props) {
  const { t, language } = useI18n();
  return (
    <section className="city-lines" aria-label={t('busy.title')}>
      <header>
        <h2>{t('busy.title')}</h2>
        <button type="button" className="city-round" aria-label={t('city.close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <LinesState state={state} needs="traffic">
        <div className="city-busy">
          <TimeSlider clock={clock} />
          {hasFailed ? (
            <div role="alert">
              <p>{t('way.failed')}</p>
              <button type="button" className="city-main" onClick={onRetry}>
                {t('common.retry')}
              </button>
            </div>
          ) : roads === 0 ? (
            <div role="status">
              <p>{t('busy.none', { time: formatHour(clock.hour, language) })}</p>
              <button type="button" className="city-main" onClick={() => clock.setHour(BUSY_HOUR)}>
                {t('busy.show', { time: formatHour(BUSY_HOUR, language) })}
              </button>
            </div>
          ) : (
            <ul className="city-key">
              <li>{t('busy.clear')}</li>
              <li>{t('busy.slow')}</li>
              <li>{t('busy.verySlow')}</li>
            </ul>
          )}
        </div>
        <p className="city-fine">{t('busy.proof', { n: state.rides })}</p>
      </LinesState>
    </section>
  );
}
