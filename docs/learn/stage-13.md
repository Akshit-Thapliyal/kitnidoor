# Stage 13: leave now, arrive at 11:55

Open Directions, choose two places and then **Bus**. The answer combines walking, buses and Vikrams.

## The method: RAPTOR

Google Maps and most trip planners know timetables. We only know how long people **usually wait**. The method is still the same (RAPTOR, by Delling and others, 2012):

- **Round 0:** which stops can I walk to, and when am I there?
- **Round 1:** which stops can I reach with one ride? For each route, go along its stops once and remember the best place to have got on.
- **Rounds 2 and 3:** the same again, starting from the stops of the round before, with a short walk between routes.

After round 3 we know the earliest arrival with up to two changes. No graph and no heap are needed, only arrays. One question takes 0.15 ms.

To offer **other choices**, we search again without the first route of the best trip.

## Details that make it useful

- **Walks are real.** The planner first guesses them from straight lines. For the trips that are shown, the streets are searched with the router of stage 10, and the arrival time is corrected.
- **At night** nothing runs. Instead of "nothing found" you see the first trip of the morning.
- **Short ways** are walked.
- Everything runs **in the browser**. Where you go is never sent to us.

## How we know that it is right

A test makes 1,500 random small cities and tries *every* combination of rides. The planner finds the same arrival time each time.

This shows that the search is right. It does not show that the **times** are right: they are only as good as the rides behind them.

## A bug worth telling

That test found a real mistake. I kept one best time per stop, as in many textbooks. But arriving **by bus** and arriving **on foot** are not the same: after a bus ride you may walk on to the next stop, after a walk you may not. An early walk hid a later bus that was worth more, and the trip was 270 seconds too slow. Now each stop has two best times.

## What can break

- The wait is an average. You may be lucky or not, so the page says "about", and says that it is not live.
- If nobody told their wait, we count 12 minutes for a bus and 6 for a Vikram. The page says that this is a guess.
- Fares, full vehicles and holidays are not known.

## Interview questions, with answers

**Why not Dijkstra on a graph of stops?** It works, but needs a node for each stop of each route and an edge for each change. RAPTOR goes along arrays and gives "with one ride, with two rides" for free.

**Why the usual wait and not half the time between two buses?** Riders tell us their wait directly. Half the gap is only right if buses come evenly, and in Dehradun they do not.

**How would live positions change it?** Only one number changes: the wait at a stop becomes the arrival time of the next vehicle there. The search stays the same.

**What if two trips arrive at the same time?** The one found first is shown first, which is the one with fewer rides, because rounds go up.
