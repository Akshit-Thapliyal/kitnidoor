import { sunDirection, type MapName } from '@kitnidoor/map';
import { MapView, type TouchedPlace, type ViewPoint } from '@kitnidoor/map/view';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { fromHash, scaleFor, toHash } from './address.ts';
import files from './map-version.json';
import { formatHour, timeInIndia } from './places.ts';
import { PlaceSearch } from './PlaceSearch.tsx';
import './city.css';

const CENTER = { lng: 78.04, lat: 30.33 };
/** Browsers keep map files for a year. New files get a new address. */
const urlOf = (name: string) => `/map/${name}?v=${files.version}`;
const VALLEY: ViewPoint = {
  lng: 78.045,
  lat: 30.352,
  distanceM: 30_000,
  bearingDeg: 14,
  pitchDeg: 70,
};
const VIEWS: { key: MessageKey; view: ViewPoint }[] = [
  { key: 'city.valley', view: VALLEY },
  {
    key: 'city.clockTower',
    view: { lng: 78.0419, lat: 30.3246, distanceM: 1700, bearingDeg: 12, pitchDeg: 62 },
  },
  {
    key: 'city.isbt',
    view: { lng: 77.998, lat: 30.288, distanceM: 1900, bearingDeg: 38, pitchDeg: 60 },
  },
  {
    key: 'city.mussoorie',
    view: { lng: 78.072, lat: 30.4555, distanceM: 3000, bearingDeg: 24, pitchDeg: 72 },
  },
  {
    key: 'city.rishikesh',
    view: { lng: 78.3135, lat: 30.1235, distanceM: 3600, bearingDeg: 30, pitchDeg: 70 },
  },
];
const OPENING: ViewPoint = {
  lng: 78.043,
  lat: 30.3265,
  distanceM: 5200,
  bearingDeg: 10,
  pitchDeg: 71,
};
const FAR_AWAY: ViewPoint = { ...VALLEY, distanceM: 60_000, bearingDeg: -40, pitchDeg: 52 };
/** Shapes of names are needed in both alphabets before the first name is written. */
const FONTS = [
  ['600 14px Mukta', 'Rajpur'],
  ['800 22px Mukta', 'Rajpur'],
  ['600 14px Mukta', 'राजपुर'],
  ['800 22px Mukta', 'राजपुर'],
] as const;
const FONT_WAIT_MS = 1500;

/** Closer than this, the map needs the space of the title. */
const TITLE_UNTIL_M = 3500;
/** The sun this far below the horizon, as the height of its direction. */
const DARK_BELOW = -0.06;
const HINT_KEY = 'kitnidoor.map-hint';
/** A day passes in this time while the sun is playing. */
const DAY_MS = 48_000;
/** More resets of the graphics card than this in a row, and starting again does not help. */
const MOST_RESETS = 3;

type Progress = 'loading' | 'ready' | 'failed';

export function CityPage() {
  const { t, language, setLanguage } = useI18n();
  const area = useRef<HTMLDivElement>(null);
  const needle = useRef<HTMLSpanElement>(null);
  const map = useRef<MapView | null>(null);
  const [progress, setProgress] = useState<Progress>('loading');
  const [attempt, setAttempt] = useState(0);
  const [names, setNames] = useState<MapName[]>([]);
  const [place, setPlace] = useState<TouchedPlace | null>(null);
  const [isFlat, setIsFlat] = useState(false);
  const [isNear, setIsNear] = useState(false);
  const [isSatellite, setIsSatellite] = useState(false);
  const [isLively, setIsLively] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasHint, setHasHint] = useState(() => !wasHintSeen());
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const scaleBar = useRef<HTMLSpanElement>(null);
  /** The view to come back to after the graphics card was reset. */
  const resume = useRef<ViewPoint | null>(null);
  const resets = useRef(0);
  /** Null follows the clock. */
  const [chosenHour, setChosenHour] = useState<number | null>(null);
  const [clock, setClock] = useState(() => timeInIndia(new Date()));
  const hour = chosenHour ?? clock.hour;
  const { dayOfYear } = clock;

  useEffect(() => {
    const timer = setInterval(() => setClock(timeInIndia(new Date())), 60_000);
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

  const start = useRef({ time: { dayOfYear, hour }, language });
  useEffect(() => {
    start.current = { time: { dayOfYear, hour }, language };
    map.current?.setTime({ dayOfYear, hour });
    map.current?.setLanguage(language);
  }, [dayOfYear, hour, language]);

  const wishes = useRef({ isSatellite, isLively });
  useEffect(() => {
    wishes.current = { isSatellite, isLively };
    map.current?.setSatellite(isSatellite);
    map.current?.setLively(isLively);
  }, [isSatellite, isLively]);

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
        const isPhone = matchMedia('(pointer: coarse)').matches;
        const known = resume.current ?? fromHash(window.location.hash);
        try {
          map.current = new MapView(box, {
            center: CENTER,
            urlOf,
            from: known ?? FAR_AWAY,
            // Small screens show houses less far away, so they start closer.
            to: known ?? { ...OPENING, distanceM: isPhone ? 2900 : OPENING.distanceM },
            isOrbiting: !known,
            ...start.current,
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
              else setAttempt((count) => count + 1);
            },
            onTakeOver: () => {
              setHasHint(false);
              rememberHint();
            },
            onCamera: ({ bearingDeg, pitchDeg, distanceM }, metresPerPx) => {
              needle.current?.style.setProperty('rotate', `${-bearingDeg}deg`);
              setIsFlat(pitchDeg < 8);
              setIsNear(distanceM < TITLE_UNTIL_M);
              showScale(scaleBar.current, metresPerPx);
              saveTimer ??= setTimeout(() => {
                saveTimer = undefined;
                saveView(map.current?.viewPoint);
              }, 800);
            },
            onTouch: (touched) => {
              setPlace(touched);
              map.current?.setPin(touched);
            },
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
  }, [attempt]);

  // Names on the map keep clear of the panels, which change their size with their content.
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (progress !== 'ready' || !page.current) return;
    const panels = [...page.current.querySelectorAll('[data-panel]')];
    const measure = () =>
      map.current?.setCovered(
        panels
          .filter((panel) => !(isNear && panel.classList.contains('city-heading')))
          .map((panel) => panel.getBoundingClientRect()),
      );
    const observer = new ResizeObserver(measure);
    for (const panel of [page.current, ...panels]) observer.observe(panel);
    return () => observer.disconnect();
  }, [progress, isNear]);

  const pick = (name: MapName) => {
    const view = map.current;
    if (!view) return;
    const at = view.whereIs(name);
    const isLarge = name.kind === 'city' || name.kind === 'suburb' || name.kind === 'peak';
    view.setPin(at);
    view.flyTo({ ...at, distanceM: isLarge ? 4200 : 900, pitchDeg: 62 });
    setHasHint(false);
    const described = view.describe(at.lng, at.lat);
    setPlace(described && { ...described, near: { name, distanceM: 0 } });
  };
  const close = () => {
    setPlace(null);
    map.current?.setPin(null);
  };
  const locate = () => {
    if (!('geolocation' in navigator)) return setNotice('city.noLocation');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at = { lng: coords.longitude, lat: coords.latitude };
        // The position stays in this page. It is not sent or stored.
        const isOnMap = map.current?.setSelf({ ...at, accuracyM: coords.accuracy });
        if (!isOnMap) return setNotice('city.outside');
        map.current?.flyTo({ ...at, distanceM: 1200, pitchDeg: 55 });
      },
      () => setNotice('city.noLocation'),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  };
  const isReady = progress === 'ready';
  // The interface follows the sun as the map does.
  const isDark = sunDirection(dayOfYear, hour, CENTER.lng, CENTER.lat)[2] < DARK_BELOW;

  return (
    <main
      ref={page}
      className="city"
      data-tone={isDark ? 'dark' : 'light'}
      data-progress={progress}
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

      <header className="city-top" data-panel>
        <Link to="/" className="city-brand" aria-label={t('city.home')}>
          <img src="/icon.svg" alt="" width="34" height="34" />
          <span>{APP_NAME}</span>
        </Link>
        {isReady && <PlaceSearch names={names} onPick={pick} />}
        <button
          type="button"
          className="city-language"
          lang={language === 'en' ? 'hi' : 'en'}
          aria-label={t('nav.language')}
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
        >
          {language === 'en' ? 'हिन्दी' : 'English'}
        </button>
      </header>

      <div className="city-heading" data-panel data-hidden={isNear}>
        <h1>{t('city.title')}</h1>
        <p>{t('city.lead')}</p>
      </div>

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
            className="city-retry"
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
            <button type="button" aria-label={t('city.locate')} onClick={locate}>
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
            <button
              type="button"
              aria-label={t(isFlat ? 'city.tilted' : 'city.flat')}
              onClick={() => map.current?.flyTo({ pitchDeg: isFlat ? 66 : 0 })}
            >
              <span className="city-tilt" aria-hidden="true">
                {isFlat ? '3D' : '2D'}
              </span>
            </button>
            <button
              type="button"
              aria-label={t('city.turnLeft')}
              onClick={() => map.current?.turnBy(45, 0)}
            >
              <Icon name="turnLeft" />
            </button>
            <button
              type="button"
              aria-label={t('city.north')}
              onClick={() => map.current?.flyTo({ bearingDeg: 0 })}
            >
              <span ref={needle} className="city-needle" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t('city.turnRight')}
              onClick={() => map.current?.turnBy(-45, 0)}
            >
              <Icon name="turnRight" />
            </button>
          </div>

          <div className="city-layers" data-panel role="group" aria-label={t('city.layers')}>
            <button type="button" aria-pressed={!isSatellite} onClick={() => setIsSatellite(false)}>
              {t('city.drawn')}
            </button>
            <button type="button" aria-pressed={isSatellite} onClick={() => setIsSatellite(true)}>
              {t('city.satellite')}
            </button>
            <button
              type="button"
              className="city-lively"
              aria-pressed={isLively}
              onClick={() => setIsLively(!isLively)}
            >
              {t('city.lively')}
            </button>
          </div>

          <section className="city-dock" data-panel>
            {hasHint && !place && (
              <p className="city-hint">
                <span className="city-hint-mouse">{t('city.hintMouse')}</span>
                <span className="city-hint-touch">{t('city.hintTouch')}</span>
              </p>
            )}
            {notice && (
              <p className="city-hint" role="status">
                {t(notice)}
              </p>
            )}
            {place && <PlaceCard place={place} onClose={close} />}
            <nav className="city-views" aria-label={t('city.places')}>
              {VIEWS.map(({ key, view }) => (
                <button key={key} type="button" onClick={() => map.current?.flyTo(view)}>
                  {t(key)}
                </button>
              ))}
            </nav>
            <div className="city-time">
              <button
                type="button"
                className="city-play"
                aria-label={t(isPlaying ? 'city.pause' : 'city.play')}
                onClick={() => {
                  if (chosenHour === null) setChosenHour(clock.hour);
                  setIsPlaying(!isPlaying);
                }}
              >
                <Icon name={isPlaying ? 'pause' : 'play'} />
              </button>
              <label htmlFor="city-hour">{t('city.time')}</label>
              <output htmlFor="city-hour">{formatHour(hour, language)}</output>
              <input
                id="city-hour"
                type="range"
                min="0"
                max="24"
                step="0.25"
                value={hour}
                aria-valuetext={formatHour(hour, language)}
                onChange={(event) => {
                  setIsPlaying(false);
                  setChosenHour(Number(event.target.value));
                }}
              />
              <button
                type="button"
                disabled={chosenHour === null}
                onClick={() => {
                  setIsPlaying(false);
                  setChosenHour(null);
                }}
              >
                {t('city.now')}
              </button>
            </div>
          </section>
        </>
      )}

      <footer className="city-credit">
        <a href="https://www.openstreetmap.org/copyright">{t('city.osm')}</a>
        <span ref={scaleBar} className="city-scale" aria-hidden="true" />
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
      </footer>
    </main>
  );
}

function PlaceCard({ place, onClose }: { place: TouchedPlace; onClose: () => void }) {
  const { t, language } = useI18n();
  const { near, heightM, lat, lng } = place;
  const name = language === 'hi' && near?.name.nameHi ? near.name.nameHi : near?.name.name;
  const isAtIt = near !== null && near.distanceM < 40;
  return (
    <article className="city-place" aria-live="polite">
      <div>
        <h2>{isAtIt ? name : `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`}</h2>
        <p>
          {near && isAtIt && t(`kind.${near.name.kind}`)}
          {near &&
            !isAtIt &&
            t('city.nearby', { m: Math.round(near.distanceM / 10) * 10, name: name ?? '' })}
        </p>
        <p className="city-height">{t('city.height', { m: Math.round(heightM) })}</p>
      </div>
      <button type="button" aria-label={t('city.close')} onClick={onClose}>
        <Icon name="close" />
      </button>
    </article>
  );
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
/** Keeps the state of the router, which lives in the same history entry. */
function saveView(view: ViewPoint | null | undefined): void {
  if (view) window.history.replaceState(window.history.state, '', toHash(view));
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
