/**
 * Makes the Delhi demo: invented buses on real roads, as fast as real buses usually are there at
 * that hour. Delhi's live positions may not be republished without permission, so every trip here
 * is simulated, and the demo says so. Run with `npm run demo:delhi`. The same seed gives the same
 * trips.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { borrowSpeeds, measureLine, placeStops } from '@kitnidoor/eta';
import { openRoadSource } from '../../../apps/api/src/services/road-speeds.ts';

const DAY = '2026-11-09';
const FROM = Date.parse(`${DAY}T08:00:00+05:30`);
const TO = Date.parse(`${DAY}T11:00:00+05:30`);
const DAY_MS = 86_400_000;
const PAST_DAYS = 6;
const ROUTER = 'https://routing.openstreetmap.de/routed-car';
const TARGET = path.resolve(import.meta.dirname, '../../../apps/api/src/demo/delhi-trips.json');
/** Where nothing is known about a road. */
const FALLBACK_KMH = 18;

type Place = [name: string, lng: number, lat: number];
/** All four meet at India Gate, so that the sign on the front page has something to show. */
const ROUTES: { code: string; color: string; everyMin: number; places: Place[] }[] = [
  {
    code: 'D1',
    color: '#0b7a75',
    everyMin: 14,
    places: [
      ['North Campus', 77.2145, 28.6905],
      ['Civil Lines', 77.2247, 28.6768],
      ['Kashmere Gate', 77.2295, 28.6668],
      ['Red Fort', 77.2382, 28.6562],
      ['Delhi Gate', 77.2405, 28.6405],
      ['ITO', 77.2412, 28.6289],
      ['India Gate', 77.2318, 28.6142],
      ['Khan Market', 77.2262, 28.6003],
      ['AIIMS', 77.2098, 28.5683],
      ['Hauz Khas', 77.2065, 28.5434],
    ],
  },
  {
    code: 'D2',
    color: '#c2410c',
    everyMin: 16,
    places: [
      ['Janakpuri', 77.0878, 28.6219],
      ['Tilak Nagar', 77.0965, 28.6365],
      ['Rajouri Garden', 77.1228, 28.6472],
      ['Patel Nagar', 77.1688, 28.6507],
      ['Karol Bagh', 77.1886, 28.6441],
      ['Connaught Place', 77.2195, 28.6303],
      ['Mandi House', 77.2342, 28.6258],
      ['India Gate', 77.2318, 28.6142],
      ['Lajpat Nagar', 77.2372, 28.5703],
      ['Nehru Place', 77.2515, 28.5494],
    ],
  },
  {
    code: 'D3',
    color: '#1d4ed8',
    everyMin: 15,
    places: [
      ['Laxmi Nagar', 77.2775, 28.6305],
      ['ITO', 77.2412, 28.6289],
      ['India Gate', 77.2318, 28.6142],
      ['Teen Murti', 77.1994, 28.6028],
      ['Dhaula Kuan', 77.1665, 28.5921],
      ['Vasant Vihar', 77.1602, 28.5618],
      ['Munirka', 77.1719, 28.5571],
      ['Vasant Kunj', 77.1577, 28.5295],
    ],
  },
  {
    code: 'D4',
    color: '#a21caf',
    everyMin: 18,
    places: [
      ['Qutub Minar', 77.1857, 28.5131],
      ['Saket', 77.2057, 28.5236],
      ['Malviya Nagar', 77.2064, 28.5342],
      ['Green Park', 77.2067, 28.5589],
      ['AIIMS', 77.2098, 28.5683],
      ['Lodhi Colony', 77.2247, 28.5852],
      ['India Gate', 77.2318, 28.6142],
      ['Mandi House', 77.2342, 28.6258],
      ['Connaught Place', 77.2195, 28.6303],
      ['New Delhi Station', 77.2217, 28.6425],
    ],
  },
];

/** A small generator with a fixed start, because the file must not change from run to run. */
let state = 20_261_109;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
}
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

async function ask(address: string): Promise<unknown> {
  const response = await fetch(`${ROUTER}/${address}`, {
    headers: { 'user-agent': 'kitnidoor-demo-sample' },
  });
  if (!response.ok) throw new Error(`The router answered ${response.status}`);
  return response.json();
}

/** About 90 m to each side of a place, which is enough to reach the other half of a wide road. */
const AROUND = [
  [0, 0],
  [0.0009, 0],
  [-0.0009, 0],
  [0, 0.0008],
  [0, -0.0008],
] as const;

/**
 * Delhi's large roads are divided. A stop on the wrong side costs a long way to the next U-turn,
 * so this tries points around each place and keeps those that make the whole route shortest.
 */
async function sideOfRoad(places: Place[]): Promise<string[]> {
  const options = places.map(([, lng, lat]) =>
    AROUND.map(([east, north]) => `${(lng + east).toFixed(5)},${(lat + north).toFixed(5)}`),
  );
  const { distances } = (await ask(
    `table/v1/driving/${options.flat().join(';')}?annotations=distance`,
  )) as { distances: number[][] };
  const size = AROUND.length;
  let best = AROUND.map((_, option) => ({ metres: 0, chosen: [option] }));
  for (let place = 1; place < places.length; place += 1) {
    best = AROUND.map((_, option) =>
      best
        .map(({ metres, chosen }, before) => ({
          metres:
            metres + (distances[(place - 1) * size + before]?.[place * size + option] ?? Infinity),
          chosen: [...chosen, option],
        }))
        .reduce((a, b) => (b.metres < a.metres ? b : a)),
    );
  }
  const { chosen } = best.reduce((a, b) => (b.metres < a.metres ? b : a));
  return chosen.map((option, place) => options[place]?.[option] ?? '');
}

async function findRoad(places: Place[]) {
  const at = (await sideOfRoad(places)).join(';');
  const { routes, waypoints } = (await ask(
    `route/v1/driving/${at}?overview=full&geometries=geojson&continue_straight=true`,
  )) as {
    routes: { geometry: { coordinates: [number, number][] } }[];
    waypoints: { location: [number, number] }[];
  };
  const short = ([lng, lat]: [number, number]): [number, number] => [
    Number(lng.toFixed(5)),
    Number(lat.toFixed(5)),
  ];
  return {
    road: (routes[0]?.geometry.coordinates ?? []).map(short),
    stops: waypoints.map(({ location }) => short(location)),
  };
}

const [, firstLng, firstLat] = ROUTES[0]?.places[0] ?? ['', 77.2, 28.6];
const city = await openRoadSource().linksAt([firstLng, firstLat]);
if (!city) throw new Error('There are no road speeds for Delhi');

const routes = [];
for (const { code, color, everyMin, places } of ROUTES) {
  const { road, stops } = await findRoad(places);
  const line = measureLine(road);
  const placed = placeStops(line, stops);
  if (!placed.ok) throw new Error(`Stop ${placed.index} of ${code} is not on the road`);
  const { coverage, segments } = borrowSpeeds(line, placed.distancesM, city.links);
  const secondsFor = (segment: number, atMs: number) => {
    const hour = new Date(atMs + 5.5 * 3600_000).getUTCHours();
    const metres = (placed.distancesM[segment + 1] ?? 0) - (placed.distancesM[segment] ?? 0);
    return metres / (segments[segment]?.[hour] ?? FALLBACK_KMH / 3.6);
  };
  const plan = [0];
  for (let segment = 0; segment < places.length - 1; segment += 1) {
    const soFar = plan[segment] ?? 0;
    plan.push(soFar + secondsFor(segment, FROM + 3600_000) + 30);
  }
  /** One trip: some days the whole road is slow, and each piece has its own luck. */
  const drive = (startMs: number) => {
    const traffic = Math.exp(normal() * 0.13);
    let nowS = Math.max(0, 40 + normal() * 60);
    const times = places.map((_, stop) => {
      if (stop > 0)
        nowS += secondsFor(stop - 1, startMs + nowS * 1000) * traffic * Math.exp(normal() * 0.1);
      const arrivedS = Math.round(nowS);
      nowS += 15 + random() * 35;
      return [arrivedS, Math.round(nowS)];
    });
    return { plannedStart: new Date(startMs).toISOString(), times };
  };
  const totalMs = (plan.at(-1) ?? 0) * 1000;
  const startsOn = (day: number, fromMs: number) => {
    const starts = [];
    for (let at = fromMs; at < TO; at += everyMin * 60_000) starts.push(at - day * DAY_MS);
    return starts;
  };
  // Buses that are on the road at the first moment have to have started before it.
  const firstMs = FROM - Math.ceil((totalMs * 1.3) / 60_000 / everyMin) * everyMin * 60_000;
  const past = Array.from({ length: PAST_DAYS }, (_, day) =>
    startsOn(PAST_DAYS - day, FROM),
  ).flat();
  const replayed = startsOn(0, firstMs).map(drive);
  console.log(
    `${code}: ${(line.lengthM / 1000).toFixed(1)} km, ${Math.round(totalMs / 60_000)} min, ` +
      `speeds known for ${Math.round(coverage * 100)}%, ${replayed.length} trips, ${past.length} before`,
  );
  routes.push({
    code,
    color,
    path: road,
    stops: places.map(([name], index) => ({
      name,
      location: stops[index],
      plannedOffsetS: Math.round((plan[index] ?? 0) / 60) * 60,
    })),
    past: past.map(drive),
    replayed,
  });
}
writeFileSync(
  TARGET,
  `${JSON.stringify({
    source: 'Simulated. Usual bus speeds: reclaim.city, CC BY 4.0. Roads: OpenStreetMap, ODbL 1.0.',
    from: new Date(FROM).toISOString(),
    to: new Date(TO).toISOString(),
    routes,
  })}\n`,
);
