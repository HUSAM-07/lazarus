import { Matrix3, Quaternion, Vector3 } from "three";
import { type Interactions, type Prop, type Solid } from "../interact";

/**
 * Loose things in weightlessness. Each prop is a rigid body made of a few balls (taken from
 * its solids): it drifts, tumbles about its own axes as a real thing does (angular momentum
 * is what is kept, so a long thing wobbles), bounces softly off the padding and off other
 * things, is slowed by the cabin's air, and goes to sleep when it has all but stopped.
 *
 * The room is whatever `Room.push` says: for a ball that is in a wall, the shortest way out.
 * No DOM, no rendering: scripts/hands-test.mjs runs it in Node.
 */

export interface Room {
  /** If a ball (centre c, radius r, in the interactions' frame) is in something, write the shortest move that frees it and return true. */
  push(c: Vector3, r: number, out: Vector3): boolean;
}
/** A room made of boxes of free air (the station's own description of itself). */
export function boxRoom(boxes: () => Iterable<{ min: Vector3; max: Vector3 }>): Room {
  const q = new Vector3();
  return {
    push(c, r, out) {
      let best = Infinity;
      for (const b of boxes()) {
        // The nearest place in this box where the ball fits.
        const fit = (lo: number, hi: number, v: number) => (hi - lo < 2 * r ? (lo + hi) / 2 : Math.max(lo + r, Math.min(hi - r, v)));
        q.set(fit(b.min.x, b.max.x, c.x), fit(b.min.y, b.max.y, c.y), fit(b.min.z, b.max.z, c.z));
        const d = q.distanceToSquared(c);
        if (d < best) (best = d), out.subVectors(q, c);
        if (d === 0) return false;
      }
      return best < Infinity;
    },
  };
}

interface Body {
  prop: Prop;
  /** Balls in the prop's frame: x, y, z, r. */
  balls: number[];
  /** 1 / moment of inertia about the prop's own axes (through its centre of mass), and that centre. */
  invI: Vector3;
  com: Vector3;
  still: number;
}
/** Something that moves on its own and shoves loose things aside: the crew's body and hands. */
export interface Pusher { at: Vector3; radius: number; velocity: Vector3 }

const AIR = 0.1, AIR_SPIN = 0.07, BOUNCE = 0.38, GRIP = 0.35, SLEEP_V = 0.006, SLEEP_W = 0.03;
const P = new Vector3(), D = new Vector3(), N = new Vector3(), RA = new Vector3(), RB = new Vector3(), VA = new Vector3(), VB = new Vector3(), T = new Vector3(), W = new Vector3(), CA = new Vector3(), CB = new Vector3(), J = new Vector3();
const QD = new Quaternion(), QI = new Quaternion(), M = new Matrix3();
void M;

function ballsOf(solid: readonly Solid[]) {
  const out: number[] = [];
  for (const s of solid) {
    if (s.type === "sphere") out.push(...s.c, s.r);
    else if (s.type === "capsule") {
      const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]), n = Math.max(1, Math.min(5, Math.ceil(len / (s.r * 1.6))));
      for (let i = 0; i <= n; i++) out.push(s.a[0] + ((s.b[0] - s.a[0]) * i) / n, s.a[1] + ((s.b[1] - s.a[1]) * i) / n, s.a[2] + ((s.b[2] - s.a[2]) * i) / n, s.r);
    } else {
      // A box: balls of its least half-size along its two longer ways.
      const r = Math.min(...s.half), n = s.half.map((h) => Math.max(0, Math.min(3, Math.round((h - r) / (r * 1.3)))));
      for (let i = -n[0]; i <= n[0]; i++) for (let j = -n[1]; j <= n[1]; j++) for (let k = -n[2]; k <= n[2]; k++)
        out.push(s.c[0] + (n[0] ? (i / n[0]) * (s.half[0] - r) : 0), s.c[1] + (n[1] ? (j / n[1]) * (s.half[1] - r) : 0), s.c[2] + (n[2] ? (k / n[2]) * (s.half[2] - r) : 0), r);
    }
  }
  return out;
}

export class Loose {
  private bodies = new Map<Prop, Body>();
  private things: Interactions;
  private room: Room;
  /** Things awake after the last step. */
  awake = 0;

  constructor(things: Interactions, room: Room) {
    this.things = things;
    this.room = room;
  }

  private body(p: Prop) {
    let b = this.bodies.get(p);
    if (!b) {
      const balls = ballsOf(p.def.solid), com = new Vector3(), I = new Vector3();
      let m = 0;
      for (let i = 0; i < balls.length; i += 4) { const w = balls[i + 3] ** 3; com.x += balls[i] * w; com.y += balls[i + 1] * w; com.z += balls[i + 2] * w; m += w; }
      com.multiplyScalar(1 / (m || 1));
      // Each ball: a share of the mass by its volume; a solid ball's own 2/5 m r² plus where it sits.
      for (let i = 0; i < balls.length; i += 4) {
        const w = (balls[i + 3] ** 3 / (m || 1)) * p.def.mass, x = balls[i] - com.x, y = balls[i + 1] - com.y, z = balls[i + 2] - com.z, own = 0.4 * w * balls[i + 3] ** 2;
        I.x += own + w * (y * y + z * z); I.y += own + w * (x * x + z * z); I.z += own + w * (x * x + y * y);
      }
      b = { prop: p, balls, invI: new Vector3(1 / I.x, 1 / I.y, 1 / I.z), com, still: 0 };
      this.bodies.set(p, b);
    }
    return b;
  }

  /** Let it go: adrift from where it is, with this velocity (m/s) and spin (rad/s). */
  release(p: Prop, velocity: Vector3, spin: Vector3) {
    p.state = "loose";
    p.hand = null;
    p.asleep = false;
    p.velocity.copy(velocity);
    p.spin.copy(spin);
    this.body(p).still = 0;
  }

  /** ω → I⁻¹-weighted (world), through the prop's own axes. */
  private invInertia(b: Body, v: Vector3) {
    QI.copy(b.prop.quaternion).invert();
    return v.applyQuaternion(QI).multiply(b.invI).applyQuaternion(b.prop.quaternion);
  }
  /** A push j at point r (from the centre of mass, world axes). */
  private impulse(b: Body, j: Vector3, r: Vector3) {
    b.prop.velocity.addScaledVector(j, 1 / b.prop.def.mass);
    b.prop.spin.add(this.invInertia(b, T.crossVectors(r, j)));
    b.prop.asleep = false;
    b.still = 0;
  }
  /** 1 / (the mass a push along n at r meets). */
  private give(b: Body, r: Vector3, n: Vector3) {
    T.crossVectors(r, n);
    return 1 / b.prop.def.mass + this.invInertia(b, W.copy(T)).cross(r).dot(n);
  }

  step(dt: number, pushers: readonly Pusher[] = []) {
    dt = Math.min(dt, 1 / 30);
    this.awake = 0;
    const list: Body[] = [];
    for (const p of this.things.props) if (p.state === "loose") list.push(this.body(p));
    for (const b of list) {
      const p = b.prop;
      // A sleeper only listens for whoever might knock into it.
      if (p.asleep) for (const u of pushers) if (u.at.distanceToSquared(p.position) < (p.reach + u.radius) ** 2) p.asleep = false;
      if (p.asleep) continue;
      this.awake++;
      // Drift and tumble. Angular momentum L = I ω is kept: ω is found again from it after the turn.
      QI.copy(p.quaternion).invert();
      const L = J.copy(p.spin).applyQuaternion(QI);
      L.set(L.x / b.invI.x, L.y / b.invI.y, L.z / b.invI.z).applyQuaternion(p.quaternion);
      CA.copy(b.com).applyQuaternion(p.quaternion); // centre of mass from the origin, before the turn
      const w = p.spin.length();
      if (w > 1e-6) p.quaternion.premultiply(QD.setFromAxisAngle(T.copy(p.spin).multiplyScalar(1 / w), w * dt)).normalize();
      QI.copy(p.quaternion).invert();
      p.spin.copy(L).applyQuaternion(QI).multiply(b.invI).applyQuaternion(p.quaternion);
      // It turns about its centre of mass, not its origin.
      CB.copy(b.com).applyQuaternion(p.quaternion);
      p.position.add(CA).sub(CB).addScaledVector(p.velocity, dt);
      p.velocity.multiplyScalar(Math.exp(-AIR * dt));
      p.spin.multiplyScalar(Math.exp(-AIR_SPIN * dt));

      // Walls, and whoever is floating about.
      let hit = 0;
      for (let i = 0; i < b.balls.length; i += 4) {
        const r = b.balls[i + 3];
        RA.set(b.balls[i], b.balls[i + 1], b.balls[i + 2]).applyQuaternion(p.quaternion);
        P.copy(p.position).add(RA);
        RA.sub(CB);
        let depth = 0;
        VB.set(0, 0, 0);
        if (this.room.push(P, r, D)) {
          depth = D.length();
          if (depth > 1e-7) N.copy(D).multiplyScalar(1 / depth);
          else depth = 0;
        }
        if (!depth) for (const u of pushers) {
          D.subVectors(P, u.at);
          const d = D.length(), need = r + u.radius;
          if (d < need && d > 1e-6) { depth = need - d; N.copy(D).multiplyScalar(1 / d); VB.copy(u.velocity); break; }
        }
        if (!depth) continue;
        p.position.addScaledVector(N, depth);
        // Speed of this point into the surface.
        VA.copy(p.velocity).add(T.crossVectors(p.spin, RA)).sub(VB);
        const vn = VA.dot(N);
        if (vn >= 0) continue;
        const k = this.give(b, RA, N), jn = (-(1 + BOUNCE) * vn) / k;
        // A little grip sideways: that is what sets a thing turning when it glances off.
        T.copy(VA).addScaledVector(N, -vn);
        const vt = T.length();
        J.copy(N).multiplyScalar(jn);
        if (vt > 1e-5) J.addScaledVector(T, -Math.min(GRIP * jn, vt / k) / vt);
        this.impulse(b, J, RA);
        hit = Math.max(hit, -vn);
      }
      if (hit > 0.05) this.things.emit({ type: "bump", prop: p, speed: hit });
      if (p.velocity.lengthSq() < SLEEP_V * SLEEP_V && p.spin.lengthSq() < SLEEP_W * SLEEP_W) {
        if ((b.still += dt) > 0.8) (p.asleep = true), p.velocity.set(0, 0, 0), p.spin.set(0, 0, 0);
      } else b.still = 0;
    }
    // One another.
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], c = list[j];
      if (a.prop.asleep && c.prop.asleep) continue;
      const reach = a.prop.reach + c.prop.reach;
      if (a.prop.position.distanceToSquared(c.prop.position) > reach * reach) continue;
      this.pair(a, c);
    }
    for (const b of list) b.prop.sync();
  }

  private pair(a: Body, c: Body) {
    const pa = a.prop, pc = c.prop;
    CA.copy(a.com).applyQuaternion(pa.quaternion);
    CB.copy(c.com).applyQuaternion(pc.quaternion);
    for (let i = 0; i < a.balls.length; i += 4) {
      RA.set(a.balls[i], a.balls[i + 1], a.balls[i + 2]).applyQuaternion(pa.quaternion);
      P.copy(pa.position).add(RA);
      for (let j = 0; j < c.balls.length; j += 4) {
        RB.set(c.balls[j], c.balls[j + 1], c.balls[j + 2]).applyQuaternion(pc.quaternion);
        D.copy(pa.position).add(RA).sub(pc.position).sub(RB);
        const need = a.balls[i + 3] + c.balls[j + 3], d = D.length();
        if (d >= need || d < 1e-6) continue;
        N.copy(D).multiplyScalar(1 / d);
        const ma = pa.def.mass, mc = pc.def.mass, depth = need - d;
        pa.position.addScaledVector(N, (depth * mc) / (ma + mc));
        pc.position.addScaledVector(N, (-depth * ma) / (ma + mc));
        const ra = VA.copy(RA).sub(CA), rc = VB.copy(RB).sub(CB);
        W.copy(pa.velocity).add(T.crossVectors(pa.spin, ra)).sub(pc.velocity).sub(T.crossVectors(pc.spin, rc));
        const vn = W.dot(N);
        if (vn >= 0) continue;
        // give() uses T and W: keep what is needed first.
        const ka = this.give(a, ra, N), kc = this.give(c, rc, N), jn = (-(1 + BOUNCE) * vn) / (ka + kc);
        this.impulse(a, J.copy(N).multiplyScalar(jn), ra);
        this.impulse(c, J.copy(N).multiplyScalar(-jn), rc);
        if (-vn > 0.05) this.things.emit({ type: "bump", prop: pa, speed: -vn });
        return;
      }
    }
  }
}
