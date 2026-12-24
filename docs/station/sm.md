# Zvezda and Zarya

`scripts/station/sm.py` (Zvezda), `scripts/station/fgb.py` (Zarya), their shared parts in `scripts/station/kit/russian.py`, the screens in
`src/station/kit/screens-ru.ts`, colours in `materials.json` (rows `ru-…`, `lit-…`, `print-…`, `lens-warm`, `duct-ru`, `velcro-tan`).
Build and look at them as `kit.md` says. In the kit page doors start at rest; open them first:
`kit.open("sm:cabin:1", 172), kit.open("sm:cabin:2", 172), kit.open("sm:porthole:7", 150), kit.open("sm:porthole:8", 150)`.

## What stands where

z in station metres; on the port wall a frame's x runs aft, on the starboard wall and the deck it runs forward.

| z | Zvezda |
|---|---|
| -31.8 to -30.4 | round aft chamber full of bags, shut Progress hatch (`port:sm-aft`) |
| -30.4 to -26.35 | wide part (2.7 m): toilet door port and water and rations starboard at -29.6, cabins both sides at -28.25, table, third post at -26.8, portholes in the deck at -29.7 and -26.75 |
| -26.35 to -26 | the step |
| -26 to -19.8 | narrow part (2 m): treadmill in the deck at -25.2, command post port at -23.7, Vozdukh at -23.0 and second post at -22.1 starboard, vacuum cleaner, bags, cameras |
| -19.8 to -18 | transfer compartment, a green drum of 1.2 m radius: Poisk above, Nauka below, both shut; `hatch:sm-fwd` |
| -18 to -17.2 | tunnel (this cell's) |

| z | Zarya |
|---|---|
| -17.2 to -5.4 | eight bays of 1.475 m: numbered panels, four yellow tanks, cargo under straps on all four walls, two hoses. Rassvet's port in the deck at -7.61, control panel port at -6.1 |
| -5.4 to -4.6 | `hatch:fgb-fwd`, its tunnel and the flange PMA-1 meets |

## Parts worth reusing (`russian.py`)

- `layout(g, M, L, H, cols)`: a wall as columns of panels: a material name, `door:MAT:TITLE`, `vent:MAT`, `radiator`, or your own `f(w, h, n, seed)`.
- `sack(size 0-5, mat, seed, text, piping, tied=True)` (`tied="cord"`: one elastic cord drawn over it): two bodies a size, colours by `mats`: a bag is about 700 triangles and nearly nothing to download.
- `switches`, `keyfield`, `gauge`, `monitor(page)`, `unit`, `case`-like boxes, `leaf(title)`, `photo(k)`, `portrait(k)`, `patch`, `flag`.
- `bent(L)` is Zarya's rail (pale tube, yellow bands), `rail(L)` Zvezda's (flat, tan), `post(L)` the light tube things are clipped to.
- `hatch(g, id, M, r)`, `port(id, …)`, `rim`, `cover`, `porthole(id, r)`; `hose`, `wire`, `cord`, `belt`, `lashing`.

## Things to know

- Portraits, crews' patches and photographs are drawn from flat shapes; nobody and nothing real. The one flag is white, blue and red.
- Cloth panels (`ru-linen`, `ru-tan`) swell to 16 mm: print on them needs a plate under it (`number`, `ru.tile`), or it sinks in.
- A door that usually stands open needs `value=` for the game and `baked=` for the light, or its place is black. Bake it at its open angle
  but moved clear of what it folds back to (hatches 0.5 m, cabin doors 0.2 m): flat against a wall, its shadow stays there, black, when it
  is shut. The game goes by the angle alone, so open is still where its own light was baked. It must not stand in anything there.
- A `door:` in a `layout` is a cupboard 0.2 m deep. The dark sheet behind the wall has a hole for each; without one it hides what is inside.
- Behind every joint stands a dark sheet well wider than the gap: `backing(w, h)`, in Zvezda's corners `sleeve`, along corners a bead (`seam`).
  A strip as wide as the joint is not enough: at a flat angle one looks past it. Only the fronts of faces are drawn, so a thin sheet
  (`side=False`) closes nothing from behind: `hoop` has a face to each side. A new kind of panel without a back of its own needs one.
- The slit test: rays from where a head can be to points even over the hull, through the backs of faces as the game draws them. Both cells let
  none of five million out (Zvezda's portholes apart), hatches and cupboards open or shut. A million finds the joints, five million the last flat angles.
- Green and ochre bounce: with stronger colours the whole transfer compartment turned to pea soup. Keep them as they are.
- Rails: the photographs show pale blue ones with yellow bands in Zarya; the tan ones are Zvezda's only.
- Never scale a part differently along its axes (`Matrix.Diagonal`): the file keeps one scale a part, so the game draws it another
  size than Blender lights it. Give the part's function a length instead (`_tank(r, h)`, `_camera(long)`).
- What is written on things is Russian; a control's `label` is the prompt and is English. `en(title)` turns the one into the other (`EN` in
  `russian.py`): a title it doesn't know stops the build, so add it there. Switches that work take `names=`: the prompt says what is printed.
- Nothing may lie in a hatchway that shuts. The hoses go into the end wall beside it (`wall_flange`) and come out on the other side.
- Hatch rings: the rim's bore is 12 mm wider than the tunnel (`BORE`) and the tunnel ends in a lip 10 mm behind the wall (`LIP`). Two round
  surfaces of nearly one radius cut through each other in teeth; keep them apart, or square to each other.
- On a round wall z must point at the axis. The bags of the aft chamber once faced outwards, and nobody saw them.
- Zarya's loads were checked for overlaps as boxes: a thing on the deck and a thing low on the wall share the corner. Stack them.

## Free space

A body of 0.26 m gets from Zarya's forward hatch to the Progress hatch; the joints at -19.8 and -26 are clear to 0.6 m from the axis
but for a soft bag's edge. The joint at -30.4 is a round hole of 0.46 m, while `airBoxes` allows a square of 0.65 there.

## Cost

The download is of the files as they are. The other rows were measured before the kit became cheaper and before the last build of both cells.

| | Zvezda | Zarya |
|---|---|---|
| download, `.bin` + `.webp` | 956 + 393 KB | 541 + 370 KB |
| geometry on the GPU | 37.5 MB | 29.8 MB |
| triangles in a view, letters included | 387 to 422 thousand | 333 to 350 thousand |
| lightmap | 1280 | 2048 |
| frame at 3024 x 1890 over the same view with nothing in it (best of seven) | 5.4 to 7.0 ms | 5.1 to 6.8 ms |

The coarsest shapes everywhere, or no letters at all, change this by a millisecond at most, about the noise of the measurement: nearly
all of it is what the material costs a pixel. Fewer parts will not bring it to 4 ms.
