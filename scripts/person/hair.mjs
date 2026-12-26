// Hair as strands and small locks, combed over the sculpt: short at the sides, longer on top, brushed up and back off the forehead and a little to the side.
import { EYE, FISSURE, hairline, head, lids } from "./head.mjs";
import { grad } from "./mesh.mjs";
import { clamp, exp, min, mix, noise, rng, smooth } from "./sdf.mjs";
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Which way the hair lies at a point (before gravity and the scalp have their say). */
function flow(p, n) {
  const [x, y, z] = p, top = smooth(44, 84, y);
  // Sides and back: down, leaning back from the face; the nape straight down.
  const side = [0, -1, z > -40 ? -0.75 : -0.15];
  // Top: from the front hairline back over the crown, parted by a slight sweep to one side, turning at the whorl.
  const part = smooth(-32, -14, x);
  const up = [mix(-0.28, 0.57, part) + x * 0.004, 0.24, -1];
  const w = [x - 14, z + 52], wd = Math.hypot(...w), whorl = exp(-((wd / 34) ** 2));
  const t = [mix(side[0], up[0], top), mix(side[1], up[1], top), mix(side[2], up[2], top)];
  const sp = [(w[0] * 0.5 - w[1] * 0.9) / (wd + 4), -0.1, (w[1] * 0.5 + w[0] * 0.9) / (wd + 4)];
  const f = t.map((v, i) => mix(v, sp[i], whorl * 0.8)), k = f[0] * n[0] + f[1] * n[1] + f[2] * n[2];
  return norm(f.map((v, i) => v - k * n[i]));
}
/** Length, height it stands off the scalp, and lock width at a root (mm). */
function cut(p, inside) {
  const [x, y, z] = p, X = Math.abs(x), top = smooth(52, 82, y + 0.1 * z), edge = smooth(0, 14, inside);
  const front = smooth(20, 70, z) * top;
  // The cut is blended over 6 cm, higher at the back: any quicker and the top sits on the sides like a lid.
  const long = smooth(38, 102, y + 0.3 * z);
  const fade = smooth(-38, 58, y - 0.13 * X), sweep = smooth(-30, 18, x);
  const len = mix(mix(3.5, 16, fade), 38 + 17 * front * sweep, long) * mix(0.62, 1, edge);
  const lift = mix(mix(1.1, 4.2, fade), 10 + (5 + 6 * sweep) * front, long) * mix(0.45, 1, edge);
  return { len, lift, long, width: mix(2.8, 4.8, top), top };
}
/** → locks: [{pts: [[x,y,z]…], w, n: scalp normal, r: random, kind}] in head millimetres. */
export function comb(scalp, seed = 11) {
  const R = rng(seed), out = [], g = [0, 0, 0];
  // Even roots: random triangles, kept apart by a grid.
  const cum = [], P = scalp.pos;
  let area = 0;
  for (let t = 0; t < scalp.idx.length; t += 3) { const a = scalp.idx[t] * 3, b = scalp.idx[t + 1] * 3, c = scalp.idx[t + 2] * 3, n = cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]); cum.push((area += Math.hypot(...n) / 2)); }
  const pick = () => { const v = R() * area; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; cum[m] < v ? (lo = m + 1) : (hi = m); } let u = R(), w = R(); if (u + w > 1) (u = 1 - u), (w = 1 - w); const [a, b, c] = [0, 1, 2].map((k) => scalp.idx[lo * 3 + k] * 3); return [0, 1, 2].map((k) => P[a + k] + (P[b + k] - P[a + k]) * u + (P[c + k] - P[a + k]) * w); };
  const cells = new Map();
  for (let tries = 0; tries < 60000; tries++) {
    const p = pick(), inside = hairline(...p) + 2.2 * noise(p[0] * 0.4, p[1] * 0.4, p[2] * 0.4) + 4.5 * noise(p[0] * 0.13, p[1] * 0.13, p[2] * 0.13);
    // It thins out over the last centimetre; no head of hair starts at a line.
    if (inside < -3 || R() > 0.12 + 0.88 * smooth(-3, 8, inside)) continue;
    if (inside < 2 && p[2] > 55) continue; // over the forehead a lone lock lies on the skin like a scratch
    const c = cut(p, inside), gap = mix(2.45, 3.0, c.top) * mix(0.62, 1, smooth(0, 9, inside)), key = p.map((v) => Math.floor(v / 4));
    let ok = true;
    for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) for (let k = -1; k <= 1 && ok; k++) for (const q of cells.get(`${key[0] + i},${key[1] + j},${key[2] + k}`) ?? []) if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < gap) { ok = false; break; }
    if (!ok) continue;
    const ks = key.join(); cells.has(ks) ? cells.get(ks).push(p) : cells.set(ks, [p]);
    // Locks and clipped hairs mingle where the sides meet the top.
    const seg = c.long > 0.22 + 0.36 * (R() - 0.5) ? 7 : c.len > 9 ? 4 : 3, len = c.len * (0.75 + 0.45 * R()) , st = len / seg;
    grad(head, ...p, 1.2, g);
    const n0 = [...g], pts = [p.map((v, i) => v - n0[i] * 0.8)];
    // Neighbours clump: they share a drift.
    const drift = [noise(p[0] * 0.07, p[1] * 0.07, p[2] * 0.07 + 9), noise(p[0] * 0.07 + 40, p[1] * 0.07, p[2] * 0.07), noise(p[0] * 0.07, p[1] * 0.07 + 40, p[2] * 0.07)], lift = c.lift * (0.72 + 0.5 * R());
    let q = [...p], dir = norm(n0.map((v, i) => v * mix(0.35, 1.0, c.top) + flow(p, n0)[i] * mix(1, 0.62, c.top)));
    for (let s = 1; s <= seg; s++) {
      const h = head(...q); grad(head, ...q, 1.2, g);
      const f = flow(q, g), want = lift * Math.sin(min(1, (s / seg) * 1.15 + 0.12) * Math.PI * 0.62), push = clamp((want - h) / st, -0.7, 1.1);
      const t = norm(f.map((v, i) => v + g[i] * push + drift[i] * 0.34 * mix(0.4, 1, c.top) + (R() - 0.5) * 0.16));
      dir = norm(dir.map((v, i) => mix(v, t[i], 0.62)));
      q = q.map((v, i) => v + dir[i] * st);
      const d = head(...q); if (d < 0.7) { grad(head, ...q, 1.2, g); q = q.map((v, i) => v + g[i] * (0.7 - d)); }
      pts.push([...q]);
    }
    out.push({ pts, w: c.width * (0.8 + 0.4 * R()) * mix(0.3, 1, smooth(0, 9, inside)), n: n0, r: R(), kind: 0, bone: "head" });
  }
  return out;
}
/** Eyebrows and lashes: single hairs. */
export function brows(seed = 5) {
  const R = rng(seed), out = [], g = [0, 0, 0];
  const land = (x, y, z0 = 125) => { let z = z0; for (let i = 0; i < 90; i++) { const d = head(x, y, z); if (d < 0.05) break; z -= d * 0.7; } return [x, y, z]; };
  for (const s of [-1, 1]) {
    for (let i = 0; i < 700; i++) {
      // Along the brow: thick and ragged at the nose, arched at two thirds, thin at the tail.
      const u = Math.pow(R(), 0.9), x = 11.5 + 41 * u, mid = 14.6 + 5.0 * Math.sin(min(1, u * 1.18) * Math.PI * 0.62) - 6.6 * smooth(0.62, 1, u) , half = mix(5.4, 2.1, u ** 1.25) * smooth(-0.06, 0.14, u) * (1 + 0.5 * noise(x * 0.5, s * 7, 3)), v = (R() + R() - 1);
      const p = land(s * x, mid + v * half - (s > 0 ? 0.5 : 0));
      grad(head, ...p, 0.8, g);
      const fan = mix(1.15, -0.12, smooth(0, 0.42, u)) - v * 0.85 - 0.25 * smooth(0.55, 1, u) + (R() - 0.5) * 0.4, len = mix(7.4, 6.2, u) * (0.45 + 0.75 * R());
      const f = [s * Math.cos(fan), Math.sin(fan), 0], k = f[0] * g[0] + f[1] * g[1], t = norm(f.map((c, j) => c - k * g[j])), up = [...g], pts = [];
      for (let q = 0; q <= 3; q++) { const l = (len * q) / 3; pts.push(p.map((c, j) => c + t[j] * l + up[j] * (0.15 + 0.6 * Math.sin((q / 3) * 2.4)) + (j === 1 ? -0.018 * l * l * (v > 0 ? 1 : -0.4) : 0))); }
      out.push({ pts, w: 0.13 + 0.09 * R(), n: up, r: R(), kind: 1, bone: "head" });
    }
    for (const upper of [true, false]) {
      const n = upper ? 80 : 42;
      for (let i = 0; i < n; i++) {
        const u = 0.09 + 0.9 * ((i + R()) / n), X = mix(FISSURE.x0, FISSURE.x1, u), [hi, lo] = lids(X), y = (upper ? hi + 0.35 : lo - 0.35);
        const p = land(s * X, y, 100), ez = p[2] - EYE.z, ex = X - EYE.x, out2 = norm([s * ex, y * 0.6, ez]);
        const len = (upper ? 6.0 : 3.2) * (0.65 + 0.45 * R()) * (0.65 + 0.35 * Math.sin(u * Math.PI * 0.8 + 0.3)), sweep = (u - 0.42) * 1.1 + (R() - 0.5) * 0.25 + 0.22 * Math.sin(i * 2.1), pts = []; // tips lean together in threes
        for (let q = 0; q <= 3; q++) { const t = q / 3, l = len * t; pts.push([p[0] + out2[0] * l * 0.55 + s * sweep * l * 0.7, p[1] + (upper ? -0.3 * l + 0.075 * l * l * (7 / len) : -0.42 * l + 0.03 * l * l), p[2] + 0.1 + out2[2] * l * 0.92]); }
        out.push({ pts, w: upper ? 0.26 : 0.18, n: norm([out2[0], 0.3, out2[2]]), r: R(), kind: 2, bone: upper ? (s < 0 ? "lidR" : "lidL") : "head", lid: upper ? X : 0 });
      }
    }
  }
  return out;
}
