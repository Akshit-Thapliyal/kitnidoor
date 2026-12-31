import type { Lens } from '../camera.ts';
import type { MapName, NameKind } from '../format.ts';
import type { Ground } from '../ground.ts';
import type { MapMark, MapPath } from '../path.ts';
import { cssColour, type Light } from './light.ts';

interface Style {
  /** A smaller number wins where two names need the same space. */
  rank: number;
  sizePx: number;
  weight: number;
  /** Shown up to this distance from the camera. */
  reachM: number;
  /** Closer than this, the reader is inside it and needs no name. */
  fromM?: number;
  /** A coloured badge with a sign, by day and at night. */
  badge?: { colours: [string, string]; sign: string };
}
const TRANSPORT: [string, string] = ['#0a6e6d', '#3fbfb3'];
const CARE: [string, string] = ['#c0392b', '#ff7f6e'];
const LEARN: [string, string] = ['#5b4fb5', '#a99cff'];
const PLACE: [string, string] = ['#8a5a00', '#f0b84a'];
const EAT: [string, string] = ['#c4591a', '#ff9c5c'];
const SHOP: [string, string] = ['#2f6fb0', '#79b8f5'];
const GREEN: [string, string] = ['#2f7d3b', '#7fd08a'];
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
const badge = (colours: [string, string], sign: keyof typeof SIGNS) => ({
  colours,
  sign: SIGNS[sign],
});
const spot = (
  rank: number,
  reachM: number,
  colours: [string, string],
  sign: keyof typeof SIGNS,
) => ({
  rank,
  sizePx: 12,
  weight: 600,
  reachM,
  badge: badge(colours, sign),
});
const STYLES: Record<NameKind, Style> = {
  city: { rank: 0, sizePx: 22, weight: 800, reachM: 120_000, fromM: 2200 },
  station: spot(1, 11_000, TRANSPORT, 'train'),
  busStation: spot(2, 11_000, TRANSPORT, 'bus'),
  suburb: { rank: 3, sizePx: 15, weight: 600, reachM: 16_000 },
  peak: spot(4, 26_000, PLACE, 'peak'),
  village: { rank: 5, sizePx: 13, weight: 600, reachM: 8_500 },
  river: { rank: 6, sizePx: 13, weight: 600, reachM: 12_000 },
  hospital: spot(7, 3_600, CARE, 'care'),
  sight: spot(8, 5_000, PLACE, 'star'),
  road: { rank: 9, sizePx: 12, weight: 600, reachM: 4_500 },
  college: spot(10, 3_800, LEARN, 'learn'),
  park: spot(11, 2_800, GREEN, 'park'),
  temple: spot(12, 2_300, PLACE, 'temple'),
  school: spot(13, 2_100, LEARN, 'learn'),
  hotel: spot(14, 2_000, SHOP, 'hotel'),
  food: spot(15, 1_900, EAT, 'food'),
  shop: spot(16, 1_900, SHOP, 'shop'),
  fuel: spot(17, 2_000, TRANSPORT, 'fuel'),
  bank: spot(18, 1_700, SHOP, 'bank'),
  office: spot(19, 1_700, LEARN, 'office'),
  busStop: spot(20, 2_000, TRANSPORT, 'bus'),
};
const BADGE_PX = 9;
const FADE_MS = 220;
const GAP_PX = 6;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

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
  readonly #names: { name: MapName; z: number }[];
  readonly #signs = new Map<string, Path2D>();
  /** Where names stand now, to answer touches. */
  #shown: { name: MapName; box: Box }[] = [];
  readonly #ground: Ground;
  readonly #opacity = new Map<MapName, number>();
  readonly #widths = new Map<string, number>();
  language: 'en' | 'hi' = 'en';
  covered: readonly Box[] = [];
  pin: { x: number; y: number } | null = null;
  marks: readonly MapMark[] = [];
  paths: readonly MapPath[] = [];
  /** Where the notes of paths stand now, to answer touches. */
  #notes: { id: string; box: Box }[] = [];
  /** Where the reader is. */
  self: { x: number; y: number; accuracyM: number } | null = null;

  constructor(canvas: HTMLCanvasElement, names: readonly MapName[], ground: Ground) {
    this.#canvas = canvas;
    this.#ground = ground;
    this.#names = names
      .filter(({ name }) => name !== '')
      .sort((a, b) => STYLES[a.kind].rank - STYLES[b.kind].rank)
      .map((name) => ({ name, z: 0 }));
    this.measureGround();
  }

  /** Finer heights may have arrived. */
  measureGround(): void {
    for (const entry of this.#names) entry.z = this.#ground.heightAt(...entry.name.at);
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
    let isFading = false;

    this.#shown = [];
    this.#drawSelf(paper, lens);
    this.#drawMarks(paper, lens, light, taken);
    this.#drawNotes(paper, lens, isDark, taken);

    const [ex, ey, ez] = lens.eye;
    const near = this.#names.filter(({ name, z }) => {
      const awayM = Math.hypot(name.at[0] - ex, name.at[1] - ey, z - ez);
      return awayM < STYLES[name.kind].reachM * 1.1 || this.#opacity.has(name);
    });
    // Names already on screen choose first, or two neighbours would take turns while moving.
    const order = [
      ...near.filter(({ name }) => this.#opacity.has(name)),
      ...near.filter(({ name }) => !this.#opacity.has(name)),
    ];
    order.sort((a, b) => STYLES[a.name.kind].rank - STYLES[b.name.kind].rank);
    for (const { name, z } of order) {
      const style = STYLES[name.kind];
      const [x, y] = name.at;
      const seen = lens.project([x, y, z + 12]);
      const before = this.#opacity.get(name) ?? 0;
      if (!seen || seen.x < -80 || seen.x > width + 80 || seen.y < -20 || seen.y > height + 20) {
        this.#opacity.delete(name);
        continue;
      }
      const text = this.language === 'hi' && name.nameHi ? name.nameHi : name.name;
      const isRoad = name.kind === 'road' || name.kind === 'river';
      paper.font = `${style.weight} ${style.sizePx}px Mukta, sans-serif`;
      const key = paper.font + text;
      const textPx = this.#widths.get(key) ?? paper.measureText(text).width;
      this.#widths.set(key, textPx);
      const angle = isRoad ? this.#angleOnScreen(name, lens, z, seen) : 0;
      const widePx = Math.abs(Math.cos(angle)) * textPx + Math.abs(Math.sin(angle)) * style.sizePx;
      const highPx = Math.abs(Math.sin(angle)) * textPx + style.sizePx;
      const middle = seen.x + (style.badge ? textPx / 2 + BADGE_PX + 5 : 0);
      const box: Box = {
        left: middle - widePx / 2 - GAP_PX - (style.badge ? 2 * BADGE_PX + 5 : 0),
        right: middle + widePx / 2 + GAP_PX,
        top: seen.y - highPx / 2 - GAP_PX,
        bottom: seen.y + highPx / 2 + GAP_PX,
      };
      const isWanted =
        seen.depthM < style.reachM &&
        seen.depthM > (style.fromM ?? 0) &&
        box.left > 0 &&
        box.right < width &&
        !taken.some((other) => overlaps(box, other)) &&
        !isHidden(lens, this.#ground, x, y, z + 25);
      if (isWanted) {
        taken.push(box);
        this.#shown.push({ name, box });
      }
      const change = passedMs / FADE_MS;
      const opacity = isWanted ? Math.min(1, before + change) : Math.max(0, before - change);
      if (opacity !== (isWanted ? 1 : 0)) isFading = true;
      if (opacity === 0) {
        this.#opacity.delete(name);
        continue;
      }
      this.#opacity.set(name, opacity);

      paper.save();
      paper.globalAlpha = opacity;
      paper.translate(seen.x, seen.y);
      if (style.badge) {
        this.#drawBadge(paper, style.badge.sign, style.badge.colours[isDark ? 1 : 0], light);
        paper.textAlign = 'left';
        paper.translate(BADGE_PX + 5, 0);
      } else {
        paper.textAlign = 'center';
        paper.rotate(angle);
      }
      paper.strokeStyle = cssColour(light.halo, 0.85);
      paper.lineWidth = 3.5;
      paper.strokeText(text, 0, 1);
      paper.fillStyle = cssColour(light.ink);
      if (name.kind === 'river') paper.fillStyle = isDark ? '#7fdcec' : '#0c6a80';
      paper.fillText(text, 0, 1);
      paper.restore();
    }
    this.#drawPin(paper, lens);
    return isFading;
  }

  #drawBadge(paper: CanvasRenderingContext2D, sign: string, colour: string, light: Light): void {
    paper.beginPath();
    paper.arc(0, 0, BADGE_PX, 0, 2 * Math.PI);
    paper.fillStyle = colour;
    paper.strokeStyle = cssColour(light.halo);
    paper.lineWidth = 3;
    paper.stroke();
    paper.fill();
    const path = this.#signs.get(sign) ?? new Path2D(sign);
    this.#signs.set(sign, path);
    paper.save();
    paper.scale(0.54, 0.54);
    paper.translate(-12, -12);
    paper.strokeStyle = light.darkness > 0.5 ? '#04161d' : '#ffffff';
    paper.lineWidth = 2.4;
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

  /** The direction of a road as the camera sees it, turned so that nobody reads upside down. */
  #angleOnScreen(name: MapName, lens: Lens, z: number, seen: { x: number; y: number }): number {
    const turn = (name.angleDeg * Math.PI) / 180;
    const ahead = lens.project([
      name.at[0] + Math.cos(turn) * 30,
      name.at[1] + Math.sin(turn) * 30,
      z + 12,
    ]);
    if (!ahead) return 0;
    const angle = Math.atan2(ahead.y - seen.y, ahead.x - seen.x);
    if (angle > Math.PI / 2) return angle - Math.PI;
    return angle < -Math.PI / 2 ? angle + Math.PI : angle;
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
