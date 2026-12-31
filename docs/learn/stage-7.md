# Stage 7: how it works

## Two cities

The owner wanted Delhi. Delhi's live positions are open to read, but nothing says that they may be recorded and shown again. So the demo has two parts:

- **Delhi, the default: simulated.** `npm run demo:delhi` invents trips. The roads are real (OpenStreetMap), and so are the usual bus speeds for each road and hour (reclaim.city, CC BY 4.0). Where no speed is known, it uses a typical one. Chance adds the delays, always from the same seed, so the file can be made again.
- **Visakhapatnam: recorded.** Real trips, whose licence allows it.

The accuracy figures come **only** from real trips. The Delhi demo proves nothing about accuracy: a simulator would only be marking its own work.

Both files have the same form, so the rest of this page is true for both.

## The demo is a function of the time

`apps/api/src/demo/recorded-trips.json` holds one real morning: 52 trips on four routes in Visakhapatnam, 8 to 11 am on 9 November 2026. It also holds the trips of the days before, to learn from.

For every request, `replay.ts` asks: *what would the clock of that morning show now?* The three hours repeat all day. From that moment follows everything else:

1. Find the trips that were on the road then.
2. Place each bus between the last and the next recorded moment.
3. Hide everything that had not happened yet.
4. Run **the app's own prediction code** on what is left.
5. Move all times to today.

So there is no process that moves buses and no stored state. That gives three things for free:

- **Two visitors always see the same.**
- **It costs nothing while nobody watches.** Only a timer sends updates, and it stops with the last viewer.
- **Nobody can break it.** There is no database behind it, so there is nothing to write to.

## Honest labels

- "Simulated buses" or "Replay of recorded trips" stands on every page of the demo, and on the board.
- Recorded are the times **at stops**. The position between two stops is calculated, and the text says so.
- The school is invented, and its name says so. Its bus is one of the simulated Delhi routes.
- Route codes and colours are ours. The archive has none.
- The road between the stops comes from a bicycle router. The car router made U-turns to reach stops on the other side of divided roads.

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
