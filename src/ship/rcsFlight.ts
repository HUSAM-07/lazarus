import { Matrix4, Quaternion, Vector3 } from "three";
import type { Input } from "../engine/input";
import type { Craft } from "./craft";

/**
 * Newtonian 6-DOF flight for the Ranger — the docking/landing craft.
 *
 * Unlike the arcade model there is NO drag: a 0.3 m/s nudge drifts forever.
 * Everything you do is an acceleration from a thruster:
 *
 *  - RCS (reaction control system): small jets on every face. W/S/A/D/Space/C
 *    translate, the mouse and Q/E rotate. Each jet has a fixed thrust, so a
 *    longer press = more Δv. Strong ventral "hover" jets make powered landings
 *    possible against gravity.
 *  - Main engine: Shift + W, a big forward shove for crossing distance.
 *  - SAS (stability assist), T to toggle:
 *      RATE: the flight computer fires the rotation jets for you so the ship
 *            turns at the rate the stick asks for and stops when you let go.
 *            Roll is special: Q/E *dial in* a roll rate that the SAS then
 *            HOLDS — that's how you match a spinning station (Z zeroes it).
 *      FREE: no help. Inputs are raw angular accelerations; spins persist.
 *  - Precision (P): every thruster at 25 % for the last few metres.
 *  - Brake (hold B): the computer nulls your velocity relative to the
 *    current target (the station's port, or the ground).
 *
 * Fuel is a Δv budget: RCS and main engine each drain their own tank.
 */

export interface RcsSpec {
  radius: number;
  /** Translational RCS acceleration per local axis (m/s²): +x right, +y up, -y down, z fore/aft. */
  rcsLateral: number;
  rcsUp: number;
  rcsDown: number;
  rcsAxial: number;
  /** Main engine acceleration (m/s²). */
  main: number;
  /** Angular acceleration (rad/s²): pitch, yaw, roll. */
  angAccel: Vector3;
  /** Rate-mode stick authority (rad/s): pitch, yaw. */
  maxRate: Vector3;
  /** How fast Q/E change the held roll rate (rad/s per second). */
  rollDial: number;
  /** Seconds of continuous single-axis RCS / main burn in a full tank. */
  rcsBudget: number;
  mainBudget: number;
}

export const RANGER_SPEC: RcsSpec = {
  radius: 13,
  rcsLateral: 2.4,
  rcsUp: 5.6, // hover jets: ~2.3× lunar gravity in this world
  rcsDown: 2.4,
  rcsAxial: 3.0,
  main: 22,
  angAccel: new Vector3(1.1, 1.0, 1.5),
  maxRate: new Vector3(0.7, 0.6, 0),
  rollDial: 0.35,
  rcsBudget: 420,
  mainBudget: 90,
};

/**
 * The Lazarus on RCS: ~3× the Ranger's size, so gentler jets and slower
 * turns. Hover jets give 4.4 m/s² against the Moon's 1.62 (T/W ≈ 2.7, like
 * the Apollo LM's descent stage near empty); the main engine is the cruise drive.
 */
export const LAZARUS_SPEC: RcsSpec = {
  radius: 26,
  rcsLateral: 2.2,
  rcsUp: 4.4,
  rcsDown: 2.0,
  rcsAxial: 2.8,
  main: 28,
  angAccel: new Vector3(0.55, 0.5, 0.8),
  maxRate: new Vector3(0.4, 0.36, 0),
  rollDial: 0.3,
  rcsBudget: 700,
  mainBudget: 160,
};

export type SasMode = "rate" | "free";

const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));
const dz = (v: number) => (Math.abs(v) < 0.05 ? 0 : (v - Math.sign(v) * 0.05) / 0.95);

export class RcsFlight implements Craft {
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly angular = new Vector3();
  throttle = 0;
  boosting = false;
  fwdInput = 0;
  strafeInput = 0;
  liftInput = 0;
  speedScale = 1;

  sas: SasMode = "rate";
  precision = false;
  /** Roll rate the SAS holds in RATE mode (rad/s about local +Z). */
  rollHold = 0;
  /** Tank levels, 0..1. */
  rcsFuel = 1;
  mainFuel = 1;
  /** Docked: physics paused, the pose is driven by whatever we're latched to. */
  locked = false;
  braking = false;
  /**
   * Horizon hold (landing): in RATE mode, with the stick centred, the flight
   * computer pitches and rolls the hull level with the local horizon. On a
   * 1.2 km moon the vertical swings 48° per kilometre flown, so an
   * inertially-held attitude would tip you over by the time you arrive.
   */
  levelHold = false;
  /** The flight computer is firing the hover jets to hold height (RATE mode, gravity, no up/down input). */
  hovering = false;

  /** This frame's thruster commands, -1..1 per local axis — for jet FX, sound and the docked stack. */
  readonly rcsLinear = new Vector3();
  readonly rcsAngular = new Vector3();

  /** Optional gravity field (world accel at a point). */
  gravity: ((pos: Vector3, out: Vector3) => Vector3) | null = null;
  /** Optional reference velocity for the brake (station drift, or zero for the ground). */
  reference: ((out: Vector3) => Vector3) | null = null;
  /**
   * Which way is "up" for the hover and level holds (unit, world). Default: away from the
   * world origin (the Moon's centre). A drifting asteroid sets its own: the ground under you.
   */
  upAt: ((pos: Vector3, out: Vector3) => Vector3) | null = null;
  /**
   * Q/E dial a roll rate the SAS then holds (true: for matching a spinning station), or roll
   * only while held, like pitch and yaw (false: landing, where a held spin just tips you over).
   */
  rollDial = true;
  /**
   * Autopilot: when set, it flies instead of the pilot. `rate` is the body
   * rate wanted (rad/s: pitch, yaw, roll), held by the same rate loop the SAS
   * uses; `lin` is the translation command per body axis (-1..1, analog, so
   * the computer can feather the jets the way the pilot's keys can't).
   */
  auto: { lin: Vector3; rate: Vector3 } | null = null;
  /** The key that toggles fine control (null: something else owns it, e.g. the docking autopilot). */
  precisionKey: string | null = "KeyP";
  /**
   * Radar altitude (m above the ground under the feet), when a lander judge provides it. In fine
   * control it sets the sink rate C asks for: quick high up, a crawl over the last metres.
   */
  altitude: (() => number) | null = null;
  /** The sink rate (m/s) fine control is holding right now, for the HUD (0 when not descending). */
  sinkTarget = 0;

  private tmpV = new Vector3();
  private tmpV2 = new Vector3();
  private tmpQ = new Quaternion();
  private invQ = new Quaternion();
  private axis = new Vector3();
  private refV = new Vector3();

  /** Unit "up" for the holds (see `upAt`). */
  private upDir(out: Vector3) {
    return this.upAt ? this.upAt(this.position, out) : out.copy(this.position).normalize();
  }

  constructor(readonly spec: RcsSpec = RANGER_SPEC) {}

  get radius() {
    return this.spec.radius;
  }

  get speed() {
    return this.velocity.length();
  }

  forward(out = new Vector3()) {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  reset(position: Vector3, lookAt: Vector3, velocity?: Vector3) {
    this.position.copy(position);
    this.quaternion.setFromUnitVectors(this.tmpV.set(0, 0, -1), this.axis.subVectors(lookAt, position).normalize());
    if (velocity) this.velocity.copy(velocity);
    else this.velocity.set(0, 0, 0);
    this.angular.set(0, 0, 0);
    this.rollHold = 0;
    this.throttle = 0;
    this.boosting = false;
    this.rcsFuel = this.mainFuel = 1;
    this.locked = false;
    this.rcsLinear.set(0, 0, 0);
    this.rcsAngular.set(0, 0, 0);
  }

  /** Orient with the nose along `fwd` and the belly-up axis as close to `up` as possible. */
  setOrientation(fwd: Vector3, up: Vector3) {
    const z = this.tmpV.copy(fwd).normalize().negate();
    const x = this.tmpV2.crossVectors(up, z).normalize();
    const y = this.axis.crossVectors(z, x);
    this.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  }

  update(dt: number, input: Input) {
    const s = this.spec;
    const fine = this.precision ? 0.25 : 1;
    if (input.justPressed("KeyT")) this.sas = this.sas === "rate" ? "free" : "rate";
    if (this.precisionKey && input.justPressed(this.precisionKey)) this.precision = !this.precision;
    if (input.justPressed("KeyZ")) this.rollHold = 0;

    // ---------------------------------------------------------- rotation
    let pitch = -dz(input.stick.y);
    let yaw = -dz(input.stick.x);
    if (input.down("ArrowUp")) pitch += 1;
    if (input.down("ArrowDown")) pitch -= 1;
    if (input.down("ArrowLeft")) yaw += 1;
    if (input.down("ArrowRight")) yaw -= 1;
    pitch = clamp(pitch, 1);
    yaw = clamp(yaw, 1);
    const roll = (input.down("KeyQ") ? 1 : 0) - (input.down("KeyE") ? 1 : 0);
    const haveRcs = this.rcsFuel > 0;

    const cmd = this.rcsAngular; // -1..1 per axis = fraction of jet authority
    if (this.sas === "rate") {
      this.rollHold += roll * s.rollDial * fine * dt;
      // Rate controller: accelerate toward the target rate, saturating at the jets' authority.
      const k = 5;
      let pitchRate = pitch * s.maxRate.x * fine;
      if (!this.rollDial && roll === 0) this.rollHold = 0;
      if (!this.rollDial && roll !== 0) this.rollHold = roll * s.maxRate.x * 0.8 * fine;
      if (this.levelHold) {
        // Local vertical in the body frame: its z part is the pitch error, x the roll error.
        const upB = this.upDir(this.tmpV).applyQuaternion(this.invQ.copy(this.quaternion).invert());
        if (Math.abs(pitch) < 0.05) pitchRate = clamp(upB.z * 1.1, s.maxRate.x);
        if (roll === 0) this.rollHold = clamp(-upB.x * 1.1, 0.3);
      }
      cmd.set(
        clamp((pitchRate - this.angular.x) * k / s.angAccel.x, 1),
        clamp((yaw * s.maxRate.y * fine - this.angular.y) * k / s.angAccel.y, 1),
        clamp((this.rollHold - this.angular.z) * k / s.angAccel.z, 1),
      );
    } else {
      cmd.set(pitch * fine, yaw * fine, roll * fine);
      this.rollHold = this.angular.z; // so switching back to RATE holds the current spin
    }
    if (!haveRcs) cmd.set(0, 0, 0);

    // ---------------------------------------------------------- translation
    const fwd = (input.down("KeyW") ? 1 : 0) - (input.down("KeyS") ? 1 : 0);
    const strafe = (input.down("KeyD") ? 1 : 0) - (input.down("KeyA") ? 1 : 0);
    const lift = (input.down("Space", "KeyR") ? 1 : 0) - (input.down("KeyC", "KeyF", "ControlLeft") ? 1 : 0);
    this.fwdInput = fwd;
    this.strafeInput = strafe;
    this.liftInput = lift;
    const lin = this.rcsLinear.set(strafe, lift, -fwd).multiplyScalar(fine);

    // Brake: fire RCS against velocity relative to the reference frame, on axes you aren't flying.
    this.braking = input.down("KeyB") && !this.locked;
    // Fine control in gravity: with WASD released, the computer nulls drift over the ground, so
    // the ship hangs where you left it and every tap is a small, deliberate move.
    const holdDrift = this.precision && !!this.gravity && !this.locked;
    if (this.braking || holdDrift) {
      const ref = this.reference ? this.reference(this.tmpV2) : this.tmpV2.set(0, 0, 0);
      this.invQ.copy(this.quaternion).invert();
      const rel = this.tmpV.subVectors(this.velocity, ref).applyQuaternion(this.invQ);
      const want = (v: number, a: number) => clamp((-v * 2.5) / a, 1);
      if (strafe === 0) lin.x = want(rel.x, s.rcsLateral);
      if (lift === 0 && this.braking) lin.y = want(rel.y, rel.y > 0 ? s.rcsDown : s.rcsUp);
      if (fwd === 0) lin.z = want(rel.z, s.rcsAxial);
    }
    // Hover hold: in RATE mode, with gravity and no up/down command, the computer fires the hover
    // jets to cancel the weight and null the vertical speed, so a ship you leave alone floats.
    // (T for FREE mode gives you raw physics again; Space / C climb and descend.)
    this.hovering = false;
    this.sinkTarget = 0;
    if (this.gravity && (this.sas === "rate" || this.braking) && (lift === 0 || this.precision) && !this.locked) {
      const up = this.upDir(this.tmpV2);
      const refUp = this.reference ? this.reference(this.refV).dot(up) : 0;
      const g = this.gravity(this.position, this.tmpV).length();
      // Fine control: Space / C ask for a vertical speed, not a thrust. Down scales with height
      // (12 % of the radar altitude a second, 0.5–5 m/s), so holding C lands you softly.
      let vT = 0;
      if (this.precision && lift > 0) vT = 1.2;
      if (this.precision && lift < 0) vT = -Math.max(0.5, Math.min(5, (this.altitude?.() ?? 40) * 0.12));
      this.sinkTarget = -vT;
      const want = up.multiplyScalar(g + (vT - (this.velocity.dot(up) - refUp)) * 1.6); // world accel along the vertical
      want.applyQuaternion(this.invQ.copy(this.quaternion).invert()); // → body frame; the hover jets push +y
      lin.y = clamp(want.y / (want.y > 0 ? s.rcsUp : s.rcsDown), 1);
      this.hovering = true;
    }
    if (!haveRcs) lin.set(0, 0, 0);

    // The autopilot replaces everything above: rate loop on its rates, its jets as commanded.
    const auto = this.auto;
    if (auto && haveRcs) {
      const k = 5;
      cmd.set(
        clamp((auto.rate.x - this.angular.x) * k / s.angAccel.x, 1),
        clamp((auto.rate.y - this.angular.y) * k / s.angAccel.y, 1),
        clamp((auto.rate.z - this.angular.z) * k / s.angAccel.z, 1),
      );
      this.rollHold = auto.rate.z;
      lin.set(clamp(auto.lin.x, 1), clamp(auto.lin.y, 1), clamp(auto.lin.z, 1));
      this.braking = false;
    }

    const mainOn = !auto && input.down("ShiftLeft", "ShiftRight") && fwd > 0 && this.mainFuel > 0 && !this.locked;
    this.boosting = mainOn;
    this.throttle += ((mainOn ? 1 : lin.lengthSq() > 0 ? 0.12 : 0) - this.throttle) * (1 - Math.exp(-6 * dt));

    // ---------------------------------------------------------- fuel
    const rcsUse = Math.abs(lin.x) + Math.abs(lin.y) + Math.abs(lin.z) + 0.35 * (Math.abs(cmd.x) + Math.abs(cmd.y) + Math.abs(cmd.z));
    this.rcsFuel = Math.max(0, this.rcsFuel - (rcsUse * dt) / s.rcsBudget);
    if (mainOn) this.mainFuel = Math.max(0, this.mainFuel - dt / s.mainBudget);

    if (this.locked) return; // latched: the docking code owns our pose

    // ---------------------------------------------------------- integrate
    this.angular.x += cmd.x * s.angAccel.x * dt;
    this.angular.y += cmd.y * s.angAccel.y * dt;
    this.angular.z += cmd.z * s.angAccel.z * dt;
    const angle = this.angular.length() * dt;
    if (angle > 1e-7) {
      this.axis.copy(this.angular).normalize();
      this.tmpQ.setFromAxisAngle(this.axis, angle);
      this.quaternion.multiply(this.tmpQ).normalize();
    }

    const a = this.tmpV.set(
      lin.x * s.rcsLateral,
      lin.y * (lin.y > 0 ? s.rcsUp : s.rcsDown),
      lin.z * s.rcsAxial - (mainOn ? s.main : 0),
    ).applyQuaternion(this.quaternion);
    if (this.gravity) a.add(this.gravity(this.position, this.tmpV2));
    // Semi-implicit Euler: update velocity first, then position (stable for orbits/springs).
    this.velocity.addScaledVector(a, dt);
    this.position.addScaledVector(this.velocity, dt);
  }

  resolveSphere(center: Vector3, radius: number): number {
    const n = this.tmpV.subVectors(this.position, center);
    const dist = n.length();
    const minDist = radius + this.radius;
    if (dist >= minDist || dist === 0) return 0;
    n.divideScalar(dist);
    this.position.addScaledVector(n, minDist - dist);
    const vn = this.velocity.dot(n);
    if (vn >= 0) return 0;
    this.velocity.addScaledVector(n, -vn * 1.35);
    this.velocity.multiplyScalar(0.9);
    return -vn;
  }
}
