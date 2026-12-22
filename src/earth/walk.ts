import { Group, Vector3, type Object3D, type PerspectiveCamera, type Scene } from "three";
import type { Input } from "../engine/input";
import { Astronaut, EARTH_GAIT, type EvaWorld } from "../eva/astronaut";
import type { EvaHooks } from "../eva/eva";
import type { Suit } from "../eva/suit";
import type { BellyHardware } from "../ship/gear";
import { Ground } from "./ground";
import type { SolidBox, Solids } from "./types";

/**
 * The astronaut walks on a sphere (it was written for the Moon). Here that
 * sphere is so large (10,000 km) that it is flat to a micron, with its centre
 * straight down: the walker's own frame is the world's, shifted by R in y.
 */
const R = 1e7;
/** Wading depth where the walk stops (m). */
const WADE = 1.0;
/** Beside the ramp's foot: the shot while the way down is scripted. */
const RAMP_SHOT = new Vector3(8, -7.2, -1.5);

export type WalkState = "aboard" | "exiting" | "descending" | "walking" | "boarding";

/** Out of the ship on the Earth: down the ramp, a walk in real gravity, and back in. */
export class EarthWalk {
  state: WalkState = "aboard";
  readonly astro: Astronaut;
  prompt: { key: string; text: string } | null = null;
  private frame = new Group();
  private waypoints: Vector3[] = [];
  private hit = Ground.hit();
  private boxes: SolidBox[] = [];
  private legs: { at: Vector3; r: number }[];
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private last = new Vector3();
  /** The walker's position in the world. */
  readonly position = new Vector3();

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
    const world: EvaWorld = { groundRadius: (p, step) => this.groundRadius(p, step), obstacles: () => this.legs };
    this.astro = new Astronaut(suit, world, {
      footstep: (s) => hooks.sound.footstep(s),
      land: (v) => hooks.sound.landThud(v),
      flagThud: () => {},
    }, EARTH_GAIT);
  }

  get active() {
    return this.state !== "aboard";
  }

  /** The camera follows the walker. */
  get onFoot() {
    return this.state === "descending" || this.state === "walking" || this.state === "boarding";
  }

  /** Back in the seat at once (restart, leaving). */
  reset() {
    if (this.state !== "aboard") this.hooks.seat();
    this.state = "aboard";
    this.prompt = null;
    this.belly.rampTarget = 0;
  }

  exit() {
    if (this.state !== "aboard") return;
    this.state = "exiting";
    this.belly.rampTarget = 1;
    this.hooks.sound.rampMotor(2.5);
    this.hooks.toast("Ramp down", "Mind the step: you weigh six times what you did on the Moon");
  }

  update(dt: number, input: Input | null, time: number) {
    if (this.state === "aboard" || dt <= 0) return;
    this.ship.updateMatrixWorld(true);
    if (this.state === "exiting") {
      if (this.belly.ramp > 0.98) {
        const hatch = this.toWalk(this.belly.hatch(new Vector3())), foot = this.toWalk(this.belly.rampFoot(new Vector3()));
        this.suit.root.removeFromParent();
        this.frame.add(this.suit.root);
        hatch.setLength(this.groundRadius(hatch, 3));
        this.astro.place(hatch, foot);
        this.waypoints = [foot.clone(), foot.clone().add(this.tmp.subVectors(foot, hatch).setY(0).setLength(3))];
        this.astro.scripted = true;
        this.state = "descending";
      }
      return;
    }
    const a = this.astro;
    this.belly.feet.forEach((f, i) => this.legs[i].at.copy(this.toWalk(this.tmp.copy(f))));
    if (this.state !== "walking") this.follow();
    this.last.copy(a.position);
    a.update(dt, input, time);
    this.blockers();
    this.position.copy(a.position);
    this.position.y -= R;

    const near = this.state === "walking" && (this.toWalk(this.belly.rampFoot(this.tmp)).distanceTo(a.position) < 5 || this.onRamp(a.position));
    this.prompt = near ? { key: "G", text: "Board the Lazarus" } : null;
    if (near && input?.justPressed("KeyG")) {
      const hatch = this.toWalk(this.belly.hatch(new Vector3())), foot = this.toWalk(this.belly.rampFoot(new Vector3()));
      this.waypoints = this.onRamp(a.position) ? [hatch] : [foot, hatch];
      a.scripted = true;
      this.state = "boarding";
    }
  }

  /** Walls stop you, and so does deep water. */
  private blockers() {
    const a = this.astro;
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
    if (this.ground.depth(a.position.x, a.position.z) > WADE) {
      a.position.copy(this.last);
      a.velocity.set(0, 0, 0);
    }
  }

  private follow() {
    const a = this.astro, target = this.waypoints[0];
    if (!target) {
      a.scripted = false;
      if (this.state === "descending") {
        this.state = "walking";
        this.hooks.toast("Home", "WASD walk · Shift run · Space jump · 9.81 m/s²");
      } else {
        this.hooks.seat();
        this.belly.rampTarget = 0;
        this.hooks.sound.rampMotor(2.5);
        this.state = "aboard";
        this.hooks.toast("Aboard", "Ramp up · hold Space to lift off");
      }
      return;
    }
    const to = this.tmp.subVectors(target, a.position).setY(0), d = to.length();
    if (d < 0.35) return void this.waypoints.shift();
    const v = Math.min(1.5, d * 3) / d, vy = a.velocity.y;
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

  cameraPose(cam: PerspectiveCamera) {
    const a = this.astro;
    if (!a.firstPerson && this.state !== "walking") {
      this.ship.localToWorld(cam.position.copy(RAMP_SHOT));
      cam.position.y = Math.max(cam.position.y, this.ground.footing(cam.position.x, cam.position.z, cam.position.y, this.hit) + 1.5);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.tmp.set(this.position.x, this.position.y + 1.1, this.position.z));
      return;
    }
    a.cameraPose(cam, (p) => this.groundRadius(p, 0.2));
    // First person reads the helmet's place in the world; third person works in the walker's frame.
    if (!a.firstPerson) cam.position.y -= R;
  }
}
