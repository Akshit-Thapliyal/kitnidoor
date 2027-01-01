import type { Vector } from './camera.ts';

const RADIANS = Math.PI / 180;
/** Indian time follows the sun at this longitude. */
const CLOCK_LNG = 82.5;

/**
 * The direction to the sun at a time on an Indian clock, as east, north and up. The usual textbook
 * approximation: right to within about a degree, which is plenty for light on hills.
 */
export function sunDirection(dayOfYear: number, hour: number, lng: number, lat: number): Vector {
  const season = ((2 * Math.PI) / 365) * (dayOfYear - 81);
  const tilt = 23.45 * RADIANS * Math.sin(season);
  // The sun runs up to 16 minutes ahead of the clock or behind it over the year.
  const aheadMinutes =
    9.87 * Math.sin(2 * season) - 7.53 * Math.cos(season) - 1.5 * Math.sin(season);
  const solarHour = hour + (lng - CLOCK_LNG) / 15 + aheadMinutes / 60;
  const turn = 15 * RADIANS * (solarHour - 12);
  const phi = lat * RADIANS;
  return [
    -Math.cos(tilt) * Math.sin(turn),
    Math.cos(phi) * Math.sin(tilt) - Math.sin(phi) * Math.cos(tilt) * Math.cos(turn),
    Math.sin(phi) * Math.sin(tilt) + Math.cos(phi) * Math.cos(tilt) * Math.cos(turn),
  ];
}
