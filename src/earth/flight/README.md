The mouse is the stick (`AirFlight.stick`), or with T it moves a ring (`point`); either way it sets `aim`, and the computer brings her onto it. What it feels like, the numbers and the sources are in `docs/earth/flight.md`.

- `airFlight.ts` the body, the forces, the fly-by-wire law, and what the pilot's hands turn into
- `aim.ts` the direction she is asked to fly (true angles; nothing decays)
- `guard.ts` keeps her out of towers and bridges; `bridges.ts` tells it where the cables are
- `guidance.ts` the way in from space (`Arrival`, `ENTRY`) and the landing autopilot (`Pilot`)
- `contacts.ts` gear, hull, water; `air.ts` atmosphere and aerodynamics

```ts
const air = new AirFlight(ground, solids, feet, events);   // events: types.ts
air.enter(position, quaternion, velocity);
air.update(dt, input);                                     // everything, contact included
air.tele;                                                  // read-only, refreshed by update
air.land();                                                // P: returns what to tell the pilot
air.sight(from, to, margin);                               // for the camera: 0..1 of the way is clear of buildings
```

Test: `node scripts/flight-test.mjs [part of a test's name] [--trace]`, no browser needed.
