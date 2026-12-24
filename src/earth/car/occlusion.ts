import { SPEC } from "./spec";
import type { Group, Parts } from "./build";
import { KIND, type Part } from "./bag";

/**
 * How much of the sky each point of the car sees (cosine-weighted), worked out once against a 3 cm voxel copy of
 * itself: dark wheel wells, footwells and seams, bright bonnet. The road closes off what lies below. Glass lets light in.
 */
const CELL = 0.03, LO = [-1.14, 0, -2.34] as const, NX = 76, NY = 46, NZ = 160, RAYS = 40, REACH = 1.3;

export function shade(mesh: Parts) {
  const grid = new Uint8Array(NX * NY * NZ);
  const wheels: [Exclude<Group, "outline">, number, number, number, number][] = [];
  for (const m of [1, -1]) wheels.push(["wheelF", m * SPEC.trackF, SPEC.radiusF, SPEC.front, m], ["wheelR", m * SPEC.trackR, SPEC.radiusR, SPEC.rear, m]);
  for (const g of ["shell", "door"] as const) fill(grid, mesh[g], 0, 0, 0, 1);
  for (const [g, x, y, z, m] of wheels) fill(grid, mesh[g], x, y, z, m);
  const dirs = sphere(RAYS * 2);
  for (const g of ["shell", "door", "glass", "doorGlass"] as const) see(grid, mesh[g], 0, 0, 0, dirs);
  see(grid, mesh.wheelF, SPEC.trackF, SPEC.radiusF, SPEC.front, dirs, true);
  see(grid, mesh.wheelR, SPEC.trackR, SPEC.radiusR, SPEC.rear, dirs, true);
  see(grid, mesh.brakeF, SPEC.trackF, SPEC.radiusF, SPEC.front, dirs);
  see(grid, mesh.brakeR, SPEC.trackR, SPEC.radiusR, SPEC.rear, dirs);
}

function fill(grid: Uint8Array, m: Part, ox: number, oy: number, oz: number, side: number) {
  const put = (x: number, y: number, z: number) => {
    const i = Math.floor((x * side + ox - LO[0]) / CELL), j = Math.floor((y + oy - LO[1]) / CELL), k = Math.floor((z * side + oz - LO[2]) / CELL);
    if (i >= 0 && j >= 0 && k >= 0 && i < NX && j < NY && k < NZ) grid[(k * NY + j) * NX + i] = 1;
  };
  for (let t = 0; t < m.i.length; t += 3) {
    const a = m.i[t] * 3, b = m.i[t + 1] * 3, c = m.i[t + 2] * 3, kind = m.look[m.i[t] * 4 + 3];
    if (kind === KIND.Blur || kind === KIND.Lens) continue;
    const l = Math.max(Math.hypot(m.p[b] - m.p[a], m.p[b + 1] - m.p[a + 1], m.p[b + 2] - m.p[a + 2]), Math.hypot(m.p[c] - m.p[a], m.p[c + 1] - m.p[a + 1], m.p[c + 2] - m.p[a + 2]), Math.hypot(m.p[c] - m.p[b], m.p[c + 1] - m.p[b + 1], m.p[c + 2] - m.p[b + 2])), n = Math.max(1, Math.ceil(l / (CELL * 0.7)));
    for (let u = 0; u <= n; u++) for (let v = 0; u + v <= n; v++) {
      const p = u / n, q = v / n, r = 1 - p - q;
      put(m.p[a] * r + m.p[b] * p + m.p[c] * q, m.p[a + 1] * r + m.p[b + 1] * p + m.p[c + 1] * q, m.p[a + 2] * r + m.p[b + 2] * p + m.p[c + 2] * q);
    }
  }
}
function sphere(n: number) {
  const d = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const y = 1 - (2 * k + 1) / n, r = Math.sqrt(1 - y * y), a = k * 2.399963;
    d.set([r * Math.cos(a), y, r * Math.sin(a)], k * 3);
  }
  return d;
}
/** `turning`: the part spins, so what one point of it sees is the mean over a turn; near enough, the mean over its radius. */
function see(grid: Uint8Array, m: Part, ox: number, oy: number, oz: number, dirs: Float32Array, turning = false) {
  const sum = new Float32Array(64), count = new Uint16Array(64), bin = (k: number) => Math.min(63, Math.floor(Math.hypot(m.p[k * 3 + 1], m.p[k * 3 + 2]) * 160));
  for (let k = 0; k < m.p.length / 3; k++) {
    const nx = m.n[k * 4] / 32767, ny = m.n[k * 4 + 1] / 32767, nz = m.n[k * 4 + 2] / 32767, x = m.p[k * 3] + ox + nx * CELL * 1.6, y = m.p[k * 3 + 1] + oy + ny * CELL * 1.6, z = m.p[k * 3 + 2] + oz + nz * CELL * 1.6;
    let open = 0, all = 0;
    for (let d = 0; d < dirs.length; d += 3) {
      const dx = dirs[d], dy = dirs[d + 1], dz = dirs[d + 2], w = dx * nx + dy * ny + dz * nz;
      if (w <= 0.05) continue;
      all += w;
      let clear = 1;
      for (let t = 0; t < REACH; t += CELL) {
        const i = Math.floor((x + dx * t - LO[0]) / CELL), j = Math.floor((y + dy * t - LO[1]) / CELL), q = Math.floor((z + dz * t - LO[2]) / CELL);
        if (j < 0) { clear = Math.min(1, 0.25 + t * 0.7); break; }
        if (i < 0 || q < 0 || i >= NX || j >= NY || q >= NZ) break;
        if (grid[(q * NY + j) * NX + i]) { clear = Math.min(0.5, t * 0.35); break; }
      }
      open += w * clear;
    }
    const v = all > 0 ? open / all : 1;
    if (turning) (sum[bin(k)] += v), count[bin(k)]++;
    else m.par[k * 4 + 2] = Math.round(255 * Math.min(1, v));
  }
  if (turning) for (let k = 0; k < m.p.length / 3; k++) m.par[k * 4 + 2] = Math.round(255 * (sum[bin(k)] / count[bin(k)]) ** 0.7);
}
