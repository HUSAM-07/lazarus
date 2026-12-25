# The car, and the way to it

`src/earth/car/` (the car), `src/earth/walk.ts` (who is aboard what), `src/audio/car.ts` (its sound).
Test: `node scripts/car-test.mjs`. Look: `/src/earth/car/lab.html?only=light,terrain,airport` (`&play=1` to drive it).

## Wiring (for main)

`src/earth/session.ts`:

```ts
import { createCar, type Car } from "./car";
import { createPerson, type Person } from "../person";

readonly car: Car;  readonly pilot: Person;
// constructor, before the walk. The walker is a Person now, not ship.crew (a Suit still works):
this.pilot = createPerson();
this.walk = new EarthWalk(scene, ground, solids, ship.root, ship.belly!, this.pilot, host.crew);
this.car = createCar({
  renderer, ground: this.world.ground, solids: this.world.solids, quality: host.quality,
  plan: () => this.world.city.plan, street: this.world.street, airport: this.world.airport,
  hudRoot: host.hudRoot, audioOut: () => host.audioOut(), toast: (t, s) => host.toast(t, s),
});

// prepare(): after the world (it needs the plan), before warm() so that its shaders compile with the rest.
this.built ??= this.world.build()
  .then(() => this.car.init(() => new Promise((r) => (this.world.hurry ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))))))
  .then(() => { this.world.scene.add(this.car.object); this.walk.car = this.car; })
  .then(() => this.warm());

// tick(): the walk moves the car too, and hands it the camera.
if (this.walk.active) this.walk.update(live ? dt : 0, input, time, host.camera);

// beforeRender(): `foot` becomes "away from the ship", on foot or at the wheel.
const { walk, car } = this, foot = walk.onFoot, wheel = walk.driving, away = foot || wheel;
light.walker = foot ? walk.position : null;
light.shadowCaster = wheel || (foot && car.position.distanceTo(walk.position) < 60) ? car.caster : ship.root;
f.focus = away ? walk.position : air.position;
f.velocity = away ? walk.velocity : air.velocity;
f.agl = away ? 0 : tele.agl;
// Bonnet and driver's eyes: the car goes into deckScene, exactly as the ship does in first person.
const home2 = wheel && car.close ? this.deckScene : this.world.scene;
if (car.object.parent !== home2) home2.add(car.object);
this.deckPass.enabled = firstPerson || (wheel && car.close);
car.beforeRender(camera, dt, foot);          // before world.update(f)
// and `away` in place of `foot` for hudHidden / hud.update.
```

`walk.reset()` (already called by `leave()`) puts the car back in the hangar and silences it.

`src/main.ts`:

```ts
// earthTick(), before `if (e.walk.onFoot …)`:
if (e.walk.driving && mode !== "menu") {
  e.car.cameraPose(camera, sim);             // sets position, fov and near itself
  wasOnFoot = true;                          // so stepping out eases and doesn't cut
} else if (e.walk.onFoot …
// followOnFoot(dt, near): near 0.3 on the Earth (a car door is closer than 1 m), and camera.fov = 50.
// KeyV, KeyN: skip while `onEarth() && earthSide.walk.driving` (V is the car's own there).
// seatView(): ship.crew.root.visible = !(onEarth() && earthSide.walk.active && earthSide.walk.state !== "exiting");
// contextState(): keys = KEYS.none while walk.driving (the car shows its own, and they fade).
```

`car`: `object`, `caster` (a light stand-in for `light.shadowCaster`; `object` works too, at 350,000 triangles a frame), `state`, `position`, `quaternion`, `velocity`, `tele`, `view`, `close`, `canLeave`, `init`, `update`, `cameraPose`,
`beforeRender`, `placeAt(x, z, y, dx, dz)`, `recover()`, `reset()`, `dispose()`. `walk.ts` calls `update`, `start`, `stop`, `open`, `warn`.

## Keys

W S drive, brake, reverse · A D steer · Space handbrake · V chase, bonnet, inside · Q E indicate (cancels itself) · L lights · H horn ·
R back on the road · G in and out · mouse looks round. On foot Shift runs at 6 m/s.

## How it works

- **Physics** (`physics.ts`): one body, four wheels, fixed 240 Hz, drawn between steps. Slip along and across goes through one Magic
  Formula curve as a vector, so braking costs cornering; each wheel's speed is solved with its force (a stiff tyre is quicker than a step).
- **Ground**: `Ground.at` with the car's own height, so streets under the viaduct and the viaduct are different roads; kerbs come from
  `Roads.raise`, the plan's own block rings.
- **Route** (`roads.ts`): Dijkstra once, outwards from Times Square; every frame after that follows pointers. One-way streets cost five
  times their length backwards; Broadway's plazas (`isPlaza`) are not roads.
- **Recovery** (R; offered after 4 s stuck): the right-hand lane of the nearest road, pointing along the route, moved up to 48 m along
  it if a wall or a vehicle stands there (`room.ts`). `raise`, `route` and `lane` use the city's own smoothed curves (`geo.curve`):
  the corner points of `HIGHWAY` alone are metres off the deck.
- **Mesh** (`build.ts`): signed distance fields draped and cut along panel lines, built in a worker (5 to 9 s).
- **Three forms** (`far.ts`, `CarModel.dress`): the full car within 2.3 m or with the door open; from further off one 1.5 mm coarser, 66,700
  triangles instead of 240,000, without what nobody out there can see (it is looked at from 105 sides and the rest dropped); from the driver's
  seat only what his eyes can reach, no wheels, 65,000. Each has a program for the hangar's light and one for the open air, chosen by place.
- **Cabin light**: sky and road come in through the panes (`day` in `BODY_FRAGMENT`), dash and trim 2 to 4 stops under the road outside. Five
  stops under is black in the game's grade.
- **Hands** (`GRIP` in `src/person/gait.ts`): each finger joint was closed until its skin touched `helmRim`; the hand rolls round the tube as
  the wheel turns, which keeps the wrists within 52°. `node scripts/car-test.mjs hands` measures skin against rim from -109° to 109°.
- **His own hands** (`hands.ts`): from the driver's eye the hands and sleeves sculpted for the station (`src/station/hands`, `public/hands.*`)
  ride on the same bones, so `GRIP` serves both; the car-test measures their skin too. They are lit by the cabin's light and shadowed by the
  car's own map. Compiled on his third frame in the seat, for the scene the cabin is drawn in; until then, from outside, and if the files are
  missing or their shader changes shape, he has his plain hands (`Person.setArms`).
- **Mirrors** (kind 14): `aimed()` turns each glass so that the driver's eye looks along a given line behind the car. The shader follows the
  ray through the rear window's outline (inside) or past the car's flank (doors) and then to road, buildings and sky.
- **Paint** (`paint.glsl.ts`): flakes under tinted lacquer under a clear coat. The coat mirrors the twelve boxes that fill most of the
  view, traced per pixel, over road and sky; in the hangar, the hangar's own light volume.

## Sources

- Three-layer car paint (base, flakes, clear coat): Günther et al. 2005, sci.utah.edu/~wald/Publications/2005/CarPaint/carpaint.pdf.
  Clear coat index 1.5; flakes within some 10° of the surface.
- Rough mirrors: Karis' fit of the environment BRDF; Hammon's approximation of Smith visibility.
- Tyres and load transfer: Marco Monster, "Car Physics for Games" (asawicki.info mirror); Pacejka's Magic Formula. Peak near 8 to 10 %
  slip along, 7° across; dry road tyre 1.0 to 1.1 g.
- Size: grand tourers of this class are 4.6 to 4.7 m long, 1.9 to 2.0 wide, 1.28 to 1.35 high, wheelbase 2.63 to 2.75.
- Traffic (street/): Treiber's Intelligent Driver Model; it brakes for `street.obstacle`, which the car and the walker set.

## City cars and freight

Sixteen driveable coupes occupy existing curb spaces across the city. The Times Square coupe waits about 17 metres from Café Meridian. The fleet retains paint, position and dents when changing cars. Only the selected vehicle needs wheel and suspension simulation. Nearby inactive coupes share one instanced draw and retain their collision boxes.

The Lazarus has a striped 3.56 × 6.32 m freight platform. To load the coupe, all four tyres must be on it, inside the rails and aligned with the long axis. The player gets out and stands beside the lift to operate the clamps. The ship carries 1,720 kg while the car is secured. The atmospheric and space controllers apply the additional mass and rotational inertia. The loaded car keeps its identity when another car is driven.

## Known limits

- No plan road reaches the Bronx's east shore or New Jersey: from there the HUD shows no route.
- Traffic watches the active vehicle or pedestrian and checks additional parked fleet cars against the same braking and overtaking distances.
- Cost at 3024 × 1890, 4 samples a pixel, paired frames on the clock (`__car.bench`). Chase camera: 2.2 ms with the driver (1.9 to 2.4,
  control 0.0), 1.2 the car alone (1.1 to 1.3, control 0.0); it was 5.0 and 3.9. From the seat: 3.4 with the driver (3.1 to 4.0, control -0.3), some 2 to 3 the car alone (control -1.1).
  Sculpted instead of plain hands from the seat: 0.4 (-0.2 to 1.1, control -1.1: the noise is as large as the number; measure again on a quiet machine).
  A screenshot of a `?ratio=2` page is half that size: judge the coarse car in a window of 3024 × 1890, `?ratio=1`.
  The largest single saving was the car's shadow on itself: a loop with a sine and a cosine a turn, 3.1 ms of the chase view; written out,
  0.4. On the GPU timer hiding the panes from the seat saved some 22 ms in four sessions and 0.8 in a fifth: not explained; the clock never showed it. Measure on a
  quiet machine: with other programs drawing, the control strays by tens of ms.
- The drive from the hangar to Times Square among 9,000 vehicles: 9 min 24 s, 6 stops (83 s standing), 4 touches with other cars (three at
  4 km/h or less, one at 23), nothing else hit, no recovery. With the street module off: 6 min 3 s, none of either (`__car.steer` in the lab,
  100 km/h on the expressway, 50 in the streets, red lights ignored). `tele.knocks`, `hardest` and `struck` count what was hit.
- The mirrors show road, sky, the nearest buildings and the ten nearest vehicles behind as plain shapes, not people, bicycles or the hangar's furniture. A parked car's colour in them is a guess. 0 to 100 km/h is 3.5 s, a little quicker than the 3.8 s asked for.
