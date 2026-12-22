# Flight in air

`src/earth/flight/`: `airFlight.ts` (rigid body, fly-by-wire, damage), `air.ts` (atmosphere, coefficients, heating),
`contacts.ts` (legs, hull, water, walls), `guidance.ts` (entry line, approach, hold). Test: `node scripts/flight-test.mjs [name] [--trace]` (~10 s).

## Controls (for the HUD's key hints)
| Key | In flight (above ~90 m/s) | In the hover (below ~60 m/s; blended between) |
|---|---|---|
| Mouse / arrows ↑↓ | Pull or push, −2..+6 g. Let go: holds the path | Climb or sink, up to 9 m/s |
| Mouse / arrows ←→ | Bank, up to 69°, and the nose comes round. Let go: wings level | Turn on the spot, 20°/s |
| Q / E | Roll | Lean |
| A / D | Rudder (6° of slip) | Sidestep, 9 m/s |
| W / S | Lever up / down. S also opens the airbrake | Forward / slow down. A tap of W is a nudge: she stops when you let go under 12 m/s |
| Shift | Afterburner (runs the lever up too) | Same: straight off |
| Space / C | Hover jets up / down | Climb 10 m/s / descend, slower near the ground (0.8 m/s at touchdown) |
| B | Brake all the way to a hover (240 → 0 m/s in 29 s, 2.7 km) | Stop dead. On the ground: wheel brakes |
| T | Flight assist off / on. Off: raw surfaces and jets, she can stall | |
| L or G, P | Gear, approach autopilot (main's keys) | |

Lever (`tele.throttle`): 0–30 % is a **speed**, 0–90 m/s, 0 = stop; 30–100 % is **thrust**, and stays where it is left.
Landed: hold Space 0.35 s to lift off; or W down the runway and pull at 80 m/s (run ~660 m). A/D or mouse steer on the ground.
Hands off (stick within 15 % of centre): gear up she levels 80 m above the ground and climbs over hills ahead (terrain only, **not towers**);
gear down she flares to about 2 m/s. Labels in `tele.assist`: Entry, Flight, Hover, Taxi, Landed, Afloat, Raw, Approach, Hold, Turning back.

## Numbers
- 120 t, 600 m², CLmax 1.2: stalls at 52 m/s. Best glide 10:1. Dry thrust 0.76 of her weight: Mach 0.86 low, 1.02 at 9 km. Afterburner 2.4: space in ~80 s. Hover jets 1.6, side jets 4 m/s².
- Moments of inertia 1.5 / 2.9 / 1.5e7 kg·m² (pitch, yaw, roll). Surfaces grow with q; attitude jets 0.55 / 0.45 / 0.8 rad/s² always.
- Entry, 30 km, 1,700 m/s, hands off: 3.3 g peak, skin 1,670 K, Mach 1 at 9.4 km and 14 km off the coast, level over the waterfront at ~2.5 km after 129 s. The final dive is 33° at 230 m/s.
- Heating: Sutton–Graves with r = 0.06 m, emissivity 0.85. Damage above 1,900 K: push the nose down hard at the start and the airbrake closes. Pull up and she skips out to space in ~30 s.
- Touchdown: free to 4.5 m/s, damage above, gear collapses at 7. Hull: crash at 9 m/s on ground, 11 on water (or over 150 m/s along it), 22 into a wall. Gear down on open ground above 35 m/s hurts.
- Steps: the frame is cut into equal slices ≤ 1/120 s (no remainder, so no stutter against the camera). 20 and 144 fps end 2 m apart after a whole flight.
- Edge: past 110 km she turns herself round (farthest 118 km at cruise). Autopilots ignore the edge; they head home anyway.

## How the computer works
Dynamic inversion: work out the angle of attack, thrust and jet force that would give the g, speed or climb asked for, then command those through
lagged engines, jets and surfaces with limited authority. The air does the moving. Speed blends the laws, as in the F-35B's "Unified" law.

## Sources
- Sutton & Graves, NASA TR R-376 (1971): https://ntrs.nasa.gov/citations/19720003329 ; constant 1.7415e-4 as in https://arxiv.org/pdf/2611.16291
- HL-20 low-speed tests, trimmed L/D 3.6 (ours is higher: it has wings): https://ntrs.nasa.gov/citations/19940012811
- STOVL blending, height-rate control in the hover: https://ntrs.nasa.gov/api/citations/19970041148/downloads/19970041148.pdf and https://www.pprune.org/8485792-post4453.html
- Atmosphere: ISA / US Standard 1976. Coefficients by Mach number are plausible values set by hand, not data for a real vehicle.

## Left
- Drag and lift curves have no buffet or wing drop; `tele.stall` is there for shake and sound.
- Wind and gusts: none. Towers are only avoided by the approach autopilot.
- `air.time` should be set to `EarthFrame.time` before `update`, or she bobs on slightly different waves from the ones drawn.
- `air.legReach[i]` (m) feeds `belly.reach(i, m)`, so the feet follow slopes.
- Checked headless only, over an analytic version of the layout: not yet over the finished terrain and city, or by hand.
