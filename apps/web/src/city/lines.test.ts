import type { MapName } from '@kitnidoor/map';
import { cityNetworkSchema, type CityRoute } from '@kitnidoor/shared';
import { describe, expect, it } from 'vitest';
import { projection } from './area.ts';
import example from './example-network.json';
import { between } from './drawn.ts';
import { linesOf, namedStops, wayBack } from './lines.ts';

const name = (kind: MapName['kind'], text: string, x: number, nameHi = ''): MapName => ({
  kind,
  at: [x, 0],
  name: text,
  nameHi,
  angleDeg: 0,
  fame: 0,
});
const stop = (x: number) => ({ at: [x, 0] as const }) as { at: [number, number] };

describe('names of stops', () => {
  it('uses what stands beside a stop, and the well known at the ends', () => {
    const names = [
      name('shop', 'Tea Shop', 5),
      name('sight', 'Selfie Wall', 10),
      name('sight', 'Clock Tower', 120, 'घंटाघर'),
      name('hospital', 'Doon Hospital', 1080),
      name('shop', 'Corner Shop', 1002),
      name('suburb', 'Rajpur', 5500),
    ];
    const found = namedStops([stop(0), stop(1000), stop(3000), stop(5000)], names);
    expect(found.map((each) => each?.name)).toEqual([
      'Clock Tower',
      'Corner Shop',
      undefined,
      'Rajpur',
    ]);
  });
  it('does not give one name to two stops in a row', () => {
    const names = [name('suburb', 'Rajpur', 0)];
    expect(namedStops([stop(0), stop(500), stop(900), stop(5000)], names).map(Boolean)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});

describe('lines of the city', () => {
  const { routes } = cityNetworkSchema.parse(example);
  const lines = linesOf(routes, []);

  it('says that the example is invented', () => {
    expect(example.isSimulated).toBe(true);
  });
  it('has every stop on its line, in order', () => {
    for (const { line, stops } of lines) {
      expect(stops[0]!.index).toBe(0);
      expect(stops.at(-1)!.index).toBe(line.length - 1);
      for (const [index, each] of stops.entries()) {
        expect(line[each.index]).toEqual(each.at);
        expect(each.afterS).toBeGreaterThanOrEqual(stops[index - 1]?.afterS ?? 0);
      }
    }
  });
  it('finds the way back, and never the same line', () => {
    const [line] = lines.filter(({ sign }) => sign === 'A');
    const back = wayBack(line!, lines)!;
    expect(back.sign).toBe('A');
    expect(back).not.toBe(line);
    expect(wayBack(back, lines)).toBe(line);
  });
  it('cuts out the ridden part of a line', () => {
    const [line] = lines;
    const part = between(line!, 2, 4);
    expect(part[0]).toEqual(line!.stops[2]!.at);
    expect(part.at(-1)).toEqual(line!.stops[4]!.at);
  });
  it('counts a usual wait, and says so, when nobody told theirs', () => {
    const quiet: CityRoute = { ...routes[0]!, waitS: null };
    expect(linesOf([quiet], [])[0]).toMatchObject({ waitS: 720, isWaitGuessed: true });
  });
  it('lies in Dehradun', () => {
    const [lng, lat] = projection.toLngLat(...lines[0]!.line[0]!);
    expect(Math.hypot(lng - 78.04, lat - 30.33)).toBeLessThan(0.3);
  });
});
