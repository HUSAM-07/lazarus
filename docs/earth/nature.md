# Water and nature

## Water (`src/earth/water/`)
- **Swell** (`waves.ts`): 7 deep-water waves, 22–212 m, ω = √(gk), each `e^(s(cos θ−1))` so crests are peaked without sideways motion: height is one direct sum. `waveHeight(x, z, time)` is the same sum on the CPU (time = `EarthFrame.time`; ~0.5 µs), so use it for buoyancy. Significant height ~1 m at sea. A 128² shelter map (marched towards the swell) calms bay and harbour; the last 5 m of depth flatten it.
- **Ripples** (`ripples.ts`): three tiles (173, 31, 4.7 m), each redrawn every frame as 36 true waves. A texel is slope, slope², height; after mipmapping, `E[s²] − E[s]²` is the roughness that distance hid (LEAN mapping): no shimmer, no tiling, constant glitter. Total slope variance per Cox & Munk 1954 (0.003 + 0.00512 U, U ≈ 6 m/s).
- **Shading** (`shader.ts`): mean Fresnel of a rough sea and slope-space Beckmann sun glint after Bruneton et al. 2010; sky through `eSky`, hills by marching blurred height mips along the reflected ray; per-channel absorption over the real bed; surf by depth; whitecaps by crest × gust.
- **Depth**: beyond ~1 km the 24-bit buffer can't tell sea from bed, so the surface is drawn a few depth steps near and the height texture cuts the coast.
- **New York**: swell from the open Atlantic (SSE, heading NNW); the Narrows, the marsh and the quays stop it, and with it the surf. Harbour water is green-grey with silt: light is gone in 1–3 m.
- **Lakes** (`lakes.ts`, `LAKE` in the shader): a sheet per lake at its own level, trimmed by the banks; the reflected ray is walked over the park's tree map, so the water shows autumn crowns.
- **River** (`river.ts`): ribbon at `riverLevel`, ripples carried downstream (two swapped phases), faster where it falls.

## Nature (`src/earth/nature/`)
- **Placement** (`placement.ts`): square (i, j) of a 7 m grid always holds the same tree, from a pcg2d hash; vertex shader and CPU run the same code on the same 32 m cover map (baked once from `forestAt`). No tree list, no streaming, nothing to pop at 300 m/s.
- **LOD**: mesh to 34 m, light mesh to ~70 m (low: 20 and ~53), then 8 × 8 hemi-octahedral impostors of 120 pixels (low: 96; normals in two bytes, `NORMAL_GLSL`, and as sharp as the colour: at half size, or with made-up grain, near crowns look like clay) (two draw calls: up to 900 m before the terrain, so ground under the canopy is never shaded) to 7 km, then terrain colour. Squares not even in both i and j are gone by 900 m, not multiples of 4 by 2.8 km; each tree shrinks away at its own distance while the rest widen.
- **Central Park** uses its own 1 m tree map instead (rows along the Mall, thick Ramble and North Woods, open lawns). At Idlewild a 4 m map of `paved()` keeps grass off the taxiways.
- **Autumn**: first week of November, the usual peak in the city: 38 % of broadleaf trees green, then gold, orange, russet, 8 % maple red (`treeTint`). Broadleaf below ~400 m, conifers above ~1,100. Fallen leaves in the grass, most under trees.
- **Open woodland**: far off, trees are thinned to 1 in 16. In closed woods the rest widen to make up for it, a lone tree does not (it became a giant); the ground paints the missing crowns instead (cover = 1 − e^(−3 density), from 450 m to 2.4 km). None within 55 m of the highway, the gate road or a bridge's approach, measured to the real curves (`GATE_LINE`, `curve(HIGHWAY)`), not the chords between their points; grass keeps off the gate road and the highway's foot through the same paving map.
- **Trees**: 3 conifers (whorls of drooping boughs), 3 broadleaf (cards on crown lobes, crown normals). `shade.ts` lights mesh, impostor and grass alike: wrap, translucency towards the sun, and neighbours' shade (sun is 20° up: only the tops catch it in closed forest). Near trees have that light worked out per vertex (`treeTints`; it is linear in the leaf's colour, so a pixel only multiplies), and each model's leaves are stored outermost first so that the inner ones fail the depth test. Leaves stay two-sided: one-sided is cheaper, but the sky shows through the crowns.
- **Ground shadows** of lone trees are projected strips; **grass** is worked out per vertex in two rings (30 m, 120 m) with the terrain's own `tTurf` colour, below 60 m; **rocks** on slopes, river banks and surf, and the park's 45 schist outcrops (the turf rises under each, so you walk up them); **birds** are five flocks animated in the vertex shader.

## References
- Fall in the park, species and timing: https://www.centralparknyc.org/articles/most-colorful-fall-trees, https://www.centralparknyc.org/fall-foliage (18,000 trees tracked; peak usually early November)
- Bruneton, Neyret, Holzschuch, *Real-time Realistic Ocean Lighting* (2010): https://inria.hal.science/inria-00443630
- Olano & Baker, *LEAN Mapping* (2010); Cox & Munk (1954), slope statistics: https://arxiv.org/pdf/2210.05456 revisits them
- Cook, Halstead, Planck, Ryu, *Stochastic Simplification of Aggregate Detail* (2007)
- Ryan Brucks, *Octahedral Impostors*; three.js version: https://discourse.threejs.org/t/a-forest-of-octahedral-impostors/85735
- Jarzynski & Olano, *Hash Functions for GPU Rendering* (2020): pcg2d

## Cost (2560 x 1440, 2x MSAA, frame with the part minus frame without; ±0.5 ms)
- Water 2.3 ms with the sea filling the view, about 0.5 over land. Nature 2.5 ms over forest, 3.7 at 30 m, 4.8 in a meadow, 7.8 inside a wood. Low quality: water 1.7; nature 1.0 over forest, 1.9 inside a wood. Budgets were 1.2 and 1.8: both are over them on high.
- Build in flight: nature 1.2 s, longest slice 21 ms; water 80 ms, longest 7.

- New York at 3024 × 1890, by GPU timer (`EXT_disjoint_timer_query_webgl2`), nature drawn and not drawn in turn. The clock of a shared machine wanders by a factor of three, so each is a share of a fixed job timed beside it (12 ms on this GPU at its fastest, 20–25 when busy). At the game's 2× MSAA: Ramble 0.36 (4 ms at its fastest; the per-pixel light and unsorted leaves before it: 0.50–0.59), Mall 0.29 (0.44). At 4×: 0.37–0.41 (0.59–0.65) and 0.31 (0.44–0.49).
- Low quality at the 3.2 MP the game gives it: 0.15 and 0.18 of the same job, 59 % and 41 % less than high.

## Left
- Inside a wood overdraw of leaf cards dominates; the forest floor is very dark.
- No trees outside the detailed 32 km square (terrain colour only). The skyline is not in the water's reflection, only hills and the park's trees are.
- Far trees stand on the terrain's drawn triangles (`drawnHeight` in `forest.ts`): change the patch rule in `terrain/mesh.ts` and it must follow.
