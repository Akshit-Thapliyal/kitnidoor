/** Spreads values over their surroundings, so that single points become a smooth density. */
export function blur(values: Float32Array, size: number, radius: number): Float32Array {
  let from = values;
  // Three plain averages in a row come close to a bell curve.
  for (let pass = 0; pass < 3; pass++) {
    for (const [step, line] of [
      [1, size],
      [size, 1],
    ] as const) {
      const to = new Float32Array(from.length);
      for (let index = 0; index < size; index++) {
        let sum = 0;
        const value = (at: number) =>
          at < 0 || at >= size ? 0 : (from[index * line + at * step] ?? 0);
        for (let at = -radius; at < radius; at++) sum += value(at);
        for (let at = 0; at < size; at++) {
          sum += value(at + radius) - value(at - radius - 1);
          to[index * line + at * step] = sum / (2 * radius + 1);
        }
      }
      from = to;
    }
  }
  return from;
}
