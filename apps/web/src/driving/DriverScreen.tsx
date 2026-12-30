import type { DriverHome, Trip } from '@kitnidoor/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { fetchDriverHome, startTrip } from '../api.ts';
import { ActionError, Loading, LoadError } from '../components/QueryState.tsx';
import { RouteBadge } from '../components/RouteBadge.tsx';
import { errorText } from '../errorText.ts';
import { formatTime } from '../formatDeparture.ts';
import { formText } from '../formText.ts';
import { formatAgo, useI18n } from '../i18n/index.tsx';
import { useNow } from '../useNow.ts';
import type { LocationSource } from './location.ts';
import { useDriving } from './useDriving.ts';

/** The trip that this phone shares its location for. It goes on after a reload. */
const DRIVING_KEY = 'kitnidoor.driving';

interface Props {
  slug: string;
  source: LocationSource;
}

/** Used by the web page and by the Android app, which only have different location sources. */
export function DriverScreen({ slug, source }: Props) {
  const { t } = useI18n();
  const client = useQueryClient();
  const home = useQuery({
    queryKey: ['driver', slug],
    queryFn: () => fetchDriverHome(slug),
    // Asking again is not needed while driving, and may fail without signal.
    refetchOnWindowFocus: false,
  });
  const [drivingId, setDrivingId] = useState(() => localStorage.getItem(DRIVING_KEY));
  const [hasEnded, setHasEnded] = useState(false);

  const show = (activeTrip: Trip | null) =>
    client.setQueryData<DriverHome>(
      ['driver', slug],
      (before) => before && { ...before, activeTrip },
    );
  const drive = (trip: Trip) => {
    localStorage.setItem(DRIVING_KEY, trip.id);
    setDrivingId(trip.id);
    setHasEnded(false);
    show(trip);
  };
  const leave = () => {
    localStorage.removeItem(DRIVING_KEY);
    setDrivingId(null);
    setHasEnded(true);
    show(null);
    void home.refetch();
  };

  // A dispatcher may have ended the trip while this app was closed. Then sharing must stop here too.
  const hasNoTrip = home.data?.activeTrip === null;
  useEffect(() => {
    if (hasNoTrip) source.clean?.();
  }, [hasNoTrip, source]);

  if (home.isPending) return <Loading />;
  if (!home.data) return <LoadError error={home.error} onRetry={() => void home.refetch()} />;
  const { activeTrip, timeZone } = home.data;
  return (
    <div className="page drive">
      {activeTrip && activeTrip.id === drivingId && (
        <OnTrip slug={slug} trip={activeTrip} source={source} onEnded={leave} />
      )}
      {activeTrip && activeTrip.id !== drivingId && (
        <Elsewhere trip={activeTrip} timeZone={timeZone} onContinue={() => drive(activeTrip)} />
      )}
      {!activeTrip && (
        <>
          <h1>{t('drive.title')}</h1>
          {hasEnded && (
            <p className="notice" role="status">
              {t('drive.ended')}
            </p>
          )}
          <StartTrip slug={slug} home={home.data} onStarted={drive} />
        </>
      )}
    </div>
  );
}

interface StartProps {
  slug: string;
  home: DriverHome;
  onStarted: (trip: Trip) => void;
}

/** The departure closest to now, which is almost always the one the driver means. */
const closest = (departures: string[]) =>
  [...departures].sort(
    (a, b) => Math.abs(Date.parse(a) - Date.now()) - Math.abs(Date.parse(b) - Date.now()),
  )[0];

function StartTrip({ slug, home, onStarted }: StartProps) {
  const { t, language } = useI18n();
  const { routes, vehicles, timeZone } = home;
  const [chosenLine, setChosenLine] = useState('');
  const route = routes.find(({ lineId }) => lineId === chosenLine) ?? routes[0];
  const start = useMutation({
    mutationFn: (form: HTMLFormElement) =>
      startTrip(slug, {
        lineId: route?.lineId ?? '',
        vehicleId: formText(form, 'vehicle'),
        plannedStartAt: formText(form, 'departure') || null,
      }),
    onSuccess: onStarted,
  });
  if (!route) return <p className="notice">{t('drive.noRoutes')}</p>;
  if (vehicles.length === 0) return <p className="notice">{t('drive.noVehicles')}</p>;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    start.mutate(event.currentTarget);
  };
  return (
    <form onSubmit={submit}>
      <label>
        {t('drive.route')}
        <select value={route.lineId} onChange={(event) => setChosenLine(event.target.value)}>
          {routes.map(({ lineId, code, name }) => (
            <option key={lineId} value={lineId}>
              {code} · {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('drive.bus')}
        <select name="vehicle">
          {vehicles.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('drive.departure')}
        <select name="departure" key={route.lineId} defaultValue={closest(route.departures)}>
          {route.departures.map((at) => (
            <option key={at} value={at}>
              {formatTime(new Date(at), timeZone, language)}
            </option>
          ))}
          <option value="">{t('drive.extraTrip')}</option>
        </select>
      </label>
      <ActionError error={start.error} />
      <p>{t('drive.privacy')}</p>
      <button type="submit" className="primary big" disabled={start.isPending}>
        {t('drive.start')}
      </button>
    </form>
  );
}

function TripTitle({ trip }: { trip: Trip }) {
  return (
    <div>
      <h1 className="route-title">
        <RouteBadge code={trip.routeCode} color={trip.routeColor} />
        {trip.routeName}
      </h1>
      <p className="muted">{trip.vehicle}</p>
    </div>
  );
}

interface ElsewhereProps {
  trip: Trip;
  timeZone: string;
  onContinue: () => void;
}

/** Two phones must not send at the same time without the driver knowing. */
function Elsewhere({ trip, timeZone, onContinue }: ElsewhereProps) {
  const { t, language } = useI18n();
  const when = formatTime(new Date(trip.startedAt), timeZone, language);
  return (
    <>
      <TripTitle trip={trip} />
      <section className="status status-none">
        <h2>{t('drive.elsewhere')}</h2>
        <p>{t('drive.elsewhereHint', { when })}</p>
      </section>
      <button type="button" className="primary big" onClick={onContinue}>
        {t('drive.continue')}
      </button>
    </>
  );
}

interface OnTripProps extends Props {
  trip: Trip;
  onEnded: () => void;
}

function OnTrip({ slug, trip, source, onEnded }: OnTripProps) {
  const { t } = useI18n();
  const now = useNow();
  const [isAsking, setIsAsking] = useState(false);
  const driving = useDriving(slug, trip.id, source, onEnded);
  const { lastSentAt, waiting, isOffline, problem, isEnding } = driving;
  const isSharing = lastSentAt !== null && !isOffline;
  const title = isEnding ? 'drive.ending' : isSharing ? 'drive.sharing' : 'drive.waiting';
  return (
    <>
      <TripTitle trip={trip} />
      <section
        className={`status status-${isSharing && !isEnding ? 'live' : 'none'}`}
        role="status"
      >
        <h2>{isOffline ? t('drive.offline', { n: waiting }) : t(title)}</h2>
      </section>
      {isEnding && isOffline && <p>{t('drive.endingOffline')}</p>}
      {!isOffline && waiting > 1 && <p>{t('drive.catchingUp', { n: waiting })}</p>}
      {lastSentAt && (
        <p>{t('drive.sent', { ago: formatAgo(Math.max(0, now - lastSentAt) / 1000, t) })}</p>
      )}
      {problem && (
        <p className="notice notice-error" role="alert">
          {typeof problem === 'string' ? t(problem) : errorText(problem, t)}
        </p>
      )}
      {!isEnding && <p>{t(source.worksInBackground ? 'drive.background' : 'drive.keepOpen')}</p>}
      {!isEnding && !isAsking && (
        <button type="button" className="big" onClick={() => setIsAsking(true)}>
          {t('drive.stop')}
        </button>
      )}
      {!isEnding && isAsking && (
        <ConfirmEnd onEnd={driving.end} onCancel={() => setIsAsking(false)} />
      )}
    </>
  );
}

/** A phone on a dashboard is easily touched by mistake, so ending takes two presses. */
function ConfirmEnd({ onEnd, onCancel }: { onEnd: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const cancel = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone, so keyboard and screen reader users start here.
  useEffect(() => cancel.current?.focus(), []);
  return (
    <div className="confirm" role="group" aria-label={t('drive.confirmEnd')}>
      <p>{t('drive.confirmEnd')}</p>
      <button type="button" className="primary big" onClick={onEnd}>
        {t('drive.stop')}
      </button>
      <button type="button" className="big" ref={cancel} onClick={onCancel}>
        {t('drive.keepDriving')}
      </button>
    </div>
  );
}
