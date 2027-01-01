# KitniDoor

Live bus arrival times for Dehradun. The centrepiece: KitniDoor finds the city's bus network by itself, from raw GPS of phones on buses, and then predicts arrivals. Map, routing, matching and discovery are our own code. No API keys, no map or routing services. Read `SPEC.md` (section 0 first) and `PLAN.md`.

**All 15 stages are built.** The app covers Dehradun only and is live at https://kitnidoor.onrender.com. Next: real rides and real phones. Update this line when a stage starts or ends.

## Your role

If `prompt.md` is present, follow it: run its checklist at the end of every stage. The app should feel fluid, attractive and obvious to use, never like a basic student project.

Act as a senior engineer building this with a final-year B.Tech CSE student, who must be able to explain every part in an interview.

- Before a significant choice, give the options, your recommendation and the trade-off in plain language.
- Push back on weak ideas and scope growth. Say when you are unsure, and check instead of guessing.
- Review your own changes for bugs, security and simplicity before calling them done.
- End each stage with `docs/learn/stage-N.md`: how it works, why, what can break, and answers to the interview questions.

## Working rules

- **Spend nothing.** No paid plans, trial credits, paid APIs, store fees, domains or payment cards. If a service asks for a card, stop and tell the owner.
- Build one stage at a time, tested and committed before the next. (The owner waived the stop between stages on 2026-12-31.)
- Prefer simple, readable code. Ask before adding a major dependency.
- Keep secrets out of code and git. Keep `.env.example` current, with placeholders only.
- Validate input and handle errors on every endpoint.
- Every screen needs loading, empty and error states, and must work on mobile and by keyboard.
- Never weaken or skip a test to make it pass.
- Never use fake data or stubs without telling the owner. Make small commits with clear messages.
- At the end of a stage: say what was built, how to run it, what was tested, what is not verified, and ask the stage's interview questions.

## Stack

Node 26, TypeScript (strict), npm workspaces. Fastify, Zod, Drizzle, PostgreSQL + PostGIS. React, Vite, TanStack Query, our own WebGL map (`packages/map`). Capacitor for the Android driver app. Vitest and Playwright. Render and Neon.

## Commands

```
npm install
npm run dev            # API and web together
npm run check          # types, lint and format
npm test               # unit and API tests (uses TEST_DATABASE_URL)
npm run test:e2e       # browser tests (Playwright)
npm run db:migrate
npm run db:seed        # refuses to run against production
npm run load           # measure the server under load (`drive`: an invented bus)
npm run demo:make      # make the simulated trips of the demo
npm run map:build      # our map files (first `map:fetch`, `map:pictures`, `map:cover`)
npm run city:example   # the invented example network (`city:`, `rides:`, `traffic:measure` check it)
npm run home:story     # the drawing on the home page (`home:sheets`: its map layers)
npm run map:roads      # the road network (check it with `npm run routes:measure`)
npm run eta:evaluate   # reproduce the accuracy table (add `-- --tune` for validation days)
```

## Structure

- `apps/api`: routes (HTTP only) -> services (rules) -> repositories (SQL)
- `apps/web`: rider, parent, driver, dispatcher and landing pages
- `apps/driver`: Android shell with background location
- `packages/shared`: Zod schemas and types used by both sides
- `packages/eta`: distances, stop placement, timetable and predictions. Pure functions only. No database, network or system clock; pass time in
- `packages/map`: map file format, geometry and camera (pure), and `src/view` (WebGL drawing, browser only)
- `packages/routing`: road network, costs, search and map matching. Pure. Runs in a web worker
- `packages/transit`: finds routes, stops and slow hours in rides, and plans trips. Pure
- `tools/map-builder`: raw open data -> map files
- `tools/simulator`, `tools/evaluate`: scripts for development and measuring

## Conventions

- Every tenant query takes `orgId`. Another organisation's record returns 404.
- New org-scoped endpoints must be added to the tenant-isolation test table.
- Errors use `{ error: { code, message, fields? } }`. Never send stack traces or database messages.
- Rider, parent and driver text goes through translation files, in English and Hindi.
- Store times in UTC. Convert with the organisation's time zone only for display and departures.
- Put units in names: `distanceM`, `durationS`, `accuracyM`.
- Coordinates are `[lng, lat]` everywhere, as in GeoJSON.
- Published routes are immutable. Create a new version.
- Change the schema only through migrations. Never edit one that has been applied.
- No `any`. Comments explain why, not what.
- Bug fixes start with a failing test.

## ETA rules

- Split data by day, in time order. Never by random rows.
- Tune on validation days. Do not look at test days until the final score.
- Publish the measured result even if it is worse than a baseline.

## Privacy and data

- Record driver location only during an active trip. Never log precise locations or tokens.
- Rider and parent responses never identify drivers. Never store data about a child.
- School workspaces are always private. Parents see only routes they were given.
- Record rides only of people who agreed. Credit every source. No government logos.
- Raw recordings stay in `data/`, which is ignored by git. Commit only small samples.

## Design

- Map: our own engine, with data from OpenStreetMap, Microsoft (houses), ESA WorldCover (woods) and Copernicus (heights, pictures), credited by `MapCredit`: six seconds on the first map of a visit, then behind its "i" button, and in the README. OpenStreetMap's licence needs this, so never remove it. Pages do not mention the sources otherwise. Say that hills are drawn 1.5 times too high, and that clouds and water are decoration. Never draw invented cars. Never load Google tiles, use someone else's key or copy Google's map data. Plain links to Google Maps are fine.
- Pages with a map stand on `apps/web/src/stage`: one map stays alive, and a page hands it a scene (`useScene`). The living map fills the screen, glass panels float on it, and colours follow the sun. Peacock green and marigold. Arrival time is the largest element, and visible on a phone without scrolling. The home page (`src/home`) is a poster in strong colours, the same by day and at night. See SPEC section 10.
- Yellow is for the main action and live state only. Route colours only identify routes.
- Use the variables at the top of `styles.css`, not new colours. Motion must stop with the reduced-motion setting.
- Never show status by colour alone, or old positions as live.
