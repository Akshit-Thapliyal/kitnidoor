import type { Vector } from '../camera.ts';
import { AREA_KINDS, LINE_KINDS, type AreaKind, type LineKind } from '../format.ts';

/**
 * The colours of the map, by night and by day. The ground is quiet paper. Only what matters for a
 * trip has a strong colour: main roads are marigold, and lines and traffic lie on top of them.
 */
const COLOURS = {
  skyTop: ['#07121b', '#a9cbe0'],
  skyLow: ['#14262f', '#eaf0ee'],
  open: ['#12222a', '#f0f2e6'],
  town: ['#16262e', '#f1efe9'],
  wood: ['#12292a', '#d3e5c8'],
  bare: ['#1a272c', '#ece5d5'],
  snow: ['#22343d', '#fbfcfc'],
  contour: ['#2a3f45', '#a3b58f'],
  house: ['#21333c', '#e3dfd7'],
  houseEdge: ['#31464f', '#ccc6ba'],
  wall: ['#2a3f4a', '#f3f0ea'],
  roof: ['#2f4651', '#faf8f4'],
  leaf: ['#1b3a36', '#a6c696'],
  lamp: ['#ffc46b', '#ffffff'],
  ink: ['#dfe9ea', '#33413f'],
  inkSoft: ['#a9bcc0', '#5d6b68'],
  halo: ['#0e1c23', '#fdfcf9'],
} as const;
type ColourName = keyof typeof COLOURS;

const AREAS: Record<AreaKind, readonly [string, string]> = {
  park: ['#163630', '#c3e2b4'],
  pitch: ['#1a4036', '#b2d9a3'],
  campus: ['#1b2a33', '#efe9da'],
  hospital: ['#2b2a33', '#f8e6e2'],
  works: ['#1a2830', '#ebe9ee'],
  military: ['#1a2a2a', '#e9e7d6'],
  sand: ['#232d2e', '#f0e8d2'],
  wetland: ['#14302f', '#d3e6d3'],
  water: ['#0d3547', '#a5d2e6'],
  square: ['#1d2c33', '#ebe8e0'],
};
/** The road itself, and the thin line along its sides. */
const LINES: Record<
  LineKind,
  { fill: readonly [string, string]; side: readonly [string, string] }
> = {
  trunk: { fill: ['#8a6528', '#ffcf6e'], side: ['#0c181e', '#dca03a'] },
  primary: { fill: ['#6b5632', '#ffe7a9'], side: ['#0c181e', '#dfbe6c'] },
  secondary: { fill: ['#3f5660', '#ffffff'], side: ['#0c181e', '#c6c1b5'] },
  tertiary: { fill: ['#374c56', '#ffffff'], side: ['#0c181e', '#cbc6bb'] },
  street: { fill: ['#2c404a', '#ffffff'], side: ['#0c181e', '#d6d2c8'] },
  service: { fill: ['#263942', '#fdfcfa'], side: ['#0c181e', '#dedad1'] },
  path: { fill: ['#3a4f55', '#c6bda9'], side: ['#0c181e', '#dedad1'] },
  river: { fill: ['#0d3547', '#a5d2e6'], side: ['#0d3547', '#a5d2e6'] },
  stream: { fill: ['#0f3a4c', '#a5d2e6'], side: ['#0f3a4c', '#a5d2e6'] },
  rail: { fill: ['#4a5d64', '#b3b0ab'], side: ['#0c181e', '#b3b0ab'] },
};
export type Colour = [number, number, number];

/** Everything that changes with the time of day. */
export type Light = Record<ColourName, Colour> & {
  areas: Colour[];
  roads: Colour[];
  sides: Colour[];
  /** Light that comes from everywhere, and light that comes from the sun or moon. */
  ambient: Colour;
  sun: Colour;
  towards: Vector;
  sunPlace: Vector;
  /** 0 by day, 1 at night. */
  darkness: number;
};

const parse = (hex: string): Colour => [
  Number.parseInt(hex.slice(1, 3), 16) / 255,
  Number.parseInt(hex.slice(3, 5), 16) / 255,
  Number.parseInt(hex.slice(5, 7), 16) / 255,
];
const blend = (from: Colour, to: Colour, share: number) =>
  from.map((value, at) => value + ((to[at] ?? 0) - value) * share) as Colour;
const step = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

export function lightFor(sun: Vector): Light {
  const altitudeDeg = (Math.asin(sun[2]) * 180) / Math.PI;
  const darkness = 1 - step(-7, 1, altitudeDeg);
  const day = step(2, 22, altitudeDeg);
  const at = ([night, noon]: readonly [string, string]) =>
    blend(parse(noon), parse(night), darkness);
  const entries = Object.entries(COLOURS).map(([name, pair]) => [name, at(pair)]);
  // Level ground in the sun always comes out as its own colour by day. Evenings are warmer.
  const ambient = blend([0.78, 0.69, 0.75], [0.68, 0.72, 0.79], day);
  const glow = blend([0.42, 0.24, 0.1], [0.32, 0.28, 0.21], day);
  // Map readers expect light from the left. The real sun takes part, but never from so high or so
  // low that shadows vanish or cover the streets.
  const flat = Math.hypot(sun[0], sun[1]) || 1;
  const rise = Math.min(1.5, Math.max(0.75, sun[2] / flat));
  const real: Vector = [sun[0] / flat, sun[1] / flat, rise];
  const moon: Vector = [-0.75, 0.66, 1];
  const towards = real.map((value, axis) => value + ((moon[axis] ?? 0) - value) * darkness);
  const length = Math.hypot(...towards);
  const light = {
    ...(Object.fromEntries(entries) as Record<ColourName, Colour>),
    areas: AREA_KINDS.map((kind) => at(AREAS[kind])),
    roads: LINE_KINDS.map((kind) => at(LINES[kind].fill)),
    sides: LINE_KINDS.map((kind) => at(LINES[kind].side)),
    ambient: blend(ambient, [0.8, 0.84, 0.9], darkness),
    sun: blend(glow, [0.2, 0.18, 0.14], darkness),
    towards: towards.map((value) => value / length) as Vector,
    sunPlace: sun,
    darkness,
  };
  const dusk = (1 - day) * (1 - darkness);
  light.skyLow = blend(light.skyLow, [1, 0.83, 0.7], dusk * 0.8);
  light.skyTop = blend(light.skyTop, [0.47, 0.52, 0.72], dusk * 0.8);
  return light;
}

export const cssColour = (colour: Colour, alpha = 1) =>
  `rgb(${colour.map((value) => Math.round(value * 255)).join(' ')} / ${alpha})`;
