import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RedFormat, RepeatWrapping, RGFormat, UnsignedByteType } from "three";
import { inland, mountain } from "../layout";

/**
 * Where the clouds are, as two small maps made on the CPU (so the game can ask
 * them too): a tiling field of convection cells that drifts with the wind, and
 * a fixed map of the region saying how much of it may show.
 */
export const DECK = {
  /** The cumulus slab (m). Everything outside costs nothing. */
  bottom: 1350,
  top: 3700,
  /** One repeat of the cell field, and the side of the region map (m). */
  cellTile: 65536,
  regionSize: 131072,
  cirrus: 9000,
  /** Wind (m/s): a light westerly, so clouds drift in over New Jersey and out to sea. */
  wind: { x: 9, z: -4 },
} as const;
export const CELL_RES = 512;
export const REGION_RES = 256;

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise, `p` cells per repeat. */
function noise(u: number, v: number, p: number, s: number) {
  const x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi, sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p, x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
/** Distance to the nearest of `p`×`p` scattered points, 0..~1. */
function cells(u: number, v: number, p: number, s: number) {
  const x = u * p, y = v * p, xi = Math.floor(x), yi = Math.floor(y);
  let best = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, wx = ((cx % p) + p) % p, wy = ((cy % p) + p) % p;
      const dx = cx + hash(wx, wy, s) - x, dy = cy + hash(wx, wy, s + 1) - y;
      best = Math.min(best, dx * dx + dy * dy);
    }
  return Math.sqrt(best);
}

/** How much of the sky the deck may cover here (0..1), and how tall it may grow (0..1). */
export function region(x: number, z: number, out: [number, number]) {
  const shore = inland(x, z), hills = mountain(x, z);
  const sea = smooth(1500, 9000, -shore);
  let cover = 0.34 + 0.2 * sea + 0.3 * smooth(0.05, 0.6, hills);
  let tall = 0.5 + 0.35 * sea + 0.45 * smooth(0.1, 0.7, hills);
  // The Highlands you see up the Hudson keep broken, low cloud, so their ridges stand clear behind the city; the heavy deck is beyond.
  const front = smooth(0.02, 0.3, hills) * (1 - smooth(17000, 29000, Math.hypot(x * 0.7, z)));
  cover += (0.22 - cover) * front;
  tall += (0.4 - tall) * front;
  // Open sky over the harbour, Manhattan and the way in from the south, stretched west: the sun is 20° up, so the
  // clouds that would shade the city stand 4–10 km that way.
  const clear = 1 - smooth(0.55, 1.15, Math.hypot((x + 2600) / 12500, (z - 2500) / 13500));
  cover += (0.10 - cover) * clear;
  tall += (0.25 - tall) * clear;
  out[0] = cover;
  out[1] = Math.min(1, tall);
}

export async function bakeCells(breathe: () => Promise<void>) {
  const n = CELL_RES, f = new Float32Array(n * n), data = new Uint8Array(n * n * 2);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n;
      // 64 km / 5: weather systems; / 13: groups (5 km); / 26 and 61: the single clouds (2.5 and 1 km).
      f[y * n + x] = 0.5 * noise(u, v, 5, 3) + 0.62 * noise(u, v, 13, 11) + 0.55 * (1 - cells(u, v, 26, 21)) + 0.16 * (1 - cells(u, v, 61, 31));
    }
    if ((y & 7) === 7) await breathe();
  }
  // Equalise: afterwards "value > 1 − c" is true over exactly a share c of the map, so coverage means what it says.
  let lo = Infinity, hi = -Infinity;
  for (const v of f) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  const bins = new Float64Array(2048), k = 2047 / (hi - lo);
  for (const v of f) bins[((v - lo) * k) | 0]++;
  for (let i = 1; i < 2048; i++) bins[i] += bins[i - 1];
  for (let i = 0; i < f.length; i++) data[i * 2] = (255 * bins[((f[i] - lo) * k) | 0]) / f.length;
  await breathe();
  // Second channel: the first blurred over ~2 km (two box passes each way), the size of the group a cloud belongs to.
  let a = new Float32Array(n * n), b = new Float32Array(n * n);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 2];
  const R = 6;
  for (let pass = 0; pass < 4; pass++) {
    // Each pass blurs along x and writes transposed, so four passes are x, y, x, y.
    for (let y = 0; y < n; y++) {
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += a[y * n + ((i + n) % n)];
      for (let x = 0; x < n; x++) {
        b[x * n + y] = sum / (2 * R + 1);
        sum += a[y * n + ((x + R + 1) % n)] - a[y * n + ((x - R + n) % n)];
      }
    }
    [a, b] = [b, a];
    await breathe();
  }
  for (let i = 0; i < a.length; i++) data[i * 2 + 1] = a[i];
  return data;
}
export function cellTexture(data:Uint8Array<ArrayBuffer>){
  const tex = new DataTexture(data, CELL_RES, CELL_RES, RGFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return { data, tex };
}

export async function bakeRegion(breathe: () => Promise<void>) {
  const n = REGION_RES, data = new Uint8Array(n * n * 2), out: [number, number] = [0, 0];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      region(((x + 0.5) / n - 0.5) * DECK.regionSize, ((y + 0.5) / n - 0.5) * DECK.regionSize, out);
      data[(y * n + x) * 2] = 255 * out[0];
      data[(y * n + x) * 2 + 1] = 255 * out[1];
    }
    if ((y & 7) === 7) await breathe();
  }
  return data;
}
export function regionTexture(data:Uint8Array<ArrayBuffer>){
  const tex = new DataTexture(data, REGION_RES, REGION_RES, RGFormat, UnsignedByteType);
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return { data, tex };
}

/**
 * 64×64 blue noise by void-and-cluster (Ulichney 1993): neighbouring rays start
 * at well-spread depths, so the error of few steps is fine grain, not blotches.
 */
export async function bakeBlueNoise(breathe: () => Promise<void>) {
  const n = 64, m = n * n, energy = new Float32Array(m), on = new Uint8Array(m), rank = new Uint8Array(m), R = 6;
  const kernel: number[] = [];
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) kernel.push(Math.exp(-(i * i + j * j) / (2 * 1.5 * 1.5)));
  // Start from a sprinkle of tiny differences so ties break at random.
  for (let i = 0; i < m; i++) energy[i] = hash(i, 7, 99) * 1e-3;
  for (let r = 0; r < m; r++) {
    let best = -1, e = Infinity;
    for (let i = 0; i < m; i++) if (!on[i] && energy[i] < e) (e = energy[i]), (best = i);
    on[best] = 1;
    rank[best] = (r * 256) / m;
    const x = best % n, y = (best / n) | 0;
    for (let j = -R, k = 0; j <= R; j++) for (let i = -R; i <= R; i++, k++) energy[((y + j + n) % n) * n + ((x + i + n) % n)] += kernel[k];
    if ((r & 255) === 255) await breathe();
  }
  return rank;
}
export function blueTexture(rank:Uint8Array<ArrayBuffer>){
  const tex = new DataTexture(rank, 64, 64, RedFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = tex.minFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
