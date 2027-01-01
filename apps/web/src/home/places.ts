import type { MessageKey } from '../i18n/en.ts';

/** Places that people in and around Dehradun know, for the question on the home page. */
export const PLACES = [
  { key: 'city.clockTower', lng: 78.0419, lat: 30.3246 },
  { key: 'home.station', lng: 78.0336, lat: 30.3143 },
  { key: 'city.isbt', lng: 77.998, lat: 30.2878 },
  { key: 'home.forest', lng: 78.0015, lat: 30.3419 },
  { key: 'home.cave', lng: 78.0632, lat: 30.3787 },
  { key: 'home.rajpur', lng: 78.0887, lat: 30.3819 },
  { key: 'home.springs', lng: 78.1298, lat: 30.3853 },
  { key: 'home.airport', lng: 78.1815, lat: 30.1921 },
  { key: 'city.mussoorie', lng: 78.0783, lat: 30.4569 },
  { key: 'city.rishikesh', lng: 78.2916, lat: 30.1087 },
  { key: 'home.narendranagar', lng: 78.2853, lat: 30.1607 },
  { key: 'home.haridwar', lng: 78.1453, lat: 29.9384 },
  { key: 'home.tehri', lng: 78.4328, lat: 30.3745 },
  { key: 'home.chakrata', lng: 77.8703, lat: 30.7013 },
] as const satisfies readonly { key: MessageKey; lng: number; lat: number }[];
export type PlaceKey = (typeof PLACES)[number]['key'];
export const placeOf = (key: PlaceKey) => PLACES.find((place) => place.key === key) ?? PLACES[0];

const NARROW = 75;
const WIDE = 125;
const NEAREST_M = 1500;
const FURTHEST_M = 115_000;

/**
 * How wide the word "door", which means far, is written: the further the way, the wider. People
 * feel distance in steps of "twice as far", so the scale is logarithmic.
 */
export function widthFor(lengthM: number): number {
  const share = Math.log(lengthM / NEAREST_M) / Math.log(FURTHEST_M / NEAREST_M);
  return Math.round(NARROW + (WIDE - NARROW) * Math.min(1, Math.max(0, share)));
}
