import type { SolidBox, Solids } from "../types";
import type { Mover, Traffic } from "./physics";
import { SPEC } from "./spec";

const HX = SPEC.length / 2 + 0.3, HZ = SPEC.width / 2 + 0.25, REACH = Math.hypot(HX, HZ);
const boxes: SolidBox[] = [], movers: Mover[] = [];

/** Do the car, standing at (x, z) with its nose along (dx, dz), and an upright box overlap? Four axes: two of each. */
function touches(x: number, z: number, dx: number, dz: number, b: { x: number; z: number; hx: number; hz: number; angle: number }) {
  const c = Math.cos(b.angle), s = -Math.sin(b.angle), ex = b.x - x, ez = b.z - z, cc = Math.abs(dx * c + dz * s), ss = Math.abs(dx * s - dz * c);
  return (
    Math.abs(ex * dx + ez * dz) < HX + b.hx * cc + b.hz * ss && Math.abs(ez * dx - ex * dz) < HZ + b.hx * ss + b.hz * cc &&
    Math.abs(ex * c + ez * s) < b.hx + HX * cc + HZ * ss && Math.abs(ez * c - ex * s) < b.hz + HX * ss + HZ * cc
  );
}

/** Is there room for the car on the road at height y? Kerbs and floors (under 0.3 m) don't count, nor what passes overhead. */
export function roomFor(x: number, z: number, y: number, dx: number, dz: number, solids: Solids, traffic: Traffic | null): boolean {
  for (let i = solids.query(x, z, REACH, boxes) - 1; i >= 0; i--) if (boxes[i].y1 > y + 0.3 && boxes[i].y0 < y + SPEC.height && touches(x, z, dx, dz, boxes[i])) return false;
  // Traffic has not seen the car yet: as if it stood a metre further back, for whoever is coming up behind.
  for (let i = (traffic?.near(x, z, REACH + 2, movers) ?? 0) - 1; i >= 0; i--) if (Math.abs(movers[i].y - y) < 3 && touches(x - dx, z - dz, dx, dz, movers[i])) return false;
  return true;
}
