# Landmarks

`src/earth/landmarks/`: Liberty, twenty-five buildings and six bridges, drawn from their real sizes. No downloads, no real logos.

**How it works.** A worker builds everything (`worker.ts`); the main thread only uploads. `forge.ts` turns plans, tiers, lathes, beams and pierced walls into one merged mesh a landmark, with facade coordinates counted in whole bays and storeys. `skins.ts` is a table of about a hundred materials; one shader (`glsl.ts`) draws them all: a wall is a relief of three planes (pier, spandrel, glass) filtered per pixel, with real rooms behind the panes near by. Laced steel (`bridges.ts`) has its own material, because its holes are holes. Ropes are ribbons that face the eye and turn see-through when thinner than a pixel. Levels of detail are ranges of one index buffer.
Liberty is a distance field (`figure.ts`), meshed once (`sculpt.ts`: 22 cm, her head 10 cm), with sky and sun baked per vertex.
Builders work in the grid frame: x east, z downtown, metres. Boxes to hit go in with `solid`; trusses throw no baked shadow (the bake is a height field and would make walls of them).

**Sizes (m).** Empire State 381, 443 with antenna; setbacks at floors 21, 25, 30, 72, 81, 85 [1]. Chrysler 319, seven crossed vaults of steel, eagles at 61, caps at 31 [2]. One World Trade 417 and 541 on a 61 m square [3]. 432 Park 426, 28.5 square, two open floors in every fourteen drawn [4]. Central Park Tower 472, leaning out 8.5. Edge deck at 345 [5]. Citigroup 279 on 35 m stilts, roof at 45 degrees [6]. Liberty 46 on 47, 11-pointed fort [7]. Queensboro spans 360, 192, 300, trusses 14 to 36 deep [8]. Brooklyn towers 84 with openings 36 above the road [9]. George Washington towers 184 [10].
From memory, not checked: 3 and 4 World Trade (329, 297), the Oculus, the pools, the old downtown towers.

**Not as in life.** Spans are the layout's, shorter than real. Brooklyn's middle pier is cut to 1.7 m wide below 5.6 m, so that three lanes a side fit past. The Flatiron and the Times Square tower stand on smaller triangles than their own, at full height. Liberty faces the Narrows (a little west of south), so the low sun rakes her front.

**Cost.** Shown against hidden, frame by frame at 3024×1890 (noise up to 0.6 ms): 0.5 to 0.9 ms from high up, 0.3 to 1.4 beside Liberty, about 0.9 on the Queensboro, 1.0 to 1.4 where the World Trade towers fill the picture. 4 to 48 draw calls. The wall shader is nearly all of it, not the triangles. Low quality saves little.

**What is left.** Liberty Island has no trees. The museums have no interiors. Clock faces and signs are plain.

Sources: [1] NPS nomination, Wikipedia · [2] Wikipedia, dezeen · [3] skyscrapercenter.com · [4] CTBUH, structuremag.org · [5] kpf.com, sbp.de · [6] Wikipedia · [7] nps.gov/stli, statue statistics · [8] NYC DOT, structurae.net · [9] ASCE, structuremag.org · [10] structuremag.org
