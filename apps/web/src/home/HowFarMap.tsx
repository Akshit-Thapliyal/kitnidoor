import type { Point } from '@kitnidoor/map';
import type { ViewPoint } from '@kitnidoor/map/view';
import { useEffect, useRef } from 'react';
import { MapCredit } from '../city/MapCredit.tsx';
import { drawEnds } from '../city/drawn.ts';
import { timeInIndia } from '../city/places.ts';
import { useMap } from '../city/useMap.ts';
import { useI18n } from '../i18n/index.tsx';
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
    const path = { id: 'far', line: way, colour: WAY_COLOUR[tone] } as const;
    view.setPaths([{ ...path, style: 'solid', isQuiet: false }], ends);
  }, [map, isReady, attempt, way, tone]);

  useEffect(() => {
    const box = area.current;
    if (!isReady || !box || !way) return;
    const show = () => {
      // Beside the words on a wide screen, above them on a narrow one.
      const words = box.closest('.far')?.querySelector('.far-text')?.getBoundingClientRect();
      const isBeside = words !== undefined && words.right < innerWidth * 0.8;
      const left = isBeside ? words.right + 20 : 50;
      map.current?.setCovered(isBeside ? [words] : []);
      map.current?.fit(way, { left, right: 90, top: 110, bottom: isBeside ? 90 : 60 });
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
