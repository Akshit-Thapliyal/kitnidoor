import type { Point } from '@kitnidoor/map';
import type { ViewPoint } from '@kitnidoor/map/view';
import { useEffect, useRef } from 'react';
import { MapCredit } from '../city/MapCredit.tsx';
import { drawEnds } from '../city/drawn.ts';
import { timeInIndia } from '../city/places.ts';
import { useMap } from '../city/useMap.ts';
import { useI18n } from '../i18n/index.tsx';
import { firstPart } from './firstPart.ts';
import { useTone } from './useTone.ts';
import '../city/city.css';

/** From the town towards the hills, until the first answer is there. */
const OPENED: ViewPoint = {
  lng: 78.03,
  lat: 30.37,
  distanceM: 26_000,
  bearingDeg: 0,
  pitchDeg: 55,
};
/** A low sun gives the hills their shape. */
const HOURS = { light: 9, dark: 21 } as const;
/** Narrower than this, the words stand above the way and not beside it. */
const BESIDE_PX = 720;
const DRAWN_IN_MS = 1500;
const WAY_COLOUR = { light: '#00746f', dark: '#45e0d0' } as const;

/** The real map with the way on it. It takes no touches, so the page scrolls over it. */
export function HowFarMap({ way }: { way: readonly Point[] | null }) {
  const { language } = useI18n();
  const tone = useTone();
  const area = useRef<HTMLDivElement>(null);
  const sun = { dayOfYear: timeInIndia(new Date()).dayOfYear, hour: HOURS[tone] };
  const { map, progress, isReady, attempt } = useMap(area, {
    opened: OPENED,
    sun,
    language,
    isSatellite: false,
    isLively: false,
  });

  useEffect(() => {
    const view = map.current;
    if (!isReady || !view || !way) return;
    const ends = drawEnds(way[0] ?? null, way.at(-1) ?? null, tone);
    const show = (line: readonly Point[]) =>
      view.setPaths(
        [{ id: 'far', line, colour: WAY_COLOUR[tone], style: 'solid', isQuiet: false }],
        ends,
      );
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      show(way);
      return;
    }
    // The way is drawn from its start to its end, while the word for "far" grows with it.
    const startedAt = performance.now();
    let frame = requestAnimationFrame(function draw(now) {
      const share = Math.min(1, Math.max(0, (now - startedAt) / DRAWN_IN_MS));
      show(firstPart(way, 1 - (1 - share) ** 3));
      if (share < 1) frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [map, isReady, attempt, way, tone]);

  useEffect(() => {
    const box = area.current;
    if (!isReady || !box || !way) return;
    const show = () => {
      const words = box.closest('.far')?.querySelector('.far-text')?.getBoundingClientRect();
      if (!words) return;
      const isBeside = innerWidth >= BESIDE_PX;
      const { top } = box.getBoundingClientRect();
      map.current?.setCovered([new DOMRect(words.x, words.y - top, words.width, words.height)]);
      map.current?.fit(
        way,
        isBeside
          ? { left: words.right + 20, right: 90, top: 120, bottom: 90 }
          : { left: 50, right: 50, top: words.bottom - top + 60, bottom: 70 },
      );
    };
    show();
    const sizes = new ResizeObserver(show);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, [map, isReady, attempt, way]);

  return (
    <div className="city far-map" data-tone={tone} data-progress={progress}>
      <div ref={area} className="city-map" aria-hidden="true" />
      <MapCredit />
    </div>
  );
}
