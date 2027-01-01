import type { LineKind, NameKind } from '../format.ts';

export interface Style {
  /** A smaller number wins where two names need the same space. */
  rank: number;
  sizePx: number;
  weight: number;
  /** Shown up to this distance from the camera. Well known places are shown from further away. */
  reachM: number;
  /** Closer than this, the reader is inside it and needs no name. */
  fromM?: number;
  /** Widely spaced capitals, which readers of maps know as the name of an area. */
  isArea?: boolean;
  /** A sign in the colour of its kind, by day and at night. */
  badge?: { colours: Pair; sign: string; isSquare: boolean };
}
type Pair = [day: string, night: string];

const TRANSPORT: Pair = ['#0a6e6d', '#4cc4b8'];
const CARE: Pair = ['#c23b45', '#ff8d87'];
const LEARN: Pair = ['#6b5b95', '#b7a8ea'];
const SIGHT: Pair = ['#0f7c94', '#67c6dc'];
const EAT: Pair = ['#bd5a14', '#ffa764'];
const SHOP: Pair = ['#3467ad', '#8ab8f5'];
const GREEN: Pair = ['#33793c', '#82cb8b'];
const FAITH: Pair = ['#94651a', '#e3b563'];
const SLEEP: Pair = ['#a4467f', '#ee9ccb'];
const PLAIN: Pair = ['#566a78', '#a8bccb'];

/** Signs are drawn by us on a square of 24, as lines. */
const SIGNS = {
  bus: 'M6 5h12v12H6zM6 11h12M8.5 17v2.5M15.5 17v2.5',
  train: 'M7 4h10v12H7zM7 10h10M9 16l-2 4M15 16l2 4',
  care: 'M12 6v12M6 12h12',
  learn: 'M3 10l9-4 9 4-9 4zM7 12v4.5c3 2 7 2 10 0V12',
  star: 'M12 5l2.1 4.6 5 .6-3.7 3.4 1 5-4.4-2.5-4.4 2.5 1-5L4.900 10.200l5-.6z',
  peak: 'M4 18l6-11 4 7 2-3 4 7z',
  food: 'M8 5v6M8 11v8M6 5v4a2 2 0 0 0 4 0V5M16 19V5c-2 1-2.500 4-2.500 7H16',
  shop: 'M6 9h12l-1 10H7zM9 9a3 3 0 0 1 6 0',
  temple: 'M12 4v3M12 7c3 2 4 5 4 8H8c0-3 1-6 4-8zM6 19h12M8 15v4M16 15v4',
  fuel: 'M7 19V6h7v13M5 19h11M14 10h3v6a1.500 1.500 0 0 0 3 0V9l-2.500-2.500',
  bank: 'M5 10l7-5 7 5zM7 10v7M12 10v7M17 10v7M5 19h14',
  hotel: 'M4 18V7M4 14h16v4M20 14v-2a3 3 0 0 0-3-3H10v5M7 11h.01',
  park: 'M12 20v-6M12 4a5 5 0 0 0-3 9h6a5 5 0 0 0-3-9z',
  office: 'M7 20V5h10v15M10 9h.01M14 9h.01M10 13h.01M14 13h.01',
};
const spot = (
  rank: number,
  reachM: number,
  colours: Pair,
  sign: keyof typeof SIGNS,
  isSquare = false,
): Style => ({
  rank,
  sizePx: 12,
  weight: 600,
  reachM,
  badge: { colours, sign: SIGNS[sign], isSquare },
});

export const STYLES: Record<NameKind, Style> = {
  city: { rank: 0, sizePx: 21, weight: 800, reachM: 190_000, fromM: 2600 },
  // Green boards over the highway, for places beyond the map.
  sign: { rank: 0.5, sizePx: 14, weight: 800, reachM: 130_000, fromM: 400 },
  town: { rank: 0.8, sizePx: 15, weight: 700, reachM: 190_000, fromM: 1800 },
  station: spot(1, 15_000, TRANSPORT, 'train', true),
  busStation: spot(2, 9000, TRANSPORT, 'bus', true),
  suburb: { rank: 3, sizePx: 11.5, weight: 600, reachM: 34_000, fromM: 700, isArea: true },
  peak: spot(4, 26_000, FAITH, 'peak'),
  village: { rank: 5, sizePx: 12.5, weight: 600, reachM: 15_000 },
  // Roads and rivers are written along their lines. Their points only serve the search.
  river: { rank: 6, sizePx: 12, weight: 600, reachM: 0 },
  road: { rank: 6, sizePx: 12, weight: 600, reachM: 0 },
  hospital: spot(8, 2300, CARE, 'care'),
  sight: spot(9, 2600, SIGHT, 'star'),
  college: spot(9, 2900, LEARN, 'learn'),
  park: spot(10, 3600, GREEN, 'park'),
  temple: spot(12, 1400, FAITH, 'temple'),
  school: spot(13, 1400, LEARN, 'learn'),
  hotel: spot(14, 1600, SLEEP, 'hotel'),
  food: spot(15, 1600, EAT, 'food'),
  shop: spot(15, 1600, SHOP, 'shop'),
  fuel: spot(17, 1300, PLAIN, 'fuel'),
  bank: spot(18, 1100, PLAIN, 'bank'),
  office: spot(18, 1100, PLAIN, 'office'),
  busStop: spot(16, 1700, TRANSPORT, 'bus', true),
};

/** From how far away the name of a road or river is written, and how large. */
export const WAY_STYLES: Record<LineKind, { reachM: number; sizePx: number }> = {
  trunk: { reachM: 9000, sizePx: 12.5 },
  primary: { reachM: 8000, sizePx: 12.5 },
  secondary: { reachM: 6500, sizePx: 12 },
  tertiary: { reachM: 4200, sizePx: 11.5 },
  street: { reachM: 2100, sizePx: 11.5 },
  service: { reachM: 0, sizePx: 11 },
  path: { reachM: 0, sizePx: 11 },
  river: { reachM: 32_000, sizePx: 12.5 },
  stream: { reachM: 6000, sizePx: 11.5 },
  rail: { reachM: 0, sizePx: 11 },
};
/** Numbers of highways are shown from further away than their names. */
export const NUMBER_REACH_M = 60_000;
