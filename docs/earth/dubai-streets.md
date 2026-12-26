# Dubai's streets and shadows (src/earth/dubai/)

- `streets.ts` lays the ground. Asphalt at 6.02, paving at 6.14. Roads, junction squares and blocks share edges and never overlap. Roads off the grid
  (the boulevard round the Burj, the approaches) are cut out of the paving by `subtract`, and every cut edge gets a kerb. `level(x, z)` is what feet and
  wheels stand on; it is −∞ where nothing is laid, so it never lifts the seabed. The park disc lies at 6.10, under the shops' floors.
- `materials.ts` paints it (kinds 7 asphalt, 12 kerb, 13 block, 14 park). A road knows its half-width, its length and which ends meet a crossing; a block
  knows the half-widths of the four roads round it, packed two to a number. Traffic keeps right, 2.9 m from the middle.
- The layers are centimetres apart, which the depth buffer can't tell from the air: each kind gives way to the next by a small share of its distance
  (bare ground 0.4 %, blocks 0.16 %, asphalt 0.08 %, grass 0.04 %).
- `shadows.ts` places six maps for `light/shadows.ts`: three end to end along the coast (3.2 × 2.2 m a texel), one for the metropolis and the Palm
  (7 × 9 m), two empty wide ones. `light.useRegion` swaps them with New York's when the region changes. About 80 MB of graphics memory more (20 on low).
- `groundShade.ts`: `outlines` draws a mesh's shadow once and lays it behind every instance (palms, lamps, trees); `footprints` works out the shadow of
  a car or a person per pixel. Both multiply what is under them and fade where a building already hides the sun.
- `planting.ts`: hedges, flowers, shrubs, trees and benches within 250 m of the camera, kept clear of every wall.

Left: these small shadows lie flat, so they don't climb walls or fall on cars; no contact shade in corners; hedges and trees have no collision.
