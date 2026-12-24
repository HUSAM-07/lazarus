// A flight boot (right), millimetres: x out from the ankle's plane, y up from the ground, z forward.
import { abs, clamp, cone, ell, exp, max, min, smooth, sub, tube, uni, both } from "./sdf.mjs";
/** Outline of the sole seen from above. */
const plan = (x, z) => {
  const c = (cx, cz, dx, dz, r0, r1) => { const px = x - cx, pz = z - cz, t = clamp((px * dx + pz * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(px - dx * t, pz - dz * t) - (r0 + (r1 - r0) * t); };
  return uni(c(-2, -30, 2, 70, 37.5, 35), c(1, 85, -1, 76, 42, 40.5), 26);
};
export function upper(x, y, z) {
  let d = both(cone(x, y, z, 0, 230, 0, 0, 120, 0, 53, 48), y - 215, 3);
  d = uni(d, ell(x, y, z, -1, 58, -22, 36, 60, 46), 26);
  d = uni(d, cone(x, y, z, 0, 108, 12, 2, 50, 104, 43, 34), 30);
  d = uni(d, ell(x, y, z, 1, 38, 128, 42, 31, 68), 24);
  d = uni(d, ell(x, y, z, 0, 44, 48, 35, 32, 72), 18);
  d = uni(d, ell(x, y, z, 0, 40, 158, 38.5, 27.5, 41), 12); // toe cap
  d = max(d, plan(x, z) - 1.0 - 6 * smooth(70, 40, y) * 0 - 60 * smooth(60, 110, y));
  // Crease where the toes bend, ankle folds.
  for (const [zc, a] of [[92, 1.5], [104, 1.1], [80, 0.9]]) d += a * exp(-(((z - zc + (y - 50) * 0.55 + 3 * Math.sin(x * 0.07 + zc)) / 3.2) ** 2)) * smooth(52, 64, y) * smooth(-46, -20, -abs(x));
  d += 1.4 * exp(-(((y - 112 + z * 0.22) / 4.5) ** 2)) * smooth(28, 0, z) + 1.0 * exp(-(((y - 96 + z * 0.2) / 3.6) ** 2)) * smooth(20, -10, z);
  // Toe-cap seam, heel counter seam, facing beside the laces.
  const cap = z - 126 + abs(x) * 0.28 + (y - 40) * 0.1;
  d += 0.9 * exp(-((cap / 1.1) ** 2)) - 0.7 * smooth(0, 1.4, cap);
  d -= 0.8 * smooth(1, -1, z + 22 + (y - 40) * 0.25) * smooth(104, 100, y);
  const lace = abs(x) - 15.5 - 5 * smooth(120, 60, z);
  d -= 1.4 * smooth(0, 1.6, lace) * smooth(-1, 1, z + 4 - (y - 60) * 0.02) * smooth(100, 92, z + (70 - y) * 0.1) * smooth(44, 58, y);
  return d;
}
export function sole(x, y, z) {
  const p = plan(x, z);
  const rise = 7 * smooth(150, 205, z) + 1.5 * smooth(-50, -75, z); // toe spring
  let d = both(p - 2.4 + 1.2 * exp(-(((y - rise - 17) / 1.6) ** 2)), max(y - rise - 25.5, rise * 0.9 - y), 2);
  d = sub(d, max(abs(z - 26) - 13, y - 9), 2); // under the arch
  const gr = max(abs((((z + 200) % 14) + 14) % 14 - 7) - 2.1, y - rise - 7.5, 20 - abs(x) );
  return sub(d, gr, 0.6);
}
/** The laces, laid over the instep: found by dropping them on the leather. */
const down = (x, y, z, dy, dz) => { for (let i = 0; i < 60; i++) { const d = upper(x, y, z); if (d < 1.7) break; y += dy * d * 0.7; z += dz * d * 0.7; } return [x, y, z, 1.75]; };
const rows = [0, 1, 2, 3, 4, 5, 6].map((i) => { const t = i / 6; return [70 - 62 * t, 60 + 100 * t + 8 * t * t]; });
const LACES = [];
rows.forEach(([z, y], i) => {
  const w = 21, at = (x, k = 0) => { const n = [0.75, 0.66]; const zz = z + k * (i + 1 < 7 ? (rows[Math.min(6, i + 1)][0] - z) : 0), yy = y + k * (i + 1 < 7 ? rows[Math.min(6, i + 1)][1] - y : 0); return down(x, yy + 60 * n[0], zz + 60 * n[1], -n[0], -n[1]); };
  LACES.push(tube([at(-w), at(-10, 0.02), at(0, 0.04), at(10, 0.02), at(w)], 6));
  if (i < 6) for (const s of [-1, 1]) LACES.push(tube([at(-w * s), at(-10 * s, 0.25), at(0, 0.52), at(10 * s, 0.77), at(w * s, 0.98)].map((p, k) => (s > 0 && k === 2 ? [p[0], p[1] + 1.6, p[2] + 1.4, p[3]] : p)), 6));
});
export const laces = (x, y, z) => { if (abs(x) > 40 || z < -5 || y < 40) return 20; let d = 1e9; for (const t of LACES) d = min(d, t(x, y, z)); return d; };
export const eyelets = rows.flatMap(([z, y]) => [-1, 1].map((s) => { const p = down(s * 21.5, y + 45, z + 40, -0.75, -0.66); return [p[0], p[1] - 0.6, p[2] - 0.6]; }));
export const boot = (x, y, z) => min(upper(x, y, z), sole(x, y, z), laces(x, y, z));
export function bootPart(x, y, z) { const a = upper(x, y, z), b = sole(x, y, z), c = laces(x, y, z); return c < a && c < b ? "lace" : b < a ? "sole" : "leather"; }
