import type { MapView } from '@kitnidoor/map/view';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { MapCredit } from '../city/MapCredit.tsx';
import { MapTools } from '../city/MapTools.tsx';
import { MapWait } from '../city/MapWait.tsx';
import { LookSwitch, type MapLook } from '../city/panels.tsx';
import { paddingOf, useCovered, useMap } from '../city/useMap.ts';
import { useSun } from '../city/useSun.ts';
import { SkipLink } from '../components/SkipLink.tsx';
import { useI18n } from '../i18n/index.tsx';
import { inMetres, NOTHING, StageContext, type Scene, type StageControls } from './stage.ts';
import '../city/city.css';
import './stage.css';

const TILTED_DEG = 58;

/**
 * The living map with a page on it. The map stays when the reader goes from one page to another, so
 * it flies to the next route and does not start again.
 */
export function MapStage() {
  const { t, language } = useI18n();
  const page = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const needle = useRef<HTMLSpanElement>(null);
  const [pins, setPins] = useState<HTMLElement | null>(null);
  const [scene, setScene] = useState<Scene>(NOTHING);
  const [isTall, setIsTall] = useState(false);
  const [isFlat, setIsFlat] = useState(true);
  const [isTurned, setIsTurned] = useState(false);
  const [isSatellite, setIsSatellite] = useState(false);
  const sun = useSun();
  const { pathname } = useLocation();
  useEffect(() => setIsTall(false), [pathname]);

  const listeners = useRef(new Set<() => void>());
  const onMove = useCallback((listener: () => void) => {
    listeners.current.add(listener);
    return () => void listeners.current.delete(listener);
  }, []);
  const answers: StageControls['answers'] = useRef({});
  const { map, progress, isReady, attempt, retry } = useMap(area, {
    opened: null,
    sun,
    language,
    isSatellite,
    isLively: true,
    onTap: (at, px, py) => answers.current.onTap?.(at && [at.lng, at.lat], px, py) ?? false,
    onPath: (id) => answers.current.onPath?.(id),
    onCamera: ({ bearingDeg, pitchDeg }) => {
      needle.current?.style.setProperty('rotate', `${-bearingDeg}deg`);
      setIsFlat(pitchDeg < 8);
      setIsTurned(Math.abs(((bearingDeg + 180) % 360) - 180) > 1);
      for (const listener of listeners.current) listener();
    },
  });
  useCovered(page, map, isReady, attempt);

  const { paths, marks, pin, fit } = scene;
  useEffect(() => {
    if (!isReady) return;
    map.current?.setPaths(paths, marks);
    map.current?.setQuiet(paths.length > 0);
  }, [map, isReady, attempt, paths, marks]);
  useEffect(() => {
    if (isReady) map.current?.setPin(pin && { lng: pin[0], lat: pin[1] });
  }, [map, isReady, attempt, pin]);
  useFit(map, page, isReady, attempt, fit);

  const controls = useMemo(
    (): StageControls => ({
      map,
      isReady,
      pins,
      show: setScene,
      onMove,
      answers,
      isTall,
      setIsTall,
    }),
    [map, isReady, pins, onMove, isTall],
  );
  const setLook = (wanted: MapLook) => {
    setIsSatellite(wanted === 'satellite');
    if (wanted === 'map') map.current?.flyTo({ pitchDeg: 0, bearingDeg: 0 });
    if (wanted === 'tilted') map.current?.flyTo({ pitchDeg: TILTED_DEG });
  };
  return (
    <StageContext value={controls}>
      <main
        ref={page}
        className="city stage"
        data-tone={sun.isDark ? 'dark' : 'light'}
        data-progress={progress}
        data-tall={isTall}
      >
        <SkipLink />
        {/* The map is one control with its own keys, which its label explains. */}
        <div
          ref={area}
          className="city-map"
          role="application"
          aria-label={t('city.map')}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
        />
        <div ref={setPins} className="pins" />
        <div id="main" tabIndex={-1} className="city-side">
          <Outlet />
        </div>
        <MapWait progress={progress} onRetry={retry} />
        {isReady && (
          <>
            <MapTools map={map} needle={needle} isTurned={isTurned} />
            <div className="city-layers" data-panel>
              <LookSwitch
                look={isSatellite ? 'satellite' : isFlat ? 'map' : 'tilted'}
                onLook={setLook}
              />
            </div>
          </>
        )}
        <MapCredit />
      </main>
    </StageContext>
  );
}

function useFit(
  map: React.RefObject<MapView | null>,
  page: React.RefObject<HTMLElement | null>,
  isReady: boolean,
  attempt: number,
  fit: Scene['fit'],
): void {
  // Each answer of the server makes new lists. Only other places are worth a flight.
  const key = JSON.stringify(fit);
  useEffect(() => {
    const places = JSON.parse(key) as Scene['fit'];
    if (!isReady || places.length === 0) return undefined;
    // The panel has its new size after the next frame.
    const frame = requestAnimationFrame(() =>
      map.current?.fit(inMetres(places), paddingOf(page.current)),
    );
    return () => cancelAnimationFrame(frame);
  }, [map, page, isReady, attempt, key]);
}
