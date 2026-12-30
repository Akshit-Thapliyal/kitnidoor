# Stage 5: how it works

The results are in [eta-results.md](../eta-results.md). This page explains the method.

## One prediction

1. A route is cut into pieces, one between each two stops.
2. For each piece, collect how long past trips took, and take the **median**. Do the same for the time at each stop.
3. Blend it with a fallback: `n / (n + 1) × median + 1 / (n + 1) × fallback`. With no trips it is all fallback. With 20 trips it is nearly all history.
4. Do step 3 twice: first with all trips, then with trips at the same kind of time, such as weekday mornings. The first result is the fallback of the second.
5. Look at how this bus did on its last three pieces. If it was quicker than usual, shorten the rest by up to 10%.
6. Add up the pieces that are left, and take off the seconds since the last GPS point.

All of this is in `packages/eta/src/learn.ts`. The functions are pure: the time is passed in, and nothing is read from a database. That is why the evaluation can run **the same code as the app**.

## A route without any trips

`roads.ts` walks along the route in steps of 50 m. At each step it looks for the closest known road that leads the same way, and takes the usual bus speed there at this hour. It adds up **times**, not speeds: half the way at 10 km/h and half at 30 km/h is 15 km/h on average, not 20.

The speeds are open data. The server asks for a whole city, so nobody outside learns where a school's route runs.

## Ranges

They are measured, not assumed. On validation days we wrote down how far off the predictions were, for near and far stops. The range in the app is the middle 60% of those errors, and "leave by" is the point that only 10% of the buses beat.

## Fair testing

- **Split by day.** If rows were split at random, one part of a trip would be learned from and another part of the same trip tested. The method would look better than it is.
- **Three groups of days.** Learn, validate, test. Settings are chosen on validation days. Test days are scored once.
- **Rules before results.** The Git history shows the rules, then the settings, then the score.
- **Strong opponents.** Beating a straight line is easy. The timetable and plain medians are harder.

## Choices

| Choice | Instead of | Why |
|---|---|---|
| Medians | Averages | One breakdown of 40 minutes moves an average a lot and a median hardly at all |
| Medians | A neural network | A new route has 20 trips, not 20,000. And every number can be explained |
| Learning from the database when needed | A table of statistics | It can never disagree with the trips. The result is kept in memory for 10 minutes |
| An open archive from Andhra Pradesh | Waiting for Delhi | Delhi's data needs permission first. The archive allows this use, and has exact stop times |

## What can break

- **A route that changes.** A new version with the same road and stops keeps what was learned. If the road or a stop moves, it starts again.
- **A holiday or a closed road.** The method only knows normal days. The live position corrects it as the bus comes closer.
- **The road service disappears.** New routes go back to distance. Learned routes do not notice.

## Interview questions

**How many trips does a new route need, and how do you know?** 20. We gave the method only the first N trips of each of 76 routes, and scored the same later days each time. "Reliable" was defined before: within 10% of the error with all trips.

**Why medians?** Travel times have a long tail. The median ignores it, and it is also the value with the smallest mean absolute error.

**Why split by day?** See above: trips must not be in both parts.

**Where does it still go wrong?** Far ahead: 130 seconds at 10 to 20 minutes. On routes with few trips, on unusual days, and where GPS is missing.

**What surprised you?** A slow bus does not stay slow. We expected live pace to matter a lot. It nearly does not.
