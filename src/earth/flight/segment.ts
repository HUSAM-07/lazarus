import type { Vector3 } from "three";
import type { SolidBox } from "../types";

/** Clip a finite segment, given its local start and displacement, to a centred box. */
export function localBoxFraction(x: number, y: number, z: number, dx: number, dy: number, dz: number, hx: number, hy: number, hz: number): number {
  let enter = 0, leave = 1;
  for (let axis = 0; axis < 3; axis++) {
    const origin = axis === 0 ? x : axis === 1 ? y : z;
    const delta = axis === 0 ? dx : axis === 1 ? dy : dz;
    const half = axis === 0 ? hx : axis === 1 ? hy : hz;
    if (Math.abs(delta) < 1e-9) {
      if (Math.abs(origin) > half) return Infinity;
      continue;
    }
    const a = (-half - origin) / delta, b = (half - origin) / delta;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    if (enter > leave) return Infinity;
  }
  return enter;
}

/** First fraction of the segment inside an upright rotated world box, or Infinity on a miss. */
export function boxFraction(from: Vector3, to: Vector3, box: SolidBox, margin = 0): number {
  const dx = to.x - from.x, dz = to.z - from.z, px = from.x - box.x, pz = from.z - box.z;
  const c = Math.cos(box.angle), s = Math.sin(box.angle);
  return localBoxFraction(
    px * c - pz * s, from.y - (box.y0 + box.y1) / 2, px * s + pz * c,
    dx * c - dz * s, to.y - from.y, dx * s + dz * c,
    box.hx + margin, (box.y1 - box.y0) / 2 + margin, box.hz + margin,
  );
}
