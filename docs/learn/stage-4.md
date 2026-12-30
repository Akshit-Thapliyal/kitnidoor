# Stage 4: how it works

## One GPS point, from the driver's phone to a rider's screen

1. The phone reads its place about every 5 seconds and stores the point on the phone first.
2. It sends stored points in order, at most 100 at a time, and deletes them only after the server confirms.
3. `recordPoints` locks the row of the trip, skips points it already has, and gives the rest to `advanceTrip` in `packages/eta`.
4. `advanceTrip` is a pure function: old progress and one point in, new progress and stop events out. It rejects inexact points, old points and impossible jumps, and finds how far along the route the bus is.
5. Progress is saved in the trip row in the same transaction. After a restart the server goes on from there, so nothing has to be rebuilt.
6. The hub collects changes for a quarter of a second, works the new state out once for each route, and sends it to everyone who watches that route.

## Points in over HTTP, updates out over a WebSocket

A driver's request must be safe to repeat, and HTTP with a clear answer does that. A viewer must hear about changes without asking, and a WebSocket does that. Each message is the **complete** state, never a difference, so a missed message cannot leave a wrong screen. If the socket fails, the page asks the same address over HTTP every 5 seconds.

## What makes sending again safe?

If the answer gets lost, the phone sends the same points again. Each point has an ID made on the phone, and the database refuses the second copy. The Android app sends each point twice on purpose (see below), so the same moment of the same trip also counts as the same point.

## The locked phone

A web page stops getting locations soon after the screen goes off. Android allows it only for a **foreground service**, a part of an app that keeps running and must show a notification. The app uses it in two ways:

- Android itself uploads each point. This works while the app's web code sleeps, or after the app is swiped away.
- Android also writes each point to a log. When the app wakes, it sends the whole log through the queue above. This fills the gaps from times without signal.

The screens are the same code as the website. Only the source of the locations differs (`LocationSource`).

## Linking a phone

A short code is easy to type but also easy to guess, so it lives 10 minutes, works once, and guesses are limited to 10 a minute. The phone gets a long random token in exchange. The server stores only its hash. The token opens just the endpoints marked `allowDevice`, and the driver's role is checked on every request. Deleting the row cuts the phone off at once.

## Old positions never look live

The server sends the age of a position, because the rider's clock may be wrong, and the page keeps counting. Up to 60 seconds is live. Up to 3 minutes is shown as old. After that the position and all arrival times disappear.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| Progress in one JSON column of the trip | Keeping it in memory | A restart in the middle of a trip loses nothing |
| Complete state in each message | Sending only changes | Much harder to get wrong. The cost is a few hundred extra bytes |
| Ending silent trips after 20 minutes, and reopening them | Ending them for good | A phone without signal looks the same as a forgotten one |
| A ready-made location plugin | Our own Kotlin service | Less code to maintain. The own service stays the fallback |
| Deleting positions after 14 days | Keeping them | Where a driver was is personal. When a bus reached a stop is not |

## What can break

- **Two servers.** The hub lives in the memory of one server. With two, riders on the second would not hear about points sent to the first. PostgreSQL `LISTEN/NOTIFY` or Redis would connect them.
- **Phone makers.** Xiaomi, Oppo, Vivo and others close background apps. The app explains the setting. Only tests on real phones can show whether that is enough.
- **An app that was closed.** If a dispatcher ends the trip while the app is swiped away, the phone goes on uploading until it is opened. The server throws those points away, and the notification stays visible.
- **The first arrival estimate is simple.** It divides the distance left by the average speed. Stage 5 replaces it.

## Found while building

- A WebSocket refused by the origin check was never closed, so the server could not shut down. The WebSocket plugin has to be registered before the checks. The tests found it, because they hung at the end.
- The stop card said "No arrival time" while it was still loading.

## Interview questions

**Why can't a web page do this?** Browsers pause pages when the screen is off, to save battery and protect privacy. Android gives background location only to a foreground service.

**What makes a retry safe?** The request can be repeated without changing the result. The ID is made once, on the phone, and a unique key ignores the second copy.

**What stops one school from watching another school's bus?** The route is looked up together with the organisation and the person's access before the socket opens. Access is checked again when members change, and at regular times. Tests try it from another workspace, as a parent of another route, and from another website.
