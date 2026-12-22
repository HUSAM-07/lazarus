# HUD, entry effects, air audio (hudfx)

**Files**: `src/earth/hud/` (HUD, area map, lab page), `src/earth/fx/` (plasma, ribbons, wash), `src/audio/air.ts`.

## References
- Flight symbology: solid rungs above the horizon, dashed below, ends turned to the horizon ([US5337048](https://patents.google.com/patent/US5337048)); flight-path marker as the primary symbol, V/STOL landing cues ([NASA TM, Merrick et al.](https://ntrs.nasa.gov/api/citations/19900008316/downloads/19900008316.pdf)).
- Entry look: Kerbal's [Firefly mod](https://forum.kerbalspaceprogram.com/topic/226818-102-firefly-revamped-atmospheric-effects/page/4) (two-layer trail plus a separate bright bow shock) and a [Helldivers 2-style study](https://sites.google.com/view/benny-makes-techart/Home/reentry) (folded extruded meshes = overdraw and artefacts, which is why this one is a volume).
- Wind: level steered by speed, band-pass centre ∝ speed ([Selfridge et al. 2017](https://qmro.qmul.ac.uk/xmlui/bitstream/123456789/25915/1/Selfridge%20REAL-TIME%20PHYSICAL%202017%20Published.pdf)).

## How it works
- **HUD**: DOM + inline SVG drawn once, moved by `transform`; text at 12 Hz, only when changed. With `camera` and `velocity` in `extra` it is conformal: ladder zero = true horizontal, round mark = where the ship is going. Sizes scale 0.8–1.45 with the window.
- **Titles** (Web Animations, so the page's reduced-motion rule doesn't erase them; reduced motion = fades): entry above 18 km and Mach 3; blackout above heat 0.6; arrival below 1,450 m, 100 m above the lowest cloud base.
- **Plasma**: ray-marched at half resolution (360,000 rays at most) in a frame whose z runs downstream, where the wake of a part is a 2D distance to its outline. Five segments: fuselage + four leading edges, read from the live wing pose. The ship's big parts are first drawn as 1/distance, so gas passes correctly behind AND in front of the hull. The same march draws over-wing vapour and the Mach 1 cone.
- **Skin glow**: twins of the ship's meshes sharing geometry, additive; remembers which way the heat came from while it cools.
- **Veil**: one full-screen triangle, drawn as a `Pass` after the clouds on the Earth (`fx.pass.active`), as a mesh in space. In the cockpit it sits at 4.5 m depth, so the canopy occludes it.
- **Ribbons**: 4 tips + 2 contrails, 72 points each, one draw call. **Wash**: the game's `Billboards`, tinted, + a disc for water.
- **Audio**: noise and oscillators only; wind level follows speed, its pitch too; rumble with entry heat, buffet near the stall, jets in hover, surf/city beds low down; one-shots for the boom, wheels and splash.

## Worth knowing
- March steps must stay finer than the thinnest thing in the volume: the Mach 1 skirt showed contour lines until it got its own distance term.
- `createEntryFx(ship, { low: true })` marches at 0.34 of the resolution instead of 0.5, and at most 150,000 rays instead of 360,000.
- Call `update` after the camera is placed. `reset()` after any jump, or the ribbons streak across the sky.
- `#hud.cockpit` keeps only the conformal symbols, heading tape and the two big figures.
- Look at every state: `/src/earth/hud/lab.html?only=light,terrain&state=plasma` (`window.__hud.set(name)`, `.step(s)`).
