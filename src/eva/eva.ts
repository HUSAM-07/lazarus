import { Quaternion, Vector3, type Object3D, type PerspectiveCamera, type Scene } from "three";
import { HAB, type HabItem } from "../world/habitat";
import type { Input } from "../engine/input";
import type { MoonShape } from "../world/moon";
import type { LunarBase } from "../world/lunarBase";
import type { BellyHardware } from "../ship/gear";
import type { Suit } from "./suit";
import { Astronaut, EVA, Flag, Footprints, RegolithDust, type EvaWorld } from "./astronaut";

/**
 * The Lazarus's hull in its own frame (metres), for the EVA camera: its
 * footprint, and the belly plating's underside (the landing judge's belly
 * point is −4.2). Under the ship the camera stays below this, so climbing out
 * of the hatch or looking up from the deck never puts it inside the hull.
 */
const HULL_FOOTPRINT = { x: 27, zMin: -48.5, zMax: 51.5, top: 9.8 };
const BELLY_CEILING = -4.7;
/**
 * While the walk down (or up) the ramp is scripted, the camera holds a shot
 * from beside the ramp's foot: behind the astronaut there is only the inside
 * of the hull above and the underside of the ramp below.
 */
const RAMP_SHOT = new Vector3(7, -7.2, -0.5);

export type EvaState = "aboard" | "exiting" | "descending" | "walking" | "boarding";

export interface EvaHooks {
  /** The pilot's suit back in the seat. */
  seat(): void;
  sound: {
    footstep(s: number): void;
    landThud(v: number): void;
    breath(inhale: boolean, effort: number): void;
    quindar(on: boolean): void;
    flagThud(n: number): void;
    rampMotor(seconds: number): void;
  };
  toast(title: string, sub?: string): void;
}

/** Live suit telemetry for the EVA HUD (Apollo A7L/PLSS-style numbers). */
export interface SuitTelemetry {
  o2: number;
  pressure: number;
  co2: number;
  heart: number;
  battery: number;
  /** Metres to the ramp foot. */
  range: number;
  time: number;
  gait: Astronaut["gait"];
  speed: number;
}

/**
 * One trip outside: climbing down the ramp, walking, planting the flag and
 * climbing back in. The ship stays where it landed; the pilot's suit is the
 * same object that sits in the cockpit, reparented to the scene and back.
 */
export class Eva {
  state: EvaState = "aboard";
  readonly astro: Astronaut;
  readonly flag = new Flag();
  readonly prints = new Footprints();
  readonly dust: RegolithDust;
  /** The flag is in the ground (this mission), and where. */
  flagPlanted = false;
  readonly flagAt = new Vector3();
  /** If set, the flag may only go in within `r` of `at` (a mission's marked site). */
  flagSite: { at: Vector3; r: number } | null = null;
  /** Inside Tranquility Base's habitat (walking its deck), and the airlock cycle in progress. */
  inHab = false;
  private cycle: { t: number; into: boolean } | null = null;
  private habFloorR = 0;
  private habFocus: HabItem | null = null;
  private habEye = new Vector3();
  private habDir = new Vector3();
  private habQ = new Quaternion();
  /** What G / F would do right now (for the HUD prompt), or null. */
  prompt: { key: string; text: string } | null = null;
  readonly telemetry: SuitTelemetry = { o2: 100, pressure: 4.3, co2: 1.2, heart: 82, battery: 100, range: 0, time: 0, gait: "idle", speed: 0 };

  private t = 0;
  private breathT = 0;
  private inhale = true;
  private heart = 82;
  private waypoints: Vector3[] = [];
  private tmp = new Vector3();
  private camTmp = new Vector3();
  private tmp2 = new Vector3();
  /** groundRadius's own scratch (callers pass tmp/tmp2 around). */
  private gTmp = new Vector3();
  private obstacleList: { at: Vector3; r: number }[] = [];
  private legs: { at: Vector3; r: number }[] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()].map((at) => ({ at, r: 0.95 }));

  constructor(
    scene: Scene,
    private moon: MoonShape,
    private base: LunarBase,
    private shipRoot: Object3D,
    private belly: BellyHardware,
    private suit: Suit,
    private hooks: EvaHooks,
  ) {
    const world: EvaWorld = {
      groundRadius: (p, stepUp) => this.groundRadius(p, stepUp),
      obstacles: () => this.obstacles(),
    };
    this.astro = new Astronaut(suit, world, {
      footstep: (s, at) => {
        hooks.sound.footstep(s);
        if (this.inHab) return; // a deck, not regolith
        this.prints.add(at, this.astro.facing);
        this.dust.kick(at, this.astro.facing, 6 + Math.round(10 * s), 0.6 + this.astro.velocity.length() * 0.4);
      },
      land: (v) => {
        hooks.sound.landThud(v);
        if (this.inHab) return;
        this.dust.kick(this.astro.position, this.astro.facing, 18, 0.8 + v * 0.4);
        this.prints.add(this.astro.position, this.astro.facing);
      },
      flagThud: (n) => {
        hooks.sound.flagThud(n);
        this.flag.drive();
        this.dust.kick(this.flagAt, this.astro.facing, 8, 0.4);
        if (n === 3) {
          this.flagPlanted = true;
          hooks.sound.quindar(true);
          // A mission announces it itself; in free flight, say it here.
          if (!this.flagSite) hooks.toast("Flag planted", "Magnificent desolation");
          setTimeout(() => hooks.sound.quindar(false), 1600);
        }
      },
    });
    this.dust = new RegolithDust((p) => this.groundRadius(p, 0.2));
    scene.add(this.flag.root, this.prints.mesh, this.dust.points);
  }

  get active() {
    return this.state !== "aboard";
  }

  /** The camera follows the astronaut (not the ship) in these states. */
  get onFoot() {
    return this.state === "descending" || this.state === "walking" || this.state === "boarding";
  }

  /** New mission: everyone aboard, nothing on the ground. */
  reset() {
    if (this.state !== "aboard") this.hooks.seat();
    this.state = "aboard";
    this.setInHab(false);
    this.cycle = null;
    this.flagPlanted = false;
    this.flag.hide();
    this.prints.clear();
    this.dust.clear();
    this.belly.rampTarget = 0;
    this.prompt = null;
  }

  /** Open up and climb out (the ship must be down and still). */
  exit() {
    if (this.state !== "aboard") return;
    this.state = "exiting";
    this.belly.rampTarget = 1;
    this.hooks.sound.rampMotor(2.5);
    this.hooks.sound.quindar(true);
    this.hooks.toast("Egress", "Cabin depressurised · ramp down");
    setTimeout(() => this.hooks.sound.quindar(false), 1400);
    Object.assign(this.telemetry, { o2: 100, battery: 100, time: 0 });
  }

  update(dt: number, input: Input | null, time: number) {
    this.flag.update(dt);
    this.dust.update(dt);
    if (this.state === "aboard") {
      this.prompt = null;
      return;
    }
    this.t += dt;
    const a = this.astro;

    if (this.state === "exiting") {
      if (this.belly.ramp > 0.98) {
        // Step out of the hatch onto the top of the ramp.
        this.shipRoot.updateMatrixWorld(true);
        const hatch = this.shipRoot.localToWorld(this.belly.hatch(new Vector3()));
        const foot = this.shipRoot.localToWorld(this.belly.rampFoot(new Vector3()));
        this.suit.root.removeFromParent();
        this.shipRoot.parent!.add(this.suit.root);
        this.suit.setLamps(1);
        hatch.multiplyScalar(this.groundRadius(hatch, 3) / hatch.length());
        a.place(hatch, foot);
        // Walk down the ramp and a couple of metres clear of it.
        const beyond = foot.clone().add(foot.clone().sub(hatch).projectOnPlane(foot.clone().normalize()).setLength(2.5));
        this.waypoints = [foot.clone(), beyond];
        a.scripted = true;
        this.state = "descending";
      }
      return;
    }

    if (this.state === "descending" || this.state === "boarding") this.followWaypoints(dt);
    a.update(dt, input, time);

    // Telemetry: heart rate tracks effort; oxygen and battery drain over a
    // nominal 7 h PLSS (game-compressed ×20 so a long walk shows it).
    const effort = a.gait === "lope" ? 1 : a.gait === "air" ? 0.8 : a.gait === "walk" ? 0.45 : 0.1;
    this.heart += (80 + effort * 62 - this.heart) * Math.min(1, dt * 0.25);
    const tel = this.telemetry;
    tel.time += dt;
    tel.heart = this.heart;
    if (this.inHab) {
      // On the habitat's umbilical: topping up instead of draining.
      tel.o2 = Math.min(100, tel.o2 + dt * 2);
      tel.battery = Math.min(100, tel.battery + dt * 2);
    } else {
      tel.o2 = Math.max(0, tel.o2 - (dt / (7 * 3600)) * 20 * 100 * (0.7 + effort * 0.6));
      tel.battery = Math.max(0, tel.battery - (dt / (7 * 3600)) * 20 * 100);
    }
    tel.co2 = 1.2 + effort * 2.4;
    tel.pressure = 4.3 + Math.sin(time * 0.4) * 0.02;
    tel.gait = a.gait;
    tel.speed = this.tmp.copy(a.velocity).projectOnPlane(this.tmp2.copy(a.position).normalize()).length();
    this.shipRoot.updateMatrixWorld(true);
    const foot = this.shipRoot.localToWorld(this.belly.rampFoot(this.tmp2));
    tel.range = foot.distanceTo(a.position);

    // Breathing: faster and deeper with effort.
    this.breathT -= dt;
    if (this.breathT <= 0) {
      this.hooks.sound.breath(this.inhale, effort);
      this.breathT = (this.inhale ? 1.5 : 1.9) - effort * 0.8;
      this.inhale = !this.inhale;
    }

    if (this.state !== "walking") {
      this.prompt = null;
      return;
    }
    // ------------------------------------------------------------ the habitat
    const hab = this.base.habitat;
    if (this.cycle) {
      this.prompt = null;
      a.velocity.set(0, 0, 0);
      this.cycle.t += dt;
      hab.pump(4);
      if (this.cycle.t > 2.6 && hab.ready) {
        const into = this.cycle.into;
        this.cycle = null;
        a.scripted = false;
        this.setInHab(into);
        const p = hab.toWorld(into ? hab.entry : this.tmp.copy(hab.outerDoor).setZ(hab.outerDoor.z - 0.8), new Vector3());
        const look = hab.toWorld(this.tmp.copy(into ? hab.entry : hab.outerDoor).setZ(into ? 2 : -20), new Vector3());
        if (!into) p.multiplyScalar(this.groundRadius(p, 1) / p.length());
        a.place(p, look);
        a.camPitch = into ? 0.12 : 0.32;
        this.hooks.toast(into ? "Tranquility Base" : "Outside", into ? "Suit on the habitat's umbilical · F to use things" : "Airlock vented · outer door open");
      }
      return;
    }
    const doorDist = a.position.distanceTo(hab.toWorld(hab.outerDoor, this.tmp));
    if (doorDist < 160) hab.prepare();
    hab.pump(2.5);
    if (this.inHab) {
      // Walls and furniture (the deck itself is the ground, see groundRadius).
      const local = hab.toLocal(a.position, this.tmp);
      if (hab.clamp(local, 0.35)) {
        hab.toWorld(local, a.position);
        a.velocity.projectOnPlane(this.tmp2.copy(a.position).normalize()).multiplyScalar(0);
      }
      // What you're looking at: eye and view direction in the habitat's frame.
      hab.group.getWorldQuaternion(this.habQ).invert();
      this.suit.bones.neck.getWorldPosition(this.habEye);
      hab.toLocal(this.habEye, this.habEye);
      const up = this.tmp2.copy(a.position).normalize();
      this.habDir.copy(a.camHeading).multiplyScalar(Math.cos(a.camPitch)).addScaledVector(up, -Math.sin(a.camPitch)).applyQuaternion(this.habQ);
      this.habFocus = hab.pick(this.habEye, this.habDir);
      const f = this.habFocus;
      this.prompt = f ? { key: "F", text: f.id === "hatch" ? "Cycle the airlock · go outside" : f.label } : null;
      if (input?.justPressed("KeyF") && f) this.useHab(f.id);
      if (input?.justPressed("KeyG")) this.hooks.toast("Inside the habitat", "Cycle out through the airlock first (F at the hatch)");
      return;
    }
    if (doorDist < 3.2 && a.onGround) {
      this.prompt = { key: "F", text: "Enter the habitat (airlock)" };
      if (input?.justPressed("KeyF")) this.startCycle(true);
      return;
    }
    // ------------------------------------------------------------ interactions
    const nearShip = tel.range < 4.5 || this.onRamp(a.position);
    const onDeck = this.base.pad.horizontalDistance(a.position) < this.base.pad.radius;
    const atSite = !this.flagSite || a.position.distanceTo(this.flagSite.at) < this.flagSite.r;
    if (nearShip) this.prompt = { key: "G", text: "Board the Lazarus" };
    else if (!this.flagPlanted && !a.planting && a.onGround && !onDeck && atSite) this.prompt = { key: "F", text: "Plant the flag" };
    else this.prompt = null;

    if (input?.justPressed("KeyG") && nearShip) this.board();
    else if (input?.justPressed("KeyF")) {
      if (this.flagPlanted || a.planting) this.hooks.toast("One flag", "It's already standing");
      else if (onDeck) this.hooks.toast("Not on the pad", "Step off onto the regolith");
      else if (!atSite) this.hooks.toast("Not here", "Plant it inside the marked ring");
      else if (a.onGround) this.plant();
    }
  }

  private startCycle(into: boolean) {
    this.cycle = { t: 0, into };
    this.astro.scripted = true;
    this.astro.velocity.set(0, 0, 0);
    this.base.habitat.prepare();
    this.hooks.sound.quindar(true);
    setTimeout(() => this.hooks.sound.quindar(false), 1200);
    this.hooks.toast("Airlock", into ? "Outer door closed · repressurising to 10.2 psi" : "Inner hatch closed · venting to vacuum");
  }

  private setInHab(on: boolean) {
    // Indoors, an over-the-shoulder camera: the outdoor 5 m boom would wedge into a corner.
    if (on !== this.inHab) this.astro.camDistance = on ? 2.1 : 5.2;
    this.inHab = on;
    this.base.habitat.root.visible = on;
    this.habFocus = null;
    if (on) this.habFloorR = this.base.habitat.toWorld(this.tmp2.set(0, HAB.floor, 0), new Vector3()).length();
  }

  private useHab(id: string) {
    const tel = this.telemetry;
    switch (id) {
      case "hatch":
        return this.startCycle(false);
      case "bunk":
        tel.o2 = tel.battery = 100;
        return this.hooks.toast("Rest", "Eight hours on the bunk (well, eight seconds) · suit topped up");
      case "galley":
        return this.hooks.toast("Galley", "Hot water at last · freeze-dried chili, 1/6 g makes it stay in the bowl");
      case "laptop":
        return this.hooks.toast("Base status", `Power 4.1 kW from the array · comms locked on Earth · O₂ ${tel.o2.toFixed(0)} %`);
      case "window":
        return this.hooks.toast("Out the window", "Grey to the horizon, black above it · the Earth doesn't move in this sky");
      case "suits":
        return this.hooks.toast("Suitports", "Two spare suits, charged and cold-soaked");
      case "bike":
        return this.hooks.toast("Exercise bike", "Thirty minutes a day keeps the bones from leaving");
    }
  }

  private plant() {
    const a = this.astro;
    const up = this.tmp.copy(a.position).normalize();
    const at = this.flagAt.copy(a.position).addScaledVector(a.facing, 0.75);
    at.multiplyScalar(this.groundRadius(at, 0.5) / at.length());
    // Cloth faces the camera side so you see it unfurled.
    const side = this.tmp2.crossVectors(a.facing, up).normalize();
    this.flag.plant(at, side);
    a.startPlant();
  }

  private board() {
    const a = this.astro;
    this.shipRoot.updateMatrixWorld(true);
    const hatch = this.shipRoot.localToWorld(this.belly.hatch(new Vector3()));
    const foot = this.shipRoot.localToWorld(this.belly.rampFoot(new Vector3()));
    this.waypoints = this.onRamp(a.position) ? [hatch] : [foot, hatch];
    a.scripted = true;
    this.state = "boarding";
    this.prompt = null;
  }

  /** Steer along the waypoint list at walking pace; arrive → next state. */
  private followWaypoints(dt: number) {
    const a = this.astro;
    const target = this.waypoints[0];
    if (!target) {
      a.scripted = false;
      if (this.state === "descending") {
        this.state = "walking";
        this.hooks.toast("On the surface", "WASD walk · Shift lope · Space jump");
      } else {
        // Inside: close up, back to the seat.
        this.suit.setLamps(0);
        this.hooks.seat();
        this.belly.rampTarget = 0;
        this.hooks.sound.rampMotor(2.5);
        this.state = "aboard";
        this.hooks.toast("Ingress", "Hatch sealed · cabin repressurising");
      }
      return;
    }
    const up = this.tmp.copy(a.position).normalize();
    const to = this.tmp2.copy(target).sub(a.position).projectOnPlane(up);
    const d = to.length();
    if (d < 0.35) {
      this.waypoints.shift();
      return;
    }
    const v = to.multiplyScalar(Math.min(0.9, d * 2) / d);
    const vUp = a.velocity.dot(up);
    a.velocity.copy(v).addScaledVector(up, vUp);
    void dt;
  }

  /** Is p over the lowered ramp? */
  private onRamp(p: Vector3) {
    const local = this.shipRoot.worldToLocal(this.gTmp.copy(p));
    return this.belly.rampHeight(local.x, local.z) !== null;
  }

  /** Highest walkable surface under p: terrain, the pad deck, or the ramp. */
  groundRadius(p: Vector3, stepUp: number) {
    // Inside the habitat the deck is the ground (it's flat across a 15 m module).
    if (this.inHab) return this.habFloorR;
    const r = p.length();
    let ground = this.moon.surfaceRadius(this.gTmp.copy(p).divideScalar(r));
    if (this.base.pad.horizontalDistance(p) <= this.base.pad.radius) {
      const deck = this.base.pad.center.length();
      if (deck <= r + stepUp) ground = Math.max(ground, deck);
    }
    if (this.belly.ramp > 0.98) {
      const local = this.shipRoot.worldToLocal(this.gTmp.copy(p));
      const h = this.belly.rampHeight(local.x, local.z);
      if (h !== null) {
        const rr = this.shipRoot.localToWorld(local.setY(h)).length();
        if (rr <= r + stepUp) ground = Math.max(ground, rr);
      }
    }
    return ground;
  }

  private obstacles() {
    this.obstacleList.length = 0;
    if (this.inHab) return this.obstacleList; // walls and furniture: Habitat.clamp
    this.belly.feet.forEach((f, i) => {
      // The legs: a cylinder around each strut, centred over its foot.
      this.shipRoot.localToWorld(this.legs[i].at.copy(f));
      this.obstacleList.push(this.legs[i]);
    });
    for (const o of this.base.obstacles) this.obstacleList.push(o);
    return this.obstacleList;
  }

  /** Camera on the astronaut (call when `onFoot`). */
  cameraPose(cam: PerspectiveCamera) {
    if (!this.astro.firstPerson && (this.state === "descending" || this.state === "boarding")) {
      const a = this.astro;
      const up = this.camTmp.copy(a.position).normalize();
      cam.position.copy(RAMP_SHOT);
      this.shipRoot.localToWorld(cam.position);
      const floor = this.groundRadius(cam.position, 0.2) + 1.5;
      if (cam.position.length() < floor) cam.position.setLength(floor);
      cam.up.copy(up);
      cam.lookAt(this.tmp2.copy(a.position).addScaledVector(up, 1.1));
      return;
    }
    this.astro.cameraPose(cam, (p) => this.groundRadius(p, 0.2), (p) => this.underBelly(p));
    if (this.inHab && !this.astro.firstPerson) {
      // Third person indoors: keep the camera inside the deck, still looking at the astronaut.
      const hab = this.base.habitat;
      const l = hab.toLocal(cam.position, this.camTmp);
      l.set(Math.max(-HAB.x + 0.2, Math.min(HAB.x - 0.2, l.x)), Math.max(HAB.floor + 0.4, Math.min(HAB.ceil - 0.2, l.y)), Math.max(-HAB.z + 0.2, Math.min(HAB.z - 0.2, l.z)));
      hab.toWorld(l, cam.position);
      const up = this.tmp2.copy(this.astro.position).normalize();
      cam.lookAt(this.camTmp.copy(this.astro.position).addScaledVector(up, 1.45));
    }
  }

  /** Inside the hull's footprint and below its top, the camera drops under the belly. */
  private underBelly(p: Vector3) {
    const l = this.shipRoot.worldToLocal(this.camTmp.copy(p));
    const f = HULL_FOOTPRINT;
    if (Math.abs(l.x) > f.x || l.z < f.zMin || l.z > f.zMax || l.y < BELLY_CEILING || l.y > f.top) return;
    l.y = BELLY_CEILING;
    p.copy(this.shipRoot.localToWorld(l));
  }

  /** Distance from the astronaut to a world point, along the ground. */
  distanceTo(p: Vector3) {
    return this.astro.position.distanceTo(p);
  }
}

export { EVA };
