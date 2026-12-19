import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import type { Input } from "../engine/input";
import type { Suit } from "../eva/suit";
import type { Interactable } from "./build";
import type { Interior } from "./interior";

/**
 * Floating through the station in zero g. You move the way crews do: a push
 * off a handrail sets you drifting, and you catch the next rail to slow down,
 * so velocity eases toward what you ask for (and toward zero when you let go)
 * instead of stopping dead. No gravity, no "ground": the station's deck is
 * only a convention, so the view keeps the station's +Y as up (as crews do,
 * to read the labels) while you look and fly in any direction.
 *
 * Everything here is in station-local metres (the interior's frame).
 */

const RADIUS = 0.26;
const SPEED = 1.6;
const SPRINT = 2.6;
const ACCEL = 2.4;
/** Hand-over-hand braking when you let go of the keys (1/s). */
const CATCH = 1.6;

export class Crew {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  firstPerson = true;
  /** The item you're looking at within reach (for the F prompt), or null. */
  focus: Interactable | null = null;
  /** Hit a wall this frame at this speed (for a thud). */
  bump = 0;
  private reach = 0;
  private t = 0;
  private q = new Quaternion();
  private m = new Matrix4();
  private fwd = new Vector3();
  private right = new Vector3();
  private up = new Vector3(0, 1, 0);
  private want = new Vector3();
  private tmp = new Vector3();
  private tmp2 = new Vector3();

  constructor(readonly suit: Suit) {}

  /** Appear at p (station-local), looking along `dir`. */
  place(p: Vector3, dir: Vector3) {
    this.position.copy(p);
    this.velocity.set(0, 0, 0);
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
  }

  /** View direction (station-local). */
  look(out: Vector3) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  update(dt: number, input: Input | null, interior: Interior, frozen: boolean) {
    this.t += dt;
    if (input && !frozen) {
      this.yaw -= input.look.x;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - input.look.y));
    }
    const f = this.look(this.fwd);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let mf = 0, ms = 0, mu = 0, sprint = false;
    if (input && !frozen) {
      mf = (input.down("KeyW") ? 1 : 0) - (input.down("KeyS") ? 1 : 0);
      ms = (input.down("KeyD") ? 1 : 0) - (input.down("KeyA") ? 1 : 0);
      mu = (input.down("Space") ? 1 : 0) - (input.down("KeyC", "ControlLeft") ? 1 : 0);
      sprint = input.down("ShiftLeft", "ShiftRight");
    }
    // Where you want to drift: along the view (you fly where you look), plus strafe and up/down.
    this.want.copy(f).multiplyScalar(mf).addScaledVector(this.right, ms).addScaledVector(this.up, mu);
    const moving = this.want.lengthSq() > 0;
    if (moving) this.want.normalize().multiplyScalar(sprint ? SPRINT : SPEED);
    const dv = this.tmp.copy(this.want).sub(this.velocity);
    const rate = moving ? ACCEL : CATCH * Math.max(0.3, this.velocity.length());
    if (dv.length() > rate * dt) dv.setLength(rate * dt);
    this.velocity.add(dv);
    if (!moving && this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0);

    // Hatchways: drifting at one, you line up with it (your hands find the frame).
    if (moving) this.funnel(interior, dt);

    // Move axis by axis, so a wall stops only the part of the motion going into it.
    this.bump = 0;
    const p = this.position;
    for (const ax of ["x", "y", "z"] as const) {
      const step = this.velocity[ax] * dt;
      if (step === 0) continue;
      p[ax] += step;
      if (!interior.free(p, RADIUS)) {
        p[ax] -= step;
        this.bump = Math.max(this.bump, Math.abs(this.velocity[ax]));
        this.velocity[ax] *= -0.15; // a soft bounce off the padding
      }
    }
    // Never stuck: if something (a closing door) put us in a wall, ease back to the last free spot.
    if (!interior.free(p, RADIUS * 0.5)) this.velocity.multiplyScalar(0.5);

    this.reach = Math.max(0, this.reach - dt * 2);
    this.pose(dt, moving);
    this.focus = this.pick(interior);
  }

  /** Near an open hatchway you're moving toward, ease sideways onto its centreline. */
  private funnel(interior: Interior, dt: number) {
    const v = this.velocity;
    if (v.lengthSq() < 0.04) return;
    for (const b of interior.air) {
      if (!b.hatch || !interior.isOpen(b.hatch)) continue;
      const c = this.tmp2.addVectors(b.min, b.max).multiplyScalar(0.5);
      const size = this.tmp.subVectors(b.max, b.min);
      const ax = size.x > size.y && size.x > size.z ? "x" : size.y > size.z ? "y" : "z";
      const d = c[ax] - this.position[ax];
      if (Math.abs(d) > size[ax] / 2 + 1.2 || Math.sign(d) !== Math.sign(v[ax]) || Math.abs(v[ax]) < 0.15) continue;
      for (const o of ["x", "y", "z"] as const) {
        if (o === ax) continue;
        const off = c[o] - this.position[o];
        if (Math.abs(off) > 1.1) continue;
        this.position[o] += off * Math.min(1, dt * 3.5);
      }
    }
  }

  /** The nearest interactable in front of you within arm's reach (≈ 1.6 m). */
  private pick(interior: Interior) {
    const eye = this.eye(this.tmp);
    const f = this.fwd;
    let best: Interactable | null = null;
    let bestScore = Infinity;
    for (const it of interior.items) {
      const to = this.tmp2.subVectors(it.at, eye);
      const d = to.length();
      if (d > 1.9) continue;
      const cos = d < 1e-3 ? 1 : to.dot(f) / d;
      if (cos < 0.55) continue;
      const score = d * (2 - cos);
      if (score < bestScore) {
        bestScore = score;
        best = it;
      }
    }
    return best;
  }

  /** Reach out (an interaction): the right arm extends for a moment. */
  gesture() {
    this.reach = 1;
  }

  eye(out: Vector3) {
    return out.copy(this.position).addScaledVector(this.up, 0.42);
  }

  /** The body: oriented to the view (yaw fully, a little of the pitch), in the neutral body posture. */
  private pose(dt: number, moving: boolean) {
    const s = this.suit;
    const sp = Math.min(1, this.velocity.length() / SPEED);
    // Yaw with the view; tip with a third of the pitch, and lean into the direction of travel.
    const tilt = this.pitch * 0.35 - (moving ? 0.45 * sp : 0.05);
    s.root.quaternion.setFromAxisAngle(this.up, this.yaw).multiply(this.q.setFromAxisAngle(this.tmp.set(1, 0, 0), tilt));
    // Suit root sits at the soles: put the chest at `position`.
    s.root.position.copy(this.position).addScaledVector(this.tmp.set(0, -1, 0).applyQuaternion(s.root.quaternion), s.dims.pelvis + 0.32);
    const b = s.bones;
    // NASA's neutral body posture: hips and knees half bent, arms floating up in front.
    const breathe = Math.sin(this.t * 1.3) * 0.03;
    const swim = moving ? Math.sin(this.t * 4.5) : 0;
    b.hipL.rotation.set(0.75 + breathe, 0, -0.1);
    b.hipR.rotation.set(0.7 - breathe, 0, 0.1);
    b.kneeL.rotation.x = -0.95 - sp * 0.3;
    b.kneeR.rotation.x = -0.9 - sp * 0.35;
    b.ankleL.rotation.x = b.ankleR.rotation.x = 0.35;
    b.spine.rotation.x = 0.12;
    b.neck.rotation.x = -0.15;
    // Hand over hand: alternate reaches while you translate.
    const reachL = 0.7 + (moving ? 0.6 * Math.max(0, swim) * sp : 0);
    const reachR = 0.7 + (moving ? 0.6 * Math.max(0, -swim) * sp : 0) + this.reach * 0.8;
    b.shoulderL.rotation.set(reachL + breathe, 0, -0.35);
    b.shoulderR.rotation.set(reachR - breathe, 0, 0.35);
    b.elbowL.rotation.x = 1.1 - reachL * 0.4;
    b.elbowR.rotation.x = 1.1 - reachR * 0.45;
    void dt;
  }

  /** World camera from the station frame `toWorld`: first person at the eye, third person behind (kept inside). */
  cameraPose(cam: PerspectiveCamera, toWorld: Matrix4, stationQ: Quaternion, interior: Interior) {
    const eye = this.eye(this.tmp);
    const f = this.look(this.fwd);
    if (this.firstPerson) {
      // Just in front of the helmet visor.
      cam.position.copy(eye).addScaledVector(f, 0.12);
    } else {
      const want = this.tmp2.copy(eye).addScaledVector(f, -2.1).addScaledVector(this.up, 0.35);
      interior.clampCamera(eye, want, cam.position);
    }
    const target = this.tmp2.copy(cam.position).add(f);
    cam.position.applyMatrix4(toWorld);
    target.applyMatrix4(toWorld);
    cam.up.copy(this.up).applyQuaternion(stationQ);
    this.m.lookAt(cam.position, target, cam.up);
    cam.quaternion.setFromRotationMatrix(this.m);
  }
}
