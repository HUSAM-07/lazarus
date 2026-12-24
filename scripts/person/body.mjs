// The body under the clothes: volumes hung on the bones (metres, zero pose), posed exactly. The cloth falls on it; nobody sees it.
import { BONES } from "../../src/person/rig.ts";
import { B } from "./skin.mjs";
import { clamp, min, sqrt, uni } from "./sdf.mjs";
const pos = (b) => BONES[B[b]].slice(2);
// kind 0: ellipsoid [cx cy cz rx ry rz]; 1: tapered capsule [a, b, ra, rb]. ease: how loose the suit is there (m).
const list = [];
const E = (bone, c, r, ease = 0.014) => list.push({ bone, kind: 0, c, r, ease });
const C = (bone, a, b, ra, rb, ease = 0.018) => list.push({ bone, kind: 1, a, b, ra, rb, ease });
E("chest", [0, 1.305, 0.004], [0.163, 0.2, 0.115], 0.022);
E("chest", [0, 1.40, 0.022], [0.15, 0.1, 0.092]);
E("spine", [0, 1.15, 0.0], [0.148, 0.15, 0.106], 0.02);
E("spine", [0, 1.1, -0.012], [0.14, 0.13, 0.104], 0.018);
E("pelvis", [0, 1.0, 0.004], [0.166, 0.12, 0.112], 0.012);
C("chest", [0, 1.52, 0.02], [0, 1.44, 0.024], 0.057, 0.075, 0.004);
for (const s of [-1, 1]) {
  const c = s < 0 ? "L" : "R", S = pos(`shoulder${c}`), H = pos(`hip${c}`);
  E("chest", [s * 0.07, 1.36, -0.062], [0.1, 0.075, 0.042], 0.02); // breast muscle
  E("chest", [s * 0.1, 1.31, 0.05], [0.075, 0.13, 0.06]); // back
  C(`clav${c}`, [s * 0.045, 1.487, 0.026], [s * 0.158, 1.44, 0.018], 0.038, 0.035, 0.006); // trapezius to shoulder
  E(`clav${c}`, [s * 0.172, 1.416, 0.012], [0.06, 0.056, 0.06], 0.008);
  C(`shoulder${c}`, [S[0], S[1] - 0.045, S[2]], [S[0], S[1] - 0.3, S[2]], 0.051, 0.042, 0.014);
  E(`shoulder${c}`, [S[0] + s * 0.004, S[1] - 0.14, S[2] - 0.012], [0.046, 0.085, 0.05], 0.014); // biceps
  C(`elbow${c}`, [S[0], S[1] - 0.3, S[2]], [S[0], S[1] - 0.54, S[2]], 0.043, 0.029, 0.014);
  E(`elbow${c}`, [S[0], S[1] - 0.365, S[2]], [0.045, 0.085, 0.048], 0.014);
  E("pelvis", [s * 0.078, 0.945, 0.058], [0.09, 0.09, 0.076], 0.01); // buttock
  C(`hip${c}`, [H[0] * 0.98, H[1] - 0.02, H[2]], [H[0], H[1] - 0.43, H[2]], 0.09, 0.058, 0.014);
  E(`hip${c}`, [H[0] + s * 0.004, H[1] - 0.2, H[2] - 0.018], [0.076, 0.17, 0.076], 0.014);
  C(`knee${c}`, [H[0], H[1] - 0.43, H[2]], [H[0], H[1] - 0.8, H[2]], 0.056, 0.04, 0.022);
  E(`knee${c}`, [H[0], H[1] - 0.56, H[2] + 0.022], [0.054, 0.12, 0.054], 0.016);
  // The boot's shaft, so the trouser leg hangs outside it.
  C(`ankle${c}`, [H[0], 0.2, 0.004], [H[0], 0.1, 0.0], 0.052, 0.054, 0.014);
  C(`ankle${c}`, [H[0], 0.085, -0.02], [H[0], 0.07, -0.14], 0.05, 0.038, 0.01);
}
export const PRIMS = list.map((p) => {
  const o = pos(p.bone), sub = (v) => v.map((x, i) => x - o[i]);
  return { ...p, b0: B[p.bone], ...(p.kind ? { a: sub(p.a), b: sub(p.b) } : { c: sub(p.c) }) };
});
/** A posed body: `dist(x, y, z)`, `suit(x, y, z)` (blended, with ease) and `push(p, i, gap)` for the cloth. */
export function posed(world) {
  const inv = world.map((m) => m.clone().invert().elements), fwd = world.map((m) => m.elements);
  const n = PRIMS.length, g = [0, 0, 0];
  // Distance to primitive k, gradient (world) in g.
  const one = (k, x, y, z, want) => {
    const p = PRIMS[k], e = inv[p.b0], lx = e[0] * x + e[4] * y + e[8] * z + e[12], ly = e[1] * x + e[5] * y + e[9] * z + e[13], lz = e[2] * x + e[6] * y + e[10] * z + e[14];
    let d, gx, gy, gz;
    if (p.kind) {
      const { a, b } = p, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], px = lx - a[0], py = ly - a[1], pz = lz - a[2], t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
      gx = px - dx * t; gy = py - dy * t; gz = pz - dz * t;
      const l = sqrt(gx * gx + gy * gy + gz * gz) || 1e-9;
      d = l - (p.ra + (p.rb - p.ra) * t); gx /= l; gy /= l; gz /= l;
    } else {
      const { c, r } = p, ax = (lx - c[0]) / r[0], ay = (ly - c[1]) / r[1], az = (lz - c[2]) / r[2], k0 = sqrt(ax * ax + ay * ay + az * az);
      gx = ax / r[0]; gy = ay / r[1]; gz = az / r[2];
      const k1 = sqrt(gx * gx + gy * gy + gz * gz) || 1e-9;
      d = (k0 * (k0 - 1)) / k1; gx /= k1; gy /= k1; gz /= k1;
    }
    if (want) { const f = fwd[p.b0]; g[0] = f[0] * gx + f[4] * gy + f[8] * gz; g[1] = f[1] * gx + f[5] * gy + f[9] * gz; g[2] = f[2] * gx + f[6] * gy + f[10] * gz; }
    return d;
  };
  return {
    g, one,
    dist(x, y, z, k = 0.02) { let d = 1e9; for (let i = 0; i < n; i++) d = uni(d, one(i, x, y, z, false), k); return d; },
    suit(x, y, z) {
      // Limbs join the trunk softly; the two legs and the arms stay apart from each other.
      const part = [1e9, 1e9, 1e9, 1e9, 1e9];
      for (let i = 0; i < n; i++) {
        const nm = PRIMS[i].bone, q = /shoulder|elbow/.test(nm) ? (nm.endsWith("L") ? 1 : 2) : /hip|knee|ankle/.test(nm) ? (nm.endsWith("L") ? 3 : 4) : 0;
        if (/ankle/.test(nm) && i % 1 === 0 && PRIMS[i].kind && PRIMS[i].rb < 0.04) continue;
        part[q] = uni(part[q], one(i, x, y, z, false) - PRIMS[i].ease, 0.03);
      }
      let d = part[0];
      d = uni(d, uni(part[3], part[4], 0.02), 0.05);
      return uni(d, min(part[1], part[2]), 0.075);
    },
  };
}
