// Signed-distance building blocks for the sculpt. Plain numbers in, plain numbers out: no allocation, millions of calls.
export const { abs, sqrt, exp, min, max, hypot, sin, cos, PI, atan2, floor, acos } = Math;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Smooth union / subtraction / intersection; k = how far (mm) the blend reaches. */
export const uni = (a, b, k) => { const h = k - abs(a - b); return h > 0 ? min(a, b) - (h * h) / (4 * k) : min(a, b); };
export const sub = (a, b, k) => -uni(-a, b, k);
export const both = (a, b, k) => -uni(-a, -b, k);
/** Ellipsoid (first-order distance). */
export function ell(x, y, z, cx, cy, cz, rx, ry, rz) {
  const ax = (x - cx) / rx, ay = (y - cy) / ry, az = (z - cz) / rz;
  const k0 = sqrt(ax * ax + ay * ay + az * az);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = sqrt(bx * bx + by * by + bz * bz);
  return k1 < 1e-9 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
/** Capsule whose radius goes from ra to rb. */
export function cone(x, y, z, ax, ay, az, bx, by, bz, ra, rb) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return hypot3(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
}
export const hypot3 = (x, y, z) => sqrt(x * x + y * y + z * z);
/** Capsule chain along points [x, y, z, r], blended by the segment's own radius. */
export function chain(x, y, z, pts) {
  let d = 1e9;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const e = cone(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], a[3], b[3]);
    if (e < d) d = e;
  }
  return d;
}
/** A soft push on the surface: +1 at the centre, 0 beyond ~2 radii. */
export function dab(x, y, z, cx, cy, cz, rx, ry, rz) {
  const ax = (x - cx) / rx, ay = (y - cy) / ry, az = (z - cz) / rz, q = ax * ax + ay * ay + az * az;
  return q > 6 ? 0 : exp(-q);
}
/** Smooth curve through knots [t, v…] (Catmull–Rom, clamped ends), sampled into a table: at(t, out). */
export function curve(knots, n = 256) {
  const dim = knots[0].length - 1, t0 = knots[0][0], t1 = knots[knots.length - 1][0];
  const tab = new Float64Array((n + 1) * dim);
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    let k = 0;
    while (k < knots.length - 2 && knots[k + 1][0] < t) k++;
    const p1 = knots[k], p2 = knots[k + 1], p0 = knots[k - 1] ?? p1, p3 = knots[k + 2] ?? p2, h = p2[0] - p1[0], u = (t - p1[0]) / h;
    for (let d = 0; d < dim; d++) {
      const m1 = p2 === p0 ? 0 : ((p2[d + 1] - p0[d + 1]) / (p2[0] - p0[0])) * h, m2 = p3 === p1 ? 0 : ((p3[d + 1] - p1[d + 1]) / (p3[0] - p1[0])) * h;
      const u2 = u * u, u3 = u2 * u;
      tab[i * dim + d] = (2 * u3 - 3 * u2 + 1) * p1[d + 1] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * p2[d + 1] + (u3 - u2) * m2;
    }
  }
  return (t, d = 0) => {
    const f = clamp((t - t0) / (t1 - t0), 0, 1) * n, i = min(floor(f), n - 1), w = f - i;
    return tab[i * dim + d] * (1 - w) + tab[(i + 1) * dim + d] * w;
  };
}
/** Points along a smooth 3-D curve through knots [x, y, z, r]. */
export function path(knots, n) {
  const c = curve(knots.map((k, i) => [i, ...k]), n * 4), out = [];
  for (let i = 0; i <= n; i++) { const t = (i / n) * (knots.length - 1); out.push(knots[0].map((_, d) => c(t, d))); }
  return out;
}
/** Repeatable noise. */
export const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise(x, y, z) {
  const i = floor(x), j = floor(y), k = floor(z), f = (t) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash(i, j, k), hash(i + 1, j, k), u), l(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v), l(l(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), l(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w) * 2 - 1;
}
/** Distance to a round tube along a natural cubic spline through knots [x, y, z, r]: no facets, however it bends. */
export function tube(knots, per = 5) {
  const n = knots.length - 1, C = new Float64Array(n * 16);
  for (let d = 0; d < 4; d++) {
    // Second derivatives (tridiagonal solve, free ends).
    const M = new Float64Array(n + 1), c = new Float64Array(n + 1), r = new Float64Array(n + 1);
    for (let i = 1; i < n; i++) { const w = 4 - c[i - 1]; c[i] = 1 / w; r[i] = (6 * (knots[i + 1][d] - 2 * knots[i][d] + knots[i - 1][d]) - r[i - 1]) / w; }
    for (let i = n - 1; i > 0; i--) M[i] = r[i] - c[i] * M[i + 1];
    for (let i = 0; i < n; i++) {
      const a = knots[i][d], b = knots[i + 1][d], q = i * 16 + d * 4;
      C[q] = a; C[q + 1] = b - a - (2 * M[i] + M[i + 1]) / 6; C[q + 2] = M[i] / 2; C[q + 3] = (M[i + 1] - M[i]) / 6;
    }
  }
  const S = n * per, P = new Float64Array((S + 1) * 3);
  const ev = (i, d, u) => { const q = i * 16 + d * 4; return C[q] + u * (C[q + 1] + u * (C[q + 2] + u * C[q + 3])); };
  const dv = (i, d, u) => { const q = i * 16 + d * 4; return C[q + 1] + u * (2 * C[q + 2] + u * 3 * C[q + 3]); };
  for (let s = 0; s <= S; s++) { const i = min(floor(s / per), n - 1), u = s / per - i; for (let d = 0; d < 3; d++) P[s * 3 + d] = ev(i, d, u); }
  // Far from the box round it, the exact distance never matters. Far means further than any blend is wide (27 mm), or the skin gets a step there.
  const L = [0, 1, 2].map((d) => Math.min(...knots.map((k) => k[d] - k[3] * 1.15))), H = [0, 1, 2].map((d) => Math.max(...knots.map((k) => k[d] + k[3] * 1.15))), far = 1.2 * Math.max(...knots.map((k) => k[3])) + 26;
  const [l0, l1, l2] = L, [h0, h1, h2] = H;
  const f = (x, y, z) => {
    const qx = max(l0 - x, 0, x - h0), qy = max(l1 - y, 0, y - h1), qz = max(l2 - z, 0, z - h2), out = qx * qx + qy * qy + qz * qz;
    if (out > far * far) return sqrt(out);
    let bd = 1e18, bt = 0;
    for (let s = 0; s < S; s++) {
      const a = s * 3, dx = P[a + 3] - P[a], dy = P[a + 4] - P[a + 1], dz = P[a + 5] - P[a + 2], px = x - P[a], py = y - P[a + 1], pz = z - P[a + 2];
      const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1), ex = px - dx * t, ey = py - dy * t, ez = pz - dz * t, q = ex * ex + ey * ey + ez * ez;
      if (q < bd) (bd = q), (bt = (s + t) / per);
    }
    for (let k = 0; k < 3; k++) {
      const i = min(floor(bt), n - 1), u = bt - i, q = i * 16;
      let g = 0, h = 0;
      for (let d = 0, o = q; d < 3; d++, o += 4) {
        const e = C[o] + u * (C[o + 1] + u * (C[o + 2] + u * C[o + 3])) - (d === 0 ? x : d === 1 ? y : z), v = C[o + 1] + u * (2 * C[o + 2] + u * 3 * C[o + 3]);
        g += e * v; h += v * v + e * (2 * C[o + 2] + u * 6 * C[o + 3]);
      }
      if (h <= 1e-9) break;
      const nt = clamp(bt - clamp(g / h, -0.3, 0.3), 0, n);
      if (abs(nt - bt) < 1e-6) break;
      bt = nt;
    }
    const i = min(floor(bt), n - 1), u = bt - i;
    f.t = bt;
    return hypot3(x - ev(i, 0, u), y - ev(i, 1, u), z - ev(i, 2, u)) - ev(i, 3, u);
  };
  f.at = (t) => { const i = clamp(floor(t), 0, n - 1), u = t - i; return [0, 1, 2, 3].map((d) => ev(i, d, u)); };
  f.dir = (t) => { const i = clamp(floor(t), 0, n - 1), u = t - i, v = [0, 1, 2].map((d) => dv(i, d, u)), l = Math.hypot(...v); return v.map((q) => q / l); };
  f.n = n; f.t = 0;
  return f;
}
