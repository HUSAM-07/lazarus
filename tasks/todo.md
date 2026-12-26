# Lazarus (formerly Saad in Space) — task log

## v0.1 (2026-12-18)
- [x] Research engines/libraries → Three.js + TS + Vite + pmndrs/postprocessing
- [x] Procedural broken moon (height function, craters, molten blast crater, glowing cracks)
- [x] Debris field: 34 sliced mega-shards + 1,300 instanced rocks, slow orbit
- [x] Procedural Earth (oceans, clouds, city lights, atmosphere), sky, sun + god rays
- [x] Procedural ship modelled on concept art; exhaust plumes, nav lights
- [x] Flight model, chase camera (3 views), space dust, HUD, engine audio
- [x] Collisions with moon surface, shards, Earth
- [x] Cloudflare assets-only Worker config (`cf deploy ./dist` dry-run passes)

## Review
- Verified: renders at 1280×720 (spawn, close-up, title); flight physics and moon collision checked numerically; production build 176 KB gz.
- Bugs found and fixed: two GLSL `pow(negative)` NaNs that blacked out the HDR frame via bloom.

## v0.2 (2026-12-18): tilt + weapons
- [x] Spring-damped visual tilt: bank into turns/strafes (capped ~30°), nose pitch on climb/brake
- [x] Engine pods gimbal (thrust vectoring) with stick, lift, strafe, roll
- [x] Twin plasma cannons that rise out of the hull (G), telescoping barrels, recoil, muzzle flash
- [x] Bolts: instanced, 2.4 km/s, segment-vs-sphere hits on moon + debris; small rocks destructible
- [x] Impacts: sparks, flash, dynamic light; heat/overheat; HUD weapons panel, aim reticle, hit marker
- [x] Verified: rock destroyed after 3 hits (29 frames); screenshots of bank + firing

## v0.3 (2026-12-18): concept-art ship, missions, PP Frama UI, ray-traced lighting
- [x] Ship rebuilt from the new concept: faceted white fuselage + dark canopy, twin rear engines,
      4 fan wings with dark inset panels, nose cannon(s), blue exhaust. Wings fold (cruise) / fan (combat) on G
- [x] Hull shading: weathered white paint (procedural grime/streaks), panel-line + wing textures, clearcoat
- [x] Live reflections: cube camera at the ship, one face per frame, PMREM-filtered → hull + canopy
- [x] Ray-traced soft shadows: analytic sphere occluders (moon, mega-shards, ship) in every lit shader
- [x] Ray-marched volumetric exhaust with shock diamonds
- [x] Missions: gate course, data-core salvage, marked-rock clearance, crater core scan → escape gates
      Hull integrity + failure, par times → stars, progress/unlocks/settings saved in localStorage
- [x] UI in PP Frama (self-hosted woff2): main menu, mission select, briefing, objective HUD,
      waypoint + off-screen arrow, target brackets, toasts, pause menu, settings, results
- [x] Verify: tsc, build, screenshots vs concept, scripted mission run-throughs

### Review (v0.3)
- Verified in the browser: all 4 missions complete end to end (scripted), results + stars + save; gate missed outside the ring doesn't count; hull breach → "Mission failed".
- Ray-traced shadows measured: night-side frame brightness 14.9 (on) vs 28.9 (off) — rocks behind the moon are now correctly eclipsed.
- Production build 194 KB gz JS + 7 woff2 fonts (~280 KB). No console errors.
- Licence note: PP Frama is under the Pangram Pangram EULA; public web use may need their web licence.

## v0.4 (2026-12-18): docking + landing ("No Time for Caution")
Reference: Interstellar docking scene (YouTube v2H1s9gj5DA, 4:13–5:07): Endurance spinning out of control,
the Ranger matches its spin, lowers onto the faceted hub port, latches engage, then the stack is de-spun.
Ship concept: arrowhead lander with twin dorsal engine pods (image 4). Station: spine + big habitat ring,
spokes, solar arrays, tank cluster, lattice cage (image 5).

- [x] Physics: `RcsFlight` — true Newtonian 6-DOF (no drag), RCS translation, main engine, rate-command
      SAS with a held roll rate ("dial in the spin"), FREE mode, precision mode, relative-velocity brake,
      propellant, optional inverse-square moon gravity, sphere collisions
- [x] Station: procedural Endurance-style hub (spine, ring, spokes, panels, tanks, cage, faceted port),
      spin + nutation + orbital decay, port pose, guidance lights, capture latches
- [x] Ranger: arrowhead lander from the concept (delta body, folded wing edges, twin pods, yellow trim,
      "96" markings, orange exhaust, docking collar, landing gear, RCS jets)
- [x] Missions: M-05 "No Time for Caution" (rendezvous → align + spin-match → dock → de-spin the stack,
      before the hub's orbit decays); M-06 "Touchdown" (powered descent to a lunar pad, soft landing)
- [x] Controls: vehicle per mission; T SAS mode, P precision, B brake, G gear, V incl. docking camera
- [x] HUD: docking display (range, closing rate, lateral offset, angle, spin Δ, clocking, capture lights),
      landing display (alt, v/s, h/s, tilt, gear, fuel), target-relative velocity markers
- [x] FX/audio: RCS puffs + hiss, capture clunk + latch animation, contact sparks, landing dust
- [x] Verify: scripted autopilot completes both missions; screenshots; build

### Review (2026-12-19)
- Both missions are completed end to end by the dev autopilot through the real physics and player controls (headless Chrome, `?autopilot&warp=4`):
  - M-05 finishes in 233 s. Corridor at 53 s, spin matched at 75 s, capture at 192 s (0.42 m/s, 0.16 m off-axis, 0° clocking), stack de-spun at 233 s. Hull 100 %, 94 % RCS left.
  - M-06 finishes in 158 s. Touchdown at 1.06 m/s and 0.3° tilt on the pad. Hull 100 %.
- Bugs found and fixed during verification:
  - Relative velocity was measured at a co-rotating point (phantom ω·r). It is now measured at the on-axis port by finite difference.
  - The nutation was too large: the port swung in a 2.5 m circle at 0.7 m/s. Reduced to a 0.85 m circle.
  - The pad deck material was wrapped with the ray-traced-shadow patch twice, so the deck did not render.
  - The landing chase camera faced the horizon, so the pad was never visible. Added a lander camera set (high chase, wide, belly camera).
- Regression: M-01 still flies the Lazarus. No console errors. `tsc` and `npm run build` are clean, and the autopilot is excluded from the production bundle.
- Follow-ups: tune par times with human play; landing has no terrain-slope check off the pad; the station collision proxies are spheres (good enough for the ring and spine, loose around the solar arrays).

## Next ideas
- [ ] Mobile/touch controls (virtual sticks)
- [ ] Objectives: checkpoint rings through the debris, timer, leaderboard (D1)
- [ ] Code-split three.js chunk; LOD for the moon mesh on low-end GPUs
- [ ] Real GLTF ship model (hosted on R2) when art is ready

## v0.5 (2026-12-19): sound design
Concept: **"Heard through the hull."** Space is silent, so everything you hear is either conducted
through the ship's frame (engines, jets, clangs: low-passed, resonant, with a short metal-room reverb)
or produced by the cockpit itself (air recycler, telemetry, alarms). Distant events are muffled and
panned. A slow, original organ-like score swells with the mission's tension.

- [ ] Mixer: buses (engine, sfx, ui, ambience, music), hull reverb send (procedural impulse response),
      master limiter, ducking under big hits, "muffle" lowpass when paused / in menus, suspend when tab hidden
- [ ] Shared synth kit: cached white/pink/brown noise, envelopes, modal metal (inharmonic partials), panning
      and distance from the camera
- [ ] Lazarus engine: sub rumble + thrust roar + turbine whine + boost afterburner crackle
- [ ] Ranger: main engine, hover jets, RCS that puffs on each jet onset and pans left/right by cluster
- [ ] Weapons: layered shot (click + sweep + thump), deploy servo, overheat alarm and vent hiss, cool-ready ping
- [ ] Impacts: modal hull clang scaled by strength; rock explosions panned and muffled by distance; near-miss whoosh
- [ ] Docking: range pings (rate rises as you close, pitch says in/out of tolerance), contact clang,
      capture clunk + 4 panned latches + hydraulic hiss, stack groan while de-spinning, orbit-decay klaxon
- [ ] Landing: gear servo + lock thunk, regolith hiss near the ground, touchdown thud + strut creak
- [ ] Ambience: cockpit room tone, telemetry blips, random hull creaks
- [ ] Score: procedural organ pad (original progression), intensity follows the mission state; stingers
- [ ] UI: hover ticks, clicks, back, launch swell
- [ ] Settings: Master / Effects / Music sliders (saved)
- [ ] Verify: offline-render every sound in headless Chrome → peak/RMS table + spectrograms; live meter during
      both autopilot missions (no clipping, no silence, no NaN); tsc + build

## v0.6 (2026-12-19): performance ("fastest app on the planet, best graphics")
Rule: no visual downgrade. Every change is measured with `?bench` (`__bench`: n frames back to back, GPU
included via a blocking readPixels) and checked with `__compare` (same frame rendered A/B, pixel diff).

Baseline (headless Chrome, Apple GPU, 1440×900): CPU < 1 ms/frame everywhere. GPU-bound.
1× DPR 11–15 ms; **2× DPR (Retina) 35–40 ms ≈ 25 fps**. Ablation at 2×: sky nebula 17–23 ms (!),
god rays ~7, MSAA 4–8, bloom 2–6, RT shadows ~2, everything else noise.

- [x] Bake the procedural nebula into a 1024² sRGB cube map once (pixel diff ≤ 3/255) → 2×: 16–22 ms
- [x] God rays: skip the whole effect while the sun is outside the view frustum (its light mask is black
      there, so the output is provably zero; `skipVsFull` diff = 0). ~11 ms saved at 2× in normal views.
      Sun-in-view A/B: half resolution and 60 samples kept (lower settings changed up to 60% of pixels).
- [x] MSAA: kept 4× (2× changed thin edges on up to 1.3% of pixels, max 245/255).
- [x] Reflections: PMREM pre-filter amortised one mip level per frame (was ~7 ms in one frame every 6th
      frame → a 10 Hz judder at 2×). Converges to the identical texture (diff 0). p95 fell 14 → 8 ms at 1×.
- [x] Shader warm-up: `compileAsync` against the composer's HDR buffer at boot and on every mission launch
      (the loop holds the last frame meanwhile, ≤ 1.5 s); prod skips `checkShaderErrors`. Launch hitches:
      m2 122 ms → none, m5 3 hitches (77–120 ms) → one 81 ms. One ~125 ms first-frame hitch at boot remains.
- [~] Static matrices / per-frame allocations: skipped on purpose. CPU (sim + shadows + HUD) is 0.2–0.5 ms
      per frame, so there was nothing to win; the GPU was the whole cost.
- [x] Adaptive resolution (`src/render/adaptive.ts`): only when > 25% of frames in 2 consecutive seconds
      take > 25 ms; steps of 0.25×, floor 0.6× of max, back up after 4 clean s (doubling if undone).
      Does nothing on a machine that holds frame rate. Disabled under `?bench`.
- [x] Loading: three + postprocessing in a `vendor` chunk (667 kB → game code alone is 158 kB, so a game
      update re-downloads 54 kB gzipped, not 217); `/fonts/*` cached 30 days + stale-while-revalidate.
- [x] Verify: tsc + build clean, dev hooks absent from dist, prod build loads with 0 console errors,
      M-05 and M-06 autopilot complete (hull 100%), before/after screenshots match.

### Review (v0.6)
Frame time, median / p95 ms (`__bench`, 240 frames, GPU included, headless Chrome on Apple GPU, 1440×900):

| Scene | 1× before | 1× after | 2× (Retina) before | 2× after |
|---|---|---|---|---|
| Menu | 11.5 / 19.4 | 5.4 / 6.8 | 38.4 / 45.7 | 12.3 / 13.9 |
| M-01 Lazarus | 15.0 / 21.9 | 9.5 / 14.3 | 40.5 / 47.8 | 19.3 / 23.7 |
| M-05 Station | 12.8 / 19.3 | 6.5 / 11.3 | 39.1 / 46.2 | 15.0 / 17.6 |
| M-06 Landing | 12.8 / 19.5 | 8.3 / 15.4 | 35.3 / 41.9 | 19.6 / 21.3 |

The bench serialises CPU and GPU with a readPixels per frame, so real (pipelined) frames are faster still.
Lesson: measure before optimising. The two biggest costs (a sky shader re-computing a static nebula,
god rays rendering an all-black mask) were invisible work, so removing them cost zero pixels. The usual
suspects (draw calls, CPU, allocations) were already under 1 ms.


## v0.7 (2026-12-19): missiles, rock detail, collision physics, ship detail
- [x] New logo, favicon, apple-touch-icon, OG image; deployed and verified first
- [x] Missions panel: inconsistent card fixed
- [x] Missiles: six on swing pylons, right click / Z; seeker lock (5° cone, 8° hold, 0.5 s), line-of-sight test, smoke trail, blast with flash, shock ring, fireball, embers and smoke; 14 s reload; HUD pips and lock diamond; sound
- [x] Rock and moon surface: GPU-baked rock texture, triplanar with whiteout blending, scale ladder, parallax occlusion within 170 m
- [x] Collisions: energy-based damage, angular kick from off-centre hits (decays over ~1 s), rock chips, dust, torn hull panels, rammed small rocks break
- [x] Persistent hull scorch marks (8 slots), snapped onto the hull by raycast; hot glow cools over seconds
- [x] Effects moved to a render layer the reflection probe skips (fixed the ship washing out white after impacts)
- [x] Ship detail: neck conduits, sensor dish, comms masts with red beacons, RCS quads, engine heat-sink fins, wing rails, flap hinges, actuators, tip fins, hatches; greebles merged into kits (fewer draw calls)
- [x] Rock shader skips zero-weight planes and rungs (textureGrad with precomputed gradients)

### Review (v0.7)
- M-05 (dock) and M-06 (land) autopilot runs: both complete, hull 100%.
- Six-missile salvo at 1×: median 16.7 ms, same as idle; blast frame 33–37 ms (one frame). No new shader compiles at the first blast.
- Same-machine A/B against v0.6 (committed tree served side by side): M-01 16.4 ms vs 16.4 ms (`__bench`, 1×).
  The v0.6 table above was recorded under different GPU conditions, so compare only side-by-side runs.
- Lesson: a regression table needs a same-session baseline. Re-running v0.6 from a worktree turned an apparent 2× slowdown into no change.
- Lesson: anything big and close to a reflection probe (smoke) poisons every reflective surface; keep transient effects out of the probe.

## v0.8 (2026-12-19): turrets, landing gear, EVA astronaut, lunar base, Harbor station docking

Request: nimble/impactful guns; missile bay doors that open; bigger, more detailed ship
with visible ventral guns, a new dorsal turret, a pilot in the cockpit and separately
engageable gun groups; landing legs and a lunar landing pad mission; an astronaut who
gets out, walks and jumps in real lunar gravity, plants a flag and boards again
(context key hints, "G to board" near the hatch); an ISS-like station in free flight
with a real docking procedure (hard) and an opt-in docking autopilot.

- [ ] Research brief (subagent): lunar gait numbers, suit anatomy (A7L / AxEMU),
      flag, ISS approach ellipsoid / KOS / corridor / range-rate rules, glideslope
      autopilot law, LM touchdown limits, gunfire sound layering
- [ ] Guns: layered "nimble" cannon voice (crack + body + sub + tail, pitch jitter),
      turret voice, bigger muzzle flash + tracer, hit flash, recoil micro-shake
- [ ] Ship ×1.2: dorsal + ventral twin turrets (independent aim), weapon groups
      1 nose / 2 turrets / 3 linked; turrets track the seeker lock or the reticle
- [ ] Missile cells with clamshell bay doors: open → eject → close; reload into the cell
- [x] Landing gear (4 legs, bay doors, oleo struts, levelling feet) on L; boarding ramp
- [ ] Cockpit: see-through canopy, seat, lit consoles, seated pilot (same suit model)
- [x] Lazarus landing mode: gear down = real lunar gravity (1.62), precision thrust,
      touchdown judged on the feet (generalised LandingSim), lift-off again
- [x] Lunar base: large pad, lights, beacon, flag site, crates/mast for scale
- [x] Astronaut: articulated suit model, character controller on the sphere
      (terrain + deck + ramp), friction-limited acceleration, walk/lope/jump gaits,
      procedural animation, ballistic dust, footprints, flag planting, board/exit
- [x] EVA camera (mouse orbit, local-vertical up) + EVA HUD (suit telemetry, hints,
      proximity prompts) + context key-hint panel for every mode
- [x] Harbor station (ISS-like, ×3 scale): truss, arrays tracking the sun, modules,
      radiators, arm, docking port with centreline target and approach lights
- [x] Docking procedure: clearance (K) in the approach ellipsoid, hold points,
      corridor cone, KOS, range-rate limits, capture/latch, undock; precision RCS mode
- [x] Docking autopilot (opt-in, P): attitude alignment + glideslope PD; any stick input
      disengages
- [x] Missions M-07 (land, EVA, plant flag, board) and M-08 (dock with Harbor);
      free flight has both the base and the station
- [ ] Sounds: suit breathing, footfalls through the boots, Quindar beeps on comms,
      gear servo/locks, bay doors, docking latches
- [ ] Verify: tsc, screenshots of each feature, scripted EVA + landing + docking runs,
      bench vs v0.7, deploy

### Review: Harbor and docking (2026-12-19)

Finished by the hand-off session: station in the world, the docking procedure, the autopilot, M-08.

- `src/game/harborDock.ts` (new): `HarborDock` is the procedure. It covers the clearance request (K) inside the approach ellipsoid,
  Hold A at 250 m, then GO, the keep-out sphere, the 10° corridor and the range-rate rule (≤ 2 %/s, floor 0.3 m/s).
  It then handles Hold B at 30 m and GO, and IDSS-style contact limits (0.02–0.35 m/s, 0.5 m, 4°, roll 5°, rates 0.6°/s).
  After capture come soft capture, a 4 s ring pull-in and hard dock; K undocks.
  Breaking a rule for 2 s waves you off back to Hold A. Hull collisions are tested against the station's capsules in any flight mode.
- `DockAutopilot` (P while docking) holds attitude with a quaternion-error P law on the SAS rate loop. Far out, it flies to Hold A
  on a √(2ad) profile, detouring round the keep-out sphere. On the axis, it runs a velocity loop per port axis, closing at 80 % of the
  range-rate rule, and only while lined up. Any stick or key input hands control back.
- `RcsFlight.auto` takes analog jet commands, so the computer feathers the jets instead of chattering. `precisionKey` frees up P.
- Harbor won't clear a ship faster than 20 m/s. Found by the first scripted run: it arrived at 104 m/s, got cleared,
  and hit the station at 52 m/s because RCS can't stop that in the space available.
- Model bug fixed: both pressurised adapters (PMA-1 and PMA-2) were rotated twice (`lathe()` already runs along +Z) and pointed
  straight down, leaving the docking port floating about 10 m off the station.
- HUD: in Harbor mode the dock panel shows Rates and Roll in place of Spin Δ and Clocking, plus a procedure line (Hold A / GO / wave off).
  The flight-computer tag reads Auto P. The context legend and prompts cover call Harbor, autopilot and undock.

Verification
- M-08 scripted with the in-game autopilot: the script presses only W, S, K and P. It hard-docks at 422 s game time, with no wave-offs,
  hull 100 % and 3.5 % RCS used. Contact was at 0.08 m/s, 0.00 m off axis, 0.0°. Run twice, same result.
- 17/17 scenario tests: clearance refused above 20 m/s; clearance granted and docking mode on; keep-out entry without a GO waves off;
  re-cleared at Hold A; GO for approach after the hold; closing too fast waves off; leaving the corridor waves off; contact without
  a GO bounces; GO for capture; 0.8 m/s contact bounces; 1.2 m off-axis contact bounces; a good contact captures and hard-docks;
  the full procedure works in free flight; K undocks; clear of Harbor returns to flight assist; ramming the truss crashes.
- Regressions: M-05 (Ranger docking) completes in 233.6 s and M-06 in 158 s, the same as before. M-07, M-01 and free flight run with no errors.
- `tsc` clean. Production build: 278 kB app + 675 kB vendor (95 + 166 kB gzip), with no dev tools in the bundle.
- Known: entering docking mode costs one ~70 ms frame (CPU/layout, not shaders; the program count doesn't change).
- Not verified by this session: the other v0.8 items above (guns, turrets, bay doors, gear, cockpit, landing mode,
  lunar base, EVA, suit sounds) beyond a no-error smoke run of M-07. The scripted EVA/landing runs and the bench against v0.7 are still to do.

### Follow-up verification (2026-12-19, on 5aad1ea)

- M-07 scripted landing + EVA (`?mission=m7&warp=4`): lands on the pad, climbs out, lopes 92 m,
  plants the flag, walks back, boards at the ramp, mission complete. Same result as before the commit.
- Bench, v0.7 (7e586bd) vs v0.8 (5aad1ea), both dev builds, 1440×900 @1x, three alternating rounds.
  Median frame total in ms, with the per-round medians:

  | Scene | v0.7 | v0.8 | Draw calls 0.7 → 0.8 | Programs |
  |---|---|---|---|---|
  | menu | 20.1 (16.6–23.2) | 24.3 (14.3–25.7) | 127 → 237–349 | 72 → 133 |
  | m1-lazarus | 26.2 (22.3–26.5) | 23.7 (17.5–32.9) | 160 → 275 | 88 → 160 |
  | m5-station | 21.3 (16.5–22.4) | 17.8 (16.7–27.0) | 141–195 → 187–226 | 112 → 182 |
  | m6-landing | 24.5 (18.6–26.9) | 19.8 (16.7–29.6) | 103–130 → 190–288 | 91 → 158 |

  Run-to-run noise on this machine (±40 %) is bigger than any v0.7/v0.8 difference, so there is no
  measurable frame-time regression. The structural cost is real, though: about 2× draw calls and 1.8× shader
  programs, from the turrets, pilot, gear, bay doors and lunar base. Merging the static ship kit into fewer
  meshes is the first lever if a slower GPU struggles.

### Follow-up: wing collisions and autopilot scoring (2026-12-19)
- The hull collision proxies gain a sphere on each wing (±17 m, r 8, reaching the 25 m half-span). Before, a wing could slice through the truss or the arrays unnoticed.
  Test: with the ship rolled 90° and only its wing in the truss, `collide()` pushes it out 1.0 m and reflects −3 m/s to +1.2 m/s. The same spot flown level leaves it untouched.
- M-08 completed with any autopilot use since launch scores 1 star, and the results screen says why. Only a mission launch clears the flag, so aborting and re-requesting doesn't reset it.
- Re-verified: the autopilot M-08 still docks (contact 0.08 m/s, on axis, hull 100 %) and shows 1 star. 17/17 scenarios pass, at the suite's calibrated warp 4; at warp 8 the 40 m/s placement decays below 20 m/s before K lands.

### Review: EVA and landing verification (2026-12-19)

Scripted runs drive the game with the player's own keys (headless Chrome over CDP). Scripts live in the session scratchpad: `eva/m7run.mjs`, `eva/evatests.mjs`, `eva/camtest.mjs`.
- M-07 end to end: land on the pad, climb out, lope 93 m to the site, plant, jump, walk back, board. Complete in 3:47–3:55 (3 stars), hull 100 %, no console errors (3 runs).
  The touchdown came at 1.0 m/s, 0.0°, 0.2 m from the pad centre. The standing jump went 0.48 m high with 1.55 s in the air (Apollo figures: 0.5 m, 1.57 s), and lope strides float 0.75 s.
- 34/34 edge cases:
  - Landing mode engages with the gear down near the ground. Free fall matches 1.62·(R/r)², the inverse square on the 1.2 km Moon (1.50 m/s² at the deck).
  - Touchdown outcomes: 6 m/s collapses the gear; 32° tips over; 3.4 m/s and 2.5 m/s sideways bounce with damage. A gentle touchdown off the pad lands but doesn't advance M-07, and the status says to lift off. L is ignored while landed. Space lifts off.
  - On the pad: lands. G before 1 s is ignored. Egress lowers the ramp, climbs down and starts walking.
  - On foot: Space jumps without lifting the ship. F is refused on the deck and outside the ring. G does nothing far from the ship.
  - Gaits: walk 0.85 m/s, reached in 0.58 s; lope 2.0 m/s; stopping from a lope takes 1.85 s over 2.3 m. The landing legs block the astronaut.
  - Flag: the F prompt shows in the ring, three thuds plant it, and M-07 advances; a second F gets "One flag". G at the ramp boards and M-07 completes.
  - Free flight: land anywhere, climb out, plant anywhere off the deck. Relaunching mid-EVA puts everyone back aboard and removes the flag. After boarding, Space lifts off.
- Fixed: the EVA camera sat inside the hull for the first seconds of the climb-down (mirrored hull walls), then looked at the ramp's underside until about 8 s in.
  Now a fixed shot from beside the ramp's foot covers the scripted walk down and up. The orbit camera stays under the belly plating anywhere inside the hull's footprint.
  Hand-overs between the chase camera and the EVA camera are cuts, not glides through the ship. Camera-in-hull frames: 0 of 6,334 on foot, and 0 after boarding.
- Fixed: the flight computer showed "Gear G" on the Lazarus, where G is the guns; it now shows L (the Ranger keeps G).
- Design notes, not changed:
  - With the gear up the Lazarus stays in arcade flight, riding its 26 m collision sphere over the ground. You can't belly-land it, and the judge's gear-up crash only applies to the Ranger.
  - Objective and EVA toasts stack three deep at egress ("Boots on the regolith" plus "On the surface").

## Review: performance, hover hold, landing autopilot, crater base, 2× docking (2026-12-19)

- [x] **Idle ship drops.** Only RCS landing mode has gravity (inverse-square Moon); with no input the hover jets were off, so she fell. The flight computer now holds a hover in RATE mode whenever there's gravity and no up/down command (Space/C climb and descend, T for raw FREE physics). Verified: 621.8 → 621.9 m over 20 s idle.
- [x] **Too heavy on the MacBook.** Fill rate was the cost: on the 5K display the game drew 14.7 MP a frame with 4× MSAA. Now a 6 MP render budget (`render/resolution.ts`: the built-in Retina stays at full 2×, 5K renders ~1.25×), 2× MSAA at ≥ 1.5× ratio, god rays on a ~1 MP buffer, adaptive safety net at 45 fps (was 40), resize/quality aware. Bench (same run, old → new median ms) at 5K: menu 27.7→14.2, M-01 34→17.1, M-07 base 32.4→14.8, EVA 49.4→22.3, Harbor 30.1→14.2. Built-in Retina: within noise to ~10 % better.
- [x] **Landing autopilot** (`game/landingPilot.ts`, P on the Lazarus low over the Moon): great-circle transfer with terrain look-ahead, constant-decel braking, then P66-style vertical descent. Two runs (from spawn, and from 1.6 km away at 260 m): on the pad 0.0 m off centre, 0.70 m/s, 0.0°, 8–9 % RCS. Assisted M-07 scores one star, like M-08.
- [x] **Base in a crater**: 620 m rim to rim, rim ~58 m above the pad floor, walls < 20°. M-07 by hand still 3 stars (touchdown 0.55 m/s, 0.1 m); EVA/flag/board fine.
- [x] **Docking 2×**: range-rate rule 4 %/s (≥ 0.6 m/s), holds 1.5 s, faster autopilot profile, 2 s ring retraction. Autopilot dock 383 s → 199 s from clearance, no wave-offs, contact 0.14 m/s. Scenario suite 17/17 (two timing cases recalibrated to the faster rules). M-06 and other missions unaffected.

## v0.9 (2026-12-19): Harbor detail, first/third person, station interior + crew missions
Plan:
- [x] Harbor exterior: more modules, structure, docked vehicles, IDSS hard-dock latches (12 hooks animate
      at hard dock); pressurised hulls in their own group (hidden while you're inside); fine detail
      only drawn within ~900 m (distance LOD)
- [x] V = first ↔ third person everywhere (Lazarus cockpit, Ranger, moonwalk, station); N cycles
      third-person shots. Near plane drops only when the camera is in a cockpit / inside
- [x] Station interior at real ISS scale, in station space: PMA-2/IDA vestibule, Harmony, Columbus,
      Kibo, Destiny, Unity, Quest, Tranquility, Cupola, PMA-1, Zarya, Zvezda
  - built lazily (time-sliced, a few ms a frame) while the hatch procedure runs; never built if you
    never board; hidden entirely when you're outside
  - cell LOD: shells for every module, props/cables/labels only in your module and its neighbours
  - baked vertex lighting (unlit materials, no per-pixel lights); per-module light level from the
    power system, so a tripped breaker visibly darkens a module
- [x] Zero-g crew movement: push/glide with drag, collision against the module volumes, 1st/3rd person
- [x] Station systems sim: EPS (channels → RPCMs → loads), ECLSS (per-module pressure, ppO2, ppCO2,
      temperature), hatches between volumes, caution & warning
- [x] Interactions at physical panels (F), PCS laptop pages driven from the keyboard
- [x] M-09 crew mission: equalise + open hatch, restore Destiny power, scrub CO2, find and isolate a leak
      by closing hatches, photograph Earth from the Cupola, back to the ship
- [x] Verify: frame time inside vs outside, every stage completed by a scripted run, tsc + build

Added mid-way (user): lift-off from the pad, a nav map, an enterable lunar cabin, a more lifelike astronaut.
- [x] Lift-off: hold threshold 0.25 s, toast hint
- [x] Nav map (top right, Tab enlarges): orbit / surface / station deck-plan modes
- [x] Tranquility Base habitat interior, through an airlock cycle
- [x] Astronaut: references (Artemis AxEMU test photos); face, comm cap, raised visor, tan DCM, pockets; sprung secondary motion

### Review (2026-12-19)
- **Harbor exterior** (subagent): Zvezda/Progress/Poisk, Nauka + Prichal, Rassvet + Soyuz, Quest, Leonardo,
  BEAM, Kibo (JEM + EF + arm), Columbus payloads, Z1, PMA-3/IDA-3 + Crew Dragon, Cygnus, ELCs, MBS,
  Canadarm2, Dextre, iROSA. 22.7k → 69k triangles, 15 → ~22 draw calls. `hull` (pressurised shells) is hidden
  while aboard; `detail` only within 900 m (main.ts passes the camera); 12 IDSS hook pairs (one InstancedMesh)
  sweep closed at hard dock. Fixed in passing: radiator tilt sign, flared cones, aft strobe in Progress.
- **Interior**: 12 modules in station space, built in 4 ms slices during the 3.2 s hatch procedure, detail
  only in your module and its neighbours, baked vertex light (MeshBasic) dimmed by the power system.
- **M-09 Workday**: scripted run completes all 6 stages (RPCM re-trip on a short, CDRA bed fault and
  Vozdukh, Zvezda leak isolated by closing the Zvezda forward hatch, Cupola photo, egress). Offline sim:
  bed swap reaches < 4 mmHg in 66 s, ignoring it fails at 136 s; nominal CO₂ 1.26 mmHg, P steady.
- **Lunar habitat**: F at the outer door, 2.6 s airlock cycle, lunar-g walking on the deck with wall and
  furniture collision, F-to-use items (bunk tops up the suit; suit is on the umbilical inside), shoulder
  camera indoors, indoor exposure (bloom threshold 1.05, no god rays). Exit puts you back outside the door.
- **Astronaut**: visible face under a comm cap (visor raised to the brow), tan DCM like the AxEMU, thigh
  pockets. Physics: torso pitch/roll spring driven by horizontal acceleration (ω 7, ζ 0.42), landing
  compression spring into the knees, head turns toward the camera heading, arms lag the sway.
- **Bench**, 2880×1800 (DPR 2), median / p95 ms: menu 11.1/11.7, M-01 14.5/15.1, M-07 base 13.0/13.8,
  EVA 18.2/19.2, Harbor approach 11.3/12.3, **aboard Harbor 9.3/10.2 (85 calls)**, **habitat 12.9/13.9**.
  The new interiors are the cheapest scenes in the game.
- tsc clean.

## Land anywhere on the Moon, fine control, faster moonwalk (2026-12-19)
- [x] Fine control on the Lazarus (H; P stays the autopilot): 25 % jets, drift over the ground nulled
      when WASD is released, and Space / C ask for a vertical *speed*: C sinks at 12 % of the radar
      altitude per second (0.5–5 m/s), so holding C from 45 m lands at 0.5 m/s
- [x] Terrain patch (`world/terrainPatch.ts`): the Moon mesh has a vertex every ~14 m and differs from the
      physics height field by 0.26 m median / 1.2 m p90 / 9.9 m max. Near the ground (< 220 m, < 45 m/s)
      a 160 m disc at 2 m resolution is built in 2 ms slices (double-buffered), coloured by the same
      `moonVertex()`; the coarse Moon sinks 4 m inside it in its vertex shader (no discard: keeps the
      GPU's early depth rejection). Drawn surface vs physics under the feet: ≤ 0.04 m
- [x] Slope: best-fit plane through the ground under the four feet (diagonal cross product); ≤ 12° lands
      (the ship settles on the slope), 12–22° skids downhill with a "too steep" toast, > 22° tips over
- [x] Oleo reach: each leg extends up to 1.9 m to its own ground (saddle-shaped terrain under the footprint)
- [x] HUD: Ground slope row; pad distance shown as information (neutral) when any ground will do; the
      minimap stays top-right while landing (it was covering the landing panel)
- [x] Moonwalk 0.85 → 1.25 m/s, lope 2.0 → 3.0 m/s (lope gait above 1.7 m/s)
### Review
- EVA/landing suite 35/35 (HEAD baseline: 25/34, its harness was stale: imposed motion now runs in FREE so the
  hover hold doesn't cancel it; off-pad cases moved to ground that is actually level, plus a 40° crater-wall tip-over)
- M-07 scripted run: 3 stars. Off-pad fine landing 520 m out: 0.5 m/s, feet on the drawn ground, EVA walk 1.25 / lope 3.0
- Terrain patch cost at 5K: within noise (16.5 vs 16.7 ms, 25.1 vs 24.8 ms)

## Cockpit, camera and map (2026-12-19)
- [x] Deployed land-anywhere first (f6ed072b), live bundle checked
- [x] Map stays top-right in every mode (dock mode still moved it over the range panel); zoomed out, the
      base is one "Base" label instead of a pile of names
- [x] Chase camera never goes inside the Moon: the boom compresses toward the ship until the camera clears
      the ground by 3 m (bisection on MoonShape.surfaceRadius + the pad deck), plus a radial floor after the spring
- [x] Alt + mouse: in first person the head turns (±130°, eases back on release); in third person the shot
      orbits the ship (kept until N)
- [x] First-person flight deck (`ship/cockpit.ts`, Ranger-style after looking at Elite / Interstellar references):
      wraparound panel with 4 live screens (ADI, nav, systems, landing/altitude), HUD pane (ladder, flight-path
      marker, heading, speed, altitude), annunciators, toggle banks, side consoles with throttle and side-stick
      under the pilot's gloved hands, padded sidewalls, sill rails, seat and rear bulkhead. Built on first use,
      drawn only in first person, ~8 draw calls; screens in one canvas at 8 Hz, HUD at 20 Hz. The HTML
      panels it duplicates hide in first person

## Flight deck: looking around (2026-12-19)
- [x] Inner canopy glass: the hull's canopy is one-sided, so from inside it drew nothing and the deck looked
      open to space; a faint back-face copy (`ShipModel.flightDeck`) shows the glass from the seat
- [x] Tub closed to the sill on all four sides with a floor; the rear slab that floated mid-canopy is gone
- [x] Pilot fitted to the camera: body moved so its eyes are at the eye (it sat 16 cm low, 19 cm ahead), seat
      built under the hips; `rest()` resets the shift on leaving first person
- [x] Head turns on the top of the neck (eyes swing a few cm); past ~50° the torso twists too, so a look back
      doesn't stare into your own backpack; look-down limit 43° so the eye never meets the chest pack
- [x] Cabin fill light (RoomEnvironment) for the deck: shadowed seat/panels were pure black in vacuum
- Check: view map over yaw ±180 / pitch −80..60 — no hull seen from inside; sweep screenshots at the limits

## Destruction: shards, rocks, the Moon and Harbor (2026-12-20)
Request: big asteroids, the Moon and the space station all destroyable; real impacts, debris, breaking
into pieces past thresholds, craters from sustained fire.
- [x] Damage model: every body has hit points (bolt = 1, missile = blast falloff); thresholds decide what
      happens (pit and scorch → cracks glow → fracture → pieces); mission start restores everything
- [x] Mega-shards: finite HP from size. Hits gouge pits into their own mesh with hot glow that cools;
      at 0 they fracture into 2–4 pieces (fresh hot fracture faces) that drift apart with the blast's
      momentum and can fracture again; pieces under 25 m join the instanced small rocks
- [x] Small rocks: big ones split into 2–3 fragments (spare instance slots, no new draw calls); blasts
      push rocks just outside the kill radius; moving rocks bump each other and crater the Moon
- [x] Missile seeker can lock shards and fragments (turrets stay on small rocks)
- [x] Moon craters: missiles dig 25–35 m craters (molten floor that cools, bright fresh ejecta); sustained
      gunfire on one spot digs a small one; collision, landing patch and the coarse mesh all follow the
      same shape function; Tranquility Base's crater is protected
- [x] Harbor: integrity 100; hits scorch its own hull (station damage marks), knock off panels; ≤ 75 %
      breaches vent air, ≤ 50 % power fails (lights out, docking refused), 0 → it breaks into sections
      that tumble apart; Harbor missions fail; restored on mission start
- [x] Verify: tsc, scripted runs (shard to pieces, Moon crater, Harbor breakup), screenshots, 5K bench

### Review
- Shards: HP = 12 + 0.45·r (the biggest, r 204 m: 104 HP ≈ 13 s of heat-limited cannon fire at ~8 hits/s,
  or 2 missiles). Cracks glow at 60 % and 30 %; at 0 the shard splits into 4 pieces that drift apart.
  The first tuning (20 + 0.8·r) needed 23 s of fire for the biggest: too grindy.
- Moon: missiles dig 26–34 m craters, 7 m deep, with glowing melt; ten bolts on one spot dig (and keep
  deepening) a small one. Bug found by screenshot: whole frame black after a crater. Two scratch vectors
  aliased in `remesh`, du × dv = 0, zero normals, NaN in the shader, bloom spread it. Fixed.
- Harbor: 16-slot station damage marks in object space (survive the breakup), venting at ≤ 75 %,
  dark + docking refused at ≤ 50 %, tank pops at ≤ 25 %, 10 sections cut by triangle centroid at 0
  (index buffers only: vertex buffers shared). M-08/M-09 fail; restored at mission start.
- Spare rock instances are drawn only once used (InstancedMesh.count high-water): the first bench showed
  +200k triangles from 320 hidden spares.
- Verified: tsc clean; destruction suite 14/14 (shard to pieces, missile lock and bite, Moon crater
  depth and melt, strafing crater, Harbor thresholds, docking refused, breakup, restore), no console
  errors; EVA suite 35/35; 5K A/B vs HEAD: same triangles, timing within run-to-run noise.
- Pre-existing: the Harbor docking script (harbortests.mjs) scores 7/17 on HEAD too: its timings are stale.


## Landing gear, assists and landing on asteroids (2026-12-20)
Request: L should only open the gear (you keep flying it yourself); autopilot near the Moon, pads or other
landing zones does everything; holds are options, not defaults; landing on a drifting asteroid should work.
Decisions:
- L = gear, anywhere in flight. Refused above 150 m/s (gear limit speed) and on the ground.
- Gear down near something landable switches to landing physics (RCS, contact judged on the feet):
  the Moon under 3 km, or a big asteroid (radius ≥ 30 m) within 400 m of its surface; the nearer
  surface wins. Elsewhere the gear just hangs out and you fly as before. Small rocks and Harbor:
  not landable (Harbor docks).
- Assists: hover hold stays on (an idle ship floats); horizon/level hold is OFF by default, Y toggles
  it (on a rock it levels to the ground under you); Q/E roll only while held in landing mode (no roll
  dial). B brakes to the thing under you: the ground, or the rock's own drift and spin.
- Asteroids: weak gravity toward the rock, contact on the real mesh under the ship, landed = riding
  the rock (it keeps orbiting and spinning with you on it); Space lifts off; no EVA on rocks. If the
  rock breaks up under you, you're thrown clear.
- P = autopilot for wherever you are: Harbor (docking), the Moon under 3 km (Tranquility Base pad),
  a big asteroid (match its drift, level to its surface, set down under you); elsewhere it says why not.
- [x] RcsFlight: surface-relative up and reference for hover and level hold; hold-to-roll option
- [x] Rock landing judge + rock autopilot
- [x] main.ts: target selection, L / Y / P rules, HUD readout, key hints, reset
- [x] Verify: scripted rock landing (manual + autopilot), Moon gear-only, EVA suite, screenshots

### Review
- Rock suite 14/14, three runs in a row: L gear-only far out, refused >150 m/s; Moon landing mode with level hold off, Q rolls only while held, hover hold floats; Y toggles level hold; gear near a big rock binds to it; autopilot lands in ~60 s; parked ship rides the rock (0 drift in its frame); no EVA on a rock; Space lifts off; manual B + Y + H + C lands; rock shot out from under you throws her clear and she survives.
- EVA suite 35/35 (one earlier 34/35 was a timing flake; the case run alone bounces "sliding sideways" as designed).
- Bugs found on the way: touchdown judged on one facet under the centre (45° tip-overs) → plane through all four feet; rock collisions used the ship's world speed instead of closing speed vs the field's 9 m/s drift; target flickered to a neighbour mid-descent → stays with the current rock while in range; fresh fragments from a break could hit you before separating.

---

# v1.0 Earth: enter it, feel it, land on it (2026-12-23)

Goal: from anywhere you hit the Earth's air, come down over one HD place (Port Halden: city, mountains, sea),
with real gravity and aerodynamics, and land. Performance no worse than before. Brief: `docs/earth/BRIEF.md`.

- [x] References (Pinterest, X, papers) and the design
- [x] Shared contract: `src/earth/{layout,types,ground,world,lab}.ts`, stubs, lab page, muted + locked Chrome harness
- [x] Terrain · light/sky/shadows · city + spaceport · clouds · water + nature · flight model · HUD/entry FX/wind (one builder each)
- [x] Space: baseline, fixes, rebuilt globe (one builder)
- [x] main.ts: transfer burn, entry, scene swap, Earth tick, camera, HUD, crash/restart, back to space, mission M-10
- [x] Whole-frame budget on the Earth: first held 60 fps at 1.6×; now always the full 2×, even below 60 fps (the user's choice)
- [x] Tests: flight suite, entry → landing in the browser, Moon landing + rock landing + EVA still work
- [x] Commit, deploy, check live

## Review
- Whole trip works in the browser: globe → plasma → descent → autopilot landing → walk → back to space. Also:
  floats on water, first person, low quality, M-10 completes. Flight suite 27/27; Moon, asteroid, M-01…M-09 unchanged.
- Space is faster at 1440p: spawn 15.9 → 13.1 ms, shards 16.2 → 12.6, 3 km over the globe 26.4 → 9.8 (`docs/earth/perf.md`).
- Earth at full 5.7 MP is 15.7–19.6 ms, so an M4 can't always hold 60 there. The user chose sharpness: the Earth draws
  at space's own resolution (2× on a MacBook) and nothing lowers it. Timings and what was tried: `docs/earth/perf.md`.
- Open: cars cross through each other at junctions; no trees beyond ±16 km; sea doesn't reflect the city; moving
  ships, cars, trees and lamp posts aren't solid; no wind; hitches of 65 and 118 ms at the swap (behind the plasma).

---

# v1.1 New York: fly in, walk to the hangar, drive into Manhattan (2026-12-23)

Request: easier flying on the Earth; a pilot who looks like a real person; walk to the airport hangar, get in a car,
drive into the city; the city should be Manhattan. Brief and ownership: `docs/earth/NEWYORK.md`.

- [x] Geography: `layout.ts` as New York (half-size plan, true-size buildings), checked with `scripts/earth-map.mjs`
- [x] Contracts: joined solids, sloping decks, module stubs, brief
- [x] Terrain, water, planting, shadows for the new map
- [x] Manhattan: plan, buildings, facades, roads, boroughs
- [x] Landmarks and bridges
- [x] Street life: cabs, people, signals, Times Square
- [x] Idlewild Field and the hangar
- [x] Car: model, physics, camera, sound, dashboard; getting in and out
- [x] Person: face, hair, clothes, skinned body, walk / run / sit / drive
- [x] Flight: mouse aim, HUD and map for New York
- [x] Join: session, main, missions M-10 and M-11 (City Lights: pad → hangar → Times Square), names, README
- [x] Test: fly in → land → walk → drive to Times Square; space missions unchanged
- [x] Frame times at 2× no worse than the old city; pictures judged at 30 km, 5 km, 500 m, street level

## v1.2 Harbor, up close (2026-12-23)
Request: the space station in real detail, everything looking real; in first person a real human handling and picking things up. Fable for the hard parts, Opus for the rest.
Brief and contracts: `docs/station/BRIEF.md`.
- [x] Hands, zero-g hand over hand, controls, props (Fable)
- [x] Kit: materials, baked light, pipeline (Blender, if approved; otherwise our own scripts)
- [x] Modules: Destiny + Harmony / Unity + Tranquility + Cupola + Quest / Columbus + Kibo / Zarya + Zvezda + adapters
- [x] Props to pick up
- [x] Join, M-09 end to end, frame times aboard, pictures

## Review of v1.1 and v1.2 (2026-12-24)
- New York: flight, car, entry, landing, walk, water and the drive to Times Square all pass (581 s, one light knock). Loads in
  12 s (was 55–59), holds 54–56 fps at 2×. Terrain and car mesh are prebuilt; the build stops if they're out of date.
- Station: M-09 passes 10 of 10; every loose thing can be reached and taken; 14–15 ms a frame; let in 13.5 s after docking.
- Shipped in two phases: first the full-sharpness Earth, then everything else. The live check found that the menu screens
  never scrolled: on a laptop window M-05's Launch button and M-10's card were cut off. Fixed in phase two.
- Open, city: none of the listed flaws (see v1.2.1).
- Open, station: see v1.2.1.

# v1.2.1: the small flaws

- [x] Awnings covered the shops' names: now end below the board. (The "floating" one was a camera standing inside a building.)
- [x] Trees in Fifth Avenue, Eighth Avenue, 59th and 110th Street: 81 → 0. The coarse forest map reached across Central Park's wall.
- [x] Times Square: a screen that doesn't fit whole is tried again as smaller ones side by side.
- [x] Nine closed crossings: no bars painted, signal heads always show the hand.
- [x] Five bridge mouths without a light: a YIELD sign. Cause of the half-working light: `Signals.has(-1)` was true.
- [x] Car mirrors show the ten nearest vehicles behind.
- [x] Station: hand on the hatch frame, tablet, cue book, pouches held by the edge, towel, handwriting.
- [x] Station cupboards: he bends to the low ones, 350 of 368 doors work (252 before), 15 can't be worked from anywhere (113 before).
- [ ] Left: those 15 doors; streaks and covered lettering on Destiny's freezer (needs lab and jpm baked again); stretched
      facets and rubbed edges not looked at.
- [x] Tests, commit, deploy, live check, clean up.

# Fix now, 25 December

- [x] Earth flight: the stick steers her directly and both views stay on her nose. Point and fly is still there on T.
- [x] New York survey, 48 places. Fixed: false shadow spikes on towers, blocky flower beds on Park Avenue, lawns in front of shops.
- [x] Seven doors nobody could use: Harmony's side cabins can be entered, the Cupola's laptops stand 14 cm further in, two airlock
      lockers have their handle on the lower paddle, Zarya's cupboard opens to 90 degrees. 370 of 370 (`station-doors.mjs`).
- [x] Freezer doors and labels; lab, jpm, nod2, cup, airlk, fgb baked again.
- [ ] Cupola hatch from above slow to start; coarse facets listed in `local.md`.
- [x] Idlewild to Times Square five times: all arrived; knocks 6, 1, 1, 1, 0.
- [x] Earth frame rate on a quiet Mac: 52 to 58 fps at 3024 x 1890, old and new alike.

# Times Square release

- [x] Three pedestrian plazas with street furniture, storefront detail and an interactive espresso counter.
- [x] Continue M-11 after the drive, park, step out and collect coffee from Mara.
- [x] Use the detailed pilot in the flight deck, car and street. Keep nearby facial detail and palm-to-control placement.
- [x] Map the café, parked car, ship and landing pad. Save the map visibility and opacity.
- [x] Mix crowd voices by proximity, time shoe contacts to the gait and distinguish station hardware from interface clicks.
- [x] Swim from shore and recover from an afloat ship using the side ladder.
- [x] Earth nose guns, crash damage for road vehicles, breakable street furniture and staged city building damage.
- [ ] Benchmark the street walk on a physical Windows machine.
- [ ] Finish the remaining 45 planned characters and the enterable café interior.

## Times Square people

- [x] Give Mara, Len, Inez, Jo and Dev fixed appearances and routines across the three plazas.
- [x] Add player conversations, two overheard exchanges and follow-up questions that carry between people.
- [x] Mark the regulars on the walking map and show seated drivers and riders in moving traffic.
- [ ] Connect individual traffic riders to the wider named roster as it grows.

## Idlewild transport and Earth flight

- [x] Fly three scheduled airline services through taxi, takeoff, approach and landing, with runway holds and go-arounds.
- [x] Reserve 16 real curb spaces for driveable city cars and retain their position and damage when switching vehicles.
- [x] Drive onto the freight lift, secure the car, carry it through ascent and unload it on firm ground.
- [x] Add the Sable H4 in the pad-side hangar with ground handling, a first-person cockpit, cyclic, collective, pedals and a landing sequence.
- [x] Allow circularization, unpowered coasting and deorbit in Free Flight. Coordinate banked turns with aerodynamic lift in the atmosphere.

## Times Square rooftop flight

- [x] Start inside the Idlewild transport from the main menu or walk to the cockpit door in M-11.
- [x] Add a Black Hawk exterior, six uniformed passengers, sliding doors and synchronized rotor motion and sound.
- [x] Mark the 18 m rooftop pad on the player map and show bearing, terrain clearance, braking and final approach cues.
- [x] Support a rooftop touchdown on three wheels, rotor shutdown and on-foot exit.
- [x] Connect the roof to the Seventh Avenue sidewalk by a guarded bridge and a working two-stop lift.

## Passengers on Seventh Avenue

- [x] Give the six passengers separate voices, rooftop conversations, street follow-ups and walking-map markers.
- [x] Keep each passenger visible from the helicopter door through the lift gates to their own plaza routine.
- [x] Share marked crossings, pedestrian signals and traffic yielding with the street simulation.
- [x] Clear the Manhattan Bridge tower from the FDR lanes and check the drive in both directions.
- [x] Add forward cruise trim, hover braking and a fictional arcade burst with synchronized building damage.

## Hawk door crew and staged building damage

- [x] Staff each side window with a dedicated operator, animate alternating pulses and add both door cameras.
- [x] Give arcade missiles their own cooldown, exhaust, impact sound and three visible stages on procedural buildings.
- [x] Match collision surfaces to settling façades and rubble, pool the effects, and check frame pacing during a collapse on the M4.

## Moving shadows and the Dubai flight

- [x] Update New York sun shadows, water reflections and nearby high-detail glass as the skyline changes. Verify overlap, debris and reset against a fresh bake.
- [x] Load a separate procedural Dubai region with scheduled jets, an airport car, moving traffic and pedestrians, islands, bridges, desert and waterfront landmarks.
- [x] Connect Idlewild and Dubai International with assisted departures, a skippable great-circle chart and pilot-controlled or automatic approaches.
- [x] Route the car to five landmarks and back on the same road segments used to draw the district. Keep New York parking and navigation separate.

## New York to Dubai in one shot

- [x] Replace the flat chart and the cut with one flight: climb to 33 km, the great circle over the Atlantic and Europe, re-entry, automatic landing. Both directions, chase and cockpit views, I to fly faster.
- [x] Draw the Earth between the cities from its real coasts, ranges and climates (`src/earth/crossing/`). Exchange the two city maps while only the globe is in sight.
- [x] Stop the Gulf showing through the land when Dubai is seen from high up.
- [x] Check each step of the flight for jumps, turns and camera cuts (`scripts/test-intercity.mjs`); film it and time its frames (`scripts/intercity-film.mjs`).

## Both cities as places on one Earth (26 December 2026)

- [x] From space: New York and Dubai named on the globe within 75 km; U chooses, otherwise the nearer; down to Dubai by the last leg of the city flight.
- [x] On Earth: the other city pinned on the map's edge; U to it opens a world map with the route, I flies there.
- [x] Leaving the air brings you out over the city you were in. Tests: `test-space-cities.mjs`, `test-world-map.mjs`.

## Complete Dubai, near film quality (survey of 26 December 2026)

In the order in which they would change the picture most:

- [x] Ground: pavements with kerbs, junctions, crossings and lane markings, worn asphalt, hedges, flower beds, trees, benches, the park round the Burj Khalifa. How: `docs/earth/dubai-streets.md`.
- [ ] Beach and quays (with the Marina and creek below).
- [x] Shadows: buildings on streets and each other, from the same baked system as New York; palms, trees, lamps, cars and people on the ground.
- [ ] Contact shade in corners, and buildings mirrored in glass.
- [ ] Towers: flat window grids in three colours. Real glass reflections, varied crowns and podiums, ground floors with entrances; the Burj Khalifa first.
- [ ] Palms and planting: seven-leaf cones. Real date palms, hedges, lawns.
- [ ] Palm Jumeirah: empty sand strips. Villas, gardens, beaches, the crescent hotels.
- [ ] Marina and creek: no quay walls, boats or promenade. Yachts, dhows, abras.
- [ ] Sheikh Zayed Road, the metro, interchanges, denser traffic.
- [ ] Airport: a bare apron. Stands, jet bridges, vehicles, markings.
- [ ] Gulf water: replace the simple waves with New York's water.
- [ ] Desert: dunes repeat in visible waves from the air.
