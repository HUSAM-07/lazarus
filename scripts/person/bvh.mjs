// Rays against triangles: laying details on the cloth, and ambient occlusion.
export function bvh(pos, idx) {
  const n = idx.length / 3, order = Uint32Array.from({ length: n }, (_, i) => i), cx = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) cx[t * 3 + k] = (pos[idx[t * 3] * 3 + k] + pos[idx[t * 3 + 1] * 3 + k] + pos[idx[t * 3 + 2] * 3 + k]) / 3;
  const box = new Float32Array(n * 2 * 6), left = new Int32Array(n * 2), count = new Int32Array(n * 2);
  let nodes = 1;
  const build = (id, a, b) => {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cl = [1e9, 1e9, 1e9], ch = [-1e9, -1e9, -1e9];
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { const c = cx[order[i] * 3 + k]; cl[k] = Math.min(cl[k], c); ch[k] = Math.max(ch[k], c); for (let q = 0; q < 3; q++) { const v = pos[idx[order[i] * 3 + q] * 3 + k]; lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); } }
    box.set([...lo, ...hi], id * 6);
    if (b - a <= 4) { left[id] = a; count[id] = b - a; return; }
    const ax = [0, 1, 2].sort((p, q) => ch[q] - cl[q] - (ch[p] - cl[p]))[0], s = order.subarray(a, b);
    s.sort((p, q) => cx[p * 3 + ax] - cx[q * 3 + ax]);
    const m = (a + b) >> 1, l = nodes; nodes += 2; left[id] = l; count[id] = 0;
    build(l, a, m); build(l + 1, m, b);
  };
  build(0, 0, n);
  const st = new Int32Array(128), hit = { t: 0, tri: -1, u: 0, v: 0 };
  /** First hit within `far` (or any hit, when `any`); null if none. The result object is reused. */
  return (ox, oy, oz, dx, dy, dz, far = 1e9, any = false) => {
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let sp = 1, best = far; hit.tri = -1; st[0] = 0;
    while (sp) {
      const id = st[--sp], b = id * 6;
      const ax = (box[b] - ox) * ix, bx = (box[b + 3] - ox) * ix, ay = (box[b + 1] - oy) * iy, by = (box[b + 4] - oy) * iy, az = (box[b + 2] - oz) * iz, bz = (box[b + 5] - oz) * iz;
      const t0 = Math.max(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz), 0), t1 = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz));
      if (t0 > t1 || t0 > best) continue;
      if (!count[id]) { st[sp++] = left[id]; st[sp++] = left[id] + 1; continue; }
      for (let i = left[id]; i < left[id] + count[id]; i++) {
        const t = order[i], a = idx[t * 3] * 3, q = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
        const e1x = pos[q] - pos[a], e1y = pos[q + 1] - pos[a + 1], e1z = pos[q + 2] - pos[a + 2], e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-16) continue;
        const inv = 1 / det, tx = ox - pos[a], ty = oy - pos[a + 1], tz = oz - pos[a + 2], u = (tx * px + ty * py + tz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (d > 1e-6 && d < best) { best = d; hit.t = d; hit.tri = t; hit.u = u; hit.v = v; if (any) return hit; }
      }
    }
    return hit.tri < 0 ? null : hit;
  };
}
/** Cosine-weighted openness of every vertex among `soup` (posed positions), looking no further than `far`. */
export function openness(pos, nor, ray, { rays = 48, far = 0.22, lift = 0.0015 } = {}) {
  const n = pos.length / 3, ao = new Float32Array(n), dirs = Array.from({ length: rays }, (_, i) => { const r = Math.sqrt((i + 0.5) / rays), p = i * 2.399963; return [r * Math.cos(p), r * Math.sin(p), Math.sqrt(1 - r * r)]; });
  for (let i = 0; i < n; i++) {
    const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2], s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
    const t = [1 + s * nx * nx * a, s * b, -s * nx], u = [b, s + ny * ny * a, -ny];
    let o = 0;
    const up = typeof lift === "function" ? lift(i) : lift, ox = pos[i * 3] + nx * up, oy = pos[i * 3 + 1] + ny * up, oz = pos[i * 3 + 2] + nz * up;
    for (const d of dirs) { const h = ray(ox, oy, oz, t[0] * d[0] + u[0] * d[1] + nx * d[2], t[1] * d[0] + u[1] * d[1] + ny * d[2], t[2] * d[0] + u[2] * d[1] + nz * d[2], far); o += h ? (h.t / far) ** 0.7 : 1; }
    ao[i] = o / rays;
  }
  return ao;
}
