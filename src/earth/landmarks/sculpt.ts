/** A distance field turned into a mesh by surface nets, with the light it can work out about itself: sky seen, sun reached. */
export interface Cast {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
  /** 0..1 per vertex. */
  sky: Float32Array;
  sun: Float32Array;
}
type Field = (x: number, y: number, z: number) => number;

/** Inside the box (lo, hi) at `h` metres. Blocks of cells the surface can't reach are skipped. `cut` limits what becomes mesh, not what throws shade. */
export function sculpt(f: Field, lo: readonly number[], hi: readonly number[], h: number, sun: readonly [number, number, number], cut: (d: number, y: number, x: number) => number = (d) => d): Cast {
  const B = 8, n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / h / B) * B + 1), [nx, ny, nz] = n, sx = nx, sxy = nx * ny;
  const v = new Float32Array(nx * ny * nz).fill(1e3);
  const live: number[] = [];
  const reach = h * B * 0.87 * 1.6; // folds make the field steeper than one
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    const x0 = lo[0] + (i + B / 2) * h, y0 = lo[1] + (j + B / 2) * h, c = cut(f(x0, y0, lo[2] + (k + B / 2) * h), y0, x0);
    if (Math.abs(c) > reach + 0.5) {
      if (c < 0) for (let z = k; z <= k + B; z++) for (let y = j; y <= j + B; y++) for (let x = i; x <= i + B; x++) if (v[x + y * sx + z * sxy] > 999) v[x + y * sx + z * sxy] = -1e3;
      continue;
    }
    live.push(i, j, k);
    for (let z = k; z <= k + B; z++) for (let y = j; y <= j + B; y++) for (let x = i; x <= i + B; x++) {
      const q = x + y * sx + z * sxy;
      if (Math.abs(v[q]) > 999) v[q] = cut(f(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h), lo[1] + y * h, lo[0] + x * h);
    }
  }
  const p: number[] = [], idx: number[] = [], id = new Int32Array(nx * ny * nz).fill(-1), at = [0, 0, 0];
  const cells = (visit: (x: number, y: number, z: number) => void) => {
    for (let b = 0; b < live.length; b += 3) for (let z = live[b + 2]; z < live[b + 2] + B; z++) for (let y = live[b + 1]; y < live[b + 1] + B; y++) for (let x = live[b]; x < live[b] + B; x++) visit(x, y, z);
  };
  cells((x, y, z) => {
    let mask = 0, m = 0;
    at[0] = at[1] = at[2] = 0;
    const o = x + y * sx + z * sxy;
    for (let c = 0; c < 8; c++) if (v[o + (c & 1) + ((c >> 1) & 1) * sx + (c >> 2) * sxy] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) return;
    for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) {
      const d = c | (1 << a);
      if (d === c || ((mask >> c) & 1) === ((mask >> d) & 1)) continue;
      const va = v[o + (c & 1) + ((c >> 1) & 1) * sx + (c >> 2) * sxy], vb = v[o + (d & 1) + ((d >> 1) & 1) * sx + (d >> 2) * sxy], t = va / (va - vb);
      at[0] += (c & 1) + (a === 0 ? t : 0), at[1] += ((c >> 1) & 1) + (a === 1 ? t : 0), at[2] += (c >> 2) + (a === 2 ? t : 0), m++;
    }
    id[o] = p.length / 3;
    p.push(lo[0] + (x + at[0] / m) * h, lo[1] + (y + at[1] / m) * h, lo[2] + (z + at[2] / m) * h);
  });
  const step = [1, sx, sxy];
  cells((x, y, z) => {
    const o = x + y * sx + z * sxy, inside = v[o] < 0;
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, c = (a + 2) % 3, q = [x, y, z];
      if (inside === v[o + step[a]] < 0 || q[b] === 0 || q[c] === 0) continue;
      const i0 = id[o], i1 = id[o - step[b]], i2 = id[o - step[b] - step[c]], i3 = id[o - step[c]];
      if (i0 < 0 || i1 < 0 || i2 < 0 || i3 < 0) continue;
      if (inside) idx.push(i0, i1, i2, i0, i2, i3);
      else idx.push(i0, i2, i1, i0, i3, i2);
    }
  });

  const N = p.length / 3, normal = new Float32Array(N * 3), sky = new Float32Array(N), lit = new Float32Array(N);
  // Directions of the hemisphere to feel for the sky in.
  const R = 0.5773, dirs = [[0, 1, 0], [R, R, R], [-R, R, R], [R, R, -R], [-R, R, -R], [0.94, 0.34, 0], [-0.94, 0.34, 0], [0, 0.34, 0.94], [0, 0.34, -0.94]];
  for (let i = 0; i < N; i++) {
    let x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    const e = h * 0.5;
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1, d = f(x, y, z);
    (gx /= l), (gy /= l), (gz /= l);
    // Nets sit a little inside round ridges: slide onto the surface.
    const s = Math.max(-0.4 * h, Math.min(0.4 * h, (d * 2 * e) / l));
    (x -= gx * s), (y -= gy * s), (z -= gz * s);
    p[i * 3] = x, p[i * 3 + 1] = y, p[i * 3 + 2] = z;
    normal[i * 3] = gx, normal[i * 3 + 1] = gy, normal[i * 3 + 2] = gz;
    const ox = x + gx * 0.12, oy = y + gy * 0.12, oz = z + gz * 0.12;
    let open = 0, all = 0;
    for (const q of dirs) {
      const w = q[0] * gx + q[1] * gy + q[2] * gz + 0.25;
      if (w <= 0) continue;
      all += w;
      let free = 1;
      for (let t = 0.25; t < 5; t *= 2) free = Math.min(free, 0.15 + (1.9 * f(ox + q[0] * t, oy + q[1] * t, oz + q[2] * t)) / t);
      open += w * Math.max(0, free);
    }
    sky[i] = all > 0 ? Math.min(1, open / all) : 0.3;
    let soft = 1;
    if (gx * sun[0] + gy * sun[1] + gz * sun[2] < 0) soft = 0;
    else for (let t = 0.15; t < 18 && soft > 0.02; ) {
      const q = f(ox + sun[0] * t, oy + sun[1] * t, oz + sun[2] * t);
      soft = Math.min(soft, 0.5 + (9 * q) / t);
      t += Math.max(0.12, Math.min(1.5, q * 0.7));
    }
    lit[i] = Math.max(0, Math.min(1, soft));
  }
  return { position: new Float32Array(p), normal, index: new Uint32Array(idx), sky, sun: lit };
}
