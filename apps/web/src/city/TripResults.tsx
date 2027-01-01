import type { Point } from '@kitnidoor/map';
import { Fragment } from 'react';
import { Icon } from '../components/Icon.tsx';
import { useI18n } from '../i18n/index.tsx';
import type { CityLine } from './lines.ts';
import { kindColour, LineSign, LinesState } from './LinesPanel.tsx';
import { formatHour } from './places.ts';
import type { CityTrip, TripLeg } from './router.worker.ts';
import type { Lines } from './useLines.ts';
import { formatDuration, formatLength, stopName } from './wording.ts';

/** Walks shorter than this are only the way across the road. */
const LEAST_WALK_M = 25;

interface Props {
  state: Lines;
  isComplete: boolean;
  trips: CityTrip[] | undefined;
  hasFailed: boolean;
  chosen: number;
  /** Seconds since midnight. */
  nowS: number;
  onChoose: (index: number) => void;
  onSpot: (at: Point) => void;
  onRetry: () => void;
}
/** The quickest ways to arrive by walking, bus and Vikram. */
export function TripResults(props: Props) {
  const { state, isComplete, trips, hasFailed, chosen, nowS, onChoose, onSpot, onRetry } = props;
  const { t } = useI18n();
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
  const trip = trips?.[chosen];
  return (
    <LinesState state={state}>
      {!isComplete ? (
        <p className="city-note">{t('way.empty')}</p>
      ) : trips === undefined ? (
        <div className="city-ghosts" role="status">
          <span className="visually-hidden">{t('way.searching')}</span>
          <i />
          <i />
        </div>
      ) : trips.length === 0 ? (
        <p className="city-note" role="status">
          {t('trip.none')}
        </p>
      ) : (
        <>
          <ol className="city-routes" aria-label={t('way.choices')}>
            {trips.map((each, index) => (
              <TripChoice
                key={index}
                trip={each}
                lines={state.lines}
                isChosen={index === chosen}
                isLater={each.departS > nowS + 1800}
                onChoose={() => onChoose(index)}
              />
            ))}
          </ol>
          <p className="city-fine">{t('trip.estimate')}</p>
          {trip && <TripSteps trip={trip} lines={state.lines} onSpot={onSpot} />}
        </>
      )}
    </LinesState>
  );
}

const isWorthSaying = (leg: TripLeg) => leg.kind === 'ride' || leg.lengthM >= LEAST_WALK_M;

function TripChoice({
  trip,
  lines,
  isChosen,
  isLater,
  onChoose,
}: {
  trip: CityTrip;
  lines: readonly CityLine[];
  isChosen: boolean;
  isLater: boolean;
  onChoose: () => void;
}) {
  const { t, language } = useI18n();
  const { legs, departS, arriveS } = trip;
  return (
    <li>
      <button type="button" aria-pressed={isChosen} onClick={onChoose}>
        <strong>{formatDuration(arriveS - departS, t)}</strong>
        <span className="city-arrive">
          {t('way.arrive', { time: formatHour((arriveS / 3600) % 24, language) })}
        </span>
        <span className="city-chain">
          {legs.filter(isWorthSaying).map((leg, index) => (
            <Fragment key={index}>
              {index > 0 && <Icon name="next" />}
              {leg.kind === 'ride' ? (
                <LineSign line={lines[leg.route]!} />
              ) : (
                <span className="city-walk">
                  <Icon name="walk" />
                  <span className="visually-hidden">{t('mode.foot')} </span>
                  {formatDuration(leg.seconds, t)}
                </span>
              )}
            </Fragment>
          ))}
        </span>
        <small>
          {isLater
            ? t('trip.later', { time: formatHour((departS / 3600) % 24, language) })
            : t('trip.now')}
        </small>
      </button>
    </li>
  );
}

function TripSteps({
  trip,
  lines,
  onSpot,
}: {
  trip: CityTrip;
  lines: readonly CityLine[];
  onSpot: (at: Point) => void;
}) {
  const { t, language } = useI18n();
  const steps = trip.legs.filter(isWorthSaying);
  return (
    <ol className="city-trip">
      {steps.map((leg, index) => {
        if (leg.kind === 'walk') {
          const next = steps.slice(index + 1).find((step) => step.kind === 'ride');
          const line = next && lines[next.route];
          return (
            <li key={index} className="city-trip-walk">
              <button type="button" onClick={() => onSpot(leg.from)}>
                <b>
                  {line
                    ? t('trip.walkTo', {
                        stop: stopName(line.stops[next.board]!, next.board, language, t),
                      })
                    : t('trip.walkEnd')}
                </b>
                <em>
                  {formatDuration(leg.seconds, t)}
                  {' · '}
                  {formatLength(leg.lengthM, t)}
                </em>
              </button>
            </li>
          );
        }
        const line = lines[leg.route]!;
        const [board, alight] = [line.stops[leg.board]!, line.stops[leg.alight]!];
        const end = line.stops.length - 1;
        return (
          <li key={index} style={kindColour(line.kind)}>
            <button type="button" onClick={() => onSpot(board.at)}>
              <LineSign line={line} />
              <b>{t('trip.towards', { end: stopName(line.stops[end]!, end, language, t) })}</b>
              <em>
                {t(line.isWaitGuessed ? 'trip.waitGuess' : 'trip.wait', {
                  m: Math.max(1, Math.round(leg.waitS / 60)),
                })}
              </em>
              <em>
                {t('trip.ride', {
                  n: leg.alight - leg.board,
                  time: formatDuration(leg.seconds, t),
                })}
              </em>
              <b>{t('trip.getOff', { stop: stopName(alight, leg.alight, language, t) })}</b>
            </button>
          </li>
        );
      })}
      <li className="city-trip-end">
        <b>{t('way.arrived')}</b>
      </li>
    </ol>
  );
}
