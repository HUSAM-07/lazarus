# Water and nature

## Water (`src/earth/water/`)
- **Swell** (`waves.ts`): 7 deep-water waves, 22–212 m, ω = √(gk), each `e^(s(cos θ−1))` so crests are peaked without sideways motion: height is one direct sum. `waveHeight(x, z, time)` is the same sum on the CPU (time = `EarthFrame.time`; ~0.5 µs), so use it for buoyancy. Significant height ~1 m at sea. A 128² shelter map (marched towards the swell) calms bay and harbour; the last 5 m of depth flatten it.
- **Ripples** (`ripples.ts`): three tiles (173, 31, 4.7 m), each redrawn every frame as 36 true waves. A texel is slope, slope², height; after mipmapping, `E[s²] − E[s]²` is the roughness that distance hid (LEAN mapping): no shimmer, no tiling, constant glitter. Total slope variance per Cox & Munk 1954 (0.003 + 0.00512 U, U ≈ 6 m/s).
- **Shading** (`shader.ts`): mean Fresnel of a rough sea and slope-space Beckmann sun glint after Bruneton et al. 2010; sky through `eSky`, hills by marching blurred height mips along the reflected ray; per-channel absorption over the real bed; surf by depth; whitecaps by crest × gust.
- **Depth**: beyond ~1 km the 24-bit buffer can't tell sea from bed, so the surface is drawn a few depth steps near and the height texture cuts the coast.
- **River** (`river.ts`): ribbon at `riverLevel`, ripples carried downstream (two swapped phases), faster where it falls.

## Nature (`src/earth/nature/`)
- **Placement** (`placement.ts`): square (i, j) of a 7 m grid always holds the same tree, from a pcg2d hash; vertex shader and CPU run the same code on the same 32 m cover map (baked once from `forestAt`). No tree list, no streaming, nothing to pop at 300 m/s.
- **LOD**: mesh to 34 m, light mesh to ~70 m, then 8 × 8 hemi-octahedral impostors (two draw calls: up to 900 m before the terrain, so ground under the canopy is never shaded) to 7 km, then terrain colour. Squares not even in both i and j are gone by 900 m, not multiples of 4 by 2.8 km; each tree shrinks away at its own distance while the rest widen.
- **Trees**: 3 conifers (whorls of drooping boughs), 3 broadleaf (cards on crown lobes, crown normals). `shade.ts` lights mesh, impostor and grass alike: wrap, translucency towards the sun, and neighbours' shade (sun is 18° up: only the tops catch it in closed forest).
- **Ground shadows** of lone trees are projected strips; **grass** is worked out per vertex in two rings (30 m, 120 m) with the terrain's own `tTurf` colour, below 60 m; **rocks** on slopes, river banks and surf; **birds** are five flocks animated in the vertex shader.

## References
- Bruneton, Neyret, Holzschuch, *Real-time Realistic Ocean Lighting* (2010): https://inria.hal.science/inria-00443630
- Olano & Baker, *LEAN Mapping* (2010); Cox & Munk (1954), slope statistics: https://arxiv.org/pdf/2210.05456 revisits them
- Cook, Halstead, Planck, Ryu, *Stochastic Simplification of Aggregate Detail* (2007)
- Ryan Brucks, *Octahedral Impostors*; three.js version: https://discourse.threejs.org/t/a-forest-of-octahedral-impostors/85735
- Jarzynski & Olano, *Hash Functions for GPU Rendering* (2020): pcg2d

## Cost (2560 x 1440, 2x MSAA, frame with the part minus frame without; ±0.5 ms)
- Water 2.3 ms with the sea filling the view, about 0.5 over land. Nature 2.5 ms over forest, 3.7 at 30 m, 4.8 in a meadow, 7.8 inside a wood. Low quality: water 1.7; nature 1.0 over forest, 1.9 inside a wood. Budgets were 1.2 and 1.8: both are over them on high.
- Build in flight: nature 1.2 s, longest slice 21 ms; water 80 ms, longest 7.

## Left
- Inside a wood overdraw of leaf cards dominates; the forest floor is very dark.
- No trees outside the detailed 32 km square (terrain colour only). The skyline is not in the water's reflection, only hills are.
- Far trees stand on the terrain's drawn triangles (`drawnHeight` in `forest.ts`): change the patch rule in `terrain/mesh.ts` and it must follow.
