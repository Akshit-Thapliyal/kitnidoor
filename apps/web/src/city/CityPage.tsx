import type { MapName } from '@kitnidoor/map';
import { MapView, type TouchedPlace, type ViewPoint } from '@kitnidoor/map/view';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { formatHour, timeInIndia } from './places.ts';
import { PlaceSearch } from './PlaceSearch.tsx';
import './city.css';

const VALLEY: ViewPoint = {
  lng: 78.045,
  lat: 30.352,
  distanceM: 36_000,
  bearingDeg: 18,
  pitchDeg: 57,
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
    view: { lng: 78.072, lat: 30.453, distanceM: 3400, bearingDeg: 198, pitchDeg: 63 },
  },
];
const OPENING: ViewPoint = {
  lng: 78.046,
  lat: 30.338,
  distanceM: 12_500,
  bearingDeg: 12,
  pitchDeg: 72,
};
const FAR_AWAY: ViewPoint = { ...VALLEY, distanceM: 42_000, bearingDeg: -38, pitchDeg: 44 };
/** Shapes of names are needed in both alphabets before the first name is written. */
const FONTS = [
  ['600 14px Mukta', 'Rajpur'],
  ['800 22px Mukta', 'Rajpur'],
  ['600 14px Mukta', 'राजपुर'],
  ['800 22px Mukta', 'राजपुर'],
] as const;
const FONT_WAIT_MS = 1500;

/** Closer than this, the map needs the space of the title. */
const TITLE_UNTIL_M = 9000;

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

  const start = useRef({ time: { dayOfYear, hour }, language });
  useEffect(() => {
    start.current = { time: { dayOfYear, hour }, language };
    map.current?.setTime({ dayOfYear, hour });
    map.current?.setLanguage(language);
  }, [dayOfYear, hour, language]);

  useEffect(() => {
    let isGone = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const onCalm = () => map.current?.setCalm(calm.matches);
    calm.addEventListener('change', onCalm);
    const fonts = Promise.all(FONTS.map(([font, text]) => document.fonts.load(font, text)));
    const patience = new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS));
    void Promise.race([fonts, patience])
      .catch(() => undefined)
      .then(() => {
        if (isGone || !area.current) return;
        try {
          map.current = new MapView(area.current, {
            baseUrl: '/map/dehradun-base.kdm',
            detailUrl: '/map/dehradun-detail.kdm',
            from: FAR_AWAY,
            to: OPENING,
            ...start.current,
            isCalm: calm.matches,
            onReady: (found) => {
              setNames(found);
              setProgress('ready');
            },
            onDetail: () => area.current?.setAttribute('data-detail', 'true'),
            onProblem: (message) => {
              console.error(message);
              setProgress('failed');
            },
            onCamera: ({ bearingDeg, pitchDeg, distanceM }) => {
              needle.current?.style.setProperty('rotate', `${-bearingDeg}deg`);
              setIsFlat(pitchDeg < 8);
              setIsNear(distanceM < TITLE_UNTIL_M);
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
    view.flyTo({ ...at, distanceM: isLarge ? 4500 : 1500, pitchDeg: 58 });
    const described = view.describe(at.lng, at.lat);
    setPlace(described && { ...described, near: { name, distanceM: 0 } });
  };
  const close = () => {
    setPlace(null);
    map.current?.setPin(null);
  };
  const isReady = progress === 'ready';
  // The interface follows the sun as the map does.
  const isDark = hour < 6.4 || hour > 18.2;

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
              onClick={() => map.current?.flyTo({ pitchDeg: isFlat ? 62 : 0 })}
            >
              <span className="city-tilt" aria-hidden="true">
                {isFlat ? '3D' : '2D'}
              </span>
            </button>
            <button
              type="button"
              aria-label={t('city.north')}
              onClick={() => map.current?.flyTo({ bearingDeg: 0 })}
            >
              <span ref={needle} className="city-needle" aria-hidden="true" />
            </button>
          </div>

          <section className="city-dock" data-panel>
            {place && <PlaceCard place={place} onClose={close} />}
            <nav className="city-views" aria-label={t('city.places')}>
              {VIEWS.map(({ key, view }) => (
                <button key={key} type="button" onClick={() => map.current?.flyTo(view)}>
                  {t(key)}
                </button>
              ))}
            </nav>
            <div className="city-time">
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
                onChange={(event) => setChosenHour(Number(event.target.value))}
              />
              <button
                type="button"
                disabled={chosenHour === null}
                onClick={() => setChosenHour(null)}
              >
                {t('city.now')}
              </button>
            </div>
          </section>
        </>
      )}

      <footer className="city-credit">
        <a href="https://www.openstreetmap.org/copyright">{t('city.osm')}</a>
        <details>
          <summary>{t('city.about')}</summary>
          <div>
            <p>{t('city.aboutText')}</p>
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
