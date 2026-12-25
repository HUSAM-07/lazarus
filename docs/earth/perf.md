# Space scenes: frame time, and the globe

Bench: `node scripts/bench-space.mjs out.json` (`--only free,earth3`, `--size`, `--shots dir`, `--ablate earth`, `--pacing`). Fill rate is
the limit everywhere: sim, HUD and per-frame CPU work stay under 1 ms. 3300×1850 is what the 6 MP budget gives a 5K screen.

Old and new modules alternating, best of two rounds, median / p95 ms per frame (4× MSAA in all):

| scene | 1440p before | after | 5K before | after |
|---|---|---|---|---|
| spawn | 15.9 / 21.4 | 13.1 / 13.7 | 20.5 / 21.1 | 17.6 / 19.7 |
| among the shards | 16.2 / 18.1 | 12.6 / 13.0 | 21.1 / 24.0 | 17.9 / 21.3 |
| low over the Moon | 14.2 / 16.1 | 12.8 / 14.1 | 19.0 / 22.1 | 16.8 / 18.0 |
| base | 14.6 / 16.9 | 13.8 / 16.0 | 19.3 / 20.7 | 17.4 / 20.7 |
| Harbor | 13.7 / 14.9 | 11.4 / 12.7 | 16.1 / 16.8 | 13.3 / 15.7 |
| Earth, 100 km | 11.6 / 14.4 | 10.3 / 12.8 | 12.7 / 14.2 | 11.7 / 16.7 |
| 30 km | 14.2 / 18.5 | 10.0 / 12.7 | 17.1 / 18.8 | 12.3 / 17.9 |
| 12 km | 20.4 / 21.7 | 9.3 / 12.5 | 31.4 / 36.8 | 12.2 / 15.4 |
| 3 km | 26.4 / 29.0 | 9.8 / 13.1 | 38.0 / 44.2 | 13.6 / 17.3 |

Real pacing at 1440p: 60 fps with no missed frame from 2 s after load, bake included; first frame 0.84 s (was 1.17); heap 61 MB, +1 MB a minute.

What changed
- `render/sunRays.ts`: god rays found the sun with a depth buffer, so 4× MSAA depth was resolved and copied each frame even with the sun
  behind you. The mask now comes from the HDR colour (the sun is 12, nothing else in space passes 5), at the blur's own size.
- `render/raytrace.ts`: shadow spheres are culled per camera (does the cone away from the sun touch the view?), and separately for the
  ship's own hull (nothing further than 45 m); a miss leaves before the square root.
- `render/resolution.ts`: 2× MSAA from ratio 1.2 up (was 1.5), so a 5K screen at 1.25× gets it: 1.3–2.2 ms, no visible difference at 1:1.
- The globe: below.

The globe (`world/earth.ts`, `world/earthBake.ts`)
- Baked on the GPU behind the game: quick 256² maps in the first third of a second, then 480 tiles of 256², one a frame (8 s). 152 MB.
- The land map holds height, moisture and slope, not colour. The shader thresholds height for the coast, so it stays sharp at 2.6 km.
- Continents: fbm over a domain-warped sphere. Ranges: a belt along the zero line of a slow noise, ridged, then cut by downhill gullies.
  Rain shadow: each point looks four steps upwind for a range.
- Air: 5 samples over ground, 10 at the rim. Light to each sample is closed form (a Chapman-style fit), which also gives the red terminator.
- Clouds are in the ground's shader at their own height (parallax, shadows, self-shade): two spheres 60 m apart would fight for depth at 100 km.
- `earth.landing`: world direction of New York's harbour. The globe starts turned so it faces the Moon with the sun 25° up; one turn takes 6 h.

Tried and dropped: thresholding bloom inside its first downsample (−1 ms, but one-pixel stars lose their halo); invalidating MSAA depth by hand
(no gain); R11G11B10 buffers (banding, no alpha).

Left: the ship is ~300 draw calls (merge by material in `shipModel.ts`), the reflection probe is 1.2–2.7 ms.

# The Earth at full resolution

Earth defaults to the same fixed pixel budget as space (3024×1890 on the reference MacBook). The optional **Adapt Earth resolution for smoother play** setting adjusts only the 3D buffer after sustained slow frames. The map, text and controls retain their display resolution.
Checked in the live loop: 20 s over the city with 98 % of frames late, still 3024×1890. At 1.6× lit windows blur into the
facade; at 2× they are separate lights (`scripts/earth-ab.mjs`).

**New York, final (2026-12-24, quiet Mac, M4, 3024×1890, the live loop):** 53.6–55.8 fps in all six scenes, at most 0.7 % of frames
late, 20.5–22.7 ms for a frame that waits for the GPU. `node scripts/bench-earth.mjs`.

**Loading New York: 12.1 s** from page load to flying (was 55–59 s), because the terrain solve and the car's mesh are read from
`public/earth/{land,car}.bin` (1.0 s and 0.12 s) instead of computed. Largest parts left: terrain 4.5 s, street 1.1, nature 1.1,
city 1.0. With Blender running it took 23 s: time it only on a quiet Mac. The files match the calculation to 0.008 m in height.
After changing `layout.ts`, `terrain/` or `car/`, run `node scripts/build-earth.mjs`.

**The station:** 13.9–15.4 ms a frame at the same resolution, of which the rooms are 4–8 ms. `node scripts/bench-station.mjs`.

### Water under Manhattan

The deep-water and shallows passes share one mesh of concentric rings. Terrain tile minima give a conservative dry radius around the camera. Both passes start drawing at the first ring that could reach water. Rivers and lakes have their own geometry.

At Café Meridian on an M4, this skipped 153,792 submitted triangles per frame. With the same camera, 3024×1890 and 2× MSAA, two 30-frame batches per setting measured 19.1 ms median with culling and 20.1–20.3 ms with the full grid. The open-water view used the full mesh. Frozen-frame comparisons of terrain and water in four views found zero changed pixels at 1000×650.

### Street-level benchmark

Run `npm run dev -- --config scripts/vite.test.config.ts` and then `node scripts/bench-plaza.mjs` in a second terminal. The benchmark walks from a car parked on Seventh Avenue toward Café Meridian. It reports the rendered pixel count, distance walked, average fps, median and 95th-percentile frame times. For a 1920×1080 Windows display at 100% scaling, use `node scripts/bench-plaza.mjs 1920 1080 1`. The browser harness uses Chrome's native GPU backend on Windows and Metal on macOS.

On the local M4, an 11-second run covered 10.7 m at each resolution. In the Times Square release, 3024×1890 averaged 40.7 fps (median 23.8 ms, p95 29.8 ms). At 1920×1080 it averaged 60.0 fps (median 16.7 ms, p95 18.1 ms). Earlier runs on this revision ranged down to 39.6 and 55.8 fps respectively. These are fixed-resolution measurements of the café walk. These figures include the player, car, city and HUD. Windows hardware measurements remain open.

The parked car reuses its shadow texture while its rigid silhouette stays at the same world transform. Turning or moving the car refreshes the map. The articulated ship keeps its existing shadow pass.

### Five regulars and occupied traffic

M4 Mac, Chrome/Metal, high graphics. Each run walks the same 10.7 m toward Café Meridian for 11 seconds. The 3024×1890 runs used the full 2× backing buffer throughout.

| Walk | Reference | With the cast | With the cast, median / p95 |
|---|---:|---:|---:|
| 1920×1080 | 60.1 fps | 60.0 fps | 16.6 / 17.6 ms |
| 3024×1890, initial session | 50.5 fps | 55.1 fps | 17.3 / 22.1 ms |
| 3024×1890, later back-to-back comparison | 21.2 fps | 21.2 fps | 48.2 / 58.6 ms |

The later reference used the published street code from `f6cec6d` with the same opaque loading screen optimization. Its median and p95 were 47.7 and 57.4 ms. Other updated full-resolution runs measured 20.5 and 27.2 fps. Both versions showed considerable variation on the same machine. In the slower session, enabling adaptive Earth resolution in Settings gave 31.8 fps (31.1 ms median, 46.6 ms p95), ending at 1814×1134 rendered pixels on the same Retina display. Windows hardware remains unmeasured.

Each car and its occupants share an instanced draw. Across the five close vehicle models, sharing vertex buffers between the vehicle and its glass lowered their combined vertex attribute storage from 2,761,216 to 1,541,728 bytes. This count excludes indices and instance data. The four per-speaker voice files total 867,401 bytes and load on first use.

## The old city, before New York

`node scripts/bench-earth.mjs --ratio 2,1.6`, the real game, 2026-12-23. **The Mac was running slow that day** (cause not
found; a plain CPU loop was slow too): the control, space spawn at 1440p, took 23.8–27.7 ms against 13.1 in the table above.
Compare the columns with each other, not with other days. Earlier the same day, at normal speed, 2× took 15.7–19.6 ms.

| scene | 2×, run 1 (med / p95) | 2×, run 2 | 1.6× |
|---|---|---|---|
| coast | 27.4 / 29.6 | 27.6 / 28.9 | 20.2 / 20.8 |
| city | 31.1 / 32.0 | 35.1 / 37.0 | 22.5 / 25.2 |
| field | 26.7 / 29.3 | 30.1 / 32.9 | 19.0 / 20.9 |
| forest | 22.7 / 25.5 | 22.2 / 23.7 | 18.6 / 20.8 |
| mountains | 17.9 / 24.2 | 26.3 / 30.0 | 14.8 / 19.1 |
| high | 24.8 / 27.3 | 30.0 / 32.4 | 19.0 / 20.8 |

Tried for the 2–3 ms back, nothing beyond the noise: discarding the multisampled buffers after the resolve (depth: 0,
colour and depth: slower), a canvas without depth, a canvas without alpha. About 40 % of a frame is fixed cost per pixel
(clearing, resolve, bloom, tone mapping): it's there with nothing in view and the clouds off.

References
- [Phacelle noise](https://blog.runevision.com/2026/01/) and [the erosion filter](https://blog.runevision.com/2026/03/), Rune Skovbo Johansen, after Clay John's 2018 Shadertoy "Eroded Terrain Noise".
- [Schüler, An Approximation to the Chapman Grazing-Incidence Function](https://www.gameenginegems.com/gemsdb/article.php?id=1133), GPU Pro 3 (abstract only; the fit here is our own).
- [O'Neil, Accurate Atmospheric Scattering](https://developer.nvidia.com/gpugems/GPUGems2/gpugems2_chapter16.html), GPU Gems 2 ch. 16.

The build with airport traffic, the parkable city fleet and the Sable H4 measured 60.0 fps on the M4 during a 10.7 m walk near Café Meridian at 1920 × 1080. The median frame was 16.7 ms and the 95th percentile was 17.7 ms. This is the street walk benchmark; helicopter flight, Retina resolution and Windows have different rendering loads.

## Idlewild to the Times Square helipad

Apple M4, Chrome with Metal, 1440 × 900. The flight regression runs from the main menu, flies the route, unloads six passengers and walks the pilot into the lift. Each scene below uses 30 warm-up frames and 45 timed frames with a GPU readback. Times include simulation and rendering.

| Scene | Median frame | 95th-percentile frame |
| --- | ---: | ---: |
| Cross-city cruise | 16.4 ms | 19.5 ms |
| Parked on the helipad | 16.3 ms | 19.5 ms |
| Seventh Avenue lift exit | 17.3 ms | 20.8 ms |

The route survey runs once as the city loads. The helicopter drops cockpit and exterior detail with distance, the six passengers share instanced geometry, and the lift updates its moving colliders only during a trip. A physical Windows frame-time measurement is still open.

A cold production run spent 275 s in terrain preparation. The loader now awaits the terrain worker directly and gives precomputed terrain and car downloads a 20 s deadline, including the response body. When a test server sent headers and then stopped sending data, both production workers generated usable geometry within 25 s of starting on the M4. That test exercised the fallback for a stalled transfer.
