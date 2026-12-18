import { Euler, Quaternion, Vector3 } from "three";
import type { FlightModel } from "./flight";

/**
 * Cosmetic "body language" for the ship. Physics decides where the ship goes;
 * this decides how it *leans* while getting there:
 *
 *  - Bank (roll) into yaw turns and sideways strafes, like an aircraft
 *  - Nose lifts when climbing, dips when braking, rises slightly under boost
 *  - A small yaw "crab" into strafes
 *
 * Each axis is a damped spring (Hooke's law + friction). Slightly
 * under-damped springs overshoot a little and settle, which reads as mass and
 * inertia far better than a plain lerp. It never feeds back into the physics,
 * so the flight model stays predictable.
 */
class Spring {
  value = 0;
  velocity = 0;
  constructor(
    private stiffness: number,
    private damping: number,
  ) {}
  step(target: number, dt: number) {
    // Semi-implicit Euler integration: update velocity first, then position.
    const force = this.stiffness * (target - this.value) - this.damping * this.velocity;
    this.velocity += force * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
}

export class ShipTilt {
  // stiffness k, damping c. Critical damping is c = 2√k; we stay a bit below.
  private roll = new Spring(22, 6.5);
  private pitch = new Spring(26, 7.5);
  private yaw = new Spring(26, 8);
  private euler = new Euler(0, 0, 0, "YXZ");
  private tiltQ = new Quaternion();
  private prevVel = new Vector3();
  private localAccel = new Vector3();
  private invQ = new Quaternion();

  /** Returns the ship's visual orientation = physics orientation × tilt. */
  update(dt: number, flight: FlightModel, out: Quaternion): Quaternion {
    if (dt <= 0) return out.copy(flight.quaternion).multiply(this.tiltQ);

    // Acceleration in the ship's own frame (x = right, y = up, z = back).
    this.localAccel
      .subVectors(flight.velocity, this.prevVel)
      .divideScalar(dt)
      .applyQuaternion(this.invQ.copy(flight.quaternion).invert());
    this.prevVel.copy(flight.velocity);
    const fwdAccel = Math.max(-1, Math.min(1, -this.localAccel.z / 250));

    // Turning right (negative yaw rate) → roll right (negative roll).
    const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    // Cap the lean at ~30° so the ship never looks like it's tumbling.
    const rollTarget = clamp(flight.angular.y * 0.55 - flight.strafeInput * 0.3 + flight.angular.z * 0.06, 0.52);
    const pitchTarget =
      flight.liftInput * 0.16 + // climb → nose up
      fwdAccel * 0.06 - // surge → nose up a touch, brake → nose dips
      flight.angular.x * 0.12; // lag behind pitch input a bit
    const yawTarget = -flight.strafeInput * 0.1 - flight.angular.y * 0.08;

    this.euler.set(
      this.pitch.step(pitchTarget, dt),
      this.yaw.step(yawTarget, dt),
      this.roll.step(rollTarget, dt),
    );
    this.tiltQ.setFromEuler(this.euler);
    return out.copy(flight.quaternion).multiply(this.tiltQ);
  }

  /** Current tilt amounts, used to swivel the engines. */
  get state() {
    return { roll: this.roll.value, pitch: this.pitch.value, yaw: this.yaw.value };
  }
}
