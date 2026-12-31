# Stage 7: how it works

> Since stage 14 the demo shows invented lines on the roads of Dehradun, made by `npm run demo:make` into `apps/api/src/demo/trips.json`. The idea below is the same.

## Why Delhi, and why simulated

The demo shows Delhi, a city that everyone here knows. Delhi's live positions are open to read, but nothing says that they may be recorded and shown again. So the buses are simulated:

- **Real:** the roads (OpenStreetMap), and the usual bus speeds for each road and hour (reclaim.city, CC BY 4.0).
- **Invented:** the routes, the buses, their timetable and their delays. Chance adds the delays, always from the same seed, so `npm run demo:delhi` makes the same file again. Where no speed is known, it uses 18 km/h.

The accuracy figures do **not** come from this demo. They come from 6,626 real trips in Andhra Pradesh, whose archive is openly licensed. A simulator would only be marking its own work.

## The demo is a function of the time

`apps/api/src/demo/delhi-trips.json` holds one simulated morning on four routes, 8 to 11 am. It also holds the trips of the days before, to learn from.

For every request, `replay.ts` asks: *what would the clock of that morning show now?* The three hours repeat all day. From that moment follows everything else:

1. Find the trips that were on the road then.
2. Place each bus between the last and the next known moment.
3. Hide everything that had not happened yet.
4. Run **the app's own prediction code** on what is left.
5. Move all times to today.

So there is no process that moves buses and no stored state. That gives three things for free:

- **Two visitors always see the same.**
- **It costs nothing while nobody watches.** Only a timer sends updates, and it stops with the last viewer.
- **Nobody can break it.** There is no database behind it, so there is nothing to write to.

## Honest labels

- "Simulated buses" stands on every page of the demo, and on the board.
- The school is invented, and its name says so. Its bus is one of the simulated Delhi routes.
- The roads come from a car router. It made long detours to stops on the other side of divided roads, so the script tries several points beside each stop and keeps the shortest route.

## A bug that the demo found

The server allowed 300 requests a minute for each address. One visitor needs 19. So **the sixteenth person in one minute on a school's Wi-Fi was refused**. In India, whole mobile networks can also share an address.

Nobody had noticed, because every test used few visitors. It appeared when the browser tests grew from 4 to 8 and started to fail together.

Now files do not count, browsers keep them for a year, and the API allows 3,000. Logging in keeps its limit of 10, because guessing passwords is what a limit is for.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| A function of the time | A bus simulator that writes to the database | No clean-up, no running costs, no drift between viewers |
| An archive from Andhra Pradesh | Delhi | Its licence allows republishing. Delhi's needs permission first |
| The real board on the front page | A picture or a video | It cannot become outdated, and it proves that the product works |

## What can break

- **The seam.** Every three hours the morning starts again and all buses jump.
- **Speed between stops is even**, so a bus does not stop at a red light in the replay.
- **The sample is one morning.** It shows real delays, but always the same ones.

## Interview questions

**How did you keep it within free limits?** Nothing runs without a viewer, the demo never touches the database, and the free database can sleep. No service needs a payment card.

**How do you know the demo does not cheat?** A test checks that no time lies in the future, and compares the predictions with what the recording did next.
