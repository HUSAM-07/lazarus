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

## Next ideas
- [ ] Mobile/touch controls (virtual sticks)
- [ ] Objectives: checkpoint rings through the debris, timer, leaderboard (D1)
- [ ] Code-split three.js chunk; LOD for the moon mesh on low-end GPUs
- [ ] Real GLTF ship model (hosted on R2) when art is ready
