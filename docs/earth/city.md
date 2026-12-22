# City: Port Halden and Halden Field

**References**
- Chen et al. 2008, *Interactive Procedural Street Modeling*: streets as lines of a cross field blended from shore, river and avenues.
- Jobard & Lefer 1997: evenly spaced streamlines. Parish & Müller 2001, *Procedural Modeling of Cities*: blocks cut into plots, plots without a street front become gardens.
- van Dongen 2008, *Interior Mapping*; [Procedural Window Lighting Effects](https://leiy.cc/publications/procwin/procwin.pdf) (I3D 2015).
- Runway paint: [ICAO Annex 14](https://www.bazl.admin.ch/dam/de/sd-web/PzvzqQpFptul/icao_annex_14_aerodromesvolumei-aerodromedesignandoperations.pdf) (threshold bars 30 × 1.8 m, touchdown pairs every 150 m).

**How it works** (`src/earth/city/`)
- `streets.ts`: cross field → traced streets → planar graph → blocks. Each block owns its half of the streets around it, so road, kerb, pavement and plots tile the ground: no overlaps, no z-fighting.
- `buildings.ts`: plots → boxes grown inside them. `sites.ts`, `structures.ts`, `mason.ts`: bridges, port, marina, pier, stadium, spaceport.
- `glsl.ts`: facades per pixel, in metres. Every pattern is box-filtered over the pixel, so window grids fade to their average.
- `traffic.ts`: routes in a float texture, cars placed in the vertex shader. `foliage.ts`: trees and lamps. `lights.ts`: glows, never under 1.5 px, dimmed by the area gained. `boats.ts`: ships on circuits, wakes.
- Depth: the whole city is drawn 0.14 % nearer the eye (from 700 m on), so streets clear the terrain at any distance.
- LOD per 1,150 m chunk: small parts sorted last (smaller instance count) and slices of one index buffer.
- Three.js sees every mesh at the origin, so `update` sets the draw order: near first, buildings before streets before terrain.
- Ground that spans hundreds of metres must be cut below 90 m, or it dives under the Earth's curve (18 cm over the 3 km runway).
