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
- `earth.landing`: world direction of Port Halden's bay. The globe starts turned so it faces the Moon with the sun 25° up; one turn takes 6 h.

Tried and dropped: thresholding bloom inside its first downsample (−1 ms, but one-pixel stars lose their halo); invalidating MSAA depth by hand
(no gain); R11G11B10 buffers (banding, no alpha).

Left: the ship is ~300 draw calls (merge by material in `shipModel.ts`), the reflection probe is 1.2–2.7 ms.

# The Earth at full resolution

Same pixel budget as space (3024×1890 on a MacBook), and `adaptive.ts` is not fed there, so dropped frames never soften it.
At 1.6× lit windows blur into the facade; at 2× they are separate lights. It costs about 40 % more frame time than 1.6×
(coast 27 ms against 20, city 31 to 35 against 22, on a Mac that was running slow: compare the two, not with other days).

References
- [Phacelle noise](https://blog.runevision.com/2026/01/) and [the erosion filter](https://blog.runevision.com/2026/03/), Rune Skovbo Johansen, after Clay John's 2018 Shadertoy "Eroded Terrain Noise".
- [Schüler, An Approximation to the Chapman Grazing-Incidence Function](https://www.gameenginegems.com/gemsdb/article.php?id=1133), GPU Pro 3 (abstract only; the fit here is our own).
- [O'Neil, Accurate Atmospheric Scattering](https://developer.nvidia.com/gpugems/GPUGems2/gpugems2_chapter16.html), GPU Gems 2 ch. 16.
