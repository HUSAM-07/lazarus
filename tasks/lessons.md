
- When fixing a HUD overlap in one mode, grep for every mode that shares the rule (`#hud.dock …, #hud.land …`)
  and check each one: the map fix for landing left docking still broken, and the user found it.

- A free camera (head-look, orbit) must be checked over its whole range, not at the default pose: sweep
  yaw/pitch to the limits and map what each direction hits (cockpit, own body, hull from inside, sky).
  The first flight-deck release was only checked looking forward and looking back showed through the ship.
- In space, faces turned from the Sun and Moon are black: an interior needs its own fill light (cabin
  environment), or shadowed shapes read as holes.
