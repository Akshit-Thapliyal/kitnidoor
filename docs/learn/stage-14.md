# Stage 14: slow hours, and one finished app

## Usual traffic

Google knows traffic because millions of phones report. We have a few rides per road. So the question is not "how slow is this road at 8?" but "what may I believe after three rides?"

### What one ride tells

The matched ride gives seconds on each road. Divided by the seconds we expect on a clear road, that is a **pace**: 1 is normal, 2 is twice as slow.

- A road of 40 m is over in five seconds, so its own pace is mostly noise. We measure over 300 m before and after it.
- Buses stop and Vikrams crawl. So each ride is compared with others **of its kind**.
- Paces are averaged as **logarithms**. Then "twice as slow" and "twice as quick" cancel out, as they should.

### Putting three guesses together

    pace(road, hour) = city(hour) x road x special(road, hour)

All rides together know the city at 8 o'clock well. Fewer know this road. Very few know this road at 8. So each part is pulled towards "nothing special" by some imagined ordinary rides. With much data they do not matter, with little they protect us. This is called **shrinkage**.

A road needs three different rides around that hour, or it stays without colour. One ride proves nothing, and could show who rode.

### Does it help?

`npm run traffic:measure`, on simulated rides with another random seed than for tuning. Error of driving times:

| Rides per direction | Error |
|---|---|
| Clear roads assumed | 12 % |
| 5 | 12.3 % |
| 10 | 10.4 % |
| 20 | 8.5 % |
| 40 | 7.5 % |
| Perfect knowledge | 6.2 % |

Five rides teach almost nothing. That is a result too. Perfect knowledge is not zero, because no two drives are the same.

**These numbers are from a simulator that we wrote.** They show that the method finds a pattern that is there. They do not show how Dehradun behaves.

## One map behind all pages

`apps/web/src/stage` holds one living map. The rider, demo, workspace and editor pages stand on it as panels.

- A page does not draw. It hands over a **scene**: lines, marks, a pin and places to fit.
- When you go from the list to a route, the same map flies there. Nothing loads again.
- Buses are ordinary HTML elements over the map. The engine tells where a place is on the screen (`screenOf`), so a screen reader and the keyboard can reach them.
- The route editor asks the opposite question: which place is under this pixel (`placeAt`)? "Follow the roads" uses our router in a web worker.

With that, MapLibre, OpenFreeMap and the public routing server are gone, and the browser may no longer load anything from another site (Content-Security-Policy `'self'`).

## Colours that follow the sun

All colours are written once, as `light-dark(day, night)`. An element that says `color-scheme: dark` turns everything inside it to night. So the panel over a night map is dark although your phone is in light mode.

**A bug worth telling:** the build tool translated `light-dark()` for old browsers, and did that once for the whole page. Dark panels got dark text. We now tell the tool which browsers we support, and it leaves the function alone. The price: browsers from before 2024 do not show the right colours.

## Another bug worth telling

On phones, a long route was off to the side of the map. The camera wanted to go further out than it may. It was moved for the panel first and stopped at its limit afterwards, so the shift was far too large. Now the limit comes first. A test caught it before the fix.

## What can break

- Weekdays and Sundays are not told apart.
- The hour of departure counts for the whole trip. For 30 minutes in one city that is fine, for two hours it is not.
- Somebody could send invented rides. The limits: three rides, places on roads, believable speeds, and a limit per address. A patient liar gets through.
- The browser tests failed by chance when seven 3D maps shared one graphics card. Now three run at once.

## Interview questions, with answers

**Why not a neural network for traffic?** We have tens of rides, not millions. Three averages with shrinkage can be explained, and unknown stays unknown.

**Why are roads without rides not coloured like their neighbours?** Because the reader cannot tell a guess from a measurement on a map. Empty is honest.

**Why does A\* still work when roads get slower?** Its estimate must never be more than the real rest of the way. Slow hours only add time, so the estimate for clear roads stays below. Where rides were quicker than expected, the estimate has to allow for that.

**Why one map and not one for each page?** A 3D picture needs its own part of the graphics card, and browsers allow only about 16. Building it takes a second or more. One that stays makes moving between pages smooth.

**How do you know that nothing comes from outside?** A browser test writes down every request and fails if one goes to another host. The security policy blocks it as well.
