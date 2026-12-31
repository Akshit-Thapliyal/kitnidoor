/**
 * Makes the example network that the city page can show while there are too few real rides. The
 * routes and rides are INVENTED. Finding the routes in the rides is not: it is the same code as on
 * the server. Every page that shows this file must say that it is simulated.
 */
import { randomFrom } from '@kitnidoor/routing';
import { cityNetworkSchema } from '@kitnidoor/shared';
import { discover, publish } from '@kitnidoor/transit';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { net, projection, rideOn, trueRoutes } from './sample-city.ts';

const RIDES_EACH = 45;
const random = randomFrom(9);
const rides = trueRoutes(random).flatMap((route) =>
  Array.from({ length: RIDES_EACH }, () => rideOn(route, random, 0.6)),
);
const routes = publish(net, discover(net, rides), (x, y) => projection.toLngLat(x, y)).map(
  (route) => ({ ...route, name: route.name.toUpperCase() }),
);
const network = cityNetworkSchema.parse({ isSimulated: true, rides: rides.length, routes });
const file = path.resolve(import.meta.dirname, '../../../apps/web/src/city/example-network.json');
writeFileSync(file, JSON.stringify(network));
for (const { kind, name, lengthM, stops, waitS } of routes) {
  console.log(
    kind,
    name,
    `${(lengthM / 1000).toFixed(1)} km, ${stops.length} stops, wait ${waitS} s`,
  );
}
