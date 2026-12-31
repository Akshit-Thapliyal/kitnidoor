import type { Lens } from '../camera.ts';
import type { MapName, NameKind } from '../city.ts';
import type { Ground } from '../ground.ts';
import { cssColour, type Light } from './light.ts';

interface Style {
  /** A smaller number wins where two names need the same space. */
  rank: number;
  sizePx: number;
  weight: number;
  /** Shown up to this distance from the camera. */
  reachM: number;
  /** Colour by day and at night. Without one it is ink. */
  dot?: [string, string];
}
const TRANSPORT: [string, string] = ['#0a6e6d', '#5fe0d4'];
const CARE: [string, string] = ['#c0392b', '#ff8f80'];
const PLACE: [string, string] = ['#8a5a00', '#ffcf6b'];
const STYLES: Record<NameKind, Style> = {
  city: { rank: 0, sizePx: 22, weight: 800, reachM: 70_000 },
  station: { rank: 1, sizePx: 13, weight: 600, reachM: 9_000, dot: TRANSPORT },
  busStation: { rank: 2, sizePx: 13, weight: 600, reachM: 9_000, dot: TRANSPORT },
  suburb: { rank: 3, sizePx: 15, weight: 600, reachM: 17_000 },
  peak: { rank: 4, sizePx: 13, weight: 600, reachM: 22_000, dot: PLACE },
  village: { rank: 5, sizePx: 13, weight: 600, reachM: 8_500 },
  river: { rank: 6, sizePx: 13, weight: 600, reachM: 9_000 },
  road: { rank: 7, sizePx: 12, weight: 600, reachM: 5_000 },
  sight: { rank: 8, sizePx: 12, weight: 600, reachM: 5_000, dot: PLACE },
  college: { rank: 9, sizePx: 12, weight: 600, reachM: 3_500, dot: PLACE },
  hospital: { rank: 10, sizePx: 12, weight: 600, reachM: 3_200, dot: CARE },
  busStop: { rank: 11, sizePx: 11, weight: 600, reachM: 2_000, dot: TRANSPORT },
};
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
  readonly #names: MapName[];
  readonly #ground: Ground;
  readonly #opacity = new Map<MapName, number>();
  readonly #widths = new Map<string, number>();
  language: 'en' | 'hi' = 'en';
  covered: readonly Box[] = [];
  pin: { x: number; y: number } | null = null;

  constructor(canvas: HTMLCanvasElement, names: readonly MapName[], ground: Ground) {
    this.#canvas = canvas;
    this.#ground = ground;
    this.#names = names
      .filter(({ name }) => name !== '')
      .sort((a, b) => STYLES[a.kind].rank - STYLES[b.kind].rank);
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

    // Names already on screen choose first, or two neighbours would take turns while moving.
    const isShown = (name: MapName) => (this.#opacity.get(name) ?? 0) > 0;
    const order = [...this.#names.filter(isShown), ...this.#names.filter((name) => !isShown(name))];
    order.sort((a, b) => STYLES[a.kind].rank - STYLES[b.kind].rank);
    for (const name of order) {
      const style = STYLES[name.kind];
      const [x, y] = name.at;
      const z = this.#ground.heightAt(x, y);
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
      const middle = seen.x + (style.dot ? textPx / 2 + 10 : 0);
      const box: Box = {
        left: middle - widePx / 2 - GAP_PX - (style.dot ? 12 : 0),
        right: middle + widePx / 2 + GAP_PX,
        top: seen.y - highPx / 2 - GAP_PX,
        bottom: seen.y + highPx / 2 + GAP_PX,
      };
      const isWanted =
        seen.depthM < style.reachM &&
        box.left > 0 &&
        box.right < width &&
        !taken.some((other) => overlaps(box, other)) &&
        !isHidden(lens, this.#ground, x, y, z + 25);
      if (isWanted) taken.push(box);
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
      if (style.dot) {
        paper.beginPath();
        paper.arc(0, 0, 4.5, 0, 2 * Math.PI);
        paper.fillStyle = style.dot[isDark ? 1 : 0];
        paper.strokeStyle = cssColour(light.halo);
        paper.lineWidth = 2.5;
        paper.stroke();
        paper.fill();
        paper.textAlign = 'left';
        paper.translate(10, 0);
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
    paper.save();
    paper.translate(seen.x, seen.y);
    paper.fillStyle = 'rgb(0 0 0 / 0.28)';
    paper.beginPath();
    paper.ellipse(0, 0, 8, 3.5, 0, 0, 2 * Math.PI);
    paper.fill();
    paper.fillStyle = '#ffbf2f';
    paper.strokeStyle = '#06343b';
    paper.lineWidth = 2.5;
    paper.beginPath();
    paper.moveTo(0, 0);
    paper.bezierCurveTo(-5, -12, -14, -17, -14, -27);
    paper.arc(0, -27, 14, Math.PI, 0);
    paper.bezierCurveTo(14, -17, 5, -12, 0, 0);
    paper.fill();
    paper.stroke();
    paper.fillStyle = '#06343b';
    paper.beginPath();
    paper.arc(0, -27, 5, 0, 2 * Math.PI);
    paper.fill();
    paper.restore();
  }
}
