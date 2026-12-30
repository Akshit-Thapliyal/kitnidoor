/**
 * Cuts the small sample for the public demo out of the archive: one morning of four city routes,
 * and the trips of the days before, to learn from. Run with `npm run demo:sample`.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { measureLine, placeStops } from '@kitnidoor/eta';
import { readRoutes, type Route, type Trip } from './archive.ts';

const DAY = '2026-11-09';
const FROM = Date.parse(`${DAY}T08:00:00+05:30`);
const TO = Date.parse(`${DAY}T11:00:00+05:30`);
// The car profile makes U-turns to reach stops on the other side of a divided road.
const ROUTER = 'https://routing.openstreetmap.de/routed-bike/route/v1/driving';
const TARGET = path.resolve(import.meta.dirname, '../../../apps/api/src/demo/recorded-trips.json');

/**
 * First and last stop in the archive, and our own code and colour. The place given for Old Head
 * Post Office is 300 m from any road, so routes from there start at their second stop.
 */
const CHOSEN = [
  { ends: ['226175', '229193'], code: 'V1', color: '#0b6e4f' },
  { ends: ['13801', '232186'], code: 'V2', color: '#1d4ed8' },
  { ends: ['226175', '226171'], code: 'V3', color: '#9d174d' },
  { ends: ['226175', '226113'], code: 'V4', color: '#7c3aed' },
];

/** The archive has capitals only, and the city's short name behind some stops. */
const SPECIAL: Record<string, string> = { rtc: 'RTC', nad: 'NAD', nggos: 'NGGOs' };
const tidyName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[\s-]+vsp$/, '')
    .split(/\s+/)
    .map((word) => SPECIAL[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

const seconds = (atMs: number | null, startMs: number) =>
  atMs === null ? null : Math.round((atMs - startMs) / 1000);
const compact = ({ startMs, times }: Trip) => ({
  plannedStart: new Date(startMs).toISOString(),
  /** Seconds after the planned start: arrival and departure at each stop, or null if unknown. */
  times: times.map(({ arrivedMs, departedMs }) => [
    seconds(arrivedMs, startMs),
    seconds(departedMs, startMs),
  ]),
});
const seenAt = ({ times }: Trip) =>
  times.flatMap(({ arrivedMs, departedMs }) => [arrivedMs, departedMs]).filter((at) => at !== null);

async function findRoad(places: [number, number][]): Promise<[number, number][]> {
  const url = `${ROUTER}/${places.map((place) => place.join()).join(';')}?overview=full&geometries=geojson`;
  const response = await fetch(url, { headers: { 'user-agent': 'kitnidoor-demo-sample' } });
  if (!response.ok) throw new Error(`The router answered ${response.status}`);
  const { routes } = (await response.json()) as {
    routes: { geometry: { coordinates: [number, number][] } }[];
  };
  const points = routes[0]?.geometry.coordinates ?? [];
  // Five decimals are about 1 m. More would only make the file larger.
  return points.map(([lng, lat]) => [Number(lng.toFixed(5)), Number(lat.toFixed(5))]);
}

/** The route without its first stops, as if it had been planned that way. */
function startLater(route: Route, skip: number): Route {
  const offsetS = route.stops[skip]?.plannedOffsetS ?? 0;
  return {
    ...route,
    places: route.places.slice(skip),
    names: route.names.slice(skip),
    stops: route.stops
      .slice(skip)
      .map((stop) => ({ ...stop, plannedOffsetS: stop.plannedOffsetS - offsetS })),
    trips: route.trips.map((trip) => ({
      ...trip,
      startMs: trip.startMs + offsetS * 1000,
      times: trip.times.slice(skip),
    })),
  };
}

const { chosen } = await readRoutes();
const routes = [];
for (const { ends, code, color } of CHOSEN) {
  const found = chosen
    .filter(({ stops }) => stops[0]?.place === ends[0] && stops.at(-1)?.place === ends[1])
    .sort((a, b) => b.trips.length - a.trips.length)[0];
  if (!found) throw new Error(`${code} is not in the archive`);
  const route = startLater(found, ends[0] === '226175' ? 1 : 0);
  const path = await findRoad(route.places);
  const line = measureLine(path);
  const placed = placeStops(line, route.places);
  if (!placed.ok) throw new Error(`Stop ${placed.index} of ${code} is not on the road`);
  const replayed = route.trips.filter((trip) => {
    const seen = seenAt(trip);
    const [first = Infinity] = seen;
    // The end must be known, or the bus would vanish on the road.
    return (
      trip.day === DAY && first < TO && (seen.at(-1) ?? 0) > FROM && trip.times.at(-1)?.arrivedMs
    );
  });
  console.log(
    `${code}: ${(line.lengthM / 1000).toFixed(1)} km, ${replayed.length} trips to replay`,
  );
  routes.push({
    code,
    color,
    path,
    stops: route.stops.map(({ plannedOffsetS }, index) => ({
      name: tidyName(route.names[index] ?? ''),
      location: route.places[index],
      plannedOffsetS,
    })),
    past: route.trips.filter(({ day }) => day < DAY).map(compact),
    replayed: replayed.map(compact),
  });
}
const sample = {
  source:
    'reclaim.city, github.com/reclaimchennai/apsrtc, licence ODbL 1.0. Roads: OpenStreetMap, ODbL 1.0.',
  from: new Date(FROM).toISOString(),
  to: new Date(TO).toISOString(),
  routes,
};
writeFileSync(TARGET, `${JSON.stringify(sample)}\n`);
