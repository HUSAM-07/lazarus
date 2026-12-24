/**
 * A small kit for hard-surface modelling from fields: a shape is a function that is negative inside, zero on the skin.
 * Meshes are laid on the skin, refined where an outline passes, cut exactly along outlines (also functions), and take
 * their normals from the field itself, so a highlight is as smooth as the curves behind it whatever the triangle count.
 */
export type Field = (x: number, y: number, z: number) => number;
export interface Skin { p: number[]; i: number[] }

/** Natural cubic spline through [t, value] pairs (continuous curvature: no kinks in reflections), straight beyond its ends. */
export function spline(k: readonly (readonly [number, number])[]): (t: number) => number {
  const n = k.length, m = new Float64Array(n), u = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const a = k[i][0] - k[i - 1][0], b = k[i + 1][0] - k[i][0], s = a / (a + b), p = s * m[i - 1] + 2;
    m[i] = (s - 1) / p;
    u[i] = ((6 * ((k[i + 1][1] - k[i][1]) / b - (k[i][1] - k[i - 1][1]) / a)) / (a + b) - s * u[i - 1]) / p;
  }
  m[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i];
  const slope = (i: number, end: boolean) => {
    const h = k[i + 1][0] - k[i][0], d = (k[i + 1][1] - k[i][1]) / h;
    return end ? d + (h * (m[i] + 2 * m[i + 1])) / 6 : d - (h * (2 * m[i] + m[i + 1])) / 6;
  };
  const s0 = slope(0, false), s1 = slope(n - 2, true);
  return (t) => {
    if (t <= k[0][0]) return k[0][1] + s0 * (t - k[0][0]);
    if (t >= k[n - 1][0]) return k[n - 1][1] + s1 * (t - k[n - 1][0]);
    let i = 0;
    while (t > k[i + 1][0]) i++;
    const h = k[i + 1][0] - k[i][0], a = (k[i + 1][0] - t) / h, b = 1 - a;
    return a * k[i][1] + b * k[i + 1][1] + (((a * a * a - a) * m[i] + (b * b * b - b) * m[i + 1]) * h * h) / 6;
  };
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * t * (t * (6 * t - 15) + 10);
};
/** Intersection with a rounded edge about k wide (curvature-continuous). */
export const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * h * k) / 6;
};
export const smin = (a: number, b: number, k: number) => -smax(-a, -b, k);

/** Signed distance to a closed outline in 2D (negative inside), with corners rounded by r. */
export function outline(pts: readonly (readonly [number, number])[], r = 0): (u: number, v: number) => number {
  // Shrink first, so that rounding brings the sides back to where they were drawn.
  const p = r > 0 ? shrink(pts, r) : pts;
  return (u, v) => {
    let d = Infinity, inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[j], [bx, by] = p[i], ex = bx - ax, ey = by - ay, wx = u - ax, wy = v - ay, t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
      d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
      if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
    }
    return (inside ? -Math.sqrt(d) : Math.sqrt(d)) - r;
  };
}
function shrink(pts: readonly (readonly [number, number])[], r: number): [number, number][] {
  const n = pts.length;
  let twice = 0;
  for (let i = 0; i < n; i++) twice += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  const side = Math.sign(twice);
  return pts.map(([x, y], i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], la = Math.hypot(x - a[0], y - a[1]) || 1, lb = Math.hypot(b[0] - x, b[1] - y) || 1;
    const n1 = [(-(y - a[1]) / la) * side, ((x - a[0]) / la) * side], n2 = [(-(b[1] - y) / lb) * side, ((b[0] - x) / lb) * side], k = r / Math.max(0.3, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [x + (n1[0] + n2[0]) * k, y + (n1[1] + n2[1]) * k];
  });
}
/** A smooth open curve through points, its two ends left out, for use inside an outline. */
export function bow(pts: readonly (readonly [number, number])[], n = 6): [number, number][] {
  const m = pts.length, end = (i: number, k: number): readonly [number, number] => [2 * pts[i][0] - pts[k][0], 2 * pts[i][1] - pts[k][1]], q = [end(0, 1), ...pts, end(m - 1, m - 2)], out: [number, number][] = [];
  for (let i = 1; i < m; i++)
    for (let k = 0; k < n; k++) {
      const t = k / n, f = (c: 0 | 1) => 0.5 * (2 * q[i][c] + (q[i + 1][c] - q[i - 1][c]) * t + (2 * q[i - 1][c] - 5 * q[i][c] + 4 * q[i + 1][c] - q[i + 2][c]) * t * t + (3 * q[i][c] - q[i - 1][c] - 3 * q[i + 1][c] + q[i + 2][c]) * t * t * t);
      out.push([f(0), f(1)]);
    }
  return out.slice(1);
}

const E = 4e-4;
const G = [0, 0, 0];
/** Gradient of f into the shared `G`; returns its length. */
function grad(f: Field, x: number, y: number, z: number) {
  G[0] = (f(x + E, y, z) - f(x - E, y, z)) / (2 * E);
  G[1] = (f(x, y + E, z) - f(x, y - E, z)) / (2 * E);
  G[2] = (f(x, y, z + E) - f(x, y, z - E)) / (2 * E);
  return Math.hypot(G[0], G[1], G[2]) || 1;
}
/** Move point k of the skin onto the surface. */
export function settle(f: Field, p: number[], k: number, times = 3) {
  for (let q = 0; q < times; q++) {
    const v = f(p[k], p[k + 1], p[k + 2]);
    if (Math.abs(v) < 1e-6) return;
    const l = grad(f, p[k], p[k + 1], p[k + 2]), s = clamp(v / (l * l), -0.05, 0.05);
    p[k] -= G[0] * s;
    p[k + 1] -= G[1] * s;
    p[k + 2] -= G[2] * s;
  }
}
export function normals(f: Field, s: Skin): number[] {
  const out = new Array<number>(s.p.length);
  for (let k = 0; k < s.p.length; k += 3) {
    const l = grad(f, s.p[k], s.p[k + 1], s.p[k + 2]);
    out[k] = G[0] / l;
    out[k + 1] = G[1] / l;
    out[k + 2] = G[2] / l;
  }
  return out;
}

/**
 * Lay a grid on the skin: guide(a, b) gives a point near it, and each is moved along the ray from `core` until it
 * meets the surface.
 */
export function drape(f: Field, na: number, nb: number, guide: (a: number, b: number) => [number, number, number], core: (g: [number, number, number]) => [number, number, number]): Skin {
  const p: number[] = [], i: number[] = [];
  for (let b = 0; b <= nb; b++)
    for (let a = 0; a <= na; a++) {
      const g = guide(a / na, b / nb), o = core(g), d = [g[0] - o[0], g[1] - o[1], g[2] - o[2]];
      let lo = 0, hi = 1.7, fl = f(...o), fh = f(o[0] + d[0] * hi, o[1] + d[1] * hi, o[2] + d[2] * hi), t = 1;
      for (let k = 0; k < 26; k++) {
        // Regula falsi, with a bisection every third step so that it can't stall.
        t = k % 3 === 2 || fh - fl < 1e-9 ? (lo + hi) / 2 : clamp(lo - (fl * (hi - lo)) / (fh - fl), lo, hi);
        const v = f(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
        if (Math.abs(v) < 1e-7) break;
        if (v < 0) (lo = t), (fl = v);
        else (hi = t), (fh = v);
      }
      p.push(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
    }
  for (let b = 0; b < nb; b++)
    for (let a = 0; a < na; a++) {
      const q = b * (na + 1) + a, r = q + na + 1;
      // Split along the shorter diagonal.
      if (gap(p, q, r + 1) < gap(p, q + 1, r)) i.push(q, q + 1, r + 1, q, r + 1, r);
      else i.push(q, q + 1, r, q + 1, r + 1, r);
    }
  return { p, i };
}
const gap = (p: number[], a: number, b: number) => (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2;

/** One skin from several, with shared points shared. */
export function weld(parts: Skin[], cell = 1e-4): Skin {
  const at = new Map<string, number>(), out: Skin = { p: [], i: [] };
  for (const s of parts) {
    const id: number[] = [];
    for (let k = 0; k < s.p.length; k += 3) {
      const key = `${Math.round(s.p[k] / cell)},${Math.round(s.p[k + 1] / cell)},${Math.round(s.p[k + 2] / cell)}`;
      let v = at.get(key);
      if (v === undefined) at.set(key, (v = out.p.push(s.p[k], s.p[k + 1], s.p[k + 2]) / 3 - 1));
      id.push(v);
    }
    for (let k = 0; k < s.i.length; k += 3) {
      const a = id[s.i[k]], b = id[s.i[k + 1]], c = id[s.i[k + 2]];
      if (a !== b && b !== c && c !== a) out.i.push(a, b, c);
    }
  }
  return out;
}

/** Halve every edge longer than `size(x, y, z)` says it may be there. New points are settled on f. */
export function refine(f: Field, s: Skin, size: Field, rounds = 3, chosen?: ReadonlySet<number>): Skin {
  let i = s.i;
  const p = s.p;
  for (let round = 0; round < rounds; round++) {
    const mid = new Map<number, number>(), next: number[] = [];
    const half = (a: number, b: number) => {
      const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 1048576 + hi, had = mid.get(key);
      if (had !== undefined) return had;
      const x = (p[a * 3] + p[b * 3]) / 2, y = (p[a * 3 + 1] + p[b * 3 + 1]) / 2, z = (p[a * 3 + 2] + p[b * 3 + 2]) / 2, l = size(x, y, z);
      let v = -1;
      if (chosen ? chosen.has(key) : gap(p, a, b) > l * l) {
        v = p.push(x, y, z) / 3 - 1;
        settle(f, p, v * 3, 2);
      }
      mid.set(key, v);
      return v;
    };
    for (let k = 0; k < i.length; k += 3) {
      const [a, b, c] = [i[k], i[k + 1], i[k + 2]], ab = half(a, b), bc = half(b, c), ca = half(c, a), n = +(ab >= 0) + +(bc >= 0) + +(ca >= 0);
      if (n === 0) next.push(a, b, c);
      else if (n === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else if (n === 1) {
        if (ab >= 0) next.push(a, ab, c, ab, b, c);
        else if (bc >= 0) next.push(b, bc, a, bc, c, a);
        else next.push(c, ca, b, ca, a, b);
      } else if (ab < 0) next.push(c, ca, bc, ca, a, b, ca, b, bc);
      else if (bc < 0) next.push(a, ab, ca, ab, b, c, ab, c, ca);
      else next.push(b, bc, ab, bc, c, a, bc, a, ab);
    }
    if (next.length === i.length) break;
    i = next;
  }
  return { p, i };
}

/** Halve edges whose ends face more than `agree` (a cosine) apart, down to `min` long: rolled edges come out round. */
export function round(f: Field, s: Skin, agree: number, min: number, rounds = 3): Skin {
  for (let k = 0; k < rounds; k++) {
    const n = normals(f, s), bent = new Set<number>(), q = s.p;
    for (let t = 0; t < s.i.length; t += 3)
      for (let e = 0; e < 3; e++) {
        const a = s.i[t + e], b = s.i[t + ((e + 1) % 3)];
        if (n[a * 3] * n[b * 3] + n[a * 3 + 1] * n[b * 3 + 1] + n[a * 3 + 2] * n[b * 3 + 2] < agree && gap(q, a, b) > min * min) bent.add(Math.min(a, b) * 1048576 + Math.max(a, b));
      }
    if (!bent.size) break;
    s = refine(f, s, () => 1, 1, bent);
  }
  return s;
}

/** Cut along d = 0: what lies inside (d < 0), what lies outside, and the cut itself as pairs of points (inside on its left). */
export function cut(f: Field | null, s: Skin, d: Field): { inside: Skin; outside: Skin; rim: number[] } {
  const p = s.p, v: number[] = [], inside: number[] = [], outside: number[] = [], rim: number[] = [], made = new Map<number, number>();
  for (let k = 0; k < p.length; k += 3) {
    const q = d(p[k], p[k + 1], p[k + 2]);
    // A point almost on the line counts as on its outer side: no slivers.
    v.push(Math.abs(q) < 1e-5 ? 1e-5 : q);
  }
  const cross = (a: number, b: number) => {
    const key = Math.min(a, b) * 1048576 + Math.max(a, b), had = made.get(key);
    if (had !== undefined) return had;
    let lo = 0, hi = 1, t = 0.5;
    const [A, B] = v[a] < v[b] ? [a, b] : [b, a], x = (k: number) => p[A * 3 + k] + (p[B * 3 + k] - p[A * 3 + k]) * t;
    let vl = v[A], vh = v[B];
    for (let k = 0; k < 8; k++) {
      t = k % 3 === 2 ? (lo + hi) / 2 : lo - (vl * (hi - lo)) / (vh - vl);
      const q = d(x(0), x(1), x(2));
      if (Math.abs(q) < 1e-6) break;
      if (q < 0) (lo = t), (vl = q);
      else (hi = t), (vh = q);
    }
    const id = p.push(x(0), x(1), x(2)) / 3 - 1;
    v.push(0);
    if (f) settle(f, p, id * 3, 2);
    made.set(key, id);
    return id;
  };
  for (let k = 0; k < s.i.length; k += 3) {
    let [a, b, c] = [s.i[k], s.i[k + 1], s.i[k + 2]];
    const n = +(v[a] < 0) + +(v[b] < 0) + +(v[c] < 0);
    if (n === 3) inside.push(a, b, c);
    else if (n === 0) outside.push(a, b, c);
    else {
      // Turn it until `a` is the one alone on its side.
      const lone = n === 1;
      while (v[a] < 0 !== lone) [a, b, c] = [b, c, a];
      const ab = cross(a, b), ca = cross(c, a);
      (lone ? inside : outside).push(a, ab, ca);
      (lone ? outside : inside).push(ab, b, c, ab, c, ca);
      rim.push(...(lone ? [ab, ca] : [ca, ab]));
    }
  }
  return { inside: { p, i: inside }, outside: { p, i: outside }, rim };
}

/** Only the points a skin still uses. */
export function compact(s: Skin): Skin {
  const id = new Int32Array(s.p.length / 3).fill(-1), out: Skin = { p: [], i: [] };
  for (const v of s.i) {
    if (id[v] < 0) id[v] = out.p.push(s.p[v * 3], s.p[v * 3 + 1], s.p[v * 3 + 2]) / 3 - 1;
    out.i.push(id[v]);
  }
  return out;
}

/** The skin of a field inside a box, from nothing: naive surface nets on a grid of `cell`, then settled on the field. */
export function net(f: Field, lo: readonly [number, number, number], hi: readonly [number, number, number], cell: number): Skin {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1), [nx, ny, nz] = n, v = new Float32Array(nx * ny * nz), id = new Int32Array(nx * ny * nz).fill(-1), s: Skin = { p: [], i: [] };
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[at(i, j, k)] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
  const c = [0, 0, 0];
  for (let k = 0; k + 1 < nz; k++)
    for (let j = 0; j + 1 < ny; j++)
      for (let i = 0; i + 1 < nx; i++) {
        let m = 0;
        c[0] = c[1] = c[2] = 0;
        for (let e = 0; e < 12; e++) {
          const ax = e >> 2, u = e & 1, w = (e >> 1) & 1, a = [0, 0, 0], b = [0, 0, 0];
          a[(ax + 1) % 3] = b[(ax + 1) % 3] = u;
          a[(ax + 2) % 3] = b[(ax + 2) % 3] = w;
          b[ax] = 1;
          const va = v[at(i + a[0], j + a[1], k + a[2])], vb = v[at(i + b[0], j + b[1], k + b[2])];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          for (let q = 0; q < 3; q++) c[q] += a[q] + (b[q] - a[q]) * t;
          m++;
        }
        if (!m) continue;
        id[at(i, j, k)] = s.p.push(lo[0] + (i + c[0] / m) * cell, lo[1] + (j + c[1] / m) * cell, lo[2] + (k + c[2] / m) * cell) / 3 - 1;
      }
  for (let k = 1; k + 1 < nz; k++)
    for (let j = 1; j + 1 < ny; j++)
      for (let i = 1; i + 1 < nx; i++) {
        const here = v[at(i, j, k)] < 0;
        const quad = (a: number, b: number, q: number, r: number) => {
          if (a < 0 || b < 0 || q < 0 || r < 0) return;
          if (here) s.i.push(a, b, q, a, q, r);
          else s.i.push(a, q, b, a, r, q);
        };
        if (here !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)]);
        if (here !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)]);
        if (here !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)]);
      }
  for (let q = 0; q < s.p.length; q += 3) settle(f, s.p, q, 3);
  return s;
}
/** Building blocks for `net`: a box with rounded edges (half-sizes include the radius). */
export const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) => {
  const a = Math.abs(x) - hx + r, b = Math.abs(y) - hy + r, c = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};

/**
 * Take out points the eye can't miss: each is slid along an edge into a neighbour if the surface moves less than `eps`,
 * the two normals agree to `agree` (a cosine: this is what reflections see) and no triangle turns over. Rims stay, and so do points `keep` names.
 */
export function thin(s: Skin, n: readonly number[], eps: number, agree: number, keep: (v: number) => boolean, longest = 0.16): { s: Skin; n: number[] } {
  const { p } = s, V = p.length / 3, tri = Int32Array.from(s.i), T = tri.length / 3, around: number[][] = Array.from({ length: V }, () => []), fixed = new Uint8Array(V), gone = new Uint8Array(T), edges = new Map<number, number>();
  for (let t = 0; t < T; t++)
    for (let e = 0; e < 3; e++) {
      const a = tri[t * 3 + e], b = tri[t * 3 + ((e + 1) % 3)], k = Math.min(a, b) * 1048576 + Math.max(a, b);
      around[a].push(t);
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  for (const [k, c] of edges) if (c !== 2) fixed[Math.floor(k / 1048576)] = fixed[k % 1048576] = 1;
  for (let v = 0; v < V; v++) if (keep(v)) fixed[v] = 1;
  const A = [0, 0, 0], B = [0, 0, 0];
  const face = (a: number, b: number, c: number, o: number[]) => {
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    o[0] = uy * vz - uz * vy;
    o[1] = uz * vx - ux * vz;
    o[2] = ux * vy - uy * vx;
    return Math.hypot(o[0], o[1], o[2]);
  };
  for (const share of [0.3, 1, 1])
    for (let u = 0; u < V; u++) {
      if (fixed[u]) continue;
      const mine = (around[u] = around[u].filter((t) => !gone[t])), ring = new Set<number>();
      if (mine.length < 3) continue;
      for (const t of mine) for (let e = 0; e < 3; e++) if (tri[t * 3 + e] !== u) ring.add(tri[t * 3 + e]);
      // A plain fan: as many neighbours as triangles.
      if (ring.size !== mine.length) continue;
      let best = -1, least = Infinity;
      for (const v of ring) {
        if (n[u * 3] * n[v * 3] + n[u * 3 + 1] * n[v * 3 + 1] + n[u * 3 + 2] * n[v * 3 + 2] < agree) continue;
        let worst = 0;
        for (const t of mine) {
          const q = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]];
          if (q.includes(v)) continue;
          const la = face(q[0], q[1], q[2], A), m = q.map((w) => (w === u ? v : w)), lb = face(m[0], m[1], m[2], B);
          if (lb < 1e-9 || A[0] * B[0] + A[1] * B[1] + A[2] * B[2] < 0.9 * la * lb) { worst = Infinity; break; }
          let far = 0;
          for (const w of m) if (w !== v) far = Math.max(far, gap(p, v, w));
          if (far > longest * longest || lb < 0.12 * far) { worst = Infinity; break; }
          worst = Math.max(worst, Math.abs((p[u * 3] - p[v * 3]) * B[0] + (p[u * 3 + 1] - p[v * 3 + 1]) * B[1] + (p[u * 3 + 2] - p[v * 3 + 2]) * B[2]) / lb);
        }
        if (worst < least) (least = worst), (best = v);
      }
      if (best < 0 || least > eps * share) continue;
      // Two neighbours of both ends, no more: otherwise the skin would pinch.
      const other = new Set<number>();
      for (const t of around[best]) if (!gone[t]) for (let e = 0; e < 3; e++) other.add(tri[t * 3 + e]);
      let both = 0;
      for (const w of ring) if (w !== best && other.has(w)) both++;
      if (both !== 2) continue;
      for (const t of mine) {
        let had = false;
        for (let e = 0; e < 3; e++) if (tri[t * 3 + e] === best) had = true;
        if (had) gone[t] = 1;
        else {
          for (let e = 0; e < 3; e++) if (tri[t * 3 + e] === u) tri[t * 3 + e] = best;
          around[best].push(t);
        }
      }
      fixed[u] = 1;
    }
  const id = new Int32Array(V).fill(-1), out: Skin = { p: [], i: [] }, on: number[] = [];
  for (let t = 0; t < T; t++) {
    if (gone[t]) continue;
    for (let e = 0; e < 3; e++) {
      const v = tri[t * 3 + e];
      if (id[v] < 0) (id[v] = out.p.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]) / 3 - 1), on.push(n[v * 3], n[v * 3 + 1], n[v * 3 + 2]);
      out.i.push(id[v]);
    }
  }
  return { s: out, n: on };
}
