import type { ActionPrompt } from "../ui/contextHud";
import { Group, type LOD, Quaternion, Vector3, Vector4, type Object3D, type PerspectiveCamera, type Scene } from "three";
import type { Input } from "../engine/input";
import { cityEdge, FIELD } from "./layout";
import { Astronaut, EARTH_GAIT, type EvaWorld } from "../eva/astronaut";
import type { EvaHooks } from "../eva/eva";
import { seatedPose, type Suit } from "../eva/suit";
import { HIPS_UP, type Person, type PersonPose } from "../person";
import type { BellyHardware } from "../ship/gear";
import { DRIVER, SEAT, SPEC, type Car } from "./car";
import { DriverArms } from "./car/hands";
import type { Excursion } from "./dubai/excursion";
import type { Helicopter } from "./helicopter";
import { Ground } from "./ground";
import { waveHeight } from "./water/waves";
import { halfBeam, LADDER_TOP, makeSwimLadder } from "./swimLadder";
import type { SolidBox, Solids } from "./types";

/**
 * The astronaut walks on a sphere (it was written for the Moon). Here that
 * sphere is so large (10,000 km) that it is flat to a micron, with its centre
 * straight down: the walker's own frame is the world's, shifted by R in y.
 */
const R = 1e7;
/** Deepest suitable place to step out of the car (m). */
const WADE = 1.0;
/** At home he may run: 6 m/s, a quick man in light clothes. */
const GAIT = { ...EARTH_GAIT, lope: 6, accel: 9 };
/** How near the car's side he must be to take it, and how far out of its flank he steps out. */
const REACH = 1.8, SIDE = 1.0;
/** Beside the ramp's foot: the shot while the way down is scripted. */
const RAMP_SHOT = new Vector3(8, -7.2, -1.5);

const CITY_DRIVE = { key: "G", text: "Drive city car" };
const BOARD = { key: "G", text: "Board the Lazarus" }, DRIVE = { key: "G", text: "Drive" }, OUT = { key: "G", text: "Get out" };
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export type WalkState = "aboard" | "exiting" | "descending" | "walking" | "boarding" | "toCar" | "entering" | "driving" | "leaving" | "helicopter" | "excursion" | "ladderDown" | "ladderUp";

/**
 * Out of the ship on the Earth: down the ramp, a walk in real gravity, into the car and out of it wherever he likes,
 * and back aboard. Who is where is decided here and nowhere else.
 */
export class EarthWalk {
  helicopter?: Helicopter;
  excursion?: Excursion;
  state: WalkState = "aboard";
  readonly astro: Astronaut;
  prompt: ActionPrompt | null = null;
  private frame = new Group();
  private waypoints: Vector3[] = [];
  private hit = Ground.hit();
  private boxes: SolidBox[] = [];
  private legs: { at: Vector3; r: number }[];
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private wakes = Array.from({ length: 4 }, () => new Vector4(0, 0, -100, 0));
  private nextWake = 0;
  private lastWake = -100;
  /** The walker's position in the world (the driver's, at the wheel). */
  readonly position = new Vector3();
  /** Set once it is built: without one there is nothing to drive. */
  car: Car | null = null;
  /** His hands as he sees them at the wheel. */
  private arms: DriverArms | null = null;
  private time = 0;
  /** Whole man, or the space suit he replaces: a person moves himself. */
  groundStep?: (strength: number, soft: boolean) => void;
  waterStep?: (strength: number, entry: boolean) => void;
  private person: Person | null;
  private body: PersonPose = { mode: "idle", speed: 0, phase: NaN, turn: 0, steer: 0, look: { yaw: 0, pitch: 0 } };
  /** Seconds into getting in or out, and where that began (the car's frame). */
  private t = 0;
  private from = new Vector3();
  private q = new Quaternion();
  private told = false;
  private heading = 0;
  private ladder?: ReturnType<typeof makeSwimLadder>;
  private ladderStart = new Vector3();
  private ladderTop = new Vector3();
  private ladderFoot = new Vector3();

  constructor(
    scene: Scene,
    private ground: Ground,
    private solids: Solids,
    private ship: Object3D,
    private belly: BellyHardware,
    private suit: Suit,
    private hooks: EvaHooks,
  ) {
    this.frame.position.y = -R;
    scene.add(this.frame);
    this.legs = belly.feet.map(() => ({ at: new Vector3(), r: 0.95 }));
    const world: EvaWorld = {
      groundRadius: (p, step) => this.groundRadius(p, step),
      obstacles: () => this.legs,
      waterRadius: (p, time) => this.waterRadius(p, time),
    };
    this.astro = new Astronaut(suit, world, {
      footstep: (s, at) => {
        if (this.ground.waterAt(at.x, at.z) - (at.y - R) > 0.09) return this.splash(s * 0.45, false);
        if (this.groundStep) this.groundStep(s, cityEdge(at.x, at.z) < 0 && Math.hypot(at.x - FIELD.center.x, at.z - FIELD.center.z) > FIELD.half.x);
        else hooks.sound.footstep(s);
      },
      land: (v) => hooks.sound.landThud(v),
      flagThud: () => {},
      waterStroke: (s, entry) => this.splash(s, entry),
    }, GAIT);
    this.person = "pose" in suit ? (suit as Person) : null;
    if (this.person) Object.assign(this.person.wheel, DRIVER.wheel);
  }

  get active() {
    return this.state !== "aboard";
  }

  /** Four recent entry, wading or paddle disturbances for the existing water pass. */
  get waterWakes() {
    return this.active && this.time - this.lastWake < 2.6 ? this.wakes : undefined;
  }

  private splash(strength: number, entry: boolean) {
    const a = this.astro;
    const side = entry ? 0 : this.nextWake % 2 ? -0.29 : 0.29;
    this.wakes[this.nextWake].set(a.position.x - a.facing.z * side, a.position.z + a.facing.x * side, this.time, strength);
    this.nextWake = (this.nextWake + 1) % this.wakes.length;
    this.lastWake = this.time;
    this.waterStep?.(strength, entry);
  }

  /** The camera follows the walker. */
  get onFoot() {
    return this.state === "descending" || this.state === "walking" || this.state === "boarding" || this.state === "toCar" || this.state === "ladderDown" || this.state === "ladderUp";
  }

  /** The car has the camera and the keys: getting in, at the wheel, getting out. */
  get driving() {
    return this.state === "entering" || this.state === "driving" || this.state === "leaving";
  }

  /** Metres per second over the ground, on foot or on wheels. */
  get velocity(): Vector3 {
    if (this.excursion) return this.excursion.velocity;
    if (this.state === "helicopter") return this.helicopter!.flight.velocity;
    return this.driving && this.car ? this.car.velocity : this.astro.velocity;
  }

  /** Back in the seat at once (restart, leaving). */
  reset(keepCar = false) {
    this.excursion = undefined;
    if (this.state !== "aboard") this.stow();
    if (!keepCar) this.car?.reset();
    this.told = false;
    this.state = "aboard";
    this.prompt = null;
    this.lastWake = -100;
    for (const w of this.wakes) w.z = -100;
    this.belly.rampTarget = 0;
  }

  /** Back in his seat. A person is only for outside: the ship has its own man in the suit. */
  private stow() {
    this.hooks.seat();
    this.ladder?.root.removeFromParent();
    this.arms?.show(false);
    this.car?.away();
    this.person?.root.removeFromParent();
  }

  boardExcursion(vehicle: Excursion, quick: boolean) {
    this.arms?.show(false);
    this.suit.root.removeFromParent();
    this.state = "excursion";
    this.prompt = null;
    this.excursion = vehicle;
    vehicle.board(quick);
    if (this.person) vehicle.takePilot?.(this.person);
    this.position.copy(vehicle.position);
  }

  startAt(x:number,z:number,lookX:number,lookZ:number,y=7) {
    this.frame.add(this.suit.root);
    this.suit.root.visible = true;
    this.position.set(x, this.ground.footing(x,z,y,this.hit), z);
    const at = this.tmp.copy(this.position);
    at.y += R;
    this.astro.firstPerson = this.astro.scripted = false;
    this.astro.camPitch = .115;
    this.person?.setHeadVisible(true);
    this.astro.place(at,this.tmp2.set(lookX,at.y,lookZ));
    this.state = "walking";
  }

  exit(afloat = false) {
    if (this.state !== "aboard") return;
    if (afloat) {
      this.ladder ??= makeSwimLadder();
      this.ship.add(this.ladder.root);
      this.ladder.ladder.scale.y = 0.04;
      this.ship.updateMatrixWorld(true);
      this.ladderEnds();
      this.frame.add(this.suit.root);
      this.suit.root.visible = true;
      this.astro.place(this.ladderTop, this.toWalk(this.tmp.copy(LADDER_TOP).setX(LADDER_TOP.x - 1)));
      this.t = 0;
      this.state = "ladderDown";
      this.hooks.sound.rampMotor(1.1);
      this.hooks.toast("Water ladder", "Swim with WASD · return to the ladder and press G to board");
      return;
    }
    this.state = "exiting";
    this.belly.rampTarget = 1;
    this.hooks.sound.rampMotor(2.5);
    this.hooks.toast("Ramp down", "Mind the step: you weigh six times what you did on the Moon");
  }

  /** `cam`: the game's camera, for the car to take over from where it is. */
  update(dt: number, input: Input | null, time: number, cam: PerspectiveCamera | null = null) {
    this.car?.update(this.state === "aboard" ? 0 : dt, this.state === "driving" ? input : null, time);
    if (this.excursion) {
      const vehicle = this.excursion;
      const exit = input && dt > 0 ? vehicle.tick(dt,input) : undefined;
      this.position.copy(vehicle.position);
      if (exit) {
        this.excursion = undefined;
        this.startAt(exit.x,exit.z,exit.x+Math.sin(vehicle.heading),exit.z-Math.cos(vehicle.heading),exit.y);
      }
      return;
    }
    if (this.state === "helicopter") {
      const h = this.helicopter!;
      h.update(dt,input);
      this.position.copy(h.flight.position);
      this.prompt = null;
      if (dt > 0 && input?.justPressed("KeyG")) {
        if (h.flight.safeExit) this.leaveHelicopter(h);
        else this.hooks.toast("Stay aboard", "Land, stop and wait for the rotor to wind down");
      }
      return;
    }
    if (this.state === "aboard" || dt <= 0) return;
    this.time = time;
    // Fetched and compiled while he walks over.
    if (!this.arms && this.person && this.car?.ready &&
        (this.driving || this.position.distanceToSquared(this.car.position)<24**2 ||
         this.car.fleetCars.some(c=>c.position.distanceToSquared(this.position)<24**2))) this.arms = new DriverArms(this.car.renderer, this.person, this.car.model);
    if (this.driving) return this.ride(dt, input);
    this.ship.updateMatrixWorld(true);
    if (this.state === "ladderDown" || this.state === "ladderUp") return this.climb(dt);
    if (this.state === "exiting") {
      if (this.belly.ramp > 0.98) {
        const hatch = this.toWalk(this.belly.hatch(new Vector3())), foot = this.toWalk(this.belly.rampFoot(new Vector3()));
        this.suit.root.removeFromParent();
        this.frame.add(this.suit.root);
        this.suit.root.visible = true;
        hatch.setLength(this.groundRadius(hatch, 3));
        this.astro.place(hatch, foot);
        this.position.copy(this.astro.position);
        this.position.y -= R;
        this.waypoints = [foot.clone(), foot.clone().add(this.tmp.subVectors(foot, hatch).setY(0).setLength(3))];
        this.astro.scripted = true;
        this.state = "descending";
      }
      return;
    }
    const a = this.astro;
    this.belly.feet.forEach((f, i) => this.legs[i].at.copy(this.toWalk(this.tmp.copy(f))));
    this.t += dt;
    if (this.state !== "walking") {
      this.follow();
      if (!this.active) return;
    }
    a.update(dt, input, time);
    this.blockers();
    this.suit.root.position.copy(a.position);
    this.position.copy(a.position);
    this.position.y -= R;
    this.person?.setHeadVisible(!a.firstPerson);
    this.car?.warn(this.position);
    if (this.state === "toCar" && !this.waypoints.length) return this.enter(cam);

    const ladderOut = !!this.ladder?.root.parent;
    const atLadder = ladderOut && this.ladderFoot.distanceToSquared(a.position) < 2.2 ** 2;
    const near = this.state === "walking" && (ladderOut ? atLadder : this.toWalk(this.belly.rampFoot(this.tmp)).distanceTo(a.position) < 5 || this.onRamp(a.position));
    const available = !near && this.state === "walking" && !a.swimming;
    if (available && this.helicopter?.near(this.position)) {
      this.prompt = {key:"G",text:"Board the Black Hawk"};
      if (input?.justPressed("KeyG")) {
        this.boardHelicopter();
      }
      return;
    }
    const drive = available && this.byCar();
    const other = available && !drive ? this.car?.pickupNear(this.position) ?? null : null;
    this.prompt = near ? BOARD : drive || other === 0 ? DRIVE : other !== null ? CITY_DRIVE : null;
    if (input?.justPressed("KeyG") && (drive || (other !== null && this.car?.selectParked(other)))) this.toCar();
    if (near && input?.justPressed("KeyG")) {
      if (atLadder) {
        this.ladderStart.copy(a.position);
        this.t = 0;
        this.prompt = null;
        this.state = "ladderUp";
        return;
      }
      const hatch = this.toWalk(this.belly.hatch(new Vector3())), foot = this.toWalk(this.belly.rampFoot(new Vector3()));
      this.waypoints = this.onRamp(a.position) ? [hatch] : [foot, hatch];
      a.scripted = true;
      this.state = "boarding";
    }
  }

  boardHelicopter() {
    const h=this.helicopter!;
    h.board(); this.state="helicopter"; this.prompt=null;
    this.position.copy(h.flight.position);
  }

  private leaveHelicopter(h: Helicopter) {
    const eye = this.astro, door = h.door(this.tmp), at = this.tmp2;
    let clear = false;
    // Step through the pilot's door, checking both the threshold and the place where the boots land.
    for (const along of [0,.55,-.55]) {
      for (const out of [.35,.85]) {
        at.set(out,0,along*out/.85).applyQuaternion(h.flight.quaternion).add(door);
        const support = this.ground.at(at.x,at.z,door.y-.9,this.hit);
        const wetExit = h.flight.surface === "water" && support.kind === "water";
        clear = (wetExit || (support.kind !== "water" && Math.abs(support.y-door.y)<.72 && support.normal.y>.72))
          && !this.walled(at.x,support.y,at.z);
        if (!clear) break;
        at.y = support.y+R+.04;
      }
      if (clear) break;
    }
    if (!clear) {
      this.hooks.toast("Door obstructed", "Roll the aircraft to clear, level footing");
      return;
    }
    h.leave();
    this.frame.add(this.suit.root);
    this.suit.root.visible = true;
    const look = this.from.set(0,0,-1).applyQuaternion(h.flight.quaternion).setY(0).add(at);
    eye.place(at,look);
    eye.firstPerson = h.inside;
    this.position.copy(at); this.position.y -= R;
    this.state = "walking";
  }

  private ladderEnds() {
    this.toWalk(this.ladderTop.copy(LADDER_TOP).setX(LADDER_TOP.x + .32));
    this.ladderFoot.copy(this.ladderTop);
    const { x, z } = this.ladderFoot;
    const level = this.ground.waterAt(x, z);
    const surface = level === 0 ? waveHeight(x, z, this.time) : level;
    const bed = this.ground.footing(x, z, surface - 1.4, this.hit);
    this.ladderFoot.y = R + Math.max(surface - 1.38, bed);
  }

  private climb(dt: number) {
    this.t += dt;
    this.ladderEnds();
    const up = this.state === "ladderUp", a = this.astro, b = this.body;
    const wait = up ? 0 : .6, seconds = Math.max(1.6, this.ladderTop.distanceTo(this.ladderFoot) / 1.8);
    const k = smooth(0, 1, (this.t - wait) / seconds);
    this.ladder!.ladder.scale.y = up ? 1 : Math.max(.04, smooth(0, .65, this.t));
    a.position.lerpVectors(this.ladderFoot, this.ladderTop, up ? k : 1 - k);
    if (up) a.position.lerp(this.ladderStart, 1 - smooth(0, .5, this.t));
    a.velocity.set(0, 0, 0);
    a.swimming = false;
    a.facing.copy(this.ship.localToWorld(this.tmp.copy(LADDER_TOP).setX(LADDER_TOP.x - 1))).sub(this.ship.localToWorld(this.tmp2.copy(LADDER_TOP))).setY(0).normalize();
    a.camHeading.copy(a.facing);
    this.suit.root.position.copy(a.position);
    this.suit.root.rotation.set(0, Math.atan2(-a.facing.x, -a.facing.z), 0);
    b.mode = "climb";
    b.phase = (a.position.y - this.ladderTop.y) * Math.PI / .32;
    b.speed = b.steer = b.turn = b.look.yaw = b.look.pitch = 0;
    this.person?.pose(b, dt);
    this.person?.setHeadVisible(!a.firstPerson);
    this.position.copy(a.position);
    this.position.y -= R;
    if (k < 1) return;
    if (up) {
      this.stow();
      this.state = "aboard";
      this.hooks.toast("Aboard", "Hold Space to lift off");
    } else {
      a.onGround = false;
      this.state = "walking";
    }
  }

  // ---------------------------------------------------------------- the car
  /** Near enough to the car, and not on its roof, to get in. */
  private byCar() {
    const c = this.car;
    if (!c?.ready || c.suspended || !c.canLeave) return false;
    const p = this.inCar(this.tmp2.copy(this.position));
    return Math.abs(p.y) < 1.2 && Math.max(Math.abs(p.x) - SPEC.width / 2, Math.abs(p.z) - SPEC.length / 2) < REACH;
  }

  /** A world point in the car's frame. */
  private inCar(p: Vector3) {
    const c = this.car!;
    return p.sub(c.position).applyQuaternion(this.q.copy(c.object.quaternion).invert());
  }
  private fromCar(x: number, z: number) {
    const p = this.car!.toWorld(new Vector3(x, 0, z));
    p.y += R;
    return p;
  }

  /** Round the nearer end of the car, if he's on the wrong side of it, to the driver's door. */
  private toCar() {
    const p = this.inCar(this.tmp2.copy(this.position)), end = (p.z < 0 ? -1 : 1) * (SPEC.length / 2 + 0.65), out = SPEC.width / 2 + 0.65;
    this.waypoints = [];
    if (p.x > -SPEC.width / 2) {
      if (p.x > SPEC.width / 2 && Math.abs(p.z) < SPEC.length / 2 + 0.4) this.waypoints.push(this.fromCar(out, end));
      this.waypoints.push(this.fromCar(-out, end));
    }
    this.waypoints.push(this.fromCar(SEAT.door.x, SEAT.door.z));
    this.astro.scripted = true;
    this.state = "toCar";
    this.t = 0;
  }

  /** At the door: from here to the seat, in the car's own frame, so that it holds on a slope too. */
  private enter(cam: PerspectiveCamera | null) {
    const c = this.car!, { root } = this.suit;
    this.from.copy(this.inCar(this.tmp2.copy(this.position)));
    this.heading = Math.atan2(-this.astro.facing.x, -this.astro.facing.z) - Math.atan2(-this.ahead().x, -this.ahead().z);
    root.removeFromParent();
    c.object.add(root);
    this.state = "entering";
    this.t = 0;
    this.prompt = null;
    this.astro.scripted = false;
    if (this.astro.firstPerson) c.view = "inside";
    else if (c.view === "inside") c.view = "chase";
    c.open(true);
    if (cam) c.start(cam);
    this.sit(0, 0);
  }
  private ahead() {
    return this.tmp.set(0, 0, -1).applyQuaternion(this.car!.object.quaternion);
  }

  /** Between standing at the door (k 0) and seated (k 1): down and sideways, hips first, then the legs swing in. */
  private sit(k: number, dt: number) {
    const { root } = this.suit, s = SEAT.hip, turn = Math.atan2(Math.sin(this.heading), Math.cos(this.heading)) * (1 - smooth(0, 0.5, k));
    const e = smooth(0.12, 1, k), low = smooth(0.05, 0.7, k), down = s.y - (this.person ? HIPS_UP : this.suit.dims.pelvis);
    root.position.set(this.from.x + (s.x - this.from.x) * e, this.from.y + (down - this.from.y) * low, this.from.z + (s.z - this.from.z) * smooth(0, 0.6, k));
    root.quaternion.setFromAxisAngle(this.tmp.set(0, 1, 0), turn + 0.5 * Math.sin(Math.PI * Math.min(1, k)));
    root.scale.setScalar(1);
    const c = this.car!, b = this.body;
    if (!this.person) {
      if (k > 0.3) seatedPose(this.suit);
      return;
    }
    b.mode = k < 0.18 ? "idle" : k < 0.96 ? "sit" : "drive";
    b.speed = k >= 0.96 ? Math.abs(c.tele.speed) : 0;
    b.phase = NaN;
    b.turn = 0;
    b.steer = Math.max(-1.9, Math.min(1.9, c.model.pose.helm));
    b.look.yaw = -c.tele.steer * 0.5;
    b.look.pitch = 0;
    this.person.pose(b, dt);
    const inside = c.view === "inside" && c.close;
    this.person.setHeadVisible(!inside);
    this.arms?.show(inside && k > 0.3, this.time);
    this.plain(!inside && k >= 1);
  }

  /** Behind tinted glass from the chase camera he is a few dozen pixels: his plain figure then starts at 3 m, not across the airfield. */
  private plain(on: boolean) {
    const lod = this.person?.root.children.find((o) => (o as LOD).isLOD) as LOD | undefined, far = lod?.levels[2];
    if (!far) return;
    this.farFrom ??= far.distance;
    far.distance = on ? 3 : this.farFrom;
  }
  private farFrom: number | null = null;

  private ride(dt: number, input: Input | null) {
    const c = this.car!;
    this.t += dt;
    this.prompt = null;
    if (this.state === "entering") {
      this.sit(Math.min(1, Math.max(0, (this.t - 0.45) / 0.85)), dt);
      if (this.t > 1.15) c.open(false);
      if (this.t > 1.35) {
        this.state = "driving";
        if (c.state !== "driving") c.start(null);
        if (!this.told) {
          this.told = true;
          if (this.ground.height.region === "dubai") this.hooks.toast("Dubai", c.vehicleId === 0 ? "Follow the apron exit south · U to select a destination" : "U to choose a route · G to park and step out");
          else this.hooks.toast("Manhattan", c.vehicleId === 0 ? "Out of the west door · follow the blue line to Times Square" : "G to park · U to select a destination");
        }
      }
    } else if (this.state === "driving") {
      this.sit(1, dt);
      if (c.canLeave && Math.abs(c.tele.speed) < 0.3 && c.tele.throttle < 0.05) this.prompt = this.t > 2.5 ? OUT : null;
      if (input?.justPressed("KeyG")) {
        if (c.canLeave) (this.state = "leaving"), (this.t = 0), c.stop(), c.open(true), this.exitAt();
        else this.hooks.toast(c.tele.speed > 1 || c.tele.speed < -1 ? "Stop first" : "On its side", c.tele.speed > 1 || c.tele.speed < -1 ? "S brakes, Space holds it" : "R puts it back on the road");
      }
    } else {
      this.sit(1 - Math.min(1, Math.max(0, (this.t - 0.3) / 0.8)), dt);
      if (this.t > 1.15) this.stepOut();
    }
    this.position.copy(c.position);
    if (this.state !== "walking") c.warn(null);
  }

  /** Where there is room to stand beside the car: his own side, else the other, else behind it. */
  private exitAt() {
    const spots: [number, number][] = [[SEAT.door.x, SEAT.door.z], [SPEC.width / 2 + SIDE, SEAT.door.z], [0, SPEC.length / 2 + SIDE], [0, -SPEC.length / 2 - SIDE]];
    for (const [x, z] of spots) {
      const p = this.fromCar(x, z), y = p.y - R, floor = this.ground.footing(p.x, p.z, y, this.hit);
      if (Math.abs(floor - y) > 0.9 || this.ground.waterAt(p.x, p.z) - floor > WADE || this.walled(p.x, floor, p.z)) continue;
      return void this.from.set(x, floor - y, z);
    }
    this.from.set(SEAT.door.x, 0, SEAT.door.z);
  }
  private walled(x: number, y: number, z: number) {
    const n = this.solids.query(x, z, 0.5, this.boxes);
    for (let i = 0; i < n; i++) {
      const b = this.boxes[i], c = Math.cos(b.angle), s = Math.sin(b.angle), dx = x - b.x, dz = z - b.z;
      if (y < b.y1 - 0.5 && y + 1.8 > b.y0 && Math.abs(dx * c - dz * s) < b.hx + 0.4 && Math.abs(dx * s + dz * c) < b.hz + 0.4) return true;
    }
    return false;
  }

  /** On his feet beside it, looking the way the camera looked. */
  private stepOut() {
    const c = this.car!, a = this.astro, at = this.fromCar(this.from.x, this.from.z), f = this.ahead(), { root } = this.suit;
    at.setLength(this.groundRadius(at, 1.2));
    root.removeFromParent();
    this.frame.add(root);
    a.place(at, f.setY(0).normalize().add(at));
    a.firstPerson = c.view === "inside";
    a.camPitch = a.firstPerson ? 0.05 : 0.2;
    c.open(false);
    this.person?.reset();
    this.person?.setHeadVisible(true);
    this.arms?.show(false);
    this.plain(false);
    this.state = "walking";
    this.position.copy(a.position);
    this.position.y -= R;
  }

  /** Solid walls and car bodies stop both walkers and swimmers. */
  private blockers() {
    const a = this.astro, car = this.car;
    if (a.swimming && this.ladder?.root.parent && Math.hypot(a.position.x - this.ship.position.x, a.position.z - this.ship.position.z) < 46) {
      // Keep the swimmer's head clear of the floating fuselage. Its wings
      // stand above the water and can be swum under.
      const p = this.ship.worldToLocal(this.tmp2.copy(a.position).setY(a.position.y - R));
      const beam = halfBeam(p.z);
      if (Math.abs(p.x) < beam) {
        this.ship.localToWorld(p.setX((p.x < 0 ? -1 : 1) * beam));
        a.position.x = p.x;
        a.position.z = p.z;
      }
    }
    if (car?.ready && !car.suspended && this.state !== "toCar") {
      // The car, wherever it was left: a box that leans with the road.
      const p = this.inCar(this.tmp2.copy(a.position).setY(a.position.y - R)), px = SPEC.width / 2 + 0.36 - Math.abs(p.x), pz = SPEC.length / 2 + 0.36 - Math.abs(p.z);
      if (px > 0 && pz > 0 && Math.abs(p.y) < 1.1) {
        if (px < pz) p.x += Math.sign(p.x || 1) * px;
        else p.z += Math.sign(p.z || 1) * pz;
        const w = car.toWorld(p);
        (a.position.x = w.x), (a.position.z = w.z);
      }
    }
    const n = this.solids.query(a.position.x, a.position.z, 1, this.boxes);
    const y = a.position.y - R;
    for (let i = 0; i < n; i++) {
      const b = this.boxes[i];
      if (y > b.y1 - 0.5 || y + 1.8 < b.y0) continue;
      const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = a.position.x - b.x, dz = a.position.z - b.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c, px = b.hx + 0.45 - Math.abs(lx), pz = b.hz + 0.45 - Math.abs(lz);
      if (px <= 0 || pz <= 0) continue;
      const ox = px < pz ? Math.sign(lx) * px : 0, oz = px < pz ? 0 : Math.sign(lz) * pz;
      a.position.x += ox * c + oz * s;
      a.position.z += -ox * s + oz * c;
    }
  }

  private follow() {
    const a = this.astro, target = this.waypoints[0];
    if (!target) {
      a.scripted = false;
      if (this.state === "descending") {
        this.state = "walking";
        this.hooks.toast("On foot", this.car?.ready ? "G at a car door to drive · F near the ship’s striped vehicle lift" : "WASD walk · Shift run · Space jump");
      } else if (this.state === "boarding") {
        this.stow();
        this.belly.rampTarget = 0;
        this.hooks.sound.rampMotor(2.5);
        this.state = "aboard";
        this.hooks.toast("Aboard", "Ramp up · hold Space to lift off");
      }
      return;
    }
    const to = this.tmp.subVectors(target, a.position).setY(0), d = to.length();
    // Something in the way (a wall, a parked van): after four seconds he is simply there.
    if (this.state === "toCar" && this.t > 4) return void (this.waypoints.length = 0);
    if (d < (this.state === "toCar" ? 0.18 : 0.35)) return void this.waypoints.shift();
    const v = Math.min(this.state === "toCar" ? 2.4 : 1.5, d * 4) / d, vy = a.velocity.y;
    a.velocity.set(to.x * v, vy, to.z * v);
  }

  /** Ship frame → the walker's frame. */
  private toWalk(p: Vector3) {
    this.ship.localToWorld(p);
    p.y += R;
    return p;
  }

  private onRamp(p: Vector3) {
    const l = this.ship.worldToLocal(this.tmp2.set(p.x, p.y - R, p.z));
    return this.belly.rampHeight(l.x, l.z) !== null;
  }

  private groundRadius(p: Vector3, step: number) {
    const y = p.y - R;
    let g = this.ground.footing(p.x, p.z, y + step - 2, this.hit);
    const l = this.ship.worldToLocal(this.tmp2.set(p.x, y, p.z));
    const h = this.belly.rampHeight(l.x, l.z);
    if (h !== null) {
      const ry = this.ship.localToWorld(l.setY(h)).y;
      if (ry <= y + step) g = Math.max(g, ry);
    }
    // Height above the centre → distance from it (the same to a micron out here).
    return Math.hypot(p.x, g + R, p.z);
  }

  private waterRadius(p: Vector3, time: number) {
    const level = this.ground.waterAt(p.x, p.z);
    if (p.y - R > level + 1.5 || this.ground.height.heightAt(p.x, p.z) >= level) return -Infinity;
    const y = level === 0 ? waveHeight(p.x, p.z, time) : level;
    return Math.hypot(p.x, R + y, p.z);
  }

  // A single short segment from the head keeps the follow camera on the
  // player's side of walls and shop ceilings, even when backing out.
  private clipCamera = (eye: Vector3) => {
    const a = this.astro.position, y = a.y - R + 1.55;
    const dx = eye.x-a.x, dy = eye.y-R-y, dz = eye.z-a.z;
    const n = this.solids.query(a.x,a.z,Math.hypot(dx,dz)+.35,this.boxes);
    let limit = 1;
    for (let k=0;k<n;k++) {
      const b = this.boxes[k];
      if (b.y1 < Math.min(y,y+dy)-.2 || b.y0 > Math.max(y,y+dy)+.2) continue;
      const c = Math.cos(b.angle), s = Math.sin(b.angle);
      const x = (a.x-b.x)*c-(a.z-b.z)*s, z = (a.x-b.x)*s+(a.z-b.z)*c;
      const u = dx*c-dz*s || 1e-9, v = dx*s+dz*c || 1e-9, w = dy || 1e-9;
      const x1=(-b.hx-.2-x)/u, x2=(b.hx+.2-x)/u;
      const z1=(-b.hz-.2-z)/v, z2=(b.hz+.2-z)/v;
      const y1=(b.y0-.2-y)/w, y2=(b.y1+.2-y)/w;
      const enter=Math.max(Math.min(x1,x2),Math.min(y1,y2),Math.min(z1,z2));
      const leave=Math.min(Math.max(x1,x2),Math.max(y1,y2),Math.max(z1,z2));
      if (enter>0 && enter<=leave && enter<limit) limit=enter;
    }
    if (limit<1) eye.set(a.x+dx*limit,R+y+dy*limit,a.z+dz*limit);
  };

  /** Return the lens for a head-and-shoulders shot, or keep the usual view in tight spaces. */
  portraitPose(cam: PerspectiveCamera, speaker?: {x:number; y:number; z:number; eyeHeight:number}) {
    const a = this.astro, p = this.position;
    if (this.state !== "walking" || a.firstPerson || a.swimming) return;
    if (speaker) {
      if (Math.hypot(speaker.x-p.x,speaker.z-p.z) <= .55) return;
      this.cameraPose(cam, speaker);
      this.tmp.set(speaker.x, speaker.y + speaker.eyeHeight - .078, speaker.z);
    } else {
      const {x,z} = a.facing;
      cam.position.set(p.x+1.26*x-.14*z, R+p.y+1.67, p.z+1.26*z+.14*x);
      this.clipCamera(cam.position);
      cam.position.y -= R;
      this.tmp.set(p.x, p.y+1.60, p.z);
    }
    const distance = cam.position.distanceTo(this.tmp);
    if (distance < .56) return;
    cam.up.set(0,1,0);
    cam.lookAt(this.tmp);
    return 2 * Math.atan(.266 / distance) * 180 / Math.PI;
  }

  cameraPose(cam: PerspectiveCamera, speaker?: {x:number; y:number; z:number; eyeHeight:number}) {
    const a = this.astro;
    if (!a.firstPerson && (this.state === "ladderDown" || this.state === "ladderUp")) {
      this.ship.localToWorld(cam.position.set(11.4, 2.3, -11.3));
      cam.up.set(0, 1, 0);
      cam.lookAt(this.tmp.copy(this.position).setY(this.position.y + .93));
      return;
    }
    if (!a.firstPerson && (this.state === "descending" || this.state === "boarding")) {
      this.ship.localToWorld(cam.position.copy(RAMP_SHOT));
      cam.position.y = Math.max(cam.position.y, this.ground.footing(cam.position.x, cam.position.z, cam.position.y, this.hit) + 1.5);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.tmp.set(this.position.x, this.position.y + 1.1, this.position.z));
      return;
    }
    if (speaker && !a.firstPerson && this.state === "walking") {
      // Ease over the shoulder in the normal follow camera. Frame the face
      // above the subtitles and keep the player's shoulder off centre.
      const p = this.position, dx = speaker.x-p.x, dz = speaker.z-p.z;
      const d = Math.hypot(dx,dz);
      if (d > .55) {
        const x = dx/d, z = dz/d;
        const back = Math.max(1.11,2.12-d);
        cam.position.set(p.x-x*back-z*.72,R+p.y+1.70,p.z-z*back+x*.72);
        this.clipCamera(cam.position);
        cam.position.y -= R;
        cam.up.set(0,1,0);
        cam.lookAt(speaker.x+z*.115,speaker.y+speaker.eyeHeight-.16,speaker.z-x*.115);
        return;
      }
    }
    a.cameraPose(cam, (p) => {
      const ground = this.groundRadius(p, 0.2);
      return a.swimming ? Math.max(ground, this.waterRadius(p, this.time)) : ground;
    }, this.ground.height.region === "dubai" ? this.clipCamera : undefined);
    // First person reads the helmet's place in the world; third person works in the walker's frame.
    if (!a.firstPerson) cam.position.y -= R;
    else if (a.swimming) {
      const p = this.tmp.set(cam.position.x, cam.position.y + R, cam.position.z);
      const water = this.waterRadius(p, this.time);
      if (Number.isFinite(water)) cam.position.y += Math.max(0, water + 0.08 - p.length());
    }
  }
}
