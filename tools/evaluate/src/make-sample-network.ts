/**
 * Makes the example network that the city page can show while there are too few real rides. The
 * routes and rides are INVENTED. Finding the routes in the rides is not: it is the same code as on
 * the server. Every page that shows this file must say that it is simulated.
 */
import { randomFrom } from '@kitnidoor/routing';
import { cityNetworkSchema } from '@kitnidoor/shared';
import { discover, learnTraffic, paceToText, publish } from '@kitnidoor/transit';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import roads from '../../../apps/web/src/city/roads-version.json' with { type: 'json' };
import { costs, net, projection, rideOn, trueRoutes } from './sample-city.ts';

const RIDES_EACH = 45;
// Picked for a tidy picture, unlike the seeds of the measurements.
const random = randomFrom(5);
const rides = trueRoutes(random).flatMap((route) =>
  Array.from({ length: RIDES_EACH }, () =>
    rideOn(route, random, { tellsName: 0.6, hasTraffic: true }),
  ),
);
const paces = learnTraffic(net, costs, rides);
const toLngLat = (x: number, y: number) => projection.toLngLat(x, y);
const routes = publish(net, discover(net, rides), toLngLat, costs, paces).map((route) => ({
  ...route,
  name: route.name.toUpperCase(),
}));
const traffic = {
  roadsVersion: roads.version,
  ways: paces.map((pace): [number, string] => [pace.way, paceToText(pace)]),
};
const network = cityNetworkSchema.parse({
  isSimulated: true,
  rides: rides.length,
  routes,
  traffic,
});
const file = path.resolve(import.meta.dirname, '../../../apps/web/src/city/example-network.json');
writeFileSync(file, JSON.stringify(network));
for (const { kind, name, lengthM, stops, waitS } of routes) {
  console.log(
    kind,
    name,
    `${(lengthM / 1000).toFixed(1)} km, ${stops.length} stops, wait ${waitS} s`,
  );
}
