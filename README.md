# KitniDoor

**Live bus arrival times for Indian schools, companies and campuses.** The name is Hindi for "how far?".

**[Open the live site](https://kitnidoor.onrender.com)** and press *Try the demo*. No account is needed. It opens with **simulated** buses on real Delhi roads. The app itself works anywhere in India. The free server sleeps when nobody uses it, so the first visit can take about 30 seconds.

![The front page with a live departure board](docs/images/landing.jpg)

A driver's phone shares its position during a trip. Riders open a link and see when the bus reaches **their** stop, and when to leave home. Schools are always private: parents see only the routes they were given.

## What is different about it

**The arrival times are learned, and measured.** The app learns from every finished trip. On 6,626 real trips that it had never seen, the average error was **93 seconds**. Distance divided by average speed, the usual method, was off by 189. The [method](docs/eta-protocol.md) was written down before the [results](docs/eta-results.md).

**It says when it does not know yet.** A new route needs about 20 trips. Until then the app says so. It starts with usual bus speeds on the same roads, which are 11% better than distance before the first trip.

**"Leave by" is a tested promise.** On learned routes, 89.5% of the buses were caught by leaving when the app said.

**The driver can lock the phone.** The Android app goes on sharing, and stores positions while there is no signal.

| Rider | Dispatcher |
|---|---|
| ![A rider's page with the arrival time](docs/images/rider-phone.jpg) | ![All buses, those with problems first](docs/images/dispatcher.jpg) |

## How it works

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
| `packages/shared` | Schemas used by both sides, so they cannot disagree |
| `tools` | Evaluation, simulator, recorder |

How each part works and why: [docs/learn](docs/learn). The [five biggest decisions](docs/decisions.md).

## Checked

| What | Result |
|---|---|
| [Load](docs/load-test.md) | 200 buses and 1,000 viewers on a laptop: 95% of updates on screen within 0.3 s, none lost |
| [Security](docs/security.md) | Checked on the live site. Two faults found and fixed, and what is not done |
| Accessibility | Automatic checks of the main pages in both themes, and a keyboard-only test. No screen reader pass yet |
| Tests | 297 unit and API tests, 12 browser tests, and an Android emulator with a locked screen |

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
| `npm run demo:delhi` | Makes the simulated trips of the Delhi demo again |
| `npm run owner:reset -- --email you@example.com` | A password reset link for a locked-out owner |

**Driver app:** open the latest successful [Android run](https://github.com/Akshit-Thapliyal/kitnidoor/actions/workflows/android.yml) while logged in to GitHub, download `kitnidoor-driver` and install the APK. It is a debug build, not from a store. Remove an older version first.

## Decisions and their price

| Choice | Instead of | Price |
|---|---|---|
| Medians of past trips | A neural network | Knows nothing about rain or events. But 20 trips are enough, and every number can be explained |
| Live state in one server's memory | Redis | Works for one server only |
| OpenStreetMap | Google Maps | Fewer place names in small towns. No key, no bill |
| Browser push | SMS | On an iPhone, the page must be added to the Home Screen first |

## Known limits

- **Not tried on a real phone yet.** The Android app runs in an emulator with a locked screen whenever the driving code changes. One of those runs failed for a reason not yet known. Battery savers of phone makers can only be tested on real phones.
- The accuracy was measured on city buses of one operator, on three days. A school route may differ.
- Free hosting: one server, and it sleeps after 15 minutes without visitors.
- The limits for "stalled" and "off route" come from reasoning, not from data.

## Data credits

- Map data © OpenStreetMap contributors, ODbL. Tiles by OpenFreeMap and OpenMapTiles.
- The 3D map of Dehradun: © OpenStreetMap contributors and Microsoft Building Footprints, both ODbL. Pictures contain modified Copernicus Sentinel data 2026. Heights: Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.
- Recorded trips in the evaluation: [reclaim.city](https://github.com/reclaimchennai/apsrtc), ODbL.
- The demo's buses are simulated. Their speeds come from [reclaim.city](https://reclaim.city), CC BY 4.0, and their roads from OpenStreetMap, ODbL.
- Usual road speeds: [reclaim.city](https://reclaim.city), CC BY 4.0.

KitniDoor is not an official service of any bus operator or government body.
