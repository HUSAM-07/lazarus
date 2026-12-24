import type { Vector3 } from "three";
import type { Input } from "../../engine/input";
import { clamp } from "./air";
import { wrap } from "./guidance";

/** Straight up and down have no heading: the aim stops 8° short of both. */
const STEEPEST = 1.43;
/** Arrow keys: a tap is a degree or so, a hold winds up to this (rad/s) in 0.7 s. */
const NUDGE = 0.75;

/**
 * Where the pilot is pointing: a direction in the world, not a stick. It stays
 * exactly where the hand leaves it. The camera looks along it, and the flight
 * computer brings the flight path onto it (as War Thunder's "instructor" and
 * the MouseFlight project do: the mouse aims, the aeroplane follows).
 */
export class Aim {
  /** Compass bearing (rad, 0 = north, + = east) and elevation (rad). */
  yaw = 0;
  pitch = 0;
  /** Seconds since a hand last moved it. */
  idle = 9;
  /** Counts jumps to another place: the camera cuts instead of gliding there. */
  cuts = 0;
  private held = 0;

  set(yaw: number, pitch: number) {
    this.yaw = wrap(yaw);
    this.pitch = clamp(pitch, -STEEPEST, STEEPEST);
  }

  /** Mouse travel is an angle, one to one. Returns true when the hand moved it. */
  hand(dt: number, input: Input, mouse: boolean): boolean {
    const x = (input.down("ArrowRight") ? 1 : 0) - (input.down("ArrowLeft") ? 1 : 0), y = (input.down("ArrowUp") ? 1 : 0) - (input.down("ArrowDown") ? 1 : 0);
    this.held = x || y ? this.held + dt : 0;
    const k = NUDGE * dt * clamp(0.12 + this.held / 0.8, 0, 1);
    const dx = (mouse ? input.look.x : 0) + x * k, dy = (mouse ? -input.look.y : 0) + y * k;
    this.idle += dt;
    if (dx === 0 && dy === 0) return false;
    this.idle = 0;
    this.set(this.yaw + dx, this.pitch + dy);
    return true;
  }

  /** The computer moves it (entry, autopilot): glides there, so the camera never jumps when a hand takes over. */
  carry(yaw: number, pitch: number, dt: number, rate = 1.2) {
    const k = 1 - Math.exp(-dt * rate);
    this.set(this.yaw + wrap(yaw - this.yaw) * k, this.pitch + (pitch - this.pitch) * k);
  }

  direction(out: Vector3) {
    const c = Math.cos(this.pitch);
    return out.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c);
  }
}
