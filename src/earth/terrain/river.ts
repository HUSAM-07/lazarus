import { RIVER } from "../layout";

/**
 * The mountain river's water surface (m above the sea) at each point of `RIVER`: level with the Hudson where it
 * joins it, then climbing to the head of its valley. THE RULE: at the centre line's nearest point the water stands at
 * `riverLevel(x, z)`; the ground is lower than that where riverDistance < 0 (a bed 1.5–7 m down) and higher
 * everywhere else within reach (banks +1 m by 8 m out). So the water agent can draw a ribbon a little wider
 * than the river at riverLevel and let the banks trim it.
 */
export const RIVER_LEVEL: readonly number[] = RIVER.map((p) => p.y);

/** Height of the river's surface at the point of the river nearest to (x, z). */
export function riverLevel(x: number, z: number): number {
  let best = Infinity, level = 0;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const a = RIVER[i], b = RIVER[i + 1], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - (a.w + (b.w - a.w) * t);
    if (d < best) {
      best = d;
      level = a.y + (b.y - a.y) * t;
    }
  }
  return level;
}
