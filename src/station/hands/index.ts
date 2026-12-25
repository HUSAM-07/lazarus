import { Quaternion, Vector3 } from "three";
import { type Control, type ControlDef, type GripDef, type Handhold, type HandShape, type Interactions, type Prop, type Side, solidsDistance } from "../interact";
import { effort, REACH } from "./arm";
import type { Body } from "./body";
import { type Anchor, aimThumb, close, type Field, FLOATING, mixPose, pad, PALM, type Pose, PRESS, pose, shapeFor, wristFor } from "./model";
import { Loose, type Pusher, type Room } from "./physics";
import { sheetOfWriting } from "./script";

/**
 * What the two hands do, a frame at a time.
 *
 * Each hand is always in one of three states: floating free (a damped spring pulls it to
 * where a relaxed arm would hang, so it lags when you set off and settles when you stop),
 * following a script (reach, close, move a control, open: a generator, read top to bottom),
 * or planted on something that does not move with you (a rail).
 *
 * Getting about: your velocity is yours (crew.ts); the hands only explain it. Setting off or
 * drifting, the leading hand finds a rail ahead, closes on it and stays there while you go
 * by: that is the pull. Before it is left behind the other hand has the next. Letting go of
 * the keys, a hand catches a rail and the arm gives: that is the brake. At rest one hand
 * keeps a light hold.
 *
 * Everything is in the station's frame (the body's parent). See docs/station/hands.md.
 */

export interface HandKeys {
  /** F, this frame; and held. */
  use: boolean;
  useHeld: boolean;
  /** Left mouse button: use what is held. */
  trigger: boolean;
  /** Right mouse button: let it go. */
  drop: boolean;
  toss: boolean;
  /** To the other hand. */
  swap: boolean;
  inspect: boolean;
  /** Q / E: −1, 0, 1. */
  turn: number;
}
export interface HandsState {
  eye: Vector3;
  yaw: number;
  pitch: number;
  velocity: Vector3;
  /** The player is pushing a movement key. */
  moving: boolean;
  keys: HandKeys | null;
}
export type Focus = { control: Control } | { prop: Prop } | null;

interface Grasp {
  shape: HandShape;
  radius: number;
  open: Pose;
  shut: Pose;
  active: number;
  anchor: Anchor;
  /** Which way round, and from which side (see wristFor). */
  turn: number;
  lean: number;
}
type Script = Generator<void, void, number>;
type View = "carry" | "inspect" | "aim" | "mouth" | "work";

class Hand {
  readonly side: Side;
  readonly s: 1 | -1;
  /** The wrist asked for, and its speed (station frame). */
  readonly pos = new Vector3();
  readonly quat = new Quaternion();
  readonly vel = new Vector3();
  /** Where the wrist really was last frame, and how fast it really moved. */
  readonly was = new Vector3();
  readonly speed = new Vector3();
  readonly target = new Vector3();
  readonly targetWas = new Vector3();
  fingers = pose(FLOATING);
  want = pose(FLOATING);
  rate = 16;
  script: Script | null = null;
  /** Planted on a rail. */
  rail: { hold: Handhold; at: Vector3; grasp: Grasp; light: boolean; t: number; think: number; to: number } | null = null;
  /** What it carries, and how the wrist sits in the prop's frame. */
  prop: Prop | null = null;
  readonly relPos = new Vector3();
  readonly relQuat = new Quaternion();
  grasp: Grasp | null = null;
  view: View = "carry";
  /** The prop's attitude in the view's frame, for carrying and for aiming. */
  readonly carryQuat = new Quaternion();
  readonly aimQuat = new Quaternion();
  inspectTurn = 0;
  /** Seconds since it last let go of a rail (not straight back on). */
  idle = 1;
  started = false;
  /** 0..1: keeping clear of the other hand's work. */
  aside = 0;
  /** Its script only steadies what the other hand has raised: F may take this hand for something else. */
  helping = false;
  constructor(side: Side) {
    this.side = side;
    this.s = side === "R" ? 1 : -1;
  }
  get busy() {
    return !!this.script;
  }
}

const V1 = new Vector3(), V2 = new Vector3(), V3 = new Vector3(), V4 = new Vector3(), V5 = new Vector3(), Q1 = new Quaternion(), Q2 = new Quaternion(), Q3 = new Quaternion(), QV = new Quaternion(), QI = new Quaternion();
const XA = new Vector3(1, 0, 0), YA = new Vector3(0, 1, 0), TMP = pose(), WP = new Vector3(), WQ = new Quaternion();
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Least jerk from 0 to 1: how a hand travels (Flash & Hogan). */
const jerk = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (10 - 15 * t + 6 * t * t));
const wander = (t: number, k: number) => Math.sin(t * 0.61 + k) * 0.5 + Math.sin(t * 0.37 + k * 2.3) * 0.32 + Math.sin(t * 1.13 + k * 0.7) * 0.18;
/** Arm's length for taking hold of something, from the shoulder (m): to the wrist, and what the hand adds when only fingertips need get there. */
const NEAR = REACH - 0.035;
/** Where a carried camera's grip is, from the eye (right hand; m). */
const CARRY_LOW = new Vector3(0.2, -0.3, -0.36);
/** How far his shoulders are under a hatch's frame when a hand goes up to it (m): his eyes are then just below it. */
const UNDER = 0.25;
/** Ways a hand may come at a grip, round its axis (rad). */
const LEANS: Record<HandShape, number[]> = { wrap: [0, 0.7, -0.7, 1.35, -1.35], clamp: [0, 0.45, -0.45, 0.9, -0.9], pinch: [0, 0.5, -0.5, 1, -1], pen: [0, 0.5, -0.5, 1, -1], turn: [0, 0.35, -0.35], press: [0, 0.4, -0.4, 0.8, -0.8], flat: [0, 0.4, -0.4] };
const EXTRA: Record<HandShape, number> = { wrap: 0, flat: 0.02, clamp: 0.05, turn: 0.08, pinch: 0.1, pen: 0.1, press: 0.11 };
const RATE: Partial<Record<ControlDef["kind"], number>> = { knob: 2.2, crank: 5, lever: 1.6, door: 1.1, drawer: 0.35, trackpad: 0.08 };
/** Seconds a control takes from one detent to the next. */
const TRAVEL: Partial<Record<ControlDef["kind"], number>> = { toggle: 0.09, breaker: 0.12, button: 0.09, key: 0.07, latch: 0.16, knob: 0.22, crank: 0.9, lever: 0.5, door: 1.3, drawer: 0.7, trackpad: 0.3 };

export class Hands {
  readonly L = new Hand("L");
  readonly R = new Hand("R");
  readonly loose: Loose | null;
  focus: Focus = null;
  /** Doors on their way without a hand. */
  private adrift: Script[] = [];
  /** Which pad he wrote on last, how far he got, and when. */
  private wrote = { on: "", n: 0, at: -99 };
  /** Drift this way to get within reach of what F was pressed on (m/s, station frame), or null. crew.ts adds it while the keys are idle. */
  approach: Vector3 | null = null;
  /** A reason the last F did nothing, for the prompt. */
  refusal = "";
  private refusalT = 0;
  private body: Body;
  private things: Interactions;
  private room: Room | null;
  private st!: HandsState;
  private t = 0;
  private think = 0;
  private still = 0;
  private pending: { control?: Control; prop?: Prop; t: number; d: number } | null = null;
  private pushers: Pusher[] = [{ at: new Vector3(), radius: 0.2, velocity: new Vector3() }, { at: new Vector3(), radius: 0.055, velocity: new Vector3() }, { at: new Vector3(), radius: 0.055, velocity: new Vector3() }];
  private go = new Vector3();
  private keysWas = false;
  private onBar = new Map<string, Pose>();

  constructor(body: Body, things: Interactions, room: Room | null) {
    this.body = body;
    this.things = things;
    this.room = room;
    this.loose = room ? new Loose(things, room) : null;
  }
  /** Empty hands, nothing in progress (a new mission; the things themselves are the caller's to put back). */
  reset() {
    for (const h of [this.R, this.L]) {
      if (h.prop?.state === "held") (h.prop.state = "loose"), (h.prop.hand = null);
      h.prop = null;
      h.script = null;
      h.rail = null;
      h.started = false;
      h.view = "carry";
    }
    for (const c of this.things.controls) {
      c.held = null;
      // Let go of halfway down, a button comes up again: left there, the next press would find nothing to move.
      if (c.def.spring !== undefined) c.set(c.def.spring, this.things.root, false);
    }
    this.pending = null;
  }
  hand(side: Side) {
    return side === "L" ? this.L : this.R;
  }
  private other(h: Hand) {
    return h === this.L ? this.R : this.L;
  }

  // ------------------------------------------------------------------ a frame

  update(dt: number, st: HandsState) {
    this.st = st;
    this.t += dt;
    const body = this.body;
    body.place(st.eye, st.yaw, st.pitch, dt, st.velocity);
    QV.setFromAxisAngle(YA, st.yaw).multiply(Q1.setFromAxisAngle(XA, st.pitch));
    if ((this.refusalT -= dt) < 0) this.refusal = "";
    this.look();
    if (st.keys) this.keys(st.keys, dt);
    this.getAbout(dt);
    // A raised camera: the other hand, if it has nothing to do, goes under the lens.
    for (const h of [this.R, this.L]) {
      const o = this.other(h);
      if (h.prop?.def.support && h.view === "aim" && !o.busy && !o.prop && (!h.prop.def.support.hand || h.prop.def.support.hand === o.side)) {
        if (o.rail) this.letGo(o);
        o.script = this.support(o, h);
      }
    }
    for (const h of [this.R, this.L]) this.move(h, dt);
    if (this.adrift.length) this.adrift = this.adrift.filter((s) => !s.next(dt).done);
    body.finish();
    this.shade();
    // Loose things: the body and both hands shove them aside.
    if (this.loose) {
      const p = this.pushers;
      p[0].at.copy(body.chestAt), p[0].velocity.copy(st.velocity);
      [this.R, this.L].forEach((h, i) => {
        p[i + 1].at.copy(PALM).setX(PALM.x * h.s).applyQuaternion(h.quat).add(h.pos);
        p[i + 1].velocity.copy(h.speed);
        // Not the thing this hand is about to close on.
        p[i + 1].radius = h.busy ? 0 : 0.055;
      });
      this.loose.step(dt, p);
    }
  }

  /** One hand for one frame: where its wrist should be, the arm, the fingers, what it carries. */
  private move(h: Hand, dt: number) {
    const body = this.body;
    if (!h.started) {
      this.restPose(h, h.pos, h.quat);
      h.was.copy(h.pos), h.target.copy(h.pos), h.targetWas.copy(h.pos);
      h.started = true;
    }
    if (h.script) {
      if (h.script.next(dt).done) h.script = null;
    } else if (h.rail) {
      // Planted: the wrist stays on the rail whatever the body does; the hand rolls round the bar as you go by.
      this.roll(h, dt);
      this.railPose(h, h.rail.hold, h.rail.at, h.rail.grasp, h.pos, h.quat);
      h.vel.set(0, 0, 0);
    } else {
      // Free, or carrying: a spring to where it should be, that knows how fast that place is moving.
      if (h.prop) this.carryPose(h, h.target, WQ);
      else this.restPose(h, h.target, WQ);
      if (this.room?.push(h.target, 0.07, V1)) h.target.add(V1);
      const w = h.prop ? 11 : 7.5, z = h.prop ? 0.9 : 0.75;
      if (dt > 0) {
        V1.subVectors(h.target, h.targetWas).multiplyScalar(1 / dt);
        // A jump of the target (a new pose asked for) is not a speed.
        if (V1.lengthSq() > 36) V1.copy(this.st.velocity);
        V2.subVectors(h.target, h.pos).multiplyScalar(w * w).addScaledVector(V3.subVectors(V1, h.vel), 2 * z * w);
        h.vel.addScaledVector(V2, dt);
        h.pos.addScaledVector(h.vel, dt);
        h.quat.slerp(WQ, 1 - Math.exp(-dt * (h.prop ? 12 : 8)));
      }
      h.targetWas.copy(h.target);
      if (!h.prop) {
        // Idle life: no two fingers still together.
        for (let i = 0; i < 25; i++) h.want[i] = FLOATING[i] + 0.035 * wander(this.t * 0.9 + i * 0.37, i * 1.7 + h.s);
        h.rate = 9;
      }
    }
    h.idle += dt;
    const arm = body.reach(h.side, h.pos, h.quat, dt, this.room ? (p) => (this.room!.push(p, 0.05, V5) ? V5.length() : 0) : undefined);
    // A planted hand that the arm can no longer keep there lets go.
    // (The elbow needs a moment to come round after the reach: discomfort only counts once it has; and a hold
    // that has gone by the shoulder is not hung on to across the chest.)
    if (h.rail && !h.script) {
      const speed = this.st.velocity.length(), past = speed > 0.3 ? V1.copy(h.rail.at).sub(body.shoulder(h.side, V2)).dot(this.st.velocity) / speed : 0;
      if (arm.short > 0.004 || past < -0.3 || ((h.rail.t += dt) > 0.3 && arm.cost > 2.2)) this.letGo(h);
    }
    const k = 1 - Math.exp(-dt * h.rate);
    for (let i = 0; i < 25; i++) h.fingers[i] += (h.want[i] - h.fingers[i]) * k;
    body.fingers(h.side, h.fingers);
    body.wrist(h.side, WP, WQ);
    if (dt > 0) h.speed.subVectors(WP, h.was).multiplyScalar(1 / dt);
    h.was.copy(WP);
    if (h.prop && h.prop.state === "held") {
      // What it holds goes where the hand really is.
      const p = h.prop;
      p.quaternion.copy(WQ).multiply(Q1.copy(h.relQuat).invert());
      p.position.copy(h.relPos).applyQuaternion(p.quaternion).negate().add(WP);
      p.sync();
    }
  }

  // ------------------------------------------------------------------ where a wrist goes

  /** View frame: the eyes' yaw and a share `k` of their pitch. */
  private viewQuat(k: number, out: Quaternion) {
    return out.setFromAxisAngle(YA, this.st.yaw).multiply(Q3.setFromAxisAngle(XA, this.st.pitch * k));
  }
  /** Nothing to do: NASA's neutral body posture, arms afloat in front of the chest. */
  private restPose(h: Hand, pos: Vector3, quat: Quaternion) {
    const s = h.s, t = this.t, b = this.body;
    // Out of the way while the other hand works or carries: lower, wider, nearer the body.
    const o = this.other(h), aside = o.busy || o.prop ? 1 : 0;
    h.aside += (aside - h.aside) * 0.06;
    pos.set(s * (0.19 + 0.07 * h.aside + 0.006 * wander(t * 0.5, s * 3)), 0.1 - 0.2 * h.aside + 0.008 * wander(t * 0.43, 5 + s), -0.36 + 0.14 * h.aside + 0.006 * wander(t * 0.38, 9 + s));
    b.fromChest(pos, pos);
    quat.copy(b.chestQuat).multiply(Q1.setFromAxisAngle(YA, s * (0.32 + 0.04 * wander(t * 0.3, s)))).multiply(Q1.setFromAxisAngle(XA, 1.22 + 0.04 * wander(t * 0.35, 4 + s))).multiply(Q1.setFromAxisAngle(YA, s * 0.5));
  }
  private railPose(h: Hand, hold: Handhold, at: Vector3, g: Grasp, pos: Vector3, quat: Quaternion) {
    wristFor(g.anchor, at, V1.fromArray(hold.out), V2.fromArray(hold.b).sub(V3.fromArray(hold.a)), g.turn, h.s < 0, pos, quat, g.lean);
  }
  /** A bar is round: the hand on it turns about it to wherever the arm is easiest, a little each frame. */
  private roll(h: Hand, dt: number) {
    const r = h.rail!, g = r.grasp, body = this.body, was = g.lean;
    // (Thought about thirty times a second; turned every frame.)
    if ((r.think -= dt) > 0) return void (g.lean = was + Math.max(-2.2 * dt, Math.min(2.2 * dt, r.to - was)));
    r.think = 0.033;
    let best = was, least = Infinity;
    Q2.copy(body.chestQuat).invert();
    for (const l of [was, was - 0.15, was + 0.15]) {
      if (Math.abs(l) > 1.45) continue;
      g.lean = l;
      this.railPose(h, r.hold, r.at, g, V4, Q3);
      const e = effort(h.s, body.toChest(V4, V5), Q3.premultiply(Q2)) + (l === was ? -0.02 : 0);
      if (e < least) (least = e), (best = l);
    }
    r.to = best;
    g.lean = was + Math.max(-2.2 * dt, Math.min(2.2 * dt, best - was));
  }
  /** A control's grip, carried to its present value. A crank's handle turns in the hand: only the place follows. */
  private controlPose(h: Hand, c: Control, g: Grasp, pos: Vector3, quat: Quaternion, heldAt = c.value) {
    const d = c.def.grip, spins = c.def.kind === "crank";
    c.carry(V1.fromArray(d.at));
    c.turn(V2.fromArray(d.out), spins ? heldAt : c.value);
    if (d.axis) c.turn(V3.fromArray(d.axis), spins ? heldAt : c.value);
    wristFor(g.anchor, V1, V2, d.axis ? V3 : null, g.turn, h.s < 0, pos, quat, g.lean);
  }
  /** A prop's grip where the prop is (pose given). */
  private propPose(h: Hand, d: GripDef, g: Grasp, at: Vector3, q: Quaternion, pos: Vector3, quat: Quaternion) {
    V1.fromArray(d.at).applyQuaternion(q).add(at);
    V2.fromArray(d.out).applyQuaternion(q);
    if (d.axis) V3.fromArray(d.axis).applyQuaternion(q);
    wristFor(g.anchor, V1, V2, d.axis ? V3 : null, g.turn, h.s < 0, pos, quat, g.lean);
  }
  /** Where the wrist is while it carries its prop: the prop is put in the view, the wrist follows from the grip. */
  private carryPose(h: Hand, pos: Vector3, quat: Quaternion) {
    const p = h.prop!, s = h.s, st = this.st, at = V4;
    if (h.view === "inspect") {
      this.viewQuat(1, Q2);
      at.set(s * 0.035, -0.075, -0.34);
      Q1.copy(Q2).multiply(Q3.setFromAxisAngle(YA, h.inspectTurn + 0.25 * Math.sin(this.t * 0.6))).multiply(Q3.setFromAxisAngle(XA, 0.35)).multiply(h.carryQuat);
    } else if (h.view === "aim") {
      this.viewQuat(1, Q2);
      if (p.def.use === "shutter") at.set(s * 0.012, -0.085, -0.3);
      else if (p.def.use === "read") at.set(s * 0.03, -0.05, -0.3);
      else at.set(s * 0.17, -0.18, -0.36);
      Q1.copy(Q2).multiply(h.aimQuat);
    } else if (h.view === "mouth") {
      // The straw to the lips: just under the eyes, the pouch below it.
      this.viewQuat(1, Q2);
      Q1.copy(Q2).multiply(Q3.setFromUnitVectors(V1.fromArray(p.def.aim ?? [0, 1, 0]), V2.set(s * -0.1, 0.24, 0.96).normalize()));
      at.set(0, -0.07, -0.07).sub(V1.fromArray(p.def.tip ?? [0, 0, 0]).applyQuaternion(Q3));
    } else {
      this.viewQuat(0.85, Q2);
      if (p.def.use === "shutter") at.copy(CARRY_LOW).setX(s * CARRY_LOW.x);
      else at.set(s * 0.17, -0.17, -0.42);
      Q1.copy(Q2).multiply(h.carryQuat);
    }
    at.applyQuaternion(Q2).add(st.eye);
    // The prop's origin is not its middle: `at` is where the grip goes.
    const g = p.grip();
    at.sub(V1.fromArray(g.at).applyQuaternion(Q1));
    // Not into a wall.
    if (this.room?.push(at, Math.min(0.12, p.reach * 0.6), V1)) at.add(V1);
    quat.copy(Q1).multiply(h.relQuat);
    pos.copy(h.relPos).applyQuaternion(Q1).add(at);
  }

  // ------------------------------------------------------------------ grips

  /** The best way for this hand to take a grip that is at / out / axis (station frame): fills a grasp, returns the arm's effort. */
  private resolve(h: Hand, shape: HandShape, radius: number, at: Vector3, out: Vector3, axis: Vector3 | null, flip: boolean | undefined, lead?: Vector3, fixed = false): { grasp: Grasp; cost: number } {
    const sh = shapeFor(shape, radius), a = sh.anchor, body = this.body;
    // A pinch comes straight on, so the forearm may roll a little either way about the thing.
    const turns = a.spin ? [0, 0.785, 1.571, 2.356, 3.142, 3.927, 4.712, 5.498] : flip ?? a.flip ? (shape === "pinch" ? [0, 0.6, -0.6, Math.PI, Math.PI + 0.6, Math.PI - 0.6] : [0, Math.PI]) : [0];
    // From which side: a rail is as good from above or below as from in front; a switch or a key from any slant.
    // A key under the nose: a hand that came straight at it would stand between it and the eye and fill the view.
    // There it comes from the side or from below, far from the eye, with only the finger near the key.
    const eye = this.st?.eye, close = !fixed && eye && shape === "press" && eye.distanceTo(at) < 0.45;
    const leans = fixed ? [0] : close ? [...LEANS[shape], 1.15, -1.15] : LEANS[shape];
    let best = Infinity, turn = 0, lean = 0;
    const p = new Vector3(), q = new Quaternion(), c = new Vector3();
    Q2.copy(body.chestQuat).invert();
    for (const t of turns)
      for (const l of leans) {
        wristFor(a, at, out, axis, t, h.s < 0, p, q, l);
        // `lead`: where the chest will have got to when the hand arrives.
        if (lead) p.sub(lead);
        let e = effort(h.s, body.toChest(p, c), q.premultiply(Q2)) + Math.abs(l) * 0.06;
        if (close) {
          // (How near the wrist is to the eye and to the line of sight; and it should be lower than the key, not above it.)
          const w = V5.copy(p).add(lead ?? V4.set(0, 0, 0)).sub(eye), far = w.length(), los = V4.copy(at).sub(eye).normalize(), off = Math.sqrt(Math.max(0, 1 - (w.dot(los) / far) ** 2));
          const rel = w.sub(V4.copy(at).sub(eye)), above = rel.dot(V4.set(0, 1, 0).applyQuaternion(QV)), inward = -h.s * rel.dot(V4.set(1, 0, 0).applyQuaternion(QV));
          e += 14 * Math.max(0, 0.3 - far) + 2.5 * Math.max(0, 0.45 - off) + 4 * Math.max(0, above + 0.02) + 3 * Math.max(0, inward);
        }
        if (e < best) (best = e), (turn = t), (lean = l);
      }
    return { grasp: { shape, radius, open: sh.open, shut: sh.shut, active: sh.active, anchor: a, turn, lean }, cost: best };
  }
  /** Close this hand's fingers (from where its wrist is asked to be) on whatever `dist` describes (station frame). */
  private closeOn(h: Hand, g: Grasp, dist: (p: Vector3) => number, loose = 0, thumb?: { at: Vector3; facing: Vector3 }) {
    const m = h.s, pos = h.pos, quat = h.quat, w = new Vector3();
    const field: Field = (p) => dist(w.set(p.x * m, p.y, p.z).applyQuaternion(quat).add(pos));
    if (thumb) {
      // It has a place of its own: laid there, not closed.
      const back = Q1.copy(quat).invert();
      V1.copy(thumb.at).sub(pos).applyQuaternion(back), (V1.x *= m);
      V2.copy(thumb.facing).applyQuaternion(back), (V2.x *= m);
      aimThumb(V1, V2, g.shut, g.shut, field);
      g.active &= 30;
    } else if (g.shape === "clamp" || g.shape === "pinch" || g.shape === "pen") {
      // Fingers first; the thumb is then sent to meet them through the thing, and stops on it.
      close(g.open, g.shut, field, TMP, PRESS, g.active & 30);
      const n = g.shape === "clamp" ? 2 : 1;
      V1.set(0, 0, 0), V2.set(0, 0, 0);
      for (let f = 1; f <= n; f++) V1.add(pad(TMP, f, V3, V4)), V2.add(V4);
      aimThumb(V1.multiplyScalar(1 / n), V2.normalize().negate(), g.shut, g.shut);
    }
    close(g.open, g.shut, field, TMP, PRESS, g.active);
    for (let i = 0; i < 25; i++) h.want[i] = g.active & (1 << Math.floor(i / 5)) ? TMP[i] + (g.open[i] - TMP[i]) * loose : g.shut[i];
    h.rate = 30;
  }
  /** A palm on a flat place: its fingers lie on it, not a little in it, and the thumb beside them. */
  private flatten(g: Grasp) {
    const a = g.anchor, on: Field = (p) => V5.subVectors(p, a.at).dot(a.out);
    aimThumb(V1.set(a.at.x, -0.09, -0.075), V2.copy(a.out).negate(), g.open, g.open, on);
    close(g.open, g.shut, on, TMP, PRESS, g.active);
    g.open.set(TMP);
  }
  private railField(hold: Handhold) {
    const a = new Vector3().fromArray(hold.a), b = new Vector3().fromArray(hold.b), ab = new Vector3().subVectors(b, a), l2 = ab.lengthSq(), out = new Vector3().fromArray(hold.out), d = new Vector3();
    return (p: Vector3) => {
      const t = Math.max(0, Math.min(1, d.subVectors(p, a).dot(ab) / l2)), bar = d.addScaledVector(ab, -t).length() - hold.radius;
      // An edge has no far side: it is the rim of something solid behind it.
      return hold.kind === "edge" ? Math.min(bar, Math.max(-V5.subVectors(p, a).dot(out) - hold.radius, 0) + bar * 0.5) : bar;
    };
  }
  /** What a control's grip says about its shape: enough for fingers to stop on. */
  private controlField(c: Control, shape: HandShape, radius: number) {
    const d = c.def.grip, at = c.carry(new Vector3().fromArray(d.at)), out = c.turn(new Vector3().fromArray(d.out)), ax = d.axis ? c.turn(new Vector3().fromArray(d.axis)) : out.clone(), v = new Vector3();
    if (shape === "press" || shape === "flat") return (p: Vector3) => v.subVectors(p, at).dot(out);
    if (shape === "clamp") return (p: Vector3) => Math.max(Math.abs(v.subVectors(p, at).dot(ax)) - radius, v.length() - 0.06);
    // A bar along its axis (wrap, pen), a bat or knob standing out of the panel (pinch, turn); the panel behind it.
    const along = shape === "wrap" || shape === "pen" ? ax : out, lo = shape === "wrap" || shape === "pen" ? -0.15 : -0.03, hi = shape === "wrap" || shape === "pen" ? 0.15 : 0.004;
    return (p: Vector3) => {
      v.subVectors(p, at);
      const t = Math.max(lo, Math.min(hi, v.dot(along))), panel = shape === "wrap" || shape === "pen" ? Infinity : v.dot(out) + 0.03;
      return Math.min(v.addScaledVector(along, -t).length() - radius, panel);
    };
  }
  private propField(p: Prop) {
    const v = new Vector3(), q = new Quaternion();
    return (w: Vector3) => {
      v.subVectors(w, p.position).applyQuaternion(q.copy(p.quaternion).invert());
      return solidsDistance(p.def.solid, v.x, v.y, v.z);
    };
  }

  // ------------------------------------------------------------------ scripts: the pieces

  /**
   * Travel to a place that may itself be moving. The start is kept in the chest's frame (the hand was
   * with the body), the end is wherever `goal` says: so the path is right whatever the body does meanwhile.
   * `out`: the free side of the thing: the hand comes in from there. Fingers open on the way, widest at two thirds.
   */
  private *reach(h: Hand, goal: (pos: Vector3, quat: Quaternion) => void, g: Grasp | null, out: Vector3 | null, time = 0): Script {
    const body = this.body, p0 = body.toChest(h.pos, new Vector3()), q0 = new Quaternion().copy(body.chestQuat).invert().multiply(h.quat), f0 = pose(h.fingers), gp = new Vector3(), gq = new Quaternion(), from = new Vector3();
    goal(gp, gq);
    const T = time || Math.max(0.26, Math.min(0.7, 0.2 + gp.distanceTo(h.pos) * 0.95));
    h.rail = null;
    for (let t = 0; t < T; ) {
      t += yield;
      const u = Math.min(1, t / T), k = jerk(u);
      goal(gp, gq);
      body.fromChest(p0, from);
      h.pos.lerpVectors(from, gp, k);
      // Come in from the free side: off the straight line most at two thirds of the way.
      if (out) h.pos.addScaledVector(out, 0.05 * 6.75 * u * u * (1 - u));
      h.quat.copy(body.chestQuat).multiply(q0).slerp(gq, k);
      h.vel.set(0, 0, 0);
      if (g) {
        // Wider than the thing before it gets there (the hand's aperture peaks early, Jeannerod).
        mixPose(f0, g.open, smooth(u / 0.65), h.want);
        h.rate = 24;
      }
    }
    goal(h.pos, h.quat);
  }
  /** Stay on a goal for a time (fingers closing or opening meanwhile). */
  private *stay(h: Hand, goal: ((pos: Vector3, quat: Quaternion) => void) | null, time: number): Script {
    for (let t = 0; t < time; ) {
      t += yield;
      goal?.(h.pos, h.quat);
    }
  }
  private free(h: Hand, out?: Vector3) {
    // Back to the spring, moving off the way it came.
    h.vel.copy(this.st.velocity);
    if (out) h.vel.addScaledVector(out, 0.35);
    h.targetWas.copy(h.target);
    h.rate = 12;
    h.idle = 0;
  }
  private letGo(h: Hand) {
    if (!h.rail) return;
    this.things.emit({ type: "release", hand: h.side, hold: h.rail.hold });
    const out = V1.fromArray(h.rail.hold.out);
    h.rail = null;
    this.free(h, out);
  }

  // ------------------------------------------------------------------ getting about

  /** Hand over hand along whatever there is to hold. Never changes how you move. */
  private getAbout(dt: number) {
    const st = this.st, v = st.velocity, speed = v.length();
    this.still = speed < 0.06 && !st.moving ? this.still + dt : 0;
    if ((this.think -= dt) > 0) return;
    this.think = 0.05;
    const L = this.L, R = this.R, p = this.pending;
    // On the way to something, the hand that will take it goes on no other errand.
    const kept = p && this.handFor(p.control ? p.control.carry(V4.fromArray(p.control.def.grip.at)) : p.prop!.position);
    for (const h of [R, L]) {
      if (h.busy || h.prop || h.rail || h === kept || h.idle < 0.22) continue;
      const o = this.other(h);
      // One hand travels at a time; and the next hold is taken as the last one comes abreast.
      if (o.busy && !o.prop) continue;
      let time = 0.5;
      const ahead = V3.set(0, 0, 0), drift = V4.set(0, 0, 0);
      if (speed > 0.12) {
        if (o.rail && V1.copy(o.rail.at).sub(this.body.shoulder(o.side, V2)).dot(v) / speed > 0.1) continue;
        if (speed > 2.1) continue; // flying: nobody grabs at that speed
        time = Math.max(0.24, 0.36 - 0.06 * speed);
        // Where the body will be when the hand lands (still gathering way, or already slowing), and the hold a
        // forearm's length ahead of the shoulder there: it is held until it is as far behind.
        const then = st.moving ? Math.min(speed + 2.4 * time, Math.max(speed, 1.6)) : speed * 0.75;
        drift.copy(v).multiplyScalar(((speed + then) / 2) * time / speed);
        ahead.copy(v).multiplyScalar(0.3 / speed).add(drift);
      } else if (o.rail || this.still < 0.35) continue;
      const found = this.findRail(h, ahead, drift, o.rail?.at ?? null);
      if (!found) continue;
      const { hold, at, grasp } = found, light = speed <= 0.12;
      h.script = this.grab(h, hold, at, grasp, time, light);
      break;
    }
    // At rest both hands on rails looks like clinging: the second lets go.
    if (this.still > 1.2 && L.rail && R.rail && !L.busy && !R.busy) this.letGo(L.rail.light ? L : R);
  }
  /** The best place on any rail for this hand: near `ahead` of its shoulder, comfortable when the body has moved on by `drift`. */
  private findRail(h: Hand, ahead: Vector3, drift: Vector3, taken: Vector3 | null) {
    const sh = this.body.shoulder(h.side, new Vector3()), aim = new Vector3().copy(sh).add(ahead), a = new Vector3(), b = new Vector3(), p = new Vector3(), out = new Vector3(), ax = new Vector3();
    let best: { hold: Handhold; at: Vector3; grasp: Grasp } | null = null, least = 0.9;
    for (const hold of this.things.holds) {
      a.fromArray(hold.a), b.fromArray(hold.b);
      ax.subVectors(b, a);
      const len = ax.length(), margin = Math.min(0.06, len / 2);
      const t0 = p.subVectors(aim, a).dot(ax) / len;
      // The palm must be able to face it: the rail's free side towards the shoulder, more or less.
      out.fromArray(hold.out);
      // The place on it nearest where the hand wants to be, and a few to either side: the nearest is not always
      // the easiest (a rail right beside the shoulder is held further along).
      let last = NaN;
      for (const k of [0, 1, -1, 2, -2]) {
        const t = Math.max(margin, Math.min(len - margin, t0 + k * 0.13));
        if (t === last) continue;
        last = t;
        p.copy(a).addScaledVector(ax, t / len);
        // Within the arm's length now and when it gets there; not where the other hand is.
        if (p.distanceTo(sh) > NEAR + drift.length() || p.distanceTo(V1.copy(sh).add(drift)) > NEAR - 0.04) continue;
        if (taken && p.distanceTo(taken) < 0.2) continue;
        if (V1.copy(sh).add(drift).sub(p).normalize().dot(out) < -0.2) continue;
        // (How far along the rail from where the hand wanted it: how far off the rail stands is the arm's business.)
        const r = this.resolve(h, "wrap", hold.radius, p, out, ax, true, drift), cost = r.cost + Math.abs(t - t0) * 0.8;
        if (cost < least) (least = cost), (best = { hold, at: p.clone(), grasp: r.grasp });
        // Good enough where the hand wanted to be: no need to look along the rail.
        if (k === 0 && r.cost < 0.3) break;
      }
    }
    return best;
  }
  private *grab(h: Hand, hold: Handhold, at: Vector3, g: Grasp, time: number, light: boolean): Script {
    const out = new Vector3().fromArray(hold.out), goal = (p: Vector3, q: Quaternion) => this.railPose(h, hold, at, g, p, q);
    yield* this.reach(h, goal, g, out, time);
    h.rail = { hold, at, grasp: g, light, t: 0, think: 0, to: g.lean };
    // A bar is the same in the hand wherever along it the hand is: the fingers' way round it is worked out once for
    // each thickness (and again only near a bar's end, where there is less of it to hold).
    const key = `${hold.kind ?? ""}:${hold.radius}`, known = this.onBar.get(key), loose = light ? 0.1 : 0;
    const t = V1.subVectors(at, V2.fromArray(hold.a)).dot(V3.fromArray(hold.b).sub(V2)) / V3.lengthSq(), len = V3.length(), inner = Math.min(t, 1 - t) * len > 0.07;
    if (known && inner) {
      for (let i = 0; i < 25; i++) h.want[i] = g.active & (1 << Math.floor(i / 5)) ? known[i] + (g.open[i] - known[i]) * loose : g.shut[i];
      h.rate = 30;
    } else {
      this.closeOn(h, g, this.railField(hold), loose);
      if (inner && (goal(V4, Q3), h.pos.distanceTo(V4) < 0.003)) this.onBar.set(key, pose(TMP));
    }
    this.things.emit({ type: "grab", hand: h.side, hold });
  }

  // ------------------------------------------------------------------ what you look at, and the keys

  private look() {
    const st = this.st, f = V1.set(0, 0, -1).applyQuaternion(QV), to = V2;
    let best: Focus = null, least = Infinity;
    const score = (p: Vector3, far: number) => {
      const d = to.subVectors(p, st.eye).length();
      if (d > far) return Infinity;
      const cos = d < 1e-3 ? 1 : to.dot(f) / d;
      // How far it lies beside the line of sight, before how far off it is: of a drawer and the one above it, of a door and its
      // own latch, the one he looks at, not the one that stands out a centimetre more. (Nor what is right beside his face: hence the 0.6.)
      return cos < 0.6 ? Infinity : Math.max(d, 0.6) * Math.sqrt(Math.max(0, 1 - cos * cos)) + 0.12 * d;
    };
    for (const c of this.things.controls) {
      if (c.def.kind === "pad" || (c.def.kind === "bolt" && !this.tool(c)) || c.def.hidden?.(c)) continue;
      const s = score(c.carry(V3.fromArray(c.def.grip.at)), 1.9);
      if (s < least) (least = s), (best = { control: c });
    }
    for (const p of this.things.props) {
      if (p.state === "held") continue;
      const s = score(p.position, 1.9) * 0.9;
      if (s < least) (least = s), (best = { prop: p });
    }
    this.focus = best;
  }
  /** The hand that holds the tool this bolt wants. */
  private tool(c: Control) {
    for (const h of [this.R, this.L]) if (h.prop && h.prop.def.use === "turn" && (!c.def.tool || c.def.tool === h.prop.def.kind)) return h;
    return null;
  }
  /** A control of this kind in front of you, within the reach of what a hand holds (pads for pens, bolts for tools). */
  private workpiece(kind: "pad" | "bolt", h: Hand) {
    let best: Control | null = null, least = 0.75;
    for (const c of this.things.controls) {
      if (c.def.kind !== kind || (kind === "bolt" && c.def.tool && c.def.tool !== h.prop!.def.kind)) continue;
      const d = c.carry(V3.fromArray(c.def.grip.at)).distanceTo(this.body.shoulder(h.side, V4));
      if (d < least) (least = d), (best = c);
    }
    return best;
  }

  private keys(k: HandKeys, dt: number) {
    const holding = [this.R, this.L].filter((h) => h.prop && !h.busy), main = holding[0];
    if (k.use) this.useOrStow();
    // The pending approach is given up as soon as you steer yourself, or when it stops getting you nearer.
    if (this.pending && this.st.moving) this.pending = null;
    else if (this.pending && (this.pending.t += dt) > 1.2) (this.pending = null), (this.refusal = "Can't get near enough: something is in the way"), (this.refusalT = 2.5);
    if (main) {
      if (k.drop) this.drop(main);
      else if (k.toss) main.script = this.toss(main);
      else if (k.swap) this.swap(main);
      else if (k.inspect) main.view = main.view === "inspect" ? "carry" : "inspect";
      if (main.view === "inspect") main.inspectTurn = Math.max(-1.3, Math.min(1.3, main.inspectTurn + k.turn * 1.8 / 60));
      if (k.trigger && !this.keysWas && !main.busy) this.trigger(main);
    }
    this.keysWas = k.trigger;
    this.heldF = k.useHeld;
    this.turnKey = k.turn;
    this.triggerHeld = k.trigger;
  }
  private heldF = false;
  private turnKey = 0;
  private triggerHeld = false;

  /** A hand with nothing in it, the one it is easier for. */
  private handFor(at: Vector3): Hand | undefined {
    const free = [this.R, this.L].filter((h) => !h.prop && (!h.busy || h.helping));
    return free.length > 1 && this.body.shoulder("L", V1).distanceTo(at) + 0.04 < this.body.shoulder("R", V2).distanceTo(at) ? free[1] : free[0];
  }
  private reaches(h: Hand, at: Vector3, on: { control?: Control; prop?: Prop }, arm: number) {
    return this.body.shoulder(h.side, V1).distanceTo(at) <= arm + EXTRA[on.control ? on.control.def.grip.shape : on.prop!.grip().shape];
  }

  /** F: on what you look at. Programs and tests may call it too. arm: how far to stretch for it before drifting there. */
  use(target: Focus = this.focus, arm = NEAR) {
    if (!target) return false;
    const st = this.st, at = "control" in target ? target.control.carry(new Vector3().fromArray(target.control.def.grip.at)) : target.prop.position;
    if ("control" in target) {
      const why = target.control.def.locked?.(target.control);
      if (why) return (this.refusal = why), (this.refusalT = 2.5), false;
      if (target.control.held) return false;
    }
    // Putting back what is held: F on its own place.
    const h = this.handFor(at);
    if (!h) return (this.refusal = "Both hands are full"), (this.refusalT = 2), false;
    if (!this.reaches(h, at, target, arm)) {
      // Too far: drift there first (unless you are steering).
      if (st.moving) return (this.refusal = "Out of reach: stop, and F takes you there"), (this.refusalT = 2), false;
      this.pending = { ...target, t: 0, d: Infinity };
      return true;
    }
    this.pending = null;
    if (h.helping) (h.script = null), (h.helping = false);
    if (h.rail) this.letGo(h);
    // Spoken for at once: a second F in the same frame must not send the other hand too.
    if ("control" in target) target.control.held = h.side;
    h.script = "control" in target ? this.operate(h, target.control) : this.take(h, target.prop);
    return true;
  }
  /** F with a prop in hand, near its home: put it back. */
  stow(h: Hand) {
    if (!h.prop?.def.home || h.busy) return false;
    h.script = this.putBack(h);
    return true;
  }

  // ------------------------------------------------------------------ controls

  private *operate(h: Hand, c: Control): Script {
    const d = c.def, grip = d.grip, shape = grip.shape, radius = grip.radius ?? 0.017, things = this.things, root = things.root;
    const at = c.carry(new Vector3().fromArray(grip.at)), out = c.turn(new Vector3().fromArray(grip.out)), axis = grip.axis ? c.turn(new Vector3().fromArray(grip.axis)) : null;
    const { grasp: g } = this.resolve(h, shape, radius, at, out, axis, grip.flip);
    if (shape === "flat") this.flatten(g);
    let heldAt = c.value;
    const goal = (p: Vector3, q: Quaternion) => this.controlPose(h, c, g, p, q, heldAt);
    c.held = h.side;
    // The other hand steadies you on a rail, if one is near: nothing turns in weightlessness without something to turn against.
    const o = this.other(h);
    if (!o.busy && !o.prop && !o.rail && shape !== "press") {
      const f = this.findRail(o, V3.set(0, 0, 0), V4.set(0, 0, 0), null);
      if (f) o.script = this.grab(o, f.hold, f.at, f.grasp, 0.45, false);
    }
    yield* this.reach(h, goal, g, out);
    things.emit({ type: "touch", hand: h.side, control: c });
    const pushes = shape === "press" || shape === "flat";
    if (!pushes) {
      this.closeOn(h, g, this.controlField(c, shape, radius));
      yield* this.stay(h, goal, 0.13);
    }
    const told = (to: number) => (d.onChange?.(to, c), things.emit({ type: "control", control: c, value: to }));
    const drive = function* (this: Hands, to: number, time: number, tell: boolean): Generator<void, boolean, number> {
      const from = c.value;
      for (let t = 0; t < time; ) {
        t += yield;
        c.set(from + (to - from) * smooth(t / time), root, false);
        goal(h.pos, h.quat);
        if (this.body.shoulder(h.side, V5).distanceTo(h.pos) <= REACH + 0.02) continue;
        if (d.kind !== "door" && d.kind !== "drawer") break;
        // A door swung out of reach is let go; it goes on by itself.
        this.adrift.push((function* (): Script { while (t < time) (t += yield), c.set(from + (to - from) * smooth(t / time), root, false); (c.held = null), told(to); })());
        return false;
      }
      const moved = c.value !== from;
      c.set(to, root, false);
      if (tell && moved) told(to);
      return true;
    }.bind(this);
    const time = TRAVEL[d.kind] ?? 0.3;
    if (d.spring !== undefined) {
      // Down, tell, and up again.
      const bottom = Math.abs(d.range[0] - d.spring) > Math.abs(d.range[1] - d.spring) ? d.range[0] : d.range[1];
      yield* drive(bottom, time, true);
      // A hatch's frame is what you push off from as you back out of the hatchway: the hand stays on it until the arm has run out.
      if (d.kind === "latch" && shape === "flat") for (let t = 0; t < 1.2 && this.body.shoulder(h.side, V5).distanceTo(h.pos) < REACH - 0.015; ) (t += yield), goal(h.pos, h.quat);
      yield* this.stay(h, goal, 0.06);
      yield* drive(d.spring, time * 1.2, false);
    } else if (d.detents) {
      if (!(yield* drive(c.nextDetent(), time, true))) return mixPose(h.want, g.open, 0.7, h.want), (h.rate = 20), this.free(h, c.turn(out.fromArray(grip.out)));
      yield* this.stay(h, goal, 0.08);
    } else {
      // The hand stays while F is held; Q and E move it. A knob is turned a wrist's worth at a time.
      const rate = d.rate ?? RATE[d.kind] ?? 1;
      for (let t = 0; this.heldF || t < 0.35; ) {
        const dt: number = yield;
        t += dt;
        if (this.turnKey && c.set(c.value + this.turnKey * rate * dt, root, true)) things.emit({ type: "control", control: c, value: c.value });
        goal(h.pos, h.quat);
        if (d.kind !== "crank" && d.motion === "turn" && Math.abs(c.value - heldAt) > 0.85) {
          mixPose(h.want, g.open, 0.6, h.want);
          yield* this.stay(h, goal, 0.07);
          heldAt = c.value;
          yield* this.reach(h, (p, q) => this.controlPose(h, c, g, p, q, (heldAt = c.value)), null, null, 0.16);
          this.closeOn(h, g, this.controlField(c, shape, radius));
          yield* this.stay(h, goal, 0.09);
        }
        if (this.body.shoulder(h.side, V5).distanceTo(h.pos) > REACH + 0.02) break;
      }
    }
    // Open and come away.
    mixPose(h.want, g.open, 0.7, h.want);
    h.rate = 20;
    yield* this.stay(h, goal, pushes ? 0.03 : 0.1);
    c.held = null;
    this.free(h, c.turn(out.fromArray(grip.out)));
  }

  /** A control that exists only for one press: a place on a panel with nothing modelled behind it. */
  poke(at: Vector3, label: string, done: () => void, shape: HandShape = "press") {
    const out = V1.copy(this.st.eye).sub(at).normalize(), id = `poke:${label}`;
    const c = this.things.addControl({ id, kind: "button", label, motion: "slide", pivot: at.toArray(), axis: [-out.x, -out.y, -out.z], range: [0, 0.006], spring: 0, grip: { shape, at: at.toArray(), out: out.toArray() }, onChange: () => done() });
    this.things.controls.splice(this.things.controls.indexOf(c), 1); // nobody else need find it
    return this.use({ control: c });
  }

  // ------------------------------------------------------------------ props

  private *take(h: Hand, p: Prop): Script {
    const d = p.grip(h.side), radius = d.radius ?? 0.017;
    if (d.hand && d.hand !== h.side && !this.other(h).prop && !this.other(h).busy) return void (this.other(h).script = this.take(this.other(h), p));
    const at = new Vector3().fromArray(d.at).applyQuaternion(p.quaternion).add(p.position), out = new Vector3().fromArray(d.out).applyQuaternion(p.quaternion), axis = d.axis ? new Vector3().fromArray(d.axis).applyQuaternion(p.quaternion) : null;
    const { grasp: g } = this.resolve(h, d.shape, radius, at, out, axis, d.flip, undefined, !!d.exact);
    const goal = (pos: Vector3, q: Quaternion) => this.propPose(h, d, g, p.position, p.quaternion, pos, q);
    yield* this.reach(h, goal, g, out);
    if (p.state === "held") return this.free(h); // the other hand got there first
    // (An exact grip is exact however the thing lay: where the arm could not turn that far, the thing comes round to the hand.)
    if (d.exact) goal(h.pos, h.quat);
    // Closed on it: it is the hand's now, exactly as it lies in it.
    const was = p.state;
    p.state = "held";
    p.hand = h.side;
    p.velocity.set(0, 0, 0), p.spin.set(0, 0, 0);
    h.prop = p;
    h.grasp = g;
    h.view = "carry";
    h.inspectTurn = 0;
    QI.copy(p.quaternion).invert();
    h.relQuat.copy(QI).multiply(h.quat);
    h.relPos.copy(h.pos).sub(p.position).applyQuaternion(QI);
    this.closeOn(h, g, this.propField(p), 0, d.thumb && { at: new Vector3().fromArray(d.thumb).applyQuaternion(p.quaternion).add(p.position), facing: axis!.clone().negate() });
    this.attitudes(h);
    yield* this.stay(h, null, 0.14);
    this.things.emit({ type: was === "stowed" ? "take" : "pass", prop: p });
    // Off its Velcro: the spring carries it to where it is held.
    h.vel.copy(this.st.velocity).addScaledVector(out, 0.25);
    this.carryPose(h, h.target, WQ);
    h.targetWas.copy(h.target);
  }
  /** The other hand steadies what `m` has raised, at the prop's `support` grip, until it is lowered (or F gives this hand something else). */
  private *support(h: Hand, m: Hand): Script {
    const p = m.prop!, d = p.def.support!, radius = d.radius ?? 0.017;
    const at = new Vector3().fromArray(d.at).applyQuaternion(p.quaternion).add(p.position), out = new Vector3().fromArray(d.out).applyQuaternion(p.quaternion), axis = d.axis ? new Vector3().fromArray(d.axis).applyQuaternion(p.quaternion) : null;
    const { grasp: g } = this.resolve(h, d.shape, radius, at, out, axis, d.flip, undefined, !!d.exact);
    const goal = (pos: Vector3, q: Quaternion) => this.propPose(h, d, g, p.position, p.quaternion, pos, q);
    const up = () => m.prop === p && p.state === "held" && m.view === "aim";
    h.helping = true;
    yield* this.reach(h, goal, g, out);
    if (up()) this.closeOn(h, g, this.propField(p));
    while (up()) yield, goal(h.pos, h.quat);
    mixPose(h.want, g.open, 0.7, h.want);
    h.rate = 20;
    yield* this.stay(h, goal, 0.08);
    h.helping = false;
    this.free(h, out.fromArray(d.out).applyQuaternion(p.quaternion));
  }
  /** How the prop sits in the view when carried and when aimed: its working end ahead, turned about that as the arm likes best. */
  private attitudes(h: Hand) {
    const p = h.prop!, d = p.def, g = p.grip(), main = V1.fromArray(d.aim ?? g.axis ?? [0, 1, 0]).normalize().clone(), body = this.body;
    const pick = (dir: Vector3, at: Vector3, k: number, up: boolean, out: Quaternion) => {
      const base = new Quaternion().setFromUnitVectors(main, dir), q = new Quaternion(), w = new Vector3(), c = new Vector3();
      let best = Infinity;
      this.viewQuat(k, Q2);
      for (let i = 0; i < (up ? 1 : 12); i++) {
        q.setFromAxisAngle(dir, (i / 12) * Math.PI * 2).multiply(base);
        if (up) {
          // Upright: the prop's +y as near to up as its aim allows.
          const y = V2.set(0, 1, 0).applyQuaternion(q), want = V3.set(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
          q.premultiply(Q3.setFromUnitVectors(y, want));
        }
        Q1.copy(Q2).multiply(q);
        w.copy(at).applyQuaternion(Q2).add(this.st.eye).sub(V2.fromArray(g.at).applyQuaternion(Q1)).add(V3.copy(h.relPos).applyQuaternion(Q1));
        const e = effort(h.s, body.toChest(w, c), Q3.copy(body.chestQuat).invert().multiply(Q1).multiply(h.relQuat));
        if (e < best) (best = e), out.copy(q);
      }
    };
    // (A camera hangs low at its hand's side by the grip, upright, the lens a little down and inwards.)
    if (d.use === "shutter") pick(new Vector3(-h.s * 0.26, -0.2, -0.94).normalize(), CARRY_LOW.clone().setX(h.s * CARRY_LOW.x), 0.85, true, h.carryQuat);
    else pick(new Vector3(-h.s * 0.2, 0.5, -0.84).normalize(), new Vector3(h.s * 0.17, -0.17, -0.42), 0.85, false, h.carryQuat);
    pick(new Vector3(0, 0, -1), d.use === "shutter" ? new Vector3(h.s * 0.012, -0.085, -0.3) : d.use === "read" ? new Vector3(h.s * 0.03, -0.05, -0.3) : new Vector3(h.s * 0.17, -0.18, -0.36), 1, d.use === "shutter" || d.use === "read", h.aimQuat);
  }
  private *putBack(h: Hand): Script {
    const p = h.prop!, home = p.def.home!, at = new Vector3().fromArray(home.at), q = new Quaternion();
    if (home.quat) q.fromArray(home.quat).normalize();
    // The wrist that puts the prop exactly home.
    const goal = (pos: Vector3, quat: Quaternion) => {
      quat.copy(q).multiply(h.relQuat);
      pos.copy(h.relPos).applyQuaternion(q).add(at);
    };
    yield* this.reach(h, goal, null, null);
    yield* this.stay(h, goal, 0.08);
    p.state = "stowed";
    p.hand = null;
    p.on = false;
    p.position.copy(at), p.quaternion.copy(q);
    p.sync();
    const g = h.grasp!;
    h.prop = null;
    this.things.emit({ type: "stow", prop: p });
    mixPose(h.want, g.open, 0.8, h.want);
    yield* this.stay(h, goal, 0.12);
    this.free(h, V1.fromArray(p.grip(h.side).out).applyQuaternion(q));
  }
  /** Open the hand: the thing stays where it is, with the hand's own motion. */
  drop(h: Hand, extra?: Vector3) {
    const p = h.prop;
    if (!p || !this.loose) return;
    if (p.on && p.def.use !== "light") p.on = false, p.def.onUse?.(false, p);
    h.prop = null;
    V1.copy(h.speed);
    if (extra) V1.add(extra);
    // What a hand lets go of always turns a little.
    this.loose.release(p, V1, V2.set(wander(this.t, 1), wander(this.t, 2), wander(this.t, 3)).multiplyScalar(extra ? 1.6 : 0.5));
    this.things.emit({ type: extra ? "throw" : "drop", prop: p });
    if (h.grasp) mixPose(h.want, h.grasp.open, 0.85, h.want);
    h.rate = 22;
    h.view = "carry";
    this.free(h);
  }
  private *toss(h: Hand): Script {
    // A push from the wrist and forearm: forward a hand's length, open at the fastest point.
    const dir = new Vector3(0, 0.08, -1).applyQuaternion(QV).normalize(), p0 = this.body.toChest(h.pos, new Vector3()), q = h.quat.clone(), rel = new Quaternion().copy(this.body.chestQuat).invert().multiply(q);
    for (let t = 0; t < 0.2; ) {
      t += yield;
      const u = t / 0.2, k = -0.25 * Math.sin(Math.min(1, u * 2.2) * Math.PI) * 0.2 + jerk(u);
      this.body.fromChest(p0, h.pos).addScaledVector(dir, 0.15 * k);
      h.quat.copy(this.body.chestQuat).multiply(rel);
      if (u > 0.62 && h.prop) this.drop(h, V4.copy(dir).multiplyScalar(0.55).add(this.st.velocity).sub(h.speed));
    }
  }
  /** To the other hand: let go, and the other takes it out of the air, as crews do. */
  private swap(h: Hand) {
    const o = this.other(h), p = h.prop;
    if (!p || o.prop || o.busy || !this.loose) return;
    if (o.rail) this.letGo(o);
    h.prop = null;
    this.loose.release(p, V1.copy(this.st.velocity), V2.set(0, 0, 0));
    if (h.grasp) mixPose(h.want, h.grasp.open, 0.85, h.want);
    this.free(h, V1.set(h.s, 0, 0).applyQuaternion(QV));
    o.script = this.take(o, p);
  }

  /** Left mouse button: what the thing in the hand is for. */
  private trigger(h: Hand) {
    const p = h.prop!;
    if (p.def.use === "light") h.script = this.click(h, 0, () => { p.on = !p.on; h.view = p.on ? "aim" : "carry"; });
    else if (p.def.use === "shutter") h.script = this.shoot(h);
    else if (p.def.use === "drink") h.script = this.drink(h);
    else if (p.def.use === "write") h.script = this.write(h);
    else if (p.def.use === "read") h.script = this.read(h);
    else if (p.def.use === "turn") h.script = this.wrench(h);
  }
  /** One finger presses and lets up (0 thumb, 1 index), `then` at the bottom. The wrist goes on being carried. */
  private *click(h: Hand, finger: number, then: () => void): Script {
    const p = h.prop!, o = finger * 5, was = pose(h.want);
    const hold = function* (this: Hands, time: number): Script {
      for (let t = 0; t < time; ) {
        t += yield;
        this.carryPose(h, h.target, WQ);
        h.pos.lerp(h.target, 0.3), h.quat.slerp(WQ, 0.3);
      }
    }.bind(this);
    if (finger === 0) h.want[3] += 0.22, (h.want[4] += 0.3);
    else h.want[o] += 0.07, (h.want[o + 2] += 0.11);
    h.rate = 40;
    yield* hold(0.09);
    then();
    p.def.onUse?.(p.def.use === "light" ? p.on : true, p);
    this.things.emit({ type: "use", prop: p, on: p.def.use === "light" ? p.on : true });
    yield* hold(0.05);
    h.want.set(was);
    yield* hold(0.1);
    h.targetWas.copy(h.target);
    h.vel.copy(this.st.velocity);
  }
  private *shoot(h: Hand): Script {
    // Up to the eye, steady, press, and down again.
    h.view = "aim";
    yield* this.settle(h, 0.45);
    yield* this.click(h, 1, () => {});
    // (It stays at the eye for as long as the button is held.)
    yield* this.settle(h, 0.5, () => !!this.st.keys?.trigger);
    h.view = "carry";
  }
  /** Let the spring bring the hand to its view for a while (a script that only waits). */
  private *settle(h: Hand, time: number, test?: () => boolean): Script {
    const w = 11, z = 0.9;
    for (let t = 0; t < time || test?.(); ) {
      const dt: number = yield;
      t += dt;
      this.carryPose(h, h.target, WQ);
      if (dt > 0) {
        V1.subVectors(h.target, h.targetWas).multiplyScalar(1 / dt);
        if (V1.lengthSq() > 36) V1.copy(this.st.velocity);
        h.vel.addScaledVector(V2.subVectors(h.target, h.pos).multiplyScalar(w * w).addScaledVector(V3.subVectors(V1, h.vel), 2 * z * w), dt);
        h.pos.addScaledVector(h.vel, dt);
        h.quat.slerp(WQ, 1 - Math.exp(-dt * 12));
      }
      h.targetWas.copy(h.target);
    }
  }
  private *drink(h: Hand): Script {
    const p = h.prop!;
    h.view = "mouth";
    yield* this.settle(h, 0.5);
    p.on = true;
    p.def.onUse?.(true, p);
    this.things.emit({ type: "use", prop: p, on: true });
    // A squeeze now and then while the button is held.
    const was = pose(h.want);
    yield* this.settle(h, 0.5, () => {
      const k = 0.5 + 0.5 * Math.sin(this.t * 5);
      for (let f = 1; f < 5; f++) h.want[f * 5] = was[f * 5] + 0.05 * k;
      return this.triggerHeld;
    });
    h.want.set(was);
    p.on = false;
    p.def.onUse?.(false, p);
    this.things.emit({ type: "use", prop: p, on: false });
    h.view = "carry";
  }
  /** Held up before the eyes, its face to you, for as long as the button is down. */
  private *read(h: Hand): Script {
    const p = h.prop!;
    h.view = "aim";
    yield* this.settle(h, 0.45);
    p.on = true;
    p.def.onUse?.(true, p);
    this.things.emit({ type: "use", prop: p, on: true });
    yield* this.settle(h, 0.3, () => this.triggerHeld);
    p.on = false;
    p.def.onUse?.(false, p);
    this.things.emit({ type: "use", prop: p, on: false });
    h.view = "carry";
  }
  private *write(h: Hand): Script {
    const p = h.prop!, c = this.workpiece("pad", h);
    if (!c) return void ((this.refusal = "Nothing to write on within reach"), (this.refusalT = 2));
    const d = c.def, [w, hgt] = d.size ?? [0.12, 0.08], mid = c.carry(new Vector3().fromArray(d.grip.at)), out = new Vector3().fromArray(d.grip.out), ax = new Vector3().fromArray(d.grip.axis ?? [1, 0, 0]), dn = new Vector3().crossVectors(ax, out);
    const tip = new Vector3().fromArray(p.def.tip ?? [0, 0, 0]), main = new Vector3().fromArray(p.def.aim ?? [0, -1, 0]).normalize(), pq = new Quaternion(), pt = new Vector3();
    // The pen leans back towards the writer and to the side of the hand.
    const lean = new Vector3().copy(out).multiplyScalar(-0.72).addScaledVector(dn, 0.52).addScaledVector(ax, -0.3 * h.s).normalize();
    pq.setFromUnitVectors(main, lean);
    // It was picked up between finger and thumb: on the way to the paper it is shifted into the writing hold (its grip named
    // "write"). Which way round, and the roll about the shaft: as the arm likes.
    const wd = p.def.grips.find((g) => g.name === "write"), cands: { g: Grasp | null; rp: Vector3; rq: Quaternion }[] = [];
    if (wd && h.grasp?.shape !== wd.shape) {
      const sh = shapeFor(wd.shape, wd.radius ?? 0.005);
      for (const turn of wd.flip === false ? [0] : [0, Math.PI])
        for (const ln of LEANS[wd.shape]) {
          const rp = new Vector3(), rq = new Quaternion();
          wristFor(sh.anchor, V1.fromArray(wd.at), V2.fromArray(wd.out), wd.axis ? V3.fromArray(wd.axis) : null, turn, h.s < 0, rp, rq, ln);
          cands.push({ g: { shape: wd.shape, radius: wd.radius ?? 0.005, open: sh.open, shut: sh.shut, active: sh.active, anchor: sh.anchor, turn, lean: ln }, rp, rq });
        }
    } else cands.push({ g: null, rp: h.relPos.clone(), rq: h.relQuat.clone() });
    let best = Infinity, to = cands[0];
    const q = new Quaternion(), wq = new Quaternion(), c3 = new Vector3();
    for (const cd of cands)
      for (let i = 0; i < 12; i++) {
        q.setFromAxisAngle(lean, (i / 12) * Math.PI * 2).multiply(Q1.setFromUnitVectors(main, lean));
        const e = effort(h.s, this.body.toChest(V1.copy(mid).sub(V2.copy(tip).applyQuaternion(q)).add(V3.copy(cd.rp).applyQuaternion(q)), c3), wq.copy(this.body.chestQuat).invert().multiply(q).multiply(cd.rq));
        if (e < best) (best = e), pq.copy(q), (to = cd);
      }
    const rp0 = h.relPos.clone(), rq0 = h.relQuat.clone();
    let shift = to.g ? 0 : 1;
    // He goes on where he left off, for as long as that sheet is up (props/notes.ts, TORN).
    const way = sheetOfWriting(w, hgt), start = this.t - this.wrote.at < 20 && this.wrote.on === d.id ? this.wrote.n : 0;
    let n = start, gone = 0, left = 0;
    const goal = (pos: Vector3, quat: Quaternion) => {
      // (Each step of it is told, not only where a frame happens to catch the pen: letters are small.)
      for (; gone > 0; gone--) {
        const s = way[(n = (n + 1) % way.length)];
        d.onStroke?.(s.x / w, s.y / hgt, s.down, c);
      }
      const { x, y, down } = way[n];
      pt.copy(mid).addScaledVector(ax, x - w / 2).addScaledVector(dn, y - hgt / 2).addScaledVector(out, down ? 0.0005 : 0.002);
      if (shift < 1) {
        // Fingers walk along the shaft: the pen slides into the new hold over a third of a second.
        shift = Math.min(1, shift + 1 / 40);
        h.relPos.lerpVectors(rp0, to.rp, smooth(shift));
        h.relQuat.copy(rq0).slerp(to.rq, smooth(shift));
        mixPose(h.want, to.g!.shut, 0.2, h.want);
      }
      quat.copy(pq).multiply(h.relQuat);
      pos.copy(h.relPos).applyQuaternion(pq).add(pt).sub(V1.copy(tip).applyQuaternion(pq));
    };
    yield* this.reach(h, goal, null, out);
    if (to.g) {
      h.relPos.copy(to.rp), h.relQuat.copy(to.rq), (shift = 1);
      h.grasp = to.g;
      this.closeOn(h, to.g, this.propField(p));
      this.attitudes(h);
    }
    p.on = true;
    p.def.onUse?.(true, p);
    this.things.emit({ type: "use", prop: p, on: true, control: c });
    for (let t = 0; this.triggerHeld || t < 0.4; ) {
      const dt: number = yield;
      t += dt;
      // A steady pace, unhurried: 4 cm of line a second.
      gone = Math.min(120, Math.round((left += dt * 330)));
      left -= gone;
      goal(h.pos, h.quat);
      if (this.body.shoulder(h.side, V5).distanceTo(h.pos) > REACH) break;
    }
    this.wrote = { on: d.id, n, at: this.t };
    d.onStroke?.(way[n].x / w, way[n].y / hgt, false, c);
    p.on = false;
    p.def.onUse?.(false, p);
    this.things.emit({ type: "use", prop: p, on: false, control: c });
    this.carryPose(h, h.target, WQ);
    h.targetWas.copy(h.target);
    h.vel.copy(this.st.velocity).addScaledVector(out, 0.2);
  }
  private *wrench(h: Hand): Script {
    const p = h.prop!, c = this.workpiece("bolt", h);
    if (!c) return void ((this.refusal = "Nothing here for it to turn"), (this.refusalT = 2));
    const d = c.def, root = this.things.root, out = new Vector3().fromArray(d.grip.out), tip = new Vector3().fromArray(p.def.tip ?? [0, 0, 0]), main = new Vector3().fromArray(p.def.aim ?? [0, -1, 0]).normalize(), into = out.clone().negate();
    // The bit into the bolt; about that, whichever way the arm likes, then turned with the bolt.
    const base = new Quaternion().setFromUnitVectors(main, into), q0 = new Quaternion(), q = new Quaternion(), c3 = new Vector3(), at = new Vector3();
    let best = Infinity, swing = 0;
    for (let i = 0; i < 12; i++) {
      q.setFromAxisAngle(into, (i / 12) * Math.PI * 2).multiply(base);
      c.carry(at.fromArray(d.grip.at));
      const e = effort(h.s, this.body.toChest(V1.copy(at).sub(V2.copy(tip).applyQuaternion(q)).add(V3.copy(h.relPos).applyQuaternion(q)), c3), Q1.copy(this.body.chestQuat).invert().multiply(q).multiply(h.relQuat));
      if (e < best) (best = e), q0.copy(q);
    }
    const goal = (pos: Vector3, quat: Quaternion) => {
      c.carry(at.fromArray(d.grip.at));
      q.setFromAxisAngle(into, swing).multiply(q0);
      quat.copy(q).multiply(h.relQuat);
      pos.copy(h.relPos).applyQuaternion(q).add(at).sub(V1.copy(tip).applyQuaternion(q));
    };
    yield* this.reach(h, goal, null, out);
    p.on = true;
    p.def.onUse?.(true, p);
    this.things.emit({ type: "use", prop: p, on: true, control: c });
    // A ratchet: a third of a turn with the bolt, then back without it. Tightening is clockwise seen from the hand.
    const dir = c.value < d.range[1] - 1e-4 ? 1 : -1, rate = d.rate ?? 2.4;
    for (let t = 0, phase = 0; this.triggerHeld || t < 0.5 || phase !== 0; ) {
      const dt: number = yield;
      t += dt;
      if (phase === 0) {
        const step = rate * dt;
        swing += step;
        // Seen from the hand the bolt goes round with the tool: `into` is the tool's axis, the control's may be either way.
        if (c.set(c.value + dir * step, root, true)) this.things.emit({ type: "control", control: c, value: c.value });
        if (swing > 0.55) phase = 1;
      } else {
        swing -= rate * 2.2 * dt;
        if (swing < -0.5) (swing = -0.5), (phase = 0);
        if (!this.triggerHeld && t > 0.5) break;
      }
      goal(h.pos, h.quat);
      if ((c.value <= d.range[0] && dir < 0) || (c.value >= d.range[1] && dir > 0)) if (phase === 0) break;
      if (this.body.shoulder(h.side, V5).distanceTo(h.pos) > REACH) break;
    }
    p.on = false;
    p.def.onUse?.(false, p);
    this.things.emit({ type: "use", prop: p, on: false, control: c });
    this.carryPose(h, h.target, WQ);
    h.targetWas.copy(h.target);
    h.vel.copy(this.st.velocity).addScaledVector(out, 0.2);
  }

  // ------------------------------------------------------------------ what the rest of the game reads

  /** Balls for the contact shadows: fingertips, two along the knuckles and the palm of each hand. */
  private shade() {
    const o = this.body.occluders;
    let n = 0;
    for (const h of [this.R, this.L]) {
      const put = (v: Vector3, r: number) => {
        v.setX(v.x * h.s).applyQuaternion(h.quat).add(h.pos);
        o[n++] = v.x, (o[n++] = v.y), (o[n++] = v.z), (o[n++] = r);
      };
      for (let f = 0; f < 5; f++) put(pad(h.fingers, f, V1), 0.0095);
      put(V1.set(-0.004, -0.09, -0.014), 0.017);
      put(V1.set(-0.004, -0.085, 0.022), 0.016);
      put(V1.copy(PALM), 0.03);
    }
  }

  /** For crew.ts: the door, drawer or switch he is on his way to or has a hand on; null: none. Hatches have a way of their own. */
  reaching(out: Vector3): Vector3 | null {
    const c = this.pending ? this.pending.control : this.things.controls.find((o) => o.held);
    return c && c.def.kind !== "latch" ? c.carry(out.fromArray(c.def.grip.at)) : null;
  }

  /** For crew.ts: on his way to something and getting no nearer, or at work on it. */
  get stuck() {
    return this.pending ? this.pending.t > 0.12 : this.things.controls.some((c) => c.held);
  }
  /** Between the shoulder joints (station frame). */
  shoulders(out: Vector3) {
    return out.copy(this.body.shoulder("R", V5)).add(this.body.shoulder("L", V3)).multiplyScalar(0.5);
  }

  /** Per frame, for crew.ts: where to drift for an F that was out of reach. Starts the action on arrival. */
  pull(out: Vector3): boolean {
    const p = this.pending;
    this.approach = null;
    if (!p) return false;
    const at = p.control ? p.control.carry(V4.fromArray(p.control.def.grip.at)) : p.prop!.position, from = this.shoulders(V2), d = from.distanceTo(at);
    // As near as it gets (a shut door holds you off its own frame), but within a straight arm for one hand: that will do.
    // A hatch must always open again: one in the floor is further down than an upright body can reach, so the hand goes as far as it can.
    const arm = p.t > 0.3 ? REACH + (p.control?.def.kind === "latch" && p.control.def.grip.shape === "flat" ? 0.2 : 0) : NEAR;
    // A frame overhead is taken as soon as an arm gets there: nearer, it would be above him and out of his sight.
    const frame = p.control?.def.kind === "latch" && p.control.def.grip.out[1] < -0.5;
    const h = (p.t > 0.3 || frame) && this.handFor(at);
    if (d < NEAR - 0.06 || (h && this.reaches(h, at, p, arm))) {
      this.pending = null;
      this.use(p.control ? { control: p.control } : { prop: p.prop! }, arm);
      return false;
    }
    if (d < p.d - 0.02) (p.d = d), (p.t = 0);
    out.subVectors(at, from);
    if (frame) out.y -= UNDER;
    out.multiplyScalar(Math.min(0.9, 0.4 + (d - NEAR + 0.06) * 1.6) / d);
    this.approach = this.go.copy(out);
    return true;
  }

  /** The line under the crosshair. */
  prompt(): { key: string; text: string } | null {
    if (this.refusal) return { key: "!", text: this.refusal };
    const held = [this.R, this.L].find((h) => h.prop && !h.busy), f = this.focus;
    if (f && "control" in f && !f.control.held) {
      const d = f.control.def;
      return { key: "F", text: d.locked?.(f.control) ?? (d.detents || d.spring !== undefined ? f.control.prompt : `${f.control.prompt} · hold, Q E`) };
    }
    if (f && "prop" in f && [this.R, this.L].some((h) => !h.prop)) return { key: "F", text: `Take the ${f.prop.def.label}` };
    if (held) {
      const p = held.prop!, u = p.def.use;
      const what = u && p.def.verb ? p.def.verb : u === "light" ? (p.on ? "off" : "on") : u === "shutter" ? "photo" : u === "drink" ? "drink" : u === "write" ? "write" : u === "turn" ? "turn" : u === "read" ? "read" : "";
      return { key: what ? "LMB" : "RMB", text: `${what ? `${p.def.label}: ${what} · ` : ""}R look · X swap · RMB let go · T toss${this.nearHome(held) ? " · F stow" : ""}` };
    }
    return null;
  }
  /** Holding something whose place is within reach. */
  nearHome(h: Hand) {
    const home = h.prop?.def.home;
    return !!home && this.body.shoulder(h.side, V5).distanceTo(V4.fromArray(home.at)) < NEAR + 0.25;
  }
  /** F: a held thing goes back to its place when that is what you look at (or when there is nothing else to do); otherwise what you look at is used. */
  useOrStow() {
    const f = V1.set(0, 0, -1).applyQuaternion(QV);
    const at = (x: Hand) => V2.fromArray(x.prop!.def.home!.at).sub(this.st.eye).normalize().dot(f);
    const home = [this.R, this.L].filter((x) => x.prop && !x.busy && this.nearHome(x)).sort((a, b) => at(b) - at(a))[0];
    if (home && (at(home) > 0.93 || !this.focus || ![this.R, this.L].some((h) => !h.prop && !h.busy))) return this.stow(home);
    return this.use();
  }
}
export type { Hand };
