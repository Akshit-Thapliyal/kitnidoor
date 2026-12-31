import type { ViewPoint } from '@kitnidoor/map/view';
import { useRef, useState } from 'react';
import { MapCredit } from '../city/MapCredit.tsx';
import { useCovered, useMap } from '../city/useMap.ts';
import { useSun } from '../city/useSun.ts';
import { useI18n } from '../i18n/index.tsx';
import '../city/city.css';

/** Over the town, towards the hills of Mussoorie. */
const VIEW = {
  lng: 78.052,
  lat: 30.341,
  distanceM: 5200,
  bearingDeg: 18,
  pitchDeg: 68,
} satisfies ViewPoint;
/** A tall screen would show mostly hills, and the text covers the lower half. */
const TALL_VIEW: ViewPoint = { ...VIEW, lat: 30.316, distanceM: 6500, pitchDeg: 52 };

/** The real map as a picture that lives. It takes no touches, so the page scrolls over it. */
export function HeroCity() {
  const { language } = useI18n();
  const page = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const sun = useSun();
  const [view] = useState(() => (innerWidth < innerHeight ? TALL_VIEW : VIEW));
  const { map, progress, isReady, attempt } = useMap(area, {
    opened: view,
    sun,
    language,
    isSatellite: false,
    isLively: true,
    isOrbiting: true,
  });
  useCovered(page, map, isReady, attempt);
  return (
    <div
      ref={page}
      className="city hero-city"
      data-tone={sun.isDark ? 'dark' : 'light'}
      data-progress={progress}
    >
      <div ref={area} className="city-map" aria-hidden="true" />
      <MapCredit />
    </div>
  );
}
