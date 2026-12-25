# Flying over New York

`src/earth/flight/` (README there says which file does what), `src/earth/hud/`, the Earth half of `src/ship/chaseCamera.ts`, the gamepad in
`src/engine/input.ts`. Test: `node scripts/flight-test.mjs [part of a name] [--trace]` (~50 s, no browser).
## What made it hard, and what replaced it
Measured with the old laws: a full flick of the mouse at 60, 90 and 250 m/s turned her 6°, 6° and 4°, because the stick sprang back. A simple scripted
corrector never settled on a 90° turn in 60 s. The mouse asked for rates, not places; the lever changed meaning at 30 %; only terrain was avoided; the
camera rolled with the ship. v1.1 answered with **point and fly**: the mouse moves a ring on the sky and she flies there (War Thunder's instructor, MouseFlight).
The user found the view swinging ahead of the ship unpleasant, so since 25 December **the mouse is the stick, as in space, and the view stays with the ship**; T has the ring.

**How the stick keeps the ring's manners.** The flight laws follow a direction (`aim`). `AirFlight.stick` gives them the one so far ahead of her that they turn her at exactly
the rate the stick asks (`rate × (1/gain + lead)`), so the stall limits, guard, flare and height lock are the same code. Turn she still owes while rolling in adds up, so a flick
turns her as far as it says. Centred, she holds the heading she would roll out on, and level if within 2.6° of it. On the jets, up and down on the stick is ±9 m/s.

| Key | At speed | Slow (blended between 18 and 40 m/s) |
|---|---|---|
| Mouse, arrows | Turn, climb, dive: how far over is how fast | Turn on the spot, up and down |
| W S | Faster, slower; let go to keep that speed | Forward, back |
| A D | Turn | Slide sideways, 9 m/s |
| Space C | Up, down | Up, down; C flares by itself to 0.8 m/s |
| Shift · B · P | Afterburner · stop and hover · land for me | P: on the spot, if she hovers low over clear ground or a roof |
| Q E · T · L · Alt | Roll · next steering: stick, point and fly, raw · gear (comes and goes by itself) · look around, back when let go | |

Gamepad: left stick steers (or moves the ring), triggers are speed, right stick is A D and Space C; it stands in for the keys, and only here.
## On the water

After splashdown, G deploys the side recovery ladder. Swim with WASD and use Shift for a faster stroke. Return to the ladder and press G to board. From shore, the pilot wades until buoyancy lifts their feet and walks again when the bed rises. The swimmer follows the sea swell, pushes out short-lived ripples and makes different sounds for entry and strokes. The unattended ship stays moored during the swim.

On high quality, the waterline reflection combines ripples, reflected sky, landscape and nearby city rooflines. The skyline lookup is built in slices from the current city geometry and reused as the swimmer moves. It uses the tower silhouettes and facade colours. Individual window interiors and the swimmer's body are outside its scope.

## Numbers
- Stick, one flick to the rim and left there (it drifts back in 3 s): 35° hovering, 20° at 30 m/s, 48° at 60 and 90, 41° at 160, 26° at 250; then straight, within 0.5°.
  Held over: 31°/s hovering, 17 to 22°/s from 30 to 160 m/s, 11°/s at 250. Diving is gentler (she may push only −0.8 g): a flick is 23° at 60 m/s, 7° at 250.
- Stick, view: never more than 4.5° from her nose, nor moved at all by the mouse alone. In the game, the same swipe swung the old view 20° ahead of her (cockpit 40°), now 3° (0°).
- Stick, guard: 157 of 160 blind weaving flights between the test's towers untouched (ring 155). Held right at the rim against it for 2.5 s, it lets go.

With the ring:
- 90° and settled within 2°: 3.9 s hovering, 9 s at 30 to 160 m/s, 11.6 s at 250, 22 s at 600. Overshoot 0.2° at most; height within 7 m.
- Gain 1.7 rad/s per rad, × 330/V above that speed, on the error left after what she will still turn while rolling level. 6 g, bank to 98° in a diving turn.
- Guard: ten times a second it flies the next 6.5 s of the pilot's aim over a 72 × 72 grid of roofs, with her real roll rate, and takes the smallest detour. 30 m to a
  wall (24 on a way already chosen), 23 over a roof. Shove the ring 30° back at the wall and it lets go for 4 s. 60 of 60 low flights over the test's Manhattan untouched.
- Entry: subsonic aimed at 19 km before the Narrows. It was 15 km, right for Halden's shore but not for a line that ends on a bridge: Mach 1 came at 6.4 to 7.0 km.
  The profile was wrong, not the test; now 8.0 to 8.6 km, 2.5 to 3.6 g, below 1 km after 128 to 143 s, for 1,500 to 1,900 m/s. Then the Narrows at 500 m, Liberty 1.1 km to the left, and right to Idlewild.
- Camera: along her nose, tipping a third of the way into her bank (with the ring: along the ring, 8 % of the bank; none with reduced motion), lens 58° slow, 66° at 260 m/s, 79° at Mach 4.
  A wall behind her: it goes over the roof first, then closer, and it checks 0.45 s ahead. Hidden 2 frames in 44,000 (test `camera`). In space it is number for number the old one.

- In the finished world: hands off from 30 km to the middle of the pad in 303 s, Narrows at 501 m, touching at 0.8 m/s. 57 of 57 low flights over the real Manhattan untouched
  (3 more started inside a building), 0.13 ms a frame. HUD 0.04 ms.
## Known limits
- Flown blind (random swings of the aim, no eyes, arriving from outside at 45 to 220 m/s) 5 flights in 420 still clip a tower, nearly always a wingtip in a steep reversal. A dead end is only sure up to 60 m/s.
- Bridges are avoided from `BRIDGES` in the layout, not from their drawn cables. Traffic, trees and jets on the field are not avoided.
- Not tried with a real gamepad.
## How main.ts and session.ts use it (all in place)
`ENTRY` with its own heading, clockwise from north (towards `FIELD.pad` she would miss the Narrows). The `gear` event moves the legs. P calls `air.land()` and shows what it returns.
Taking over: a flying key, or more than 0.05 rad of mouse. The page's key list hides while the air HUD is up (`hud/hints.ts` has its own, gone once a key has been used three times).
## Sources
- MouseFlight: https://github.com/brihernandez/MouseFlight · War Thunder's instructor: https://warthunder.com/en/news/4366-wiki-article-how-the-instructor-works-en
- One law from hover to cruise (F-35B): https://ntrs.nasa.gov/api/citations/19970041148/downloads/19970041148.pdf and https://www.pprune.org/8485792-post4453.html
- Act late, do no harm, let the pilot override: https://www.airandspaceforces.com/article/the-science-of-avoidance/ · heading capture: US patents 5023796, 4533999
- Heating: Sutton and Graves, NASA TR R-376. Atmosphere: ISA. The coefficients are plausible values set by hand, not a real vehicle's.

## Flying around Earth

In Free Flight, O commands a bounded insertion burn near the globe. Gravity follows μ/r² with μ chosen to give 9.81 m/s² at the surface of the 9 km game globe. After insertion, the ship coasts until a thruster or the player changes its velocity. B burns retrograde until periapsis intersects the atmospheric entry region. On atmospheric entry, the game transforms attitude and velocity into the local surface frame.

On the wing in direct assist, Q and E command a bank of up to 42°. Lift turns the flight path and releasing the key levels the wings. Raw mode retains roll-rate control. The pilot can still use vertical thrust to hover.

## Black Hawk game transport

The original game model references the exterior in the [U.S. Army photo gallery](https://www.army.mil/article/137588/uhhh_60_black_hawk_helicopter). The flight controller models rotor inertia, density, induced lift, bank, drag and load transfer at the three wheel contact points. Hover assist brakes translation and reduces commanded descent close to the surface. The handling envelope, six-seat passenger service and energy pulse are game systems.

On startup the rooftop route surveys buildings and terrain along the marked leg and computes a clearance altitude. The pilot sees deck-relative height on final approach and a braking cue based on current closing speed. The rooftop uses the existing tower collider. Its exterior lift carries the walking controller through the same scene to the street.

Run `node scripts/test-helicopter.mjs` for flight physics and the wheel-contact cases. `node scripts/test-helicopter-game.mjs` exercises boarding, passenger service and firing. `node scripts/test-rooftop-trip.mjs` flies the trip and follows the player to the street.
