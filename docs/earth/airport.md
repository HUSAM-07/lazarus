# Idlewild Field: `src/earth/airport/`

Runway 9L/27R, pad, terminal, the 1962 flight centre, tower, nine jets, and the hangar with the car in it. All procedural.
Level: `Y` = FIELD.elevation + 0.08 (terrain is within 6 cm of level). `solids.deckAt` returns it on all paving and the hangar floor.
## How it is made
- `plan.ts` every number · `smith.ts` one mesh builder (faces, beams, lofts, decals, solids) · `atlas.ts` all words, one 2048² mask.
- `hangar.ts`, `props.ts` · `buildings.ts`, `vehicles.ts`, `gate.ts` · `jets.ts` (3 kinds, instanced) · `paving.ts` (one flat sheet, runway
  paint in the shader) · `grain.ts` (one 512² tile of noise all surfaces read) · `markings.ts` (decals) · `lamps.ts` (1,485 points). `shade.glsl.ts`: one shader, defines INDOOR, JET, DECAL, WIRE.
- Detail by distance (`lod.ts`): each piece knows its width; the index runs from widest to narrowest and is cut at 1.2 px, so things go
  one by one. Round shapes have simpler indices from 470, 900 and 1,900 m, on the same vertices. Posts and masts (`wires`) are drawn 1 px
  wide and blended by their true share of it. 202,000 triangles at 1.2 km became 69,000, 10,000 at 7 km. 8 to 15 draws: one more costs
  as much as 12,000 triangles, so don't split meshes further.
- **Light in the hangar** (`indoor.ts`), at build: three bounces of lamps, sky and sun patches between 500 wall patches, stored as first-order
  harmonics in a 32 × 9 × 38 volume. Sun through doors and windows: its own 2048² depth map. Beams in the dust: exact, the ray slid along
  the sun onto the west wall against six rectangles, so no noise. Floor mirrors doors, windows and lamps analytically.
## For others
- Standard materials that go in and out (car, person): `withHangarLight(withEarthLight(mat))`, in that order. Nothing changes outdoors;
  it fades in over 3.5 m at the doors. Own shaders: `INDOOR_GLSL` after `EARTH_LIGHT_GLSL`, plus `indoorUniforms`.
- `indoorLight(x, y, z)` on the CPU: `{ inside, amb[4], sun }`; `E(n) = amb[0] + amb[1]·x + amb[2]·y + amb[3]·z`, times albedo / π.
  Mix your outdoor light with it by `inside`; `sun` replaces `eSun`. Allocates nothing.
- `airport.carAt(x, z, angle)` each frame near the hangar (nose = local +x, three.js `rotation.y`), `carAt(null)` when gone:
  the car's shadow and the dark under it on the hangar floor.
- Gate road: ours inside the field, the city's beyond it, on the same curve. Both 7 m either side (`GATE_HALF`, city `HALF[1]`).
  Kerbs, lamps, fence, gate booth (6147, 2092) and green signs stand along all of it. If the city changes either, change `plan.ts`.
- Ways clear of solids (checked by walking them in a script): pad → walkway → car; middle; car bay → west door; stair → gallery.
  West door 7.6 × 5.4 m. Taxiway signs have no solids: frangible, like real ones.
## Airline traffic

Three of the aircraft share runway 9L/27R. The narrow-body, wide-body and freighter push back, taxi, take off, fly a circuit, land and return to their stands. The tower holds departures for other traffic and sends an arriving jet around when the player blocks the runway. Each flight updates its landing gear, lights, shadow and collision volumes with the aircraft. Shapes and materials are shared across the fleet. Nearby engines run on the Earth effects bus with distance attenuation, Doppler shift and a muffled cabin mix.

`node scripts/test-airport-traffic.mjs` exercises departure, runway spacing and landing over repeated circuits.

## Sources
- Runway paint: FAA AIM 2-3-3 (https://www.faa.gov/Air_traffic/publications/ATpubs/AIM/aim0203.html), AC 150/5340-1: 60 m wide = 16 threshold bars.
- Flight centre: https://en.wikipedia.org/wiki/TWA_Flight_Center, https://www.smithsonianmag.com/air-space-magazine/engineering-twa-terminal-180962324/ (four shells on four Y piers, 96 m tip to tip).
- Wide jet's proportions: 787 airport planning document (62.8 m long, 5.8 m hull, 60 m span). Approach lights: https://www.airnav.com/airport/kjfk (ALSF-2, running flashers).
- Volume of light: Greger et al. 1998, The Irradiance Volume.
## Measured
3024 × 1890, light + terrain + water, with and without the airport on alternate frames, M4 shared with other agents. An empty control reads 0.1 to 0.3.
- From the air: 0.5 to 0.8 ms at 1.2 km, 0.5 to 0.7 at 3 km, 0.5 at 7 km (±0.1). Pad: −1.4. Inside the hangar: −0.7 (they hide terrain).
- Build 250–300 ms, longest slice 64–83 ms like the other modules, over the 8–10 ms asked. Low quality: seen to work, not timed.
## Left
- Not ours: grass grows through the gate road's bend near (6110, 2035). `nature/placement.ts` clears straight lines between the points of
  GATE_ROAD; the road is a smooth curve through them (`GATE_LINE` in `plan.ts` has it).
- The runway's ends face land on our map, so the approach-light pier into the bay serves the pad, from the south.
- Beams ignore trusses and flags (the floor's sun patches don't). Hangar 2 and the terminal can't be entered. Ground service vehicles remain parked.

The Black Hawk transport parks inside the hangar beside the landing pad, facing the wide east door. Its parked cabin blocks pedestrians and cars. Its flight instruments are visible at close range. The cabin fittings, registration marks and aircraft drop out at successively longer distances.
