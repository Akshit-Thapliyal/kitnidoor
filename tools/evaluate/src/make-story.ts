/**
 * The drawing on the home page that shows how a line is found: rides on one INVENTED line, seen in
 * a small window of the real roads. The rides are simulated, the matching is the real code.
 */
import { simplified } from '@kitnidoor/transit';
import { randomFrom } from '@kitnidoor/routing';
import type { Point } from '@kitnidoor/map';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import network from '../../../apps/web/src/city/example-network.json' with { type: 'json' };
import { matcher, net, projection, recordOn, trueRoutes } from './sample-city.ts';

const WIDTH_M = 1300;
const HEIGHT_M = 950;
const RIDES = 36;
/** Around the Clock Tower, where the line turns from one main road to the next. */
const [middleX, middleY] = projection.toMetres(78.0434, 30.3256);

/** Metres from the upper left corner, as a drawing counts. */
const place = ([x, y]: Point): Point => [
  Math.round(x - middleX + WIDTH_M / 2),
  Math.round(middleY - y + HEIGHT_M / 2),
];
const isInside = ([x, y]: Point, edgeM = 0) =>
  x > -edgeM && x < WIDTH_M + edgeM && y > -edgeM && y < HEIGHT_M + edgeM;

const streets: [isMain: 0 | 1, line: number[]][] = [];
for (let road = 0; road < net.lengthM.length; road++) {
  const line = simplified(net.shapeOf(road * 2), 2).map(place);
  const kind = net.kind[road] ?? 9;
  if (kind > 7 || !line.some((point) => isInside(point, 120))) continue;
  streets.push([kind <= 4 ? 1 : 0, line.flat()]);
}

const random = randomFrom(11);
const route = trueRoutes(random).find(({ name }) => name === 'A')!;
const rides: number[][] = [];
while (rides.length < RIDES) {
  const { fixes } = recordOn(route, random, true);
  const onRoad = new Map(
    matcher.match(fixes).flatMap(({ placed }) => placed.map(({ at, timeS }) => [timeS, at])),
  );
  /** For each place: where the phone said it was, and where it was on the road. */
  const dots = fixes.flatMap(({ at, timeS }) => {
    const matched = onRoad.get(timeS);
    if (!matched || !isInside(place(at))) return [];
    return [...place(at), ...place(matched)];
  });
  // Only rides that cross most of the window tell the story.
  if (dots.length > 4 * 32) rides.push(dots);
}
rides.sort((a, b) => a.length - b.length);

/** The found line that runs the same way as the rides, not the one back. */
const [startX, startY] = route.path.from.at;
const found = network.routes
  .filter(({ name }) => name === 'A')
  .map((one) => {
    const [x, y] = projection.toMetres(one.line[0]?.[0] ?? 0, one.line[0]?.[1] ?? 0);
    return { one, awayM: Math.hypot(x - startX, y - startY) };
  })
  .sort((a, b) => a.awayM - b.awayM)[0]!.one;
const line = found.line.map(([lng = 0, lat = 0]) => place(projection.toMetres(lng, lat)));
const story = {
  isSimulated: true,
  width: WIDTH_M,
  height: HEIGHT_M,
  streets,
  rides,
  line: line.filter((point) => isInside(point, 400)).flat(),
  stops: found.stops
    .map(({ at: [lng = 0, lat = 0] }) => place(projection.toMetres(lng, lat)))
    .filter((at) => isInside(at, -20)),
};
const file = path.resolve(import.meta.dirname, '../../../apps/web/src/home/story.json');
writeFileSync(file, JSON.stringify(story));
console.log(
  `${streets.length} streets, ${rides.map((dots) => dots.length / 4).join(' ')} places, ` +
    `${story.stops.length} stops`,
);
