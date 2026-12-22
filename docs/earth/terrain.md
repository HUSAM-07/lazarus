# Terrain

**References**
- Cordonnier et al. 2016, *Large Scale Terrain Generation from Tectonic Uplift and Fluvial Erosion*: https://hal.archives-ouvertes.fr/hal-01262376 (uplift vs stream power; the drainage-tree solver is Braun & Willett's)
- Mei, Decaudin, Hu 2007, *Fast Hydraulic Erosion Simulation and Visualization on GPU*: https://hal.inria.fr/inria-00402079 (pipe-model water)
- Jákó & Tóth 2011, hydraulic + thermal erosion on the GPU: https://www.old.cescg.org/CESCG-2011/papers/TUBudapest-Jako-Balazs.pdf
- R. S. Johansen 2026, erosion filter (stripes along the fall line): https://blog.runevision.com/2026/03/ (idea only, own code)
- Losasso & Hoppe, geometry clipmaps: https://hhoppe.com/geomclipmap.pdf · CDLOD: https://github.com/tschie/terrain-cdlod

**How it works**
1. `landscape.ts` in `worker.ts` (~3 s off-thread): uplift against rivers, K·A^0.33·slope, coarse to fine: 262 km at 256 m, 41 km at 32 m. Sea, river, city and field are fixed base levels, so every valley drains to them.
2. `bake.ts` (GPU, fenced slices): 160 steps of water + sliding scree at 16 m; then 8 m heights = that + rills + rock beds + the plan (`lay()`: shore, quay, river bed and banks, graded ground). Slopes, masks, read-back.
3. `mesh.ts`: one instanced draw; quadtree of 16×16 patches, 1 m vertices underfoot, morphing between levels (RANGE 6.4, morph from 72 %). Half the triangles of 32×32 at 4.8, and under MSAA every triangle edge is shaded twice.
4. `material.ts`: decides per pixel from height, slope, woods, drainage, open sky, scree. Tiling detail from `detail.ts` (6-layer array, plus a small noise texture).

**For other modules**
- `heightAt` = the drawn surface: quadratic B-spline over 8 m texels + crags where slope > 0.42. GLSL twin: `HEIGHT_GLSL` (`tSpline`, `tCrag`). `inner`/`outer` textures are the raw texels (row 0 = north).
- River: water stands at `riverLevel(x, z)`; ground is below it where `riverDistance < 0`, above it outside. Banks +1.2 m by 8 m out.
- `mask` = (woods, drainage, open sky, scree; around town the last is how built-up it is, from the city's own `buildable()`); `TURF_GLSL` → `tTurf()` = colour of grass or crop + how grassy.
- Shore: ground crosses 0 at `inland() = 0`. City edge is a quay: +5 m within ~10 m, about −8 m just offshore.

**Numbers** (2560×1440, MSAA 2, terrain on minus off, best of 7 interleaved runs, other agents sharing the machine)
- Arriving at 700 m: 1.3 ms. 30 km: 0.9 ms. Valley at 160 m: 3.0 ms. Standing at 2 m: 3.1 ms. Budget 2.2 ms: **over in the last two**, where ground fills the screen. Light and haze are ~0.5 ms of it, geometry ~0.3, close-up detail ~0.6, fields up to 0.5, the rest is the material's base.
- 70–330k triangles, one draw call. Build 4.6 s, longest slice 14 ms, no long tasks (lab, frames running).
- Mesh vs `heightAt` within 60 m: 5 mm at worst. Runway and pad exactly 14.000 m. Graded city ground within 3 cm.

**What's left**
- Bare rock at boot level is soft and low in contrast. Rock patches in the woods have smooth outlines when seen from a few km.
- Ground cover without crops or trees (coastal grazing) is blotchy from 40 m.
- Far peaks beyond the 32 km square are rounder than the near ones.
- Low quality compiles and draws; its cost has not been measured.
