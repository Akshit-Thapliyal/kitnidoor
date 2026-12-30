# Stage 3: how it works

## From clicks to a route

1. The dispatcher clicks along the road, or places stops and presses "Follow the roads". That button asks a free OpenStreetMap routing service for the driving route through the stops.
2. The draft saves by itself about a second after each change. Undo works on the whole draft.
3. `findRouteProblem` in `packages/eta` finds the first thing that is still wrong. The editor shows it, and the server checks it again when publishing. It is one function, so they cannot disagree.
4. Publishing swaps the new version in for the old one in a single transaction.

## How far along the line is a stop?

`packages/eta/src/line.ts` turns the line into straight pieces. For each piece it finds the closest point to the stop, clamps it to the ends of the piece, and adds the length of everything before it. Over a few metres the earth is flat enough for school geometry: one degree east is shorter than one degree north, so each gets its own scale. Tests compare it with PostGIS.

**The nearest point is not always the right one.** On a loop, the first and last stop are the same place: is it 0 km or 9 km? `placeStops` lists every time the line passes near each stop. It then picks the increasing sequence that is closest overall. This is dynamic programming: the best way to place stop 5 only needs the best ways to place stop 4.

## Versions

- A route has a `line_id` that never changes. Each version is a row of its own with a status: draft, published or retired.
- Links, parent access and drivers use the `line_id`, so they survive an edit.
- Two partial unique indexes allow at most one draft and one published version, even if the code has a bug.
- A published version never changes, because learned travel times belong to the exact road that was driven.

## Parent access

`route_access` holds one row for each parent and route. It points to the membership, so removing someone removes their access too. A route a parent was not given answers 404, the same as one that does not exist.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| Distances in our own code | PostGIS | The editor, the server and the later matching must give the same answer, and the editor has no database |
| A new version for each edit | Changing the route | Old trips and learned times stay correct |
| Saving by itself | A Save button | Nobody loses work. The cost is handling failed and overlapping saves |
| Roads only on request | Snapping every click | The free service allows light use, and a bus may use a road the service would not pick |
| A light map in dark mode too | A dark map | The dark one was hard to read |

## What can break

- The routing service may be down or choose a wrong road. Drawing by hand still works.
- "Follow the roads" sends the stop places to FOSSGIS in Germany. The editor says so.
- Two dispatchers editing the same draft overwrite each other: the last save wins.
- Suggested times assume 18 km/h. They are a starting point, not a measurement.

## Interview questions

**How do you find how far along a line a point is?** Project the point onto each piece of the line, keep the closest places, and add up the length before them. For ordered stops, choose the best increasing sequence.

**Why make published routes immutable?** A trip recorded on the old road must keep the old road. If the line changed under it, its distances and learned times would be wrong without anybody noticing.

**What happens when two people publish at once?** The rows of that route are locked first, so the second waits, sees that the draft is gone, and gets a clear 409. The unique index is the safety net.
