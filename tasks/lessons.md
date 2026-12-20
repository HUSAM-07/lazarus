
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

