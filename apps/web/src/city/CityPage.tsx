import type { MapName, Point } from '@kitnidoor/map';
import type { TouchedPlace } from '@kitnidoor/map/view';
import type { Route, Step } from '@kitnidoor/routing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { APP_NAME } from '../config.ts';
import { useI18n } from '../i18n/index.tsx';
import type { MessageKey } from '../i18n/en.ts';
import { fromHash, scaleFor, toHash, type By } from './address.ts';
import { projection, VIEWS } from './area.ts';
import { DirectionsForm, DirectionsResults, type End, type Spot } from './Directions.tsx';
import type { CityLine } from './lines.ts';
import { LinesPanel } from './LinesPanel.tsx';
import { AT_PLACE_M, DayPanel, LookSwitch, PlaceCard, type MapLook } from './panels.tsx';
import { PlaceField } from './PlaceField.tsx';
import { MapCredit } from './MapCredit.tsx';
import { MapWait } from './MapWait.tsx';
import { TrafficPanel } from './TrafficPanel.tsx';
import { TripResults } from './TripResults.tsx';
import { useLines } from './useLines.ts';
import { useCovered, useMap } from './useMap.ts';
import { useDrawing } from './useDrawing.ts';
import { useSun } from './useSun.ts';
import { useBusyRoads, useRoutes, useTrips } from './useRoutes.ts';
import './city.css';

const HINT_KEY = 'kitnidoor.map-hint';
const TILTED_DEG = 62;
/** So many points of a route are enough to draw its hills. */
const PROFILE_POINTS = 90;

interface Ends {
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
  const [ends, setEnds] = useState<Ends>({ from: null, to: null });
  const [by, setBy] = useState<By>(opened.by ?? 'car');
  const [chosen, setChosen] = useState(0);
  const [browsing, setBrowsing] = useState<'lines' | 'traffic' | null>(
    opened.hasTraffic ? 'traffic' : opened.hasLines ? 'lines' : null,
  );
  const hasLines = browsing === 'lines';
  const hasTraffic = browsing === 'traffic';
  const [lineId, setLineId] = useState<string | null>(null);
  const [isTall, setIsTall] = useState(false);
  const sun = useSun();
  const { isDark } = sun;

  const inMetres = (spot: Spot | null) => spot && projection.toMetres(spot.lng, spot.lat);
  const [start, goal] = useMemo(() => [inMetres(ends.from), inMetres(ends.to)], [ends]);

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
    if (browsing && !isPlanning) return;
    if (!isPlanning) {
      setPlace(found);
      map.current?.setPin(found);
      return;
    }
    const end = ends.from === null ? 'from' : ends.to === null ? 'to' : null;
    if (found && end) setEnds({ ...ends, [end]: spotOf(found) });
  };
  const saveSoon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { map, progress, isReady, attempt, names, retry } = useMap(area, {
    opened: opened.view,
    sun,
    language,
    isSatellite,
    isLively,
    onTouch: touch,
    onPath: (id) => {
      if (hasLines && !isPlanning) setLineId(id);
      else if (by !== 'transit') setChosen(Number(id));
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
      saveSoon.current ??= setTimeout(() => {
        saveSoon.current = undefined;
        save();
      }, 800);
    },
  });
  useEffect(() => () => clearTimeout(saveSoon.current), []);
  useCovered(page, map, isReady, [attempt, isPlanning, place !== null, hasDay, browsing].join());

  const isTransit = isPlanning && by === 'transit';
  const lines = useLines(isReady && (isPlanning || browsing !== null), names);
  const line = lines.lines.find(({ id }) => id === lineId) ?? null;
  const ways = useRoutes(
    isPlanning ? start : null,
    isPlanning ? goal : null,
    by,
    lines.traffic,
    sun.clockHour,
  );
  const routes = Array.isArray(ways.data) ? ways.data : null;
  const busyRoads = useBusyRoads(hasTraffic && !isPlanning ? lines.traffic : null, sun.hour);
  const trips = useTrips(
    isTransit ? start : null,
    isTransit ? goal : null,
    lines.lines,
    sun.clockHour,
  );
  const trip = isTransit ? (trips.data?.[chosen] ?? null) : null;

  /** Saves the view and the chosen way in the page address. */
  const saved = useRef({ isPlanning, ends, by, browsing });
  const save = useCallback(() => {
    const view = map.current?.viewPoint;
    if (!view) return;
    const { isPlanning, ends, by, browsing } = saved.current;
    const hash = toHash({
      view,
      from: isPlanning ? ends.from : null,
      to: isPlanning ? ends.to : null,
      by: isPlanning ? by : null,
      hasLines: browsing === 'lines' && !isPlanning,
      hasTraffic: browsing === 'traffic' && !isPlanning,
    });
    // The router keeps its own state in the same history entry.
    window.history.replaceState(window.history.state, '', hash);
  }, [map]);
  useEffect(() => {
    saved.current = { isPlanning, ends, by, browsing };
    save();
  }, [isPlanning, ends, by, browsing, save]);

  // A shared address has places without names. The map knows what is there.
  useEffect(() => {
    if (!isReady || (!opened.from && !opened.to)) return;
    const named = (at: { lng: number; lat: number } | null) => {
      const found = at && map.current?.describe(at.lng, at.lat);
      return found ? spotOf(found) : null;
    };
    setEnds((now) => ({ from: now.from ?? named(opened.from), to: now.to ?? named(opened.to) }));
  }, [map, isReady, opened]);

  useDrawing(map, page, {
    isReady,
    attempt,
    showing: isTransit ? 'trip' : isPlanning ? 'ways' : browsing,
    tone: isDark ? 'dark' : 'light',
    start: isPlanning ? start : null,
    goal: isPlanning ? goal : null,
    routes,
    chosen,
    isWalk: by === 'foot',
    trip,
    lines: lines.lines,
    line,
    busyRoads: busyRoads.data,
  });
  useEffect(() => setChosen(0), [routes, start, goal, by]);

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
    if (end && place) setEnds({ from: null, to: null, [end]: spotOf(place) });
    closePlace();
    setBrowsing(null);
    setIsPlanning(true);
    setHasHint(false);
  };
  const setEnd = (end: End, spot: Spot | null) => setEnds((now) => ({ ...now, [end]: spot }));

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
  const goTo = (at: Point, distanceM = 900) => {
    const [lng, lat] = projection.toLngLat(...at);
    map.current?.flyTo({ lng, lat, distanceM });
  };
  const chooseLine = (next: CityLine | null) => setLineId(next?.id ?? null);
  const stopBrowsing = () => {
    setBrowsing(null);
    setLineId(null);
    setIsTall(false);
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
              from={ends.from}
              to={ends.to}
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
              onSwap={() => setEnds({ from: ends.to, to: ends.from })}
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
        {isReady && (isPlanning || place || browsing) && (
          <div className="city-sheet" data-panel>
            {(isPlanning || browsing) && (
              <button
                type="button"
                className="city-handle"
                aria-label={t(isTall ? 'city.shorter' : 'city.taller')}
                aria-expanded={isTall}
                onClick={() => setIsTall(!isTall)}
              />
            )}
            {isPlanning ? (
              isTransit ? (
                <TripResults
                  state={lines}
                  isComplete={start !== null && goal !== null}
                  trips={trips.data}
                  hasFailed={trips.isError}
                  chosen={chosen}
                  nowS={sun.clockHour * 3600}
                  onChoose={setChosen}
                  onSpot={(at) => goTo(at)}
                  onRetry={() => void trips.refetch()}
                />
              ) : (
                <DirectionsResults
                  names={names}
                  isComplete={start !== null && goal !== null}
                  isLoading={ways.isPending}
                  hasFailed={ways.isError}
                  result={ways.data}
                  state={lines}
                  chosen={chosen}
                  hour={sun.clockHour}
                  heightsOf={heightsOf}
                  onChoose={setChosen}
                  onStep={({ at }: Step) => goTo(at, 700)}
                  onRetry={() => void ways.refetch()}
                />
              )
            ) : hasLines ? (
              <LinesPanel
                state={lines}
                chosen={line}
                onChoose={chooseLine}
                onStop={({ at }) => goTo(at)}
                onClose={stopBrowsing}
              />
            ) : hasTraffic ? (
              <TrafficPanel
                state={lines}
                clock={sun}
                roads={busyRoads.data?.reduce((sum, { lines }) => sum + lines.length, 0)}
                hasFailed={busyRoads.isError}
                onRetry={() => void busyRoads.refetch()}
                onClose={stopBrowsing}
              />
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

      {isReady && !isPlanning && !place && !browsing && (
        <nav className="city-views" data-panel aria-label={t('city.places')}>
          <button
            type="button"
            className="city-lines-open"
            onClick={() => {
              setBrowsing('lines');
              setHasHint(false);
            }}
          >
            <Icon name="bus" />
            {t('line.title')}
          </button>
          <button
            type="button"
            className="city-lines-open"
            onClick={() => {
              setBrowsing('traffic');
              setHasDay(false);
              setHasHint(false);
            }}
          >
            <Icon name="car" />
            {t('busy.title')}
          </button>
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
          {hasDay && !hasTraffic && (
            <div className="city-day-place" data-panel>
              <DayPanel clock={sun} isLively={isLively} onLively={() => setIsLively(!isLively)} />
            </div>
          )}
          <div className="city-layers" data-panel>
            <LookSwitch look={look} onLook={setLook} />
          </div>
          {(notice ?? (hasHint && !place && !isPlanning && !browsing)) && (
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
