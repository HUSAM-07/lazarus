import { Vector3, type Object3D, type Scene, type PerspectiveCamera, type Quaternion, type WebGLRenderer } from "three";
import { createCarAudio } from "../../audio/car";
import type { Input } from "../../engine/input";
import { Ground } from "../ground";
import { compiled } from "../light/gpu";
import { DUBAI_SITES, DXB_CAR, GULF_CARS } from "../dubai/sites";
import type { DubaiNavigation } from "../dubai/navigation";
import { CAR_BAY, FIELD, HANGAR } from "../layout";
import type { SolidBox, Solids } from "../types";
import { boxFraction, type ShotPoint } from "./damage";
import { CarCamera, type View } from "./camera";
import { Chart, type Place } from "./chart";
import { CarHud } from "./hud";
import { CarModel } from "./model";
import { CarBody, type Mover, type Traffic } from "./physics";
import { Roads, TIMES_SQUARE, type CityPlan } from "./roads";
import { roomFor } from "./room";
import { CarScreen } from "./screen";
import { CityParking, FleetCar, type ParkingStreet } from "./parking";
import { ParkedView } from "./parkedView";
import { SEAT, SPEC } from "./spec";

export { SEAT, SPEC } from "./spec";
export type { View } from "./camera";

/** What the player's car (or the player) is to other drivers: street/ `obstacle`. */
export interface Hazard { x: number; z: number; r: number; vx?: number; vz?: number; hx?: number; hz?: number; angle?: number }
/** The street module, as far as the car knows it: `near` gives moving vehicles only; whatever is parked is in the solids. */
export interface Streets extends Partial<ParkingStreet> {
  object?: Object3D;
  near(x: number, z: number, r: number, out: Mover[]): number;
  hit(id: number, seconds?: number, speed?: number): void;
  damageParked?(id: number, power: number): void;
  bonnetSteam?(x: number, y: number, z: number, damage: number): void;
  obstacle: Hazard | null;
}

export interface CarDeps {
  renderer: WebGLRenderer;
  ground: Ground;
  solids: Solids;
  quality: "high" | "low";
  /** The city's plan, once it is built (null: only the expressway, the bridges and the gate road are known). */
  plan(): CityPlan | null;
  street?: Streets | null;
  /** The hangar shades its own floor under a car. */
  airport?: { carAt(x: number | null, z?: number, angle?: number): void } | null;
  hudRoot: HTMLElement;
  sharedMap?: boolean;
  sharedScene?: Scene;
  scenery?(box: SolidBox): void;
  audioOut?(): { ctx: AudioContext; out: AudioNode } | null;
  toast?(title: string, text?: string): void;
}

export interface CarTele {
  /** m/s along the nose, and as the dial shows it. */
  speed: number;
  mph: number;
  kmh: number;
  /** "P", "R", or the gear engaged. */
  gear: string;
  rpm: number;
  /** 0..1 of the red line. */
  rev: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
  /** Road wheels (rad, + right). */
  steer: number;
  /** g: forwards, to the right. */
  gx: number;
  gy: number;
  slide: number;
  aids: number;
  lights: boolean;
  /** Indicator lamps, 0..1 as they are lit now. */
  left: number;
  right: number;
  street: string;
  /** Metres to Times Square by road, −1: no road leads there from here. */
  toGo: number;
  /** Since the car was built: knocks against anything, the hardest (m/s), and how many vehicles were struck. */
  knocks: number;
  hardest: number;
  struck: number;
}

const REDLINE = 7200, HELM = 3.3;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export type Car = ReturnType<typeof createCar>;

/** The car: parked in the hangar until somebody gets in. walk.ts decides who does. */
export function createCar(deps: CarDeps) {
  const { renderer, ground, solids, street } = deps;
  const screen = new CarScreen(), model = new CarModel(renderer, solids, screen.texture), hud = new CarHud(deps.hudRoot, deps.sharedMap), hit = Ground.hit();
  const camera = new CarCamera(ground, solids, hit);
  const nyParking = new CityParking(), gulfParking = new CityParking();
  let parking = nyParking;
  nyParking.init(undefined, {x:CAR_BAY.x,y:FIELD.elevation,z:CAR_BAY.z,angle:Math.PI});
  gulfParking.init(undefined, DXB_CAR);
  for (const bay of GULF_CARS) gulfParking.cars.push(new FleetCar(gulfParking.cars.length,bay.name,bay));
  const inDubai = () => parking === gulfParking;
  let navigation: DubaiNavigation | undefined;
  const grip = (x: number, z: number) => inDubai() ? (x > 3950 ? .62 : 1) : roads.grip(x, z);
  const curbViews: ParkedView[] = [];
  let roads = new Roads(null), chart = new Chart(roads), audio: ReturnType<typeof createCarAudio> | null = null;
  // Its own radius of traffic, asked for by the body; and what a bump does to everybody.
  const traffic: Traffic | null = street ? { near: (x, z, r, out) => inDubai() ? 0 : street.near(x, z, r, out), hit: (id, speed) => (tele.struck++, street.hit(id, 6, speed)) } : null;
  model.traffic = street ?? null;
  const body = new CarBody(ground, solids, { raise: (x, z) => inDubai() ? 0 : roads.raise(x, z), grip }, {
    scenery: deps.scenery,
    parked: (id, power) => inDubai() ? gulfParking.damageParked(id,power) : street?.damageParked?.(id, power),
    bump: (v) => {
      tele.knocks++;
      tele.hardest = Math.max(tele.hardest, v);
      audio?.bump(v);
      camera.bump(v);
    },
    kerb: (v) => {
      audio?.kerb(v);
      camera.bump(v * 0.12);
    },
    splash: () => audio?.splash(),
  }, traffic);

  const tele: CarTele = { speed: 0, mph: 0, kmh: 0, gear: "P", rpm: 0, rev: 0, throttle: 0, brake: 0, handbrake: false, steer: 0, gx: 0, gy: 0, slide: 0, aids: 0, lights: false, left: 0, right: 0, street: "", toGo: -1, knocks: 0, hardest: 0, struck: 0 };
  const place: Place = { x: 0, z: 0, hx: 0, hz: -1, left: -1, street: "", route: [] };
  const sound = { rpm: 0, throttle: 0, brake: 0, forward: 0, slide: 0, grounded: 4, shifting: false, paved: 1, cabin: false, horn: false, blink: false, on: false };
  const hazard: Hazard = { x: 0, z: 0, r: 2.6, vx: 0, vz: 0, hx: SPEC.length / 2, hz: SPEC.width / 2, angle: 0 };
  const shotStart = new Vector3(), shotTravel = new Vector3(), shotInverse = body.quaternion.clone();
  const nose = new Vector3(), tmp = new Vector3(), still = new Vector3(), movers: Mover[] = [];
  let state: "parked" | "driving" = "parked", door = 0, doorTo = 0, helm = 0, dash = 0, lights = false, signal = 0, signalled = 0, turned = 0, since = 1, blurred = false, stuck = 0, arrived = false, ready = false, clock = 0, hazards = 0, heard = "";

  const aim = () => {
    nose.set(0, 0, -1).applyQuaternion(body.quaternion);
    const l = Math.hypot(nose.x, nose.z) || 1;
    nose.set(nose.x / l, 0, nose.z / l);
  };
  const toHangar = () => {
    // Under the roof, not on it.
    body.place(CAR_BAY.x, CAR_BAY.z, FIELD.elevation + 2, -1, 0);
    aim();
    model.object.position.copy(body.position);
    model.object.quaternion.copy(body.quaternion);
    model.pose.dents.set(body.dents);
    model.pose.left = model.pose.right = hazards = 0;
  };
  const say = (): readonly [string, string] | null => (body.damage >= 1 ? ["R", "Recover disabled car"] : body.drowned ? ["R", "Back on the road"] : body.tipped && stuck > 0.8 ? ["R", "Back on its wheels"] : stuck > 4 ? ["R", "Back on the road"] : null);

  /** Back on the nearest road, in the right-hand lane, where nobody is standing: here, or a car's length further on or back, up to 48 m. */
  function recover() {
    if (inDubai()) {
      const home = parking.cars[parking.active].home;
      placeAt(home.x, home.z, home.y + 1, Math.cos(home.angle), -Math.sin(home.angle));
      stuck = 0;
      return;
    }
    const { x, z } = body.position, y = body.position.y + 1, here = roads.lane(x, z, nose.x, nose.z, body.onDeck);
    let at = here;
    for (let k = 1; here && at && !roomFor(at.x, at.z, ground.at(at.x, at.z, y - 1.5, hit).y, at.dx, at.dz, solids, traffic); k++) {
      if (k > 16) { at = here; break; }
      const d = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 6;
      at = roads.lane(here.x + here.dx * d, here.z + here.dz * d, here.dx, here.dz, body.onDeck);
    }
    if (at) body.place(at.x, at.z, y, at.dx, at.dz);
    else body.place(body.position.x, body.position.z, y, nose.x, nose.z);
    aim();
    camera.cut(body);
    stuck = 0;
  }

  function keys(dt: number, input: Input) {
    const c = body.controls, k = (...codes: string[]) => (input.down(...codes) ? 1 : 0);
    input.usePad();
    c.steer = k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft");
    c.go = k("KeyW", "ArrowUp");
    c.back = k("KeyS", "ArrowDown");
    c.handbrake = input.down("Space");
    camera.look(input.look.x, input.look.y);
    if (input.justPressed("KeyV")) camera.next();
    if (input.justPressed("KeyL")) lights = !lights;
    if (input.justPressed("KeyR")) recover();
    for (const [code, s] of [["KeyQ", -1], ["KeyE", 1]] as const) if (input.justPressed(code)) (signal = signal === s ? 0 : s), (signalled = clock), (turned = 0);
    sound.horn = input.down("KeyH");
    // Cancels itself once the wheel has been over and come back.
    if (signal) {
      turned = Math.max(turned, body.steer * signal);
      if ((turned > 0.09 && body.steer * signal < 0.03) || clock - signalled > 25) signal = 0;
    }
    stuck = body.tipped || body.drowned || (c.go + c.back > 0 && Math.abs(body.forward) < 0.4) ? stuck + dt : 0;
  }

  /** The body, its lamps and the road under it, as the model wants them. */
  function pose(dt: number) {
    const p = model.pose, on = state === "driving";
    door += Math.sign(doorTo - door) * Math.min(Math.abs(doorTo - door), dt / 0.62);
    p.dents.set(body.dents);
    p.door = door * door * (3 - 2 * door);
    helm += (body.steer * HELM - helm) * ease(22, dt);
    p.steer = body.steer;
    p.helm = helm;
    let front = 0, rear = 0, left = 0, right = 0, fast = 0;
    for (let i = 0; i < 4; i++) {
      const w = body.wheels[i], drop = body.wheelDrop(i), low = w.contact ? -drop : Math.min(-drop, w.y - body.position.y);
      p.drop[i] = drop;
      p.roll[i] = body.wheelAngle(i);
      fast = Math.max(fast, Math.abs(w.w));
      if (i < 2) front += low / 2;
      else rear += low / 2;
      if (i % 2) right += low / 2;
      else left += low / 2;
    }
    p.road = (front + rear) / 2;
    p.pitch = (front - rear) / SPEC.wheelbase;
    p.bank = (right - left) / (SPEC.trackF + SPEC.trackR);
    blurred = blurred ? fast > 38 : fast > 46;
    p.blurred = blurred;
    dash += ((on ? 1 : door > 0.1 ? 0.6 : 0) - dash) * ease(4, dt);
    const beat = signal && (clock - signalled) % 0.72 < 0.4 ? (((clock - signalled) % 0.72) / 0.26) : 0;
    p.left = signal < 0 ? Math.min(1, beat) : 0;
    p.right = signal > 0 ? Math.min(1, beat) : 0;
    if (body.damage >= 1) p.left = p.right = hazards < 0.39 ? 1 : 0;
    const fade = ease(14, dt), to = (k: "head" | "day" | "stop" | "reverse" | "tail", v: number) => (p[k] += (v - p[k]) * fade);
    to("head", on && lights ? 1 : 0);
    to("day", on ? 1 : door > 0.1 ? 0.5 : 0);
    to("tail", on ? (lights ? 1 : 0.45) : door > 0.1 ? 0.4 : 0);
    to("stop", on && (body.brake > 0.02 || body.controls.handbrake) ? 1 : 0);
    to("reverse", on && body.gear < 0 ? 1 : 0);
    p.dash = dash;
    p.grass = body.onDeck ? 0 : clampGrass(grip(body.position.x, body.position.z));
  }

  function telemetry(dt: number) {
    const t = tele, on = state === "driving";
    t.speed = body.forward;
    t.kmh = Math.abs(body.forward) * 3.6;
    t.mph = t.kmh / 1.609344;
    t.gear = !on ? "P" : body.gear < 0 ? "R" : `${body.gear}`;
    t.rpm = on ? body.rpm : 0;
    t.rev = Math.min(1, t.rpm / REDLINE);
    t.throttle = body.throttle;
    t.brake = body.brake;
    t.handbrake = body.controls.handbrake || !on;
    t.steer = body.steer;
    t.gx = body.gx;
    t.gy = body.gy;
    t.slide = body.slide;
    t.aids = body.aids;
    t.lights = lights;
    t.left = model.pose.left;
    t.right = model.pose.right;
    // Where are we? Four times a second is as often as anybody asks.
    place.x = body.position.x;
    place.z = body.position.z;
    place.hx = nose.x;
    place.hz = nose.z;
    if (inDubai()) {
      place.street = navigation?.survey?.streetName(place.x,place.z) || (place.z < -6500 ? "Dubai Creek" : place.z < -4300 ? "Dubai International" : place.z > 5700 ? "Dubai Marina" :
        place.z > 3100 ? "Jumeirah" : place.z < -1500 ? "Zabeel" : "Downtown Dubai");
      if ((since += dt) > .25 && place.destination && navigation) {
        since = 0;
        place.left = navigation.route(place, place.destination, place.route);
      }
    } else if ((since += dt) > 0.25) {
      since = 0;
      // Two looks running must agree, or the sign flickers at every corner.
      const sign = roads.street(place.x, place.z, nose.x, nose.z, body.onDeck);
      if (sign === heard || !place.street) place.street = sign;
      heard = sign;
      place.left = roads.route(place.x, place.z, nose.x, nose.z, body.onDeck, place.route);
      if (on && !arrived && place.left >= 0 && place.left < 90) (arrived = true), deps.toast?.("Times Square", "Broadway and Seventh Avenue");
    }
    if (place.route.length > 1) (place.route[0] = place.x), (place.route[1] = place.z);
    t.street = place.street;
    t.toGo = place.left;
  }

  function noises(dt: number) {
    const on = state === "driving";
    if (!audio && (on || door > 0)) {
      const a = deps.audioOut?.();
      if (a) audio = createCarAudio(a.ctx, a.out);
    }
    if (!audio) return;
    const s = sound, b = body;
    s.on = on && b.damage < 1;
    s.rpm = b.rpm;
    s.throttle = on ? b.throttle : 0;
    s.brake = b.brake;
    s.forward = b.forward;
    s.slide = b.slide;
    s.grounded = b.grounded;
    s.shifting = b.shifting > 0;
    s.paved = 1 - model.pose.grass;
    s.cabin = on && camera.view === "inside" && door < 0.05;
    if (!on) s.horn = false;
    s.blink = model.pose.left + model.pose.right > 0;
    audio.update(s, dt);
  }

  function remember() {
    const c = parking.cars[parking.active];
    if (!c) return;
    c.position.copy(body.position); c.quaternion.copy(body.quaternion);
    c.damage = body.damage; c.dents.set(body.dents);
    c.syncBox();
  }

  function placeAt(x: number, z: number, y: number, dx: number, dz: number, keepDamage = false) {
    const damage = body.damage, dents = keepDamage ? body.dents.slice() : null;
    body.place(x, z, y, dx, dz);
    if (dents) { body.damage = damage; body.dents.set(dents); }
    aim(); camera.cut(body); since = 1;
    model.object.position.copy(body.position);
    model.object.quaternion.copy(body.quaternion);
    model.pose.dents.set(body.dents);
    remember();
  }

  // Give the hangar car its real pose before the first fleet swap or
  // cargo pickup. Its rigid body stays authoritative as city data streams.
  toHangar();
  remember();

  // The shared car and parked fleet have no dependency on Manhattan's roads.
  let fleet:Promise<void>|undefined;
  function prepareFleet(breathe:()=>Promise<void>){
    return fleet ??= (async()=>{
      await model.init({breathe,quality:deps.quality,scene:deps.sharedScene});
      if(street?.object){
        for(const distant of [false,true]){
          const shape=await model.makeParkedShape(breathe,distant);
          const view=new ParkedView(Math.max(CityParking.capacity,gulfParking.cars.length),shape,distant);
          // The first parked coupe otherwise links its instanced paint
          // during a visible frame. Both distances share this program.
          if(!distant) await compiled(renderer,breathe,[view.object.material],()=>[view.object],deps.sharedScene);
          curbViews.push(view);
          (deps.sharedScene ?? street.object).add(view.object);
        }
      }
      ready=true;
    })();
  }

  return {
    prepareFleet,
    renderer,
    // Both fleets retain their own parking poses and damage. Reuse the detailed car and cockpit.
    navigate(goal: NonNullable<Place["destination"]>) {
      if (place.destination?.name === goal.name && place.destination.x === goal.x && place.destination.z === goal.z) return;
      place.destination = goal;
      hud.setDestination(goal.name);
      since = 1;
    },
    setDubai(map?: HTMLCanvasElement, routes?: DubaiNavigation) {
      if (inDubai() === !!map) return;
      remember();
      parking = map ? gulfParking : nyParking;
      const parked = parking.cars[parking.active];
      model.setPaint(parked.paint);
      model.traffic = map ? null : street ?? null;
      const forward = nose.set(0, 0, -1).applyQuaternion(parked.quaternion);
      body.damage = parked.damage;
      body.dents.set(parked.dents);
      placeAt(parked.x, parked.z, parked.y+1, forward.x, forward.z, true);
      door = doorTo = helm = signal = dash = 0;
      place.route.length = 0;
      place.street = heard = "";
      place.dubai = map;
      navigation = routes;
      place.destination = map ? DUBAI_SITES[0] : undefined;
      place.left = -1;
      screen.refresh(!!map);
      hud.setDestination(place.destination?.name ?? "Times Square");
      pose(0);
      telemetry(0);
    },
    gulfParking,
    get vehicleId() { return parking.active; },
    get fleetCars() { return parking.cars; },
    get suspended() { return parking.cars[parking.active]?.suspended ?? false; },
    distanceToSquare(id: number) {
      const p = parking.cars[id];
      return p ? Math.hypot(p.x - TIMES_SQUARE.x, p.z - TIMES_SQUARE.z) : Infinity;
    },
    nearestCityCar(p: {x: number; z: number}) { return parking.nearest(p); },
    pickupNear(p: {x: number; y: number; z: number}) { return parking.nearest(p, true, p.y)?.id ?? null; },
    selectParked(id: number) {
      const other = parking.cars[id];
      if (state !== "parked" || !ready || !other) return false;
      if (id === parking.active) return true;
      remember();
      // Mark the new car active before placing the wheels, so its own collider cannot become its roof.
      parking.active = id;
      parking.updateObstacles();
      nose.set(0, 0, -1).applyQuaternion(other.quaternion);
      body.place(other.x, other.z, other.y + .12, nose.x, nose.z);
      if (other.suspended) { body.position.copy(other.position); body.quaternion.copy(other.quaternion); }
      body.damage = other.damage; body.dents.set(other.dents);
      model.setPaint(other.paint);
      model.object.position.copy(body.position); model.object.quaternion.copy(body.quaternion);
      model.object.updateMatrixWorld(true);
      model.pose.dents.set(body.dents);
      door = doorTo = helm = signal = dash = 0;
      lights = false; since = 1;
      aim(); pose(0); telemetry(0); remember();
      return true;
    },
    syncParkedPose(id: number, position: Vector3, quaternion: Quaternion, suspended: boolean, enclosed = false) {
      const c = parking.cars[id];
      if (!c) return;
      const changed = c.suspended !== suspended;
      c.suspended = suspended;
      c.enclosed = suspended && enclosed;
      c.position.copy(position); c.quaternion.copy(quaternion); c.syncBox();
      if (changed || !suspended) parking.updateObstacles();
      if (id !== parking.active) return;
      body.position.copy(position); body.quaternion.copy(quaternion);
      model.object.position.copy(position); model.object.quaternion.copy(quaternion);
      if (!c.enclosed) model.object.updateMatrixWorld(true);
    },
    object: model.object as Object3D,
    /** For `light.shadowCaster`: a light stand-in that follows the car. */
    caster: model.caster as Object3D,
    position: body.position as Vector3,
    quaternion: body.quaternion as Quaternion,
    get velocity(): Vector3 {
      return state === "driving" ? body.velocity : still;
    },
    tele: tele as Readonly<CarTele>,
    /** For tests and the lab. */
    body,
    get roads() { return roads; },
    route: place.route,
    model,
    get state() {
      return state;
    },
    get ready() {
      return ready;
    },
    get view(): View {
      return camera.view;
    },
    set view(v: View) {
      camera.view = v;
    },
    /** The camera is inside or on the bodywork: draw `object` last, with a near plane of its own. */
    get close() {
      return state === "driving" && camera.close;
    },
    /** Slow enough to step out of, and upright. */
    get canLeave() {
      return body.atRest && !body.tipped;
    },
    /** 0 shut .. 1 open; `open` starts it moving. */
    get door() {
      return door;
    },
    open(on: boolean) {
      if ((doorTo > 0) === on) return;
      doorTo = on ? 1 : 0;
      if (on) noises(0.001), audio?.door(true);
    },

    /** Build it, once the world stands (the city's plan has to be there). Never blocks longer than `breathe` allows. */
    async init(breathe: () => Promise<void>) {
      await prepareFleet(breathe);
      roads = await Roads.make(deps.plan(), breathe);
      await breathe();
      chart = new Chart(roads);
      // The intercity return can prepare New York while the Dubai fleet is
      // active. Leave the current rigid body, navigation and camera alone.
      nyParking.init(street?.takeCurb ? street as ParkingStreet : undefined, {x:CAR_BAY.x,y:FIELD.elevation,z:CAR_BAY.z,angle:Math.PI});
      if (inDubai()) return;
      // Also refresh the route of a car already driving out of Idlewild.
      screen.refresh();
      since = 1;
      telemetry(0);
    },

    /** Somebody is at the wheel: the camera comes over from where it is. */
    start(cam: PerspectiveCamera | null) {
      state = "driving";
      signal = 0;
      stuck = 0;
      if (cam) camera.start(cam, body);
      hud.show(true);
      audio?.chime(true);
    },
    /** Parked where it stands. */
    stop() {
      state = "parked";
      signal = 0;
      Object.assign(body.controls, { steer: 0, go: 0, back: 0, handbrake: true });
      hud.show(false);
      audio?.chime(false);
    },

    /** One step. `input` null: nobody is at the wheel (it still stands, rolls and can be pushed). */
    update(dt: number, input: Input | null, _time: number) {
      if (!ready) return;
      if (dt <= 0) return void audio?.update(sound, 0);
      clock += dt;
      const was = door, on = state === "driving";
      if (on && input) keys(dt, input);
      // Parked and still, it sleeps.
      if (!this.suspended && (on || body.velocity.lengthSq() > 0.002)) {
        body.update(dt);
        remember();
      }
      aim();
      pose(dt);
      if (was > 0 && door === 0) audio?.door(false);
      telemetry(dt);
      noises(dt);
      model.object.position.copy(body.position);
      model.object.quaternion.copy(body.quaternion);
      hud.cabin(camera.view === "inside");
      if (on) hud.drive(dt, tele, place, chart, say());
    },

    /** Other drivers brake for the car, or for the one who left it (`foot`: him, or null while driving). */
    warn(foot: Vector3 | null) {
      if (!street || inDubai()) return;
      if (this.suspended && !foot) { street.obstacle = null; return; }
      const h = hazard;
      // One hazard at a time: the walker while anything is close to him, else the car, which may be standing in a lane.
      if (foot && (this.suspended || street.near(foot.x, foot.z, 22, movers) > 0)) {
        (h.x = foot.x), (h.z = foot.z), (h.r = 0.6), (h.vx = h.vz = 0), (h.hx = h.hz = 0.4), (h.angle = 0);
      } else {
        const v = state === "driving" ? body.velocity : still;
        (h.x = body.position.x), (h.z = body.position.z), (h.r = 2.6), (h.vx = v.x), (h.vz = v.z), (h.hx = SPEC.length / 2), (h.hz = SPEC.width / 2), (h.angle = Math.atan2(-nose.z, nose.x));
      }
      street.obstacle = h;
    },

    /** He is aboard his ship again: nobody to brake for. */
    away() {
      if (street) street.obstacle = null;
    },

    /** Place the camera (its field of view and near plane too). After `update`; dt 0 while paused. */
    cameraPose(cam: PerspectiveCamera, dt: number) {
      camera.place(cam, body, dt, clock);
    },

    /** Before every frame that is drawn on the Earth, once the camera is placed. `marked`: show the way to it. */
    beforeRender(cam: PerspectiveCamera, dt: number, marked: boolean) {
      if (!ready) return;
      for (const view of curbViews) view.update(cam, parking);
      const near = tmp.copy(cam.position).sub(body.position).length();
      if (body.damage >= 1) {
        hazards = (hazards + dt) % 0.78;
        model.pose.left = model.pose.right = hazards < 0.39 ? 1 : 0;
      }
      if (!inDubai() && street?.bonnetSteam) {
        tmp.set(0.16, 0.72, -1.6).applyQuaternion(body.quaternion).add(body.position);
        street.bonnetSteam(tmp.x, tmp.y, tmp.z, this.suspended ? 0 : body.damage);
      }
      const enclosed = parking.cars[parking.active].enclosed;
      model.caster.visible = !enclosed;
      if (enclosed) model.object.visible = false;
      else model.update(cam.position, camera.view === "inside" && state === "driving", this.suspended);
      const h = Math.abs(body.position.x - HANGAR.x) < HANGAR.hx && Math.abs(body.position.z - HANGAR.z) < HANGAR.hz;
      deps.airport?.carAt(h && !this.suspended ? body.position.x : null, body.position.z, Math.atan2(-nose.z, nose.x));
      if (near < 5 && dash > 0.02) screen.update(dt, tele, place, chart);
      hud.mark(marked && (!inDubai() || near < 125) && near > 14 ? body.position : null, cam, near);
    },

    /** Point of the car's frame → world. */
    toWorld(p: Vector3) {
      return p.applyQuaternion(body.quaternion).add(body.position);
    },
    traceShot(from: ShotPoint, to: ShotPoint) {
      if (!ready) return Infinity;
      shotInverse.copy(body.quaternion).invert();
      shotStart.copy(from).sub(body.position).applyQuaternion(shotInverse);
      shotTravel.copy(to).sub(from).applyQuaternion(shotInverse);
      return boxFraction(shotStart.x, shotStart.y - SPEC.height / 2, shotStart.z - (SPEC.tail + SPEC.nose) / 2,
        shotTravel.x, shotTravel.y, shotTravel.z, SPEC.width / 2, SPEC.height / 2, SPEC.length / 2);
    },
    damageBy(power: number, point?: ShotPoint) {
      if (!ready) return false;
      let wrecked = false;
      if (point) {
        shotStart.copy(point).sub(body.position).applyQuaternion(shotInverse.copy(body.quaternion).invert());
        wrecked = body.damageBy(power, shotStart.x, shotStart.z);
      } else wrecked = body.damageBy(power);
      model.pose.dents.set(body.dents);
      remember();
      return wrecked;
    },
    recover,
    /** Anywhere (tests, restarts): nose along (dx, dz), on what is under height y. */
    placeAt,

    /** Leaving the Earth: engine off, back in the hangar. */
    reset() {
      if (!ready) return;
      state = "parked";
      door = doorTo = signal = helm = 0;
      lights = arrived = false;
      hud.show(false);
      hud.mark(null, null as never, 0);
      if (street) street.obstacle = null;
      audio?.stop();
      audio = null;
      parking.reset();
      model.setPaint(parking.cars[0].paint);
      toHangar(); remember();
      since = 1;
    },
    dispose() {
      this.reset();
      if (street?.carPark === parking) street.carPark = null;
      for (const view of curbViews) view.dispose();
      hud.dispose();
      model.dispose();
      screen.texture.dispose();
    },
  };
}
const clampGrass = (grip: number) => (grip < 0.8 ? 1 : 0);
/** The driver's hips and wheel, for whoever sits him down. */
export const DRIVER = { hip: SEAT.hip, wheel: { x: SEAT.wheel.x - SEAT.hip.x, y: SEAT.wheel.y - SEAT.hip.y, z: SEAT.wheel.z - SEAT.hip.z, rake: SEAT.wheel.tilt, radius: SEAT.wheel.radius } } as const;
