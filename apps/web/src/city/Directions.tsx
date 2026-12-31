import type { MapName } from '@kitnidoor/map';
import type { NoRoute, Route, Step } from '@kitnidoor/routing';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { BestHour } from './BestHour.tsx';
import { ExampleNote } from './LinesPanel.tsx';
import type { Lines } from './useLines.ts';
import type { CityWay } from './usualTraffic.ts';
import type { MessageKey } from '../i18n/en.ts';
import { useI18n } from '../i18n/index.tsx';
import { WAYS_TO_GO, type By } from './address.ts';
import { PlaceField } from './PlaceField.tsx';
import { formatHour } from './places.ts';
import {
  formatDuration,
  formatLength,
  inLanguage,
  landmarkNear,
  slowerBy,
  wordsFor,
} from './wording.ts';

/** A start or goal of a way. */
export interface Spot {
  lng: number;
  lat: number;
  name: string;
  nameHi: string;
  /** The position of the device, which is named in the language of the reader. */
  isSelf?: boolean;
}
export type End = 'from' | 'to';
const MODE_ICONS = { car: 'car', scooter: 'scooter', foot: 'walk', transit: 'bus' } as const;

interface FormProps {
  names: readonly MapName[];
  from: Spot | null;
  to: Spot | null;
  by: By;
  /** True if the reader opened the form, and not an address that somebody shared. */
  isAsked: boolean;
  onPick: (end: End, name: MapName) => void;
  onClear: (end: End) => void;
  onSelf: (end: End) => void;
  onSwap: () => void;
  onMode: (by: By) => void;
  onClose: () => void;
}

export function DirectionsForm(props: FormProps) {
  const { names, from, to, by, isAsked, onPick, onClear, onSelf, onSwap, onMode, onClose } = props;
  const { t, language } = useI18n();
  const fields = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  const firstEmpty = useRef(from === null ? fields.from : to === null ? fields.to : null);
  useEffect(() => {
    if (!isAsked) return;
    // On a phone the keyboard would cover the map, which can be tapped just as well.
    if (matchMedia('(pointer: fine)').matches) firstEmpty.current?.current?.focus();
  }, [isAsked]);
  const wordsOf = (spot: Spot | null) =>
    spot === null ? '' : spot.isSelf ? t('way.self') : inLanguage(language, spot);
  return (
    <section className="city-form" aria-label={t('way.title')}>
      <div className="city-modes" role="radiogroup" aria-label={t('way.by')}>
        {WAYS_TO_GO.map((mode) => (
          <label key={mode}>
            <input
              type="radio"
              name="city-mode"
              className="visually-hidden"
              checked={by === mode}
              onChange={() => onMode(mode)}
            />
            <Icon name={MODE_ICONS[mode]} />
            <span>{t(`mode.${mode}`)}</span>
          </label>
        ))}
        <button type="button" aria-label={t('way.close')} onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="city-ends">
        <span className="city-ends-line" aria-hidden="true" />
        {(['from', 'to'] as const).map((end) => (
          <PlaceField
            key={end}
            label={t(`way.${end}`)}
            placeholder={t(`way.${end}Hint`)}
            names={names}
            value={wordsOf(end === 'from' ? from : to)}
            ref={fields[end]}
            onPick={(name) => {
              onPick(end, name);
              // The other end is asked for next. With both known, the answer has the stage.
              if (end === 'from' && to === null) fields.to.current?.focus();
              else if (end === 'to' && from === null) fields.from.current?.focus();
              else fields[end].current?.blur();
            }}
            onClear={() => onClear(end)}
            onSelf={() => onSelf(end)}
          />
        ))}
        <button type="button" className="city-swap" aria-label={t('way.swap')} onClick={onSwap}>
          <Icon name="swap" />
        </button>
      </div>
    </section>
  );
}

interface ResultsProps {
  names: readonly MapName[];
  isComplete: boolean;
  isLoading: boolean;
  hasFailed: boolean;
  result: CityWay[] | NoRoute | undefined;
  state: Lines;
  chosen: number;
  /** Hour of the day now, to tell when the reader arrives. */
  hour: number;
  heightsOf: (route: Route) => number[];
  onChoose: (index: number) => void;
  onStep: (step: Step) => void;
  onRetry: () => void;
}

const REASONS: Record<NoRoute, MessageKey> = {
  noRoadAtStart: 'way.noRoadAtStart',
  noRoadAtEnd: 'way.noRoadAtEnd',
  noWay: 'way.noWay',
};

export function DirectionsResults(props: ResultsProps) {
  const { names, isComplete, isLoading, hasFailed, result, state, chosen, hour } = props;
  const { heightsOf, onChoose, onStep, onRetry } = props;
  const { t, language } = useI18n();
  if (!isComplete) return <p className="city-note">{t('way.empty')}</p>;
  if (hasFailed) {
    return (
      <div className="city-note" role="alert">
        <p>{t('way.failed')}</p>
        <button type="button" className="city-main" onClick={onRetry}>
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (isLoading || result === undefined) {
    return (
      <div className="city-ghosts" role="status">
        <span className="visually-hidden">{t('way.searching')}</span>
        <i />
        <i />
      </div>
    );
  }
  if (typeof result === 'string') {
    return (
      <p className="city-note" role="alert">
        {t(REASONS[result])}
      </p>
    );
  }
  const route = result[chosen];
  const fastest = result[0]?.seconds ?? 0;
  const hasTraffic = (route?.knownShare ?? 0) > 0;
  return (
    <>
      <ExampleNote state={state} />
      <ol className="city-routes" aria-label={t('way.choices')}>
        {result.map(({ seconds, lengthM, via }, index) => (
          <li key={index}>
            <button type="button" aria-pressed={index === chosen} onClick={() => onChoose(index)}>
              <strong>{formatDuration(seconds, t)}</strong>
              <span className="city-arrive">
                {t('way.arrive', { time: formatHour(hour + seconds / 3600, language) })}
              </span>
              <span className="city-via">
                {via ? t('way.via', { road: inLanguage(language, via) }) : t('way.small')}
              </span>
              <span className="city-far">{formatLength(lengthM, t)}</span>
              {result.length > 1 && (
                <small>{index === 0 ? t('way.fastest') : slowerBy(seconds, fastest, t)}</small>
              )}
            </button>
          </li>
        ))}
      </ol>
      <p className="city-fine">{t(hasTraffic ? 'busy.included' : 'way.estimate')}</p>
      {route && (
        <RouteDetails
          key={`${chosen}-${route.seconds}`}
          route={route}
          names={names}
          heights={heightsOf(route)}
          hour={hour}
          onStep={onStep}
        />
      )}
    </>
  );
}

function RouteDetails({
  route,
  names,
  heights,
  hour,
  onStep,
}: {
  route: CityWay;
  names: readonly MapName[];
  heights: number[];
  hour: number;
  onStep: (step: Step) => void;
}) {
  const { t, language } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const isHilly = route.climbM > 60 || route.dropM > 60;
  return (
    <div className="city-details">
      {route.byHour && <BestHour byHour={route.byHour} now={hour} />}
      {isHilly && <Profile heights={heights} climbM={route.climbM} dropM={route.dropM} />}
      <button
        type="button"
        className="city-more"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {t(isOpen ? 'way.hideSteps' : 'way.steps', { n: route.steps.length })}
        <Icon name={isOpen ? 'up' : 'down'} />
      </button>
      {isOpen && (
        <ol className="city-steps">
          {route.steps.map((step, index) => {
            const { action, hint } = wordsFor(
              step,
              index === 0 ? null : landmarkNear(names, step.at),
              language,
              t,
            );
            return (
              <li key={index}>
                <button type="button" onClick={() => onStep(step)}>
                  <Icon name={TURN_ICONS[step.turn]} />
                  <span>
                    <b>{action}</b>
                    {hint && <em>{hint}</em>}
                  </span>
                  <small>{formatLength(step.lengthM, t)}</small>
                </button>
              </li>
            );
          })}
          <li className="city-arrived">
            <Icon name="pin" />
            <b>{t('way.arrived')}</b>
          </li>
        </ol>
      )}
    </div>
  );
}

const TURN_ICONS = {
  start: 'go',
  straight: 'go',
  slightLeft: 'slightLeft',
  left: 'left',
  sharpLeft: 'left',
  slightRight: 'slightRight',
  right: 'right',
  sharpRight: 'right',
  turnBack: 'turnBack',
  roundabout: 'roundabout',
} as const;

/** The hills on the way, from the same heights that the map is drawn with. */
function Profile({ heights, climbM, dropM }: { heights: number[]; climbM: number; dropM: number }) {
  const { t } = useI18n();
  if (heights.length < 2) return null;
  const [low, high] = [Math.min(...heights), Math.max(...heights)];
  const span = Math.max(60, high - low);
  const points = heights.map(
    (height, index) =>
      `${((index / (heights.length - 1)) * 300).toFixed(1)},${(52 - ((height - low) / span) * 44).toFixed(1)}`,
  );
  return (
    <figure className="city-profile">
      <svg viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0,56L${points.join('L')}L300,56Z`} />
        <polyline points={points.join(' ')} />
      </svg>
      <figcaption>
        {t('way.climb', { up: Math.round(climbM / 10) * 10, down: Math.round(dropM / 10) * 10 })}
      </figcaption>
    </figure>
  );
}
