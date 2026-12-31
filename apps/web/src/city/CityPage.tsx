import {
  noteSpot,
  sunDirection,
  type MapMark,
  type MapName,
  type MapPath,
  type Padding,
} from '@kitnidoor/map';
import { MapView, type TouchedPlace, type ViewPoint } from '@kitnidoor/map/view';
import type { Mode, Route, Step } from '@kitnidoor/routing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { fromHash, scaleFor, toHash } from './address.ts';
import { CENTER, OPENING, projection, urlOf, VIEWS } from './area.ts';
import { DirectionsForm, DirectionsResults, type End, type Spot } from './Directions.tsx';
import { AT_PLACE_M, DayPanel, LookSwitch, PlaceCard, type MapLook } from './panels.tsx';
import { PlaceField } from './PlaceField.tsx';
import { timeInIndia } from './places.ts';
import { useRoutes } from './useRoutes.ts';
import { formatDuration } from './wording.ts';
import './city.css';

/** Shapes of names are needed in both alphabets before the first name is written. */
const FONTS = [
  ['600 14px Mukta', 'Rajpur'],
  ['800 22px Mukta', 'Rajpur'],
  ['600 14px Mukta', 'राजपुर'],
  ['800 22px Mukta', 'राजपुर'],
] as const;
const FONT_WAIT_MS = 1500;

/** The sun this far below the horizon, as the height of its direction. */
const DARK_BELOW = -0.06;
const HINT_KEY = 'kitnidoor.map-hint';
/** A day passes in this time while the sun is playing. */
const DAY_MS = 48_000;
/** More resets of the graphics card than this in a row, and starting again does not help. */
const MOST_RESETS = 3;
const TILTED_DEG = 62;
/** So many points of a route are enough to draw its hills. */
const PROFILE_POINTS = 90;
const PATH_COLOURS = {
  light: { chosen: '#00746f', other: '#7f9ea3' },
  dark: { chosen: '#45e0d0', other: '#5b8088' },
} as const;

type Progress = 'loading' | 'ready' | 'failed';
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
  const map = useRef<MapView | null>(null);
  const [opened] = useState(() => fromHash(window.location.hash));
  const [progress, setProgress] = useState<Progress>('loading');
  const [attempt, setAttempt] = useState(0);
  const [names, setNames] = useState<MapName[]>([]);
  const [place, setPlace] = useState<TouchedPlace | null>(null);
  const [isFlat, setIsFlat] = useState(true);
  const [isTurned, setIsTurned] = useState(false);
  const [isSatellite, setIsSatellite] = useState(false);
  const [isLively, setIsLively] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasDay, setHasDay] = useState(false);
  const [hasHint, setHasHint] = useState(() => !wasHintSeen());
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [isPlanning, setIsPlanning] = useState(opened.from !== null || opened.to !== null);
  const [trip, setTrip] = useState<Trip>({ from: null, to: null });
  const [by, setBy] = useState<Mode>(opened.by ?? 'car');
  const [chosen, setChosen] = useState(0);
  const [isTall, setIsTall] = useState(false);
  /** The view to come back to after the graphics card was reset. */
  const resume = useRef<ViewPoint | null>(opened.view);
  const resets = useRef(0);
  /** Null follows the clock. */
  const [chosenHour, setChosenHour] = useState<number | null>(null);
  const [clock, setClock] = useState(() => timeInIndia(new Date()));
  const hour = chosenHour ?? clock.hour;
  const { dayOfYear } = clock;
  // The interface follows the sun as the map does.
  const isDark = sunDirection(dayOfYear, hour, CENTER.lng, CENTER.lat)[2] < DARK_BELOW;
  const isReady = progress === 'ready';

  const inMetres = (spot: Spot | null) => spot && projection.toMetres(spot.lng, spot.lat);
  const [start, goal] = useMemo(() => [inMetres(trip.from), inMetres(trip.to)], [trip]);
  const ways = useRoutes(isPlanning ? start : null, isPlanning ? goal : null, by);
  const routes = Array.isArray(ways.data) ? ways.data : null;

  useEffect(() => {
    const timer = setInterval(() => setClock(timeInIndia(new Date())), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    document.title = `${t('city.title')} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [t]);
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(
      () => setChosenHour((now) => ((now ?? 12) + (24 * 50) / DAY_MS) % 24),
      50,
    );
    return () => clearInterval(timer);
  }, [isPlaying]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const first = useRef({ time: { dayOfYear, hour }, language });
  useEffect(() => {
    first.current = { time: { dayOfYear, hour }, language };
    map.current?.setTime({ dayOfYear, hour });
    map.current?.setLanguage(language);
  }, [dayOfYear, hour, language]);
  const wishes = useRef({ isSatellite, isLively });
  useEffect(() => {
    wishes.current = { isSatellite, isLively };
    map.current?.setSatellite(isSatellite);
    map.current?.setLively(isLively);
  }, [isSatellite, isLively]);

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
  }, []);
  useEffect(() => {
    saved.current = { isPlanning, trip, by };
    save();
  }, [isPlanning, trip, by, save]);

  /** What a touch on the map does depends on what is open. */
  const touched = useRef<(place: TouchedPlace | null) => void>(() => undefined);
  const chosePath = useRef<(id: string) => void>(() => undefined);
  useEffect(() => {
    touched.current = (found) => {
      if (!isPlanning) {
        setPlace(found);
        map.current?.setPin(found);
        return;
      }
      const end = trip.from === null ? 'from' : trip.to === null ? 'to' : null;
      if (found && end) setTrip({ ...trip, [end]: spotOf(found) });
    };
    chosePath.current = (id) => setChosen(Number(id));
  }, [isPlanning, trip]);

  useEffect(() => {
    const box = area.current;
    let isGone = false;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const onCalm = () => map.current?.setCalm(calm.matches);
    calm.addEventListener('change', onCalm);
    const fonts = Promise.all(FONTS.map(([font, text]) => document.fonts.load(font, text)));
    const patience = new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS));
    void Promise.race([fonts, patience])
      .catch(() => undefined)
      .then(() => {
        if (isGone || !box) return;
        const known = resume.current;
        try {
          map.current = new MapView(box, {
            center: CENTER,
            urlOf,
            from: known ?? { ...OPENING, distanceM: OPENING.distanceM * 2.4 },
            to: known ?? OPENING,
            isOrbiting: false,
            ...first.current,
            isCalm: calm.matches,
            onReady: (found) => {
              setNames(found);
              setProgress('ready');
              map.current?.setSatellite(wishes.current.isSatellite);
              map.current?.setLively(wishes.current.isLively);
            },
            onComplete: () => {
              resets.current = 0;
              box.setAttribute('data-complete', 'true');
            },
            onProblem: (message) => {
              console.error(message);
              setProgress('failed');
            },
            onLost: () => {
              resume.current = map.current?.viewPoint ?? resume.current;
              resets.current++;
              if (resets.current > MOST_RESETS) setProgress('failed');
              else {
                setProgress('loading');
                setAttempt((count) => count + 1);
              }
            },
            onTakeOver: () => {
              setHasHint(false);
              rememberHint();
            },
            onCamera: ({ bearingDeg, pitchDeg }, metresPerPx) => {
              needle.current?.style.setProperty('rotate', `${-bearingDeg}deg`);
              setIsFlat(pitchDeg < 8);
              setIsTurned(Math.abs(((bearingDeg + 180) % 360) - 180) > 1);
              showScale(scaleBar.current, metresPerPx);
              saveTimer ??= setTimeout(() => {
                saveTimer = undefined;
                save();
              }, 800);
            },
            onTouch: (found) => touched.current(found),
            onPath: (id) => chosePath.current(id),
          });
        } catch (error) {
          console.error(error);
          setProgress('failed');
        }
      });
    return () => {
      isGone = true;
      clearTimeout(saveTimer);
      box?.removeAttribute('data-complete');
      calm.removeEventListener('change', onCalm);
      map.current?.destroy();
      map.current = null;
    };
  }, [attempt, save]);

  // A shared address has places without names. The map knows what is there.
  useEffect(() => {
    if (!isReady || (!opened.from && !opened.to)) return;
    const named = (at: { lng: number; lat: number } | null) => {
      const found = at && map.current?.describe(at.lng, at.lat);
      return found ? spotOf(found) : null;
    };
    setTrip((now) => ({ from: now.from ?? named(opened.from), to: now.to ?? named(opened.to) }));
  }, [isReady, opened]);

  // Names on the map keep clear of the panels, which change their size with their content.
  useEffect(() => {
    if (!isReady || !page.current) return;
    const root = page.current;
    const measure = () => {
      const panels = [...root.querySelectorAll('[data-panel]')];
      map.current?.setCovered(panels.map((panel) => panel.getBoundingClientRect()));
      const sheet = root.querySelector('.city-sheet')?.getBoundingClientRect().height ?? 0;
      root.style.setProperty('--sheet', `${Math.round(sheet)}px`);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    for (const panel of root.querySelectorAll('[data-panel]')) observer.observe(panel);
    return () => observer.disconnect();
  }, [isReady, attempt, isPlanning, place, hasDay]);

  /** The part of the page that panels cover, for fitting a route into the rest. */
  const paddingNow = (): Padding => {
    const side = page.current?.querySelector('.city-side')?.getBoundingClientRect();
    const sheet = page.current?.querySelector('.city-sheet')?.getBoundingClientRect();
    if (isPhone()) {
      return { left: 30, right: 74, top: 210, bottom: Math.max(110, (sheet?.height ?? 0) + 70) };
    }
    return { left: (side?.right ?? 0) + 50, right: 110, top: 70, bottom: 80 };
  };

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
  }, [isReady, attempt, routes, chosen, colours, by, t, isPlanning, start, goal]);
  useEffect(() => {
    if (!isReady) return;
    setChosen(0);
    if (!routes || routes.length === 0) return;
    // The panel has its new size after the next frame.
    const frame = requestAnimationFrame(() =>
      map.current?.fit(
        routes.flatMap(({ line }) => line),
        paddingNow(),
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [isReady, routes]);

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
  const heightsOf = useCallback((route: Route) => {
    const every = Math.max(1, Math.floor(route.line.length / PROFILE_POINTS));
    return map.current?.heightsAlong(route.line.filter((_, index) => index % every === 0)) ?? [];
  }, []);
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
                  hour={clock.hour}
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

      {progress === 'loading' && (
        <div className="city-wait" role="status">
          <Contours />
          <p>{t('city.drawing')}</p>
        </div>
      )}
      {progress === 'failed' && (
        <div className="city-wait" role="alert">
          <strong>{t('city.failed')}</strong>
          <p>{t('city.failedHint')}</p>
          <button
            type="button"
            className="city-main"
            onClick={() => {
              resets.current = 0;
              setProgress('loading');
              setAttempt(attempt + 1);
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      )}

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
                hour={hour}
                isNow={chosenHour === null}
                isPlaying={isPlaying}
                isLively={isLively}
                onHour={(wanted) => {
                  setIsPlaying(false);
                  setChosenHour(wanted);
                }}
                onPlay={() => {
                  if (chosenHour === null) setChosenHour(clock.hour);
                  setIsPlaying(!isPlaying);
                }}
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

      <footer className="city-credit">
        <a href="https://www.openstreetmap.org/copyright">{t('city.osm')}</a>
        <details>
          <summary>{t('city.about')}</summary>
          <div>
            <p>{t('city.aboutText')}</p>
            <p>{t('city.livelyText')}</p>
            <p lang="en">
              Pictures: contains modified Copernicus Sentinel data 2026. Houses: Microsoft Building
              Footprints and OpenStreetMap, both under the{' '}
              <a href="https://opendatacommons.org/licenses/odbl/">Open Database License</a>.
            </p>
            <p lang="en">
              Heights: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus
              Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and
              ESA; all rights reserved.
            </p>
          </div>
        </details>
        <span ref={scaleBar} className="city-scale" aria-hidden="true" />
      </footer>
    </main>
  );
}

const isPhone = () => matchMedia('(max-width: 720px)').matches;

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

/** Height lines that draw themselves while the real ones load. */
function Contours() {
  return (
    <svg viewBox="0 0 200 120" aria-hidden="true" className="city-contours">
      {[0, 1, 2, 3, 4].map((ring) => (
        <path
          key={ring}
          pathLength={1}
          style={{ animationDelay: `${ring * 160}ms` }}
          d={`M${20 + ring * 14} ${84 - ring * 4}C${40 + ring * 10} ${20 + ring * 11} ${88 + ring * 3} ${40 + ring * 5} ${108} ${26 + ring * 8}S${178 - ring * 13} ${30 + ring * 8} ${180 - ring * 14} ${74 - ring * 2} ${110} ${108 - ring * 9} ${20 + ring * 14} ${84 - ring * 4}`}
        />
      ))}
    </svg>
  );
}
