import { Matrix4, Quaternion, Vector3, type Object3D, type PerspectiveCamera } from "three";
import type { Input } from "../engine/input";
import { Body } from "./hands/body";
import { Hands, type HandKeys } from "./hands/index";
import type { Room } from "./hands/physics";
import type { Interactions } from "./interact";
import type { Interior } from "./interior";

/**
 * Floating through the station in zero g. You move the way crews do: a push
 * off a handrail sets you drifting, and you catch the next rail to slow down,
 * so velocity eases toward what you ask for (and toward zero when you let go)
 * instead of stopping dead. No gravity, no "ground": the station's deck is
 * only a convention, so the view keeps the station's +Y as up (as crews do,
 * to read the labels) while you look and fly in any direction.
 *
 * How you move is decided here and only here. The hands (hands/index.ts) are
 * told where you are and how fast, and find the rails that explain it: they
 * never push back on the controls.
 *
 * Everything here is in station-local metres (the interior's frame).
 */

export const RADIUS = 0.26;
/** Head and shoulders against bags, racks and open doors: closer than to a wall, they give a little. */
const REACH_IN = 0.18;
const SPEED = 1.6;
const SPRINT = 2.6;
/** His eyes above his middle, and how far they come down when he bends to the deck (m). */
const EYES = 0.42, STOOP = 0.26;
/** How far head and shoulders lean over to something the rest of him can't get nearer to (m), how near they want to be, and the room a head needs. */
const LEAN = 0.4, CLOSE = 0.44, HEAD = 0.1;
const ACCEL = 2.4;
/** Hand-over-hand braking when you let go of the keys (1/s). */
const CATCH = 1.6;

export class Crew {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  pitch = 0;
  firstPerson = true;
  /** Hit a wall this frame at this speed (for a thud). */
  bump = 0;
  /** The pilot, out of his seat, and what his hands are doing. */
  readonly body: Body;
  readonly hands: Hands;
  /** How far he has bent down to something low (m). */
  private stoop = 0;
  /** Which way he leans over, and how far (m; level). */
  private lean = new Vector3();
  private m = new Matrix4();
  private fwd = new Vector3();
  private right = new Vector3();
  private up = new Vector3(0, 1, 0);
  private want = new Vector3();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private keys: HandKeys = { use: false, useHeld: false, trigger: false, drop: false, toss: false, swap: false, inspect: false, turn: 0 };
  private state = { eye: new Vector3(), yaw: 0, pitch: 0, velocity: this.velocity, moving: false, keys: null as HandKeys | null };

  /** `parent`: the interior's root. `things`: what there is to hold and work. `room`: where there is air. */
  constructor(parent: Object3D, things: Interactions, room: Room) {
    this.body = new Body(parent, "crew-aboard");
    this.hands = new Hands(this.body, things, room);
  }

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
    if (input && !frozen) {
      this.yaw -= input.look.x;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - input.look.y));
    }
    const f = this.look(this.fwd);
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let mf = 0, ms = 0, mu = 0, sprint = false;
    const live = input && !frozen ? input : null;
    if (live) {
      mf = (live.down("KeyW") ? 1 : 0) - (live.down("KeyS") ? 1 : 0);
      ms = (live.down("KeyD") ? 1 : 0) - (live.down("KeyA") ? 1 : 0);
      mu = (live.down("Space") ? 1 : 0) - (live.down("KeyC", "ControlLeft") ? 1 : 0);
      sprint = live.down("ShiftLeft", "ShiftRight");
    }
    // Where you want to drift: along the view (you fly where you look), plus strafe and up/down.
    this.want.copy(f).multiplyScalar(mf).addScaledVector(this.right, ms).addScaledVector(this.up, mu);
    const moving = this.want.lengthSq() > 0;
    if (moving) this.want.normalize().multiplyScalar(sprint ? SPRINT : SPEED);
    // F on something just out of reach: a pull on the nearest rail takes you to it (any key of your own cancels).
    const pulled = !moving && this.hands.pull(this.want);
    const dv = this.tmp.copy(this.want).sub(this.velocity);
    const rate = moving || pulled ? ACCEL : CATCH * Math.max(0.3, this.velocity.length());
    if (dv.length() > rate * dt) dv.setLength(rate * dt);
    this.velocity.add(dv);
    if (!moving && !pulled && this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0);

    // Hatchways: drifting at one, you line up with it (your hands find the frame).
    // (Pulled to something in a hatchway too: by where you are being taken, since the frame may be stopping you.)
    if (moving) this.funnel(interior, dt);
    else if (pulled) this.funnel(interior, dt, this.want);

    // Move axis by axis, so a wall stops only the part of the motion going into it.
    this.bump = 0;
    const p = this.position;
    for (const ax of ["x", "y", "z"] as const) {
      const step = this.velocity[ax] * dt;
      if (step === 0) continue;
      const deep = interior.depth(p, REACH_IN);
      p[ax] += step;
      // Things stop you too, but never hold you: from inside one, any move outwards is free.
      if (!interior.free(p, RADIUS) || interior.depth(p, REACH_IN) > deep + 1e-6) {
        p[ax] -= step;
        this.bump = Math.max(this.bump, Math.abs(this.velocity[ax]));
        this.velocity[ax] *= -0.15; // a soft bounce off the padding
      }
    }
    // Never stuck: if something (a closing door) put us in a wall, ease back to the last free spot.
    if (!interior.free(p, RADIUS * 0.5)) this.velocity.multiplyScalar(0.5);

    // The body and its hands, from where that left you.
    const k = this.keys, st = this.state;
    if (live) {
      k.use = live.justPressed("KeyF");
      k.useHeld = live.down("KeyF");
      k.trigger = live.fireHeld;
      k.drop = live.justPressed("Mouse2");
      k.toss = live.justPressed("KeyT");
      k.swap = live.justPressed("KeyX");
      k.inspect = live.justPressed("KeyR");
      k.turn = (live.down("KeyE") ? 1 : 0) - (live.down("KeyQ") ? 1 : 0);
    }
    // A cupboard in the deck is further down than an upright body reaches: he bends to it while he works it.
    const low = this.hands.reaching(this.tmp), bend = low ? Math.max(0, Math.min(STOOP, p.y + EYES - low.y - 0.42)) : 0;
    this.stoop += (bend - this.stoop) * (1 - Math.exp(-5 * dt));
    // Something beside or behind what holds his body off (a suit, a bag, a door's own frame): he leans over to it.
    this.want.set(0, 0, 0);
    if (low && (this.hands.stuck || this.lean.lengthSq() > 1e-4)) this.leanTo(low, interior, this.want);
    this.lean.lerp(this.want, 1 - Math.exp(-5 * dt));
    this.eye(st.eye);
    st.yaw = this.yaw;
    st.pitch = this.pitch;
    st.moving = moving;
    st.keys = live ? k : null;
    this.body.setFirstPerson(this.firstPerson);
    this.hands.update(dt, st);
  }

  /**
   * Near a hatchway you're moving toward (a shut one too, up to its door), ease sideways onto its centreline. Only one you are in line with, or
   * nearly (drifting to something with F: only if that lies through it): else it holds you off things on the walls near it.
   */
  private funnel(interior: Interior, dt: number, v = this.velocity) {
    if (v.lengthSq() < 0.04) return;
    for (const b of interior.air) {
      // A shut door is as far as F can take you: straight to its frame then, not to its middle.
      if (!b.leaves && (!b.hatch || (v !== this.velocity && !interior.isOpen(b.hatch)))) continue;
      // A cabin's doorway is just wide enough: only for whoever goes straight at it, not for all who pass.
      if (b.leaves && Math.abs(v.x) < 0.8 * v.length()) continue;
      const c = this.tmp2.addVectors(b.min, b.max).multiplyScalar(0.5);
      const size = this.tmp.subVectors(b.max, b.min);
      const ax = b.leaves ? "x" : size.x > size.y && size.x > size.z ? "x" : size.y > size.z ? "y" : "z";
      const d = c[ax] - this.position[ax], wide = b.leaves ? 0.35 : v === this.velocity ? 1.1 : 0.55;
      if ((["x", "y", "z"] as const).some((o) => o !== ax && Math.abs(c[o] - this.position[o]) > wide)) continue;
      if (Math.abs(d) > size[ax] / 2 + 1.2 || Math.sign(d) !== Math.sign(v[ax]) || Math.abs(v[ax]) < 0.15) continue;
      for (const o of ["x", "y", "z"] as const) {
        if (o === ax) continue;
        // In a cabin there is room up and down, and next to none sideways: what pulls him sideways must not pin him to the jamb.
        if (b.leaves && o === "y" && this.position.y > b.min.y + RADIUS && this.position.y < b.max.y - RADIUS) continue;
        if (b.leaves) this.velocity[o] = 0;
        this.position[o] += (c[o] - this.position[o]) * Math.min(1, dt * 3.5);
      }
    }
  }

  eye(out: Vector3) {
    return out.copy(this.position).add(this.lean).addScaledVector(this.up, EYES - this.stoop);
  }

  /** How he must lean for his shoulders to get near enough to `to`: as far as there is room for his head and chest on the way. */
  private leanTo(to: Vector3, interior: Interior, out: Vector3) {
    const at = this.tmp2, p = this.position, room = (k: number, down: number) => {
      at.set(p.x + out.x * k, p.y + EYES - this.stoop - down, p.z + out.z * k);
      return { free: interior.free(at, HEAD), deep: interior.depth(at, HEAD) };
    };
    // Where the shoulders are without it.
    out.copy(this.hands.shoulders(at)).sub(this.lean).sub(to).negate();
    const far = out.length(), level = Math.hypot(out.x, out.z), need = Math.min(LEAN, far - CLOSE);
    if (need <= 0 || level < 1e-3) return void out.set(0, 0, 0);
    out.setY(0).multiplyScalar(need / level);
    let k = 1;
    for (const down of [0, 0.35]) {
      const from = room(0, down);
      for (let i = 1; i <= 6 && i / 6 <= k; i++) {
        const r = room(i / 6, down);
        if ((from.free && !r.free) || r.deep > from.deep + 1e-6) k = (i - 1) / 6;
      }
    }
    out.multiplyScalar(k);
  }

  /** World camera from the station frame `toWorld`: first person between his eyes, third person behind (kept inside). */
  cameraPose(cam: PerspectiveCamera, toWorld: Matrix4, stationQ: Quaternion, interior: Interior) {
    const eye = this.eye(this.tmp);
    const f = this.look(this.fwd);
    if (this.firstPerson) cam.position.copy(eye);
    else {
      const want = this.tmp2.copy(eye).addScaledVector(f, -2.1).addScaledVector(this.up, 0.35);
      interior.clampCamera(eye, want, cam.position);
    }
    const target = this.tmp2.copy(cam.position).add(f);
    cam.position.applyMatrix4(toWorld);
    target.applyMatrix4(toWorld);
    cam.up.copy(this.up).applyQuaternion(stationQ);
    this.m.lookAt(cam.position, target, cam.up);
    cam.quaternion.setFromRotationMatrix(this.m);
    this.body.frame(cam);
  }
}
