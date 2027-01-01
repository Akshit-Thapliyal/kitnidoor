# KitniDoor

**The fastest way across Dehradun, on a map engine written from scratch.** The name is Hindi for "how far?".

> This is the new version, on branch `map-engine`. [The live site](https://kitnidoor.onrender.com) still shows the older one, with simulated buses in Delhi.

![The front page asks how far it is from the Clock Tower to Mussoorie, and our router answers on our map](docs/images/landing.webp)

Dehradun's city buses and shared Vikrams have no open route map. OpenStreetMap knows 28 bus stops there and no bus route. KitniDoor is built to find the network by itself: people record rides on their phones, and routes, stops, waits and slow hours come out of the raw GPS. There are no real rides yet, so everything below that needs rides was **measured on simulated ones**, and the app says so.

| The city from above | The same place in 3D |
|---|---|
| ![Dehradun as a flat map](docs/images/flat.webp) | ![Dehradun as a model with soft shadows](docs/images/model.webp) |

| Directions, with the hills on the way | Usual traffic of each hour (invented example) |
|---|---|
| ![Three ways to Rajpur](docs/images/way.webp) | ![Slow roads in the evening](docs/images/traffic.webp) |

## What we wrote ourselves

No API key, no map service and no routing service. While the app runs, the map pages ask no other site.

| Part | What it does | Checked |
|---|---|---|
| **Map engine** (WebGL) | The valley in flat, 3D and satellite view: 457,000 houses, woods, hills, names along their roads, shadows by the hour | Runs on a laptop without its own graphics card. Not tried on a real phone |
| **Directions** | Car, scooter and on foot, up to three choices, in the browser | Same cost as plain Dijkstra on 158 random trips |
| **Map matching** | Noisy GPS to the roads driven | 2.8 % of the metres wrong with a reading every 5 s. Taking the nearest road: 66 % |
| **Network discovery** | Routes and stops from rides without names | 20 rides per direction show 87 % of the network, 40 show 96 % |
| **Usual traffic** | Slow hours of each road | Error of driving times falls from 12.7 % to 9.1 % with 20 rides per direction. Perfect knowledge gives 7.4 % |
| **Trip planner** (RAPTOR) | Walk, bus and Vikram with changes | Same arrival as trying every combination in 1,500 random cities |

The map **data** is not ours: see the credits. Finding routes from GPS has been researched before (EasyTracker, 2011). We built and measured it for this city.

## Live buses for schools, companies and campuses

A driver's phone shares its position during a trip. Riders open a link and see when the bus reaches **their** stop, and when to leave home. Schools are always private: parents see only the routes they were given. The [demo](https://kitnidoor.onrender.com/demo) needs no account, and its buses are simulated.

**The arrival times are learned, and measured.** The app learns from every finished trip. On 6,626 real trips that it had never seen, the average error was **93 seconds**. Distance divided by average speed, the usual method, was off by 189. The [method](docs/eta-protocol.md) was written down before the [results](docs/eta-results.md).

**It says when it does not know yet.** A new route needs about 20 trips. Until then the app says so. Where usual bus speeds of the same roads are openly known, it starts with them: 11% better than distance before the first trip. For Dehradun nobody publishes them.

**"Leave by" is a tested promise.** On learned routes, 89.5% of the buses were caught by leaving when the app said.

**The driver can lock the phone.** The Android app goes on sharing, and stores positions while there is no signal.

| Rider | Dispatcher |
|---|---|
| ![A rider's page with the arrival time](docs/images/rider-phone.webp) | ![All buses, those with problems first](docs/images/dispatcher.webp) |

## How it works

Two halves share one server. The city side runs in the browser: the server only sends files, and never learns where somebody goes.

```mermaid
flowchart LR
  gps["A recorded ride"] --> match["Match to roads<br/>(on the phone)"]
  match -- "only places on roads" --> store[("Rides")]
  store --> find["Find routes and stops"]
  store --> slow["Learn slow hours"]
  find --> plan["Plan trips<br/>(in the browser)"]
  slow --> plan
```

The live side:

```mermaid
flowchart LR
  phone["Driver: Android app<br/>or web page"] -- "positions, in batches" --> api
  subgraph server["One Node server"]
    api["Fastify API"] --> track["Follow the trip<br/>along its road"]
    track --> eta["Predict arrivals"]
    track --> watch["Notice problems"]
    eta --> hub["Live hub"]
  end
  track <--> db[("PostgreSQL<br/>+ PostGIS")]
  db -- "past trips" --> eta
  hub -- WebSocket --> rider["Riders, parents,<br/>dispatchers"]
  watch -- "Web Push" --> rider
```

| Folder | Content |
|---|---|
| `apps/api` | Routes (HTTP only), then services (rules), then repositories (SQL) |
| `apps/web` | React app for riders, parents, drivers and dispatchers, in English and Hindi |
| `apps/driver` | Android shell with background location |
| `packages/eta` | Distances, predictions and problem rules. Pure functions, so the tests and the evaluation run the same code as the app |
| `packages/map` | Our map: file format, geometry, camera, and the WebGL drawing |
| `packages/routing` | Road network, search and map matching. Pure functions |
| `packages/transit` | Finds routes, stops and slow hours in rides, and plans trips. Pure functions |
| `packages/shared` | Schemas used by both sides, so they cannot disagree |
| `tools` | Open data to map files, evaluation, simulator, recorder |

How each part works and why: [docs/learn](docs/learn). The [five biggest decisions](docs/decisions.md).

## Checked

| What | Result |
|---|---|
| [Load](docs/load-test.md) | 200 buses and 1,000 viewers on a laptop: 95% of updates on screen within 0.3 s, none lost |
| [Security](docs/security.md) | Checked on the live site. Two faults found and fixed, and what is not done |
| Accessibility | Automatic checks of the main pages in both themes, and keyboard-only tests of the map and the route editor. No screen reader pass yet |
| Tests | 459 unit and API tests, 58 browser tests on phone and computer sizes, and an Android emulator with a locked screen |

## Run it

You need Node 26. Nothing else: the local database runs inside Node.

```
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:5173. The seed adds a sample workspace. Its login is in `apps/api/src/db/sample-account.ts` and works only on your computer.

| Command | What it does |
|---|---|
| `npm run check` | Types, lint and formatting |
| `npm test` | Unit and API tests. Set `TEST_DATABASE_URL` to use a real PostGIS server |
| `npm run test:e2e` | Browser tests, on phone and computer sizes |
| `npm run build` then `npm start` | The production build on http://localhost:3000 |
| `npm run drive` | Drives an invented bus on the sample route |
| `npm run eta:evaluate` | Reproduces the accuracy table |
| `npm run demo:make` | Makes the simulated trips of the demo again |
| `npm run routes:measure`, `rides:measure`, `city:measure`, `traffic:measure` | Reproduce the numbers of the table above |
| `npm run owner:reset -- --email you@example.com` | A password reset link for a locked-out owner |

**Driver app:** open the latest successful [Android run](https://github.com/Akshit-Thapliyal/kitnidoor/actions/workflows/android.yml) while logged in to GitHub, download `kitnidoor-driver` and install the APK. It is a debug build, not from a store. Remove an older version first.

## Decisions and their price

| Choice | Instead of | Price |
|---|---|---|
| Medians of past trips | A neural network | Knows nothing about rain or events. But 20 trips are enough, and every number can be explained |
| Live state in one server's memory | Redis | Works for one server only |
| Our own map and router | Google Maps or a map library | Months of learning in one engine, and only one city. Fewer place names than Google. No key, no bill, and we can explain each line |
| Searching ways in the browser | On our server | The road network is a download. But it costs the server nothing, and where people go stays with them |
| Browser push | SMS | On an iPhone, the page must be added to the Home Screen first |

## Known limits

- **No real rides yet.** Discovery, matching and traffic were measured on simulated rides. Real GPS between houses will be worse.
- **Usual traffic is not live traffic.** It does not tell weekdays from Sundays, and counts the hour of departure for the whole trip.
- Turn restrictions from OpenStreetMap are not used yet. Times of clear roads are estimates.
- The map needs a browser from 2024 or later, with WebGL 2.
- **Not tried on a real phone yet.** The Android app runs in an emulator with a locked screen whenever the driving code changes. One of those runs failed for a reason not yet known. Battery savers of phone makers can only be tested on real phones.
- The accuracy was measured on city buses of one operator, on three days. A school route may differ.
- Free hosting: one server, and it sleeps after 15 minutes without visitors.
- The limits for "stalled" and "off route" come from reasoning, not from data.

## Data credits

- The map of Dehradun: © OpenStreetMap contributors and Microsoft Building Footprints, both ODbL. Woods and towns: © ESA WorldCover project 2021, CC BY 4.0. Pictures contain modified Copernicus Sentinel data 2026. Heights: Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.
- Recorded trips in the evaluation: [reclaim.city](https://github.com/reclaimchennai/apsrtc), ODbL.
- The demo's buses, lines and rush hours are invented. Their roads are from OpenStreetMap, ODbL.
- Usual road speeds: [reclaim.city](https://reclaim.city), CC BY 4.0.

KitniDoor is not an official service of any bus operator or government body.
