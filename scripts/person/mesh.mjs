// From a distance field to a mesh: sparse surface nets, projection to the true surface, field normals, ambient occlusion.
import { MeshoptSimplifier } from "../../node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js";
await MeshoptSimplifier.ready;

/** Naive surface nets on a grid of step h over box [x0,y0,z0,x1,y1,z1]; blocks far from the surface are never sampled. */
export function extract(f, box, h, { lip = 1.6 } = {}) {
  const B = 8, nx = Math.ceil((box[3] - box[0]) / h / B) * B + 1, ny = Math.ceil((box[4] - box[1]) / h / B) * B + 1, nz = Math.ceil((box[5] - box[2]) / h / B) * B + 1;
  const g = new Float32Array(nx * ny * nz).fill(1e9), at = (i, j, k) => i + nx * (j + ny * k), active = [];
  const reach = (B / 2) * h * 1.7321 * lip;
  for (let k = 0; k + 1 < nz; k += B) for (let j = 0; j + 1 < ny; j += B) for (let i = 0; i + 1 < nx; i += B) {
    const d = f(box[0] + (i + B / 2) * h, box[1] + (j + B / 2) * h, box[2] + (k + B / 2) * h);
    if (Math.abs(d) > reach) continue;
    active.push(i, j, k);
    for (let c = 0; c <= B; c++) for (let b = 0; b <= B; b++) for (let a = 0; a <= B; a++) {
      const q = at(i + a, j + b, k + c);
      if (g[q] === 1e9) g[q] = f(box[0] + (i + a) * h, box[1] + (j + b) * h, box[2] + (k + c) * h);
    }
  }
  const id = new Map(), pos = [], idx = [];
  const vert = (i, j, k) => {
    const key = at(i, j, k);
    let v = id.get(key);
    if (v !== undefined) return v;
    let n = 0, x = 0, y = 0, z = 0;
    const s = [0, 1].flatMap((c) => [0, 1].flatMap((b) => [0, 1].map((a) => g[at(i + a, j + b, k + c)])));
    for (let e = 0; e < 8; e++) for (const bit of [1, 2, 4]) {
      if (e & bit) continue;
      const p = s[e], q = s[e | bit];
      if ((p < 0) === (q < 0)) continue;
      const t = p / (p - q);
      x += (e & 1) + (bit === 1 ? t : 0); y += ((e >> 1) & 1) + (bit === 2 ? t : 0); z += ((e >> 2) & 1) + (bit === 4 ? t : 0); n++;
    }
    v = pos.length / 3;
    id.set(key, v);
    pos.push(box[0] + (i + x / n) * h, box[1] + (j + y / n) * h, box[2] + (k + z / n) * h);
    return v;
  };
  for (let a = 0; a < active.length; a += 3) {
    const [i0, j0, k0] = [active[a], active[a + 1], active[a + 2]];
    for (let k = k0; k < k0 + B; k++) for (let j = j0; j < j0 + B; j++) for (let i = i0; i < i0 + B; i++) {
      const s = g[at(i, j, k)];
      const quad = (o, p, q, r, flip) => { flip ? idx.push(o, q, p, o, r, q) : idx.push(o, p, q, o, q, r); };
      if (j > 0 && k > 0) { const e = g[at(i + 1, j, k)]; if (e < 1e8 && (s < 0) !== (e < 0)) quad(vert(i, j - 1, k - 1), vert(i, j, k - 1), vert(i, j, k), vert(i, j - 1, k), s >= 0); }
      if (i > 0 && k > 0) { const e = g[at(i, j + 1, k)]; if (e < 1e8 && (s < 0) !== (e < 0)) quad(vert(i - 1, j, k - 1), vert(i - 1, j, k), vert(i, j, k), vert(i, j, k - 1), s >= 0); }
      if (i > 0 && j > 0) { const e = g[at(i, j, k + 1)]; if (e < 1e8 && (s < 0) !== (e < 0)) quad(vert(i - 1, j - 1, k), vert(i, j - 1, k), vert(i, j, k), vert(i - 1, j, k), s >= 0); }
    }
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
/** Gradient by central differences → out[0..2] (unit); returns its raw length. */
export function grad(f, x, y, z, e, out) {
  const a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = Math.sqrt(a * a + b * b + c * c) || 1e-9;
  out[0] = a / l; out[1] = b / l; out[2] = c / l;
  return l / (2 * e);
}
/** Pull every vertex onto the zero set, then take normals from the field. */
export function project(m, f, e, steps = 3) {
  const n = new Float32Array(m.pos.length), g = [0, 0, 0], p = m.pos;
  for (let i = 0; i < p.length; i += 3) {
    for (let s = 0; s < steps; s++) {
      const l = grad(f, p[i], p[i + 1], p[i + 2], e, g), d = Math.max(-e * 1.5, Math.min(e * 1.5, f(p[i], p[i + 1], p[i + 2]) / Math.max(l, 0.35))) * 0.9;
      p[i] -= g[0] * d; p[i + 1] -= g[1] * d; p[i + 2] -= g[2] * d;
    }
    grad(f, p[i], p[i + 1], p[i + 2], e, g);
    n[i] = g[0]; n[i + 1] = g[1]; n[i + 2] = g[2];
  }
  m.nor = n;
  return m;
}
/** How open the sky is above each vertex: a few field samples out along the normal, near and far. */
export function occlude(m, f, scales) {
  const ao = new Float32Array(m.pos.length / 3), p = m.pos, n = m.nor;
  for (let i = 0; i < ao.length; i++) {
    let o = 0, w = 0;
    for (let s = 0; s < scales.length; s++) {
      const r = scales[s], d = f(p[i * 3] + n[i * 3] * r, p[i * 3 + 1] + n[i * 3 + 1] * r, p[i * 3 + 2] + n[i * 3 + 2] * r), k = 1 / (1 + s * 0.35);
      o += k * Math.max(0, Math.min(1, 1 - d / r)); w += k;
    }
    ao[i] = Math.max(0, 1 - o / w);
  }
  m.ao = ao;
  return m;
}
/** Smooth vertex normals from the triangles (area weighted). */
export function faceNormals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const q of [a, b, c]) (n[q] += x), (n[q + 1] += y), (n[q + 2] += z);
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
/** Fewer triangles where the surface (and `attr`, `na` floats a vertex) allows. Vertices keep their numbers. */
export function simplify(m, triangles, { attr = null, weights = [], error = 0.05, lock = null, flags = [] } = {}) {
  const t = Math.min(m.idx.length, triangles * 3);
  return (attr
    ? MeshoptSimplifier.simplifyWithAttributes(m.idx, m.pos, 3, attr, weights.length, weights, lock, t, error, flags)
    : MeshoptSimplifier.simplify(m.idx, m.pos, 3, t, error, flags))[0];
}
/** Drop unused vertices: returns the list of old indices kept, and rewrites the index buffers given. */
export function compact(count, ...indices) {
  const map = new Int32Array(count).fill(-1), keep = [];
  for (const idx of indices) for (let i = 0; i < idx.length; i++) { let v = map[idx[i]]; if (v < 0) { v = map[idx[i]] = keep.length; keep.push(idx[i]); } idx[i] = v; }
  return keep;
}
