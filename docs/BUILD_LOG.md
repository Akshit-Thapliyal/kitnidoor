# Build log

A running record, so work can resume after an interruption.

**Owner's approvals (2026-12-31):** build stage after stage overnight without stopping between them; create the public GitHub repository `kitnidoor` and push; the owner opened the Render and Neon accounts, both free, without a card.

**Waits for the owner:** testing on real phones, real rides in Dehradun.

| Stage | State |
|---|---|
| 1 | Built and checked locally, in development and production builds. Live on Render. Not tried on a phone |
| 2 | Built and checked locally, with isolation tests over every workspace endpoint |
| 3 | Built and checked in a browser, with a keyboard-only test. The 20-place map comparison waits for the owner |
| 4 | Built. Driven on an Android emulator: locked for 3 minutes, largest gap 5.6 s, stop passed without signal off by 1.9 s. Not tried on a real phone |
| 5 | Done. Error 93 s against 189 s for average speed, on test days. A new route needs 20 trips |
| 6 | Built. A real push message reached Chrome through Google's push service. Not tried on a phone |
| 7 | Built: simulated buses on real Delhi roads. A first version replayed recorded trips from Visakhapatnam, and the owner wanted only Delhi. Not yet tried by 3 people who have never seen it |
| 8 | Built. Load, accessibility and security results are in docs. The screen reader pass and restoring a backup wait for the owner |
| 9 | Built. Rebuilt the same day after the owner's review: world of 246 km, satellite pictures, 429,000 houses, trees, moving cars, free camera. Measured on an Intel UHD laptop at desktop and phone screen size. Not tried on a real phone |
| 10 | Built. Ways by car, scooter and on foot, up to three choices, steps with landmarks, hills on the way. Checked against plain Dijkstra on 163 random trips: same cost each time. Times assume clear roads. Not compared with real drives yet |
| 11 | Built. On 40 simulated rides, 1 to 5 % of the metres are wrong with a normal phone. The nearest-road method gets 35 to 87 % wrong. Real rides are missing |
| 12 | Built. On simulated rides, 20 per direction show 80 % of the network, 40 show 97 %. No real rides yet, so the page is empty and offers a marked example |
| 13 | Built. The planner gives the same answer as trying every combination in 1,500 random cities |
| 14 | Built. Usual traffic learned from rides: 11.9 % error of driving times becomes 8.5 % with 20 simulated rides per direction. Every bus page and the editor on our own map; MapLibre, OpenFreeMap, the public router and Delhi are gone |
| 15 | Built. The flat map is now drawn like a map, 3D has real shadows, names follow their roads, and the home page is new. Measured on an Intel UHD laptop: 16 ms a picture flat, 32 ms in the hardest 3D view. Not tried on a real phone |

## Decisions

- 2027-01-01: roads and land have a rough version for far away. Rejected: more time for the slow browser test, because the map really had become three times slower from high above.
- 2027-01-01: all simulated measurements were repeated on the larger road network, because the random routes and rides change with it. Most numbers got better. Discovery with 20 rides got worse, from 87 % to 80 %. Published as measured.
- 2027-01-01: the sharp map is twice as wide, 123 km, because the owner missed Chakrata and Tehri. Highways and towns go on around it. The price: 86 MB in the repository in place of 25, and 9 MB for the first visit of the front page in place of 7. Rejected: keeping 30 m between heights. At 40 m nobody sees a difference, and the file is almost half as large.
- 2027-01-01: the front page has strong colours that do not follow dark mode. The owner found the dark one dull. Rejected: a second, dark set of the same colours, which would be dull again.
- 2027-01-01: the sources of the map fold away after six seconds. The owner wanted no mention on the page. Rejected: removing them, because the licence of OpenStreetMap (ODbL) demands a visible credit that can be found again.
- 2027-01-01: "Central Hope Town" is left out by hand. It is a real census town near Selaqui, but nobody uses the name. Signs show the way to Delhi, which lies beyond the map.
- 2027-01-01: the project covers Dehradun only. The demo of stages 1 to 8 showed Delhi; it is gone, with the recorder for its bus feed and the old sample route. The accuracy table stays as it was measured, on trips from Andhra Pradesh. Rejected: keeping both cities, because only one of them has our map.
- 2027-01-01: `/` is the same front page for everybody, and accounts begin at `/workspaces`. Before, people who were logged in never saw the new front page, and the owner judged the project by a bare list. Rejected: sending them on to their workspace, which hides the front page again.
- 2027-01-01: at night, the tilted map shows lamps where there are streets. Rejected: a flat glow on the ground, which looked like sand.
- 2027-01-01: the ground is drawn from land cover (ESA WorldCover, 0.6 MB more). Rejected: a tinted satellite photo, which shows everything equally loud.
- 2027-01-01: the pretend cars are gone. Rejected: keeping them as decoration. They looked like toys and could be mistaken for live traffic.
- 2027-01-01: new package `@fontsource-variable/anek-devanagari` (open licence) for the headings of the home page. Rejected: Mukta alone, which has only one width.
- 2027-01-01: the home page answers a question with our router. Rejected: a headline on a card over the map, as before.
- 2027-01-01: one map stays alive behind all bus pages, and pages hand it a scene. Rejected: a map in each page. It would load and fly in again with each click, and browsers allow only a few 3D pictures.
- 2027-01-01: the demo's buses are invented lines on the real roads of Dehradun, because our map has only Dehradun.
- 2027-01-01: unknown roads stay uncoloured in the traffic view. Rejected: guessing them from their neighbours. It would look like knowledge.
- 2027-01-01: `npm audit` reports two moderate faults in `glob`, below `@fastify/static`. It only reads our own folder at start, and the offered fix is an old major version. Left until a new version is out.
- 2027-01-01: browser tests run three at a time with longer waits. Seven 3D maps on one graphics card made them fail by chance. No check was loosened.
- 2027-01-01: a route needs three different rides. Rejected: two. That is easily one person.
- 2027-01-01: trips use RAPTOR with usual waits, in the browser. Rejected: a server endpoint. It would learn where people go.
- 2027-01-01: the invented example is never shown by itself. The reader asks for it, and it stays marked.
- 2027-01-01: rides are matched on the phone, and only places on roads are sent. The server checks them again. Rejected: sending raw GPS. It would show where somebody stands beside the road, and nobody needs that.
- 2027-01-01: a ride has no owner. Whoever shared it keeps a secret code on the phone to delete it. The price: a lost phone cannot delete.
- 2027-01-01: ways are searched in the browser, not on the server. It costs the free server nothing, and where people go never leaves their phone. Rejected: contraction hierarchies, which answer faster but would have to be prepared again for each hour of traffic. Plain A* already takes 13 ms.
- 2027-01-01: the map opens flat, as people expect of a map. From straight above it is drawn in calm colours, and turns into the 3D picture as it tilts.
- 2026-12-31: the map is streamed in tiles instead of two files. 23 MB in the repository buys satellite detail and 429,000 houses. Rejected: drawing the ground from vector areas only, as before. Open data for Dehradun is too thin for that.
- 2026-12-31: new direction. Dehradun, no API keys, own map, routing, matching and discovery. The owner chose the order and wants a completely new, far richer look.
- Local and test database is PGlite with PostGIS (nothing to install). CI also runs against a real PostGIS server.
- Node runs the TypeScript API directly, so the server has no build step.
- Sample route is invented for testing and labelled so. Its road line comes from OpenStreetMap.
