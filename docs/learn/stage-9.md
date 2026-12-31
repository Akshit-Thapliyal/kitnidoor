# Stage 9: the map engine

Open `/dehradun`. Every pixel of that map is drawn by our code. No map library, no map service, no key.

## The way from open data to a picture

1. **Fetch** (`tools/map-builder`): raw roads, rivers, buildings and names from OpenStreetMap, and ground heights measured by radar satellites (Copernicus GLO-30, one height for every 30 m).
2. **Build:** 38 MB of raw text becomes two files of our own, together **1.4 MB**.
3. **Prepare in a worker:** a second thread unpacks the files and makes lists of triangles. The page stays free to react.
4. **Draw:** the graphics card runs our small programs (shaders) for each picture.

## Why the file is so small

- **Steps, not positions.** Points on a road lie close together. We store the step from the point before, in half metres. Most steps fit in one byte.
- **Guess, then store the mistake.** For heights we guess that the ground goes on as its neighbours do: `left + below - corner`. Only the small error is stored.
- **Leave out what nobody sees.** Douglas and Peucker's method drops points that move a line by less than 1.2 m.

Each section starts with its length, so an old app can skip a section that it does not know.

## The ideas behind the drawing

- **Metres, not degrees.** Mercator, scaled so that a metre in the middle of the map is a real metre.
- **A camera is a matrix.** 16 numbers turn a place into a pixel. To find what you touched, we go the other way: follow the sight line until it meets the ground.
- **Roads face you.** The card gets only the two ends of each piece and builds a rectangle around them, always wide enough to see.
- **Roads do not sink into hills.** Each piece is moved a little towards your eye. It stays on the same pixel but wins against the ground.
- **The sun is computed** from date, time and place. That is why the page is dark in the evening.
- **Names choose their place.** Important names go first, others stay away if there is no room, and hidden ones behind a hill are left out.
- **Nothing is drawn when nothing changes,** so a resting map uses almost no power.

## Measured on 31 December 2026

Local server, laptop with Intel UHD graphics:

| | Desktop, 1440 × 860 | Phone size, 390 × 844 |
|---|---|---|
| Map visible after | 0.9 s | 0.9 s |
| Middle frame while flying | 6 to 18 ms | 12 ms |
| 95% of frames within | 25 ms | 18 ms |

60 pictures a second need 17 ms, so the desktop view drops some. The map code is 17 KB compressed. MapLibre, which it replaces, is 268 KB. **A phone-sized window on a laptop is not a phone.** That test is still open.

## What can break

- **Open data is incomplete.** Many houses are missing, and most building heights are guesses (two storeys). The page says so.
- **Satellite heights include roofs and trees.** In town we show the ground flatter, or it looks like rubble.
- **Hills are drawn 1.5 times too high.** The page says so. Heights in the place card are the real ones.
- **No WebGL 2, or the card stops:** the page shows an error and a button to try again.
- **The map gets old.** Run `npm run map:fetch` and `npm run map:build` again.

## Two bugs that tests found

- `smoothstep` with its limits the wrong way round is undefined in the shader language, and the windows stayed dark at night. Now a small function `fall` does it in a defined way.
- On slow devices, Enter picked the place of the *last drawn* picture, not of the current camera. The test failed only when Chrome drew without a graphics card.

## What to say in an interview

Say: "I built the map engine: file format, camera, shaders, labels. The data is OpenStreetMap and Copernicus." Do not say "I made the map". Say that you built it with an AI assistant, and then explain any part they pick.

## Practice questions

1. Why is a road stored as steps between points, and what would break if one byte in the middle were lost?
2. You touch a pixel. How does the engine find the place on the ground, and why is it harder on a hill?
3. Why does the engine prepare its data in a worker, and what does it cost to send the result to the page?
