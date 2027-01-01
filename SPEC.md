# KitniDoor: product and technical spec

Status: approved 2026-12-31. The name KitniDoor means "how far?" in Hindi. It is kept in one config value (`APP_NAME`). On 2026-12-30 it had no matches on GitHub or India's App Store; the Play Store and trademarks are unchecked.

## 0. New direction (2026-12-31)

This section wins wherever the rest disagrees. The rest describes the Delhi version, which stays live until the owner replaces it. The workspaces, trips, alerts and accounts it describes are part of the new version too.

**The idea:** Dehradun's city buses and Vikrams have no open route map: OpenStreetMap lists 28 bus stops and no bus route. KitniDoor finds the network by itself. People carry phones on buses, and from raw GPS the system works out the routes, the real stops and the usual times, then predicts arrivals.

**Everything that thinks is our own code:** map engine, routing, map matching, network discovery, prediction. No API key and no outside service while the app runs.

**What is not ours, and we say so:** the map data (© OpenStreetMap contributors, ODbL), the heights (Copernicus GLO-30), the satellite pictures (Copernicus Sentinel-2), the land cover (ESA WorldCover 2021, CC BY 4.0), most house outlines (Microsoft Building Footprints, ODbL) and general tools (React, Fastify, PostgreSQL). Finding routes from GPS has been researched before (EasyTracker, 2011). We say "built and measured", never "first".

| Part | Must do |
|---|---|
| M1 Map engine | Draw the valley from Vikasnagar to Rishikesh in 3D, with the high Himalaya as its horizon, from our own files and no other site. Parts load where the reader looks: a first picture needs under 2 MB. No empty corner anywhere. 30 frames per second or more on a laptop without a graphics card of its own. Usable by touch, mouse and keyboard, in English and Hindi, with states for loading, failure and calm motion. Starts again by itself after the graphics card was reset. From above it is a drawing: land by kind, a clear order of roads, names along their lines. Tilted, it becomes a model with real shadows. Moving clouds and water are decoration, and the page says so. No invented cars |
| M2 Directions | Quickest way by car, scooter or on foot between any two places in the valley, with one-way streets, turns and climbs, and up to two other ways. Under 50 ms per search. Compared with a plain Dijkstra search on random pairs: always the same cost. Runs in the browser, so where somebody goes never leaves their device. Times are marked as estimates until rides were recorded. The map opens flat, and one switch offers Map, 3D and Satellite |
| M3 Map matching | Raw GPS to the roads driven. Measured on simulated noise, then on real rides |
| M4 Discovery | Routes and stops of buses and Vikrams from many rides without names. Measured against routes and stops written down by hand |
| M5 Trip planner | "Leave now, arrive at 5:42": earliest arrival by walking, bus and Vikram with changes, on discovered routes, with times from the tested prediction code |
| M6 Usual traffic | Slow hours for each road, learned from recorded rides. Roads without rides show nothing |

**Data rule:** until real rides exist, trips are simulated and every page says so. Accuracy on simulated trips is never shown as accuracy in the city. Riders who record agree first, and only rides are stored, not who rode.

## 1. Summary

KitniDoor is built for Indian cities, with Delhi as the first. Any organisation that runs fixed-route buses or shuttles (a school, company, campus, hospital or housing society) can publish live arrival times. Drivers share location from an Android phone, even with the screen off. Riders and parents see when the bus reaches their stop, and dispatchers see which trips need attention.

**The claim the project must earn:** arrival predictions learned from past trips, with error measured on real Delhi bus data the model has not seen.

**The question it answers:** how many trips does a new route need before its arrival times become reliable? Every new school or shuttle route starts with no history.

**The two ideas that set it apart**

1. **Borrowed road knowledge.** City buses already drive many of the same roads. A new route starts with their observed speeds, by road and hour, so it can predict before its first trip. Its own history takes over as it grows.
2. **"Leave by" times with a tested promise.** "Leave by 7:42 for a 9 in 10 chance of catching it", with a published check of whether it is right 9 times in 10.

Both build on published research. We say "applied and tested", never "invented".

### Users and problems

| User | Problem | What they get |
|---|---|---|
| Rider | "Has it left? Do I have time?" | Arrival times for their stop, no account needed |
| Parent | "Has the school bus left? When do I go down to the gate?" | A private login showing only their child's route |
| Driver | Must not fiddle with a phone while driving | Pick trip, press Start, lock the phone, press End |
| Dispatcher | Learns about problems from complaints | A live map and a list of trips needing attention |
| Owner | Setting this up normally needs GPS hardware | A workspace, routes and invites, using phones |

## 2. Scope decisions

- **Existing products** already do this (Mappls and Schoolites for Indian schools; TransLoc and Passio GO abroad), and there are open Delhi arrival-time projects. We do not claim to be first. What sets this apart is the new-route question above, answered with published evidence, inside a complete working system.
- **Schools are supported through parents, never children.** School workspaces are always private. Parents get accounts by invitation and see only their approved route. We store no child's name, age, photo or class, and children do not get accounts.
- **Drivers use a small Android app** because browsers stop reporting location when the phone is locked. It wraps the same driver screens and adds a location service with a permanent notification. It is a direct APK download, since the Play Store charges a fee.
- **iPhone drivers use the web page with the screen on.** An iPhone app needs Apple's paid developer programme.
- **English and Hindi** for riders, parents and drivers. Dispatcher screens are English only.
- **Published routes cannot be edited in place.** Editing creates a new version, so past trips and learned times stay valid.
- **Return journeys are separate routes.** One route is one ordered list of stops in one direction. Loops are allowed.

### Out of scope

Dispatcher notices, route file import, payments, ticketing, seat booking, passenger counts, child attendance or boarding records, on-demand routing, chat, email or SMS sending, iPhone app, Play Store release, GTFS import/export in the app, billing, turn-by-turn navigation, neural-network models, and multiple API servers.

## 3. Features and acceptance criteria

### F1. Workspaces and roles

Roles: **owner** (everything), **dispatcher** (routes, vehicles, trips), **driver** (own trips), **parent** (approved routes only, read-only; shown as "rider" outside schools), **viewer** (read-only, used by the demo).

- F1.1 Signing up creates a user and a workspace with a unique slug, and the user is its owner.
- F1.2 An owner creates an invite link for one role. It works once and expires after 7 days. Only its hash is stored.
- F1.3 A request for another organisation's record returns 404, not 403. A test covers this for every org-scoped endpoint.
- F1.4 A driver or viewer calling a dispatcher endpoint gets 403.
- F1.5 An owner can remove a member, which ends that member's sessions immediately. The last owner cannot be removed.
- F1.6 An owner can issue a one-time password reset link for a member. Owner recovery is a command-line script, because v1 sends no email.
- F1.7 A workspace is **public** (anyone with the link sees arrivals) or **private** (invited people only). A school workspace is always private and this cannot be switched off.
- F1.8 A parent invite is tied to one or more routes. A parent requesting any other route, trip or live feed gets 404. Removing access ends their live connection at once.

### F2. Routes, stops, vehicles, departures

- F2.1 A dispatcher draws a route line on the map, then places and orders stops.
- F2.2 A stop more than 75 m from the line is rejected with a message naming the stop.
- F2.3 Publishing needs a valid line and at least 2 stops in increasing distance along it.
- F2.4 Editing a published route creates a draft version. Publishing it replaces the old one for new trips only.
- F2.5 A route can have departures (weekdays + local time) and a planned offset per stop.
- F2.6 Everything can be done by keyboard: stops can be added by coordinates and reordered with buttons.

### F3. Driver trip

- F3.1 A driver chooses a route, vehicle and optional departure, then starts. A vehicle or driver can have only one active trip.
- F3.2 Location is collected only between Start and End. The screen says so, and on Android a notification stays visible throughout.
- F3.3 Points are sent in batches about every 5 seconds. Offline, they queue on the device and send in order on reconnect.
- F3.4 Sending the same batch twice stores each point once.
- F3.5 Denied permission, weak GPS, offline and battery-restriction states each show a specific message and a next step.
- F3.6 A trip ends when the driver ends it, or automatically after 20 minutes without points.
- F3.7 **Screen off:** on the Android app, a 30-minute trip with the phone locked has no gap over 60 seconds while GPS and network are available. Tested on at least two real phones from different makers, with results published.
- F3.8 A driver links the app once with a short code from the web page. The owner can revoke a device, which stops its uploads immediately.
- F3.9 The web driver page still works with the screen on, for iPhones and as a fallback. It warns that locking the phone pauses tracking.

### F4. Live rider page

- F4.1 `/r/:slug` lists routes; choosing a stop shows the next arrivals. Public workspaces need no login; private ones ask for one. The choice is remembered on the device.
- F4.2 A new driver point reaches connected riders within 2 seconds (95th percentile, warm server).
- F4.3 Each arrival shows minutes and a range, e.g. "6 min (5-8)".
- F4.4 Data older than 60 s is marked "last seen X ago"; older than 3 min, the ETA is hidden. Old data is never shown as live.
- F4.5 With no active trip, the page shows the next scheduled departure or says there is no more service today.
- F4.6 The arrivals list works without the map, so the page is usable with a screen reader or if tiles fail.
- F4.7 Rider, parent and driver screens are available in English and Hindi, and the choice is remembered.
- F4.8 Rider and parent responses never include driver identity.
- F4.9 On a mid-range Android phone with a slow 4G profile, the arrivals list is usable within 4 seconds on a warm server.
- F4.10 A public stop can be shared by link, including to WhatsApp, using the phone's normal share menu.
- F4.11 Each stop has "Walk there" and "Street View" links that open Google Maps. These are ordinary links, so they need no key and cost nothing.
- F4.12 The map shows the route, stops, direction of travel, bus heading and 3D buildings where the data has them, with labels in the chosen language where available.

### F5. Learned ETAs (centrepiece)

- F5.1 Each accepted point is matched to a distance along the route. On loops or overlapping roads, matching uses trip progress to pick the right pass.
- F5.2 Arrival at and departure from each stop are recorded once per trip.
- F5.3 Travel time per segment is learned per time bucket. Segments with little history fall back to coarser estimates.
- F5.4 The ETA uses the current trip's pace as well as history.
- F5.5 One command, `npm run eta:evaluate`, reproduces the published results table from recorded data.
- F5.6 On the held-out test days, the final method has lower mean absolute error than both baselines (A and B in section 7). If it does not, we publish that and explain why.
- F5.9 A route with no past trips uses borrowed road speeds where at least half its length is covered, and distance only where it is not. The evaluation compares both on the same test days.
- F5.7 The interface says "estimated from distance" until a route has enough trips.
- F5.8 The evaluation reports error against the number of past trips available (0, 5, 10, 20, 40 and all), and names the point where a new route becomes reliable.

### F6. Delay detection and alerts

- F6.1 Detected incidents: **late** (predicted 5+ min behind plan), **stalled** (under 50 m progress in 4 min, away from the first and last stops), **off route** (over 100 m from the line for 60 s), **silent** (no points for 2 min).
- F6.2 An incident opens once, updates in place and closes when the condition clears. Separate open and close thresholds prevent flapping.
- F6.3 A rider sets their walking time to the stop. The page shows a "leave by" time chosen for a 90% chance of catching the vehicle, and can send one alert at that moment. They can also be told about incidents. Alerts use browser push. Public riders need no account.
- F6.4 A rider gets at most one arrival alert and one alert per incident for each trip.
- F6.5 After "time to leave", an alert stays quiet about other vehicles of the route for 3 hours. It ends after 30 days.
- F6.6 Where push is unsupported, the page explains it. On iPhone, the page must first be added to the Home Screen.
- F6.7 A private-route alert never shows the route or stop name on the lock screen, only "Your bus is about 8 minutes away".
- F6.8 The evaluation reports how often following "leave by" would have caught the vehicle, against the promised 90%, and the average wait at the stop. If it misses the promise, the wording in the app changes to match the measured figure.
- F6.9 "Leave by" is hidden when data is stale or the route has no usable estimate.

### F7. Public demo

- F7.1 "Try the demo" opens a read-only dispatcher view and a rider page without sign-up.
- F7.2 (Since stage 14: invented lines on the roads of Dehradun, timed by our own router.) The demo shows **simulated** buses on real Delhi roads, at the usual speeds of real buses there from open data, under a permanent "Simulated buses" label naming the source. Recorded Delhi buses are used only if their licence allows republishing.
- F7.3 The replay runs only while someone is watching, to stay within free limits.
- F7.4 It uses no logo of DTC or any Delhi government body and does not present itself as an official service.
- F7.5 The demo includes a sample school workspace seen as a parent, clearly marked as invented.

## 4. Main flows

1. **Set up:** sign up, draw route, add stops, publish, add vehicle, invite driver, share rider link.
2. **Drive:** open invite, set password, install the app, enter the code, allow location, choose trip, Start, lock the phone, drive, End.
3. **Ride:** open link, choose stop, see arrivals, optionally turn on an alert.
   **Parent:** open the invite from the school, set a password, see the bus for the approved route, turn on "10 minutes away".
4. **Respond:** an incident appears, dispatcher opens the trip and calls the driver when parked, incident closes itself.
5. **Visit the portfolio:** landing page, demo, then the page explaining how ETAs work and how accurate they are.

### Edge cases to handle

GPS jumps (reject implied speed over 150 km/h) and poor accuracy (ignore over 100 m); points out of order or with a wrong device clock; starting mid-route; skipped stops; loops; server restart mid-trip; two tabs driving one trip; time zones and daylight saving; a route replaced during a trip; expired push subscriptions; phone makers that kill background apps; phone restarted mid-trip; a parent with children on two routes; a revoked parent or device still connected.

## 5. Architecture

```
Android app  --HTTP batches-->  +---------------------------+
Dispatcher   --HTTP + WS----->  | Fastify server (Node, TS) | --> PostgreSQL + PostGIS (Neon)
Rider/parent <-----WS---------  | API, live state, web files| --> Web Push services
                                +---------------------------+
Recorder (laptop) --> Delhi bus recordings --> ETA training and evaluation (offline)
```

| Choice | Why | Trade-off accepted |
|---|---|---|
| TypeScript everywhere, npm workspaces | One language, shared request types, no extra tool | Fewer ML libraries; we need only medians and arithmetic |
| Fastify + Zod | Same schema validates input and creates types | Smaller ecosystem than Express |
| React + Vite + TanStack Query | Known tools; Query handles loading, errors and caching | No server rendering, so weaker SEO; only the landing page cares |
| PostgreSQL + PostGIS | Data is relational; geographic queries built in | More schema work than MongoDB |
| Drizzle | Typed queries that stay close to SQL | PostGIS parts need raw SQL |
| HTTP for driver points, WebSocket for viewers | HTTP batches are easy to retry; viewers need server push | Two transports |
| WebSocket over Server-Sent Events | Render counts inbound WebSocket messages as activity, so a heartbeat keeps the server awake while someone watches | SSE would be simpler |
| Capacitor for the Android app | Reuses the React driver screens and adds a real background location service | Needs testing on real phones; a plugin does the native work |
| Our own map engine (MapLibre until stage 14) | No API key, no outside service, and we can explain it | Much more work, and only one city |
| One server for API and web files | No CORS, simple secure cookies | Cold start affects the whole site |

**Screen-off tracking.** Android suspends web code when the phone is locked, so sending points from JavaScript is not reliable. The app needs a foreground location service that also uploads natively. First candidate: `@capgo/background-geolocation` (open source, MPL-2.0), whose documentation describes both. Stage 4 begins with a short trial on a real phone. If it fails F3.7, we write a small Kotlin service instead.

**App sign-in.** The app holds a revocable device token that can only start, end and update its own driver's trips. It is never accepted by dispatcher or parent endpoints.

**Live state** is held in memory per active trip and rebuilt from the database on restart. This limits us to one server. Growing past that would need Redis pub/sub, which is documented but not built.

### Repository layout

```
apps/api          Fastify server: routes -> services -> repositories
apps/web          React app: rider, parent, driver, dispatcher, landing
apps/driver       Capacitor Android shell around the driver screens
packages/shared   Zod schemas and types used by both
packages/eta      Pure functions: matching, prediction, incident rules (no I/O)
tools/recorder    Saves the public feed to files
tools/evaluate    Trains and scores ETA methods
```

## 6. Data model

All tenant tables have `org_id`. Times are stored in UTC; each organisation has a time zone.

| Table | Key fields |
|---|---|
| organizations | name, slug (unique), kind (school / other), timezone (default Asia/Kolkata), visibility, is_demo |
| users | email (unique), name, password_hash |
| memberships | org_id, user_id, role |
| route_access | org_id, user_id, line_id (which routes a parent may see) |
| sessions | token_hash, user_id, expires_at |
| driver_devices | org_id, user_id, token_hash, label, last_seen_at (unlinking deletes the row) |
| one_time_links | token_hash, purpose (invite / reset), org_id, role, expires_at, used_at |
| vehicles | org_id, label, archived_at |
| routes | org_id, name, code, color, path (LineString), length_m, status, line_id (the same for every version) |
| stops | org_id, name, location (Point) |
| route_stops | route_id, stop_id, seq, distance_m, planned_offset_s |
| departures | route_id, weekdays, local_time |
| trips | org_id, route_id, vehicle_id, driver_id, departure_id, service_date, started_at, ended_at, end_reason |
| position_pings | id (made on the device), trip_id, recorded_at, received_at, location, accuracy_m, distance_m, rejected_reason |
| stop_events | trip_id, route_stop_id, arrived_at, departed_at |
| incidents | trip_id, kind, opened_at, closed_at, details |
| push_alerts | org_id, line_id, stop_id, user_id (private workspaces only), endpoint, keys, walk_s, language, created_at |
| push_sent | alert_id, trip_id, kind, sent_at. The key makes repeats impossible |
| push_keys | One key pair for the whole site |
| borrowed_speeds | route_id, city, speeds (for each piece and hour), fetched_at |

Important constraints: a school organisation must be private (database check, not only application code); one active trip per vehicle and per driver (partial unique indexes); one stop event per trip and stop; one open incident per trip and kind; spatial index on `stops.location`; index on `position_pings (trip_id, recorded_at)`.

Retention: raw pings 14 days, stop events kept. Neon's free plan allows 1 GB per project, so recordings stay in files, not the database.

## 7. ETA method

**Prediction at time t for stop s:**

1. Match the vehicle to a distance along the route.
2. Add the rest of the current segment, the median time of each later segment, and dwell time at stops in between.
3. Segment time comes from history for that segment and time bucket, blended with a fallback: `w * segment_median + (1 - w) * fallback`, where `w = n / (n + k)`. More history means more trust in it.
4. Scale by a pace factor (this trip's recent times / expected times), which may shorten the time by up to 10%. Being slow does not count: measured, it says almost nothing about the next piece.
5. The range comes from 20th to 80th percentile errors measured on validation days.

**Methods compared**

| | Method |
|---|---|
| A | Simplest guess: straight-line distance at 20 km/h |
| B | Distance along the route at that route's average speed |
| C | Historical segment medians |
| D | C + fallback blending + live pace (final) |

**Data.** Live positions of Delhi's DTC and cluster buses. Checked on 2026-12-30 close to midnight, for about 8 minutes: 1,350 buses, 901 matched to a trip, and a median of 33 seconds between updates (90th percentile 240 seconds). Daytime quality still needs measuring. In the same check Chandigarh had 5 buses running and Bengaluru updated about every 160 seconds, so Delhi is the best fit. The catalogue I used lists no live feed for Dehradun.

We record 4-6 busy Delhi routes for at least 4 weeks.

**Permission comes first.**

- *Official source:* Delhi Transport Stack (Department of Transport, GNCTD). Its terms ask users to register and state what they will use the data for, and say each dataset has its own licence in the catalogue. I have not seen that licence. Registering gives a free key.
- *Mirror:* reclaim.city republishes the feed with no key. It allows free live use with credit, but says storing or republishing raw positions needs the operator's permission.
- So we register, state "student research: store positions to measure arrival predictions", and save the licence and reply in `docs/data-licence.md` **before recording**.
- *If refused:* use the APSRTC (Andhra Pradesh) open archive of GPS arrival and departure times per stop, marked ODbL. It has only 8 days and mostly longer routes, so the claim would be weaker. Its quality is unchecked.
- **Decided on 2026-12-31:** the evaluation uses the APSRTC archive, because its licence allows it today and it has GPS times to the second. Results: `docs/eta-results.md`. Delhi can follow under the same rules once the owner has permission.

**New-route test.** We pretend each route is new: train on only its first N trips, for N = 0, 5, 10, 20, 40 and all, and score the same test days each time. "Reliable" is defined before looking at results: average error within 10% of the error with full history. The app uses the answer to decide when to drop the "estimated from distance" label.

**Borrowed road speeds.** reclaim.city publishes observed bus speeds per stop-to-stop road under CC BY 4.0, with no key. Checked on 2026-12-31: Delhi has 9,004 links, 73% of them with speeds for at least 10 of the 14 hours from 7 am; Chandigarh has 1,556 links and 96%. On a typical link the fastest hour is about 1.8 times the slowest in Delhi. Dehradun is not covered.

- Match each piece of the new route to nearby links heading the same way, and use their speed for that hour.
- City-bus speeds include time at city-bus stops, so one correction factor is learned on training days.
- In the test, speeds are borrowed only from *other* routes and only from data before the test days. Otherwise the test bus would be predicting itself.

**Leave by.** From the arrival-time errors on validation days, take the early side: the time by which only 10% of vehicles had already gone. Subtract walking time.

**Fair testing**

- Split by whole days in time order: train, then validation, then test. Never by random rows, which would leak information about the same trip.
- `k`, the pace limits and the buckets are chosen on validation days. Test days are scored once, at the end.
- Report mean absolute error, 90th percentile error and range coverage, grouped by 0-5, 5-10 and 10-20 minutes ahead.
- True arrival time is derived from positions and stop status. With updates about 33 s apart it can be off by tens of seconds. Stop events across a gap over 90 s are dropped and counted.

**Honest limit:** results on a few Delhi routes show that the method works there. They do not promise the same accuracy for a new school or shuttle route with no history.

## 8. API

JSON under `/api`. Errors: `{ "error": { "code", "message", "fields?" } }`. Lists are paginated. Everything except Auth, Public and Health needs a session. The organisation comes from the URL and is checked against membership.

| Area | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth | `POST /auth/signup`, `/auth/login`, `/auth/logout`, `/auth/demo`; `GET /auth/me`; `GET, POST /links/:token` |
| Members | `GET /orgs/:slug/members`; `POST .../invites`; `PATCH, DELETE .../members/:id`; `POST .../members/:id/reset-link` |
| Parents | `GET, PUT .../members/:id/route-access` |
| Driver devices | `POST .../devices/code`; `POST /devices/link`; `GET, DELETE .../devices` |
| Settings | `GET, PATCH /orgs/:slug` |
| Vehicles | `GET, POST .../vehicles`; `PATCH .../vehicles/:id` |
| Routes | `GET, POST .../routes`; `GET, PUT, DELETE .../routes/:id` (PUT and DELETE: drafts only); `POST .../routes/:id/publish`, `/new-version`, `/retire` |
| Trips | `GET, POST .../trips`; `GET .../trips/:id`; `POST .../trips/:id/end` |
| Points | `POST .../trips/:id/pings` (1-100 points; only that trip's driver) |
| Incidents | `GET .../incidents` |
| Rider | `GET /rider/:slug`; `GET /rider/:slug/stops/:id/arrivals`; `PUT, DELETE /rider/:slug/routes/:id/alert`; `GET /push-key`. Private workspaces need a session with access to that route |
| Live | `WS /ws`: subscribe to one permitted route or, as a dispatcher, a whole organisation |

The WebSocket sends a full snapshot on subscribe, then updates. After a reconnect the client takes a new snapshot, so missed messages do not matter.

## 9. Security and privacy

- Passwords hashed with Node's built-in scrypt and a per-user salt. Sessions are random tokens, stored hashed, in `HttpOnly`, `Secure`, `SameSite=Lax` cookies.
- State-changing requests and WebSocket connections check the `Origin` header.
- Repository functions require an `orgId`, so a query without it does not compile.
- Zod validates every body, parameter and WebSocket message. Unknown fields are rejected.
- Rate limits on login, sign-up, demo, public reads and points. Limits on request size, sockets per IP, and routes and vehicles per workspace.
- Push endpoints accept only known browser push hosts over HTTPS, so the server cannot be used to call arbitrary URLs.
- Content Security Policy enabled. No secrets in the web bundle.
- Driver location is recorded only during trips and deleted after 14 days. Precise locations and tokens never go in logs.
- **Schools:** no child data is stored; access is per route; locations show only during trips. Private pages are not indexed by search engines. A real school pilot would first need a review against India's data protection law, which this project does not claim to have done.
- The Android app accepts HTTPS only. Its token is in the app's private storage, which other apps cannot read and backups leave out, and not in the system keystore: the location plugin needs a readable copy to go on after Android stops the app. The token can only drive in one workspace, and an owner can cancel it.
- The APK signing key is never committed, and a backup is kept offline. Each release lists a SHA-256 checksum.

## 10. Visual direction: transit signage

- **Idea:** a good station sign, readable at arm's length, outdoors, in a hurry. The arrival time is the largest thing on the page.
- **Type:** Mukta, an open typeface drawn for both Devanagari and Latin, so Hindi and English look like one sign. Fixed-width numerals so times do not jump.
- **Local cues:** bilingual signs in the style of Indian stations, IST and 12-hour times, Indian place names in examples.
- **Colour (changed 2026-12-31, the owner found the first version too plain):** peacock green `#0A6E6D` for links, choices and headers, on a pale green page `#F1F7F6` with white cards. Marigold `#FFBF2F` for the main action and live state only. Route colours identify routes and nothing else.
- **Signature element:** the route strip, a vertical line of stops with the vehicle moving along it. Riders, drivers and dispatchers all see the same strip.
- **Shape:** white cards with a 20 px radius and soft shadows. One dark green gradient, on the front page and behind the arrival time. No glass effects or emoji icons.
- **Home page (2027-01-01):** it asks the question in the name and answers it with our router. Headings in Anek, whose width can change. The word "door" grows wider with the distance. No cards on a 3D picture, no rows of equal boxes.
- **Motion:** buses glide between positions, numbers roll when they change, pages and cards slide in once. Nothing needed to understand the page is shown by motion alone. All of it stops with the reduced-motion setting.
- **Phones:** the arrival time is visible without scrolling.
- **Driver page:** one main action per screen, targets at least 64 px, dark by default.
- **Accessibility:** WCAG 2.2 AA. Status always has an icon or word as well as colour. Light and dark themes.

Every screen has loading, empty, error and stale states, and works from 360 px wide and by keyboard.

### Map quality

The target is a map that is as good as Google Maps **for following one bus on one route**, not for everything Google does.

| Option (checked 2026-12-30) | Decision |
|---|---|
| Google Maps with a standard key | No. Needs a billing account |
| Google Maps Demo Key | No card, but 100 requests a day per API and Google says it is for prototyping, not production. Used only for our own side-by-side checks |
| Google tiles without a key, or someone else's key | No. Breaks Google's terms and can stop working at any time |
| OpenStreetMap through OpenFreeMap | Used until stage 14. Replaced by our own engine, see section 0 |
| Ola Maps | Backup only. 100,000 free map loads a month, but its terms restrict use with machine learning and predictive analytics, which is the heart of this project. Ask Ola in writing before using it |

- We style the map ourselves: quiet background, strong route line, clear stops.
- In Stage 3 we compare 20 places on your routes with Google Maps by eye: roads, names, stop positions. Missing roads are added to OpenStreetMap from local knowledge, never copied from Google.
- If more than 2 of the 20 places would mislead a rider and cannot be fixed, we ask Ola for permission.
- Live traffic is not included. Section 0 has satellite view and usual traffic.

## 11. Deployment and budget

Cost is zero, with no payment card on any account. That is also the safety net: Render says that without a payment method it suspends services over the limit instead of billing. Limits below are from provider pages on 2026-12-30 and can change.

| Part | Service | Limit that affects design |
|---|---|---|
| Server | Render free | Sleeps after 15 min without traffic; about 1 min to wake; 750 hours a month |
| Database | Neon free | 1 GB; 100 compute-hours a month, so nothing may query it constantly |
| Map | Our own files, served by our server | 23 MB in the repository |
| CI and APK builds | GitHub Actions, public repository | Runs PostGIS as a service container |
| APK download | GitHub Releases | Users must allow installs from the browser |
| Push alerts | Browser push services | We generate our own free key pair |
| Web address | Free `onrender.com` subdomain | No custom domain |

**Card check.** Render's own article says no card is needed, but some forum users report being asked for one. Neon's plans page does not say either way. So both accounts are opened on day one, before any code. If either asks for a card, stop and choose another host; do not enter one.

**Android installs.** From 2027 Google plans to require verified developers worldwide for apps on certified Android phones. It offers students a free account for up to 50 devices, without a fee or government ID. That is enough for this project. No date for India was found.

The first visit after a quiet period will take about a minute. The README says so.

**Data credit:** the Delhi Department of Transport is credited wherever its data appears, plus reclaim.city if its mirror is used.

## 12. Success measures

- A stranger can open the demo and find the next arrival at a stop in under 30 seconds.
- The accuracy table is reproducible with one command.
- 200 simulated viewers and 20 active trips on a local production build meet F4.2.
- You can explain every module without notes.
