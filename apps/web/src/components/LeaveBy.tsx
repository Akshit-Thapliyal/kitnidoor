import { ALERT_DAYS, isDemo, type LiveLine } from '@kitnidoor/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { formatTime } from '../formatDeparture.ts';
import { useI18n } from '../i18n/index.tsx';
import {
  alertStop,
  alertSupport,
  turnOffAlert,
  turnOnAlert,
  type AlertAddress,
} from '../live/alerts.ts';
import { arrivalsAt } from '../live/buses.ts';
import { useNow } from '../useNow.ts';
import { Icon } from './Icon.tsx';

const WALKS_MIN = [0, 2, 5, 10, 15, 20, 30];
const WALK_KEY = 'kitnidoor.walkMin';
/** Less than this is not worth showing a time for. */
const NOW_S = 60;

interface Props {
  live: LiveLine | undefined;
  /** Seconds since the server sent `live`. */
  sinceS: number;
  stopId: string;
  timeZone: string;
  address: AlertAddress;
}

function readWalk(): number {
  const saved = Number(localStorage.getItem(WALK_KEY) ?? 5);
  return WALKS_MIN.includes(saved) ? saved : 5;
}

/** Turns the arrival into what a person has to do: leave at a certain time. */
export function LeaveBy({ live, sinceS, stopId, timeZone, address }: Props) {
  const { t, language } = useI18n();
  const now = useNow();
  const [walkMin, setWalkMin] = useState(readWalk);
  const [isOn, setIsOn] = useState(() => alertStop(address) === stopId);
  const [support, setSupport] = useState(alertSupport);
  const turnOn = useMutation({
    mutationFn: (minutes: number) =>
      turnOnAlert(address, { stopId, walkS: minutes * 60, language }),
    onSuccess: (isAllowed) => {
      setIsOn(isAllowed);
      setSupport(alertSupport());
    },
  });
  const turnOff = useMutation({
    mutationFn: () => turnOffAlert(address),
    onSuccess: () => setIsOn(false),
  });

  const canAlert = !isDemo(address.slug);

  const changeWalk = (minutes: number) => {
    setWalkMin(minutes);
    localStorage.setItem(WALK_KEY, String(minutes));
    if (isOn) turnOn.mutate(minutes);
  };

  // An old position gives no promise that is worth walking for.
  const buses = live ? arrivalsAt(live, stopId, sinceS).filter(({ isLive }) => isLive) : [];
  const walkS = walkMin * 60;
  const next = buses.find(({ etaS }) => etaS >= walkS) ?? buses[0];
  const isLearned = live?.trips.find(({ id }) => id === next?.tripId)?.basis.method === 'history';
  const inS = next ? next.leaveS - walkS : 0;
  const advice = () => {
    if (!next || inS >= NOW_S) {
      return t('leave.by', { time: formatTime(new Date(now + inS * 1000), timeZone, language) });
    }
    return t(next.etaS >= walkS ? 'leave.now' : 'leave.late');
  };

  return (
    <div className="leave">
      <label>
        {t('leave.walk')}
        <select value={walkMin} onChange={(event) => changeWalk(Number(event.target.value))}>
          {WALKS_MIN.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? t('leave.none') : t('leave.minutes', { n: minutes })}
            </option>
          ))}
        </select>
      </label>
      {next && walkMin > 0 && (
        <>
          <p className="leave-time">{advice()}</p>
          {next !== buses[0] && <p>{t('leave.skipped')}</p>}
          {/* The measured chance is only true for someone who leaves in time. */}
          {isLearned ? (
            inS >= 0 && <p className="muted">{t('leave.chance')}</p>
          ) : (
            <p className="muted">{t('leave.new')}</p>
          )}
        </>
      )}
      {canAlert && support === 'yes' && (
        <button
          type="button"
          disabled={turnOn.isPending || turnOff.isPending}
          onClick={() => (isOn ? turnOff.mutate() : turnOn.mutate(walkMin))}
        >
          <Icon name="bell" />
          {t(turnOn.isPending ? 'alert.pending' : isOn ? 'alert.off' : 'alert.on')}
        </button>
      )}
      <p className="muted" role="status">
        {!canAlert
          ? t('demo.noAlert')
          : support !== 'yes'
            ? t(`alert.${support}`)
            : isOn && t('alert.active', { days: ALERT_DAYS })}
      </p>
      {(turnOn.isError || turnOff.isError) && (
        <p className="notice notice-error" role="alert">
          {t('alert.failed')}
        </p>
      )}
    </div>
  );
}
