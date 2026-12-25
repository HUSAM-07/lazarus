# The station kit

Modules are written in Python, built and lit in headless Blender 5.3, and played back by `src/station/kit/`. Example to copy:
`scripts/station/lab.py` (Destiny).

```
node scripts/station/build.mjs lab --draft               # small lightmap, few samples: 1-2 minutes
node scripts/station/build.mjs lab --draft --no-bake     # shapes only, flat light: 10 s
node scripts/station/build.mjs lab                       # final
http://localhost:5198/kit-lab.html?cell=lab              # look: kit.look([x,y,z],[x,y,z],fov), kit.light(lamps, emergency), kit.time()
```

It writes `public/station/<cell>.bin` and `.webp`. No other files; the same Python gives the same module.

## A new module, step by step

1. Copy `lab.py` to `<cell>.py`. Everything is in station metres (y up), the same numbers as `src/station/layout.ts`.
2. Set the constants: `ROOM` (inner box, for reflections), `AIR` (box the light grid covers; keep it 7 cm off the walls, include
   the hatchway tunnels you own), `CELL` (0.14), `SIZE` (lightmap: 2048, or 3072 for a lab-size module), `TEXEL` (0.0055).
3. `build()` returns a `Group`. Put racks on walls with `wall(side, u)`, standoffs in corners with `corner(k, u)`, strips between
   racks with `st.gap`, end walls with `st.bulkhead`, tunnels with `st.vestibule`, hatches with `st.door` as a control
   `hatch:<id in HATCHES>` with `baked=st.hatch_open(M)`.
4. Give it lamps (`st.standoff_over` brings one a bay) and one weak lamp in each open hatchway for the neighbour's light.
5. `g.point(id, kind, label, at)` for every item the old module had, **same ids** (`lab:cdra:0`…): missions look them up.
6. Clutter: `loom`, `cable`, `coil`, `soft.bag`, `soft.zipbag`, `sheet`, `gear.small_box`. This is half of the likeness.
7. Draft, look at it at eye height and at 30 cm, repeat; then the final bake. Add the cell to `BUILT` in `src/station/interior.ts`.
8. `node scripts/station/check.mjs <cell>`, once it is in the game: does each module in sight look the same from afar as it is?

A frame (`wall`, `corner`, any part) has x to the right, y up, **z out of the wall**; a part's back is z = 0.

## Parts

`g.add(part, x, y, z, rx, ry, rz)` (degrees) or `g.add(part, M=matrix)`; `mats={"white": "cream"}` repaints a copy for nothing.
Those marked * take the group first and add a working control. Lengths in metres. Defaults are real sizes.

| File | Parts |
|---|---|
| structure | `wall(side D/O/L/R, u, axis, c, w, h)`, `corner(OL/OR/DL/DR, u, …)`, `standoff_over(id, L, seed, on, power)`, `standoff_deck(id, L, seed)`, `gap(L, w, seed, kind panel/wires/cloth)`, `bulkhead(id, to, seed, w, e)`, `hatchway(to, sides, e)`, `door(id, label, e)`, `hatch_open(M)`, `vestibule(L, seed, e)`, `cbm_ring(e)`, `bumper(L)` |
| racks | `rack(kind, id, code, seed, variant)`: express (`n`), stowage a/b/d, soft c/d, avionics a/b/c, power (`rpcs`), air, freezer, window, glovebox, quarters. In them: `frame(code)`, `locker(id, w, h, seed, title)`, `payload(id, w, h, seed, title, mat, page)`, `drawer(id, w, h, seed, title)`. 1.054 x 2.0 m; `rack.wire` lists its live connectors |
| parts, stuck on | `stick(g, R, xs, ys, z)`: a Velcro patch at random in a range, never over another one on the same panel |
| parts, fixings | `screw(r)`, `quarter(r)`, `rivet(r)`, `hinge(L)`, `seat_track(pitches)`, `track(length)`, `post(length)`, `handrail(L 0.216/0.546/1.054, mat blue-anod/alu)`, `handle(L)`, `pull(L)`, `velcro(w, h)`, `tape(w, h, mat kapton/tape-grey)` |
| parts, panels | `plate(w, h, t, r, mat, holes)`, `panel(w, h, mat, step)` (with quarter-turns), `grille(w, h, mat, louvre/mesh)`, `fire_port()`, `fire_hole*(x, y)` |
| parts, controls | `toggle*(id, x, y, z, label, guard, on, use)`, `breaker*`, `knob*(…, r, range, detents, value)`, `button*(…, w, h, mat)`, `latch*(id, x, y, z, rz, label, open_)`, `lamp*(id, L, w, power, color)`, `led(r, mat)`, `emergency_lamp()` |
| parts, cables | `connector(r, L)`, `socket(r)`, `dust_cap(r)`, `cable(pts, r, mat, ends, tags)`, `bundle(path, n, r)`, `loom(a, b, na, nb, n, sag, via, plugs)`, `coil(r, turns, cr)`, `duct(pts, r, mat)`, `cable_clip(r)`. A loom's `plugs` are the sockets its cables end in |
| parts, print | `place_label*(code, x, y, z)`, `part_label*(x, y, z, lines)`, `sheet*(x, y, z, w, h, rz, title)`, `clipboard_clip()`; free text: `g.label(text, x, y, z, h, style)`, styles ink plate bar code tag sign caution danger fire page card |
| gear | `laptop(id, page, name)`, `tablet(page)`, `arm(points)`, `tray()` (clamp included: end the arm at `tray_M @ gear.BALL`), `fire_locker`, `mask_locker(w, h, id)`, `warning_panel(prefix)`, `audio_unit(prefix)`, `outlet_panel(n, seed, prefix)`, `smoke_detector()`, `small_box(w, h, d, mat, title)` |
| soft | `bag(w, h, d, mat, seed, tag, contents)`, `cover(w, h, mat, seed, slack, puff)`, `bungee(a, b, sag)`, `net(w, h)`, `zipbag(w, h, seed, text)` |
| geo | your own shapes: `prism(outline, t, mat, c)`, `box`, `bar`, `lathe(profile, mat)`, `tube(pts, r, mat)`, `strap(pts, width, normal, mat)` with `rect`, `circle`. Wrap a reused one in `@part` |

Materials: `src/station/kit/materials.json` (c colour, r roughness, m metal, d pattern, s tile size, b relief, a colour variation, w wear,
g grime). A row there is all a new one takes; rebuild after adding. `d` must be one of `LAYERS` in `detail.ts` (creased foil is
`wrinkle`); the console warns of any other.
`WORN = True` in a module's file (Destiny has it) gives half its white panels another white, `white-aged` or `white-worn`, and puts faint
hand marks round latches and handles into the lightmap (`wear.py`). No cost in the game; it takes a bake.

Screens' pages are written as if all were on one canvas, 2048 wide, a stretch of rows a file: `screens.ts` 0 to 1600, `screens-ru.ts` to
2048, `screens-living.ts` to 3072, `screens-labs.ts` to 3584. In the game each module gets a canvas with only the pages it shows: helpers in `screen-draw.ts`.

Labels: Latin, Greek signs and the whole Russian alphabet (with № « ») are always there.

Windows: `g.glass(outline, x, y, z, rx, ry, rz)`, a flat pane from its corners [(x, y), …] in metres, z towards the room. It is not in the
bake and hides nothing: leave a real opening behind it, and give the module a `day` lamp there if the Sun should come in.

Hatches: `motion="slide"` runs up under the overhead (`baked=st.hatch_open(M)`). `motion="turn"` swings about `axis` at the node's origin,
shut at `range[0]`, open at `range[1]` degrees; give it `baked=` its open pose.

One control moves other parts: `follow = [control's id, ratio]` in each one's meta (own degrees per degree of the control's value; see
`shutter` in `living.py`). Ids starting `shutter:` also shut out the `day` layer: `range[0]` is open, `range[1]` shut.

## For the hands

What a part registers becomes a call on `aboard.things` (`src/station/interact.ts`) when the interior is furnished; ids start with
the cell's name, so `things.remove("lab:")` takes a module out. Metres and **degrees** in Python; radians after `register`.

```python
# addHold: centre line, radius, and which way it is open. handrail() does this itself.
g.handhold((-0.2, 0, 0.056), (0.2, 0, 0.056), 0.016, n=(0, 0, 1), kind="rail")

# addControl: the child's origin is the hinge, its pose here is value 0. shape/at/out/along/radius: the grip, in the child's frame.
g.control("lab:P1:valve", "lever", valve_handle(), 0.1, 0.2, 0.03, axis=(0, 0, 1), range=(0, 90), detents=[0, 90],
          shape="wrap", at=(0, 0.06, 0.02), out=(0, 0, 1), along=(0, 1, 0), radius=0.008, label="Vent valve", use="lab:vent")

# addProp's `home`: only the place. The prop itself is made elsewhere and reads head.stows by name.
g.stow("torch", 0.05, -0.12, 0.004, how="velcro")
```

`use` is handed to `Hooks.use(use, value, detent)` of `interior.furnish(things, hooks)`; Destiny's breakers send `rpc:LA1A3A:0`….
What a door hides goes in `body.inside(door_id)`: dark in the bake, lit as the door opens.

## Light

The bake has one lightmap (how much lamp light arrives) and an air grid in up to three layers: `lamps`, `emergency`, `day`
(`g.lamp(…, layer=)`). `StationModule.setLight(lamps, emergency)` changes levels with no new bake. Reflections are small cube
pictures taken in the game every 1.25 m, so they follow by themselves.

For anything that moves: `withStationLight(new MeshStandardMaterial(…))`. In code: `stationLight(x, y, z)` (station metres) or
`bodyLight(x, y, z, out)`. The torch: `stationUniforms.sTorchAt`, `sTorchDir`, `sTorchColor`; it lights modules and patched materials.
Brightness of it all is `EXPOSURE` in `light.ts`; do not make up for a dark module there, give it lamps.

## What it costs

Destiny, the heaviest module (M4, GPU shared with other work the whole time, so times are upper bounds):

| | |
|---|---|
| draft, `--size 2048 --samples 64` | 1.5 to 2.5 min |
| final, 3072 and 256 samples | 10 min |
| download | 1.42 MB `.bin` + 0.85 MB `.webp` |
| on the GPU, geometry | Destiny 6 MB always, up to 34 with fine levels near you (was 89); others 1 to 22. All 12 after a flight through: 115 |
| on the GPU, pictures | lightmap 9.4 MB at 3072 (4.2 at 2048), 2.1 MB a mirror, only its own pages of screens |
| load | 0.35 to 1.5 s, in slices of 15 to 150 ms on a busy machine |
| frame, 3024 x 1890, the kit alone | see below |

Destiny alone against an empty picture, old kit and new in turn in one page, on a Mac busy with other work (GPU timer, lowest tenth, ms):

| view | old | new |
|---|---|---|
| down the module | 9.7 | 7.8 |
| middle, across | 8.2 | 7.2 |
| a rack at 50 cm | 5.1 | 4.4 |

By the clock, processor included, only the first got faster (12.1 to 9.4). The old kit took 6.6 on a quieter machine; the aim of 3 to 3.5 is
not met. In the game the modules behind a hatchway add about 4 ms to the viewer's own 4 to 5. What is left is shading at 4x MSAA.

Nothing to do for any of this in a module's Python, but fewer screws, cables and louvres than Destiny is still right.

- **Levels** (`LOD` in `asset.ts`): parts are drawn from five sets of triangles, by distance (0.7, 1.6, 3.2, 6.5 m). In each, corners closer
  than a pixel there become one and slivers vanish: with 4x MSAA they shade their neighbours' pixels too. Faces keep their plane, as
  a screen lies only 0.2 mm before its glass. The coarsest is always in
  memory; finer ones are made while you come near, 1.2 ms a frame (0.25 for modules seen through a hatch), and let go of after 400 frames or above 26 MB.
- **Three programs** (`closeness` in `material.ts`): finger marks, scratches and wear up to 1.6 m, patterns up to 5 m, neither beyond.
- **Patterns** are not read where nothing is left of them: `LEFT` in `detail.ts` says how much contrast each has at each blurred size.
  Measure it again when a pattern is changed or added.
- **Light**: the lightmap is the lamps' light as it is; the air grid is read at the corners only, for its direction and the other layers.
- **What is seen** (`sight.ts`): from the viewer's module through open hatches, as far as a straight line gets. Behind a hatch only groups
  that show in its opening are drawn; a module out of sight draws nothing and keeps its coarsest level.
- **Mirrors**: 256 px a face, averaged from 512, six levels of blur. three does not shrink the viewport to a level: `mirror.ts` does.

## Mistakes already made

- Blender squares byte pictures on saving WebP. The lightmap is saved from a float picture (`run.py`); keep it so. With a byte one
  all shadows turn to soot.
- Occlusion is in the lightmap already. Do not multiply a second one on top.
- What lies inside another solid gets no light: an open door's cushions pressed into the wall's came out as black blotches. Leave a gap.
- `--no-bake` writes the same two files, unlit. Not while others look at the module: `--out <folder>` writes them elsewhere.
- A turned face that closes at the axis must not be unrolled like a tube's side: the freezer doors got a dark spoke per facet round the
  middle. `lathe` gives such a face a chart of its own.
- `stationFrame(root, camera)` must run every frame. With a stale eye panels go missing, near things turn coarse and lose their print.
- Lightmap space is what runs out. Pass `res=0.3` for backs, posts and anything nobody looks at; parts under 45 mm share one value.
- A cable must end in something. Ends in the air are the first thing one sees.
- `at` of a control is its grip, not its place. A hinge's origin on the wrong edge looks right until it is opened.
- A `@part` is cached by its arguments: round computed sizes (`round(w, 4)`) or every copy is stored again.
- Whites: walls are near neutral. Cream walls bounce yellow light everywhere.
- Even dirt looks like a texture. Keep `g` low and put wear where hands go.
- `plate` and `panel` have no back. What can be seen from behind (a tray on an arm) needs `prism(…, back=True)`.
- Nothing here may carry a real company's name or logo.
