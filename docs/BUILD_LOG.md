# Build log

A running record, so work can resume after an interruption.

**Owner's approvals (2026-12-31):** build stage after stage overnight without stopping between them; create the public GitHub repository `kitnidoor` and push; the owner opens Render and Neon accounts in the morning.

**Waits for the owner:** Render and Neon accounts, testing on real phones, Delhi's data licence before any long recording.

| Stage | State |
|---|---|
| 1 | Built and checked locally, in development and production builds. Not deployed, not tried on a phone |
| 2 | Built and checked locally, with isolation tests over every workspace endpoint |
| 3 | In progress |

## Decisions
- Local and test database is PGlite with PostGIS (nothing to install). CI also runs against a real PostGIS server.
- Node runs the TypeScript API directly, so the server has no build step.
- Sample route is invented for testing and labelled so. Its road line comes from OpenStreetMap.
