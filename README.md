# KitniDoor

Live bus arrival times for Indian schools, companies and campuses. The name is Hindi for "how far?".

**Status: in development.** Working today: private and public workspaces with roles and invite links, and a bus that shares its location from a phone browser with riders on a map, in English and Hindi. Your own routes, arrival times and the Android driver app come next. See [PLAN.md](PLAN.md).

## Run it

You need Node 26. Nothing else: the local database runs inside Node.

```
npm install
npm run db:seed
npm run dev
```

Open http://localhost:5173. The seed adds a sample workspace. Its login is in `apps/api/src/db/sample-account.ts` and works only on your computer.

| Command | What it does |
|---|---|
| `npm run check` | Types, lint and formatting |
| `npm test` | All tests. Set `TEST_DATABASE_URL` to use a real PostGIS server |
| `npm run build` then `npm start` | The production build on http://localhost:3000 |
| `npm run owner:reset -- --email you@example.com` | A password reset link for a locked-out owner |
| `npm run record -- --routes 641 --check` | Reads Delhi's public bus feed and stores nothing |

## How it works

```
driver's phone --POST position--> Fastify API --> PostgreSQL + PostGIS
rider's browser <--GET route, every 5 s-- Fastify API
```

- `apps/api`: HTTP routes, then services (rules), then repositories (SQL)
- `apps/web`: React app for riders and drivers
- `packages/shared`: schemas used by both sides, so they cannot disagree
- `tools/recorder`: reads the public vehicle feed

## Known limits

- The sample route is invented for testing. It is not a real bus service.
- The web driver page works only while the page is open and the screen is on.
- Recording Delhi's feed is locked until permission to store it is documented.

## Data credits

Map data © OpenStreetMap contributors, under the ODbL. Map tiles by OpenFreeMap and OpenMapTiles. Delhi vehicle feed through maps.reclaim.city.
