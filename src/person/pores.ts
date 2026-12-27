export const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Tiling 48³ noise: R smooth (6 cells), G smooth (16 cells), B pores (12 cells: distance to the nearest), A a random number per pore. */
export function poreNoise() {
  const N = 48, d = new Uint8Array(N * N * N * 4), grid = (n: number, seed: number) => Float32Array.from({ length: n * n * n }, (_, i) => hash(i, seed, 7));
  const a = grid(6, 1), b = grid(16, 2), P = 12, pt = Array.from({ length: P * P * P }, (_, i) => [hash(i, 3, 1), hash(i, 3, 2), hash(i, 3, 3), hash(i, 3, 4)]);
  const val = (g: Float32Array, n: number, x: number, y: number, z: number) => {
    const f = (v: number) => { const q = (v / N) * n, i = Math.floor(q), t = q - i; return [i % n, (i + 1) % n, t * t * (3 - 2 * t)]; };
    const [x0, x1, u] = f(x), [y0, y1, v] = f(y), [z0, z1, w] = f(z), at = (i: number, j: number, k: number) => g[i + n * (j + n * k)], l = (p: number, q: number, t: number) => p + (q - p) * t;
    return l(l(l(at(x0, y0, z0), at(x1, y0, z0), u), l(at(x0, y1, z0), at(x1, y1, z0), u), v), l(l(at(x0, y0, z1), at(x1, y0, z1), u), l(at(x0, y1, z1), at(x1, y1, z1), u), v), w);
  };
  let o = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    d[o++] = val(a, 6, x, y, z) * 255;
    d[o++] = val(b, 16, x, y, z) * 255;
    const qx = (x / N) * P, qy = (y / N) * P, qz = (z / N) * P, cx = Math.floor(qx), cy = Math.floor(qy), cz = Math.floor(qz);
    let best = 9, id = 0;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = pt[((cx + i + P) % P) + P * (((cy + j + P) % P) + P * ((cz + k + P) % P))], dx = cx + i + p[0] - qx, dy = cy + j + p[1] - qy, dz = cz + k + p[2] - qz, e = dx * dx + dy * dy + dz * dz;
      if (e < best) (best = e), (id = p[3]);
    }
    d[o++] = Math.min(1, Math.sqrt(best)) * 255;
    d[o++] = id * 255;
  }
  return d;
}
