# Stage 9: the map engine

Open `/dehradun`. Every pixel of that map is drawn by our code. No map library, no map service, no key.

The first version was one small square of 29 km. It was static, plain and hard to move. This is the second one.

## The way from open data to a picture

1. **Fetch** (`npm run map:fetch`): roads, rivers and names from OpenStreetMap, and 451,588 house outlines that Microsoft found in satellite pictures.
2. **Pictures** (`npm run map:pictures`): 12 pictures of the satellite Sentinel-2 are joined, matched in brightness and cut into 361 tiles. We read their file format (TIFF) ourselves and ask only for the parts we need.
3. **Build** (`npm run map:build`): heights, streets, houses and trees become 1,090 small files.
4. **Stream:** two workers load the parts for the present view, the most important first.
5. **Draw:** the graphics card runs our small programs (shaders) for each picture.

| | Files | Size |
|---|---|---|
| First view: heights, main roads, names | 1 | 1.4 MB |
| Fine heights, one for every 30 m | 1 | 2.4 MB |
| Pictures of the ground, up to 7.5 m per pixel | 361 | 10.7 MB |
| Streets, by squares of 7.7 km | 64 | 0.7 MB |
| Houses and trees, by squares of 1.9 km | 1,024 | 5.1 MB |

A reader loads only a part of this.

## Why there are no empty corners

The world is 246 km wide, but you can only move the middle of the view within the inner 60 km. The outer part has coarse heights and pictures: it is the horizon, up to peaks above 6,000 m. Before its edge, the ground fades into the colour of the sky. So there is no edge to see.

## Ground that is fine near you and coarse far away

- The world is one square, **cut into four again and again** (a quadtree). A tile is cut if the eye is closer than 1.9 times its size.
- Every tile has the same 32 × 32 squares. The card draws all tiles with **one call** and looks up the heights itself.
- Where a small tile meets a large one, there would be cracks. So every second corner **slides onto its neighbour** before the change. This is called CDLOD. A test checks that tiles next to each other never differ by more than one size.
- Pictures live in a stack of 110 layers on the card (56 on phones). When it is full, the one unseen for longest makes room.

## 429,000 houses

- A house is a **turned rectangle in 12 bytes**: place, length, width, direction, height, and a random number for its colour. The card builds the walls.
- One box shape is sent once and drawn thousands of times with other numbers (instancing).
- To fit the rectangle, one of its sides always lies along a side of the outline. So we try each side and keep the smallest.
- The 27,740 houses with a drawn outline in OpenStreetMap keep their real shape.
- Trees stand where the picture is green and there is no road or house: one bit for each 10 m.

## Moving freely

- You **hold the ground itself**. The place under your finger stays there, also on a hill. A test measures it.
- Near the horizon one pixel is worth kilometres. There the plane that you drag bends down, so nothing jumps.
- The camera **rises** in front of a hill. The first version tilted instead, which felt like a fight.
- The view is in the page address, so a reload or a shared link shows the same place.

## Opening the map again

Three things went wrong before: no link to the map on the home page, an error page when the graphics card was reset (for example after sleep), and a false error when leaving. Now the page saves the view, starts a new map and goes on.

## Measured on 31 December 2026

Local server, laptop with Intel UHD graphics, real Chrome window:

| | Desktop, 1440 × 810 | Phone size, 390 × 844 |
|---|---|---|
| Map visible after | 1.8 s | 0.9 s |
| Everything for the first view after | 1.8 s | 1.3 s |
| Middle frame while moving | 12 to 18 ms | 6 to 12 ms |
| 95% of frames within | 25 ms | 18 ms |

60 pictures a second need 17 ms, so the desktop view drops some. On a real connection, loading takes longer than from a local server. **A phone-sized window on a laptop is not a phone.** That test is still open.

## What is real and what is not

- **Real:** ground, roads, names, places and outlines of houses.
- **Estimated:** nearly all house heights (from their size), house colours, and single trees.
- **Decoration:** cars, buses on the road, clouds and flowing water. The page says so. Real buses come in later stages.
- Hills are 1.5 times too high. The height in the place card is the real one.

## Bugs that tests found this time

- A first download that failed was **never tried again**. The page would have waited for ever.
- If a view needed more pictures than the card can hold, they **pushed each other out for ever**. Now only the most important ones that fit are asked for.
- Names and compass did not follow while a finger dragged the map.
- Without a graphics card the map needed 31 s. Now it notices this, draws less, and needs 5 s.

## What to say in an interview

Say: "I built the map engine: file format, streaming, ground, camera, shaders, labels. The data is open: OpenStreetMap, Microsoft and Copernicus." Do not say "I made the map". Say that you built it with an AI assistant, and then explain any part they pick.

"Is it as good as Google Maps?" No. Google has more places, sharper pictures and real traffic. Ours needs no key, costs nothing, and you can explain every line.

## Practice questions

1. Two ground tiles of different size meet. Why could you see through the gap, and how does the engine prevent it?
2. How can one laptop draw thousands of houses in one picture? What is sent for each house, and what does the card work out?
3. The reader flies quickly across the city. Which files are loaded, in which order, and what happens to requests that are no longer needed?
