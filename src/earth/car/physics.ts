import { crashDamage } from "./damage";
import { Matrix4, Quaternion, Vector3 } from "three";
import type { Ground } from "../ground";
import type { GroundHit, SolidBox, Solids } from "../types";
import { SPEC } from "./spec";

/**
 * The car's motion: one rigid body on four sprung wheels, stepped at a fixed 240 Hz and shown in between two steps,
 * so 20, 60 and 144 frames a second drive the same road the same way.
 *
 * - Suspension: a ray per wheel onto `Ground.at`; spring, damper (stiffer in rebound), bump stop, anti-roll bar.
 * - Tyres: slip along and across the tread put through one Magic Formula curve (combined slip as a vector, so braking
 *   takes grip from cornering), with less grip per newton as the load rises. A light wheel on a stiff tyre is far
 *   quicker than a step, so its speed is solved for together with the force it makes, never stepped blindly.
 * - Drive: an engine and seven gears on the rear axle, electric motors in front that also fill the gaps between gears.
 * - Aids: ABS, traction control and stability control per wheel, on unless the handbrake says you mean it.
 */
export const STEP = 1 / 240;
const G = 9.81;
const M = SPEC.mass, WB = SPEC.wheelbase;

/** A moving vehicle to bump into (street/traffic.ts `NearCar`): nose along its own +x, turned `angle` about +y; hx half its length. */
export interface Mover { id: number; x: number; y: number; z: number; angle: number; hx: number; hz: number; height: number; speed: number; model?: number; cab?: boolean; seed?: number }
export interface Traffic {
  /** Vehicles that may touch a circle; fills `out`, returns how many. */
  near(x: number, z: number, r: number, out: Mover[]): number;
  /** The player has run into it: it stops there for a while. */
  hit?(id: number, speed: number): void;
}
export interface Surface {
  raise(x: number, z: number): number;
  grip(x: number, z: number): number;
}
export interface Controls {
  /** −1 (left) .. 1 (right). */
  steer: number;
  /** W and S, 0..1: which one drives and which one brakes depends on the way the car is rolling. */
  go: number;
  back: number;
  handbrake: boolean;
}

export interface Wheel {
  /** Suspension mount in the body's frame, relative to the centre of mass. */
  at: Vector3;
  front: boolean;
  radius: number;
  /** Spring compression (m), angle turned (rad), speed (rad/s), load (N). */
  x: number;
  spin: number;
  w: number;
  load: number;
  /** 0..1.5: how far past its grip the tyre is (1: the peak). */
  slide: number;
  contact: boolean;
  grip: number;
  /** Standing on a deck (or the airfield), not on bare ground. */
  deck: boolean;
  /** Height of the ground under it, and the same as a round tyre feels it. */
  y: number;
  floor: number;
  /** Last step's compression and angle, for drawing between steps. */
  px: number;
  pspin: number;
  abs: number;
  tc: number;
  hit: GroundHit;
}

/** Springs: 1.5 Hz in front, 1.65 behind; damping 0.38 of critical in bump, 0.62 in rebound. */
const REST = 0.15, DROOP = 0.11;
const K = [M * 0.235 * (2 * Math.PI * 1.5) ** 2, M * 0.265 * (2 * Math.PI * 1.65) ** 2];
const C = [2 * Math.sqrt(K[0] * M * 0.235), 2 * Math.sqrt(K[1] * M * 0.265)];
const BAR = [26000, 15000];
const WHEEL_I = 1.7;
/** Peak grip, and the slip it comes at: 9 % along, 7.5° across. */
const MU = 1.16, PEAK_X = 0.09, PEAK_Y = 0.132, LOAD0 = (M * G) / 4;
/** Magic Formula with its peak at 1 and 86 % left when fully sliding: a slide that can be held. */
const MF_C = 1.35, MF_B = Math.tan(Math.PI / 2 / MF_C);
const curve = (r: number) => Math.sin(MF_C * Math.atan(MF_B * r));

/** Gearbox: overall ratios; first runs out at 62 km/h, seventh at the 250 km/h limit. */
const GEARS = [15.1, 11.0, 8.3, 6.6, 5.4, 4.45, 3.75];
const REDLINE = 7200, IDLE = 850;
/** Engine torque (N m) by rpm: a broad turbo plateau. */
const torque = (rpm: number) => 400 * Math.min(1, 0.45 + rpm / 4200) * (rpm > 5600 ? 1 - 0.32 * ((rpm - 5600) / 1600) ** 1.5 : 1);
const MOTOR_TORQUE = 1400, MOTOR_POWER = 80000;
const TOP = 250 / 3.6, REVERSE = 11;
const DRAG = 0.5 * 1.2 * 0.64, LIFT = 0.5 * 1.2 * 0.35;
const RACK = (37 * Math.PI) / 180;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const move = (v: number, to: number, by: number) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));
/** Friction: towards zero by `by`, never through it. */
const settle = (w: number, by: number) => (Math.abs(w) <= by ? 0 : w - Math.sign(w) * by);
const newHit = (): GroundHit => ({ y: 0, kind: "ground", normal: new Vector3(0, 1, 0) });

export interface CarEvents {
  scenery?(box: SolidBox): void;
  parked?(id: number, power: number): void;
  /** Something solid: how fast it was met (m/s), and where on the car (its frame). */
  bump?(speed: number, x: number, z: number): void;
  /** A wheel met a step. */
  kerb?(speed: number): void;
  splash?(): void;
}

export class CarBody {
  /** The point on the ground midway between the axles, as drawn (between two steps). */
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  /** Of the centre of mass. */
  readonly velocity = new Vector3();
  /** World axes, rad/s. */
  readonly spin = new Vector3();
  readonly wheels: Wheel[] = [];
  readonly controls: Controls = { steer: 0, go: 0, back: 0, handbrake: false };

  /** Speed along the nose (m/s, negative in reverse), and across it to the right. */
  forward = 0;
  sideways = 0;
  /** Road-wheel angle (rad, + right); throttle and brake as the pedals stand. */
  steer = 0;
  throttle = 0;
  brake = 0;
  rpm = IDLE;
  /** −1 reverse, 1..7. */
  gear = 1;
  shifting = 0;
  /** Accelerations felt, in g: forwards, to the right. */
  gx = 0;
  gy = 0;
  grounded = 0;
  /** ABS or stability control is working (fades). */
  aids = 0;
  /** Metres of water over the wheels' bottoms. */
  water = 0;
  drowned = false;
  damage = 0;
  /** Permanent deformation at the front, rear, left and right until recovery. */
  readonly dents = new Float32Array(4);

  damageBy(power: number, x = 0, z: number = SPEC.nose) {
    if (this.damage >= 1 || !Number.isFinite(power) || power <= 0) return false;
    this.damage = Math.min(1, this.damage + power);
    const panel = Math.abs(z) / (SPEC.length / 2) >= Math.abs(x) / (SPEC.width / 2) ? (z < 0 ? 0 : 1) : (x < 0 ? 2 : 3);
    this.dents[panel] = Math.min(1, this.dents[panel] + power);
    return this.damage >= 1;
  }

  private c = new Vector3();
  private q = new Quaternion();
  private c0 = new Vector3();
  private q0 = new Quaternion();
  private left = 0;
  private held = 0;
  private loose = 0;
  private stick = 0;
  private wet = 0;
  private boxes: SolidBox[] = [];
  private nBoxes = 0;
  private movers: Mover[] = [];
  private nMovers = 0;
  private corner = newHit();

  private F = new Vector3();
  private T = new Vector3();
  private m = new Matrix4();
  private fwd = new Vector3();
  private right = new Vector3();
  private up = new Vector3();
  private p = new Vector3();
  private r = new Vector3();
  private v = new Vector3();
  private n = new Vector3();
  private lf = new Vector3();
  private lr = new Vector3();
  private f = new Vector3();
  private g = new Vector3();
  private dq = new Quaternion();

  constructor(
    private ground: Pick<Ground, "at" | "depth" | "waterAt">,
    private solids: Solids,
    public surface: Surface,
    private events: CarEvents = {},
    public traffic: Traffic | null = null,
  ) {
    for (const [front, side] of [[true, -1], [true, 1], [false, -1], [false, 1]] as const) {
      const radius = front ? SPEC.radiusF : SPEC.radiusR;
      this.wheels.push({
        // Standing still the springs hold the car up at x = 0: the mount is one rest length above the hub.
        at: new Vector3(side * (front ? SPEC.trackF : SPEC.trackR), radius + REST - SPEC.cgY, (front ? SPEC.front : SPEC.rear) - SPEC.cgZ),
        front, radius, x: 0, spin: 0, w: 0, load: 0, slide: 0, contact: true, grip: 1, deck: false, y: 0, floor: 0, px: 0, pspin: 0, abs: 1, tc: 1, hit: newHit(),
      });
    }
  }

  /** Stand at (x, z) at rest, nose along (dx, dz), on whatever is under height y. */
  place(x: number, z: number, y: number, dx: number, dz: number) {
    const l = Math.hypot(dx, dz) || 1, { fwd, right, up } = this;
    const h = this.floorAt(x, z, y, this.corner);
    up.copy(this.corner.normal);
    fwd.set(dx / l, 0, dz / l);
    fwd.addScaledVector(up, -up.dot(fwd)).normalize();
    right.crossVectors(fwd, up);
    this.q.setFromRotationMatrix(this.m.makeBasis(right, up, this.p.copy(fwd).negate()));
    this.c.set(x, h, z).addScaledVector(up, SPEC.cgY).addScaledVector(fwd, -SPEC.cgZ);
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.left = this.steer = this.stick = this.throttle = this.brake = this.held = this.loose = this.shifting = this.wet = this.water = this.aids = 0;
    this.gx = this.gy = this.forward = this.sideways = 0;
    this.gear = 1;
    this.rpm = IDLE;
    this.drowned = false;
    this.damage = 0;
    this.dents.fill(0);
    this.grounded = 4;
    for (const w of this.wheels) {
      w.x = w.px = w.w = w.slide = 0;
      w.abs = w.tc = 1;
      w.contact = true;
      this.p.copy(w.at).applyQuaternion(this.q).add(this.c);
      w.y = w.floor = this.look(w);
    }
    this.c0.copy(this.c);
    this.q0.copy(this.q);
    this.show(1);
  }

  get speed() {
    return this.velocity.length();
  }
  /** Not moving, for getting out. */
  get atRest() {
    return this.velocity.lengthSq() < 0.36 && this.grounded > 1;
  }
  /** On its side or roof. */
  get tipped() {
    return this.f.set(0, 1, 0).applyQuaternion(this.q).y < 0.45;
  }
  get onDeck() {
    return this.wheels[0].deck || this.wheels[3].deck;
  }
  /** The most any tyre is sliding, 0..1.5. */
  get slide() {
    let s = 0;
    for (const w of this.wheels) if (w.contact) s = Math.max(s, w.slide);
    return s;
  }

  update(dt: number) {
    if (dt <= 0) return this.show(this.left / STEP);
    // A long hitch is not driven blind.
    this.left += Math.min(dt, 0.12);
    this.gather();
    while (this.left >= STEP) {
      this.left -= STEP;
      this.c0.copy(this.c);
      this.q0.copy(this.q);
      for (const w of this.wheels) (w.px = w.x), (w.pspin = w.spin);
      this.step();
    }
    this.show(this.left / STEP);
  }

  /** How far a wheel's hub hangs below where it sits at rest (m, + down), and its angle: between two steps. */
  wheelDrop(i: number) {
    const w = this.wheels[i];
    return -(w.px + (w.x - w.px) * (this.left / STEP));
  }
  wheelAngle(i: number) {
    const w = this.wheels[i];
    return w.pspin + (w.spin - w.pspin) * (this.left / STEP);
  }

  private show(t: number) {
    this.quaternion.copy(this.q0).slerp(this.q, t);
    this.position.copy(this.c0).lerp(this.c, t).add(this.p.set(0, -SPEC.cgY, -SPEC.cgZ).applyQuaternion(this.quaternion));
  }

  /** What could be hit before the next frame. */
  private gather() {
    const r = 3.2 + this.velocity.length() * 0.13;
    this.nBoxes = this.solids.query(this.c.x, this.c.z, r, this.boxes);
    this.nMovers = this.traffic ? this.traffic.near(this.c.x, this.c.z, r + 3, this.movers) : 0;
  }

  /**
   * The surface under (x, z) for a wheel at height y: nothing more than half a metre above it, so a street under the
   * viaduct stays a street. Bare ground gets the road or pavement the city lays on it.
   */
  private floorAt(x: number, z: number, y: number, hit: GroundHit): number {
    this.ground.at(x, z, y - 1.5, hit);
    // Water holds nothing up: under it is the bed.
    return hit.kind === "ground" ? hit.y + this.surface.raise(x, z) : hit.kind === "water" ? hit.y - this.ground.depth(x, z) : hit.y;
  }

  /** Read the ground under a wheel whose mount is at `this.p`. */
  private look(w: Wheel): number {
    const { x, y, z } = this.p, h = this.floorAt(x, z, y - REST - w.radius, w.hit);
    w.deck = w.hit.kind === "paved";
    w.grip = w.hit.kind === "ground" ? this.surface.grip(x, z) : w.hit.kind === "water" ? 0.5 : 1;
    return h;
  }

  private step() {
    const { q, c, F, T, fwd, right, up, p, r, v, n, lf, lr, velocity: vel, spin, wheels } = this, dt = STEP;
    right.set(1, 0, 0).applyQuaternion(q);
    up.set(0, 1, 0).applyQuaternion(q);
    fwd.set(0, 0, -1).applyQuaternion(q);
    const vf = (this.forward = vel.dot(fwd)), vs = (this.sideways = vel.dot(right)), speed = vel.length();
    F.set(0, -M * G, 0);
    T.set(0, 0, 0);

    this.pedals(vf, speed);
    this.hands(vf, vs, speed);

    // Air: drag, and a little downforce.
    F.addScaledVector(vel, -DRAG * speed);
    F.addScaledVector(up, -LIFT * vf * vf);

    // ---- springs
    this.grounded = 0;
    let water = 0;
    for (const w of wheels) {
      p.copy(w.at).applyQuaternion(q).add(c);
      const want = this.look(w), jump = want - w.y;
      if (jump > 0.06 && jump < 0.4 && speed > 1.5 && w.contact) this.events.kerb?.(speed);
      w.y = want;
      // A tyre rolls up a kerb over about a third of a metre, it doesn't jump it.
      const rise = Math.max((0.7 + Math.abs(vf) * 0.55) * dt, 0.004);
      w.floor = Math.abs(want - w.floor) > 0.6 ? want : move(w.floor, want, want > w.floor ? rise : rise * 2);
      if (w.hit.kind === "water") water = Math.max(water, this.ground.waterAt(p.x, p.z) - (p.y - REST - w.radius));
      n.copy(w.hit.normal);
      const x = REST + w.radius - ((p.y - w.floor) * n.y) / Math.max(0.3, up.dot(n));
      w.contact = up.y > 0.2 && x > -DROOP;
      if (!w.contact) {
        w.x = Math.max(-DROOP, w.x - 2.2 * dt);
        w.load = 0;
        continue;
      }
      this.grounded++;
      w.x = Math.min(x, REST);
    }
    this.soak(water);
    for (let a = 0; a < 2; a++) {
      const L = wheels[a * 2], R = wheels[a * 2 + 1], bar = BAR[a] * (L.x - R.x), still = (M * G * (a ? 0.53 : 0.47)) / 2;
      for (const w of [L, R]) {
        if (!w.contact) continue;
        const rate = clamp((w.x - w.px) / dt, -3, 3);
        let f = still + K[a] * w.x + C[a] * (rate > 0 ? 0.38 : 0.62) * rate + (w === L ? bar : -bar);
        // Bump stop over the last few centimetres.
        if (w.x > 0.075) f += 260000 * (w.x - 0.075) + 9000 * Math.max(0, rate);
        w.load = clamp(f, 0, 32000);
        F.addScaledVector(up, w.load);
        r.copy(w.at).applyQuaternion(q);
        T.add(this.f.crossVectors(r, v.copy(up).multiplyScalar(w.load)));
      }
    }

    // ---- tyres
    const drive = this.drive(vf);
    this.aids *= 1 - 6 * dt;
    let sliding = 0;
    for (const w of wheels) {
      const motor = w.front ? drive.front : drive.rear;
      let hold = this.brake * (w.front ? 3500 : 2150) * w.abs;
      if (!w.front && this.controls.handbrake) hold = Math.max(hold, 5200);
      if (!w.contact) {
        w.slide = 0;
        w.w = settle(w.w + ((motor * w.tc) / WHEEL_I) * dt, ((hold + 6) / WHEEL_I) * dt);
        w.spin += w.w * dt;
        continue;
      }
      n.copy(w.hit.normal);
      const steer = w.front ? this.steer : 0;
      lf.copy(fwd).multiplyScalar(Math.cos(steer)).addScaledVector(right, Math.sin(steer));
      lf.addScaledVector(n, -lf.dot(n)).normalize();
      lr.crossVectors(lf, n);
      // The contact patch, and how it moves.
      r.copy(w.at).applyQuaternion(q).addScaledVector(up, -(REST - w.x + w.radius));
      v.crossVectors(spin, r).add(vel);
      const vx = v.dot(lf), vy = v.dot(lr), roll = w.w * w.radius, ref = Math.max(Math.abs(vx), 3);
      let sx = (roll - vx) / ref;
      const sy = -vy / ref, slide = Math.hypot(sx / PEAK_X, sy / PEAK_Y);
      w.slide = Math.min(1.5, slide) * smooth(0.6, 3, Math.max(speed, Math.abs(roll)));
      const k = slide > 1e-6 ? (MU * w.grip * (1 - 0.09 * (w.load / LOAD0 - 1)) * w.load * curve(slide)) / slide : 0;
      // Along: force = grip · (wheel speed − road speed), and the wheel's speed at the END of the step is what makes it.
      // No more than would just end the sliding of a quarter of the car.
      const share = M * 0.25, most = (share / dt) * 0.35, R = w.radius, S = Math.min(k / (PEAK_X * ref), most), I = WHEEL_I / dt + S * R * R;
      w.w = settle((WHEEL_I * w.w / dt + motor * w.tc + S * R * vx) / I, hold / I);
      w.spin += w.w * dt;
      const fx = S * (w.w * R - vx), fy = clamp((sy / PEAK_Y) * k, -most * Math.abs(vy), most * Math.abs(vy));
      const rr = Math.min((w.grip < 0.9 ? 0.042 : 0.012) * w.load, ((Math.abs(vx) * share) / dt) * 0.2) * Math.sign(vx);

      // Slip watchers: let go of the brake (or the throttle) as soon as the tyre passes its best, take it back slower.
      sx = (w.w * R - vx) / ref;
      const wasted = sx * Math.sign(vx || 1);
      w.abs = clamp(w.abs + (wasted < -PEAK_X * 1.25 && speed > 2 ? -14 : 7) * dt, 0.12, 1);
      w.tc = clamp(w.tc + (Math.abs(sx) > PEAK_X * 1.3 && Math.abs(motor) > 0 ? -16 : 4) * dt, 0.12, 1);
      if (w.abs < 0.9 && this.brake > 0.2) this.aids = 1;
      if (this.loose > 0 && !w.front) w.tc = Math.max(w.tc, 0.55);

      v.copy(lf).multiplyScalar(fx - rr).addScaledVector(lr, fy);
      F.add(v);
      T.add(this.f.crossVectors(r, v));
      if (!w.front) sliding = Math.max(sliding, Math.abs(Math.atan2(vy, Math.max(3, Math.abs(vx)))));
    }
    this.steady(vf, vs, sliding);

    // ---- integrate
    this.gx += ((F.dot(fwd) / M + G * fwd.y) / G - this.gx) * 14 * dt;
    this.gy += ((F.dot(right) / M + G * right.y) / G - this.gy) * 14 * dt;
    vel.addScaledVector(F, dt / M);
    if (!this.grounded) spin.multiplyScalar(1 - 0.25 * dt);
    this.turn(T, dt);
    if (up.y < 0.8 || this.grounded < 2) this.scrape();
    this.walls();
    // Stopped with the brakes on: rubber sticks, it doesn't creep. Only the springs still move.
    if (this.grounded > 2 && this.throttle === 0 && this.brake + +this.controls.handbrake > 0 && speed < 0.06 && up.y > 0.75) {
      vel.copy(up.multiplyScalar(vel.dot(up)));
      spin.y *= 0.5;
    }
    c.addScaledVector(vel, dt);
    const a = spin.length();
    if (a > 1e-7) q.premultiply(this.dq.setFromAxisAngle(this.f.copy(spin).divideScalar(a), a * dt)).normalize();
  }

  /** Torque for dt seconds (or, with dt 1, an angular impulse) into spin, through the body's own axes. */
  private turn(t: Vector3, dt: number) {
    const l = this.g.copy(t).applyQuaternion(this.dq.copy(this.q).invert()), I = SPEC.inertia;
    this.spin.add(l.set((l.x / I[0]) * dt, (l.y / I[1]) * dt, (l.z / I[2]) * dt).applyQuaternion(this.q));
  }

  /** W and S to throttle, brake and direction. */
  private pedals(vf: number, speed: number) {
    const k = this.controls, dt = STEP, reverse = this.gear < 0;
    // Rolling the wrong way, the pedal you press is the brake. At a stand it changes direction, after a beat.
    const turnRound = reverse ? k.go > 0 && Math.abs(vf) < 0.6 : k.back > 0 && k.go === 0 && speed < 0.6;
    this.held = turnRound ? this.held + dt : 0;
    if (this.held > (reverse ? 0.02 : 0.16)) {
      this.gear = reverse ? 1 : -1;
      this.held = 0;
    }
    const back = this.gear < 0, drive = this.drowned || this.damage >= 1 ? 0 : back ? k.back : k.go, stop = back ? k.go : k.back;
    this.throttle = move(this.throttle, drive, (drive > this.throttle ? 7 : 11) * dt);
    this.brake = move(this.brake, stop, (stop > this.brake ? 9 : 14) * dt);
    // Nobody at the pedals and nearly stopped: she holds herself.
    if (drive === 0 && stop === 0 && speed < 0.8) this.brake = Math.max(this.brake, 0.35);
  }

  /** The steering: how far the wheels may turn falls with speed, to just past what the tyres can use. */
  private hands(vf: number, vs: number, speed: number) {
    const dt = STEP, want = clamp(this.controls.steer, -1, 1), v = Math.max(Math.abs(vf), 0.1);
    // Keys are all or nothing; hands are not: quick to straighten, slower to wind on, slower still when fast.
    const wind = want === 0 || want * this.stick < 0 ? 5.2 : 3.6 - 1.7 * smooth(8, 45, speed);
    this.stick = move(this.stick, want, wind * dt);
    const reach = Math.min(RACK, Math.atan((WB * G * MU) / (v * v)) + 0.075 + 0.05 * (1 - smooth(8, 30, speed)));
    // In a slide the hands go where the car is going: more than half of the opposite lock comes by itself.
    const drift = vf > 4 ? Math.atan2(vs, vf) : 0;
    const angle = clamp(this.stick * reach + drift * 0.62 * smooth(0.05, 0.16, Math.abs(drift)), -RACK, RACK);
    this.steer += (angle - this.steer) * 16 * dt;
  }

  private out = { front: 0, rear: 0 };
  /** Torque at each front and each rear wheel. */
  private drive(vf: number) {
    const o = this.out, dt = STEP, t = this.throttle * (1 - 0.6 * this.damage);
    if (this.damage >= 1) {
      o.front = o.rear = this.rpm = 0;
      return o;
    }
    if (this.gear < 0) {
      // Backwards is all electric.
      const lim = 1 - smooth(REVERSE - 2, REVERSE, -vf);
      o.front = -t * 900 * lim;
      o.rear = -t * 500 * lim;
      this.rpm += (IDLE - this.rpm) * 3 * dt;
      return o;
    }
    const lim = 1 - smooth(TOP - 1.2, TOP, vf), coast = t < 0.02 && vf > 1.5 ? 1 : 0;
    // Off the throttle the motors take some speed back; the engine drags a little.
    o.front = (t * Math.min(MOTOR_TORQUE, (MOTOR_POWER * SPEC.radiusF) / Math.max(vf, 0.5)) * lim) / 2 - coast * 125;
    const ratio = GEARS[this.gear - 1], road = (Math.abs(this.wheels[2].w + this.wheels[3].w) * 0.5 * ratio * 60) / (2 * Math.PI);
    // Below the clutch's bite the engine spins freely: revs for a launch.
    const target = Math.max(road, vf < 9 && this.gear === 1 ? IDLE + t * 2900 : IDLE);
    if (this.shifting > 0) {
      this.shifting -= dt;
      o.rear = 0;
      this.rpm += (target - this.rpm) * 16 * dt;
      return o;
    }
    this.rpm += (Math.min(target, REDLINE + 150) - this.rpm) * 28 * dt;
    o.rear = road > REDLINE + 100 ? 0 : (t * torque(target) * ratio * 0.92 * lim) / 2 - coast * 11 * ratio;
    // Up late when you're pushing, early when you're not; down when there is a better gear.
    const up = 2500 + 4500 * Math.max(t, 0.12), down = 1150 + 2700 * t * t;
    if (road > up && this.gear < GEARS.length && this.slide < 1.35) this.change(1);
    else if (this.gear > 1 && road < down && (road * GEARS[this.gear - 2]) / ratio < up * 0.94) this.change(-1);
    return o;
  }

  private change(by: number) {
    this.gear += by;
    this.shifting = by > 0 ? 0.11 : 0.09;
  }

  /** Stability: nudge the car towards the turn that was asked for; stand back when the handbrake started this. */
  private steady(vf: number, vs: number, sliding: number) {
    if (this.controls.handbrake) this.loose = 1.1;
    // Held slides stay yours, for as long as the power is on.
    else if (this.loose > 0) this.loose = sliding > 0.14 && this.throttle > 0.3 ? 0.5 : this.loose - STEP;
    if (this.grounded < 3 || vf < 4) return;
    const grip = (this.wheels[0].grip + this.wheels[3].grip) / 2, most = (0.98 * MU * grip * G) / vf;
    // Turning right is a negative rate about +y.
    const ask = clamp((vf * this.steer) / (WB + 0.0035 * vf * vf), -most, most), off = ask + this.spin.dot(this.up);
    const over = this.loose > 0 ? 0 : smooth(0.035, 0.14, Math.abs(Math.atan2(vs, vf)));
    // Oversteer: the full moment four brakes could make. Otherwise a light hand that helps her turn in.
    const most2 = 2600 + 9000 * Math.max(over, smooth(0.45, 0.95, Math.abs(Math.atan2(vs, vf))));
    this.T.addScaledVector(this.up, -clamp(off * SPEC.inertia[1] * (this.loose > 0 ? 1.2 + 5 * smooth(0.45, 0.95, Math.abs(Math.atan2(vs, vf))) : 3 + 7 * over), -most2, most2));
    if (over > 0.3) this.aids = 1;
    if (over > 0.2 && this.throttle > 0) for (const w of this.wheels) w.tc = Math.min(w.tc, 1 - 0.7 * over);
  }

  /** Water: drag up to the sills, then she's done. */
  private soak(depth: number) {
    this.water = depth;
    if (depth <= 0.05) {
      this.wet = Math.max(0, this.wet - STEP);
      return;
    }
    if (this.wet === 0 && this.velocity.lengthSq() > 9) this.events.splash?.();
    this.wet = 0.4;
    const k = Math.min(1, depth / 0.7);
    this.F.addScaledVector(this.velocity, -M * (0.35 + 0.5 * this.velocity.length() * k) * k);
    this.T.addScaledVector(this.spin, -SPEC.inertia[1] * 2.5 * k);
    if (depth > 0.75) {
      this.drowned = true;
      // She floats low for a while, then settles.
      this.F.y += M * G * clamp((depth - 0.35) * 1.1, 0, 0.94);
    }
  }

  /** Roof, sides and corners against the ground, for the times it goes that wrong. */
  private scrape() {
    const { c, q, r, v, f, velocity: vel, spin } = this;
    for (let i = 0; i < 8; i++) {
      const top = i > 3;
      r.set((i & 1 ? 1 : -1) * (top ? 0.62 : 0.93), top ? SPEC.height - SPEC.cgY : 0.16 - SPEC.cgY, (i & 2 ? 1 : -1) * (top ? 0.75 : 2.05)).applyQuaternion(q);
      const y = c.y + r.y, deep = this.floorAt(c.x + r.x, c.z + r.z, y + 0.6, this.corner) - y;
      if (deep <= 0) continue;
      v.crossVectors(spin, r).add(vel);
      const N = clamp(90000 * deep - (v.y > 0 ? 2500 : 5000) * v.y, 0, 90000), slip = Math.hypot(v.x, v.z);
      if (v.y < -3) this.events.bump?.(-v.y, 0, 0);
      const rub = slip > 0.01 ? Math.min(0.55 * N, (slip * M * 0.12) / STEP) / slip : 0;
      f.set(-v.x * rub, N, -v.z * rub);
      vel.addScaledVector(f, STEP / M);
      this.turn(v.crossVectors(r, f), STEP);
    }
  }

  /** Buildings, barriers, parked cars and moving ones, seen from above: two turned rectangles and the shortest way apart. */
  private walls() {
    const low = this.c.y - SPEC.cgY;
    for (let i = 0; i < this.nBoxes; i++) {
      const b = this.boxes[i];
      // Under the sills it's a kerb, over the roof it's a bridge.
      if (b.y1 > low + 0.32 && b.y0 < low + 1.25) {
        const speed = this.hit(b.x, b.z, b.hx, b.hz, b.angle, 0, 0, 0);
        if (speed > 5 && b.parkedCar === undefined && b.building === undefined) this.events.scenery?.(b);
        if (b.parkedCar !== undefined && speed > 3.5) this.events.parked?.(b.parkedCar, crashDamage(speed));
      }
    }
    for (let i = 0; i < this.nMovers; i++) {
      const m = this.movers[i];
      if (m.y > low + 1.2 || m.y + m.height < low + 0.2) continue;
      const speed = this.hit(m.x, m.z, m.hx, m.hz, m.angle, Math.cos(m.angle) * m.speed, -Math.sin(m.angle) * m.speed, 1700);
      if (speed > 0) this.traffic!.hit?.(m.id, speed);
    }
  }

  /** (ox, oz): the obstacle's velocity; mass 0: it can't be moved. Returns closing speed for a noticeable hit. */
  private hit(bx: number, bz: number, hx: number, hz: number, angle: number, ox: number, oz: number, mass: number): number {
    const { c, velocity: vel, fwd, spin, v } = this, fl = Math.hypot(fwd.x, fwd.z);
    if (fl < 0.2) return 0;
    // The middle of the car is not its centre of mass: nose and tail are not equally far from it.
    const fx = fwd.x / fl, fz = fwd.z / fl, rx = -fz, rz = fx, L = SPEC.length / 2, W = SPEC.width / 2 - 0.03, mid = SPEC.cgZ - (SPEC.nose + SPEC.tail) / 2;
    const cx = c.x + fx * mid, cz = c.z + fz * mid;
    // The box's own axes in the world: u along its x, w along its z.
    const ux = Math.cos(angle), uz = -Math.sin(angle), wx = -uz, wz = ux, dx = cx - bx, dz = cz - bz;
    let best = Infinity, nx = 0, nz = 0;
    for (let a = 0; a < 4; a++) {
      const ax = a === 0 ? ux : a === 1 ? wx : a === 2 ? fx : rx, az = a === 0 ? uz : a === 1 ? wz : a === 2 ? fz : rz, d = dx * ax + dz * az;
      const reach = Math.abs(ux * ax + uz * az) * hx + Math.abs(wx * ax + wz * az) * hz + Math.abs(fx * ax + fz * az) * L + Math.abs(rx * ax + rz * az) * W;
      const deep = reach - Math.abs(d);
      if (deep <= 0) return 0;
      if (deep < best) {
        best = deep;
        const s = d < 0 ? -1 : 1;
        nx = ax * s;
        nz = az * s;
      }
    }
    // Where they touch: the car's corners inside the box and the box's inside the car, averaged.
    let px = 0, pz = 0, k = 0;
    for (let i = 0; i < 4; i++) {
      const sx = i & 1 ? 1 : -1, sz = i & 2 ? 1 : -1;
      const x = cx + fx * L * sz + rx * W * sx, z = cz + fz * L * sz + rz * W * sx, ex = x - bx, ez = z - bz;
      if (Math.abs(ex * ux + ez * uz) <= hx + 0.03 && Math.abs(ex * wx + ez * wz) <= hz + 0.03) (px += x), (pz += z), k++;
      const x2 = bx + ux * hx * sx + wx * hz * sz, z2 = bz + uz * hx * sx + wz * hz * sz, gx = x2 - cx, gz = z2 - cz;
      if (Math.abs(gx * fx + gz * fz) <= L + 0.03 && Math.abs(gx * rx + gz * rz) <= W + 0.03) (px += x2), (pz += z2), k++;
    }
    if (k) (px /= k), (pz /= k);
    else (px = cx - nx * W), (pz = cz - nz * W);
    // Out at once: nothing ever stays inside a wall.
    c.x += nx * best;
    c.z += nz * best;
    const arm = this.r.set(px - c.x, -0.06, pz - c.z);
    v.crossVectors(spin, arm).add(vel);
    const rel = (v.x - ox) * nx + (v.z - oz) * nz;
    if (rel >= 0) return 0;
    const inv = 1 / M + (mass ? 1 / mass : 0), tx = -nz, tz = nx, lever = arm.z * nx - arm.x * nz, along = arm.z * tx - arm.x * tz, I = SPEC.inertia[1];
    const jn = (-(1 + (rel < -1.2 ? 0.16 : 0)) * rel) / (inv + (lever * lever) / I);
    // Sliding along it scrubs some speed, no more than a quarter of the push, so she grinds along and comes free.
    const jt = clamp(-((v.x - ox) * tx + (v.z - oz) * tz) / (inv + (along * along) / I), -0.26 * jn, 0.26 * jn);
    v.set(nx * jn + tx * jt, 0, nz * jn + tz * jt);
    vel.addScaledVector(v, 1 / M);
    this.turn(this.f.crossVectors(arm, v), 1);
    if (rel > -0.7) return 0;
    const localX = arm.x * rx + arm.z * rz, localZ = -(arm.x * fx + arm.z * fz);
    this.damageBy(crashDamage(-rel), localX, localZ);
    this.events.bump?.(-rel, localX, localZ);
    return -rel;
  }
}
