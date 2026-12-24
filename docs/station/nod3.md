# The Cupola, Tranquility, Unity and Quest

`scripts/station/cup.py`, `nod3.py`, `nod1.py`, `airlk.py`; parts of their own are in
`scripts/station/kit/living.py`, their screens in `src/station/kit/screens-living.ts`.
How to build and look at a cell: [kit.md](kit.md).

## What is where

- **Cupola** (`cup`, below Tranquility at x -6.1, y -1.6 to -3.0). A vertical tunnel, a ring of
  equipment walls, six sloping windows and the round one. Aft: the arm's workstation
  (`cup:thc`, `cup:rhc`, three monitors, `cup:dcp`). By each window a shutter crank
  (`cup:shutter:0..5`, `cup:shutter:nadir`). The `day` layer is earthshine through the glass.
- **Tranquility** (`nod3`, x -9.2 to -2.95), from port: water racks both sides and oxygen overhead;
  the toilet's cabin and, across the deck from it, the resistive machine; the hub with the
  Cupola's hatch; the treadmill on the aft wall; the hatch to Unity.
- **Unity** (`nod1`, z -3.0 to 4.15). Aft bay: galley, table, pantry. Middle: the four side ports.
  Forward bay: the sticker wall, stowage, power (N1RS1). Unity also builds the two side tunnels
  (to x ±2.95), the forward tunnel, and the aft one as far as PMA-1.
- **Quest** (`airlk`, x 2.95 to 7.9). Two suits, turned a little towards whoever comes in; batteries
  and tools; the yellow-green bulkhead; the crew lock with its umbilicals and the closed hatch.

## Things to know

- Doors stand in the end wall of the module beyond: `hatch:n1-n3` in Tranquility, `hatch:n1-al` in
  Quest, `hatch:n3-cup` in Tranquility's deck. The Cupola's door leans on the aft wall when open.
- `lv.bag` instead of `soft.bag`: all bags of a size share one sewn shape, because one-off cloth,
  straps and cables are most of a cell's download. Give bags the sizes that are in use already.
- `lv.run` lays cables along an overhead corner between its lamps and its rail, plugged in at both
  ends. `lv.backing` and `lv.sills` close the hull behind corners and open racks: while aboard, the
  outside of the station is hidden, so any slit shows space.
- `rounded` turns an outline the right way round by itself. `prism` does not: a clockwise outline
  comes out inside out.
- `lv.dark` plates stand behind ports and end walls, for the same reason as `lv.backing`.
- `limb` (sleeves, legs) loses its creases near both ends, so that cloth does not come through the
  metal rings there.
- `build()` ends with `lv.lighter(g)`: it changes the kit's screws, rivets, hinges, seat tracks, connectors, Velcro and lamps for
  the same ones with a third to a half of the triangles. A thousand quarter-turn screws were the heaviest thing in Tranquility.
- `g.add(part, M=..., s=...)` ignores `s`: with a matrix, put the scale into it.
- The lightmap page is always filled, so its size, not `TEXEL`, sets the `.webp`: Tranquility's page is 1792 for that reason. Folds
  finer than its grid (the toilet's curtain) come out blotchy: give them `res` above 1.
- `lv.shutter` hangs a shutter over a window: a node `shutter:N` that the crank `cup:shutter:N` drives, 112 degrees in three turns
  (`follow` in its record; `StationModule.follow`). Value 0 is open. Its light is baked shut, where the lamps reach it through the glass;
  swung open, it is lit like a door that stands open. The more of them are shut, the less daylight there is in the Cupola.
- `seams(g, rings, cols, rows)` sews welts with stitches onto a `loft`, along its own points, so that they follow every fold.
- Print on something round goes on letter by letter (`wrapped`): a label is flat.
- Names on suits, mission stickers and food labels are invented.

## Costs

At 3024 x 1890 in `kit-lab`, looking down the module. "Over empty" is the best of 14 short rounds with the module, less the best without it
(taken out of the scene, `update`, `mirror` and `reflectIn` stopped: `root.visible = false` hides nothing, `update` sets it again).
The machine was busy, so read the times as rough. Memory and times are from before the shutters, gloves and seams went in.

| | Cupola | Tranquility | Unity | Quest |
|---|---|---|---|---|
| download, `.bin` + `.webp` | 0.75 MB | 1.31 MB | 1.09 MB | 1.29 MB |
| geometry on the GPU | 10 to 11 MB | 19 to 31 MB | 18 to 22 MB | 17 to 21 MB |
| triangles in the cell | 345,000 | 658,000 | 399,000 | 473,000 |
| frame over empty | 3.5 ms | 6.9 ms | 6.5 ms | 6.2 ms |
