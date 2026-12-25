import { HANGAR } from "../layout";
import { Y } from "../airport/plan";

/** At full governor speed the flight model, blade animation and audio use the same shaft speed (rad/s). */
export const NOMINAL_OMEGA = 29.6, MAIN_BLADE_COUNT = 4;

/** The Black Hawk transport stands on two side wheels and a tailwheel. Its local origin is on the tyre-contact plane, nose towards -Z. */
export const HELICOPTER_DIMENSIONS = {
  radius: 8.05, hubHeight: 3.92, tail: 10.25, nose: 4.05, halfWidth: 1.37, wheelTrack: 1.71,
  mainWheelZ: -1.18, tailWheelZ: 6.65, mainHubZ: -.36,
  tailHubX: .39, tailHubY: 4.12, tailHubZ: 8.83, tailRotorRadius: 1.42, tailRotorTilt: -.29,
} as const;

/** Just off the yellow tow line. The east door is 60 m wide and has 15 m overhead clearance. */
export const HELICOPTER_SITE = {
  x: 6790, y: Y, z: 2436, heading: Math.PI / 2, apronX: 6826, apronZ: 2436,
} as const;

export function rotorClearOfHangar(p: {x: number; y: number; z: number}): boolean {
  if (p.y > Y + HANGAR.height + 2) return true;
  const dx = Math.max(0, Math.abs(p.x - HANGAR.x) - HANGAR.hx - 3.1);
  const dz = Math.max(0, Math.abs(p.z - HANGAR.z) - HANGAR.hz - 1.2);
  return Math.hypot(dx, dz) > HELICOPTER_DIMENSIONS.radius + 1;
}
