# The city: New York

`src/earth/city/`. Manhattan in full, and the near sides of Queens, Brooklyn, the Bronx and New Jersey: about 43,000 buildings, then 20,000 suburban houses round the edge. All procedural, from fixed seeds.

## Starting and approaching the city

The terrain worker reconstructs the original height data while the main thread plans the streets, builds tree models and prepares the sky. The GPU keeps the same erosion iterations and texture sizes. An opaque loading screen allows dependent draws to run in order without waiting after every pass. CPU readbacks still wait for a GPU fence. In-flight generation keeps the original pacing.

Water tanks, awnings, stoops, fire escapes and sheds build in nearby cells. One sample of each type primes its shader. Each frame admits the nearest cells first, up to eight cells or roughly 1.2 ms of CPU work. Stoops and the main building collisions are active independently of visibility. A newly visible batch inherits any damage already applied to its buildings, including ongoing collapse. Generated cells are retained for the session and culled outside their draw range.

## How it is made
- `streets.ts`: the street plan (frozen: traffic, the car and landmarks read it). Grid turned 29°, cross streets every 86 m, avenues, Broadway's slant, the tangle below Houston Street, riverside roads 36 m behind the quay.
- `roads.ts`, `structures.ts`: bridge decks, the expressway on its viaduct (7.6 m up, steepest 6.5 %), the gate road from where the airport's own paving ends. `solids.deckAt` answers for every raised road.
- `buildings.ts`: `manhattan(s, e)` and `borough(x, z)` say what a neighbourhood is made of; `line` fills each block side from corner to corner, party wall to party wall. Fifteen kinds, from brownstone rows to pencil towers. Blocks on `LANDMARKS` lots stay empty.
- `outskirts.ts`: houses on the very lots terrain paints as suburb (same hash as `tHomes` in terrain/glsl.ts: **change one, change both**), and warehouses with parked trailers on the bare ground between. A block a bridge keeps under 40 % built becomes a car park (`buildings.ts`).
- `glsl.ts`: every building is one skewed box; windows, brick, shops, cornices and rooms are worked out per pixel, in metres, each pattern averaged over the pixel. Each building is drawn by the program made for its distance (`NEAR` to 0.075 m a pixel, about 120 m at 1890 lines; `MID` to 0.4, about 630 m; then `FAR`), with `SHOP` for the band along the pavement and `TOPS` for roofs and cornices. The vertex shader folds up what another program draws.
- `ground.glsl.ts`, `groundMesh.ts`: asphalt, markings (from `street/lanes.ts`), kerbs, pavements. `kit.ts`: tanks, fire escapes, stoops, awnings, sheds. `signs.ts`: 64 invented shop names.
Street trees, lamps, people and traffic belong to `src/earth/street/`.

## Real numbers used
- Blocks about 200 ft deep between 60 ft streets, avenues 100 ft: [1811 plan](https://en.wikipedia.org/wiki/Commissioners%27_Plan_of_1811), [Gotham Center](https://www.gothamcenter.org/blog/gridplan04). Ours are 86 m apart, and fewer (`streetNumber` in layout.ts gives the sign).
- Setback towers: the 1916 rule, with a tower of any height on a quarter of the lot: [1916 Zoning Resolution](https://en.wikipedia.org/wiki/1916_Zoning_Resolution), [Skyscraper Museum](https://old.skyscraper.org/zoning).
- Tenements: lots of 25 × 100 ft, five or six storeys, fire escapes by law: [Old Law Tenement](https://en.wikipedia.org/wiki/Old_Law_Tenement).

## What it costs
M4, 3024 × 1890, 4 × MSAA, the city's draws only, old and new shaders taking turns in one page. Other programs were using the machine, so the shares are worth more than the milliseconds, which are scaled from the one quiet run:

| View | Before | Now | Saved (two or three runs) |
|---|---|---|---|
| Harbour, 700 m | 6.5 ms | about 5.5 | 7 to 20 % |
| Midtown, 500 m | 6.0 | about 5 | 15 to 19 % |
| Fifth Avenue, eye level | 7.5 | about 4.7 | 36 to 38 % |
| Side street, eye level | 7.9 | about 4.6 | 39 to 46 % |

**Still over 4 ms.** From the air the rest is small triangles and far walls, not detail. Low (3.2 Mpx) costs under a third of high in the streets, about 0.55 over midtown and 0.7 over the harbour, so it misses half from the air.
What gained what (Fifth Avenue / side street, running total): kerbs and tanks simplified far off, early exits 18 / 23 %; a program for each distance, noise from a texture 29 / 30 %; shops and roads in programs of their own 37 / 43 %. In the lab, low is `?q=low`; `?quality=low` does nothing.

Draw calls: up to 18 more than before, 250 at most with terrain and water. GPU buffers 85 MB (68 at low). Build about 1 s in Chrome.

## Rules for others
- Buildings keep off raised roads and off the bridges' towers: `Corridors` in roads.ts holds the towers' size by hand, so a wider tower needs a wider strip there.
- Times Square podiums carry their own facade, and glow near `fromGrid(3690, -345)`; the screens find them by their solids.
- `Chain.setA/setB` move the zebra, the stop line and the waiting cars together. `SWEPT` in streets.ts holds the two arms the expressway sweeps over. Some 230 other street ends, mostly slanting ones, still have cars stopping 2 to 13 m short of the line (street/network.ts `stand`).
- A new program must hang on some mesh from the start, hidden if need be: the game compiles what is in the scene.

Tried and dropped, no gain: a depth-only pass first (1 to 3 ms slower: this GPU already shades only what shows; 1.7 layers on average); haze per corner instead of per pixel. What helped: short programs (long ones are slow even where they branch past the work), fewer numbers per vertex, two walls and a roof for far boxes.
