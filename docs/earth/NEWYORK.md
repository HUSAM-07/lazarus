# New York: brief for everyone building it

The user: "improve the controls on earth when flying… improve the quality and definition of the character, it should look
like a real person… I should be able to walk to the hangar in the airport and get into a car and go to the city… render the
city areas, make it look like Manhattan, replicate it, New York."

So Port Halden becomes New York. You come down over the harbour, land at **Idlewild Field**, walk 100 m to the hangar, get into
the car, drive the expressway and the Queensboro Bridge into Midtown, past Times Square, round Central Park. All one world, no loading.

`docs/earth/BRIEF.md` still holds (light, contract, budget, testing, craft), except where this file differs. Read both.
Geography: `src/earth/layout.ts` (read all of it first). Picture of it: `node scripts/earth-map.mjs out.png [x,z] [span] [px]`.
Original work only, procedural only: no downloads, no npm packages, no real company logos or trademarks on signs (invent brands).

## Who owns what (edit nothing else; need a change elsewhere? write it in your notes file and tell `main` with SendMessage; carry on meanwhile)
| Agent | Files | Builds |
|---|---|---|
| terrain | `src/earth/{terrain,nature,water,clouds,light}/` | the new ground, shores, Palisades, Highlands fjord, Central Park's land, planting; shadows for the whole city |
| city | `src/earth/city/` except the street agent's three files | Manhattan's plan, buildings, facades, road surfaces (streets, HIGHWAY, GATE_ROAD, bridge decks), the other boroughs |
| landmarks | `src/earth/landmarks/` | the buildings in `LANDMARKS`, Liberty, the bridges' structure |
| street | `src/earth/street/`, `src/earth/city/{traffic,foliage,lights}.ts` | traffic (yellow cabs), people, signals, signs, Times Square's screens, street furniture, street trees |
| airport | `src/earth/airport/` | Idlewild: runway, pad, terminal, tower, jets, the hangar you walk into |
| car | `src/earth/car/`, `src/earth/walk.ts`, `src/audio/car.ts` | the car, its physics, camera, sound, dashboard; getting in and out |
| person | `src/person/`, `src/eva/astronaut.ts` (small hook only) | a real-looking human pilot |
| flight | `src/earth/flight/`, `src/earth/hud/`, `src/ship/chaseCamera.ts`, `src/engine/input.ts`, `scripts/flight-test.mjs` | flying that feels easy and precise; HUD and map for New York |
| main (me) | `src/main.ts`, `src/earth/{layout,types,ground,solids,world,session,lab}.ts`, `src/game/` | joins it all |

## Contracts
- A part is an `EarthModule` (`types.ts`). New: `solids` (boxes to hit and stand on; `SolidGrid` in `city/solids.ts` is reusable),
  `solids.deckAt(x, z, y)` (sloping decks you can drive on), `shadowCasters()`. `Ground.at` joins terrain, water, decks and roofs.
- Road surfaces: **city** draws and answers `deckAt` for every BRIDGES deck (height: `bridgeDeck()`), HIGHWAY and GATE_ROAD.
  **landmarks** draws what holds the decks up (towers, cables, trusses, girders below the deck, 0.5 m under the surface).
- `LANDMARKS` lots: city leaves them free of buildings (pavement to the kerb); landmarks fills them. PARK: city leaves it empty
  (streets end at its edge, the transverse road at s ≈ 5290 is optional); terrain makes the park.
- The plan (`city.plan`: chains, nodes, blocks) is what traffic, people and the car's map read. Keep its shape (`Streets` in `streets.ts`).
- Person: `createPerson(opts?): Person` in `src/person/index.ts`; `Person extends Suit` (same bone names, so everything that moved
  the astronaut still works) plus `pose(p: PersonPose, dt)`, with
  `PersonPose = { mode: "idle"|"walk"|"run"|"air"|"sit"|"drive"; speed: number; phase: number; turn: number; steer: number; look: { yaw: number; pitch: number } }`.
  Origin between the soles, +y up, facing −z, about 1.80 m. In a car: `mode: "drive"`, root placed so the hips are on the seat point.
- Car: `createCar(deps): Car` in `src/earth/car/index.ts` with `object`, `state: "parked" | "driving"`, `position`, `quaternion`, `velocity`,
  `update(dt, input | null, time)`, `cameraPose(cam, dt)`, `reset()`, `tele`. `walk.ts` decides who is aboard what, and its `WalkState` gains `"driving"`.
- Materials: `withEarthLight()` or `EARTH_LIGHT_GLSL`; the sun is `EARTH.sun`, now in the west and slightly south, 20° up. No three.js lights or shadow maps.

## Budget at 3024×1890 (MacBook M4, always full resolution now)
The old city frame was 16–20 ms at normal Mac speed. **New York must not be slower.** Measure by difference in the lab
(`--size 3024x1890 --bench`, with and without your part, alternating; the Mac's own speed drifts, so always keep a control).
terrain + nature + water + light + clouds: as before · city 3.5 ms · landmarks 0.8 · street 1.2 · airport 0.5 · car + person 0.8. Draw calls under 350 in all.
Build time: whole world under 14 s, no slice over 10 ms. The city is many times bigger than before: LOD, instancing, near-to-far order,
cheap far facades. Memory: under 400 MB of GPU data for everything on the Earth.

## Testing
- Server: http://localhost:5198 is running (main keeps it up; no live reload). Lab: `scripts/earth-shot.mjs` as in BRIEF.md. **Chrome is a shared, locked, muted resource:
  eight of you are waiting for it. Sessions under 40 s, several views each, and only `--q "only=light,terrain,<yours>"` when that is enough.**
- Others' parts will be half-finished: use `skip=`/`only=` to leave them out. Never "fix" another agent's file.
- Pictures go to a scratch folder outside the repo. Look at every one, compare with reference photos, be hard on yourself.
- `npx tsc --noEmit -p .` clean for your files. No git commands that change anything. No deploys. No downloads. Don't stop programs you didn't start.
- Research with WebSearch (photos, measurements, papers) before building. Record sources and key numbers in `docs/earth/<your name>.md`
  (replace an old one if it describes Port Halden), 10–40 lines.
- Final report under 200 words: what's built, ms measured (with control), known flaws, what others must know.
