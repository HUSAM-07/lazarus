import type { Quaternion, Vector3 } from "three";
import type { Input } from "../engine/input";

/**
 * What the game loop needs from "the thing the player flies". Two physics
 * models implement it: the arcade `FlightModel` (Lazarus, combat missions) and
 * the Newtonian `RcsFlight` (the Ranger, docking and landing). The camera,
 * HUD and collision code only talk to this interface, so swapping vehicles is
 * a matter of swapping one object.
 */
export interface Craft {
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  readonly velocity: Vector3;
  /** Local angular velocity: x = pitch, y = yaw, z = roll (rad/s). */
  readonly angular: Vector3;
  /** 0..1, drives exhaust glow and engine sound. */
  throttle: number;
  boosting: boolean;
  fwdInput: number;
  strafeInput: number;
  liftInput: number;
  speedScale: number;
  readonly speed: number;
  /** Collision sphere radius (m). */
  readonly radius: number;
  forward(out?: Vector3): Vector3;
  reset(position: Vector3, lookAt: Vector3, velocity?: Vector3): void;
  update(dt: number, input: Input): void;
  /** Push out of a sphere and bounce; returns the impact speed (m/s). */
  resolveSphere(center: Vector3, radius: number): number;
}
