import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, RGFormat, UnsignedByteType } from "three";
import { LAND, RANGES, WATER } from "./geography";
import { along, ARC, lonLat } from "./globe";

/** The strip of planet the route crosses, as (a, b) on the globe: its corner and size (rad). The horizon at 33 km is 0.22 off. */
export const STRIP = { a: -0.27, b: -0.29, w: ARC + 0.54, h: 0.58 };
type Breathe = () => Promise<void>;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Red: land, blurred by a few km, so a shader can put the coast where the edge crosses a half and roughen it. Green: the same, wide, for shelves. */
export async function coastMap(breathe: Breathe) {
  const w = 4096, h = 1024, canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const fill = (shape: readonly number[], colour: string) => {
    g.fillStyle = colour;
    g.beginPath();
    for (let i = 0; i < shape.length; i += 2) {
      const j = (i + 2) % shape.length, n = Math.max(1, Math.ceil(Math.hypot(shape[j] - shape[i], shape[j + 1] - shape[i + 1])));
      for (let k = 0; k < n; k++) {
        const [a, b] = along(shape[i] + ((shape[j] - shape[i]) * k) / n, shape[i + 1] + ((shape[j + 1] - shape[i + 1]) * k) / n);
        g.lineTo(((a - STRIP.a) / STRIP.w) * w, ((b - STRIP.b) / STRIP.h) * h);
      }
    }
    g.fill();
  };
  g.fillRect(0, 0, w, h);
  for (const s of LAND) fill(s, "#fff");
  for (const s of WATER) fill(s, "#000");
  await breathe();
  const px = g.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h * 2);
  let from = new Float32Array(w * h), to = new Float32Array(w * h);
  for (let i = 0; i < from.length; i++) from[i] = px[i * 4];
  // Box blurs, each writing its result on its side: two make a round one.
  const blur = async (r: number, bw: number, bh: number) => {
    for (let y = 0; y < bh; y++) {
      let sum = 0;
      const row = y * bw;
      for (let i = -r; i <= r; i++) sum += from[row + Math.max(0, Math.min(bw - 1, i))];
      for (let x = 0; x < bw; x++) {
        to[x * bh + y] = sum / (2 * r + 1);
        sum += from[row + Math.min(bw - 1, x + r + 1)] - from[row + Math.max(0, x - r)];
      }
      if ((y & 127) === 127) await breathe();
    }
    [from, to] = [to, from];
  };
  for (const [r, ch] of [[3, 0], [14, 1]] as const) {
    for (let k = 0; k < 2; k++) (await blur(r, w, h), await blur(r, h, w));
    for (let i = 0; i < from.length; i++) data[i * 2 + ch] = from[i] + 0.5;
    await breathe();
  }
  const tex = new DataTexture(data, w, h, RGFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/** Height, dryness, cold and cloud cover, coarse. */
export async function climateMap(breathe: Breathe) {
  const w = 768, h = 192, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [lon, lat] = lonLat(STRIP.a + ((x + 0.5) / w) * STRIP.w, STRIP.b + ((y + 0.5) / h) * STRIP.h), i = (y * w + x) * 4, k = Math.cos(lat * 0.01745);
      let high = 0;
      for (const [top, wide, line] of RANGES)
        for (let j = 2; j < line.length; j += 2) {
          const ax = line[j - 2], ay = line[j - 1], dx = (line[j] - ax) * k, dy = line[j + 1] - ay, px = (lon - ax) * k, py = lat - ay;
          const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))), d = Math.hypot(px - dx * t, py - dy * t) / wide;
          if (d < 2.2) high = Math.max(high, top * Math.exp(-d * d * 1.3));
        }
      // Desert south of Anatolia and east of the Levant; dry steppe north of the Caspian; green rims on the Black Sea and the Caspian's south shore.
      const south = (1 - smooth(31.5, 38.5, lat + high * 1.5)) * smooth(29, 36, lon + Math.max(0, 32 - lat) * 2), steppe = 0.62 * smooth(40, 50, lon) * (1 - smooth(47, 53, lat));
      const table = 0.5 * smooth(30, 34, lon) * (1 - smooth(39.5, 41.5, lat)), dry = Math.max(south, steppe * (1 - smooth(0.3, 0.8, high) * 0.5), table);
      const ice = lon > -57 && lon < -20 && lat > 59.5, cold = Math.max(ice ? 0.75 + high * 0.4 : 0, smooth(50, 76, lat) * 0.62 + high * 0.42 - (lon > -12 && lon < 40 ? 0.16 : 0));
      const sea = lon < -8 || (lon < 8 && lat > 51), cover = (sea ? 0.6 : 0.42) * smooth(26, 47, lat) * (1 - dry * 0.75) + 0.12 * high * (1 - dry) - 0.12 * smooth(-66, -76, lon);
      data[i] = 255 * high;
      data[i + 1] = 255 * dry;
      data[i + 2] = 255 * Math.min(1, Math.max(0, cold));
      data[i + 3] = 255 * Math.min(1, Math.max(0.02, cover));
    }
    if ((y & 7) === 7) await breathe();
  }
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const hash = (x: number, y: number, s: number) => {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483629);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
/** Repeating noise: red soft fbm, green ridges, blue puffs (billows), alpha fine grain. Each spread over the full 0..1. */
export async function noiseMap(breathe: Breathe) {
  const n = 512, data = new Uint8Array(n * n * 4), f = [0, 1, 2, 3].map(() => new Float32Array(n * n));
  const octave = async (p: number, seed: number, use: (i: number, v: number) => void) => {
    const grid = new Float32Array(p * p);
    for (let i = 0; i < grid.length; i++) grid[i] = hash(i % p, (i / p) | 0, seed);
    const k = p / n;
    for (let y = 0; y < n; y++) {
      const v = y * k, y0 = v | 0, fy = v - y0, sy = fy * fy * (3 - 2 * fy), r0 = y0 * p, r1 = ((y0 + 1) % p) * p;
      for (let x = 0; x < n; x++) {
        const u = x * k, x0 = u | 0, x1 = (x0 + 1) % p, fx = u - x0, sx = fx * fx * (3 - 2 * fx);
        const a = grid[r0 + x0], b = grid[r1 + x0];
        use(y * n + x, a + (grid[r0 + x1] - a) * sx + (b + (grid[r1 + x1] - b) * sx - a - (grid[r0 + x1] - a) * sx) * sy);
      }
    }
    await breathe();
  };
  for (let o = 0, p = 5, a = 1; o < 6; o++, p *= 2, a *= 0.55) {
    await octave(p, 11 + o, (i, v) => void (f[0][i] += a * v));
    await octave(p, 41 + o, (i, v) => void (f[1][i] += a * (1 - Math.abs(2 * v - 1))));
    await octave(p * 2, 71 + o, (i, v) => void (f[2][i] += a * Math.abs(2 * v - 1)));
    if (o < 3) await octave(p * 13, 91 + o, (i, v) => void (f[3][i] += a * v));
  }
  for (let c = 0; c < 4; c++) {
    // Equalise: "above 1 − x" is then true of a share x of the map, so cover means cover.
    const v = f[c], bins = new Float64Array(2048);
    let lo = Infinity, hi = -Infinity;
    for (const x of v) (lo = Math.min(lo, x)), (hi = Math.max(hi, x));
    const k = 2047 / (hi - lo);
    for (const x of v) bins[((x - lo) * k) | 0]++;
    for (let i = 1; i < 2048; i++) bins[i] += bins[i - 1];
    for (let i = 0; i < v.length; i++) data[i * 4 + c] = (255 * bins[((v[i] - lo) * k) | 0]) / v.length;
    await breathe();
  }
  const tex = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}
