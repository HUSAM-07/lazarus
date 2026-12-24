import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from "three";
import type { Ground } from "../ground";
import type { SolidBox, Solids } from "../types";
import type { CarBody } from "./physics";
import { SEAT } from "./spec";

export type View = "chase" | "bonnet" | "inside";
export const VIEWS: readonly View[] = ["chase", "bonnet", "inside"];

/** From the bonnet: over the base of the windscreen, where the road fills the picture. */
const BONNET = { x: 0, y: 1.16, z: -0.72 } as const;
/** Seconds after the mouse last moved before the view swings back ahead (only on the move). */
const LOOK_BACK = 1.4;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

/**
 * Three places to see the drive from.
 *
 * - Chase: tied to the car itself, not dragged behind it, so nothing shudders at speed. What lags is its direction: it
 *   follows where the car is going more than where it points, so a slide shows its flank. It backs off and widens with
 *   speed, sinks back under power and closes up under braking, and never goes through a wall or the road.
 * - Bonnet, and the driver's eyes: the head is a mass on a neck. It leans against braking and cornering, keeps half of
 *   the body's roll out, and turns into a bend before the car does.
 */
export class CarCamera {
  view: View = "chase";
  private yaw = 0;
  private y = 0;
  private far = 5.4;
  private clear = 1;
  private lead = 0;
  private fov = 52;
  /** The mouse's turn away from the usual view, and how long since it moved. */
  private lookYaw = 0;
  private lookPitch = 0;
  private idle = 9;
  /** The head: offsets (m) and their speeds. */
  private head = new Vector3();
  private headV = new Vector3();
  private shake = 0;
  private blend = 1;
  private fromP = new Vector3();
  private fromQ = new Quaternion();
  private fromFov = 50;
  private boxes: SolidBox[] = [];
  private hit;
  private a = new Vector3();
  private b = new Vector3();
  private up = new Vector3();
  private q = new Quaternion();
  private m = new Matrix4();

  constructor(private ground: Pick<Ground, "at">, private solids: Solids, hit: Parameters<Ground["at"]>[3]) {
    this.hit = hit;
  }

  /** Close to its own bodywork: draw the car with a near plane of its own. */
  get close() {
    return this.view !== "chase";
  }

  /** Take over from wherever the camera is, over the next second. */
  start(cam: PerspectiveCamera, body: CarBody) {
    this.yaw = heading(body.quaternion, this.a);
    this.y = body.position.y;
    this.lookYaw = this.lookPitch = this.lead = 0;
    this.idle = 9;
    this.clear = 1;
    this.head.set(0, 0, 0);
    this.headV.set(0, 0, 0);
    this.fromP.copy(cam.position);
    this.fromQ.copy(cam.quaternion);
    this.fromFov = cam.fov;
    this.blend = 0;
  }
  /** The car was put somewhere else. */
  cut(body: CarBody) {
    this.yaw = heading(body.quaternion, this.a);
    this.y = body.position.y;
    this.blend = this.clear = 1;
  }
  next() {
    this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
    this.lookYaw = this.lookPitch = 0;
    this.blend = 1;
  }
  bump(speed: number) {
    this.shake = Math.min(1, this.shake + speed * 0.09);
    this.headV.y += Math.min(0.5, speed * 0.05);
  }

  look(x: number, y: number) {
    if (Math.abs(x) + Math.abs(y) < 1e-5) return;
    this.idle = 0;
    this.lookYaw = this.close ? clamp(this.lookYaw - x, -2.5, 2.5) : wrap(this.lookYaw - x);
    this.lookPitch = this.close ? clamp(this.lookPitch - y, -0.9, 0.7) : clamp(this.lookPitch + y, -0.32, 1.1);
  }

  place(cam: PerspectiveCamera, body: CarBody, dt: number, time: number) {
    const v = Math.abs(body.forward), h = heading(body.quaternion, this.a);
    this.idle += dt;
    if (this.idle > LOOK_BACK && v > 3) {
      const k = ease(3.2, dt);
      this.lookYaw -= wrap(this.lookYaw) * k;
      this.lookPitch -= this.lookPitch * k;
    }
    this.shake *= Math.exp(-6 * dt);
    this.lead += (clamp(body.steer, -0.5, 0.5) * clamp(v / 9, 0, 1) - this.lead) * ease(3.5, dt);
    if (this.view === "chase") this.chase(cam, body, dt, h, v);
    else this.eyes(cam, body, dt, v);
    // Rough road and speed: a tremble of a few millimetres, on frequencies that never line up.
    const s = (this.shake * 0.05 + clamp((v - 25) / 45, 0, 1) * 0.0035 * Math.min(1, body.grounded)) * (this.close ? 0.35 : 1);
    if (s > 1e-5) cam.position.add(this.a.set(Math.sin(time * 61) + Math.sin(time * 37.7), Math.sin(time * 71.3) + Math.sin(time * 43.1), Math.sin(time * 53.9)).multiplyScalar(s * 0.5));
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 1.1);
      const k = this.blend * this.blend * (3 - 2 * this.blend);
      cam.position.lerpVectors(this.fromP, cam.position, k);
      cam.quaternion.slerpQuaternions(this.fromQ, this.q.copy(cam.quaternion), k);
      cam.fov = this.fromFov + (this.fov - this.fromFov) * k;
    } else cam.fov = this.fov;
    const near = this.close ? 0.07 : 0.4;
    cam.near = near;
    cam.updateProjectionMatrix();
  }

  private chase(cam: PerspectiveCamera, body: CarBody, dt: number, h: number, v: number) {
    // Where it is going, once it goes; where it points, before that and in reverse.
    const { velocity } = body, going = Math.hypot(velocity.x, velocity.z), k = clamp((going - 3) / 6, 0, 1) * (body.forward > 0 ? 1 : 0);
    const slip = going > 0.5 ? clamp(wrap(Math.atan2(-velocity.x, -velocity.z) - h), -0.9, 0.9) * k : 0;
    this.yaw += wrap(h + slip * 0.55 - this.yaw) * ease(2.6 + v * 0.13, dt);
    this.far += (5.0 + v * 0.016 + clamp(body.gx, -1, 1) * 0.42 - this.far) * ease(3, dt);
    this.y += (body.position.y - this.y) * ease(14, dt);
    if (Math.abs(body.position.y - this.y) > 1.2) this.y = body.position.y;
    this.fov += (50 + clamp(v / 62, 0, 1) * 17 - this.fov) * ease(3, dt);

    const yaw = this.yaw + this.lookYaw, pitch = 0.155 + this.lookPitch, aim = this.a.set(body.position.x, this.y + 0.98, body.position.z);
    const dir = this.b.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // Out quickly when a wall comes, back in slowly when it goes.
    const free = this.reach(aim, dir, this.far) / this.far;
    this.clear = free < this.clear ? free : this.clear + (free - this.clear) * ease(2.5, dt);
    cam.position.copy(aim).addScaledVector(dir, this.far * this.clear);
    const floor = this.ground.at(cam.position.x, cam.position.z, cam.position.y, this.hit).y + 0.35;
    if (cam.position.y < floor) cam.position.y = floor;
    cam.up.set(0, 1, 0);
    // Look past the roof, and a little into the bend.
    const into = yaw - this.lead * 0.3;
    aim.y += 0.12;
    cam.lookAt(aim.x - Math.sin(into) * 3, aim.y, aim.z - Math.cos(into) * 3);
  }

  /** How far from `o` along `d` before a wall (30 cm short of it), at most `max`. */
  private reach(o: Vector3, d: Vector3, max: number) {
    const n = this.solids.query(o.x + d.x * max * 0.5, o.z + d.z * max * 0.5, max * 0.5 + 1, this.boxes), pad = 0.3;
    let t = max;
    for (let i = 0; i < n; i++) {
      const b = this.boxes[i], c = Math.cos(b.angle), s = Math.sin(b.angle), qx = o.x - b.x, qz = o.z - b.z;
      const px = qx * c - qz * s, pz = qx * s + qz * c, dx = d.x * c - d.z * s, dz = d.x * s + d.z * c;
      let t0 = 0, t1 = t;
      for (const [p, v, lo, hi] of [[px, dx, -b.hx - pad, b.hx + pad], [o.y, d.y, b.y0 - pad, b.y1 + pad], [pz, dz, -b.hz - pad, b.hz + pad]]) {
        if (Math.abs(v) < 1e-6) {
          if (p < lo || p > hi) t1 = -1;
          continue;
        }
        const u = (lo - p) / v, w = (hi - p) / v;
        t0 = Math.max(t0, Math.min(u, w));
        t1 = Math.min(t1, Math.max(u, w));
      }
      // Already inside its margin (scraping along it): it is beside the car, not behind.
      if (t0 < t1 && t0 > 0) t = t0;
    }
    return Math.max(t, 1.7);
  }

  private eyes(cam: PerspectiveCamera, body: CarBody, dt: number, v: number) {
    const inside = this.view === "inside", at = inside ? SEAT.eye : BONNET;
    // Neck: 2.2 Hz, well damped. Pushed back under power, out in a bend, down in a dip.
    const w = 14, z = 0.75, to = this.a.set(-clamp(body.gy, -1.4, 1.4) * 0.03, 0, clamp(body.gx, -1.3, 1.3) * 0.032);
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 120) {
      const s = Math.min(left, 1 / 120);
      this.headV.addScaledVector(to.sub(this.head), w * w * s).multiplyScalar(Math.exp(-2 * z * w * s));
      to.add(this.head);
      this.head.addScaledVector(this.headV, s);
    }
    const lean = inside ? 1 : 0;
    this.fov += ((inside ? 66 : 60) + clamp(v / 62, 0, 1) * 9 - this.fov) * ease(4, dt);
    // Looking over a shoulder, the head goes round with the eyes.
    const over = Math.abs(this.lookYaw) > 1.2 ? (Math.abs(this.lookYaw) - 1.2) * 0.16 * Math.sign(this.lookYaw) : 0;
    cam.position.set(at.x + this.head.x * lean - over * lean, at.y + this.head.y * lean, at.z + this.head.z * lean).applyQuaternion(body.quaternion).add(body.position);
    // Half of the body's lean stays in the shoulders.
    this.up.set(0, 1, 0).applyQuaternion(body.quaternion).lerp(this.a.set(0, 1, 0), inside ? 0.45 : 0.25).normalize();
    const yaw = this.lookYaw - this.lead * (inside ? 0.42 : 0.12), pitch = this.lookPitch - (inside ? 0.055 : 0.07);
    this.b.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).applyQuaternion(body.quaternion);
    cam.quaternion.setFromRotationMatrix(this.m.lookAt(this.a.set(0, 0, 0), this.b, this.up));
    cam.up.copy(this.up);
  }
}

/** Yaw (about +y) of the way the nose points. */
export function heading(q: Quaternion, tmp: Vector3) {
  tmp.set(0, 0, -1).applyQuaternion(q);
  return Math.atan2(-tmp.x, -tmp.z);
}
