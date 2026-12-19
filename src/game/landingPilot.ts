import { Matrix4, Quaternion, Vector3 } from "three";
import type { RcsFlight } from "../ship/rcsFlight";
import type { MoonShape } from "../world/moon";
import type { LandingSim } from "./landing";

/**
 * Landing autopilot: flies an RCS craft onto its landing pad the way a real
 * lander's guidance does, with the same jets and physics the pilot has.
 *
 *   1. Transfer: level, cruise along the great circle toward the pad, high
 *      enough to clear the terrain ahead (crater rims included), braking on a
 *      constant-deceleration profile so it arrives over the pad at rest.
 *   2. Descent: hold position over the centre and come straight down on a
 *      rate that shrinks with height (like Apollo's P66 "rate of descent"
 *      mode), touching down at ~0.7 m/s, well inside the 2 m/s limit.
 *
 * It only commands jets (`RcsFlight.auto`); gravity, inertia and fuel are the
 * simulation's. Any stick or key input hands control back (see main.ts).
 */
export type LandingPhase = "transfer" | "descent";

/** Horizontal braking the guidance plans with (m/s²): well inside the jets' 2.2–2.8. */
const BRAKE = 0.55;
/** Cruise speed cap (m/s). */
const CRUISE = 32;
/** Clearance kept over the highest terrain ahead (m, measured from the feet). */
const CLEAR = 45;
/** Horizontal position (m) and speed (m/s) at which the descent may start. */
const OVER_PAD = { dist: 4, speed: 0.6 };

const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));

export class LandingAutopilot {
  engaged = false;
  /** Flew at some point since the last reset (an assisted landing scores one star at most). */
  assisted = false;
  phase: LandingPhase = "transfer";
  private cmd = { lin: new Vector3(), rate: new Vector3() };
  private m = new Matrix4();
  private qd = new Quaternion();
  private qe = new Quaternion();
  private qi = new Quaternion();
  private up = new Vector3();
  private dirH = new Vector3();
  private vH = new Vector3();
  private want = new Vector3();
  private a = new Vector3();
  private fwd = new Vector3();
  private right = new Vector3();
  private back = new Vector3();
  private p = new Vector3();
  private g = new Vector3();

  set(on: boolean, craft: RcsFlight) {
    this.engaged = on;
    if (on) {
      this.assisted = true;
      this.phase = "transfer";
      craft.precision = false;
    } else if (craft.auto === this.cmd) craft.auto = null;
  }

  reset(craft: RcsFlight) {
    this.set(false, craft);
    this.assisted = false;
  }

  /** Horizontal distance to the pad along the surface (m). */
  distance(sim: LandingSim, craft: RcsFlight) {
    const up = this.p.copy(craft.position).normalize();
    return Math.acos(Math.min(1, up.dot(sim.pad.up))) * sim.pad.center.length();
  }

  /** Fly one physics step. Call before RcsFlight.update. */
  step(sim: LandingSim, craft: RcsFlight, moon: MoonShape) {
    const { cmd } = this;
    craft.auto = cmd;
    const spec = craft.spec;
    const pad = sim.pad;
    const up = this.up.copy(craft.position).normalize();
    const r = craft.position.length();
    const g = craft.gravity ? craft.gravity(craft.position, this.g).length() : 0;

    // Toward the pad along the surface: the tangent of the great circle, and the arc length.
    const dist = Math.acos(Math.min(1, up.dot(pad.up))) * pad.center.length();
    this.dirH.copy(pad.up).addScaledVector(up, -pad.up.dot(up));
    if (this.dirH.lengthSq() > 1e-12) this.dirH.normalize();
    else this.dirH.set(0, 0, 0);

    const v = craft.velocity;
    const vUp = v.dot(up);
    const vH = this.vH.copy(v).addScaledVector(up, -vUp);

    // ------------------------------------------------ horizontal: brake-to-stop profile
    const speed = Math.min(CRUISE, Math.sqrt(2 * BRAKE * dist), 0.35 * dist);
    this.want.copy(this.dirH).multiplyScalar(speed);
    if (this.phase === "transfer" && dist < OVER_PAD.dist && vH.length() < OVER_PAD.speed) this.phase = "descent";
    if (this.phase === "descent" && dist > 12) this.phase = "transfer"; // pushed off: go back over the pad

    // ------------------------------------------------ vertical
    let vUpWant: number;
    if (this.phase === "transfer") {
      // Keep CLEAR metres over the highest ground under us and ahead (look further the faster we go).
      let top = pad.center.length();
      const reach = Math.min(dist, 40 + vH.length() * 12);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const s = (k * reach) / r;
        this.p.copy(up).multiplyScalar(Math.cos(s)).addScaledVector(this.dirH, Math.sin(s));
        top = Math.max(top, moon.surfaceRadius(this.p));
      }
      // Feet are ~sim.read.alt below the centre's height above ground: hold the centre accordingly.
      const feet = r - moon.surfaceRadius(this.p.copy(up)) - sim.read.alt;
      // Approaching, glide down toward 40 m over the pad deck.
      const target = Math.max(top + CLEAR + feet, pad.center.length() + feet + 40 + 0.15 * dist);
      vUpWant = clamp(0.35 * (target - r), 8);
    } else {
      vUpWant = -Math.max(0.7, Math.min(6, 0.12 * sim.read.alt + 0.4));
    }

    // World acceleration wanted: velocity errors, plus holding up the weight.
    const a = this.a.subVectors(this.want, vH).multiplyScalar(this.phase === "descent" ? 1.2 : 0.8);
    if (a.length() > 1.8) a.setLength(1.8);
    a.addScaledVector(up, (vUpWant - vUp) * 1.4 + g);

    // ------------------------------------------------ attitude: level, keep the heading
    const fwd = craft.forward(this.fwd).addScaledVector(up, -this.fwd.dot(up));
    if (fwd.lengthSq() < 1e-6) fwd.copy(this.dirH.lengthSq() > 0 ? this.dirH : this.right.set(1, 0, 0));
    fwd.normalize();
    const back = this.back.copy(fwd).negate();
    const right = this.right.crossVectors(up, back).normalize();
    this.qd.setFromRotationMatrix(this.m.makeBasis(right, up, back));
    this.qe.copy(craft.quaternion).invert().multiply(this.qd);
    if (this.qe.w < 0) this.qe.set(-this.qe.x, -this.qe.y, -this.qe.z, -this.qe.w);
    const s = Math.sqrt(Math.max(0, 1 - this.qe.w * this.qe.w));
    const angle = 2 * Math.acos(Math.min(1, this.qe.w));
    if (s > 1e-6) cmd.rate.set(this.qe.x / s, this.qe.y / s, this.qe.z / s).multiplyScalar(angle * 0.9);
    else cmd.rate.set(0, 0, 0);
    cmd.rate.set(clamp(cmd.rate.x, 0.3), clamp(cmd.rate.y, 0.3), clamp(cmd.rate.z, 0.25));

    // World acceleration → body-axis jet fractions.
    a.applyQuaternion(this.qi.copy(craft.quaternion).invert());
    cmd.lin.set(a.x / spec.rcsLateral, a.y / (a.y > 0 ? spec.rcsUp : spec.rcsDown), a.z / spec.rcsAxial);
  }
}
