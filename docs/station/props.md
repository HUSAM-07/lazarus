# Things to pick up

Thirty loose objects aboard Harbor, made by our own script in Blender, nothing downloaded; every brand on them is invented.
One call puts them there: `stockProps(things, interior, hooks)` in `aboard.ts`'s `furnish()`. It gives back the camera (missions
count its photographs by its "shutter") and all props by name; their ids are `prop:<name>`.

## Files

| | |
|---|---|
| `src/station/props/defs.ts` | Each thing as data: mass, solids, grips, what using it does, its back, what holds it. Frames: +y up and +z its face when it is read, +x its working end. |
| `props/homes.json` | Its place on a wall. Written by `node scripts/props-homes.mjs --write`, which looks at the modules' files straight on and takes the free flat spot nearest to where `WANT` asks for it: within arm's reach of somebody floating by, not over writing (a warning least of all), not stuck on a badge or a picture. Run it when a module is remade, then `props-reach.mjs`. |
| `props/index.ts` | Per frame: who is near enough to draw (two modules), lagging straps, displays, the torch's beam, wobbling water, and the velcro, clips, straps and contact shade on the walls (instanced). |
| `props/notes.ts` | The note pad in Destiny that the pen and the marker write on: a small canvas is its print. |
| `props/air.ts` | The cabin's air on things adrift: a slow stir, and the way back to their own module. |
| `props/material.ts`, `materials.json` | One shader for all: the kit's patterns, light and mirrors in the thing's own frame, plus film, water, cloth, coated glass, liquid crystal, lamps, screens. |
| `props/asset.ts` | Unpacks `public/station/props.bin` and loads the print sheet `props.webp`. |
| `props/lab.ts`, `/props-lab.html` | One at a time in Harmony's light. `window.pl`. |
| `scripts/station/props_tools.py`, `props_food.py`, `props_own.py`, `props_home.py` | The shapes, in millimetres, one function each. `props_lib.py`: the helpers. `props_build.py`: shade per corner, packing. |
| `scripts/props-art.mjs` | All print (labels, screens, scales, handwriting), drawn in millimetres on one sheet. |

## Building

`node scripts/props-build.mjs [--stage photo|art|shape] [--only camera,torch] [--draft]`: `photo` renders the snapshot of the lake
and the Earth on the camera's screen (Blender, takes the station's bake lock), `art` prints the sheet (Chrome, queued), `shape`
builds the objects (Blender, about a minute; `--draft` leaves out the shade; `--big` says where the triangles are). A label that
grew or moved on the sheet needs `shape` again.

## Rules

- **One draw a thing.** Print is not a second material: a label's corners carry a flag, and the shader lays ink over whatever the
  label is on. Film (pouches, bags) is in the same mesh after everything solid, blended.
- **Solids are what fingers close on**: kept within 6 mm of what is seen near the grip. They are the physics too.
- **Soft parts** have a softness per corner (0 rigid to 1). One spring at the loosest end lags behind the thing; corners follow
  by their softness. Nothing hangs: there is no down. The towel is cloth: a slower spring, a hem that keeps its length, a bow in its middle.
- **Loose things stay about.** The physics (hands) drifts and bounces them; a stir of air of 2.2 mm/s² keeps them from falling
  asleep, and one that wanders into another module is carried back through the hatch. Thrown, it belongs where it slows down.
- The torch sets `sTorchAt`, `sTorchDir` (kit light): walls, hands and props all see its beam.

- **Nothing pops.** What shows is settled when matrices are brought up to date, just before three.js lists what to draw; in a
  render hook it would be a frame behind the module it is in.
- The camera starts adrift above the Cupola (M-09 takes it there); its home is on Tranquility's wall, base to the velcro.

## Checks

`node scripts/props-test.mjs` (no browser, half a minute): size, triangles, thumb and fingers meet on every grip with nothing
inside them, each home in free air with nothing of the module in it, and the real hands take each thing off its wall and put it
back exactly. `node scripts/props-reach.mjs` (seconds): the real crew and hands press F at each from eight places; six must do.
`node scripts/props-shots.mjs <dir> sheet|game|scenes|pops|cost`: all of them at 30 cm; in the hand, used and at home; little
scenes; whether anything comes late on the way down the stack; a frame with them and without.
