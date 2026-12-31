import type { TouchedPlace } from '@kitnidoor/map/view';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { formatHour } from './places.ts';
import { inLanguage } from './wording.ts';

/** A tap this close to a named place means that place. */
export const AT_PLACE_M = 40;

interface PlaceProps {
  place: TouchedPlace;
  onTo: () => void;
  onFrom: () => void;
  onClose: () => void;
}
export function PlaceCard({ place, onTo, onFrom, onClose }: PlaceProps) {
  const { t, language } = useI18n();
  const { near, heightM, lat, lng } = place;
  const isAtIt = near !== null && near.distanceM < AT_PLACE_M;
  const name = near ? inLanguage(language, near.name) : '';
  return (
    <article className="city-place" aria-live="polite">
      <div>
        <h2>{isAtIt ? name : t('city.point')}</h2>
        <p>
          {near && isAtIt && t(`kind.${near.name.kind}`)}
          {near && !isAtIt && t('city.nearby', { m: Math.round(near.distanceM / 10) * 10, name })}
          {' · '}
          {t('city.height', { m: Math.round(heightM) })}
        </p>
        {!isAtIt && <p className="city-fine">{`${lat.toFixed(5)}, ${lng.toFixed(5)}`}</p>}
      </div>
      <button type="button" className="city-round" aria-label={t('city.close')} onClick={onClose}>
        <Icon name="close" />
      </button>
      <div className="city-actions">
        <button type="button" className="city-main" onClick={onTo}>
          <Icon name="directions" />
          {t('way.toHere')}
        </button>
        <button type="button" onClick={onFrom}>
          {t('way.fromHere')}
        </button>
      </div>
    </article>
  );
}

export type MapLook = 'map' | 'tilted' | 'satellite';
const LOOKS: { look: MapLook; key: MessageKey }[] = [
  { look: 'map', key: 'city.drawn' },
  { look: 'tilted', key: 'city.tilt' },
  { look: 'satellite', key: 'city.satellite' },
];
export function LookSwitch({ look, onLook }: { look: MapLook; onLook: (look: MapLook) => void }) {
  const { t } = useI18n();
  return (
    <div className="city-looks" role="group" aria-label={t('city.layers')}>
      {LOOKS.map(({ look: each, key }) => (
        <button key={each} type="button" aria-pressed={look === each} onClick={() => onLook(each)}>
          <i className={`city-look-${each}`} aria-hidden="true" />
          {t(key)}
        </button>
      ))}
    </div>
  );
}

interface DayProps {
  hour: number;
  isNow: boolean;
  isPlaying: boolean;
  isLively: boolean;
  onHour: (hour: number | null) => void;
  onPlay: () => void;
  onLively: () => void;
}
/** Moves the sun, and switches everything that moves by itself on or off. */
export function DayPanel(props: DayProps) {
  const { hour, isNow, isPlaying, isLively, onHour, onPlay, onLively } = props;
  const { t, language } = useI18n();
  return (
    <section id="city-day" className="city-day" aria-label={t('city.day')}>
      <div className="city-time">
        <button
          type="button"
          className="city-play"
          aria-label={t(isPlaying ? 'city.pause' : 'city.play')}
          onClick={onPlay}
        >
          <Icon name={isPlaying ? 'pause' : 'play'} />
        </button>
        <label htmlFor="city-hour">{t('city.time')}</label>
        <output htmlFor="city-hour">{formatHour(hour, language)}</output>
        <button type="button" disabled={isNow} onClick={() => onHour(null)}>
          {t('city.now')}
        </button>
        <input
          id="city-hour"
          type="range"
          min="0"
          max="24"
          step="0.25"
          value={hour}
          aria-valuetext={formatHour(hour, language)}
          onChange={(event) => onHour(Number(event.target.value))}
        />
      </div>
      <label className="city-lively">
        <input type="checkbox" role="switch" checked={isLively} onChange={onLively} />
        <span>{t('city.livelyLabel')}</span>
      </label>
    </section>
  );
}
