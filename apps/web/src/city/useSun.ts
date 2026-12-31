import { sunDirection } from '@kitnidoor/map';
import { useCallback, useEffect, useState } from 'react';
import { CENTER } from './area.ts';
import { timeInIndia } from './places.ts';

/** The sun this far below the horizon, as the height of its direction. */
const DARK_BELOW = -0.06;
/** A day passes in this time while the sun is playing. */
const DAY_MS = 48_000;
const STEP_MS = 50;

/** The time that the map shows. It follows the clock until the reader moves the sun. */
export function useSun() {
  const [clock, setClock] = useState(() => timeInIndia(new Date()));
  const [chosen, setChosen] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const hour = chosen ?? clock.hour;
  const { dayOfYear } = clock;
  useEffect(() => {
    const timer = setInterval(() => setClock(timeInIndia(new Date())), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(
      () => setChosen((now) => ((now ?? 12) + (24 * STEP_MS) / DAY_MS) % 24),
      STEP_MS,
    );
    return () => clearInterval(timer);
  }, [isPlaying]);
  const setHour = useCallback((wanted: number | null) => {
    setIsPlaying(false);
    setChosen(wanted);
  }, []);
  const play = useCallback(() => {
    setChosen(hour);
    setIsPlaying(!isPlaying);
  }, [hour, isPlaying]);
  return {
    hour,
    dayOfYear,
    clockHour: clock.hour,
    /** The interface follows the sun as the map does. */
    isDark: sunDirection(dayOfYear, hour, CENTER.lng, CENTER.lat)[2] < DARK_BELOW,
    isNow: chosen === null,
    isPlaying,
    setHour,
    play,
  };
}
