// Everything sewn on the suit. Pieces are laid on the flat pattern, then carried by the triangles under them, so they follow every fold in both drapes.
import { bvh } from "./bvh.mjs";
import { BIND_INV, BIND_WORLD, B } from "./skin.mjs";
import { NECK, VEE } from "./cloth.mjs";
import { Vector3 } from "three";
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Surface kinds: colour (linear; cloth pieces are multiplied by the suit's colour at run time), roughness, metalness, weave 0..1. */
export const MAT = {
  cloth: { c: [1, 1, 1], r: 0.86, m: 0, w: 1 }, panel: { c: [0.92, 0.92, 0.92], r: 0.86, m: 0, w: 1 }, tab: { c: [0.72, 0.72, 0.74], r: 0.9, m: 0, w: 0.9 },
  tape: { c: [0.018, 0.02, 0.026], r: 0.8, m: 0, w: 0.35 }, zip: { c: [0.42, 0.39, 0.33], r: 0.34, m: 1, w: 0 }, stitch: { c: [0.55, 0.57, 0.62], r: 0.8, m: 0, w: 0.7 },
  patch: { c: [1, 1, 1], r: 0.8, m: 0, w: 0.1 }, orange: { c: [0.62, 0.12, 0.012], r: 0.8, m: 0, w: 0.3 }, steel: { c: [0.5, 0.51, 0.53], r: 0.28, m: 1, w: 0 }, dial: { c: [0.008, 0.009, 0.011], r: 0.12, m: 0, w: 0 }, rubber: { c: [0.013, 0.013, 0.014], r: 0.62, m: 0, w: 0 },
  leather: { c: [0.03, 0.02, 0.014], r: 0.46, m: 0, w: 0 }, sole: { c: [0.016, 0.015, 0.015], r: 0.85, m: 0, w: 0 }, lace: { c: [0.02, 0.016, 0.013], r: 0.9, m: 0, w: 0.2 }, shirt: { c: [0.06, 0.062, 0.068], r: 0.92, m: 0, w: 0.45 },
};
/** A growing mesh with everything a vertex needs. */
export class Piece {
  p0 = []; p1 = []; n0 = []; n1 = []; w = []; mat = []; uv = []; idx = [];
  add(p0, p1, n0, n1, w, mat, uv = [0, 0]) { this.p0.push(...p0); this.p1.push(...p1); this.n0.push(...n0); this.n1.push(...n1); this.w.push(w); this.mat.push(mat); this.uv.push(...uv); return this.w.length - 1; }
  get count() { return this.w.length; }
}
export function dress(pat, D, w) {
  // pat: flat pattern {pos, idx, nor}; D: [{pos, nor} stand, {pos, nor} bent], both in the bind pose.
  const ray = bvh(pat.pos, pat.idx), out = new Piece();
  const carried = (h) => {
    const a = [0, 1, 2].map((k) => pat.idx[h.tri * 3 + k]), b = [1 - h.u - h.v, h.u, h.v], mix = (arr) => [0, 1, 2].map((k) => a.reduce((s, v, q) => s + arr[v * 3 + k] * b[q], 0));
    const weights = {};
    a.forEach((v, q) => { for (let k = 0; k < 4; k++) { const x = w.wgt[v * 4 + k] * b[q]; if (x) weights[w.idx[v * 4 + k]] = (weights[w.idx[v * 4 + k]] ?? 0) + x; } });
    const l = Object.entries(weights).map(([i, x]) => [+i, x]).sort((p, q) => q[1] - p[1]).slice(0, 4), s = l.reduce((q, e) => q + e[1], 0);
    const unit = (v) => { const r = Math.hypot(...v); return v.map((x) => x / r); };
    return { flat: mix(pat.pos), p: D.map((d) => mix(d.pos)), n: D.map((d) => unit(mix(d.nor))), w: l.map(([i, x]) => [i, x / s]) };
  };
  /** Charts: 2-D coordinates (metres) on some part of the pattern → the ray that lands there. */
  const front = (x, y) => ray(x, y, -0.5, 0, 0, 1), back = (x, y) => ray(x, y, 0.5, 0, 0, -1);
  const o = new Vector3(), d = new Vector3();
  /** Round a limb: a = angle from straight ahead towards the outside (rad), t = metres down from the joint. */
  const limb = (bone) => (a, t) => { const s = bone.endsWith("L") ? -1 : 1, m = BIND_WORLD[B[bone]]; d.set(s * Math.sin(a), 0, -Math.cos(a)); const far = Math.sin(a) < 0.2 ? 0.095 : 0.2; o.set(d.x * far, -t, d.z * far).applyMatrix4(m); d.negate().transformDirection(m); return ray(o.x, o.y, o.z, d.x, d.y, d.z, 0.2); };
  const side = (s) => (z, y) => ray(s * 0.4, y, z, -s, 0, 0);
  const grid = (nu, nv, at, h, mat, uv) => {
    const id = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, r = at(u, v);
      if (!r) { id.push(-1); continue; }
      const c = carried(r), q = h(u, v), M = typeof mat === "function" ? mat(u, v) : mat;
      id.push(out.add(c.p[0].map((x, k) => x + c.n[0][k] * q), c.p[1].map((x, k) => x + c.n[1][k] * q), c.n[0], c.n[1], c.w, M, uv ? uv(u, v) : [0, 0]));
    }
    const f = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = id[j * (nu + 1) + i], b = id[j * (nu + 1) + i + 1], c = id[(j + 1) * (nu + 1) + i + 1], e = id[(j + 1) * (nu + 1) + i]; if (a < 0 || b < 0 || c < 0 || e < 0) continue; const q = [a, b, c, e].map((x) => out.p0.slice(x * 3, x * 3 + 3)); if (Math.max(Math.hypot(...q[0].map((x, k) => x - q[2][k])), Math.hypot(...q[1].map((x, k) => x - q[3][k]))) > 0.03) continue; f.push(a, b, c, a, c, e); }
    // Patches are stiff: they bridge the small folds under them.
    if (mat === MAT.patch) for (const [P, Nr] of [[out.p0, out.n0], [out.p1, out.n1]]) { const under = [...P]; for (let it = 0; it < 24; it++) {
      const q = id.map((x) => (x < 0 ? null : P.slice(x * 3, x * 3 + 3)));
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const c = j * (nu + 1) + i, nb = [i ? c - 1 : -1, i < nu ? c + 1 : -1, j ? c - nu - 1 : -1, j < nv ? c + nu + 1 : -1], pr = i === 0 || i === nu ? [2, 3] : j === 0 || j === nv ? [0, 1] : [0, 1, 2, 3];
        if (!q[c] || pr.some((k) => nb[k] < 0 || !q[nb[k]])) continue;
        for (let k = 0; k < 3; k++) P[id[c] * 3 + k] += (pr.reduce((a2, n2) => a2 + q[nb[n2]][k], 0) / pr.length - q[c][k]) * 0.6;
        // … but ride on the ridges: never below the cloth they're sewn to.
        const v = id[c] * 3; let t = 0; for (let k = 0; k < 3; k++) t += (P[v + k] - under[v + k]) * Nr[v + k];
        if (t < 0) for (let k = 0; k < 3; k++) P[v + k] -= t * Nr[v + k];
      }
    } }
    // Outwards, whichever way the chart runs; then normals of its own.
    let sgn = 0;
    for (let t = 0; t < f.length; t += 3) { const P = [0, 1, 2].map((k) => out.p0.slice(f[t + k] * 3, f[t + k] * 3 + 3)), U = P[1].map((x, k) => x - P[0][k]), V = P[2].map((x, k) => x - P[0][k]), N = [U[1] * V[2] - U[2] * V[1], U[2] * V[0] - U[0] * V[2], U[0] * V[1] - U[1] * V[0]], n = out.n0.slice(f[t] * 3, f[t] * 3 + 3); sgn += Math.sign(N[0] * n[0] + N[1] * n[1] + N[2] * n[2]); }
    if (sgn < 0) for (let t = 0; t < f.length; t += 3) [f[t + 1], f[t + 2]] = [f[t + 2], f[t + 1]];
    out.idx.push(...f);
    ownNormals(out, id.filter((x) => x >= 0), f);
  };
  /** A ribbon along a path in a chart. pts: [[a, b]…]; ax: metres per unit of each chart axis. */
  const strip = (chart, pts, wide, h, mat, { n = 40, across = 4, ax = [1, 1], taper = 0 } = {}) => {
    const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * ax[0], (pts[i][1] - pts[i - 1][1]) * ax[1]));
    const L = len[len.length - 1], at = (s) => { let i = 0; while (i < pts.length - 2 && len[i + 1] < s) i++; const t = (s - len[i]) / (len[i + 1] - len[i]); return [0, 1].map((k) => pts[i][k] + (pts[i + 1][k] - pts[i][k]) * t); };
    grid(n, across, (u, v) => {
      const p = at(u * L), a = at(Math.max(0, u * L - 0.004)), b = at(Math.min(L, u * L + 0.004)), tx = (b[0] - a[0]) * ax[0], ty = (b[1] - a[1]) * ax[1], l = Math.hypot(tx, ty) || 1, k = (v - 0.5) * wide * (1 - taper * u);
      return chart(p[0] + ((-ty / l) * k) / ax[0], p[1] + ((tx / l) * k) / ax[1]);
    }, (u, v) => h * Math.min(1, 6 * Math.min(v, 1 - v)) * Math.min(1, u * n, (1 - u) * n) - 0.0006 * (v === 0 || v === 1 ? 1 : 0), mat);
  };
  /** A flat-felled seam: a low rib with a line of thread down each side. */
  const seam = (chart, pts, o2 = {}) => strip(chart, pts, 0.0095, 0.0011, (u, v) => (Math.abs(v - 0.25) < 0.02 || Math.abs(v - 0.75) < 0.02 ? MAT.panel : MAT.cloth), { across: 4, n: 60, ...o2 });
  /** A sheet of cloth sewn on by its rim: pockets, tabs, patches. c: corner function (u, v) → chart point. */
  const sheet = (chart, c, [nu, nv], h, mat, uv) => grid(nu, nv, (u, v) => chart(...c(u, v)), (u, v) => { const e = Math.min(u * nu, (1 - u) * nu, v * nv, (1 - v) * nv); return e <= 0 ? -0.0006 : h * (e < 1.5 ? 0.92 : 1) + (mat === MAT.patch ? 0.0012 : 0); }, mat, uv);
  /** A zip: tape, teeth, slider and pull. */
  const zip = (chart, pts, { n = 60, ax = [1, 1], tape = 0.022, slider = 0, lift = 0.0012 } = {}) => {
    strip(chart, pts, tape, lift, MAT.tape, { n, ax, across: 4 });
    strip(chart, pts, 0.0052, lift + 0.0015, MAT.zip, { n, ax, across: 2 });
    const k = Math.min(0.97, Math.max(0.03, slider)), i = (pts.length - 1) * k, a = pts[Math.floor(i)], b = pts[Math.min(pts.length - 1, Math.floor(i) + 1)], f = i - Math.floor(i), p = [0, 1].map((q) => a[q] + (b[q] - a[q]) * f);
    const dx = (b[0] - a[0]) * ax[0], dy = (b[1] - a[1]) * ax[1], l = Math.hypot(dx, dy) || 1, t = [dx / l, dy / l];
    const loc = (u, v, ww, ll, off) => { const q = (u - 0.5) * ww, r = (v - 0.5) * ll + off; return [p[0] + (-t[1] * q + t[0] * r) / ax[0], p[1] + (t[0] * q + t[1] * r) / ax[1]]; };
    sheet(chart, (u, v) => loc(u, v, 0.0105, 0.013, 0), [4, 4], lift + 0.0042, MAT.zip);
    sheet(chart, (u, v) => loc(u, v, 0.007, 0.03, 0.019), [4, 5], lift + 0.0032, MAT.orange);
  };
  const line = (a, b, n = 1) => Array.from({ length: n + 1 }, (_, i) => a.map((x, k) => x + ((b[k] - x) * i) / n));

  // ---- Front closure: a placket, then the zip from the notch of the V to the crotch.
  strip(front, line([0, VEE.y - 0.004], [0, 0.93], 8), 0.046, 0.0013, MAT.panel, { n: 90, across: 8 });
  zip(front, line([0, VEE.y - 0.002], [0, 0.945], 8), { n: 120, tape: 0.021, slider: 0.02, lift: 0.0024 });
  // ---- Shoulders' yoke, side seams, armholes, sleeves, inseams.
  for (const s of [-1, 1]) {
    const c = s < 0 ? "L" : "R", arm = limb(`shoulder${c}`), fore = limb(`elbow${c}`), thigh = limb(`hip${c}`), shin = limb(`knee${c}`);
    seam(front, [[s * 0.026, VEE.y - 0.0], [s * 0.028, 1.2], [s * 0.028, 1.09]], { n: 70 });
    seam(front, [[s * 0.062, 1.43], [s * 0.1, 1.405], [s * 0.15, 1.395]], { n: 30 }); // front yoke
    seam(back, [[s * 0.0005, 1.375], [s * 0.08, 1.373], [s * 0.15, 1.362]], { n: 40 }); // back yoke
    seam(side(s), [[0.0, 1.24], [0.002, 1.1], [0.0, 0.97]], { n: 40 });
    seam(arm, line([-2.0, 0.035], [2.6, 0.035], 14), { n: 80, ax: [0.075, 1] });
    seam(arm, line([2.5, 0.05], [2.5, 0.29], 4), { n: 40, ax: [0.06, 1] });
    seam(fore, line([2.5, 0.01], [2.5, 0.225], 4), { n: 40, ax: [0.05, 1] });
    seam(thigh, line([1.62, 0.02], [1.62, 0.42], 5), { n: 60, ax: [0.1, 1] });
    seam(shin, line([1.62, 0.0], [1.62, 0.36], 5), { n: 50, ax: [0.08, 1] });
    seam(thigh, line([-1.62, 0.12], [-1.62, 0.42], 5), { n: 50, ax: [0.1, 1] });
    seam(shin, line([-1.62, 0.0], [-1.62, 0.36], 5), { n: 50, ax: [0.08, 1] });
    // Hem and cuff: turned up and stitched; the cuff's hook-and-loop tab.
    strip(shin, line([-3.1, 0.362], [3.1, 0.362], 20), 0.022, 0.0013, MAT.panel, { n: 72, ax: [0.07, 1] });
    strip(fore, line([-3.12, 0.23], [3.12, 0.23], 20), 0.034, 0.0014, MAT.panel, { n: 64, ax: [0.045, 1], across: 6 });
    sheet(fore, (u, v) => [0.5 + 1.5 * u, 0.217 + 0.026 * v], [12, 5], 0.0034, MAT.tab);
    // Ankle zip up the inside of the shin.
    zip(shin, line([-0.75, 0.36], [-0.75, 0.17], 4), { n: 30, ax: [0.075, 1], tape: 0.017, slider: 0.05 });
    // Chest pockets: patch pockets with a slanting zip.
    const px = (u, v) => [s * (0.042 + 0.098 * u), 1.325 - 0.155 * v - 0.028 * u * (1 - v)];
    sheet(front, px, [18, 24], 0.0017, MAT.cloth);
    zip(front, line([s * 0.05, 1.316], [s * 0.132, 1.286], 3), { n: 28, tape: 0.016, slider: 0.08, lift: 0.0026 });
    // Waist tab.
    const wy = 1.075;
    sheet(front, (u, v) => [s * (0.07 + 0.07 * u), wy - 0.017 + 0.034 * v + (u < 0.12 ? (v - 0.5) * -0.01 * (1 - u / 0.12) : 0)], [16, 6], 0.0028, MAT.tab);
    // Thigh pocket and its zip, on the front of the leg; calf pocket outside.
    sheet(thigh, (u, v) => [0.1 + 0.95 * u, 0.17 + 0.2 * v], [16, 26], 0.0018, MAT.cloth);
    zip(thigh, line([0.2, 0.182], [0.97, 0.21], 4), { n: 30, ax: [0.093, 1], tape: 0.016, slider: 0.08, lift: 0.0026 });
    sheet(shin, (u, v) => [0.75 + 1.25 * u, 0.09 + 0.165 * v], [16, 20], 0.0018, MAT.cloth);
    zip(shin, line([0.85, 0.1], [1.9, 0.1], 4), { n: 28, ax: [0.075, 1], tape: 0.016, slider: 0.08, lift: 0.0026 });
  }
  // Pen pocket on the left sleeve.
  sheet(limb("shoulderL"), (u, v) => [1.0 + 0.85 * u, 0.155 + 0.105 * v], [10, 14], 0.0018, MAT.cloth);
  for (const a of [1.2, 1.42, 1.64]) seam(limb("shoulderL"), line([a, 0.157], [a, 0.257], 2), { n: 16, ax: [0.062, 1], across: 4 });
  // ---- Patches: name on the left breast, mission on the right, ship on the right shoulder, flag of the Moon on the left. uv: cells of the atlas drawn at run time.
  const cell = (x0, y0, x1, y1) => (u, v) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * v];
  sheet(front, (u, v) => [-0.048 - 0.088 + 0.088 * u, 1.352 - 0.034 * (v) ], [20, 8], 0.0024, MAT.patch, cell(1, 0.5, 0, 0.8)); // +x is his right: from in front, the text runs the other way
  const disc = (cx, cy, r) => (u, v) => { const x = u * 2 - 1, y = v * 2 - 1; return [cx + r * x * Math.sqrt(1 - (y * y) / 2), cy + r * y * Math.sqrt(1 - (x * x) / 2)]; };
  const duv = (x0, y0, k) => (u, v) => { const x = u * 2 - 1, y = v * 2 - 1; return [x0 + k * (0.5 + 0.5 * x * Math.sqrt(1 - (y * y) / 2)), y0 + k * (0.5 + 0.5 * y * Math.sqrt(1 - (x * x) / 2))]; };
  const m1 = disc(0.09, 1.352, 0.04);
  sheet(front, (u, v) => { const q = m1(1 - u, 1 - v); return [0.18 - q[0] , q[1]]; }, [20, 20], 0.0024, MAT.patch, (u, v) => duv(0, 0, 0.5)(1 - u, v));
  const onArm = (c, uv) => sheet(limb(`shoulder${c}`), (u, v) => { const q = disc(0, 0, 0.04)(u, v); return [1.45 + (c === "R" ? -1 : 1) * (q[0] / 0.066), 0.085 + q[1]]; }, [20, 20], 0.0024, MAT.patch, uv);
  onArm("R", duv(0.5, 0, 0.5));
  sheet(limb("shoulderL"), (u, v) => [1.45 + (u - 0.5) * (0.08 / 0.066), 0.058 + 0.05 * v], [18, 12], 0.0024, MAT.patch, cell(0, 0.8, 0.34, 1));
  collar(out, ray);
  return { piece: out, ray };
}
/** Normals of a patch from its own triangles, for both drapes. */
export function ownNormals(o, ids, f) {
  for (const [P, N] of [[o.p0, o.n0], [o.p1, o.n1]]) {
    const acc = new Map(ids.map((i) => [i, [0, 0, 0]]));
    for (let t = 0; t < f.length; t += 3) {
      const [a, b, c] = [f[t] * 3, f[t + 1] * 3, f[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const i of [f[t], f[t + 1], f[t + 2]]) { const q = acc.get(i); q[0] += n[0]; q[1] += n[1]; q[2] += n[2]; }
    }
    for (const [i, q] of acc) { const l = Math.hypot(...q); if (l > 1e-14) for (let k = 0; k < 3; k++) N[i * 3 + k] = q[k] / l; }
  }
}
/** The collar: stands round the neck, folds over, and opens into two points beside the V. */
function collar(out, ray) {
  const nu = 72, prof = [[0.0, -0.012, 0], [0.001, 0.006, 0.05], [0.0035, 0.02, 0.15], [0.0065, 0.029, 0.28], [0.0105, 0.0325, 0.36], [0.0155, 0.031, 0.44], [0.0205, 0.024, 0.56], [0.026, 0.012, 0.72], [0.031, -0.001, 0.88], [0.0345, -0.0105, 1], [0.0335, -0.012, 1.02], [0.029, -0.004, 0.86], [0.022, 0.008, 0.7]];
  const id = [], wn = [[B.chest, 0.55], [B.neck, 0.45]], wo = [[B.chest, 0.9], [B.neck, 0.1]];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, a = (u - 0.5) * 2 * 2.86, back = Math.cos(a / 2); // a: 0 at the nape, ±2.86 at the front
    const e = Math.abs(a) / 2.86, front = smooth(0.62, 1, e);
    const rx = 0.0685 + 0.003 * front, rz = 0.0665, sx = Math.sin(a), cz = Math.cos(a);
    // The neckline runs down from the nape to the notch.
    const zc = NECK.z + 0.002, probe = (q) => { const h = ray(sx * (rx + q), 1.7, zc + cz * (rz + q), 0, -1, 0); return h ? 1.7 - h.t : 0; };
    const y0 = Math.max(probe(0.008), probe(0.012), 1.44) + 0.002 - 0.006 * front;
    for (const [o2, h, k] of prof) {
      const point = 1 + 0.75 * front * smooth(0.45, 1, k), flare = 0.004 * Math.sin(a * 3 + 0.7) * k + 0.006 * front * k;
      const r = o2 * 1.12 + flare, wob = 0.0016 * Math.sin(a * 5.3) * k;
      const x = sx * (rx + r) + Math.sign(a) * 0.012 * front * smooth(0.5, 1, k), z = zc + cz * (rz + r) + -0.004 * front, y = y0 + (h > 0 || k < 0.1 ? h * (1 - 0.32 * front) : h * point) - (k > 0.5 ? (k - 0.5) * 0.026 * front : 0) + wob + 0.004 * back * k * 0;
      const p = [x, y, z], W = k < 0.4 ? wn : wo;
      id.push(out.add(p, p, [sx, 0.2, cz], [sx, 0.2, cz], W, MAT.panel));
    }
  }
  const m = prof.length, f = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j + 1 < m; j++) { const a = id[i * m + j], b = id[i * m + j + 1], c = id[(i + 1) * m + j + 1], d = id[(i + 1) * m + j]; f.push(a, b, c, a, c, d); }
  out.idx.push(...f);
  ownNormals(out, id, f);
}
export { VEE, BIND_INV };
