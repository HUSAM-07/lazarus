# Lazarus (formerly Saad in Space) — task log

## v0.1 (2026-12-18)
- [x] Research engines/libraries → Three.js + TS + Vite + pmndrs/postprocessing
- [x] Procedural broken moon (height function, craters, molten blast crater, glowing cracks)
- [x] Debris field: 34 sliced mega-shards + 1,300 instanced rocks, slow orbit
- [x] Procedural Earth (oceans, clouds, city lights, atmosphere), sky, sun + god rays
- [x] Procedural ship modelled on concept art; exhaust plumes, nav lights
- [x] Flight model, chase camera (3 views), space dust, HUD, engine audio
- [x] Collisions with moon surface, shards, Earth
- [x] Cloudflare assets-only Worker config (`cf deploy ./dist` dry-run passes)

## Review
- Verified: renders at 1280×720 (spawn, close-up, title); flight physics and moon collision checked numerically; production build 176 KB gz.
- Bugs found and fixed: two GLSL `pow(negative)` NaNs that blacked out the HDR frame via bloom.

## v0.2 (2026-12-18): tilt + weapons
- [x] Spring-damped visual tilt: bank into turns/strafes (capped ~30°), nose pitch on climb/brake
- [x] Engine pods gimbal (thrust vectoring) with stick, lift, strafe, roll
- [x] Twin plasma cannons that rise out of the hull (G), telescoping barrels, recoil, muzzle flash
- [x] Bolts: instanced, 2.4 km/s, segment-vs-sphere hits on moon + debris; small rocks destructible
- [x] Impacts: sparks, flash, dynamic light; heat/overheat; HUD weapons panel, aim reticle, hit marker
- [x] Verified: rock destroyed after 3 hits (29 frames); screenshots of bank + firing

## v0.3 (2026-12-18): concept-art ship, missions, PP Frama UI, ray-traced lighting
- [x] Ship rebuilt from the new concept: faceted white fuselage + dark canopy, twin rear engines,
      4 fan wings with dark inset panels, nose cannon(s), blue exhaust. Wings fold (cruise) / fan (combat) on G
- [x] Hull shading: weathered white paint (procedural grime/streaks), panel-line + wing textures, clearcoat
- [x] Live reflections: cube camera at the ship, one face per frame, PMREM-filtered → hull + canopy
- [x] Ray-traced soft shadows: analytic sphere occluders (moon, mega-shards, ship) in every lit shader
- [x] Ray-marched volumetric exhaust with shock diamonds
- [x] Missions: gate course, data-core salvage, marked-rock clearance, crater core scan → escape gates
      Hull integrity + failure, par times → stars, progress/unlocks/settings saved in localStorage
- [x] UI in PP Frama (self-hosted woff2): main menu, mission select, briefing, objective HUD,
      waypoint + off-screen arrow, target brackets, toasts, pause menu, settings, results
- [x] Verify: tsc, build, screenshots vs concept, scripted mission run-throughs

### Review (v0.3)
- Verified in the browser: all 4 missions complete end to end (scripted), results + stars + save; gate missed outside the ring doesn't count; hull breach → "Mission failed".
- Ray-traced shadows measured: night-side frame brightness 14.9 (on) vs 28.9 (off) — rocks behind the moon are now correctly eclipsed.
- Production build 194 KB gz JS + 7 woff2 fonts (~280 KB). No console errors.
- Licence note: PP Frama is under the Pangram Pangram EULA; public web use may need their web licence.

## v0.4 (2026-12-18): docking + landing ("No Time for Caution")
Reference: Interstellar docking scene (YouTube v2H1s9gj5DA, 4:13–5:07): Endurance spinning out of control,
the Ranger matches its spin, lowers onto the faceted hub port, latches engage, then the stack is de-spun.
Ship concept: arrowhead lander with twin dorsal engine pods (image 4). Station: spine + big habitat ring,
spokes, solar arrays, tank cluster, lattice cage (image 5).

- [x] Physics: `RcsFlight` — true Newtonian 6-DOF (no drag), RCS translation, main engine, rate-command
      SAS with a held roll rate ("dial in the spin"), FREE mode, precision mode, relative-velocity brake,
      propellant, optional inverse-square moon gravity, sphere collisions
- [x] Station: procedural Endurance-style hub (spine, ring, spokes, panels, tanks, cage, faceted port),
      spin + nutation + orbital decay, port pose, guidance lights, capture latches
- [x] Ranger: arrowhead lander from the concept (delta body, folded wing edges, twin pods, yellow trim,
      "96" markings, orange exhaust, docking collar, landing gear, RCS jets)
- [x] Missions: M-05 "No Time for Caution" (rendezvous → align + spin-match → dock → de-spin the stack,
      before the hub's orbit decays); M-06 "Touchdown" (powered descent to a lunar pad, soft landing)
- [x] Controls: vehicle per mission; T SAS mode, P precision, B brake, G gear, V incl. docking camera
- [x] HUD: docking display (range, closing rate, lateral offset, angle, spin Δ, clocking, capture lights),
      landing display (alt, v/s, h/s, tilt, gear, fuel), target-relative velocity markers
- [x] FX/audio: RCS puffs + hiss, capture clunk + latch animation, contact sparks, landing dust
- [x] Verify: scripted autopilot completes both missions; screenshots; build

### Review (2026-12-19)
- Both missions are completed end to end by the dev autopilot through the real physics and player controls (headless Chrome, `?autopilot&warp=4`):
  - M-05 finishes in 233 s. Corridor at 53 s, spin matched at 75 s, capture at 192 s (0.42 m/s, 0.16 m off-axis, 0° clocking), stack de-spun at 233 s. Hull 100 %, 94 % RCS left.
  - M-06 finishes in 158 s. Touchdown at 1.06 m/s and 0.3° tilt on the pad. Hull 100 %.
- Bugs found and fixed during verification:
  - Relative velocity was measured at a co-rotating point (phantom ω·r). It is now measured at the on-axis port by finite difference.
  - The nutation was too large: the port swung in a 2.5 m circle at 0.7 m/s. Reduced to a 0.85 m circle.
  - The pad deck material was wrapped with the ray-traced-shadow patch twice, so the deck did not render.
  - The landing chase camera faced the horizon, so the pad was never visible. Added a lander camera set (high chase, wide, belly camera).
- Regression: M-01 still flies the Lazarus. No console errors. `tsc` and `npm run build` are clean, and the autopilot is excluded from the production bundle.
- Follow-ups: tune par times with human play; landing has no terrain-slope check off the pad; the station collision proxies are spheres (good enough for the ring and spine, loose around the solar arrays).

## Next ideas
- [ ] Mobile/touch controls (virtual sticks)
- [ ] Objectives: checkpoint rings through the debris, timer, leaderboard (D1)
- [ ] Code-split three.js chunk; LOD for the moon mesh on low-end GPUs
- [ ] Real GLTF ship model (hosted on R2) when art is ready
