import type { MapName, Padding } from '@kitnidoor/map';
import { MapView, type MapOptions, type ViewPoint } from '@kitnidoor/map/view';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Language } from '../i18n/index.tsx';
import { CENTER, OPENING, urlOf } from './area.ts';

/** Shapes of names are needed in both alphabets before the first name is written. */
const FONTS = [
  ['600 14px Mukta', 'Rajpur'],
  ['800 22px Mukta', 'Rajpur'],
  ['600 14px Mukta', 'राजपुर'],
  ['800 22px Mukta', 'राजपुर'],
] as const;
const FONT_WAIT_MS = 1500;
/** More resets of the graphics card than this in a row, and starting again does not help. */
const MOST_RESETS = 3;

export type Progress = 'loading' | 'ready' | 'failed';
type Handlers = Pick<MapOptions, 'onTap' | 'onTouch' | 'onPath' | 'onCamera' | 'onTakeOver'>;
interface Wishes extends Partial<Handlers> {
  /** Where to begin, or null for the city from above. */
  opened: ViewPoint | null;
  sun: { dayOfYear: number; hour: number };
  language: Language;
  isSatellite: boolean;
  isLively: boolean;
  /** Turns slowly around the first view until somebody touches the map. */
  isOrbiting?: boolean;
  /** False saves a download of 6 MB where the map is only a picture. */
  hasFineGround?: boolean;
}

/** Starts the map in a box of the page, and starts it again after a reset of the graphics card. */
export function useMap(box: RefObject<HTMLElement | null>, wishes: Wishes) {
  const map = useRef<MapView | null>(null);
  const [progress, setProgress] = useState<Progress>('loading');
  const [attempt, setAttempt] = useState(0);
  const [names, setNames] = useState<MapName[]>([]);
  /** The view to come back to. */
  const known = useRef(wishes.opened);
  const resets = useRef(0);
  const latest = useRef(wishes);
  useEffect(() => {
    latest.current = wishes;
  });

  const { sun, language, isSatellite, isLively } = wishes;
  const { dayOfYear, hour } = sun;
  useEffect(() => map.current?.setTime({ dayOfYear, hour }), [dayOfYear, hour]);
  useEffect(() => map.current?.setLanguage(language), [language]);
  useEffect(() => map.current?.setSatellite(isSatellite), [isSatellite]);
  useEffect(() => map.current?.setLively(isLively), [isLively]);

  useEffect(() => {
    const area = box.current;
    let isGone = false;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const onCalm = () => map.current?.setCalm(calm.matches);
    calm.addEventListener('change', onCalm);
    const fonts = Promise.all(FONTS.map(([font, text]) => document.fonts.load(font, text)));
    const patience = new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS));
    void Promise.race([fonts, patience])
      .catch(() => undefined)
      .then(() => {
        if (isGone || !area) return;
        const from = known.current;
        try {
          map.current = new MapView(area, {
            center: CENTER,
            urlOf,
            from: from ?? { ...OPENING, distanceM: OPENING.distanceM * 2.4 },
            to: from ?? OPENING,
            isOrbiting: latest.current.isOrbiting ?? false,
            hasFineGround: latest.current.hasFineGround ?? true,
            time: latest.current.sun,
            language: latest.current.language,
            isCalm: calm.matches,
            onReady: (found) => {
              setNames(found);
              setProgress('ready');
              map.current?.setSatellite(latest.current.isSatellite);
              map.current?.setLively(latest.current.isLively);
            },
            onComplete: () => {
              resets.current = 0;
              area.setAttribute('data-complete', 'true');
            },
            onProblem: (message) => {
              console.error(message);
              setProgress('failed');
            },
            onLost: () => {
              known.current = map.current?.viewPoint ?? known.current;
              resets.current++;
              if (resets.current > MOST_RESETS) return setProgress('failed');
              setProgress('loading');
              setAttempt((count) => count + 1);
            },
            onTakeOver: () => latest.current.onTakeOver?.(),
            onCamera: (camera, metresPerPx) => latest.current.onCamera?.(camera, metresPerPx),
            onTap: (at, px, py) => latest.current.onTap?.(at, px, py) ?? false,
            onTouch: (place) => latest.current.onTouch?.(place),
            onPath: (id) => latest.current.onPath?.(id),
          });
        } catch (error) {
          console.error(error);
          setProgress('failed');
        }
      });
    return () => {
      isGone = true;
      area?.removeAttribute('data-complete');
      calm.removeEventListener('change', onCalm);
      map.current?.destroy();
      map.current = null;
    };
  }, [box, attempt]);

  const retry = useCallback(() => {
    resets.current = 0;
    setProgress('loading');
    setAttempt((count) => count + 1);
  }, []);
  return { map, progress, isReady: progress === 'ready', attempt, names, retry };
}

/** Tells the map what the panels cover, so that its names keep clear of them. */
export function useCovered(
  page: RefObject<HTMLElement | null>,
  map: RefObject<MapView | null>,
  isReady: boolean,
  attempt: number,
): void {
  useEffect(() => {
    const root = page.current;
    if (!isReady || !root) return;
    let watched: Element[] = [];
    const measure = () => {
      const covered = [...root.querySelectorAll('[data-panel]')];
      map.current?.setCovered(covered.map((panel) => panel.getBoundingClientRect()));
      const sheet = root.querySelector('.city-sheet')?.getBoundingClientRect().height ?? 0;
      root.style.setProperty('--sheet', `${Math.round(sheet)}px`);
    };
    const sizes = new ResizeObserver(measure);
    /** Panels come and go. Watching each of them again measures right away. */
    const watch = () => {
      const found = [root, ...root.querySelectorAll('[data-panel]')];
      if (found.length === watched.length && found.every((one, at) => one === watched[at])) return;
      watched = found;
      sizes.disconnect();
      for (const panel of found) sizes.observe(panel);
      measure();
    };
    const changes = new MutationObserver(watch);
    changes.observe(root, { childList: true, subtree: true });
    watch();
    return () => {
      changes.disconnect();
      sizes.disconnect();
    };
  }, [page, map, isReady, attempt]);
}

/** The part of the page that panels cover, for fitting a line into the rest. */
export function paddingOf(page: HTMLElement | null): Padding {
  const side = page?.querySelector('.city-side > *')?.getBoundingClientRect();
  const sheet = page?.querySelector('.city-sheet')?.getBoundingClientRect();
  if (matchMedia('(max-width: 720px)').matches) {
    const tops = [...(page?.querySelectorAll('.city-top, .city-views') ?? [])];
    const top = Math.max(0, ...tops.map((bar) => bar.getBoundingClientRect().bottom)) + 40;
    return { left: 30, right: 74, top, bottom: (sheet?.height ?? 0) + 100 };
  }
  return { left: (side?.right ?? 0) + 50, right: 110, top: 70, bottom: 80 };
}
