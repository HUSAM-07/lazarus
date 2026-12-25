import { HANGAR } from "../layout";
import { Y } from "../airport/plan";

/** The H4 stands on three wheels. Its local origin is on the tyre-contact plane, nose towards -Z. */
export const HELICOPTER_DIMENSIONS = {
  radius: 6.25, hubHeight: 3.65, tail: 7.35, nose: 3.35, halfWidth: 1.18, wheelTrack: 1.32,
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
