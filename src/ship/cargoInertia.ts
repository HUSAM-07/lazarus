import type { Vector3 } from "three";
import { SHIP } from "../config";
import { SPEC } from "../earth/car/spec";

// Stowed car centre relative to the ship's dry centre of mass (metres).
export const BAY_Z = -10.8, BAY_FLOOR = -4.68;
/** Diagonal moments about the combined centre in hull axes. The parallel-axis term uses hull–payload reduced mass. */
export function loadedInertia(massKg: number, out: Vector3) {
  const kg = Math.max(0, massKg), fraction = kg / SPEC.mass;
  const offsetKg = kg * SHIP.mass / (SHIP.mass + kg), y = BAY_FLOOR + SPEC.cgY;
  return out.set(1.5e7 + fraction*SPEC.inertia[0] + offsetKg*(y*y+BAY_Z*BAY_Z),
    2.9e7 + fraction*SPEC.inertia[1] + offsetKg*BAY_Z*BAY_Z,
    1.5e7 + fraction*SPEC.inertia[2] + offsetKg*y*y);
}
