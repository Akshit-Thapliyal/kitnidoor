/** Writing along a bent line, as on a road. Everything here is in pixels on the screen. */

export interface Spot {
  x: number;
  y: number;
}
export interface Letter extends Spot {
  /** Which part of the text. */
  index: number;
  /** In radians. */
  angle: number;
}

/** Between two letters a road may turn by this much. Sharper, and the word falls apart. */
const SHARPEST = 0.42;
/** A word is easy to read if it does not turn more than this from end to end. */
const MOST_TURN = 1.25;

/**
 * Places the parts of a text on a line, around the place that lies `middlePx` from its start.
 * `ends` holds where each part ends, measured from the start of the text. Returns null if the line
 * is too short or too bent for it. The text never stands on its head: then it runs the other way.
 */
export function lettersAlong(
  line: readonly Spot[],
  middlePx: number,
  ends: readonly number[],
): Letter[] | null {
  const widePx = ends.at(-1) ?? 0;
  const lengths = [0];
  for (const [index, to] of line.slice(1).entries()) {
    const from = line[index] ?? to;
    lengths.push((lengths.at(-1) ?? 0) + Math.hypot(to.x - from.x, to.y - from.y));
  }
  const wholePx = lengths.at(-1) ?? 0;
  const startPx = middlePx - widePx / 2;
  if (startPx < 0 || startPx + widePx > wholePx) return null;
  const at = (passedPx: number): Spot => {
    const index = Math.max(
      1,
      lengths.findIndex((lengthPx) => lengthPx >= passedPx),
    );
    const [from, to] = [line[index - 1], line[index]];
    if (!from || !to) return { x: 0, y: 0 };
    const [low = 0, high = 0] = [lengths[index - 1], lengths[index]];
    const share = high > low ? (passedPx - low) / (high - low) : 0;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  };
  const isBackwards = at(startPx).x > at(startPx + widePx).x;
  const letters: Letter[] = [];
  let first = 0;
  for (const [index, end] of ends.entries()) {
    const place = (px: number) => at(startPx + (isBackwards ? widePx - px : px));
    const middle = (first + end) / 2;
    // The direction over a little more than the letter itself, or small kinks make it shake.
    const reach = Math.max(5, (end - first) * 0.8);
    const before = place(Math.max(0, middle - reach));
    const after = place(Math.min(widePx, middle + reach));
    const angle = Math.atan2(after.y - before.y, after.x - before.x);
    letters.push({ index, ...place(middle), angle });
    first = end;
  }
  const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const angles = letters.map(({ angle }) => angle);
  for (const [index, angle] of angles.entries()) {
    if (turn(angle, angles[index - 1] ?? angle) > SHARPEST) return null;
    if (turn(angle, angles[0] ?? angle) > MOST_TURN) return null;
  }
  return letters;
}

/** Places for the same name along a long road: they stay where they are while the map moves. */
export function anchorsAlong(lengthM: number, leastM: number, shift: number): number[] {
  const everyM = 2 ** Math.ceil(Math.log2(leastM));
  const found: number[] = [];
  for (let at = everyM * shift; at < lengthM; at += everyM) found.push(at);
  return found.length > 0 ? found : [lengthM / 2];
}
