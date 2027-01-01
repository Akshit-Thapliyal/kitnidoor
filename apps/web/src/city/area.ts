import { projectionAt } from '@kitnidoor/map';
import type { ViewPoint } from '@kitnidoor/map/view';
import { CITY_CENTER } from '@kitnidoor/shared';
import type { MessageKey } from '../i18n/en.ts';
import files from './map-version.json';
import roads from './roads-version.json';

export const CENTER = CITY_CENTER;
export const projection = projectionAt(CENTER.lng, CENTER.lat);
/** Browsers keep map files for a year. New files get a new address. */
export const urlOf = (name: string) => `/map/${name}?v=${files.version}`;
export const ROADS_URL = `/map/roads.kdr?v=${roads.version}`;

/** The city from straight above, as people know maps. */
export const OPENING: ViewPoint = {
  lng: 78.041,
  lat: 30.324,
  distanceM: 13_000,
  bearingDeg: 0,
  pitchDeg: 0,
};
const VALLEY: ViewPoint = {
  lng: 78.045,
  lat: 30.352,
  distanceM: 30_000,
  bearingDeg: 14,
  pitchDeg: 70,
};
export const VIEWS: { key: MessageKey; view: ViewPoint }[] = [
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
    view: { lng: 78.072, lat: 30.4555, distanceM: 3000, bearingDeg: 24, pitchDeg: 72 },
  },
  {
    key: 'city.rishikesh',
    view: { lng: 78.3135, lat: 30.1235, distanceM: 3600, bearingDeg: 30, pitchDeg: 70 },
  },
  {
    key: 'home.narendranagar',
    view: { lng: 78.2853, lat: 30.1607, distanceM: 5000, bearingDeg: 20, pitchDeg: 66 },
  },
  {
    key: 'home.tehri',
    view: { lng: 78.45, lat: 30.382, distanceM: 9000, bearingDeg: 35, pitchDeg: 68 },
  },
  {
    key: 'home.chakrata',
    view: { lng: 77.8703, lat: 30.7013, distanceM: 5500, bearingDeg: 15, pitchDeg: 68 },
  },
  { key: 'city.valley', view: VALLEY },
];
