# Stage 15: from a 3D scene to a map, and a new home page

The owner said the map looked like an animation made by an AI, with plain 3D models placed here and there, and that the home page was basic. Both were right. This is why, and what changed.

## What was wrong, next to Google Maps

| We had | A good map has |
|---|---|
| A 3D scene seen from above: walls, hard shadows, random roof colours | A drawing. Calm paper, and colour only where it means something |
| A tinted satellite photo as ground | Land drawn by kind: woods, parks, water, campus, sand |
| Fat yellow roads, and streets one could hardly see | A clear order of roads, each with a fine edge |
| Names on badges that all shout equally loud | Fame decides. Names follow their road. The colour tells the kind |
| Pretend cars | Nothing that could be mistaken for real traffic |

## The flat map is a drawing

- **One number, `uRise`, leads from drawing to model.** At 0 the camera looks straight down and houses are outlines. From 4 to 28 degrees of tilt they grow to their height. There are not two maps, so nothing jumps.
- **Edges first, then roads.** All dark edges are drawn, then all white surfaces. So streets open into each other at a crossing, as on paper.
- **Woods have a sharp edge at every zoom.** The land cover of ESA has squares of 10 m, which would look like stairs. We store how dense the wood is, blurred, and the graphics card draws the edge where the density crosses a half. A smooth sum has a smooth border.
- **Relief like a Swiss map:** cool in the shade, warm in the light, and a thin line for every 100 m of height.

## The model is made of light, not of colours

- All houses are nearly white. Their shape comes from **one sun**. We draw the city once as the sun sees it and keep only the distances (a shadow map). A point that is further from the sun than the stored distance is in shadow. Several readings side by side make the edge soft.
- This second picture is made again only if the view, the sun or the houses change.
- A dark hem at the foot of each house makes it stand on the ground instead of floating.
- A box has four walls, but nobody can see more than two. We send 18 corners for each house and not 30.

## Names

- A road name is written **letter by letter along the line**. If two letters would turn against each other by more than 24 degrees, or the whole word by more than 72, we leave it out: a word around a corner cannot be read.
- Hindi letters carry signs above and below. Cut between them and the word breaks. `Intl.Segmenter` knows where a letter really ends.
- Names of a long road stand at distances that are powers of two (512 m, 1,024 m). So they stay in place while you zoom, and only new ones come between them.
- Each place tries its right side, its left side and then below. With no room it becomes a dot. Nothing hides without a trace.
- `fame` comes from OpenStreetMap: a Wikipedia page, a size, a Hindi name. It decides who comes first.

## A mistake that only measuring found

The map became slow: 43 ms for a picture. I suspected the houses. I switched off one part after the other and measured each time. **Two forests were stored as parks**: 6.3 million corners, drawn in every picture, for areas that the land cover already showed. Without them, and with parks sorted into squares, it is 35,000 corners.

| View, 1440 × 810, Intel UHD, while dragging | Usual picture |
|---|---|
| Flat, any zoom | 16 ms |
| 3D, close | 16 to 19 ms |
| 3D over the whole city, the hardest | 32 ms, and the map draws with fewer pixels while it moves |

Single pictures take longer while new houses arrive: 5 of 100 took more than 100 ms in two of the 3D views. That is the next thing to improve.

The browser tests found a second one: after a reset of the graphics card, asking it for its picture size gives nothing, and our code read the first number of nothing.

## What the home page loads

Production build, local server: the answer stands there after 0.8 s and the map after 2 s. In total it loads **7 MB**: 1.5 MB for the first picture of the map, 0.9 MB of roads for the answer, 0.6 MB of land cover and 2.3 MB of fine heights that come last. That is fine at home, and a lot for a weak mobile network. Browsers keep the files, so the second visit is free.

## The home page

- **The name is the idea.** "Kitni door?" means "how far?". So the page asks it, and our own router answers for two places.
- The letters can change their width (a *variable font*, Anek by Ek Type). "Door" means far, so it is written **wider for a longer way**. The scale is logarithmic, because people feel "twice as far", not "three kilometres more".
- All Hindi letters in all widths weigh 720 KB. We packed only the ones of this question: 10 KB.
- **The story** of how a line is found uses real roads, simulated rides and our real matching code. `npm run home:story` makes it again.
- **The pile of sheets** is cut from our own map files: `npm run home:sheets`.
- **"How wrong are we?"** shows our error beside the simple way. An honest number is stronger than "99 % accurate".

## The page that hid the front page

The owner still called the home page basic after all this. They were right again: **people who were logged in got another page**, a bare list of workspaces. Every check had been made logged out. Now `/` is the same for everybody, a test says so, and workspaces stand on the living map at `/workspaces`. The lesson: look at the app the way its user does, with their account, window size and theme.

## The city at night

- The light layer used to count "is there a street?". A village lane was as bright as the city centre, so the valley looked like sand. Now each square of 60 m holds **how much** street there is.
- The card divides the ground into squares and puts at most one lamp somewhere in each. More streets, more lamps. No lamp is stored anywhere.
- Lamps keep their distance **on the screen**. When you zoom, the squares double, and both sizes fade into each other.
- Lamps are decoration. Only their density is real, and the page says so.

## A larger map without a slower one

- The sharp square is now 123 km wide, four times the area. The browser does not notice much, because it only ever loads the squares around the reader. Only the first file and the road network grew.
- On a steep slope, heights are stored in steps of up to 3 m, on level ground in half metres. Large steps repeat more often, and what repeats packs better.
- High above, the camera must stay closer to the middle, or the edge of the world would come into view. `limitCamera` works out how far it may go from its height.
- A search to Chakrata looks at far more junctions than one across the city. Half of all searches take under 15 ms, but one in twenty now takes more than 110 ms. On such long ways plain Dijkstra is a little faster than our A*.
- The browser test on GitHub, where no graphics card helps, ran into its time limit. It was right: from 95 km above, one picture took 3.3 s, against 1.0 s on the smaller map. All 15,000 km of roads were sent in pieces of 45 m. Now every square has a second, rough version for where a pixel is 22 m or larger. The same picture takes 0.6 s. More time for the test would have hidden this.
- A line used to belong to the square where it starts, so a long river could vanish when its beginning left the screen. Now each piece belongs to its own square, which also allowed smaller squares.
- New roads mean new road numbers. Usual traffic is stored by road number, so the invented example lost its traffic without a word until two browser tests failed. Now `example.test.ts` says at once to run `npm run city:example`. Shared rides are safe: they are stored as places and matched again.

## What can break

- Land cover is from 2021. New houses may stand in a wood.
- OpenStreetMap has few names in some quarters. There the map stays quiet.
- Anek needs a browser that knows variable fonts. Others show Mukta, and the word keeps its width.
- The scroll effect of the sheets needs a new browser. Without it they simply lie open.

## Questions you may get

**Whose data is it?** The streets are from OpenStreetMap, the houses mostly from Microsoft, heights and pictures from Copernicus, woods from ESA. The engine, the router, the file format and the predictions are ours. The "i" button on every map says so. Say it before you are asked.

**Where do the lights of the city come from?** From the length of the streets in each square of 60 m, out of OpenStreetMap. A random number from the place itself says where in its square a lamp stands, so it is there again after every zoom, without storing it.

**Why not draw the satellite picture under the map?** A photo shows everything equally loud. A map chooses. That choice is the work of a cartographer.

**How do you get soft shadows?** From the distances seen by the sun, with several readings around each point. The price is a second drawing of the houses. We pay it only when something changes.

**Why does a name not follow every road?** Because unreadable text is worse than none. The rule is two angles, and both are tested.

**How did you find the slow part?** By switching off one part at a time. My first guess, the houses, was wrong.

**What did you not build?** The data, and that is a big part of Google's lead: shop names, opening hours, live traffic. We say so.
