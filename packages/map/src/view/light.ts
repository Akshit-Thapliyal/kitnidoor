import type { Vector } from '../camera.ts';

const COLOURS = {
  skyTop: ['#030b16', '#4a5a9c', '#5fb4dd'],
  skyLow: ['#0d3340', '#ffb389', '#e2f1ee'],
  sun: ['#7fa6c4', '#ffb98a', '#fff6e2'],
  ambient: ['#5c7f92', '#8c84a8', '#8fa6b4'],
  valley: ['#0b2530', '#d9b9a4', '#e4ecd3'],
  hill: ['#103a40', '#a99a8c', '#b9d6a2'],
  rock: ['#23505a', '#d4b09c', '#d9cbb0'],
  forest: ['#0a3433', '#5d7f73', '#6bab80'],
  green: ['#0f3f3b', '#93a07c', '#b7d69a'],
  water: ['#127086', '#7f9fc4', '#3fa9c9'],
  town: ['#ff9d3c', '#e9c3a8', '#e9ebe2'],
  street: ['#9a7440', '#f1dccd', '#ffffff'],
  major: ['#ffb63d', '#ffd08a', '#ffc53d'],
  trunk: ['#ff9a2e', '#ff9e5e', '#ff9f2f'],
  casing: ['#04161d', '#94766c', '#7f9a90'],
  wall: ['#1b4450', '#e0b9a3', '#f0e4d2'],
  roof: ['#1d4d59', '#f2cfb7', '#fffdf7'],
  side: ['#071c24', '#6d5157', '#a98d6d'],
  ink: ['#e6f4f2', '#2c2333', '#06343b'],
  halo: ['#04161d', '#ffe9da', '#ffffff'],
} as const;
type ColourName = keyof typeof COLOURS;
export type Colour = [number, number, number];

/** Everything that changes with the time of day. */
export type Light = Record<ColourName, Colour> & {
  /** Where the shading comes from. */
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
const step = (from: number, to: number, value: number) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

export function lightFor(sun: Vector): Light {
  const altitudeDeg = (Math.asin(sun[2]) * 180) / Math.PI;
  const darkness = 1 - step(-9, 1, altitudeDeg);
  const day = step(3, 24, altitudeDeg);
  const entries = Object.entries(COLOURS).map(([name, [night, dusk, noon]]) => {
    const [a, b, c] = [parse(night), parse(dusk), parse(noon)];
    const mixed = b.map((value, at) => {
      const lit = value + ((c[at] ?? 0) - value) * day;
      return lit + ((a[at] ?? 0) - lit) * darkness;
    });
    return [name, mixed];
  });
  // Shading from low light in the north-west is what map readers expect. By day the real sun
  // takes over, but never from so high or so low that the hills look flat or black.
  const flat = Math.hypot(sun[0], sun[1]) || 1;
  const rise = Math.min(1.1, Math.max(0.5, sun[2] / flat));
  const real: Vector = [sun[0] / flat, sun[1] / flat, rise];
  const moon: Vector = [-0.75, 0.66, 0.7];
  const towards = real.map((value, at) => value + ((moon[at] ?? 0) - value) * darkness);
  const length = Math.hypot(...towards);
  return {
    ...(Object.fromEntries(entries) as Record<ColourName, Colour>),
    towards: towards.map((value) => value / length) as Vector,
    sunPlace: sun,
    darkness,
  };
}

export const cssColour = (colour: Colour, alpha = 1) =>
  `rgb(${colour.map((value) => Math.round(value * 255)).join(' ')} / ${alpha})`;
