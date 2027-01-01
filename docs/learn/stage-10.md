# Stage 10: directions

Open `/dehradun`, press the yellow button, and choose two places. The ways are found by our own code, in your browser.

## From open data to a road network

`npm run map:roads` turns OpenStreetMap roads into one file of 0.9 MB: **66,650 junctions and 77,061 roads**.

- Roads are **cut where they meet**. A point used by two roads becomes a junction. Points in between only give the shape.
- Each road knows its length, kind, who may use it, how much it climbs, how much it bends and how many houses stand beside it.
- 226 small islands, which no other road reaches, are left out. Otherwise a tap near one would find no way. We find them with Tarjan's algorithm: parts where you can drive from every road to every other and back.

## What a road costs

The cost is **seconds**, not metres. There are no speed records for Dehradun yet, so speeds are our estimate:

- A speed for each kind of road, between an open road and a dense town. The number of houses nearby decides where between.
- Bends and steep climbs slow you down. Without the climb, the car took a steep old bridle path to Mussoorie.
- Turns cost time too. India drives on the left, so a right turn crosses the traffic: 7 s, and a left turn 3 s.
- On foot: 5 km/h, slower uphill (Naismith's rule).

**This is the weak point.** The page says "Estimated for clear roads, without traffic". Stage 11 measures real speeds from rides.

## The search

- **Dijkstra** always continues from the place that is reached soonest. It spreads like a circle and is always right, but looks at a lot of roads in the wrong direction.
- **A\*** adds a guess of the time that is left: the straight line at the highest speed. It never guesses too much, so the answer stays right, and it looks at fewer roads.

Measured with `npm run routes:measure`: 158 random trips across the valley, and both gave the same cost each time. For a car, A* needs 13 ms (median) and Dijkstra 17 ms. On long trips A* is not faster at all, because the straight line is a weak guess in the hills. For a valley of this size either would do.
- We search over **roads, not junctions**. Only then can a turn have a price: at a junction you no longer know where you came from.

**More choices:** after the best way, its roads become 1.45 times as expensive and we search again. The second way counts only if it is at most 40 % slower and shares less than 70 % with the first.

**Which side of the road?** A divided road is two one-way roads. The nearest one may lead the wrong way, which once made a trip 1 km longer. So we start from all roads close by, and a few metres of walking decide.

## "Near Clock Tower"

Only 324 road names exist for 77,061 roads. "Turn left onto unnamed road" helps nobody. People in Dehradun say "at the petrol pump", so the steps name a landmark within 55 m of the turn.

## Why in the browser?

- Where you go **never leaves your phone**. No server can store it.
- The free server has nothing to do.
- It runs in a **web worker**, a second thread, so the map stays smooth.

The price: 0.9 MB on first use. That is less than one photo.

**Rejected:** contraction hierarchies. They prepare shortcuts and answer in under 1 ms. But the shortcuts must be prepared again when speeds change by the hour, and 13 ms is already faster than anybody can notice.

## What can break

- **Turn bans** ("no right turn") are not in our data yet.
- Speeds are estimates and were not compared with real drives.
- Wrong or missing roads in OpenStreetMap give wrong ways. Anybody can correct them there.
- The guess of A* must stay below the truth. If somebody adds a road faster than the assumed highest speed, answers could be wrong. The code computes the highest speed from the data itself, and a test compares with Dijkstra.

## A bug worth telling

"Try again" did nothing, but only on computers. The open suggestion list had pushed the panel down. Pressing the button closed the list, the panel jumped up, and the button was gone before the finger was lifted. A browser test found it. Now the list floats above the page.

## Interview questions, with answers

**Why A* and not Dijkstra?** Same answer with less work, as long as the guess is never too high. I measured it: 13 instead of 17 ms here, and no gain on long hill trips. It pays off more on larger networks.

**Why does the graph have roads as nodes?** Turns have a cost. It depends on two roads, not on a junction.

**How do you know the result is right?** A slow and simple method and the fast one agree on 158 random trips, and small hand-made networks have answers that we can check by hand.

**How would you scale it to India?** A phone cannot hold it. Split the network into regions, load only those near the trip, and use prepared shortcuts for motorways between them.
