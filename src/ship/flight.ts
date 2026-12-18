import { Quaternion, Vector3 } from "three";
import { SHIP } from "../config";
import type { Input } from "../engine/input";
import type { Craft } from "./craft";

/**
 * Arcade-Newtonian flight model.
 *
 * Real space has no friction: thrust once and you drift forever. That's
 * realistic but hard to steer around rocks, so we add "flight assist" — a
 * damping force that bleeds off velocity, like the auto-stabilisers in Elite
 * or Star Citizen. Hold Shift to boost; the ship still carries momentum, so
 * you can feel its mass when you turn.
 *
 * Rotations use quaternions, never Euler angles. Euler angles suffer gimbal
 * lock (pitch 90° and yaw/roll become the same axis); quaternions don't, which
 * matters in space where there's no "up".
 */
export class FlightModel implements Craft {
  readonly position = SHIP.spawn.clone();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  /** Local angular velocity: x = pitch, y = yaw, z = roll (rad/s). */
  readonly angular = new Vector3();
  throttle = 0;
  boosting = false;
  /** Raw control inputs this frame (-1..1), read by the cosmetic tilt + engine gimbal. */
  fwdInput = 0;
  strafeInput = 0;
  liftInput = 0;
  /** Cruise configuration (wings folded) streamlines the boost: ×1.0–1.25. */
  speedScale = 1;
  readonly radius = SHIP.radius;

  private tmpQ = new Quaternion();
  private tmpV = new Vector3();
  private axis = new Vector3();

  constructor() {
    // Face the moon (at the origin) on spawn.
    const forward = this.position.clone().negate().normalize();
    this.quaternion.setFromUnitVectors(new Vector3(0, 0, -1), forward);
  }

  /** Put the ship at `position`, pointing at `lookAt`, at rest. */
  reset(position: Vector3, lookAt: Vector3, velocity?: Vector3) {
    this.position.copy(position);
    this.quaternion.setFromUnitVectors(this.tmpV.set(0, 0, -1), this.axis.subVectors(lookAt, position).normalize());
    if (velocity) this.velocity.copy(velocity);
    else this.velocity.set(0, 0, 0);
    this.angular.set(0, 0, 0);
    this.throttle = 0;
    this.boosting = false;
  }

  get speed() {
    return this.velocity.length();
  }

  forward(out = new Vector3()) {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  update(dt: number, input: Input) {
    // --- Rotation: stick/keys → target rates → smoothly approach them.
    const dz = (v: number) => (Math.abs(v) < 0.05 ? 0 : (v - Math.sign(v) * 0.05) / 0.95);
    let pitch = -dz(input.stick.y);
    let yaw = -dz(input.stick.x);
    if (input.down("ArrowUp")) pitch += 1;
    if (input.down("ArrowDown")) pitch -= 1;
    if (input.down("ArrowLeft")) yaw += 1;
    if (input.down("ArrowRight")) yaw -= 1;
    let roll = 0;
    if (input.down("KeyQ")) roll += 1;
    if (input.down("KeyE")) roll -= 1;

    const target = this.tmpV.set(
      Math.max(-1, Math.min(1, pitch)) * SHIP.pitchRate,
      Math.max(-1, Math.min(1, yaw)) * SHIP.yawRate,
      roll * SHIP.rollRate,
    );
    // Exponential smoothing: frame-rate independent "lerp towards".
    this.angular.lerp(target, 1 - Math.exp(-SHIP.angularResponse * dt));

    // Integrate rotation in the ship's *local* frame (post-multiply).
    const angle = this.angular.length() * dt;
    if (angle > 1e-6) {
      this.axis.copy(this.angular).normalize();
      this.tmpQ.setFromAxisAngle(this.axis, angle);
      this.quaternion.multiply(this.tmpQ).normalize();
    }

    // --- Translation
    this.boosting = input.down("ShiftLeft", "ShiftRight");
    const fwdInput = (input.down("KeyW") ? 1 : 0) - (input.down("KeyS") ? 1 : 0);
    const strafe = (input.down("KeyD") ? 1 : 0) - (input.down("KeyA") ? 1 : 0);
    const lift = (input.down("Space", "KeyR") ? 1 : 0) - (input.down("KeyC", "KeyF", "ControlLeft") ? 1 : 0);
    this.fwdInput = fwdInput;
    this.strafeInput = strafe;
    this.liftInput = lift;

    // Throttle eases in/out so the engine glow & sound ramp up nicely.
    const throttleTarget = Math.max(0, fwdInput) * (this.boosting ? 1 : 0.7);
    this.throttle += (throttleTarget - this.throttle) * (1 - Math.exp(-3 * dt));

    const accel = this.tmpV.set(
      strafe * SHIP.strafeThrust,
      lift * SHIP.strafeThrust,
      -fwdInput * SHIP.thrust * (fwdInput > 0 && this.boosting ? SHIP.boostMultiplier : 1),
    ).applyQuaternion(this.quaternion);
    this.velocity.addScaledVector(accel, dt);

    // Flight assist damping (stronger when you let go of everything = auto-brake).
    const idle = fwdInput === 0 && strafe === 0 && lift === 0;
    const damping = SHIP.linearDamping * (idle ? 1.3 : this.boosting ? 0.25 : 1);
    this.velocity.multiplyScalar(Math.exp(-damping * dt));

    const max = (this.boosting ? SHIP.maxBoostSpeed : SHIP.maxSpeed) * this.speedScale;
    // Soft speed cap: ease back down instead of a hard clamp when boost ends.
    const sp = this.velocity.length();
    if (sp > max) this.velocity.multiplyScalar(Math.max(max / sp, Math.exp(-1.5 * dt)));

    this.position.addScaledVector(this.velocity, dt);
  }

  /** Push the ship out of a sphere and bounce. Returns impact speed. */
  resolveSphere(center: Vector3, radius: number): number {
    const n = this.tmpV.subVectors(this.position, center);
    const dist = n.length();
    const minDist = radius + SHIP.radius;
    if (dist >= minDist || dist === 0) return 0;
    n.divideScalar(dist);
    this.position.addScaledVector(n, minDist - dist);
    const vn = this.velocity.dot(n);
    if (vn >= 0) return 0;
    this.velocity.addScaledVector(n, -vn * 1.5); // 0.5 restitution
    this.velocity.multiplyScalar(0.85); // scrape friction
    return -vn;
  }
}
