# Saad in Space — task log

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

## Next ideas
- [ ] Mobile/touch controls (virtual sticks)
- [ ] Objectives: checkpoint rings through the debris, timer, leaderboard (D1)
- [ ] Code-split three.js chunk; LOD for the moon mesh on low-end GPUs
- [ ] Real GLTF ship model (hosted on R2) when art is ready
