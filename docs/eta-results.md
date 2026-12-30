# How accurate are the arrival times?

Rules: [eta-protocol.md](eta-protocol.md), written first. Reproduce with `npm run eta:evaluate` (about 25 seconds, plus a 90 MB download the first time). Two runs give the same file. The page `/accuracy` in the app reads the same numbers.

## Result

148,096 predictions on 6,626 trips of 76 city routes, on days the method had never seen. Mean absolute error in seconds:

| | Method | All | 0–5 min | 5–10 min | 10–20 min | 90% of errors below |
|---|---|---|---|---|---|---|
| A | Straight line at 20 km/h | 265 | 150 | 218 | 350 | 585 |
| T | Timetable and current delay | 205 | 142 | 188 | 248 | 445 |
| B | Distance at average speed | 189 | 122 | 163 | 238 | 415 |
| C | Median of past trips | 99 | 40 | 81 | 140 | 243 |
| **D** | **The app** | **93** | **38** | **76** | **130** | **226** |

The error of D is smaller than that of B by 85 to 107 seconds, and than that of C by 4 to 9 seconds (95% intervals, drawing whole routes again).

**Most of the gain comes from learning at all.** Time of day, blending and pace add only the last 6 seconds.

## How many trips does a new route need?

| Finished trips | 0 | 5 | 10 | 20 | 40 | all |
|---|---|---|---|---|---|---|
| Starting from distance | 167 | 115 | 106 | 98 | 92 | 93 |
| Starting from borrowed road speeds | 148 | 112 | 104 | 97 | 92 | 93 |

**20 trips**, by the definition fixed in advance: within 10% of the error with every trip. That is two weeks of one bus that runs in the morning and in the afternoon.

Borrowed speeds lower the error by 11% before the first trip. After 20 trips they make no difference.

## Ranges and "leave by"

| | Promised | Learned route | New route |
|---|---|---|---|
| Real arrival within the range shown | 60% | 65.6% | 62.1% |
| Bus caught by following "leave by" | 90% | 89.5% | 88.5% |
| Average wait at the stop | | 2 min 34 s | 4 min 24 s |

"9 in 10" is fair for learned routes. New routes fall slightly short, so the app does not promise a number there.

## What the validation days changed

- **The pace of a trip helps much less than expected.** After a stretch that took 50% longer than usual, the next one took about 5% longer. Usually it was a red light or a long stop. The plan was to scale by up to 1.8. Now only a bus that is quicker than usual changes the prediction, by at most 10%.
- **One past trip is already worth as much as the fallback.** The first guess was five.
- Fading the pace with distance, and starting from the timetable of each piece, brought nothing and were removed.

## Dropped data

Of 51,109 trips, 21,073 had fewer than half of their stops observed and 2,213 had a clock more than 90 minutes off. 2,939 single stop times ran backwards. 22 of 98 busy routes had stops at impossible places, many of them at 0,0. That last rule was added after the first look at validation days, and before any test day was scored.

## Limits

- One operator in one state, and three test days. This does not promise the same for a school route.
- Predictions start when a bus leaves a stop.
- Trips without GPS times are missing, and those buses may behave differently.
- A stretch of road is matched by its two stops here. In the app it is matched on the map, and that step has only been tried on one route in Delhi, where 93% of the route was found.

Data: reclaim.city, [github.com/reclaimchennai/apsrtc](https://github.com/reclaimchennai/apsrtc), ODbL.
