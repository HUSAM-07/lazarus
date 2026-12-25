# Hands aboard

In first person aboard Harbor you have a body: the pilot from `src/person`, out of his seat. His head is not
drawn and the camera sits between his eyes, so the arms you see are the ones anyone else sees (V).
Nothing is animated by hand: every picture is solved from where things are.

## Files

| | |
|---|---|
| `src/station/interact.ts` | The contract, as data: `Handhold`, `ControlDef`, `PropDef`, `GripDef`, and `Interactions` (one per interior: `addHold`, `addControl`, `addProp`, `remove(prefix)`, `on(event)`). Modules register what they have; nothing in it knows about hands. |
| `hands/model.ts` | The hand: joints, seven grasp shapes (wrap, clamp, pinch, pen, turn, press, flat), fingers closing joint by joint until skin meets a distance field and then settling pad-down on it, `wristFor` (shape + grip → wrist). No three.js scene, runs in Node. |
| `hands/arm.ts` | Two-bone arm from shoulder to wrist: elbow swivel chosen for wrist comfort, clear of the trunk and of walls, rate-limited; `effort()` ranks candidate grips. |
| `hands/physics.ts` | Loose things: balls for shape, tumble with their own inertia, air drag, soft bounces, sleep, pushed by body and hands. |
| `hands/body.ts` | Puts the pilot's skeleton where told (trunk lags the view, neutral body posture), lights his materials by the station (`light`, or `relit(material)` for props), and `withHandShadow(material)`: the hands' contact shadow on anything. |
| `hands/index.ts` | `Hands`: what each hand does this frame. Free (a spring to a floating rest pose), a script (reach → close → move → open: generators), or planted on a rail. |
| `hands/legacy.ts` | Today's interior for the hands: its corner rails, its F-items as things to touch. All ids start `old:`. |
| `hands/arms.ts`, `hands/asset.ts`, `hands/skin.ts` | The hands you see in first person: their own mesh and maps (`public/hands.*`), skinned to the pilot's bones, with sleeves and a watch; the skin, cloth and metal are lit by the station's own light. Third person keeps the pilot's hands. |
| `scripts/hands-build.mjs`, `scripts/hands/*.py` | Where `public/hands.*` come from: see "The first-person hands" below. |
| `crew.ts`, `aboard.ts` | Velocity and keys as before; the hands are told, never asked. |
| `hands/lab.ts`, `/hands-lab.html` | Test bench: three rails, every control kind, six props. `window.__hl`. |

## Rules that make it look right

- **You move; the hands explain it.** `crew.ts` alone decides velocity. A hand takes a rail ahead of the shoulder,
  stays on it in the station's frame while you pass, and lets go when the arm runs out; the other has the next by
  then. Keys released: one hand catches a rail and the arm gives. At rest one hand keeps a light hold.
- **F is a hand.** The effect (`onChange`, the PCS opening, the hatch) happens when the finger gets there. Out of
  reach, you drift to it first (any movement key cancels).
- **Grips are given from the thing's side** (`at`, `out`: the free side, `axis`, `radius`); the hand tries its
  possible turns and takes the one the arm likes best. Fingers stop on the surface, never at a stored angle.
- **Reaches** follow least jerk from a start kept in the chest's frame to a goal in the station's, come in from the
  free side, and open wider than the thing before closing (the aperture peaks at two thirds).
- **Held things** follow the wrist as it really is after the arm is solved; the carry pose is chosen per prop so its
  working end leads and the wrist is easy.

## Keys

W A S D Space C Shift V as before · **F** use / take / stow · **left mouse** use what you hold (torch, shutter, drink,
write on a pad in reach, turn a bolt in reach) · **right mouse** let go · **T** toss · **X** other hand · **R** inspect ·
**Q E** turn (a held knob / crank while F is held; the thing inspected).

## For builders

Register through `aboard.things`. Controls: all numbers for value 0; give `node` and the hand moves it; `detents`
→ F steps; `spring` → press and return; neither → hold F, Q/E. Props: `solid` (balls, capsules, boxes) is both
the physics and what fingers close on, so keep it tight. Patch materials with `withHandShadow`. Light: `bodyLight`
(kit) is used wherever a baked module is, else the old per-module level.

## Checks

`node scripts/hands-test.mjs` (no browser, 1 s): grips touch and do not pass through, wrist limits, no pops, physics
conserves what it should, and the real `Hands` on a stand-in trunk goes hand over hand along a rail and catches it
when the keys are let go. `node scripts/hands-shots.mjs <dir> [scenes] [--big] [--cost]` photographs every action
from the eyes (`--cost`: the same frames with the body drawn and not).
`node scripts/station-doors.mjs [part of an id…] [--all]` (no browser, a minute and a half): F on every door, drawer and lid from
twelve places, open and shut again. `node scripts/station-hatches.mjs` (no browser, 20 s): F on every hatch from both sides
and three distances, with the seconds until the door moves.

## The first-person hands

Made by our own script in headless Blender, nothing downloaded: `node scripts/hands-build.mjs` (`--draft`: 0.8 mm
and 1024 px; without: 0.6 mm and 2048 px, most of an hour on a busy machine; `--stage hand|sleeve|watch`, and
`--stage rig`: weights and corrections alone on the last bake, 40 s to 2 min; `--look <prefix>`: Cycles
pictures of the sculpt to judge it by). It shares the station's Blender queue, and only while it bakes. Files are
written beside its cache and moved into `public/` whole at the end; if they are missing or the skin's shader will
not build, the pilot's own hands stay (`Arms.loaded`, `Arms.broken`). `node scripts/hands-game.mjs <dir>` photographs
them in the real station (M-09): at rest in Destiny, on a blue rail in Tranquility, on a laptop key, at a hatch, and
with the camera in the Cupola (carried, then raised to the eye).

- **Shape** (`shape.py`): a distance field in millimetres in the wrist's frame, built on the same joints and
  radii as `hands/model.ts`, so the rest pose and bone names are the pilot's. **Detail** (`detail.py`): knuckle
  folds (three or four uneven creases to a knuckle, not a row of ripples), palm lines, nails with cuticle, lunula
  and free edge, pores; the thumb's own marks come in over 18 mm of its root, with no edge; and the paint: redder
  knuckles and tips, paler back, freckles, blood under the nails, roughness, thickness, occlusion.
- **Bake** (`bake.py`): the fine mesh onto a 30,000-triangle hand (normal, albedo, roughness/thickness/AO); the
  triangles are kept where the outline bends (fingers, knuckles, thumb), so no corner shows at arm's length.
  **Rig** (`rig.py`): weights by formula; for each of 15 hinges a corrective so that a bent joint keeps its
  volume and its knuckle stands out (`c1`, `c2`, `cj`; driven by the pose in `arms.ts`).
  Two rules keep the skin whole: past the web at its knuckle a point belongs to ONE finger, and a joint corrects
  only skin shared by its own two bones, near the joint, by 3 mm at most (shared skin and 10 mm corrections were
  the spikes of the first version). `Arms.stretch()` measures it: every edge as posed against its length at
  rest; `hands-shots` and `hands-game` print `TORN` for any picture with an edge over four times its length (2-3 is
  skin over a bent knuckle), `SEAM OPEN` if two points doubled along a seam of the page come apart, and save a
  torn pose (`<picture>-<side>.pose.json`: each bone's matrix) to work on without a browser.
  A third rule is for the thumb's root, which turns 70 degrees round a camera: its share of the skin is evened
  out over the mesh itself (`rig.even`) between what is surely thumb and what is surely hand, and corrections are
  evened out on the welded mesh, so a seam of the page gets one value on both sides.
- **Sleeve** (`cloth.py`): cuff with stitching, a tab and thickness, folds; the weave is drawn in the shader from
  millimetres of cloth and fades as a thread gets finer than a pixel. **Watch** (`watch.py`): left wrist, keeps time.
- In first person `Body` shows these, hides the pilot's own hand meshes, and cuts his sleeves 125 mm below the
  shoulder (a discard patched into his materials, `hFirst`).
- **Contact**: `model.ts` knows the sculpted skin (`SKIN`: bone to skin on the palm's side and the back, printed
  by `scripts/hands/measure.py`: run it and paste the table after any change to a finger's thickness). Fingers
  close first and the thumb last; each then settles until the middle of its pad lies on the surface with nothing
  inside (`settle`), the skin giving 0.5 mm (`PRESS`). The test holds this to 1 mm. A finger also settles
  beside the others, never through them (`fingersApart`; round a small knob index and middle used to cross by
  13 mm): the test allows 1 mm in every hold.
- **Skin shader** (`skin.ts`): the station's light, a normal per colour, light through thin parts, two highlight
  lobes. The baked paint is said louder than measured (contrast 1.45 about the base tone, relief 1.5, knuckles
  redder by mask, glossy nails) so that it reads at arm's length, not only an inch away.

## What the hands do with things (third round)

- **Exact grips** (`GripDef.exact`): the hand is taken to the grip as written, never leaned round its axis to
  suit the arm at the moment of taking. The camera has one (`props/defs.ts`): a wrap round its grip, tilted 40
  degrees, so that three fingers lie in front, the index on top by the shutter, the thumb on the back and the
  forearm comes from below right. Without it the grip was chosen for where the camera happened to hang, and
  kept (the hand lay on top, as on a mouse).
- **Carried camera**: a prop with use "shutter" hangs low at its hand's side (`CARRY_LOW`), upright, the lens a
  little down and inwards. It stays at the eye for as long as the button is held.
- **Support** (`PropDef.support`): one more grip for the other hand. While the first hand has the prop raised
  ("aim") and the other has nothing to do, it reaches there, closes and follows; it leaves when the prop is
  lowered, and F takes it for anything else (`Hand.helping`). The camera's is a cupped palm under the barrel.
- **Close presses**: a key nearer than 45 cm to the eye is pressed from further round (leans up to 1.15 rad),
  and the choice of approach also counts how near the wrist comes to the eye and to the line of sight, and
  whether it is above the key or towards the middle of the view (`resolve`, `close`). The body is not moved.
- **Hatch**: the hand lies flat on the frame's inner face (`flatten`; on the sloped edge of the one in the deck, to the
  Cupola) and stays there as you are backed out of the hatchway, your eyes just under the frame, until the arm has run out.
- **Pages and screens** (tablet, cue book, meters, food pouches) are held by the edge: fingers behind, the thumb laid at a
  place of its own on the margin (`GripDef.thumb`).
- **Bending** (`Crew.stoop`, `Hands.reaching`): upright, his shoulders stop 67 cm above the deck and an arm reaches 65. While
  he works something low his eyes come down by up to 26 cm. If the arm still falls short he leans head and shoulders level
  towards it, up to 40 cm (`Crew.leanTo`), and never into a solid or out of the free air.
- **Which one F means** (`Hands.look`): how far beside the line of sight a thing lies counts first, how far off it is little.
- **Doors that swing out of reach** are let go and finish by themselves (`adrift`).
- **Writing** (`hands/script.ts`): joined-up words along the pad's lines, begun where he left off.

## Falls short

- **No hand on a hatch door.** The Russian doors hinge 0.525 m from the middle of a 0.45 m opening and stand
  open 115 degrees into the far module: the nearest part of the rim that can be seen from the hatchway is 0.62 m
  to the side and 0.26 m beyond the plane, out of reach of anyone on the middle line; and the door only starts
  to move once you are clear of the passage (1.7 m away). A hand that goes with the door needs the game to
  close it otherwise (from beside the door, or the door starting as the hand pulls).

- **Rails must be in reach to be used.** In the old interior they run in the corners, 1.2 m from the middle line:
  flying down the middle, the hands stay free. New modules should register holds within 0.6 m of where people
  pass (hatch rims, rack faces, tunnels). There is no flat-palm push on a bare wall yet.
- **Hand over hand is proven only without a browser** (the test's stand-in trunk, a long rail).
- A rail closer than a forearm to the shoulder is held awkwardly or not at all.
- The old hatches are touched on the frame, not the door; closing one from its own passage backs you out first,
  to the side you came from. A shut one leaves its passage open to you up to the door, on both sides, so its frame stays in reach.
- **Where the pad's middle is not on the thing:** the thumb round a bar lies on the bar or on the fingers with
  its skin, its pad's middle up to 2 mm off (it is at the end of its reach); round a knob the fingers stand side
  by side and touch with the side of the pad (middle within 5 mm).
- Tendons and veins do not rise with the grip; there is no forearm hair; a crank is turned from the wrist.
- All 370 doors, drawers and lids open and shut (`station-doors.mjs`); three only from some places (`fgb:p253`, `sm:p244`, `sm:p415`).
  The hardest seven in the real game: `test-station.mjs --lids`.
- **Cabins.** Harmony's two side booths can be entered while both door leaves stand open (`leaves` in `layout.ts`,
  `Interior.cabins`). Shut from inside, they let him out: he passes through the shut doors. The booths in the deck and overhead can't be entered.
- **Hatches** start to shut 1.4 to 3.5 s after F, the one to the Cupola from above up to 4.7 s: the way out of the hatchway is longer.
  The door itself takes 2.4 s.
- Screens (PCS, RPCM) open at the touch and are then worked with the mouse as before: no fingers on those keys.
