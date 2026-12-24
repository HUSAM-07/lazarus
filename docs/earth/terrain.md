# Terrain

**References**
- Cordonnier et al. 2016, *Large Scale Terrain Generation from Tectonic Uplift and Fluvial Erosion*: https://hal.archives-ouvertes.fr/hal-01262376 (uplift vs stream power; the drainage-tree solver is Braun & Willett's)
- Mei, Decaudin, Hu 2007, *Fast Hydraulic Erosion Simulation and Visualization on GPU*: https://hal.inria.fr/inria-00402079 (pipe-model water)
- Jákó & Tóth 2011, hydraulic + thermal erosion on the GPU: https://www.old.cescg.org/CESCG-2011/papers/TUBudapest-Jako-Balazs.pdf
- R. S. Johansen 2026, erosion filter (stripes along the fall line): https://blog.runevision.com/2026/03/ (idea only, own code)
- Palisades: https://njpalisades.org/nature.html, https://en.wikipedia.org/wiki/The_Palisades_(Hudson_River) · Park: https://www.centralparknyc.org/articles/geology-influenced-design, https://www.centralparknyc.org/articles/landscapes-of-central-park · Marsh: https://www.nps.gov/im/ncbn/jamaica-bay.htm, https://www.nps.gov/gate/learn/nature/marshrestoration.htm
- Losasso & Hoppe, geometry clipmaps: https://hhoppe.com/geomclipmap.pdf · CDLOD: https://github.com/tschie/terrain-cdlod

**How it works**
1. `landscape.ts` in `worker.ts` (~3 s off-thread): uplift against rivers, K·A^0.33·slope, coarse to fine: 262 km at 256 m, 41 km at 32 m. Sea, river, city and field are fixed base levels, so every valley drains to them. (Now ~7 s of worker time: the shore map and the park are made there too.)
2. `bake.ts` (GPU, fenced slices): 160 steps of water + sliding scree at 16 m; then 8 m heights = that + rills + rock beds + the plan (`lay()`: shore, quay, river bed and banks, graded ground). Slopes, masks, read-back.
3. `mesh.ts`: one instanced draw; quadtree of 16×16 patches, 1 m vertices underfoot, morphing between levels (RANGE 6.4, morph from 72 %). Half the triangles of 32×32 at 4.8, and under MSAA every triangle edge is shaded twice.
4. `material.ts`: decides per pixel from height, slope, woods, drainage, open sky, scree. Tiling detail from `detail.ts` (6-layer array, plus a small noise texture).

**New York**
- `place.ts` says what the ground is (levelled, quay, beach, marsh, town, suburb) for solver, bake, walls and `heightAt` alike. The solver works on a 2048² shore map; the plan's maps go to the bake as (inland, levelled, graded, mountain) and (town over suburb, quay, marsh, beach).
- *Shores*: quays wherever the city meets water (`quay.ts`: granite wall 4 m up, coping, railing, 21 m of esplanade, −8 m of water straight off it); beach and dunes on the Atlantic; creeks and islets in Jamaica Bay, grass 0.4–1.5 m above a real tide of 1.5–1.6 m; the Highlands (tops under 1,550 m) wall in a deep Hudson.
- *Palisades*: diabase, really 90–160 m high with columns over a wooded talus. Here 80–100 m (half scale, and planes fly past it), talus a third of that, a 45 m notch for the bridge.
- *Out of town* (`tOut`): from about 6–8 km, round an oval as long as the city, suburbs break up into towns with farms and woods between.
- *Bridge ends* (`PLOTS` in `place.ts`): level ground where a road comes down, and under the Narrows Bridge's whole last kilometre on Staten Island, whose hill keeps back from it (`NARROWS_LANDING`; it stood 80 m over the deck). The George Washington's west end stands on the Palisades at 47 m, where `gradedHeight` says 26: ask `heightAt` there.
- *Central Park* (`park.ts`, plan in the grid frame): 8 m heights patched into the ground, and a 1 m map (paving distance, paving kind, turf, trees) read by the ground, grass, trees and lakes. `parkMap.ts` has the GLSL (`tParkUv`, `tPark`); `parkWorks.ts` the wall with its gates, and Bow Bridge.

**For other modules**
- `heightAt` = the drawn surface: quadratic B-spline over 8 m texels + crags where slope > 0.42; on a quay the paving, on Bow Bridge its deck. GLSL twin (without those two): `HEIGHT_GLSL`. `inner`/`outer` textures are the raw texels (row 0 = north).
- Graded ground = `gradedHeight` within 6 cm under roads, exactly 8.000 m under runway, pad and hangar. Keep the first 21 m from a quay's edge clear.
- Water: `lakeLevel(x, z)` (−Infinity off the park's lakes), `riverLevel(x, z)` on `RIVER`, 0 elsewhere.
- `mask` = (woods, drainage, open sky, last): below 170 m the last is the town map (0–0.5 suburb, 0.5–1 town), above 230 m loose stone. `TURF_GLSL` → `tTurf()` = colour of whatever is underfoot + how grassy.

**Numbers** (3024×1890, lab, part on minus part off, best of 3 interleaved; machine shared with other agents, control up to ±2.2 ms, so read them as ±2)
- Terrain 2.0 ms from 5 km south, 4.6 standing on the Mall, 2.7 in the Ramble; whole world, later: 3.0 over the Narrows, **7.5 over New Jersey's farms and woods**, 3.2 in the Ramble. Low saves almost nothing here (2.0 / 7.6 / 2.4). Quays, railings and park wall ~0.4, lakes ~0.2 (both under the noise).
- Build 6–10 s (most of it the worker), longest slice usually 65–80 ms with outliers to ~400 under load: **over the 10 ms target**.
- `heightAt` ~50–110 ns. Against `gradedHeight`: highway 5.6 cm at worst, gate road 2.1, field 1.5, Met lot 3.5, the streets round the park 14 cm (one spot by 107th and Fifth); 1.6–2.3 m on the steepest bank by the Harlem River (3587, −5772).
- Textures, measured by hooking WebGL allocations (high quality, mips counted, MiB): heights 42.7 + 10.7 (half floats; slopes are taken from a full-float copy first), slopes 21.3 + 10.7 (two bytes, `SLOPE_GLSL`, every 16 m like the solver), masks 21.3 + 5.3, detail 18 (768²), park 5.3: 135, was 300.
- The whole Earth with every module, shadow maps and render targets but without the post chain: 399 MiB, was 661 (low: 197). Next largest: shadows 77, tree photographs 44, street atlases 43, clouds 28 at 3024 × 1890, sky reflections 18, hangar shadow 16.

**What's left**
- Palisades columns are shading, not relief; at boot level bare rock is still soft.
- Suburban houses are paint on the ground: right from 300 m up, flat below. Trees outside the inner 32 km square are colour only.
- The city's own quarter-circle edge shows from the air where streets stop and suburb starts.
