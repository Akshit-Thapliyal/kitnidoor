import { noteSpot, type MapMark, type MapName, type MapPath } from '@kitnidoor/map';
import type { TouchedPlace } from '@kitnidoor/map/view';
import type { Mode, Route, Step } from '@kitnidoor/routing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { fromHash, scaleFor, toHash } from './address.ts';
import { projection, VIEWS } from './area.ts';
import { DirectionsForm, DirectionsResults, type End, type Spot } from './Directions.tsx';
import { AT_PLACE_M, DayPanel, LookSwitch, PlaceCard, type MapLook } from './panels.tsx';
import { PlaceField } from './PlaceField.tsx';
import { MapCredit } from './MapCredit.tsx';
import { MapWait } from './MapWait.tsx';
import { paddingOf, useCovered, useMap } from './useMap.ts';
import { useSun } from './useSun.ts';
import { useRoutes } from './useRoutes.ts';
import { formatDuration } from './wording.ts';
import './city.css';

const HINT_KEY = 'kitnidoor.map-hint';
const TILTED_DEG = 62;
/** So many points of a route are enough to draw its hills. */
const PROFILE_POINTS = 90;
const PATH_COLOURS = {
  light: { chosen: '#00746f', other: '#7f9ea3' },
  dark: { chosen: '#45e0d0', other: '#5b8088' },
} as const;

interface Trip {
  from: Spot | null;
  to: Spot | null;
}

export function CityPage() {
  const { t, language, setLanguage } = useI18n();
  const page = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const needle = useRef<HTMLSpanElement>(null);
  const scaleBar = useRef<HTMLSpanElement>(null);
  const [opened] = useState(() => fromHash(window.location.hash));
  const [place, setPlace] = useState<TouchedPlace | null>(null);
  const [isFlat, setIsFlat] = useState(true);
  const [isTurned, setIsTurned] = useState(false);
  const [isSatellite, setIsSatellite] = useState(false);
  const [isLively, setIsLively] = useState(true);
  const [hasDay, setHasDay] = useState(false);
  const [hasHint, setHasHint] = useState(() => !wasHintSeen());
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [isPlanning, setIsPlanning] = useState(opened.from !== null || opened.to !== null);
  const [trip, setTrip] = useState<Trip>({ from: null, to: null });
  const [by, setBy] = useState<Mode>(opened.by ?? 'car');
  const [chosen, setChosen] = useState(0);
  const [isTall, setIsTall] = useState(false);
  const sun = useSun();
  const { isDark } = sun;

  const inMetres = (spot: Spot | null) => spot && projection.toMetres(spot.lng, spot.lat);
  const [start, goal] = useMemo(() => [inMetres(trip.from), inMetres(trip.to)], [trip]);
  const ways = useRoutes(isPlanning ? start : null, isPlanning ? goal : null, by);
  const routes = Array.isArray(ways.data) ? ways.data : null;

  useEffect(() => {
    document.title = `${t('city.title')} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [t]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  /** What a touch on the map does depends on what is open. */
  const touch = (found: TouchedPlace | null) => {
    if (!isPlanning) {
      setPlace(found);
      map.current?.setPin(found);
      return;
    }
    const end = trip.from === null ? 'from' : trip.to === null ? 'to' : null;
    if (found && end) setTrip({ ...trip, [end]: spotOf(found) });
  };
  const saveSoon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { map, progress, isReady, attempt, names, retry } = useMap(area, {
    opened: opened.view,
    sun,
    language,
    isSatellite,
    isLively,
    onTouch: touch,
    onPath: (id) => setChosen(Number(id)),
    onTakeOver: () => {
      setHasHint(false);
      rememberHint();
    },
    onCamera: ({ bearingDeg, pitchDeg }, metresPerPx) => {
      needle.current?.style.setProperty('rotate', `${-bearingDeg}deg`);
      setIsFlat(pitchDeg < 8);
      setIsTurned(Math.abs(((bearingDeg + 180) % 360) - 180) > 1);
      showScale(scaleBar.current, metresPerPx);
      saveSoon.current ??= setTimeout(() => {
        saveSoon.current = undefined;
        save();
      }, 800);
    },
  });
  useEffect(() => () => clearTimeout(saveSoon.current), []);
  useCovered(page, map, isReady, [attempt, isPlanning, place !== null, hasDay].join());

  /** Saves the view and the chosen way in the page address. */
  const saved = useRef({ isPlanning, trip, by });
  const save = useCallback(() => {
    const view = map.current?.viewPoint;
    if (!view) return;
    const { isPlanning, trip, by } = saved.current;
    const hash = toHash({
      view,
      from: isPlanning ? trip.from : null,
      to: isPlanning ? trip.to : null,
      by: isPlanning ? by : null,
    });
    // The router keeps its own state in the same history entry.
    window.history.replaceState(window.history.state, '', hash);
  }, [map]);
  useEffect(() => {
    saved.current = { isPlanning, trip, by };
    save();
  }, [isPlanning, trip, by, save]);

  // A shared address has places without names. The map knows what is there.
  useEffect(() => {
    if (!isReady || (!opened.from && !opened.to)) return;
    const named = (at: { lng: number; lat: number } | null) => {
      const found = at && map.current?.describe(at.lng, at.lat);
      return found ? spotOf(found) : null;
    };
    setTrip((now) => ({ from: now.from ?? named(opened.from), to: now.to ?? named(opened.to) }));
  }, [map, isReady, opened]);

  // Draws the choices, and flies to where all of them can be seen when they are new.
  const colours = PATH_COLOURS[isDark ? 'dark' : 'light'];
  useEffect(() => {
    if (!isReady) return;
    const paths = (routes ?? []).map((route, index): MapPath => ({
      id: String(index),
      line: route.line,
      colour: index === chosen ? colours.chosen : colours.other,
      style: by === 'foot' && index === chosen ? 'dots' : 'solid',
      isQuiet: index !== chosen,
      note: {
        text: formatDuration(route.seconds, t),
        at: noteSpot(
          route.line,
          (routes ?? []).filter((other) => other !== route).map(({ line }) => line),
        ),
      },
    }));
    const marks: MapMark[] = [];
    if (isPlanning && start)
      marks.push({ at: start, kind: 'start', colour: colours.chosen, label: '' });
    if (isPlanning && goal) marks.push({ at: goal, kind: 'end', colour: '#e4572e', label: '' });
    map.current?.setPaths(paths, marks);
  }, [map, isReady, attempt, routes, chosen, colours, by, t, isPlanning, start, goal]);
  useEffect(() => {
    if (!isReady) return;
    setChosen(0);
    if (!routes || routes.length === 0) return;
    // The panel has its new size after the next frame.
    const frame = requestAnimationFrame(() =>
      map.current?.fit(
        routes.flatMap(({ line }) => line),
        paddingOf(page.current),
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [map, isReady, routes]);

  const show = (name: MapName) => {
    const view = map.current;
    if (!view) return;
    const at = view.whereIs(name);
    const isLarge = name.kind === 'city' || name.kind === 'suburb' || name.kind === 'peak';
    view.setPin(at);
    view.flyTo({ ...at, distanceM: isLarge ? 4800 : 1300 });
    setHasHint(false);
    const described = view.describe(at.lng, at.lat);
    setPlace(described && { ...described, near: { name, distanceM: 0 } });
  };
  const closePlace = () => {
    setPlace(null);
    map.current?.setPin(null);
  };
  /** Opens the directions, with a place as start or goal. */
  const plan = (end?: End) => {
    if (end && place) setTrip({ from: null, to: null, [end]: spotOf(place) });
    closePlace();
    setIsPlanning(true);
    setHasHint(false);
  };
  const setEnd = (end: End, spot: Spot | null) => setTrip((now) => ({ ...now, [end]: spot }));

  const locate = (onFound: (at: { lng: number; lat: number }) => void) => {
    if (!('geolocation' in navigator)) return setNotice('city.noLocation');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at = { lng: coords.longitude, lat: coords.latitude };
        // The position stays in this page. It is not sent or stored.
        const isOnMap = map.current?.setSelf({ ...at, accuracyM: coords.accuracy });
        if (isOnMap) onFound(at);
        else setNotice('city.outside');
      },
      () => setNotice('city.noLocation'),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  };

  const look: MapLook = isSatellite ? 'satellite' : isFlat ? 'map' : 'tilted';
  const setLook = (wanted: MapLook) => {
    setIsSatellite(wanted === 'satellite');
    if (wanted === 'map') map.current?.flyTo({ pitchDeg: 0, bearingDeg: 0 });
    if (wanted === 'tilted') map.current?.flyTo({ pitchDeg: TILTED_DEG });
  };
  const heightsOf = useCallback(
    (route: Route) => {
      const every = Math.max(1, Math.floor(route.line.length / PROFILE_POINTS));
      return map.current?.heightsAlong(route.line.filter((_, index) => index % every === 0)) ?? [];
    },
    [map],
  );
  const goToStep = ({ at }: Step) => {
    const [lng, lat] = projection.toLngLat(...at);
    map.current?.flyTo({ lng, lat, distanceM: 700 });
  };

  return (
    <main
      ref={page}
      className="city"
      data-tone={isDark ? 'dark' : 'light'}
      data-progress={progress}
      data-planning={isPlanning}
      data-tall={isTall}
    >
      <h1 className="visually-hidden">{t('city.title')}</h1>
      {/* The map is one control with its own keys, which its label explains. */}
      <div
        ref={area}
        className="city-map"
        role="application"
        aria-label={t('city.map')}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      />

      <div className="city-side">
        <header className="city-top" data-panel>
          {isPlanning ? (
            <DirectionsForm
              names={names}
              from={trip.from}
              to={trip.to}
              by={by}
              isAsked={opened.from === null && opened.to === null}
              onPick={(end, name) => {
                const at = map.current?.whereIs(name);
                if (at) setEnd(end, { ...at, name: name.name, nameHi: name.nameHi });
              }}
              onClear={(end) => setEnd(end, null)}
              onSelf={(end) =>
                locate((at) => setEnd(end, { ...at, name: '', nameHi: '', isSelf: true }))
              }
              onSwap={() => setTrip({ from: trip.to, to: trip.from })}
              onMode={setBy}
              onClose={() => {
                setIsPlanning(false);
                setIsTall(false);
              }}
            />
          ) : (
            <div className="city-bar">
              <Link to="/" className="city-brand" aria-label={t('city.home')}>
                <img src="/icon.svg" alt="" width="34" height="34" />
              </Link>
              <PlaceField
                label={t('city.search')}
                placeholder={t('city.search')}
                names={names}
                value={place?.near && place.near.distanceM === 0 ? place.near.name.name : ''}
                onPick={show}
                onClear={closePlace}
              />
              <button
                type="button"
                className="city-go"
                aria-label={t('way.title')}
                disabled={!isReady}
                onClick={() => plan()}
              >
                <Icon name="directions" />
              </button>
            </div>
          )}
        </header>
        {isReady && (isPlanning || place) && (
          <div className="city-sheet" data-panel>
            {isPlanning ? (
              <>
                <button
                  type="button"
                  className="city-handle"
                  aria-label={t(isTall ? 'city.shorter' : 'city.taller')}
                  aria-expanded={isTall}
                  onClick={() => setIsTall(!isTall)}
                />
                <DirectionsResults
                  names={names}
                  isComplete={start !== null && goal !== null}
                  isLoading={ways.isPending}
                  hasFailed={ways.isError}
                  result={ways.data}
                  chosen={chosen}
                  hour={sun.clockHour}
                  heightsOf={heightsOf}
                  onChoose={setChosen}
                  onStep={goToStep}
                  onRetry={() => void ways.refetch()}
                />
              </>
            ) : (
              place && (
                <PlaceCard
                  place={place}
                  onTo={() => plan('to')}
                  onFrom={() => plan('from')}
                  onClose={closePlace}
                />
              )
            )}
          </div>
        )}
      </div>

      {isReady && !isPlanning && !place && (
        <nav className="city-views" data-panel aria-label={t('city.places')}>
          <Link to="/dehradun/ride" className="city-record">
            <i aria-hidden="true" />
            {t('ride.title')}
          </Link>
          {VIEWS.map(({ key, view }) => (
            <button key={key} type="button" onClick={() => map.current?.flyTo(view)}>
              {t(key)}
            </button>
          ))}
        </nav>
      )}
      <button
        type="button"
        className="city-language"
        data-panel
        lang={language === 'en' ? 'hi' : 'en'}
        aria-label={t('nav.language')}
        onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
      >
        {language === 'en' ? 'हि' : 'EN'}
      </button>

      <MapWait progress={progress} onRetry={retry} />

      {isReady && (
        <>
          <div className="city-tools" data-panel>
            {isTurned && (
              <button
                type="button"
                aria-label={t('city.north')}
                onClick={() => map.current?.flyTo({ bearingDeg: 0 })}
              >
                <span ref={needle} className="city-needle" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              aria-label={t('city.day')}
              aria-expanded={hasDay}
              aria-controls="city-day"
              onClick={() => setHasDay(!hasDay)}
            >
              <Icon name="sun" />
            </button>
            <button
              type="button"
              aria-label={t('city.locate')}
              onClick={() => locate((at) => map.current?.flyTo({ ...at, distanceM: 1200 }))}
            >
              <Icon name="locate" />
            </button>
            <button
              type="button"
              aria-label={t('city.closer')}
              onClick={() => map.current?.zoomBy(0.55)}
            >
              <Icon name="plus" />
            </button>
            <button
              type="button"
              aria-label={t('city.further')}
              onClick={() => map.current?.zoomBy(1 / 0.55)}
            >
              <Icon name="minus" />
            </button>
          </div>
          {hasDay && (
            <div className="city-day-place" data-panel>
              <DayPanel
                hour={sun.hour}
                isNow={sun.isNow}
                isPlaying={sun.isPlaying}
                isLively={isLively}
                onHour={sun.setHour}
                onPlay={sun.play}
                onLively={() => setIsLively(!isLively)}
              />
            </div>
          )}
          <div className="city-layers" data-panel>
            <LookSwitch look={look} onLook={setLook} />
          </div>
          {(notice ?? (hasHint && !place && !isPlanning)) && (
            <p className="city-hint" role="status">
              {notice ? (
                t(notice)
              ) : (
                <>
                  <span className="city-hint-mouse">{t('city.hintMouse')}</span>
                  <span className="city-hint-touch">{t('city.hintTouch')}</span>
                </>
              )}
            </p>
          )}
        </>
      )}

      <MapCredit>
        <span ref={scaleBar} className="city-scale" aria-hidden="true" />
      </MapCredit>
    </main>
  );
}

/** A touched place as a start or goal: its name, or what it is close to. */
function spotOf({ lng, lat, near }: TouchedPlace): Spot {
  const at = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  if (!near || near.distanceM > 1500) return { lng, lat, name: at, nameHi: at };
  const { name, nameHi } = near.name;
  if (near.distanceM < AT_PLACE_M) return { lng, lat, name, nameHi };
  return { lng, lat, name: `Near ${name}`, nameHi: `${nameHi || name} के पास` };
}

function wasHintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) !== null;
  } catch {
    // Storage may be switched off. Then the hint shows each time, which does no harm.
    return false;
  }
}
function rememberHint(): void {
  try {
    localStorage.setItem(HINT_KEY, 'seen');
  } catch {
    // See above.
  }
}
function showScale(bar: HTMLElement | null, metresPerPx: number): void {
  if (!bar) return;
  const { metres, px } = scaleFor(metresPerPx, 110);
  bar.style.width = `${px}px`;
  bar.textContent = metres < 1000 ? `${metres} m` : `${metres / 1000} km`;
}
