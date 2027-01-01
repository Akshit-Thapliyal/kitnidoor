# KitniDoor: build plan

Eight stages over about 15 weeks, at zero cost. Week ranges are rough planning guesses for part-time work, not measurements. Feature codes (F1.3 etc.) refer to [SPEC.md](SPEC.md).

**Every stage is done only when:** its tests pass in CI, it is deployed, its screens have loading, empty and error states, it works at 360 px and by keyboard, and you can answer its interview questions without notes. Then stop for approval.

| Stage | Weeks | You can see |
|---|---|---|
| 1. Walking skeleton | 1-2 | Your phone moving on a deployed map |
| 2. Workspaces and access | 3-4 | Two schools that cannot see each other |
| 3. Routes and stops | 5-6 | A local route you drew, on its rider page |
| 4. Live trips and Android app | 7-9 | A trip tracked with the phone locked |
| 5. Learned ETAs | 10-11 | The accuracy table for Delhi buses |
| 6. Incidents and alerts | 12 | A parent's phone buzzes before the bus arrives |
| 7. Public demo | 13 | A stranger can try it with no sign-up |
| 8. Hardening and polish | 14-15 | Load, accessibility and security results |

On 2026-12-31 the owner approved building stage after stage overnight, without stopping for approval between them. Each stage is still tested and committed on its own.

If time runs short, cut in this order: dark theme for the dispatcher, incident kinds beyond late and silent. Do not cut Stage 5 testing, isolation tests or the screen-off tests.

## Dehradun: stages 9 to 15

Agreed on 2026-12-31. See SPEC section 0. Work happens on branches, and the Delhi version stays live until stage 14.

| Stage | You can see | Status |
|---|---|---|
| 9. Map engine | Dehradun in 3D on our own map, at `/dehradun` | Built twice, on branch `map-engine`. The owner found the first one static, small and hard to move |
| 10. Directions | From, to, route choices and times by car, scooter or on foot. Opens in flat 2D, with one Map / 3D / Satellite switch | Built on branch `map-engine` |
| 11. Map matching | A messy GPS trace snaps to the roads it drove, and gives real road speeds. People can record and share rides | Built on branch `map-engine`, measured on simulated rides |
| 12. Network discovery | Bus and Vikram routes and stops appear by themselves as rides are added | Built on branch `map-engine`, measured on simulated rides |
| 13. Trip planner | Fastest arrival by walking, bus and Vikram, with changes | Built on branch `map-engine` |
| 14. Usual traffic and one finished app | Slow hours by road, every page in the new look on the own map, Delhi and MapLibre removed | Built on branch `map-engine`, traffic measured on simulated rides. Waits for the owner to replace the live site |
| 15. A map, not an animation | The flat map drawn with the care of a printed one, soft shadows in 3D, names along roads, and a new home page | Built on branch `map-engine`. Waits for the owner's opinion |

**Direction agreed on 2027-01-01:** the feel and main features of a map app, but with one thing done better than anybody: the fastest way across Dehradun by bus, Vikram and on foot. Left out on purpose: reviews, street photos, voice navigation, other cities. Live traffic is never invented. We learn usual slow hours from recorded rides, and show live delays only while people share rides.

**Biggest risk: real rides.** Stages 11 to 13 can be built and tested on simulated trips, but the claim needs real ones. Target: 3 routes, about 20 rides each, recorded by the owner and friends who agree. Recording should start during stage 11.

---

## Stage 1: Walking skeleton

**Goal:** UI, API and database working end to end, deployed. Data recording starts.

**Status:** built and tested locally. Waiting for the owner: deployment, the walk with a phone, and the data licence.

**Day-one checks, before any code (you do these)**
- Open free Render and Neon accounts. If either asks for a payment card, stop and tell me; we choose another host.
- Register on Delhi Transport Stack as a data user. State: "student research: store bus positions to measure arrival predictions". Save the licence and reply. Recording waits for this.

**Tasks**
- New Git repository, npm workspaces, strict TypeScript, linting, CI with PostGIS.
- Local database: PGlite, which is PostgreSQL with PostGIS running inside Node, so nothing needs installing. CI runs the same tests on a real PostgreSQL server. Production uses Neon.
- Tables for one route, its stops and position points; a seed script.
- `GET /health`, `GET` route with latest position, `POST` position (needs a secret driver token from the environment).
- Rider page with map, route line, stops and vehicle, refreshed by polling.
- Bare driver page that shares location.
- Deployment files for Render. Going live needs the owner's accounts.
- Recorder: poll the feed every 15-30 s, keep 4-6 busy Delhi routes, write compressed daily files. Log gaps. Built and tested on a small sample first; long recording starts once permission is clear.
- One-hour daytime quality check of candidate routes before choosing them.

**Tests:** position endpoint rejects a missing token and bad coordinates; a saved position is returned by the read endpoint; the recorder parses a saved sample of the feed and skips duplicates.

**Done when:** you walk outside with your phone and the marker moves on the public URL, and the data licence question is answered. If allowed, the recorder has also saved one full session.

**Recording note:** your laptop must be on. Record the same window every weekday, for example 8-11 am IST, aiming for 20+ days before Stage 5.

**Interview:** Why PostGIS? What happens between the phone and the map? Why not commit `.env`?

## Stage 2: Workspaces and access

**Goal:** real accounts and strict isolation between organisations (F1).

**Status:** built and tested locally.

**Tasks**
- Users, organisations, memberships, sessions, one-time links.
- Sign-up, login, logout, invite, member management, reset links, owner recovery script.
- Shared guards for session, organisation and role; repositories that require `orgId`.
- Public and private workspaces; school workspaces always private.
- Parent invites. Access to specific routes is added in Stage 3, when routes exist.
- Origin check, rate limits, consistent error format.
- App shell and design basics: type, colours, buttons, fields, messages.
- Replace the Stage 1 driver token with a session.

**Tests:** a table-driven test calls every org-scoped endpoint as another organisation and expects 404, and as each role; it fails if a new endpoint is missing from the table. Also: expired and reused invites, removed member loses access, last owner protected, login rate limit, a school workspace cannot be made public.

**Done when:** two workspaces in two browsers cannot reach each other's data.

**Interview:** Sessions or JWT, and why? How is one tenant's data kept from another? Why 404 and not 403?

## Stage 3: Routes and stops

**Goal:** a dispatcher can describe a real service (F2).

**Tasks**
- Vehicles: add, rename, archive.
- Route editor: draw a line, add and order stops, planned offsets, departures.
- Checks for stop distance and order; publish; new version.
- Route strip component.
- Map styling, then the 20-place comparison with Google Maps; fix gaps in OpenStreetMap.
- "Walk there" and "Street View" links.
- Rider page with routes and stops, in English and Hindi.
- Parent access to chosen routes, with a parent home screen.

**Tests:** stop too far from the line, stops out of order, loop route, published route cannot be changed, new version leaves the old one intact, departures around midnight IST, a parent gets 404 for every route they were not given. Browser test: create and publish a route using only the keyboard.

**Done when:** you publish a real route from your own city and open it on your phone in Hindi.

**Interview:** How do you find how far along a line a point is? Why make published routes immutable?

**Status (2026-12-31):** built and tested, including a keyboard-only browser test. Added beyond the list: "Follow the roads", autosave and undo. Waits for the owner: the 20-place comparison with Google Maps, and publishing a real route from their city.

## Stage 4: Live trips and Android app

**Goal:** a complete trip from driver to rider in real time (F3, F4), using ETA method B, with the driver's phone locked.

**Tasks**
- **First, a two-day trial:** a bare Android app that records and uploads location for 30 minutes with the screen off, on a real phone. This decides plugin or own Kotlin service.
- Android app: driver screens, link code, revocable device token, permission and battery-setting guidance. APK built by GitHub Actions.
- Trip start, end and automatic end.
- Web driver page: permission flow, batching, offline queue, wake lock, clear status.
- Matching in `packages/eta`: distance along route, jump rejection, loop handling, stop events.
- WebSocket with snapshot then updates, heartbeat, reconnect.
- Rider arrivals with stale-data rules; dispatcher live map and trip list.
- Rebuild live state after a restart.
- Replay tool that drives a trip from a recorded file, for development and tests.

**Tests:** matching on straight, loop and overlapping routes; jumps; out-of-order and duplicate points; mid-route start; skipped stops; restart mid-trip; a socket cannot subscribe to another organisation or, for a parent, another route; a revoked device cannot upload. Browser test: driver goes offline and returns with no lost points.

**Phone tests, by hand, recorded in a table:** 30 minutes with the screen locked, app swiped away, battery saver on, and a restart, on at least two phones from different makers. Never operate the phone while driving; ride as a passenger.

**Done when:** a real trip with the phone locked and 2 minutes of airplane mode shows correctly on a second device, and F3.7 is met.

**Interview:** Why can't a web page do this? What is a foreground service? Why HTTP in and WebSocket out? What makes a retry safe? What breaks with two servers?

**Status (2026-12-31):** the server, all screens and the Android app are built. A browser test covers a drive with lost signal and a reload. The app is built by GitHub Actions and driven on an emulator with a locked screen, see `docs/BUILD_LOG.md` for the result. **Not done:** the tests on real phones. Until then F3.7 is not met. Changed from the list: the replay tool (`npm run drive`) makes up its positions, because there is no recorded trip yet.

## Stage 5: Learned ETAs

**Goal:** a better prediction and honest evidence for it (F5).

**Tasks**
- Clean Delhi recordings into trips and stop events (or the APSRTC archive if permission was refused); report how much data was dropped and why.
- Fix and commit the day split before looking at any results.
- Methods A, B, C and D behind one interface.
- Borrowed road speeds for routes with no history, compared with distance only. Speeds come only from other routes and earlier days.
- "Leave by" check: how often it would have caught the bus, against the promised 90%.
- New-route test: accuracy with 0, 5, 10, 20, 40 and all past trips, with "reliable" defined in advance.
- `npm run eta:evaluate`: error by time ahead, range coverage, results table.
- Tune on validation days only, then score test days once.
- Update segment statistics in the app when a trip ends; show ranges.
- "How accurate is this?" page with method, results and limits.

**Tests:** hand-worked predictions; no history, little history and lots of history; pace limits; no test-day data in training; evaluation gives identical output on two runs.

**Done when:** the accuracy table and the new-route chart are published and reproducible, whatever they show.

**Interview:** How many trips does a new route need, and how do you know? Why medians? Why split by day? Where does it still go wrong? Why not a neural network?

**Status (2026-12-31):** done with the APSRTC archive instead of Delhi. Results: `docs/eta-results.md`. Changed from the list: segment statistics are worked out from the stored trips when needed, instead of being kept in a table.

## Stage 6: Incidents and alerts

**State:** built. A real push message reached Chrome on a computer. A phone has not been tried.

**Goal:** the system notices problems before riders complain (F6).

**Tasks**
- Incident rules as pure functions with separate open and close thresholds.
- Timers for silent trips that run only while trips are active.
- Dispatcher attention list and trip detail.
- "Leave by" time on the stop page, from the rider's walking time, with one alert at that moment.
- Push: subscribe, send, remove expired subscriptions, prevent duplicates.

**Tests:** each rule opens, holds and closes on replayed traces; a trip hovering near a threshold does not flap; waiting at the first stop is not a stall; one alert per rider per trip; disallowed push hosts rejected; school alerts contain no stop or route name.

**Done when:** a replayed stall appears in the attention list, clears itself, and your phone receives an arrival alert.

**Interview:** How did you choose thresholds? How do you stop repeated alerts?

## Stage 7: Public demo

**State:** built. Trying it with 3 people waits for the owner.

**Goal:** a recruiter understands it in one minute (F7).

**Tasks**
- Simulate buses on real Delhi roads at their usual speeds, including some delays (changed 2026-12-31). Use Delhi recordings only if republishing is allowed.
- Replay in the server, running only while watched; "Simulated buses" label and data credit.
- Sample school workspace seen as a parent, marked as invented.
- Read-only demo session.
- Landing page showing the live arrivals board itself, not a stock picture.
- README with screenshots, architecture, results, limits, APK install steps and data credit.

**Tests:** a demo user cannot write to any endpoint; replay stops when the last viewer leaves; two viewers see the same state.

**Done when:** someone who has never seen it finds the next arrival at a stop within 30 seconds, without help. Try it with 3 people and fix what confuses them.

**Interview:** How did you keep it within free limits?

## Stage 8: Hardening and polish

**State:** built, except a screen reader pass by a person and restoring the database, which wait for the owner.

**Goal:** evidence that it is solid.

**Tasks**
- Load test: 200 viewers and 20 trips on a local production build. Record results and the first bottleneck.
- Accessibility: automated checks plus a full keyboard and screen reader pass.
- Security review against SPEC section 9; dependency audit; content security policy.
- Structured logs without locations or tokens; health check covering the database; retention clean-up when a trip ends.
- Restore the database once from a backup and write down the steps.
- Bundle size, slow-network check, design consistency pass.
- Short decision records for the 5 biggest choices.

**Tests:** full browser suite on desktop and mobile sizes; retention deletes only old points.

**Done when:** load, accessibility and security results are in the README, including anything not fixed.

**Interview:** What fails first at 10 times the load, and what would you change?

---

## Main risks

| Risk | Response |
|---|---|
| Too few recorded days | Start in Stage 1. With under 15 usable days, shorten claims, not testing |
| Delhi does not permit storing positions | APSRTC open archive, with a weaker claim. Decided in Stage 1, not Stage 5 |
| Feed changes or access is withdrawn | Hide the feed format behind one parser |
| OpenStreetMap is weak in your area | 20-place check in Stage 3, fix the map |
| Borrowed speeds do not help | Publish the comparison; the app keeps whichever method measured better |
| A host asks for a payment card | Found on day one. Change host; never enter a card |
| Android rules on installing APKs tighten in 2027 | Free student account, up to 50 devices |
| Learned method does not beat the baselines | Publish the result and analyse why; still a good interview story |
| Some phone makers kill background apps | Trial first in Stage 4, setup guidance, published test table |
| Free server is asleep when a recruiter visits | Say so in the README; open the site before an interview |
| Scope growth | New ideas go to a "later" list, not into the current stage |
