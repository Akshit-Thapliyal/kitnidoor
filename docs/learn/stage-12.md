# Stage 12: the network draws itself

Open `/dehradun#lines`. Nobody publishes the bus and Vikram routes of Dehradun. OpenStreetMap has no route and only 50 stops for the whole valley. So we find them in shared rides.

There are no real rides yet. The page says so, and offers an **invented example**: 14 made-up routes, 630 made-up rides, and our real code that finds the first in the second.

## The problem is like reading DNA

A machine that reads DNA only gets short pieces, and a program puts them together where they overlap. Rides are the same: people get on and off anywhere, so each ride is a piece of a route.

1. **Lay out.** The longest rides come first. A ride that lies on a known route joins it. One that overlaps its end makes it longer. Anything else starts a new route.
2. **Vote.** All rides of a route vote for its roads. The path with the most votes wins, so one detour changes nothing.
3. **Prove.** Every part needs at least **three different rides**. Everything else is cut off.

To compare two rides we look for the longest chain of common roads in the same order (longest increasing subsequence, `n log n`).

## Stops

Two signs: somebody **got on or off**, or the vehicle **stood still**. Both are a bit wrong, so each spreads its weight over some metres, and we take the peaks. A place where only one of many vehicles stood is a red light, not a stop.

Names come from what is beside the stop, such as "Araghar Chowk". People in the city do it the same way.

## How good is it?

`npm run city:measure`, on simulated rides with another random seed than the one used for tuning:

| Rides per direction | Network found | Wrong | Stops found | Stops right |
|---|---|---|---|---|
| 5 | 29 % | 0 % | 3 % | 65 % |
| 10 | 60 % | 0 % | 19 % | 83 % |
| 20 | 80 % | 0 % | 37 % | 89 % |
| 40 | 97 % | 0 % | 69 % | 92 % |

So about **20 rides per direction** are enough for the lines, and 40 for most stops. It prefers to stay silent instead of guessing.

**Simulated** means: real people, phones and drivers will behave worse. For example, Vikrams stop anywhere, and our invented ones mostly at fixed places.

## Privacy and misuse

- A single ride is never shown. A part of a route needs three.
- Times are rounded to a quarter of an hour.
- Deleting a ride also removes it from the memory of the server at once.
- One person could still share three false rides. Without accounts we cannot see that. It is the price of not asking who you are.

## A bug worth telling

On wide roads the map has two lines side by side. GPS cannot tell them apart, so some rides went left and some right, and one route became two. Now two routes are compared **by position** and not only by road. In the runs for tuning, 15 and 19 routes became the correct 14.

## Interview questions, with answers

**Why not a clustering library such as DBSCAN?** It groups points or whole rides that are alike. Our rides are pieces: two rides of one route may have nothing in common. Overlap must be followed step by step.

**Why three rides and not two?** Two are easily one person going there and back twice. More would be safer, but the map would stay empty longer. It is one number in the code.

**What happens with 100,000 rides?** The server looks at the newest 1,500, which takes half a second. Beyond that, each area could be searched alone, in a background job.

**Where can the method fail?** Two routes without numbers that share half of their way can be glued into one. That is why the app asks for the number on the front.
