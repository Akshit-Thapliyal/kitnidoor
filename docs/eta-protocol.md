# How arrival times are measured: the rules

Written and committed **before any accuracy number was calculated**. Until then only volumes were looked at: rows, trips for each route, and how many stops were observed.

## Data

GPS arrival and departure times at stops of APSRTC buses (Andhra Pradesh), 3 to 10 November 2026. Source: reclaim.city, [github.com/reclaimchennai/apsrtc](https://github.com/reclaimchennai/apsrtc), under the ODbL. It contains no driver data. The raw files are not in this repository.

SPEC names this archive as the fallback to Delhi. Permission to store Delhi positions has not been requested yet, so Delhi can be added later under the same rules.

## Which routes

A route is one exact list of stops. It takes part if all of these hold:

- the service type is CITY ORDINARY or METRO EXPRESS, the closest to campus and school buses
- it has at least 5 stops and a planned time of 20 to 150 minutes
- 3 to 7 November have at least 40 trips with at least half of the stops observed

## Cleaning

- A trip counts if at least half of its stops were observed.
- A trip is dropped if it was ever more than 90 minutes off its timetable, because its GPS probably belongs to another trip.
- A stop time is dropped if it is earlier than the one before it, or if the departure is before the arrival.
- Everything dropped is counted and published.
- **Added after the first look at validation days, before any test day was scored:** a route is left out if a bus would need more than 90 km/h between two neighbouring stops. The archive stores unknown places as 0,0, which put stops 9,000 km away and made every method based on distance meaningless.

## Split by day

| Days | Used for |
|---|---|
| 3 to 5 November | learning, while choosing settings |
| 6 and 7 November | validation: choosing settings, and measuring how wide the ranges must be |
| 3 to 7 November | learning, for the final score |
| 8 to 10 November | test: scored once, with the settings fixed |

8 November is a Sunday, and the other test days are weekdays.

## What is predicted

Each time a bus leaves a stop, every method predicts its arrival at all later stops. A prediction counts if the bus really arrived within 20 minutes, in groups of 0 to 5, 5 to 10 and 10 to 20 minutes.

| | Method |
|---|---|
| A | Straight line at 20 km/h |
| B | Distance along the stops at the average speed of the timetable |
| T | Timetable: planned time between the two stops, so the current delay stays the same. Added because it is a stronger opponent than A and B |
| C | Median of past trips for each piece of road |
| D | The app's method: C, blended with a fallback, by time of day, and with the pace of this trip |

**Main result:** mean absolute error of D against A, B, T and C over all counted predictions. The 95% interval of the difference comes from drawing whole routes again 1,000 times, because predictions on the same route are not independent.

If D does not win, that is published and explained.

## A new route

Each route is treated as new: the method sees only its first N trips, for N = 0, 5, 10, 20, 40 and all. **Reliable** means a mean error within 10% of the error with all trips.

With N = 0, borrowed speeds are compared with distance only. Speeds come from learning days and from other routes. Routes that share more than half of their pieces of road with the tested one do not count as other routes, because they would be nearly the same route.

## Ranges and "leave by"

- The range shown in the app should hold the real arrival 60% of the time (20th to 80th percentile).
- "Leave by" should catch the bus 90% of the time.
- Both are set on validation days and checked on test days.

## Known limits

- One operator, two cities, eight days.
- Distances between stops are straight lines, because the data has no driven path. This affects A, B and the borrowed speeds.
- Predictions are made only when a bus leaves a stop, not between stops.
- Many stops have no GPS time. The archive does not say why, and buses with poor GPS may behave differently.
- Matching borrowed roads to a map is not tested here, only how much such speeds help.
