# Stage 1: how it works

## The path of one position

1. The driver's browser gets a location from GPS and gives it a random `id`.
2. `POST /api/routes/:routeId/positions` checks the driver code, then checks the body against the shared Zod schema.
3. PostGIS stores it. The `id` is the primary key, so a retry cannot store it twice.
4. The rider's page asks for the route every 5 seconds. The server sends the position's age in seconds, not only its time, because a phone's clock can be wrong.
5. The page shows live (up to 60 s), stale (up to 180 s) or lost. A lost bus is removed from the map, since an old position misleads more than none.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| Polling every 5 s | WebSocket now | One less moving part while proving the path. Stage 4 replaces it |
| PostgreSQL inside Node for local work | Docker | Nothing to install. CI repeats the tests on a real server |
| Node runs TypeScript directly | A compile step | No server build, and errors point to real lines |
| Trust private proxy addresses only | Trust every proxy | Otherwise anyone can fake an address and avoid the rate limit |

## Bugs found while building

- The feed library reads a missing stop number as 0, which looks like the first stop. The recorder now stores "unknown".
- MapLibre 6 needs its worker file named explicitly. Without it the map is blank.
- While the server woke up, riders saw an error and nothing retried. The page now retries by itself.
- A shared `PORT` setting made the API take the web server's port. The development API now has its own.

## What can break

- The free server sleeps, so the first visit can take up to a minute.
- Every open page asks every 5 seconds, so load grows with viewers.
- Everyone with the driver code can post for any route. Stage 2 replaces it with accounts.

## Interview questions

**Why PostGIS?** The main questions are about distance along a road: how far the bus is from a stop, or how far a stop is from the line. PostGIS answers them in metres on a curved earth, next to the data, with an index.

**What happens between the phone and the map?** The path above. Name the checks: code, schema, accuracy, duplicate id, freshness.

**Why not commit `.env`?** Git keeps history. A secret removed later can still be read in an old commit, and this repository is public. `.env.example` shows which settings exist without their values.
