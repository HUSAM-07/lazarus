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

## Next ideas
- [ ] Mobile/touch controls (virtual sticks)
- [ ] Objectives: checkpoint rings through the debris, timer, leaderboard (D1)
- [ ] Code-split three.js chunk; LOD for the moon mesh on low-end GPUs
- [ ] Real GLTF ship model (hosted on R2) when art is ready
