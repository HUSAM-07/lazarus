# Lazarus

A 3D space flight game in the browser. Fly a starship through the shattered remains of the Moon, then take her home: enter the Earth's air from any side, come down over New York, land at Idlewild, walk to the hangar and drive into Manhattan.

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # type-check + production build → dist/
npm run deploy    # build + deploy to Cloudflare (needs `npx cf auth login` once)
```

The illustrated introduction lives at `/`. **Play game** opens the game menu at `/play/`.
Bookmark that route to skip the introduction. Click **Sound off** or press **M** to hear the
intro music. The landing page and game use separate Vite entries so the intro never boots WebGL.

**Controls:** click LAUNCH (locks the mouse). Mouse steers (virtual joystick), `W`/`S` thrust/brake, `Shift` boost, `A`/`D` strafe, `Space`/`C` up/down, `Q`/`E` roll, `G` fan the wings + arm cannons / fold for cruise (faster boost), left click (or `X`) fire, right click (or `Z`) launch a missile at the locked rock (hold the reticle on a rock to lock), `V` camera, `M` mute, `Esc` releases the mouse.

Cannons overheat if you hold the trigger too long. Small rocks shatter after a few hits; the huge moon shards are indestructible.

### On Earth

At Idlewild, press **G** to lower the crew ramp and step outside. Watch the runway from the terminal side to see arrivals and departures. Walk to the hangar car, or cycle **U** to a city car on the map once you reach Manhattan. Stand by the driver's door and press **G** to get in. Stop before pressing **G** to get out.

To take a car with you, land on level, clear ground. Stand beside the striped freight lift under the forward hull and press **F** to lower it. Drive straight onto the stripes, brake, get out with **G** and step clear. Press **F** to clamp the wheels and stow the car. After landing, use **F** at the lift again to unload it. The crew ramp remains the way back to the cockpit.

In Times Square, step up to Len at the newsstand, Inez at the flower stall, or one of the walking regulars. Press **F** to talk and use the numbered replies. Mara serves espresso at Café Meridian.

### Fly between New York and Dubai

Choose **New York to Dubai** for a departure from Idlewild. The ship climbs under power, then a great-circle chart compresses the intercontinental leg into 13 seconds. Press **I** during cruise to skip to the approach. Leave the controls alone for an automatic touchdown, or press **P** to take over. In Earth free flight, **I** starts the trip in either direction. Press it again during climb to cancel. Unload any car and seal the freight lift before changing cities.

Choose **Explore Dubai** to start in the air across from Burj Khalifa. Press **P** at altitude to fly to Dubai International. At the pad, press **G**, follow the amber arrows east to the teal P1 bay and press **G** by the driver’s door. Drive south to the city exit. **U** cycles destinations, including the Frame, Burj Al Arab, Palm Jumeirah and the Marina. Follow the blue route to the nearest road access. **J** toggles the map.

Dubai is a compact procedural interpretation of the coast. Each city has its own streets, vehicles and collision surfaces. The game loads the Gulf scenery on demand. The two flight approaches use the same air and landing physics. The chart between them represents the long-haul journey.

### Fly the Black Hawk to Times Square

Choose **Times Square rooftop flight** on the main menu to start in the cockpit at Idlewild. In M‑11, you can also walk to the right cockpit door and press **G**. Hold **↑** to roll through the east hangar door. Stop on the open apron, press **R** and let the rotor spin up.

Follow the amber line on the map to the square **H**. Climb above the apron to the indicated cruise altitude (MSL). The display gives bearing, distance and a braking cue as you approach Manhattan. The map zooms in on final and shows the pad at scale for the last 35 m. Bring horizontal drift nearly to zero over the rooftop H, line up with the deck arrow, and descend. The AGL readout measures clearance directly below the wheels.

| Control | Helicopter action |
| --- | --- |
| Space / C | Climb or descend with hover assist, or adjust collective in manual mode |
| W / S, A / D, or mouse | Pitch and bank |
| Q / E | Yaw |
| T | Engage forward cruise. Tap T again or pull back with S to brake toward a hover |
| H | Toggle hover assist |
| V / Alt + mouse | Switch cameras / look around the cockpit |
| Hold click or X | Command the two side-door operators to alternate arcade pulses while airborne |
| Z | Launch an arcade missile. The instrument panel shows when the next one is ready |
| B | Cycle through the port door camera, starboard door camera and previous view |
| Y | Unload the six passengers after shutdown, or collect them near the helicopter before the rooftop walk |
| R, then G | Shut down on the pad, wait for the rotor and step out |

A fresh procedural building takes three missile hits to bring down. The first scorches the façade, the second drops the upper floors, and the third leaves a rubble pile. The two operators stay aboard when the six passengers disembark.

In New York, falling floors and debris change the sun shadows, the reflected waterfront skyline and nearby window reflections. The renderer updates affected strips of the sun map and columns of the water reflection. High-detail glass tracks the three closest damaged sites with simplified silhouettes.

On the roof, face a passenger and press **E** to talk. Use **1** or **2** to ask a question and **E** to say goodbye. Walk toward the exterior lift to bring the group with you. Wait for everyone to board, then press **F** inside. On Seventh Avenue the six head for different stops around the plaza. Find them again on the map and try **3** for a follow-up. You can call the lift for the return trip.

In the Lazarus, use **Q/E** to bank through atmospheric turns. In **Free Flight**, approach Earth or climb back out of its atmosphere. When **Circularize Earth orbit** appears, press **O** to perform the insertion burn. The ship then coasts under gravity. **W/S** changes the orbit, **B** starts a deorbit burn, and **O** returns to flight assist. Orbital distances and speeds follow the game's scaled globe.

### Docking and landing (M-05, M-06): the Ranger

Two missions put you in the **Ranger**, a small arrowhead lander, with **true Newtonian physics**: no drag. Nothing slows you down except your own jets.

- **M-05 "No Time for Caution".** The Endurance hub is spinning at 24°/s and its orbit is decaying. Reach the approach corridor, line up on the spin axis, then dial your roll rate to match the station's. Once matched, the station appears to stop turning in your view. Close in at a walking pace and touch.
  - Capture needs all of: under 0.9 m/s, within 1.2 m of the axis, within 3° of nose alignment, spin matched within 3°/s, and latches clocked within 8°.
  - Then press `Z` (or hold `Q`/`E`) to de-spin the whole stack.
- **M-06 "Touchdown".** Descend to a pad on the far side under 2.4 m/s² of gravity. You need the gear down, under 2 m/s, and less than 10° of tilt.

**Ranger controls:**

| Key | Action |
| --- | --- |
| Mouse | Pitch and yaw rate |
| `Q`/`E` | Dial a held roll rate |
| `Z` | Zero the roll rate |
| `W`/`S`, `A`/`D`, `Space`/`C` | Translate on 6 axes |
| `Shift`+`W` | Main engine |
| `B` | Brake to the target's velocity |
| `P` | Fine control (25 %) |
| `T` | SAS mode: RATE or FREE |
| `G` | Landing gear |
| `V` | Cameras, including the docking camera on the probe |

The HUD shows range, closing rate, off-axis distance, nose angle, spin Δ, and clocking. Each reads orange until it is in tolerance. The centre scope plots your probe against the port.

---

## Why this stack

| Option | Verdict |
| --- | --- |
| **Three.js + TypeScript + Vite** ✅ | Thin WebGL renderer, huge ecosystem, ~150 KB gz. You control every shader. Best fit for one rich hero scene. |
| Babylon.js | Excellent, more "engine" (physics, GUI, inspector built in), but heavier and more opinionated. Good choice if the game grows into many levels/UI. |
| PlayCanvas | Great editor-first engine; the cloud editor is the main draw. Less natural for a code-first project. |
| React Three Fiber | Three.js inside React. Lovely for UI-heavy 3D sites; adds React overhead/concepts a game loop doesn't need. |
| Unity / Godot web export | Real game engines, but ship 10–40 MB WASM runtimes, slow first load, weaker mobile web support. |
| Bevy (Rust → WASM) | Fun and fast, but young ecosystem and long compile times for iteration. |

Supporting libraries: [`postprocessing`](https://github.com/pmndrs/postprocessing) (bloom, god rays, tone mapping merged into one pass). No physics engine is needed: collisions are analytic spheres + the moon's height function. Add [Rapier](https://rapier.rs) (WASM physics) if you ever need tumbling rigid bodies.

The space side is code only: the moon, Earth, stars, ship and sounds are all generated at startup. The big, slow jobs are done ahead and shipped as files (about 28 MB in `public/`, each loaded only when you go there):

| Files | Made by | Why |
| --- | --- | --- |
| `public/earth/land.bin`, `car.bin` | `node scripts/build-earth.mjs` | The terrain solve and the car's mesh. Loading New York fell from 55–59 s to 12 s. If a file is missing, the game computes it instead. `npm run build` stops if they are out of date |
| `public/station/*` | `scripts/station/build.mjs` (needs Blender) | The station's modules with baked light |
| `public/hands.*`, `public/person.bin` | `scripts/hands-build.mjs`, `scripts/build-person.mjs` | The astronaut's hands and the pilot |

No downloaded models or textures: every one of these comes from a script in this repo.

## How it's built (read the files in this order)

| File | What you'll learn |
| --- | --- |
| `src/main.ts` | Renderer setup, the **game loop** (`requestAnimationFrame` → update → render), clamped delta-time |
| `src/config.ts` | World scale: relative sizes matter more than real ones |
| `src/engine/noise.ts` | Seeded RNG + **simplex noise / fBm**: the backbone of procedural generation |
| `src/world/moon.ts` | A planet as a **height function**: used to build the mesh *and* for collision |
| `src/world/rockTexture.ts` | A tileable rock texture **baked once on the GPU** (fBm, ridged noise, open-ended Voronoi cracks): slope, height and albedo in one RGBA image |
| `src/world/rockMaterial.ts` | **Triplanar** rock with whiteout normal blending, a distance-adaptive scale ladder (detail at 2 m and at 2 km), **parallax occlusion** up close, and lava glow; planes that carry no weight are skipped |
| `src/world/debris.ts` | Slicing noisy spheres with planes to make fracture shards; **GPU instancing** for 1,300 rocks in 5 draw calls |
| `src/world/earth.ts` | A whole planet in a fragment shader: oceans, clouds, city lights, atmosphere ray math |
| `src/world/sky.ts` | Skybox that follows the camera (infinitely far away), star points, sun; the fBm nebula is **baked once into a cube map** instead of recomputed per pixel per frame |
| `src/ship/shipModel.ts` | Modelling from primitives (extruded outlines, cylinders, tori), canvas textures, exhaust shader; ~150 small parts baked into a few merged meshes (`Kit`) |
| `src/ship/flight.ts` | Arcade-Newtonian flight model, **quaternions** (no gimbal lock), frame-rate-independent smoothing; collisions push the ship out, take energy-based damage and spin it from off-centre hits |
| `src/render/raytrace.ts` | **Analytic ray-traced soft shadows**: one ray per pixel toward the sun vs sphere proxies, patched into three's light loop |
| `src/render/reflections.ts` | Live cube-map reflections: one face per frame, and the PMREM pre-filter spread one mip level per frame |
| `src/render/adaptive.ts` | Adaptive resolution with hysteresis: lowers the pixel ratio only when frames are really being dropped, and never on the Earth |
| `src/ship/exhaust.ts` | **Ray-marched volumetric exhaust** with shock diamonds |
| `src/ship/hullMaterial.ts` | Weathered paint: canvas textures + procedural grime in object space |
| `src/game/*` | Missions as data: stages (gates, cores, marked rocks, core scan), runner state machine, saves |
| `src/ui/menus.ts` | Menu router: mission select, briefing, settings, pause, results |
| `src/ship/tilt.ts` | Damped springs for cosmetic banking/pitching: why springs feel heavier than lerps |
| `src/ship/weapons.ts` | Projectile pooling, **segment-vs-sphere** hit tests (no tunnelling at 2.4 km/s), heat/overheat |
| `src/fx/impacts.ts` | Pooled sparks and flashes; zero allocations while firing |
| `src/ship/missiles.ts` | Six missiles: drop, ignition, turn-rate-limited pursuit, a seeker with lock hysteresis and line-of-sight, proximity fuse, blast damage |
| `src/fx/particles.ts` | Instanced billboard smoke and fire in one draw call each: sun-lit puffs, black-body fire, near-camera culling |
| `src/fx/explosions.ts` | Explosions as layers (flash, shock ring, fireball, embers, billowing smoke), missile trails, dust |
| `src/fx/chips.ts` | Flying fragments: rock chips and torn hull panels, instanced and tumbling |
| `src/fx/hullDamage.ts` | Persistent scorch marks on the Lazarus: impact points snapped onto the hull by raycast, painted by the hull shader, glowing hot then cooling |
| `src/render/layers.ts` | Render layers: effects are seen by the player but not by the reflection probe (a nearby smoke puff would wash the hull out) |
| `src/ship/chaseCamera.ts` | Spring camera, FOV kick, screen shake |
| `src/fx/spaceDust.ts` | Wrapping particles that make speed visible |
| `src/fx/post.ts` | HDR rendering, bloom, god rays (skipped while the sun is off-screen), AgX tone mapping |
| `src/audio/sound.ts` | Sound design, "heard through the hull": one game snapshot per frame in, edge-detected events (gear locked, guns overheated) out. No audio files |
| `src/audio/mixer.ts` | The mixing desk: buses, a procedural hull reverb, side-chain ducking, a pause "muffle" and a master limiter |
| `src/audio/synth.ts` | The synth kit: cached noise colours, envelopes, **modal synthesis** of struck metal (inharmonic partials = "metal") |
| `src/audio/engines.ts` | Engine voices: layered Lazarus roar and whine; Ranger RCS that puffs on each jet onset, panned by side |
| `src/audio/score.ts` | An original procedural organ score whose intensity follows the mission; cockpit ambience and stick-slip creaks |
| `src/dev/audioCheck.ts` | Dev only (`?audiocheck`): renders every sound offline through the real mixer and reports peak/RMS/clipping plus spectrograms |
| `src/ship/rcsFlight.ts` | **6-DOF Newtonian RCS flight**: rate-command SAS, a held roll rate, a velocity-matching brake, propellant, gravity |
| `src/world/station.ts` | The Endurance hub: instanced trusses and ring segments, plus spin, nutation and drift as one rigid body, and the port pose |
| `src/game/docking.ts` | Docking in the port's rotating frame: lateral offset, spin match, clocking (4-fold symmetric), and capture into a rigid stack |
| `src/game/landing.ts` | Inverse-square gravity, gear-foot contact, touchdown and crash rules, and a pad levelled on uneven terrain |
| `src/ship/rangerModel.ts` | The Ranger: an extruded plan shape, a folded skirt, and RCS plumes chosen per nozzle from the commanded force and torque |
| `src/dev/autopilot.ts` | Dev only (`?mission=m5&autopilot&warp=4`): flies both missions with the player's controls, to prove they can be completed |

Performance (v0.6). The game is GPU-bound: the CPU spends under 1 ms per frame. Dev tools, all behind `?bench`: `__bench(n)` times n frames (GPU included), `__ablate(name, on)` switches one cost off, and `__compare(apply, revert)` diffs the same frame before and after a change. On a Retina (2×) screen, frames went from 35–40 ms to 12–20 ms with no visible change, mostly by deleting invisible work (a static nebula recomputed every frame, god rays rendering a black mask). Shaders compile in parallel before a mission's first frame (`compileAsync`), so launches don't stutter.

Two lessons from building it:
- **`pow(x, y)` with a negative `x` is undefined in GLSL** and returns NaN. In an HDR pipeline, bloom blurs one NaN pixel across the entire screen, so the frame goes black. Square by hand (`x * x`) or `clamp` the base first.
- **Measure relative velocity where it matters.** On a spinning station, a point co-rotating at your position moves at ω·r. Docking must measure against the port itself, which sits on the axis and only drifts and wobbles. The first version used the wrong point and reported 60 m/s of phantom sideways speed when the craft was 140 m off-axis.
- **The Earth is a second world** (`src/earth/`): its own scene in metres, built in slices while you're still in space and swapped in behind the plasma of entry. Each part (terrain, city, light, clouds, water, nature, flight, HUD) is a module with notes in `docs/earth/`. `earth-lab.html` shows it alone; `scripts/earth-bench.mjs` says what each part costs; `scripts/test-earth.mjs` flies the whole trip, up to driving into Times Square.
- **The station's inside** (`src/station/`) is a third place: rooms are loaded one by one, and only what the hatches let you see is drawn. You move hand over hand, and hands grip real handrails, switches and loose things. Notes in `docs/station/`; `scripts/test-station.mjs` plays M-09, `scripts/hands-test.mjs` checks every grip, `scripts/bench-station.mjs` times it.
- **Depth precision**: with near = 1 and far = 450 km, two surfaces 90 m apart at Earth's distance will z-fight. That's why Earth's clouds are in the same shader as the ground rather than on a second sphere.

## Deploying on Cloudflare

This is a static site, so it deploys as an **assets-only Worker** (Cloudflare's current recommended way to host static sites; Pages is folded into Workers):

```bash
npx cf auth login      # once, opens the browser
npm run deploy         # vite build && cf deploy ./dist
```

`cloudflare.config.ts` names the Worker. `public/_headers` makes hashed assets cache forever. It's served at **https://space.ihusam.tech** (the `domains` field in `cloudflare.config.ts`; Cloudflare creates the DNS record and TLS certificate on deploy).

### Do we need other infrastructure?

**Not for the current game.** It's single-player and fully client-side, and the free plan covers it. Add infra only when a feature needs it:

| Feature | Cloudflare product |
| --- | --- |
| Large assets later (GLTF ships, 4K textures, music > 25 MiB/file) | **R2** (object storage, no egress fees) |
| Leaderboards / save progress | **D1** (SQLite) or **KV** + a small Worker API in the same project |
| Real-time multiplayer (see other ships) | **Durable Objects** with WebSockets, one object per match/room |
| Accounts | Any OAuth provider, verified in a Worker |
| Bot protection on score submits | **Turnstile** |
