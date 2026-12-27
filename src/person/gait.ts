import { Euler, Matrix4, Quaternion, Vector3, Vector4, type Group, type Object3D } from "three";
import { capture, TRACKS } from "./capture";
import { ARM, DIMS, FINGERS } from "./rig";

/**
 * Walking and running combine retargeted optical capture with planted-foot IK.
 *
 *  - Walking: stance 62 % of the cycle, heel strike at 20° toe-up, flat by 10 %, heel off at 35 %, toe-off at −58°;
 *    hips rise and fall 4.5 cm, highest over the standing leg, sway 5 cm, turn ±5° and drop 4° on the swinging side;
 *    chest turns against the hips, arms against the legs (Perry & Burnfield, Winter).
 *  - Running: stance 35 % at 4.4 m/s, 180 steps a minute, trunk 9° forward, hips lowest in mid-stance, elbows at 85°.
 *  - Stride length grows as speed^0.45 in a walk (Grieve); a run keeps its cadence and lengthens the stride.
 *
 * Legs and gripping hands are solved from where feet and hands must be (two-bone IK), so a foot on the ground
 * stays exactly where it was put, whatever the body above it does.
 */
export interface PersonPose {
  mode: "idle" | "walk" | "run" | "air" | "swim" | "climb" | "sit" | "drive";
  /** m/s over the ground. */
  speed: number;
  /** Gait cycle (rad): a heel strikes at every multiple of π (right foot at 0). NaN: he counts his own steps. */
  phase: number;
  /** Turning rate (rad/s, + = left). */
  turn: number;
  /** Steering wheel's angle (rad, + = clockwise, as he sees it). */
  steer: number;
  /** Where he looks, from straight ahead (rad): yaw + = left, pitch + = up. */
  look: { yaw: number; pitch: number };
  /** Flight controls, in the seated body's frame (metres to each grip). */
  controls?: { left: Vector3; right: Vector3 };
}
/** The steering wheel, from the middle of the hips (root + dims.pelvis − 0.03): centre, rake from vertical (rad), rim radius. */
export interface Wheel { x: number; y: number; z: number; rake: number; radius: number }

/** Metres covered in one full cycle (two steps). */
export function strideAt(speed: number): number {
  const walk = 1.26 * Math.max(speed, 0.05) ** 0.45, run = speed / 1.5, k = smooth(1.95, 2.5, speed);
  return walk + (run - walk) * k;
}
const { sin, cos, PI, min, max, abs, exp, sqrt, acos } = Math;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Something that comes and goes over a cycle: 1 at `c`, 0 half a width away (p, c in cycles). */
const hump = (p: number, c: number, w: number) => {
  let d = p - c;
  d -= Math.round(d);
  return abs(d) >= w / 2 ? 0 : 0.5 + 0.5 * cos((d / w) * 2 * PI);
};
const wander = (t: number, k: number) => sin(t * 0.61 + k) * 0.5 + sin(t * 0.37 + k * 2.3) * 0.32 + sin(t * 1.13 + k * 0.7) * 0.18;

type Side = "L" | "R";
interface Foot {
  c: Side;
  s: -1 | 1;
  /** Where the foot stands, flat (ankle above it): root frame, and in the root's parent while planted. */
  at: Vector3;
  plant: Vector3;
  plantYaw: number;
  yaw: number;
  planted: boolean;
  /** Left over from the last change of plan; dies away during the next swing. */
  off: Vector3;
  offYaw: number;
  pitch: number;
  toe: number;
  lift: number;
  /** Standing still: progress of a small step (0..1), −1 = planted. */
  step: number;
  from: Vector3;
  fromYaw: number;
}
const SOLE = DIMS.ankle, HEEL = 0.066, BALL = 0.142, HIP_X = 0.092, HIP_Y = DIMS.pelvis - 0.03;

/**
 * The grip on the steering wheel. Solved against the hand's own skin and the wheel's own shape: each joint closed until it
 * touches the tube, 0.7 mm of flesh giving way. The tube is round, so the hand may roll about it without letting go.
 */
export const GRIP = {
  at: 0.5, tilt: 0.4, deep: 0.0317, along: 0.084, reach: 0.3,
  /** For the wrists' sake: `up` is how far the wheel has carried the hand upwards (rad). */
  roll: (up: number) => clamp(0.25 + 0.32 * up, 0, 0.65),
  elbow: (up: number) => 0.8 + (up < 0 ? 0.35 : 0.13) * up,
  /** Bends of the three joints of each finger, and how far it is spread. */
  bend: { idx: [0.62, 1.06, 0.78, 0.06], mid: [0.9, 1.4, 0.36, 0.02], rng: [1.02, 1.2, 0.44, -0.02], lit: [1.06, 0.62, 0.62, -0.06] } as Record<string, readonly number[]>,
  thumb: [0.12, -0.03, -0.48, -0.04, -0.01],
} as const;

export class Mover {
  /** Ground height under a point of the root's frame, relative to the root (m); null = flat. */
  ground: ((x: number, z: number) => number) | null = null;
  wheel: Wheel = { x: 0, y: 0.33, z: -0.43, rake: 0.42, radius: 0.182 };
  /** 0..1, read by the cloth: how far each joint is into its bend [elbow, knee, hip, shoulder] left, right. */
  readonly flexL = new Vector4();
  readonly flexR = new Vector4();
  private readonly take = new Float32Array(TRACKS);
  /** Deflection of the unpinned hair tips, in metres before skinning. */
  readonly hairFlex = new Vector3();
  /** Brows, mouth corners and breathing effort drive the skin and brow cards together. */
  readonly expression = new Vector3();
  /** Lids, 0 open .. 1 shut. */
  blink = 0;
  private feet: [Foot, Foot];
  private time = Math.random() * 60;
  private phase = 0;
  private mode: PersonPose["mode"] = "idle";
  private mix = 1;
  private from: Quaternion[] = [];
  private fromAt = new Vector3();
  private list: Object3D[];
  private gaitK = 0;
  private runK = 0;
  private speed = 0;
  private lean = 0;
  private crouch = 0;
  private crouchV = 0;
  private air = 0;
  private lastY = 0;
  private fall = 0;
  private headYaw = 0;
  private headPitch = 0;
  private eyeYaw = 0;
  private eyePitch = 0;
  private saccade = { at: 0, yaw: 0, pitch: 0 };
  private blinkAt = 2;
  private blinkT = -1;
  private bank = 0;
  private weight = 0;
  private inv = new Matrix4();
  private started = false;

  constructor(private root: Object3D, private bones: Record<string, Group>) {
    const foot = (c: Side, s: -1 | 1): Foot => ({ c, s, at: new Vector3(s * 0.1, 0, 0), plant: new Vector3(), plantYaw: 0, yaw: 0, planted: false, off: new Vector3(), offYaw: 0, pitch: 0, toe: 0, lift: 0, step: -1, from: new Vector3(), fromYaw: 0 });
    this.feet = [foot("L", -1), foot("R", 1)];
    this.list = Object.values(bones);
    this.from = this.list.map((b) => b.quaternion.clone());
  }

  /** Forget planted feet and blends (after a jump to another place). */
  reset() {
    this.started = false;
    this.mix = 1;
  }

  update(p: PersonPose, dt: number) {
    dt = min(dt, 0.1);
    const t = (this.time += dt), b = this.bones, root = this.root;
    root.updateMatrix();
    this.inv.copy(root.matrix).invert();
    const yaw0 = rootYaw(root);
    const seated = p.mode === "sit" || p.mode === "drive", moving = p.mode === "walk" || p.mode === "run";
    if (!this.started) {
      this.started = true;
      for (const f of this.feet) home(f, f.at), (f.yaw = f.s * -0.12), (f.planted = false), f.off.set(0, 0, 0), (f.offYaw = 0), (f.step = -1);
      this.mode = p.mode;
      this.lastY = root.position.y;
      this.mix = 1;
      this.gaitK = this.runK = this.lean = this.crouch = this.crouchV = this.bank = 0;
      this.hairFlex.set(0, 0, 0);
      this.expression.set(0, 0, 0);
      this.blinkAt = t + 1.7 + Math.random() * 2.3;
      this.blinkT = -1;
      this.blink = 0;
    }
    if (p.mode !== this.mode) {
      // Walk ↔ run ↔ idle blend through their own parameters; the rest need a cross-fade.
      const ground = (m: string) => m === "idle" || m === "walk" || m === "run";
      if (!ground(p.mode) || !ground(this.mode)) {
        this.list.forEach((o, i) => this.from[i].copy(o.quaternion));
        this.fromAt.copy(b.pelvis.position);
        this.mix = 0;
      }
      if (this.mode === "air" && ground(p.mode)) this.crouchV += min(3.4, this.fall * 0.9);
      if (ground(p.mode) !== ground(this.mode)) for (const f of this.feet) (f.planted = false), (f.step = -1);
      this.mode = p.mode;
    }
    if (dt > 0) {
      const vy = (root.position.y - this.lastY) / dt;
      this.fall = p.mode === "air" ? max(0, -vy) : this.fall * exp(-dt * 8);
      this.lastY = root.position.y;
    }
    const ease = (r: number) => 1 - exp(-r * dt);
    this.speed += (p.speed - this.speed) * ease(9);
    const v = moving ? max(p.speed, 0.25) : this.speed;
    this.gaitK += ((moving ? smooth(0.05, 0.5, p.speed) : 0) - this.gaitK) * ease(moving ? 9 : 7);
    this.runK += (smooth(1.95, 2.7, v) - this.runK) * ease(7);
    if (Number.isNaN(p.phase)) this.phase += (p.speed / strideAt(p.speed)) * 2 * PI * dt;
    else this.phase = p.phase; // running backwards through it, he walks backwards
    this.bank += (clamp(p.turn * v * 0.045, -0.16, 0.16) - this.bank) * ease(5);
    // Integrate the damped landing spring exactly. A slow frame should not
    // send the knees back in the opposite direction on the next frame.
    const damping = 7.5, frequency = sqrt(150 - damping * damping);
    const c = cos(frequency * dt), s = sin(frequency * dt), decay = exp(-damping * dt);
    const height = this.crouch, swing = (this.crouchV + damping * height) / frequency;
    const landed = height * c + swing * s;
    this.crouch = clamp(landed * decay, -0.03, 0.34);
    this.crouchV = (frequency * (swing * c - height * s) - damping * landed) * decay;

    this.look(p, dt, t);
    // Anticipation in the brow leads a turn. Recover gradually after exertion.
    const effort = p.mode === "swim" || p.mode === "climb" ? .72 : this.runK * this.gaitK;
    const face = this.expression;
    face.z += (effort - face.z) * ease(effort > face.z ? 3.2 : .66);
    const alert = min(1, .55 * abs(p.turn) + abs(this.eyeYaw) + .5 * abs(p.steer));
    face.x += (.19 * sin(1.56 * t) + .68 * alert - .48 * face.z - .21 * this.blink - face.x) * ease(7);
    face.y += (.22 + .22 * sin(.71 * t) * cos(1.13 * t) - .42 * face.z - face.y) * ease(4);
    if (seated) this.seat(p, t);
    else if (p.mode === "swim") this.swim();
    else if (p.mode === "climb") this.climb();
    else if (p.mode === "air") this.fly(dt);
    else this.tread(p, v, dt, t, yaw0);
    this.hands(p, t);
    this.finish(dt);
    this.hairFlex.lerp(V4.set(
      clamp(-p.turn, -2, 2) * .00055 + this.gaitK * .0011 * sin(this.phase - .62),
      this.gaitK * (.0007 + .0008 * this.runK) * cos(2 * this.phase - .8) - .005 * this.crouch,
      this.gaitK * (.0006 + .0006 * this.runK) * sin(2 * this.phase - .3),
    ), ease(13));
  }

  /** Opposite hand and foot exchange rungs while the other pair bears weight. */
  private climb() {
    const b = this.bones;
    b.pelvis.position.set(.03 * sin(this.phase), DIMS.pelvis - .06, .04);
    b.pelvis.rotation.set(-.10, .055 * sin(this.phase), 0);
    b.spine.rotation.set(.06, 0, 0);
    b.chest.rotation.set(-.04, -.10 * sin(this.phase), 0);
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R", reach = .5 + .5 * s * cos(this.phase);
      b[`clav${c}`].rotation.set(0, 0, s * .035);
      b[`shoulder${c}`].rotation.set(1.26 + reach * 1.20, 0, s * .14, "YXZ");
      b[`elbow${c}`].rotation.set(1.14 - .85 * reach, 0, 0);
      b[`wrist${c}`].rotation.set(-.16, s * .12, 0);
      b[`hip${c}`].rotation.set(.36 + .64 * (1 - reach), 0, s * .065);
      b[`knee${c}`].rotation.set(-.38 - .92 * (1 - reach), 0, 0);
      b[`ankle${c}`].rotation.set(.08 + .24 * (1 - reach), 0, 0);
      b[`toe${c}`].rotation.set(0, 0, 0);
    }
  }

  /** Scull upright at rest, then extend into an alternating head-up crawl. */
  private swim() {
    const b = this.bones, stroke = this.phase, glide = smooth(0.09, 1.15, this.speed);
    b.pelvis.position.set(0, DIMS.pelvis + 0.035 * sin(stroke * 2), 0);
    b.pelvis.rotation.set(mix(-0.12, -1.16, glide), 0, 0.06 * glide * cos(stroke));
    b.spine.rotation.set(0.05, 0.10 * glide * cos(stroke), 0);
    b.chest.rotation.set(0.07, 0.13 * glide * cos(stroke), 0);
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R", a = stroke + (s < 0 ? PI : 0), pull = cos(a), lift = sin(a);
      const kick = sin(3 * a);
      b[`hip${c}`].rotation.set(mix(0.40 + 0.26 * pull, 0.05 + 0.18 * kick, glide), 0, s * mix(0.18, 0.055, glide));
      b[`knee${c}`].rotation.set(-mix(0.64 - 0.30 * lift, 0.18 + 0.24 * max(0, -kick), glide), 0, 0);
      b[`ankle${c}`].rotation.set(-0.36, 0, 0);
      b[`toe${c}`].rotation.set(0, 0, 0);
      b[`clav${c}`].rotation.set(0, s * 0.10 * pull * glide, 0);
      b[`shoulder${c}`].rotation.set(mix(0.53 + 0.16 * pull, 1.27 + 1.56 * pull, glide),
        s * 0.22 * lift, s * mix(0.82 + 0.22 * lift, 0.22 + 0.86 * max(0, lift), glide), "YXZ");
      b[`elbow${c}`].rotation.set(mix(0.65 + 0.18 * lift, 0.24 + 1.10 * max(0, lift), glide), 0, 0);
      b[`wrist${c}`].rotation.set(0.13 + 0.15 * lift, s * 0.22, s * -0.12);
    }
  }

  // -------------------------------------------------------------------- on foot
  private tread(p: PersonPose, v: number, dt: number, t: number, yaw0: number) {
    const b = this.bones, G = this.gaitK, run = this.runK, L = strideAt(v), duty = mix(mix(0.64, 0.6, smooth(0.8, 1.8, v)), 0.275, run), cyc = this.phase / (2 * PI);
    this.air = 0;
    const vig = clamp(v / 1.5, 0.35, 1.25);
    const take = this.take;
    capture(take,cyc+.5,smooth(.9,1.85,v),run);
    // Standing: weight on one leg, then the other, every few seconds.
    const shift = clamp(wander(t * 0.62, 1.7) * 2.2, -1, 1);
    this.weight += (shift - this.weight) * (1 - exp(-dt * 1.2));
    const W = this.weight * (1 - G);

    // Hips: up over the standing leg and down between steps (a run is the other way about), over the loaded side, turning with the leading leg.
    const wave = mix(-0.021 * vig * vig, 0, run) * cos((cyc - 0.05) * 4 * PI) + run * 0.034 * -cos((cyc - duty * 0.5) * 4 * PI);
    const sway = mix(0.024, 0.008, run) * sin((cyc - 0.055) * 2 * PI); // + = right, over the right foot in its stance
    const px = (.77*sway-.78*take[1]) * G + W * 0.028, lead = cos(cyc * 2 * PI);
    this.lean += (mix(-0.045 * vig, -0.17, run) * G - this.lean) * (1 - exp(-dt * 6));
    const leanNow = this.lean - .65*G*take[4];
    const list = mix(0.065, 0.07, run) * sin((cyc - 0.02) * 2 * PI) * G + W * 0.055; // the free side drops
    const twist = (.042*lead - .55*take[2]) * vig * G; // right hip forward at the right heel's strike
    const breathe = sin(t * 1.55) * (1 - 0.4 * G);

    let py = HIP_Y - mix(0.012, 0.03, G * vig) - run * 0.012 * G + (.42*wave+.77*take[0]) * G - this.crouch - abs(W) * 0.006;
    // ---- feet
    for (const f of this.feet) {
      const q = cyc + (f.s > 0 ? 0 : 0.5), u = q - Math.floor(q), D = L * duty, front = D * mix(0.455, 0.29, run), s = f.s;
      const goal = V1, narrow = mix(0.085, 0.035, run) * s;
      let pitch = 0, toe = 0, lift = 0, gy: number;
      if (G > 0.02 && (p.mode === "walk" || p.mode === "run" || G > 0.35)) {
        f.step = -1;
        if (u < duty) {
          const k = u / duty;
          goal.set(narrow, 0, -(front - D * k));
          const strike = mix(0.36 * vig, 0.1, run);
          pitch = strike * (1 - smooth(0, mix(0.17, 0.12, run), k)) - mix(0.95 * min(1, vig), 0.95, run) * smooth(mix(0.52, 0.42, run), 1.05, k) ** 1.35;
          if (!f.planted) {
            f.planted = true;
            // It lands where the swing brought it: on plan, whatever the last step was.
            f.off.set(0, 0, 0);
            f.plant.copy(goal).applyMatrix4(this.root.matrix);
            f.plantYaw = yaw0 + f.offYaw + -s * 0.1;
          }
          V2.copy(f.plant).applyMatrix4(this.inv);
          const ex = V2.x - goal.x, ez = V2.z - goal.z, e = Math.hypot(ex, ez), slack = 0.3;
          if (e > slack) (f.off.set(ex, 0, ez).multiplyScalar(slack / e), V2.copy(goal).add(f.off), f.plant.copy(V2).applyMatrix4(this.root.matrix));
          else f.off.set(ex, 0, ez);
          f.offYaw = clamp(wrap(f.plantYaw - yaw0) + s * 0.1, -0.95, 0.95);
          goal.x += f.off.x;
          goal.z += f.off.z;
        } else {
          f.planted = false;
          const k = (u - duty) / (1 - duty), T = 1 - k;
          // From toe-off to the next strike: starts and ends moving back with the ground.
          const travel = D, slip = (v * (1 - duty) * L) / v, h00 = (1 + 2 * k) * T * T, h10 = k * T * T, h01 = k * k * (3 - 2 * k), h11 = -k * k * T;
          const z = h00 * (travel - front) + h10 * slip * mix(0.8, 0.35, run) + h01 * -front + h11 * slip * mix(0.45, 0.14, run);
          goal.set(narrow - s * 0.012 * sin(k * PI), 0, z);
          const w = (1 - smooth(0, 0.85, k));
          goal.x += f.off.x * w;
          goal.z += f.off.z * w;
          f.offYaw *= exp(-7.5 * dt);
          pitch = mix(-0.95 * min(1, vig) - 0.35 * run * sin(k * PI) * 1.0, mix(0.36 * vig, 0.1, run), smooth(0.02, 0.86, k) ** mix(1, 1.7, run));
          lift = mix(0.05 * vig * hump(k, 0.32, 0.86) * smooth(0, 0.15, k) + 0.018 * sin(k * PI), (0.2 * smooth(2, 4.6, v) + 0.08) * hump(k, 0.34, 0.8) + 0.05 * sin(k * PI), run);
        }
        // Ease into the captured ankle arc in swing. The contact solver owns
        // the sole angle at heel strike, through stance and at toe-off.
        if (!f.planted) {
          const track = s < 0 ? 8 : 12, swing = sin(PI * (u - duty) / (1 - duty)) ** 2;
          pitch = mix(pitch, take[track], .42 * swing);
          lift += .48 * take[track+1] * swing;
        }
        // Toes stay down and bend while the heel is up.
        toe = max(0, -pitch) * smooth(duty * 1.12, duty * 0.98, u);
        if (u >= duty) toe = max(0, -pitch) * 0.25 * (1 - (u - duty) / (1 - duty));
        f.yaw = -s * mix(0.1, 0.05, run) + f.offYaw;
        gy = this.groundAt(goal.x, goal.z);
      } else {
        // Standing: a foot stays put until the body has turned or drifted away from it, then steps.
        home(f, V3);
        V3.x += W * 0.004;
        if (!f.planted && f.step < 0) (f.planted = true), f.plant.copy(f.at).setY(0).applyMatrix4(this.root.matrix), (f.plantYaw = yaw0 + f.yaw);
        const other = this.feet[f.s < 0 ? 1 : 0];
        if (f.step < 0) {
          goal.copy(f.plant).applyMatrix4(this.inv);
          f.yaw = wrap(f.plantYaw - yaw0);
          const d = Math.hypot(goal.x - V3.x, goal.z - V3.z), a = abs(wrap(f.yaw + s * 0.14));
          if ((d > 0.13 || a > 0.5 || (d > 0.05 && other.step < 0 && this.speed < 0.05 && this.settled(f) > 0.05)) && other.step < 0 && dt > 0) (f.step = 0), f.from.copy(goal), (f.fromYaw = f.yaw), (f.planted = false);
        }
        if (f.step >= 0) {
          f.step += dt / 0.34;
          const k = smooth(0, 1, f.step);
          goal.copy(f.from).lerp(V3, k);
          f.yaw = mix(f.fromYaw, -s * 0.14 + clamp(p.turn * 0.12, -0.3, 0.3), k);
          lift = 0.05 * sin(min(1, f.step) * PI);
          pitch = -0.4 * sin(min(1, f.step) * PI) * (1 - f.step);
          if (f.step >= 1) (f.step = -1), (f.planted = true), f.plant.copy(V3).setY(0).applyMatrix4(this.root.matrix), (f.plantYaw = yaw0 + f.yaw);
        }
        f.off.set(goal.x - narrow, 0, goal.z).multiplyScalar(0.5);
        f.offYaw = 0;
        gy = this.groundAt(goal.x, goal.z);
      }
      // Slope under the foot: heel and ball both on the ground.
      let tilt = 0;
      if (this.ground) {
        const sn = sin(f.yaw), cs = cos(f.yaw), hb = this.groundAt(goal.x + sn * HEEL, goal.z + cs * HEEL), hf = this.groundAt(goal.x - sn * BALL, goal.z - cs * BALL);
        if (abs(hb - hf) < 0.16) (tilt = Math.atan2(hf - hb, HEEL + BALL)), (gy = mix(hb, hf, HEEL / (HEEL + BALL)));
        else gy = max(gy, 0);
      }
      goal.y = clamp(gy, -0.6, 0.6) + lift;
      f.pitch = pitch;
      f.lift = tilt;
      f.toe = toe;
      f.at.copy(goal);
    }
    // ---- hips low enough for both legs to reach
    const pel = b.pelvis;
    pel.rotation.set(leanNow * 0.35 + 0.02, twist, list);
    pel.position.set(px, 0, mix(0, -0.012, G) + this.crouch * 0.12 - G * vig * 0.012);
    for (const f of this.feet) {
      this.ankle(f, V2);
      const hx = px + f.s * HIP_X, dx = V2.x - hx, dz = V2.z - pel.position.z - f.s * HIP_X * -sin(twist), reach = (DIMS.thigh + DIMS.shin) * (f.planted || f.step < 0 ? 0.9985 : 0.9985), h = sqrt(max(0.05, reach * reach - dx * dx - dz * dz));
      // In a run the toe leaves the ground rather than pull the hips down after it.
      py = min(py, mix(V2.y + h - f.s * HIP_X * sin(list), py, run * smooth(-0.55, -0.85, f.pitch)));
    }
    pel.position.y = py + 0.03;
    // ---- trunk: against the hips, over the feet
    const roll = this.bank;
    b.spine.rotation.set(leanNow * 0.45 - this.crouch * 0.9 + 0.01 * breathe, -twist * 0.9, -list * 0.75 + roll * 0.4);
    b.chest.rotation.set(leanNow * 0.2 - this.crouch * 0.4 + 0.02 - 0.012 * breathe, -twist * mix(.75, .92, run) - take[3]*G*.61 + wander(t, 4) * 0.02 * (1 - G), -list * 0.45 + roll * 0.3 - W * 0.012);
    for (const f of this.feet) this.leg(f);
    // ---- arms: against the legs, elbows following
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R", arm = s < 0 ? 6 : 10;
      const swing = clamp(take[arm] * mix(3.25, 1.91, run), -1, 1)*G;
      const idle = wander(t * .8, 3+s)*.03*(1-G);
      const sh = .03 + G * (take[arm] * (.57+.55*vig) - .107 - .234*run) + idle + this.crouch*1.2;
      b[`shoulder${c}`].rotation.set(sh, s * mix(.05,.28*smooth(-.6,1,swing),run*G), s * (.105+.03*W*s+this.crouch*.8+.05*run*G), "YXZ");
      const el = mix(.24+.05*wander(t*.7,8+s), .114+.54*take[arm+1]+.372*run, G);
      b[`elbow${c}`].rotation.set(el+this.crouch*.8,0,0);
      const roll = mix(.37 + .13 * swing, .20 + .14 * swing, run * G);
      b[`wrist${c}`].rotation.set(.046 - .10 * swing, s * roll, s * (-.052 + .045 * swing));
      b[`clav${c}`].rotation.set(0, s * 0.05 * swing * mix(1, 2, run), s * (0.012 * breathe - 0.01 + W * s * 0.02));
    }
  }
  private settled(f: Foot) {
    home(f, V4);
    return Math.hypot(f.at.x - V4.x, f.at.z - V4.z);
  }
  private groundAt(x: number, z: number) {
    return this.ground ? clamp(this.ground(x, z), -0.8, 0.8) : 0;
  }

  /** Ankle joint of a foot that pivots on its heel (toes up) or on the ball (heel up). */
  private ankle(f: Foot, out: Vector3) {
    const a = f.pitch, piv = a >= 0 ? HEEL : -BALL, cs = cos(a), sn = sin(a);
    // Ankle relative to the pivot when flat: (0, SOLE, −piv); turned by the pitch about x.
    const y = SOLE * cs - -piv * sn, z = SOLE * sn + -piv * cs + piv, Y = f.yaw;
    const ty = y * cos(f.lift) - z * sin(f.lift), tz = z * cos(f.lift) + y * sin(f.lift);
    return out.set(f.at.x + sin(Y) * tz, f.at.y + ty, f.at.z + cos(Y) * tz);
  }
  private leg(f: Foot) {
    const b = this.bones, c = f.c;
    this.ankle(f, V2);
    const pel = b.pelvis;
    V3.set(f.s * HIP_X, -0.03, 0).applyEuler(pel.rotation).add(pel.position);
    // The knee points where the foot does, eased towards straight ahead.
    const y = f.yaw * 0.6 - f.s * 0.03;
    V4.set(-sin(y), 0, -cos(y));
    const k = limb(V3, V2, V4, DIMS.thigh, DIMS.shin, 1, Q1);
    Q2.setFromEuler(pel.rotation).invert();
    b[`hip${c}`].quaternion.copy(Q2).multiply(Q1);
    b[`knee${c}`].rotation.set(-k, 0, 0);
    // Foot: its own yaw, slope and pitch, whatever the shin does.
    Q3.setFromEuler(E1.set(f.pitch + f.lift, f.yaw, 0, "YXZ"));
    Q1.multiply(Q4.setFromAxisAngle(XAXIS, -k)).invert();
    b[`ankle${c}`].quaternion.copy(Q1).multiply(Q3);
    b[`toe${c}`].rotation.set(f.toe, 0, 0);
  }

  // -------------------------------------------------------------------- in the air
  private fly(dt: number) {
    const b = this.bones;
    this.air += dt;
    // Legs trail, then reach for the ground as he falls; arms out for balance.
    const reach = smooth(0.2, 2.6, this.fall), tuck = smooth(0, 0.22, this.air) * (1 - 0.6 * reach);
    b.pelvis.position.set(0, DIMS.pelvis - 0.02, 0);
    b.pelvis.rotation.set(-0.06, 0, 0);
    b.spine.rotation.set(-0.08 - 0.1 * tuck, 0, 0);
    b.chest.rotation.set(-0.03, 0, 0);
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R", k = s > 0 ? 1 : 0.55;
      b[`hip${c}`].rotation.set(0.28 + 0.55 * tuck * k + 0.1 * reach, 0, s * 0.05);
      b[`knee${c}`].rotation.set(-0.3 - 0.85 * tuck * (1.25 - k * 0.4) - 0.1 * reach, 0, 0);
      b[`ankle${c}`].rotation.set(-0.35 * (1 - reach) + 0.05, 0, 0);
      b[`toe${c}`].rotation.set(0, 0, 0);
      b[`shoulder${c}`].rotation.set(0.35 - 0.2 * reach + 0.2 * tuck, 0, s * (0.42 + 0.3 * reach), "YXZ");
      b[`elbow${c}`].rotation.set(0.75 - 0.2 * reach, 0, 0);
      b[`wrist${c}`].rotation.set(0.05, s * 0.3, 0);
      b[`clav${c}`].rotation.set(0, 0, s * 0.06);
    }
  }

  // -------------------------------------------------------------------- sitting, driving
  private seat(p: PersonPose, t: number) {
    const b = this.bones, drive = p.mode === "drive", breathe = sin(t * 1.5), sway = clamp(p.turn * p.speed * 0.012, -0.09, 0.09);
    b.pelvis.position.set(0, DIMS.pelvis, 0);
    b.pelvis.rotation.set(drive ? 0.34 : 0.12, 0, 0);
    b.spine.rotation.set((drive ? -0.05 : 0.0) + 0.006 * breathe, 0, sway);
    b.chest.rotation.set((drive ? -0.1 : -0.04) - 0.01 * breathe, 0, sway * 0.5);
    for (const f of this.feet) {
      const s = f.s, gas = s > 0 && drive ? 0.1 + 0.05 * wander(t * 0.6, 2) : 0;
      // Heels on the floor pan 0.28 m under the hips and 0.8 m ahead; on a chair, straight below the knees.
      if (drive) f.at.set(s * 0.115 + (s > 0 ? 0.0 : -0.035), HIP_Y - 0.275, s > 0 ? -0.73 : -0.755);
      else f.at.set(s * 0.13, HIP_Y - 0.5, -0.45);
      f.yaw = -s * (drive ? 0.12 : 0.16);
      f.pitch = drive ? 0.62 - gas : 0;
      f.lift = 0;
      f.toe = 0;
      f.planted = false;
      this.leg(f);
    }
    if (p.controls) {
      this.trunk();
      for (const s of [-1, 1] as const) {
        const throttle = s < 0;
        b[throttle ? "clavL" : "clavR"].rotation.set(0, 0, 0);
        this.hold(s, throttle ? p.controls.left : p.controls.right,
          IN.set(throttle ? 0.12 : -1, throttle ? -1 : -0.15, 0).normalize(),
          F.set(0, throttle ? -0.15 : -0.45, -1).normalize(), 0.022);
      }
      return;
    }
    if (!drive) {
      // Hands on the thighs, palms down.
      this.trunk();
      for (const s of [-1, 1] as const) {
        this.bones[`clav${s < 0 ? "L" : "R"}`].rotation.set(0, 0, 0);
        this.hold(s, V1.set(s * 0.12, HIP_Y + 0.098, -0.4), IN.set(s * 0.12, -1, 0.06).normalize(), F.set(s * -0.22, -0.12, -1).normalize(), 0.03);
      }
      return;
    }
    // Hands at ten to two, above the spokes; past a third of a turn they stay and the rim slides through.
    const w = this.wheel, turn = p.steer + 0.02 * wander(t * 2.2, 5) * smooth(0.5, 6, p.speed);
    this.trunk();
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R", clav = b[`clav${c}`], up = -s * clamp(turn, -1.9, 1.9), a = GRIP.at + up, roll = GRIP.roll(up); // height round the rim, from the horizontal
      clav.rotation.set(0, s * (0.16 + GRIP.reach * smooth(0, 1.6, up)), s * (0.03 + 0.05 * clamp(up, 0, 1.5)));
      // Wheel frame: axis A towards the driver, U up the dish, x across.
      const cr = cos(w.rake), sr = sin(w.rake);
      A.set(0, sr, cr); U.set(0, cr, -sr);
      const rx = s * cos(a), ru = sin(a), r = w.radius;
      V1.set(w.x + rx * r, HIP_Y + w.y, w.z).addScaledVector(U, ru * r); // the middle of the tube
      IN.set(-rx, 0, 0).addScaledVector(U, -ru); // to the hub
      T.set(-ru * s, 0, 0).addScaledVector(U, rx * s); // along the rim, thumb's way
      // The palm lies on the outside, turned `roll` round the tube to the driver's side; the fingers go over it, away from him, and close behind.
      X.copy(IN).multiplyScalar(cos(roll)).addScaledVector(A, -sin(roll));
      F.copy(A).multiplyScalar(-cos(roll)).addScaledVector(IN, -sin(roll)).multiplyScalar(cos(GRIP.tilt)).addScaledVector(T, sin(GRIP.tilt));
      IN.copy(X);
      this.hold(s, V1, IN, F, GRIP.deep, GRIP.along, GRIP.elbow(up));
    }
  }
  /** The chest's turn in the root's frame, in Q1. */
  private trunk() {
    const b = this.bones;
    Q1.setFromEuler(b.pelvis.rotation).multiply(Q2.setFromEuler(b.spine.rotation)).multiply(Q3.setFromEuler(b.chest.rotation));
  }
  /** Put a palm on a point: `palm` points out of it, `fingers` along it; `deep`: from the hand's middle to what it touches; `along`: how far that is below the wrist; `elbow`: how far out it hangs. Needs trunk(). */
  private hold(s: -1 | 1, at: Vector3, palm: Vector3, fingers: Vector3, deep: number, along = 0.083, elbow = 0.62) {
    const b = this.bones, c = s < 0 ? "L" : "R", xh = X.copy(palm).multiplyScalar(-s), yh = Y.copy(fingers).negate();
    xh.addScaledVector(yh, -xh.dot(yh)).normalize();
    const zh = Z.crossVectors(xh, yh).normalize();
    Q4.setFromRotationMatrix(MM.makeBasis(xh, yh, zh)); // the wrist's orientation in the root's frame
    V2.set(s * -deep, -along, -0.004).applyQuaternion(Q4).negate().add(at); // wrist joint
    chain(b, c, V3);
    POLE.set(s * elbow, -1, 0.35).normalize();
    const k = limb(V3, V2, POLE, ARM.upper, ARM.fore, -1, Q2);
    Q3.copy(Q1).multiply(Q5.setFromEuler(b[`clav${c}`].rotation)).invert();
    b[`shoulder${c}`].quaternion.copy(Q3).multiply(Q2);
    b[`elbow${c}`].rotation.set(k, 0, 0);
    b[`wrist${c}`].quaternion.copy(Q2.multiply(Q5.setFromAxisAngle(XAXIS, k)).invert()).multiply(Q4);
  }

  // -------------------------------------------------------------------- hands, head, helpers
  private hands(p: PersonPose, t: number) {
    const b = this.bones, fixedGrip = p.mode === "drive" || !!p.controls;
    const fist = this.runK * this.gaitK, seated = p.mode === "sit";
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R";
      const swing = -s * cos(this.phase - .56) * this.gaitK;
      const loosen = p.mode === "swim" ? .11 : p.mode === "air" ? .075 : .07 * swing;
      // On the ladder, the trailing hand closes around a rung while the
      // leading hand extends. Steering and flight controls keep their fit.
      const grip = fixedGrip ? 1 : p.mode === "climb" ? 1 - smooth(.28, .87, .5 + .5 * s * cos(this.phase)) * .83 : 0;
      FINGERS.forEach((f, i) => {
        const w = wander(t * 0.53 + i * 0.7, i + s * 2) * .027 * (1 - grip);
        if (f === "thb") {
          const [x, y, z, z2, z3] = GRIP.thumb;
          b[`thb1${c}`].rotation.set(mix(.09 + .35 * fist, x, grip),
            s * mix(mix(-.11 + .17 * swing, .35, fist), y, grip),
            s * mix(-.18 - .35 * fist + .36 * loosen, z, grip));
          b[`thb2${c}`].rotation.set(.12 * fist * (1 - grip), 0, s * mix(-.16 - .42 * fist, z2, grip));
          b[`thb3${c}`].rotation.set(0, 0, s * mix(-.22 - .55 * fist, z3, grip));
          return;
        }
        // The fingers trail the arm, and the little finger curls deepest.
        const at = GRIP.bend[f], k = i - 1, release = seated ? 0 : loosen;
        const q1 = mix(mix((seated ? .46 : .27) + .068 * k - release, .76, fist), at[0], grip) + w;
        const q2 = mix(mix((seated ? .60 : .38) + .085 * k - .9 * release, 1.04, fist), at[1], grip) + w;
        const q3 = mix(mix((seated ? .28 : .21) + .037 * k - .45 * release, .48, fist), at[2], grip);
        const fan = (1.25 - k) * (.026 + .018 * swing);
        b[`${f}1${c}`].rotation.set(mix(fan, at[3], grip), s * .017 * (1 - grip) * (k - 1), s * -q1);
        b[`${f}2${c}`].rotation.set(0, 0, s * -q2);
        b[`${f}3${c}`].rotation.set(0, 0, s * -q3);
      });
    }
  }

  private look(p: PersonPose, dt: number, t: number) {
    const idle = (1 - this.gaitK) * (p.mode === "idle" ? 1 : p.mode === "drive" ? 0.35 : 0.5);
    // A glance about now and then when nothing is asked of him.
    const free = abs(p.look.yaw) < 0.05 ? 1 : 0.25, yaw = clamp(p.look.yaw, -1.35, 1.35) + clamp(wander(t * 0.33, 6) * 1.5, -0.55, 0.55) ** 3 * 2.4 * idle * free - p.steer * (p.mode === "drive" ? 0.12 : 0), pitch = clamp(p.look.pitch, -0.8, 0.7) + wander(t * 0.4, 2) * 0.04 * idle - (p.mode === "drive" ? 0.02 : 0);
    const r = 1 - exp(-dt * 6.5);
    this.headYaw += (clamp(yaw, -1.15, 1.15) - this.headYaw) * r;
    this.headPitch += (pitch * 0.85 - this.headPitch) * r;
    // Eyes get there first, hold, and jump: 2–4 times a second they pick another point close by.
    if (t > this.saccade.at) {
      this.saccade.at = t + 0.35 + Math.random() * 1.9;
      const far = Math.random() < 0.25 ? 0.2 : 0.055;
      this.saccade.yaw = (Math.random() - 0.5) * far;
      this.saccade.pitch = (Math.random() - 0.5) * far * 0.5;
    }
    const e = 1 - exp(-dt * 45), gy = clamp(yaw - this.headYaw + this.saccade.yaw, -0.5, 0.5), gp = clamp(pitch - this.headPitch + this.saccade.pitch, -0.35, 0.3);
    const jump = abs(gy - this.eyeYaw);
    this.eyeYaw += (gy - this.eyeYaw) * e;
    this.eyePitch += (gp - this.eyePitch) * e;
    if (this.blinkT < 0 && (t > this.blinkAt || (jump > 0.3 && Math.random() < 0.1))) this.blinkT = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      // 70 ms down, 40 ms shut, 150 ms up.
      const x = this.blinkT;
      this.blink = x < 0.07 ? smooth(0, 0.07, x) : x < 0.11 ? 1 : 1 - smooth(0.11, 0.26, x);
      if (x > 0.26) (this.blinkT = -1), (this.blink = 0), (this.blinkAt = t + 1.8 + Math.random() * 4.2);
    }
  }

  private finish(dt: number) {
    const b = this.bones;
    // Head: level and on its target whatever the trunk does; the neck takes 45 %.
    Q1.setFromEuler(b.pelvis.rotation).multiply(Q2.setFromEuler(b.spine.rotation)).multiply(Q3.setFromEuler(b.chest.rotation));
    const step = (this.mode === "walk" || this.mode === "run") ? this.gaitK : 0;
    // Keep the gaze ahead, with a few degrees of follow-through at each contact.
    const nod = step * (.33*this.take[5] + .009*sin(this.phase*2-.54));
    const headSway = step * .016 * sin(this.phase - .45);
    Q4.setFromEuler(E1.set(this.headPitch + nod, this.headYaw, this.bank * -0.2 + this.weight * 0.02 * (1 - this.gaitK) + headSway, "YXZ"));
    Q5.copy(Q1).invert().multiply(Q4); // head relative to the chest
    b.neck.quaternion.identity().slerp(Q5, 0.45);
    b.head.quaternion.copy(b.neck.quaternion).invert().multiply(Q5);
    b.jaw.rotation.set(this.expression.z * .019 * (1 + .5 * sin(this.time * 3.1)), 0, 0);
    for (const c of ["L", "R"] as const) b[`eye${c}`].rotation.set(this.eyePitch, this.eyeYaw + (c === "L" ? -0.012 : 0.012), 0, "YXZ");

    if (this.mix < 1) {
      this.mix = min(1, this.mix + dt / 0.32);
      const k = this.mix * this.mix * (3 - 2 * this.mix);
      this.list.forEach((o, i) => o.quaternion.copy(Q1.copy(this.from[i]).slerp(o.quaternion, k)));
      b.pelvis.position.lerpVectors(this.fromAt, b.pelvis.position, k);
    }
    // Helpers that follow: half bends, arm roll left at the shoulder, half the wrist's roll in the forearm.
    for (const s of [-1, 1] as const) {
      const c = s < 0 ? "L" : "R", el = b[`elbow${c}`], kn = b[`knee${c}`], sh = b[`shoulder${c}`], wr = b[`wrist${c}`];
      b[`elbowHalf${c}`].quaternion.identity().slerp(el.quaternion, 0.5);
      b[`kneeHalf${c}`].quaternion.identity().slerp(kn.quaternion, 0.5);
      twistY(sh.quaternion, Q1);
      b[`armTop${c}`].quaternion.copy(sh.quaternion).multiply(Q2.identity().slerp(Q1.invert(), 0.75));
      twistY(wr.quaternion, Q1);
      b[`foreTwist${c}`].quaternion.identity().slerp(Q1, 0.55);
      const out = s < 0 ? this.flexL : this.flexR, hip = b[`hip${c}`];
      const bend = (o: Object3D) => 2 * acos(min(1, abs(o.quaternion.w)));
      const hipBend = 2 * Math.atan2(hip.quaternion.x, hip.quaternion.w), reach = 2 * Math.atan2(sh.quaternion.x, sh.quaternion.w);
      // From the standing drape's angles to the sitting one's (POSES in scripts/person/cloth.mjs).
      out.set(clamp((bend(el) - 0.3) / 0.95, 0, 1.1), clamp((bend(kn) - 0.05) / 1.3, 0, 1.1), clamp((hipBend - 0.03) / 1.27, 0, 1.05), clamp((reach - 0.05) / 0.7, 0, 1));
    }
  }
}

// ---------------------------------------------------------------------- scratch and small maths
const V1 = new Vector3(), V2 = new Vector3(), V3 = new Vector3(), V4 = new Vector3(), A = new Vector3(), U = new Vector3(), IN = new Vector3(), T = new Vector3(), F = new Vector3(), X = new Vector3(), Y = new Vector3(), Z = new Vector3(), POLE = new Vector3(), LY = new Vector3(), LX = new Vector3(), LZ = new Vector3();
const Q1 = new Quaternion(), Q2 = new Quaternion(), Q3 = new Quaternion(), Q4 = new Quaternion(), Q5 = new Quaternion(), QA = new Quaternion();
const E1 = new Euler(), MM = new Matrix4(), ML = new Matrix4(), XAXIS = new Vector3(1, 0, 0);
const wrap = (a: number) => a - Math.round(a / (2 * PI)) * 2 * PI;
const home = (f: Foot, out: Vector3) => out.set(f.s * 0.115, 0, f.s * 0.012);
const rootYaw = (o: Object3D) => Math.atan2(2 * (o.quaternion.w * o.quaternion.y + o.quaternion.x * o.quaternion.z), 1 - 2 * (o.quaternion.y ** 2 + o.quaternion.x ** 2));
/** The part of a rotation about the limb's own axis. */
const twistY = (q: Quaternion, out: Quaternion) => {
  const l = Math.hypot(q.y, q.w) || 1;
  return out.set(0, q.y / l, 0, q.w / l);
};
/**
 * Two-bone limb hanging down −y from `from`, its end at `to`, the middle joint pushed towards `pole`.
 * dir +1: a leg (joint goes to −z side = the pole is "forward"); −1: an arm (the elbow goes to the pole behind it).
 * Writes the upper bone's rotation and returns the middle joint's bend.
 */
function limb(from: Vector3, to: Vector3, pole: Vector3, l1: number, l2: number, dir: 1 | -1, out: Quaternion): number {
  LY.subVectors(from, to);
  const d = clamp(LY.length(), abs(l1 - l2) + 0.02, (l1 + l2) * 0.9996);
  LY.normalize();
  LZ.copy(pole).multiplyScalar(-dir);
  LX.crossVectors(LY, LZ).normalize();
  LZ.crossVectors(LX, LY);
  out.setFromRotationMatrix(ML.makeBasis(LX, LY, LZ));
  const a = acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), k = PI - acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
  out.multiply(QA.setFromAxisAngle(XAXIS, dir * a));
  return k;
}
/** Shoulder joint in the root's frame from the trunk's current rotations. */
function chain(b: Record<string, Group>, c: Side, out: Vector3) {
  out.copy(b[`shoulder${c}`].position);
  for (const o of [b[`clav${c}`], b.chest, b.spine, b.pelvis]) out.applyQuaternion(o.quaternion).add(o.position);
  return out;
}
