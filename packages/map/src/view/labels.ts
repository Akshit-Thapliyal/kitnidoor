import { anchorsAlong, lettersAlong, type Letter, type Spot } from '../alongLine.ts';
import type { Lens } from '../camera.ts';
import type { MapName, NamedWay } from '../format.ts';
import type { Ground } from '../ground.ts';
import type { MapMark, MapPath } from '../path.ts';
import { cssColour, type Light } from './light.ts';
import { NUMBER_REACH_M, STYLES, WAY_STYLES } from './signs.ts';

const BADGE_PX = 9;
const FADE_MS = 200;
const GAP_PX = 5;
/** Longer names are written in two lines. */
const WIDE_PX = 104;
const LINE_HEIGHT = 1.12;
/** Between two names of the same road, and between two of its numbers. */
const NAME_EVERY_PX = 300;
const NUMBER_EVERY_PX = 380;
/** The same words closer than this are only noise, as on the two sides of a divided road. */
const REPEAT_PX = 210;
/** How far up in the order one point of fame lifts a place. */
const FAME_RANKS = 1.6;

interface Entry {
  name: MapName;
  z: number;
  rank: number;
  reachM: number;
}
interface Way extends NamedWay {
  zs: number[];
  /** How far along the line each point is. */
  lengths: number[];
  box: Box;
  /** What a touch on the name answers. */
  touched: MapName;
}
interface Text {
  lines: string[];
  widePx: number;
}
/** What is needed to draw one picture. */
interface Picture {
  paper: CanvasRenderingContext2D;
  lens: Lens;
  light: Light;
  isDark: boolean;
  isTilted: boolean;
  taken: Box[];
  change: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const isTown = ({ kind }: MapName) => kind === 'city' || kind === 'town';

/** Is there a hill between the eye and a place? */
export function isHidden(lens: Lens, ground: Ground, x: number, y: number, z: number): boolean {
  const [ex, ey, ez] = lens.eye;
  for (let step = 1; step < 24; step++) {
    const share = step / 24;
    const heightM = ez + (z - ez) * share;
    if (ground.heightAt(ex + (x - ex) * share, ey + (y - ey) * share) > heightM) return true;
  }
  return false;
}

/** Writes names on a plain canvas above the map. The browser knows how to shape Hindi letters. */
export class Labels {
  readonly #canvas: HTMLCanvasElement;
  readonly #names: Entry[];
  readonly #ways: Way[];
  readonly #signs = new Map<string, Path2D>();
  /** Where names stand now, to answer touches. */
  #shown: { name: MapName; box: Box }[] = [];
  readonly #ground: Ground;
  /** How visible each name is. Names fade in and out. */
  readonly #opacity = new Map<MapName | string, number>();
  readonly #texts = new Map<string, Text>();
  readonly #ends = new Map<string, { parts: string[]; ends: number[] }>();
  #isFading = false;
  language: 'en' | 'hi' = 'en';
  covered: readonly Box[] = [];
  pin: { x: number; y: number } | null = null;
  marks: readonly MapMark[] = [];
  paths: readonly MapPath[] = [];
  /** Where the notes of paths stand now, to answer touches. */
  #notes: { id: string; box: Box }[] = [];
  /** Where the reader is. */
  self: { x: number; y: number; accuracyM: number } | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    names: readonly MapName[],
    ways: readonly NamedWay[],
    ground: Ground,
  ) {
    this.#canvas = canvas;
    this.#ground = ground;
    this.#names = names
      .filter(({ name, kind }) => name !== '' && STYLES[kind].reachM > 0)
      .map((name) => {
        const { rank, reachM, badge } = STYLES[name.kind];
        if (!badge) return { name, z: 0, rank: rank - name.fame / 20, reachM };
        // Roads and areas keep their place before all single places, however famous.
        const famous = Math.max(6.5, rank - name.fame * FAME_RANKS);
        const known = { rank: rank < 7 ? rank : famous, reachM: reachM * (1 + name.fame * 0.34) };
        return { name, z: 0, ...known };
      })
      .sort((a, b) => a.rank - b.rank);
    this.#ways = ways
      .filter(({ kind, points }) => WAY_STYLES[kind].reachM > 0 && points.length > 1)
      .map(wayOf);
    this.measureGround();
  }

  /** Finer heights may have arrived. */
  measureGround(): void {
    for (const entry of this.#names) entry.z = this.#ground.heightAt(...entry.name.at);
    for (const way of this.#ways) {
      way.zs = way.points.map(([x, y]) => this.#ground.heightAt(x, y));
    }
  }

  nameAt(px: number, py: number): MapName | null {
    const found = this.#shown.find(
      ({ box }) => px >= box.left && px <= box.right && py >= box.top && py <= box.bottom,
    );
    return found?.name ?? null;
  }

  /** The path whose note is here. */
  pathAt(px: number, py: number): string | null {
    const found = this.#notes.find(
      ({ box }) => px >= box.left && px <= box.right && py >= box.top && py <= box.bottom,
    );
    return found?.id ?? null;
  }

  /** Returns true while a name is still fading in or out. */
  draw(lens: Lens, light: Light, ratio: number, passedMs: number): boolean {
    const paper = this.#canvas.getContext('2d');
    if (!paper) return false;
    const { width, height } = lens;
    this.#canvas.width = Math.round(width * ratio);
    this.#canvas.height = Math.round(height * ratio);
    paper.scale(ratio, ratio);
    paper.lineJoin = 'round';
    paper.textBaseline = 'middle';
    const isDark = light.darkness > 0.5;
    const taken: Box[] = [...this.covered];
    this.#isFading = false;

    this.#shown = [];
    this.#drawSelf(paper, lens);
    this.#drawMarks(paper, lens, light, taken);
    this.#drawNotes(paper, lens, isDark, taken);

    const isTilted = lens.forward[2] > -0.99;
    const change = passedMs / FADE_MS;
    const picture: Picture = { paper, lens, light, isDark, isTilted, taken, change };
    const [ex, ey, ez] = lens.eye;
    const near = this.#names.filter(({ name, z, reachM }) => {
      const awayM = Math.hypot(name.at[0] - ex, name.at[1] - ey, z - ez);
      return awayM < reachM * 1.1 || this.#opacity.has(name);
    });
    // Names already on screen choose first, or two neighbours would take turns while moving.
    const order = [
      ...near.filter(({ name }) => this.#opacity.has(name)),
      ...near.filter(({ name }) => !this.#opacity.has(name)),
    ].sort((a, b) => a.rank - b.rank);
    // Towns and areas, then roads, then single places.
    const firstSpot = order.findIndex(({ rank }) => rank >= 6.5);
    const areas = firstSpot < 0 ? order : order.slice(0, firstSpot);
    for (const entry of areas) this.#drawName(picture, entry);
    this.#drawWays(picture);
    for (const entry of order.slice(areas.length)) this.#drawName(picture, entry);
    this.#drawPin(paper, lens);
    return this.#isFading;
  }

  /** How visible something is now, on its way in or out. */
  #fade(key: MapName | string, isWanted: boolean, change: number): number {
    const before = this.#opacity.get(key) ?? 0;
    const opacity = isWanted ? Math.min(1, before + change) : Math.max(0, before - change);
    if (opacity !== (isWanted ? 1 : 0)) this.#isFading = true;
    if (opacity === 0) this.#opacity.delete(key);
    else this.#opacity.set(key, opacity);
    return opacity;
  }

  /** Cuts a long name into two lines of about the same length. */
  #textOf(paper: CanvasRenderingContext2D, text: string, isWhole: boolean): Text {
    const key = `${paper.font}|${paper.letterSpacing}|${text}`;
    const known = this.#texts.get(key);
    if (known) return known;
    const wide = (part: string) => paper.measureText(part).width;
    let best: Text = { lines: [text], widePx: wide(text) };
    if (!isWhole && best.widePx > WIDE_PX) {
      const words = text.split(' ');
      for (let cut = 1; cut < words.length; cut++) {
        const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
        const widePx = Math.max(...lines.map(wide));
        if (widePx < best.widePx) best = { lines, widePx };
      }
    }
    this.#texts.set(key, best);
    return best;
  }

  /** A board as over the highways of India, with an arrow that shows where the road goes. */
  #drawSign({ paper, lens, taken, change }: Picture, { name, z, reachM }: Entry): void {
    const [x, y] = name.at;
    const turn = (name.angleDeg * Math.PI) / 180;
    const [seen, ahead] = [0, 400].map((awayM) =>
      lens.project([x + Math.cos(turn) * awayM, y + Math.sin(turn) * awayM, z]),
    );
    if (!seen || !ahead) {
      this.#opacity.delete(name);
      return;
    }
    const { weight, sizePx, fromM = 0 } = STYLES.sign;
    const text = this.language === 'hi' ? name.nameHi : name.name;
    paper.font = `${weight} ${sizePx}px Mukta, sans-serif`;
    const wide = paper.measureText(text).width + 44;
    const box = {
      left: seen.x - wide / 2,
      right: seen.x + wide / 2,
      top: seen.y - 15,
      bottom: seen.y + 15,
    };
    const isWanted =
      seen.depthM < reachM &&
      seen.depthM > fromM &&
      box.left > 0 &&
      box.right < lens.width &&
      box.top > 0 &&
      box.bottom < lens.height &&
      !taken.some((other) => overlaps(box, other));
    const opacity = this.#fade(name, isWanted, change);
    if (isWanted) taken.push(box);
    if (opacity === 0) return;
    paper.save();
    paper.globalAlpha = opacity;
    paper.fillStyle = '#0b7a4b';
    paper.strokeStyle = '#ffffff';
    paper.beginPath();
    paper.roundRect(box.left, box.top, wide, 30, 6);
    paper.shadowColor = 'rgb(0 20 26 / 0.35)';
    paper.shadowBlur = 8;
    paper.fill();
    paper.shadowColor = 'transparent';
    paper.beginPath();
    paper.roundRect(box.left + 2.5, box.top + 2.5, wide - 5, 25, 4);
    paper.lineWidth = 1.5;
    paper.stroke();
    paper.fillStyle = '#ffffff';
    paper.textAlign = 'left';
    paper.fillText(text, box.left + 11, seen.y + 1);
    paper.translate(box.right - 18, seen.y);
    paper.rotate(Math.atan2(ahead.y - seen.y, ahead.x - seen.x));
    paper.lineWidth = 2.4;
    paper.lineCap = 'round';
    paper.stroke(new Path2D('M-7 0H7M2 -5L7 0L2 5'));
    paper.restore();
  }

  #drawName(picture: Picture, entry: Entry): void {
    if (entry.name.kind === 'sign') {
      this.#drawSign(picture, entry);
      return;
    }
    const { name, z, reachM } = entry;
    const { paper, lens, light, isDark, taken } = picture;
    const { width, height } = lens;
    const style = STYLES[name.kind];
    const [x, y] = name.at;
    const seen = lens.project([x, y, z + 6]);
    if (!seen || seen.x < -80 || seen.x > width + 80 || seen.y < -20 || seen.y > height + 20) {
      this.#opacity.delete(name);
      return;
    }
    const isHindi = this.language === 'hi' && name.nameHi !== '';
    const written = isHindi ? name.nameHi : name.name;
    const isCapitals = style.isArea === true && !isHindi;
    paper.font = `${style.weight} ${style.sizePx}px Mukta, sans-serif`;
    paper.letterSpacing = isCapitals ? '1.1px' : '0px';
    const text = this.#textOf(paper, isCapitals ? written.toUpperCase() : written, isTown(name));
    const linePx = style.sizePx * LINE_HEIGHT;
    const highPx = text.lines.length * linePx;
    const isNear = seen.depthM < reachM && seen.depthM > (style.fromM ?? 0);
    const isOpen = isNear && !(picture.isTilted && isHidden(lens, this.#ground, x, y, z + 25));

    // A city is written in both alphabets, as on its signs.
    const other = isTown(name) && !isHindi ? name.nameHi : '';
    /** Around a place for the text, with its middle left, right or below of the sign. */
    const boxAt = (side: -1 | 0 | 1): Box => {
      const middle = style.badge && side !== 0 ? side * (BADGE_PX + 4 + text.widePx / 2) : 0;
      const down = style.badge && side === 0 ? BADGE_PX + 3 + highPx / 2 : 0;
      return {
        left: seen.x + middle - text.widePx / 2 - GAP_PX,
        right: seen.x + middle + text.widePx / 2 + GAP_PX,
        top: seen.y + down - highPx / 2 - 3,
        bottom: seen.y + down + highPx / 2 + (other ? 17 : 3),
      };
    };
    const isFree = (box: Box) =>
      box.left > 0 && box.right < width && !taken.some((other) => overlaps(box, other));
    const sign: Box = {
      left: seen.x - BADGE_PX - 3,
      right: seen.x + BADGE_PX + 3,
      top: seen.y - BADGE_PX - 3,
      bottom: seen.y + BADGE_PX + 3,
    };
    const hasRoom = isOpen && (!style.badge || isFree(sign));
    const side = hasRoom
      ? (style.badge ? ([1, -1, 0] as const) : ([0] as const)).find((one) => isFree(boxAt(one)))
      : undefined;
    const opacity = this.#fade(name, side !== undefined, picture.change);
    if (side !== undefined) {
      const box = boxAt(side);
      taken.push(box);
      if (style.badge) taken.push(sign);
      this.#shown.push({
        name,
        box: style.badge
          ? {
              left: Math.min(box.left, sign.left),
              right: Math.max(box.right, sign.right),
              top: Math.min(box.top, sign.top),
              bottom: Math.max(box.bottom, sign.bottom),
            }
          : box,
      });
    }
    const colour = style.badge?.colours[isDark ? 1 : 0];
    if (opacity < 1 && colour && hasRoom && seen.depthM < reachM * 0.8) {
      // No room for its name. A dot still says that something is there.
      this.#drawDot(paper, seen, colour, light, 1 - opacity);
      if (side === undefined) taken.push({ ...sign });
    }
    if (opacity === 0) return;

    paper.save();
    paper.globalAlpha = opacity;
    paper.translate(seen.x, seen.y);
    if (style.badge && colour) this.#drawBadge(paper, style.badge, colour, light);
    const at = side ?? 1;
    paper.textAlign = at === 0 || !style.badge ? 'center' : at > 0 ? 'left' : 'right';
    const startX = style.badge ? at * (BADGE_PX + 5) : 0;
    const startY = style.badge && at === 0 ? BADGE_PX + 3 + linePx / 2 : (linePx - highPx) / 2;
    paper.strokeStyle = cssColour(light.halo, 0.9);
    paper.lineWidth = 3.2;
    paper.fillStyle = colour ?? cssColour(isTown(name) ? light.ink : light.inkSoft);
    for (const [index, line] of text.lines.entries()) {
      paper.strokeText(line, startX, startY + index * linePx + 1);
      paper.fillText(line, startX, startY + index * linePx + 1);
    }
    if (other) {
      paper.font = '600 13px Mukta, sans-serif';
      paper.fillStyle = cssColour(light.inkSoft);
      paper.strokeText(other, 0, highPx / 2 + 8);
      paper.fillText(other, 0, highPx / 2 + 8);
    }
    paper.restore();
    paper.letterSpacing = '0px';
  }

  #drawDot(
    paper: CanvasRenderingContext2D,
    { x, y }: Spot,
    colour: string,
    light: Light,
    opacity: number,
  ): void {
    paper.save();
    paper.globalAlpha = opacity * 0.85;
    paper.beginPath();
    paper.arc(x, y, 3, 0, 2 * Math.PI);
    paper.fillStyle = colour;
    paper.strokeStyle = cssColour(light.halo);
    paper.lineWidth = 2.5;
    paper.stroke();
    paper.fill();
    paper.restore();
  }

  // --- Names and numbers along roads and rivers ---

  #drawWays(picture: Picture): void {
    const { lens, light } = picture;
    const [ex, ey] = lens.eye;
    const eyeUpM = lens.eye[2] - this.#ground.heightAt(ex, ey);
    const repeated = new Map<string, Spot[]>();
    for (const way of this.#ways) {
      const { box, kind } = way;
      const { reachM, sizePx } = WAY_STYLES[kind];
      const awayX = Math.max(0, box.left - ex, ex - box.right);
      const awayY = Math.max(0, box.top - ey, ey - box.bottom);
      const awayM = Math.hypot(awayX, awayY, eyeUpM);
      const hasNumber = way.ref !== '' && awayM < NUMBER_REACH_M;
      if (awayM > reachM && !hasNumber) continue;
      const isWater = kind === 'river' || kind === 'stream';
      const colour = isWater ? (picture.isDark ? '#6fb9d3' : '#2f7d9e') : cssColour(light.inkSoft);
      if (hasNumber) this.#drawNumbers(picture, way, awayM, repeated);
      const text = this.language === 'hi' && way.nameHi ? way.nameHi : way.name;
      if (text === '' || awayM > reachM) continue;
      picture.paper.font = `600 ${sizePx}px Mukta, sans-serif`;
      const { parts, ends } = this.#partsOf(picture.paper, text);
      const widePx = ends.at(-1) ?? 0;
      const metresPerPx = awayM / lens.focalPx;
      if ((way.lengths.at(-1) ?? 0) < widePx * metresPerPx) continue;
      for (const atM of anchorsAlong(way.lengths.at(-1) ?? 0, NAME_EVERY_PX * metresPerPx, 0.5)) {
        const line = this.#stretch(way, atM, widePx / 2 + 12, lens);
        if (!line || line.depthM > reachM) continue;
        const letters = lettersAlong(line.points, line.middlePx, ends);
        if (!letters) continue;
        this.#drawAlong(picture, {
          way,
          key: `${text}|${Math.round(way.box.left)}|${Math.round(atM)}`,
          text,
          parts,
          letters,
          sizePx,
          colour,
          repeated,
        });
      }
    }
  }

  /** The letters of a text and where each ends. Signs that belong together in Hindi stay together. */
  #partsOf(paper: CanvasRenderingContext2D, text: string) {
    const key = paper.font + text;
    const known = this.#ends.get(key);
    if (known) return known;
    const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map(
      ({ segment }) => segment,
    );
    let start = '';
    const ends = parts.map((part) => paper.measureText((start += part)).width);
    this.#ends.set(key, { parts, ends });
    return { parts, ends };
  }

  /** The part of a road around a place on it, in pixels, long enough for a text. */
  #stretch(way: Way, atM: number, reachPx: number, lens: Lens) {
    const { lengths, points, zs } = way;
    const after = Math.max(
      1,
      lengths.findIndex((lengthM) => lengthM >= atM),
    );
    const [low = 0, high = 0] = [lengths[after - 1], lengths[after]];
    const share = high > low ? (atM - low) / (high - low) : 0;
    const [from, to] = [points[after - 1], points[after]];
    if (!from || !to) return null;
    const middle = lens.project([
      from[0] + (to[0] - from[0]) * share,
      from[1] + (to[1] - from[1]) * share,
      (zs[after - 1] ?? 0) * (1 - share) + (zs[after] ?? 0) * share,
    ]);
    if (!middle) return null;
    if (middle.x < -100 || middle.x > lens.width + 100) return null;
    if (middle.y < -100 || middle.y > lens.height + 100) return null;
    const walk = (start: number, step: 1 | -1) => {
      const found: Spot[] = [];
      let passedPx = 0;
      let last: Spot = middle;
      for (let index = start; index >= 0 && index < points.length; index += step) {
        const seen = lens.project([...points[index]!, zs[index] ?? 0]);
        if (!seen) break;
        passedPx += Math.hypot(seen.x - last.x, seen.y - last.y);
        found.push(seen);
        last = seen;
        if (passedPx > reachPx) break;
      }
      return { found, passedPx };
    };
    const back = walk(after - 1, -1);
    const ahead = walk(after, 1);
    const line: Spot[] = [...back.found.toReversed(), middle, ...ahead.found];
    return { points: line, middle, middlePx: back.passedPx, depthM: middle.depthM };
  }

  #drawAlong(
    { paper, light, lens, taken, change, isTilted }: Picture,
    label: {
      way: Way;
      key: string;
      text: string;
      parts: string[];
      letters: Letter[];
      sizePx: number;
      colour: string;
      repeated: Map<string, Spot[]>;
    },
  ): void {
    const { key, text, letters, sizePx, parts, repeated, way } = label;
    const half = sizePx * 0.55;
    const boxes = letters
      .filter((_, index) => index % 2 === 0 || index === letters.length - 1)
      .map(({ x, y }) => ({ left: x - half, right: x + half, top: y - half, bottom: y + half }));
    const middle = letters[letters.length >> 1]!;
    const others = repeated.get(text) ?? [];
    const isWanted =
      boxes.every((box) => box.left > 0 && box.right < lens.width) &&
      !others.some(({ x, y }) => Math.hypot(x - middle.x, y - middle.y) < REPEAT_PX) &&
      !boxes.some((box) => taken.some((other) => overlaps(box, other)));
    const opacity = this.#fade(key, isWanted, change);
    if (isWanted) {
      repeated.set(text, [...others, middle]);
      taken.push(...boxes);
      const edges = (side: 'left' | 'top') => boxes.map((box) => box[side]);
      this.#shown.push({
        name: way.touched,
        box: {
          left: Math.min(...edges('left')),
          right: Math.max(...edges('left')) + sizePx,
          top: Math.min(...edges('top')),
          bottom: Math.max(...edges('top')) + sizePx,
        },
      });
    }
    if (opacity === 0) return;
    paper.save();
    paper.globalAlpha = opacity * (isTilted ? 0.96 : 1);
    paper.textAlign = 'center';
    paper.strokeStyle = cssColour(light.halo, 0.92);
    paper.lineWidth = 3;
    paper.fillStyle = label.colour;
    const [first, last] = [letters[0]!, letters.at(-1)!];
    const isStraight = letters.every(({ angle }) => Math.abs(angle - first.angle) < 0.05);
    const write = (part: string, { x, y }: Spot, angle: number, isHalo: boolean) => {
      paper.save();
      paper.translate(x, y);
      paper.rotate(angle);
      if (isHalo) paper.strokeText(part, 0, 1);
      else paper.fillText(part, 0, 1);
      paper.restore();
    };
    // All halos first, or the halo of one letter would cover its neighbour.
    for (const isHalo of [true, false]) {
      if (isStraight) {
        // In one piece the letters keep the distances that their designer gave them.
        const centre = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
        write(text, centre, middle.angle, isHalo);
      } else for (const spot of letters) write(parts[spot.index] ?? '', spot, spot.angle, isHalo);
    }
    paper.restore();
  }

  /** The number of a highway on a small milestone: yellow on top for national ones, green for states. */
  #drawNumbers(
    { paper, lens, taken, change, isDark }: Picture,
    way: Way,
    awayM: number,
    repeated: Map<string, Spot[]>,
  ): void {
    const text = way.ref.replace(/^\D+/, '');
    const isNational = way.ref.startsWith('NH');
    const lengthM = way.lengths.at(-1) ?? 0;
    const metresPerPx = awayM / lens.focalPx;
    paper.font = '800 11px Mukta, sans-serif';
    const widePx = Math.max(20, paper.measureText(text).width + 9);
    if (lengthM < 60 * metresPerPx) return;
    for (const atM of anchorsAlong(lengthM, NUMBER_EVERY_PX * metresPerPx, 0.22)) {
      const line = this.#stretch(way, atM, 1, lens);
      if (!line) continue;
      const [x, y] = [Math.round(line.middle.x), Math.round(line.middle.y)];
      const box = {
        left: x - widePx / 2 - 3,
        right: x + widePx / 2 + 3,
        top: y - 13,
        bottom: y + 13,
      };
      const others = repeated.get(way.ref) ?? [];
      const isWanted =
        box.left > 0 &&
        box.right < lens.width &&
        !others.some((other) => Math.hypot(other.x - x, other.y - y) < REPEAT_PX) &&
        !taken.some((other) => overlaps(box, other));
      const key = `${way.ref}|${Math.round(way.box.left)}|${Math.round(atM)}`;
      const opacity = this.#fade(key, isWanted, change);
      if (isWanted) {
        repeated.set(way.ref, [...others, { x, y }]);
        taken.push(box);
      }
      if (opacity === 0) continue;
      paper.save();
      paper.globalAlpha = opacity;
      paper.translate(x - widePx / 2, y - 10);
      const stone = new Path2D();
      stone.roundRect(0, 0, widePx, 20, [7, 7, 3, 3]);
      paper.strokeStyle = isDark ? '#0e1c23' : '#8a8574';
      paper.lineWidth = isDark ? 2 : 1.6;
      paper.stroke(stone);
      paper.clip(stone);
      paper.fillStyle = isDark ? '#dfe5e2' : '#ffffff';
      paper.fillRect(0, 0, widePx, 20);
      paper.fillStyle = isNational ? '#f5b921' : '#3a9457';
      paper.fillRect(0, 0, widePx, 6);
      paper.fillStyle = '#26302f';
      paper.textAlign = 'center';
      paper.fillText(text, widePx / 2, 14);
      paper.restore();
    }
  }

  #drawBadge(
    paper: CanvasRenderingContext2D,
    { sign, isSquare }: { sign: string; isSquare: boolean },
    colour: string,
    light: Light,
  ): void {
    paper.beginPath();
    if (isSquare) paper.roundRect(-BADGE_PX + 0.5, -BADGE_PX + 0.5, 17, 17, 4.5);
    else paper.arc(0, 0, BADGE_PX, 0, 2 * Math.PI);
    paper.fillStyle = colour;
    paper.strokeStyle = cssColour(light.halo);
    paper.lineWidth = 2.6;
    paper.stroke();
    paper.fill();
    const path = this.#signs.get(sign) ?? new Path2D(sign);
    this.#signs.set(sign, path);
    paper.save();
    paper.scale(0.52, 0.52);
    paper.translate(-12, -12);
    paper.strokeStyle = light.darkness > 0.5 ? '#0e1c23' : '#ffffff';
    paper.lineWidth = 2.3;
    paper.lineCap = 'round';
    paper.stroke(path);
    paper.restore();
  }

  #drawMarks(paper: CanvasRenderingContext2D, lens: Lens, light: Light, taken: Box[]): void {
    for (const { at, kind, colour, label } of this.marks) {
      const seen = lens.project([at[0], at[1], this.#ground.heightAt(at[0], at[1])]);
      if (!seen) continue;
      if (kind === 'end') {
        this.#pinAt(paper, seen.x, seen.y, colour);
        taken.push({ left: seen.x - 18, right: seen.x + 18, top: seen.y - 46, bottom: seen.y + 6 });
        continue;
      }
      const radius = kind === 'start' ? 8 : 5.5;
      paper.beginPath();
      paper.arc(seen.x, seen.y, radius, 0, 2 * Math.PI);
      paper.fillStyle = '#ffffff';
      paper.strokeStyle = colour;
      paper.lineWidth = kind === 'start' ? 5 : 3.5;
      paper.fill();
      paper.stroke();
      const box = {
        left: seen.x - radius - 3,
        right: seen.x + radius + 3,
        top: seen.y - radius - 3,
        bottom: seen.y + radius + 3,
      };
      taken.push(box);
      if (label === '') continue;
      paper.font = '600 13px Mukta, sans-serif';
      const wide = paper.measureText(label).width;
      const beside = {
        left: box.right,
        right: box.right + wide + 8,
        top: seen.y - 10,
        bottom: seen.y + 10,
      };
      if (taken.some((other) => other !== box && overlaps(beside, other))) continue;
      taken.push(beside);
      paper.textAlign = 'left';
      paper.strokeStyle = cssColour(light.halo, 0.9);
      paper.lineWidth = 4;
      paper.strokeText(label, box.right + 3, seen.y + 1);
      paper.fillStyle = cssColour(light.ink);
      paper.fillText(label, box.right + 3, seen.y + 1);
    }
  }

  /** Times on the choices. A touch on one chooses it. */
  #drawNotes(paper: CanvasRenderingContext2D, lens: Lens, isDark: boolean, taken: Box[]): void {
    this.#notes = [];
    // The chosen one gets its place first.
    const order = [...this.paths].sort((a, b) => Number(a.isQuiet) - Number(b.isQuiet));
    for (const { id, note, isQuiet, colour } of order) {
      if (!note) continue;
      const [x, y] = note.at;
      const seen = lens.project([x, y, this.#ground.heightAt(x, y)]);
      if (!seen) continue;
      paper.font = `800 ${isQuiet ? 14 : 16}px Mukta, sans-serif`;
      const wide = paper.measureText(note.text).width + 22;
      const high = isQuiet ? 28 : 32;
      const box = {
        left: seen.x - wide / 2,
        right: seen.x + wide / 2,
        top: seen.y - high - 12,
        bottom: seen.y - 12,
      };
      if (this.#notes.some(({ box: other }) => overlaps(box, other))) continue;
      this.#notes.push({ id, box });
      taken.push(box);
      const fill = isQuiet ? (isDark ? '#12333b' : '#ffffff') : colour;
      paper.save();
      paper.shadowColor = 'rgb(0 20 26 / 0.35)';
      paper.shadowBlur = 10;
      paper.shadowOffsetY = 2;
      paper.fillStyle = fill;
      paper.beginPath();
      paper.roundRect(box.left, box.top, wide, high, high / 2);
      paper.moveTo(seen.x - 7, box.bottom - 1);
      paper.lineTo(seen.x, seen.y - 4);
      paper.lineTo(seen.x + 7, box.bottom - 1);
      paper.fill();
      paper.restore();
      const isLight = isQuiet ? !isDark : isDark;
      paper.fillStyle = isLight ? '#06343b' : '#ffffff';
      paper.textAlign = 'center';
      paper.fillText(note.text, seen.x, box.top + high / 2 + 1);
    }
  }

  /** A blue dot, with a circle as large as the device is unsure. */
  #drawSelf(paper: CanvasRenderingContext2D, lens: Lens): void {
    if (!this.self) return;
    const { x, y, accuracyM } = this.self;
    const seen = lens.project([x, y, this.#ground.heightAt(x, y)]);
    if (!seen) return;
    const radius = (accuracyM * lens.focalPx) / seen.depthM;
    paper.save();
    paper.translate(seen.x, seen.y);
    paper.fillStyle = 'rgb(38 120 240 / 0.18)';
    paper.beginPath();
    paper.ellipse(0, 0, radius, radius * Math.max(0.15, -lens.forward[2]), 0, 0, 2 * Math.PI);
    paper.fill();
    paper.fillStyle = '#2678f0';
    paper.strokeStyle = '#ffffff';
    paper.lineWidth = 3;
    paper.beginPath();
    paper.arc(0, 0, 8, 0, 2 * Math.PI);
    paper.fill();
    paper.stroke();
    paper.restore();
  }

  #drawPin(paper: CanvasRenderingContext2D, lens: Lens): void {
    if (!this.pin) return;
    const { x, y } = this.pin;
    const seen = lens.project([x, y, this.#ground.heightAt(x, y)]);
    if (!seen) return;
    this.#pinAt(paper, seen.x, seen.y, '#ffbf2f');
  }

  #pinAt(paper: CanvasRenderingContext2D, px: number, py: number, colour: string): void {
    paper.save();
    paper.translate(px, py);
    paper.fillStyle = 'rgb(0 0 0 / 0.28)';
    paper.beginPath();
    paper.ellipse(0, 0, 8, 3.5, 0, 0, 2 * Math.PI);
    paper.fill();
    paper.fillStyle = colour;
    paper.strokeStyle = colour === '#ffbf2f' ? '#06343b' : '#ffffff';
    paper.lineWidth = 2.5;
    paper.beginPath();
    paper.moveTo(0, 0);
    paper.bezierCurveTo(-5, -12, -14, -17, -14, -27);
    paper.arc(0, -27, 14, Math.PI, 0);
    paper.bezierCurveTo(14, -17, 5, -12, 0, 0);
    paper.fill();
    paper.stroke();
    paper.fillStyle = paper.strokeStyle;
    paper.beginPath();
    paper.arc(0, -27, 5, 0, 2 * Math.PI);
    paper.fill();
    paper.restore();
  }
}

function wayOf(way: NamedWay): Way {
  const lengths = [0];
  for (const [index, [x, y]] of way.points.slice(1).entries()) {
    const [fromX, fromY] = way.points[index] ?? [x, y];
    lengths.push((lengths.at(-1) ?? 0) + Math.hypot(x - fromX, y - fromY));
  }
  const xs = way.points.map(([x]) => x);
  const ys = way.points.map(([, y]) => y);
  const { name, nameHi, kind } = way;
  const at = way.points[way.points.length >> 1] ?? [0, 0];
  return {
    ...way,
    lengths,
    zs: [],
    box: {
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    },
    touched: {
      kind: kind === 'river' || kind === 'stream' ? 'river' : 'road',
      at,
      name: name || way.ref,
      nameHi,
      angleDeg: 0,
      fame: 0,
    },
  };
}
