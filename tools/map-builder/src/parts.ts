/**
 * The largest set of places that can all reach each other along one-way links (Tarjan's method).
 * Written with its own stack: a road network is far too deep for functions that call themselves.
 */
export function largestPart(links: readonly (readonly [number, number])[]): Set<number> {
  const next = new Map<number, number[]>();
  for (const [from, to] of links) {
    const targets = next.get(from);
    if (targets) targets.push(to);
    else next.set(from, [to]);
    if (!next.has(to)) next.set(to, []);
  }
  const found = new Map<number, number>();
  const low = new Map<number, number>();
  const waiting: number[] = [];
  const isWaiting = new Set<number>();
  let largest = new Set<number>();
  for (const start of next.keys()) {
    if (found.has(start)) continue;
    const trail = [{ place: start, tried: 0 }];
    while (trail.length > 0) {
      const step = trail.at(-1)!;
      const { place } = step;
      if (step.tried === 0) {
        found.set(place, found.size);
        low.set(place, found.get(place)!);
        waiting.push(place);
        isWaiting.add(place);
      }
      const target = next.get(place)![step.tried++];
      if (target !== undefined) {
        if (!found.has(target)) trail.push({ place: target, tried: 0 });
        else if (isWaiting.has(target))
          low.set(place, Math.min(low.get(place)!, found.get(target)!));
        continue;
      }
      trail.pop();
      const above = trail.at(-1);
      if (above) low.set(above.place, Math.min(low.get(above.place)!, low.get(place)!));
      if (low.get(place) !== found.get(place)) continue;
      const part = new Set<number>();
      for (;;) {
        const member = waiting.pop()!;
        isWaiting.delete(member);
        part.add(member);
        if (member === place) break;
      }
      if (part.size > largest.size) largest = part;
    }
  }
  return largest;
}
