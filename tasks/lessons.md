
- When fixing a HUD overlap in one mode, grep for every mode that shares the rule (`#hud.dock …, #hud.land …`)
  and check each one: the map fix for landing left docking still broken, and the user found it.

- A free camera (head-look, orbit) must be checked over its whole range, not at the default pose: sweep
  yaw/pitch to the limits and map what each direction hits (cockpit, own body, hull from inside, sky).
  The first flight-deck release was only checked looking forward and looking back showed through the ship.
- In space, faces turned from the Sun and Moon are black: an interior needs its own fill light (cabin
  environment), or shadowed shapes read as holes.
- Shared scratch vectors: a helper that returns its `out` argument must never get the same scratch twice in
  one expression chain (`a = f(p1); b = f(p2); du = a.sub(b); c = f(p1)` clobbers du). Hit twice in the
  destruction work (debris blast → damage, Moon remesh normals); the second blacked out the frame via NaN.
- After any change to geometry or shaders, check a screenshot's brightness, not just that tests pass: a
  NaN pixel turns the whole frame black through bloom while every logic check stays green.

- A test must assert the outcome it is named for. "Lands in one piece" once passed while the ship was still at
  5.6 km (it only checked "no crash"), and was reported as a landing. Assert touchdown, not the absence of failure.
- Measure pacing by flying through several scenes in the real loop, not one view on a bench: adaptive resolution
  looked right over the coast, then dropped 16 % of frames over the city, under its 25 % alarm.

- "Fixed" needs the whole claim checked: the expressway jam was called fixed when only its airport end was. Say what
  was tested, where, and what was not.
- Two modules that import each other break at load ("Cannot access 'X' before initialization") while tsc stays clean:
  shared constants go in the leaf module. Load each new module on its own once.
- Never patch a shader by matching a neighbour's exact GLSL line: export a marker comment and match that.
- A scripted driver can cause the fault it reports: ours nudged a queue, every bumped car froze for seconds, and the
  "traffic jam" never cleared. Before blaming the world, watch what the test does to it.

## Hiding things to save time
- **Before hiding a whole group, list what in it does work rather than being seen.** Hiding everything outside the station also hid the empty mesh whose `onBeforeRender` tells the station where the eye is: walls went black, screens and lettering vanished, and the frame times looked better than they were. A per-frame duty belongs in a function that is called, not on something that must be drawn.
- **A speed-up isn't measured until its pictures match.** Look at before and after from the same places first, then quote the times.

## Checking the live game
- **Start missions with real clicks, at a laptop window size.** The test scripts called `launch()` or `?mission=` directly, so nobody
  noticed that the mission list didn't scroll and M-10 couldn't be clicked. A test that skips the menu doesn't test the menu.
- In a scripted Chrome, turn on focus emulation, or the mouse can't be captured and every mission pauses at once.
- Don't quote a time before the run that measures it is over, and time only on a quiet Mac.
- `Number.isNaN(undefined)` is false. To ask "is there a number here?" of a typed array that may be read out of range, compare (`a[i] >= 0`), don't test for NaN.
- Before fixing something seen in a picture, check that the camera stood where a player can stand: from inside a building, walls vanish and awnings float.
