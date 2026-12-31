import type { MapPath } from '@kitnidoor/map';
import { RIDE_KINDS, type RideKind } from '@kitnidoor/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiRequestError, shareRide, withdrawRide } from '../api.ts';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { projection } from './area.ts';
import { MapCredit } from './MapCredit.tsx';
import { MapWait } from './MapWait.tsx';
import { fewEnough, loadShared, saveShared, type SharedRide } from './rideStore.ts';
import { paddingOf, useCovered, useMap } from './useMap.ts';
import { useRecorder } from './useRecorder.ts';
import { useSun } from './useSun.ts';
import { formatLength } from './wording.ts';
import './city.css';

const RAW_COLOUR = '#e4572e';
const CLEAN_COLOUR = { light: '#00746f', dark: '#45e0d0' } as const;
/** The server learns nothing from less. */
const LEAST_M = 500;

/** Why the server did not take a ride. */
const REFUSALS: Record<string, MessageKey> = {
  ride_too_short: 'ride.tooShort',
  ride_too_fast: 'ride.tooFast',
  ride_off_road: 'ride.offRoad',
  ride_wrong_time: 'ride.wrongTime',
  too_many_requests: 'ride.tooMany',
};

export function RidePage() {
  const { t, language } = useI18n();
  const page = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const sun = useSun();
  const { recording, clean, problem, begin, finish, discard } = useRecorder();
  const [shared, setShared] = useState(loadShared);
  const [isThanked, setIsThanked] = useState(false);
  /** The map follows the bus until the reader moves it. */
  const [isFollowing, setIsFollowing] = useState(true);
  const phase =
    recording === null
      ? isThanked
        ? 'thanks'
        : 'start'
      : recording.isOver
        ? 'review'
        : 'recording';

  const { map, progress, isReady, attempt, retry } = useMap(area, {
    opened: null,
    sun,
    language,
    isSatellite: false,
    isLively: phase !== 'recording',
    onTakeOver: () => setIsFollowing(false),
  });
  useCovered(page, map, isReady, `${attempt} ${phase}`);
  useEffect(() => {
    document.title = `${t('ride.title')} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [t]);

  const fixes = recording?.fixes;
  const last = fixes?.at(-1);
  const tone = sun.isDark ? 'dark' : 'light';
  useEffect(() => {
    if (!isReady) return;
    const paths: MapPath[] = (clean?.lines ?? []).map((line, index) => ({
      id: `clean ${index}`,
      line,
      colour: CLEAN_COLOUR[tone],
      style: 'solid',
      isQuiet: false,
      isLive: true,
    }));
    if (fixes && fixes.length > 1) {
      const line = fixes.map(({ at }) => at);
      paths.push({
        id: 'raw',
        line,
        colour: RAW_COLOUR,
        style: 'dots',
        // From afar it would hide the clean line.
        isQuiet: phase === 'review',
        isLive: true,
      });
    }
    map.current?.setPaths(paths, []);
  }, [map, isReady, attempt, clean, fixes, tone, phase]);

  const isRunning = phase === 'recording';
  useEffect(() => {
    if (!isReady || !isRunning || !last) return;
    const [lng, lat] = projection.toLngLat(...last.at);
    map.current?.setSelf({ lng, lat, accuracyM: last.accuracyM });
    if (isFollowing) map.current?.flyTo({ lng, lat, distanceM: 2600 }, 900);
  }, [map, isReady, attempt, isRunning, last, isFollowing]);
  // The finished ride is shown whole.
  useEffect(() => {
    if (!isReady || phase !== 'review' || !fixes?.length) return;
    const frame = requestAnimationFrame(() =>
      map.current?.fit(
        fixes.map(({ at }) => at),
        paddingOf(page.current),
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [map, isReady, attempt, phase, fixes]);

  const keep = (rides: SharedRide[]) => {
    saveShared(rides);
    setShared(rides);
  };
  const share = useMutation({
    mutationFn: async () => {
      if (!recording || !clean) throw new Error('Nothing to share');
      const { kind, line, startedAt, waitS } = recording;
      const points = fewEnough(clean.places).map(({ at, timeS }): [number, number, number] => {
        const [lng, lat] = projection.toLngLat(...at);
        return [Number(lng.toFixed(5)), Number(lat.toFixed(5)), Math.round(timeS)];
      });
      const saved = await shareRide({ kind, line, startedAt, waitS, points });
      return { ...saved, kind, line, startedAt };
    },
    onSuccess: ({ id, deleteCode, kind, line, startedAt, lengthM }) => {
      keep([{ id, deleteCode, kind, line, startedAt, lengthM }, ...shared]);
      setIsThanked(true);
      discard();
    },
  });
  const withdraw = useMutation({
    mutationFn: async ({ id, deleteCode }: SharedRide) => {
      try {
        await withdrawRide(id, deleteCode);
      } catch (error) {
        // Already gone is what the rider wanted.
        if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
      }
      return id;
    },
    onSuccess: (id) => keep(shared.filter((ride) => ride.id !== id)),
  });
  const start: Start = (kind, line, waitS, isSimulated) => {
    share.reset();
    setIsThanked(false);
    setIsFollowing(true);
    begin(kind, line, waitS, isSimulated);
  };

  const seconds = last?.timeS ?? 0;
  const facts = (
    <dl className="city-facts">
      <div>
        <dt>{t('ride.length')}</dt>
        <dd>{formatLength(clean?.lengthM ?? 0, t)}</dd>
      </div>
      <div>
        <dt>{t('ride.time')}</dt>
        <dd>
          <Clock
            startedAt={isRunning && !recording?.isSimulated ? recording?.startedAt : undefined}
            seconds={seconds}
          />
        </dd>
      </div>
      <div>
        <dt>{t('ride.speed')}</dt>
        <dd>
          {t('ride.kmh', { n: Math.round(((clean?.lengthM ?? 0) / Math.max(1, seconds)) * 3.6) })}
        </dd>
      </div>
    </dl>
  );
  const refusal =
    share.error instanceof ApiRequestError
      ? (REFUSALS[share.error.code] ?? 'ride.failed')
      : 'ride.failed';

  return (
    <main
      ref={page}
      className="city"
      data-tone={tone}
      data-progress={progress}
      data-planning="false"
      data-phase={phase}
    >
      {/* The map is one control with its own keys, which its label explains. */}
      <div
        ref={area}
        className="city-map"
        role="application"
        aria-label={t('city.map')}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      />
      <MapWait progress={progress} onRetry={retry} />
      <div className="city-side">
        <header className="city-top" data-panel>
          <div className="city-bar city-ride-bar">
            <Link to="/dehradun" className="city-round" aria-label={t('ride.back')}>
              <Icon name="back" />
            </Link>
            <h1>{t('ride.title')}</h1>
            {recording?.isSimulated && <span className="city-badge">{t('ride.simulated')}</span>}
          </div>
        </header>
        <div className="city-sheet" data-panel>
          <div className="city-ride">
            {phase === 'start' && (
              <>
                <StartForm onStart={start} />
                {shared.length > 0 && (
                  <section>
                    <h2>{t('ride.mine', { n: shared.length })}</h2>
                    <ul className="city-mine">
                      {shared.map((ride) => (
                        <li key={ride.id}>
                          <Icon name={ride.kind} />
                          <span>
                            {ride.line || t(`ride.${ride.kind}`)}
                            <small>
                              {new Date(ride.startedAt).toLocaleDateString(`${language}-IN`, {
                                day: 'numeric',
                                month: 'short',
                              })}
                              {' · '}
                              {formatLength(ride.lengthM, t)}
                            </small>
                          </span>
                          <button
                            type="button"
                            className="city-round"
                            aria-label={t('ride.remove')}
                            disabled={withdraw.isPending}
                            onClick={() => withdraw.mutate(ride)}
                          >
                            <Icon name="trash" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {withdraw.isError && <p role="alert">{t('ride.failed')}</p>}
                  </section>
                )}
              </>
            )}
            {phase === 'recording' && (
              <>
                <p className="city-live" role="status">
                  <i aria-hidden="true" />
                  {t(problem ?? (last ? 'ride.running' : 'ride.waiting'))}
                </p>
                {facts}
                <Legend />
                <div className="city-actions">
                  <button type="button" className="city-main" onClick={finish}>
                    {t('ride.finish')}
                  </button>
                  {!isFollowing && (
                    <button type="button" onClick={() => setIsFollowing(true)}>
                      {t('ride.follow')}
                    </button>
                  )}
                </div>
                {!recording?.isSimulated && <p className="city-fine">{t('ride.keepOn')}</p>}
              </>
            )}
            {phase === 'review' && recording && (
              <>
                <h2>{t(recording.isSimulated ? 'ride.simulatedDone' : 'ride.done')}</h2>
                {facts}
                <Legend />
                {recording.isSimulated ? (
                  <p>{t('ride.simulatedHint')}</p>
                ) : (
                  <p>{t((clean?.lengthM ?? 0) < LEAST_M ? 'ride.tooShort' : 'ride.shareHint')}</p>
                )}
                {share.isError && <p role="alert">{t(refusal)}</p>}
                <div className="city-actions">
                  {!recording.isSimulated && (clean?.lengthM ?? 0) >= LEAST_M && (
                    <button
                      type="button"
                      className="city-main"
                      disabled={share.isPending}
                      onClick={() => share.mutate()}
                    >
                      <Icon name="share" />
                      {t(share.isPending ? 'ride.sharing' : 'ride.share')}
                    </button>
                  )}
                  <button type="button" onClick={discard}>
                    {t(recording.isSimulated ? 'ride.close' : 'ride.delete')}
                  </button>
                </div>
              </>
            )}
            {phase === 'thanks' && (
              <>
                <div role="status">
                  <h2>{t('ride.thanks')}</h2>
                </div>
                <p>{t('ride.thanksHint')}</p>
                <div className="city-actions">
                  <button type="button" className="city-main" onClick={() => setIsThanked(false)}>
                    {t('ride.another')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <MapCredit />
    </main>
  );
}

type Start = (kind: RideKind, line: string, waitS: number | null, isSimulated: boolean) => void;
/** People remember a wait only roughly. */
const WAITS_MIN = [1, 3, 5, 10, 15, 20, 30, 45];

function StartForm({ onStart }: { onStart: Start }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<RideKind>('bus');
  const [line, setLine] = useState('');
  const [waitMin, setWaitMin] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onStart(kind, line.trim(), waitMin === '' ? null : Number(waitMin) * 60, false);
      }}
    >
      <p>{t('ride.why')}</p>
      <div className="city-modes" role="radiogroup" aria-label={t('ride.which')}>
        {RIDE_KINDS.map((each) => (
          <label key={each}>
            <input
              type="radio"
              name="ride-kind"
              className="visually-hidden"
              checked={kind === each}
              onChange={() => setKind(each)}
            />
            <Icon name={each} />
            <span>{t(`ride.${each}`)}</span>
          </label>
        ))}
      </div>
      <label className="city-line">
        {t('ride.line')}
        <input
          type="text"
          maxLength={40}
          autoComplete="off"
          placeholder={t('ride.linePlaceholder')}
          value={line}
          onChange={(event) => setLine(event.target.value)}
        />
      </label>
      <label className="city-line">
        {t('ride.waited')}
        <select value={waitMin} onChange={(event) => setWaitMin(event.target.value)}>
          <option value="">{t('ride.waitUnknown')}</option>
          {WAITS_MIN.map((minutes) => (
            <option key={minutes} value={minutes}>
              {t('ride.waitAbout', { m: minutes })}
            </option>
          ))}
        </select>
      </label>
      <div className="city-actions">
        <button type="submit" className="city-main">
          {t('ride.start')}
        </button>
        <button type="button" onClick={() => onStart(kind, '', null, true)}>
          {t('ride.simulate')}
        </button>
      </div>
      <p className="city-fine">
        <Icon name="lock" />
        {t('ride.privacy')}
      </p>
    </form>
  );
}

function Legend() {
  const { t } = useI18n();
  return (
    <ul className="city-legend">
      <li className="city-legend-raw">{t('ride.raw')}</li>
      <li className="city-legend-clean">{t('ride.clean')}</li>
    </ul>
  );
}

/** Runs by itself while a real ride is recorded, also when GPS is silent. */
function Clock({ startedAt, seconds }: { startedAt: string | undefined; seconds: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  const whole = Math.max(0, Math.round(startedAt ? (now - Date.parse(startedAt)) / 1000 : seconds));
  const minutes = Math.floor(whole / 60);
  return <>{`${minutes}:${String(whole % 60).padStart(2, '0')}`}</>;
}
