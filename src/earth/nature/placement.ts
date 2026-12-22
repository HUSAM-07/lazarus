import { DataTexture, LinearFilter, RedFormat, RGFormat, UnsignedByteType } from "three";
import { Simplex3 } from "../../engine/noise";
import { EARTH, FIELD, graded, inland, riverDistance } from "../layout";
import type { EarthCtx, HeightField } from "../types";

/**
 * Where every tree stands. There is no list of trees: the world is a grid of
 * 7 m squares, and square (i, j) always holds the same tree (or none), worked
 * out from an integer hash of (i, j). The vertex shader and the CPU run the
 * same hash on the same maps, so the far forest needs no memory, no
 * generation and no streaming, and the few hundred real meshes near you stand
 * exactly where their impostors stood.
 *
 * Thinning with distance follows "Stochastic Simplification of Aggregate
 * Detail" (Cook et al., 2007): squares whose i and j are both even survive to
 * 2.8 km, both multiples of 4 to 7 km; the others shrink away one by one while
 * the survivors widen to cover for them.
 */
export const SPACING = 7;
/** Texels of the cover maps: 32 m near, 512 m outside the inner square. */
const N = 1024, M = 512;

export interface Tree {
  x: number;
  y: number;
  z: number;
  /** Height (m) and girth against the model's own proportions. */
  h: number;
  w: number;
  yaw: number;
  /** 0–2 conifers, 3–5 broadleaf. */
  kind: number;
  /** 0..1: colour variation; how closed the forest is here. */
  tint: number;
  density: number;
}

const near = new Uint8Array(N * N * 2), far = new Uint8Array(M * M);
/** R: chance of a tree in a square. G: grass. */
export const coverTexture = new DataTexture(near, N, N, RGFormat, UnsignedByteType);
export const farCoverTexture = new DataTexture(far, M, M, RedFormat, UnsignedByteType);
for (const t of [coverTexture, farCoverTexture]) t.minFilter = t.magFilter = LinearFilter;

let field: HeightField;

/** Ask the terrain once where forest grows (a million questions, sliced), roughen the edges, and add lone trees in the fields. */
export async function bakeCover(ctx: EarthCtx) {
  field = ctx.height;
  const noise = new Simplex3(EARTH.seed + 5);
  for (let j = 0; j < N; j++) {
    const z = ((j + 0.5) / N - 0.5) * EARTH.innerSize;
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N - 0.5) * EARTH.innerSize, o = (j * N + i) * 2;
      const land = inland(x, z);
      if (land < -60) continue;
      const y = field.heightAt(x, z);
      if (y < 1.5) continue;
      const g = graded(x, z), river = riverDistance(x, z);
      let d = field.forestAt(x, z);
      if (d > 0.01) d *= 0.86 + 0.42 * noise.noise(x / 95, z / 95, 3);
      const onField = Math.abs(x - FIELD.center.x) < FIELD.half.x + 250 && Math.abs(z - FIELD.center.z) < FIELD.half.z + 120;
      const wild = g < 0.05 && river > 25 && y < 1500;
      // Copses and lone trees out in the open.
      if (wild && !onField && d < 0.3) d = Math.max(d, 0.012 + 0.5 * Math.max(0, noise.noise(x / 210, z / 210, 9) - 0.62));
      near[o] = Math.round(255 * Math.max(0, Math.min(1, onField ? 0 : d)));
      const slope = Math.hypot(field.heightAt(x + 14, z) - y, field.heightAt(x, z + 14) - y) / 14;
      const grass = (onField || g < 0.35 ? 1 : 0) * (river > 12 ? 1 : 0) * Math.min(1, (y - 2) / 3) * Math.max(0, 1 - Math.max(0, slope - 0.45) / 0.3) * Math.max(0, Math.min(1, (1650 - y) / 300));
      near[o + 1] = Math.round(255 * Math.max(0, grass));
    }
    if (j % 4 === 3) await ctx.breathe();
  }
  for (let j = 0; j < M; j++) {
    for (let i = 0; i < M; i++) {
      const x = ((i + 0.5) / M - 0.5) * EARTH.outerSize, z = ((j + 0.5) / M - 0.5) * EARTH.outerSize;
      far[j * M + i] = Math.round(255 * Math.max(0, Math.min(1, field.forestAt(x, z))));
    }
    if (j % 8 === 7) await ctx.breathe();
  }
  coverTexture.needsUpdate = farCoverTexture.needsUpdate = true;
}

/** Bilinear read of a map, as the GPU does it. */
function read(map: Uint8Array, n: number, stride: number, size: number, x: number, z: number, channel = 0) {
  const u = Math.max(0, Math.min(n - 1.0001, (x / size + 0.5) * n - 0.5)), v = Math.max(0, Math.min(n - 1.0001, (z / size + 0.5) * n - 0.5));
  const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, o = (j * n + i) * stride + channel, e = i + 1 < n ? stride : 0, s = j + 1 < n ? n * stride : 0;
  return ((map[o] * (1 - f) + map[o + e] * f) * (1 - g) + (map[o + s] * (1 - f) + map[o + s + e] * f) * g) / 255;
}
export function treeDensity(x: number, z: number) {
  const inner = Math.max(Math.abs(x), Math.abs(z)) < EARTH.innerSize * 0.498;
  return inner ? read(near, N, 2, EARTH.innerSize, x, z) : read(far, M, 1, EARTH.outerSize, x, z);
}

/** How grassy it is, 0..1. */
export const grassAt = (x: number, z: number) => (Math.max(Math.abs(x), Math.abs(z)) < EARTH.innerSize * 0.498 ? read(near, N, 2, EARTH.innerSize, x, z, 1) : 0);

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** pcg2d (Jarzynski & Olano 2020): two random words from two integers; the results land in `hx`, `hy`. */
export let hx = 0, hy = 0;
export function pcg(x: number, y: number) {
  x = (Math.imul(x, 1664525) + 1013904223) | 0;
  y = (Math.imul(y, 1664525) + 1013904223) | 0;
  x = (x + Math.imul(y, 1664525)) | 0;
  y = (y + Math.imul(x, 1664525)) | 0;
  x ^= x >>> 16;
  y ^= y >>> 16;
  x = (x + Math.imul(y, 1664525)) | 0;
  y = (y + Math.imul(x, 1664525)) | 0;
  hx = (x ^ (x >>> 16)) >>> 0;
  hy = (y ^ (y >>> 16)) >>> 0;
}

/** The tree in square (i, j), or false. Same arithmetic as `TREE_GLSL`. */
export function treeAt(i: number, j: number, out: Tree): boolean {
  pcg(i, j);
  const ax = hx, ay = hy;
  const x = (i + 0.5 + ((ax & 0xffff) / 65535 - 0.5) * 0.85) * SPACING, z = (j + 0.5 + ((ax >>> 16) / 65535 - 0.5) * 0.85) * SPACING;
  const d = treeDensity(x, z);
  if ((ay & 0xffff) / 65535 >= d) return false;
  pcg(ax, ay);
  const y = field.heightAt(x, z), size = (ay >>> 16) / 65535, s = (hx >>> 16) / 65535, v = (hy & 0xffff) / 65535;
  const conifer = s < 0.14 + 0.86 * smooth(70, 330, y + 90 * (Math.sin(x / 390) + Math.sin(z / 310)));
  const hard = smooth(900, 1450, y);
  out.x = x;
  out.y = y;
  out.z = z;
  out.kind = Math.min(2, Math.floor(v * 3)) + (conifer ? 0 : 3);
  out.h = (conifer ? 15 + 15 * size : 10 + 9 * size) * (1 - 0.5 * hard) * (0.72 + 0.28 * Math.min(1, d * 2.5));
  out.w = 0.88 + 0.3 * (v * 7 - Math.floor(v * 7));
  out.yaw = ((hx & 0xffff) / 65535) * 6.2831853;
  out.tint = (hy >>> 16) / 65535;
  out.density = d;
  return true;
}

export const coverUniforms = { cNear: { value: coverTexture }, cFar: { value: farCoverTexture } };

/** Needs GROUND_GLSL first. `treeAt(ivec2, out …)`: false where the square is empty. */
export const TREE_GLSL = /* glsl */ `
uniform sampler2D cNear;
uniform sampler2D cFar;
vec2 coverAt(vec2 p) {
  vec2 u = p / ${EARTH.innerSize.toFixed(1)};
  if (max(abs(u.x), abs(u.y)) < 0.498) return textureLod(cNear, u + 0.5, 0.0).rg;
  return vec2(textureLod(cFar, p / ${EARTH.outerSize.toFixed(1)} + 0.5, 0.0).r, 0.0);
}
uvec2 pcg2d(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  return v ^ (v >> 16u);
}
vec2 halves(uint w) { return vec2(float(w & 0xffffu), float(w >> 16u)) / 65535.0; }
struct Tree { vec3 pos; float h; float w; float yaw; int kind; float tint; float density; float lot; };
bool treeAt(ivec2 ij, out Tree t) {
  uvec2 a = pcg2d(uvec2(ij));
  vec2 p = (vec2(ij) + 0.5 + (halves(a.x) - 0.5) * 0.85) * ${SPACING.toFixed(1)};
  vec2 r = halves(a.y);
  t.density = coverAt(p).r;
  if (r.x >= t.density) return false;
  uvec2 b = pcg2d(a);
  vec2 s = halves(b.x), v = halves(b.y);
  float y = groundHeight(p);
  bool conifer = s.y < 0.14 + 0.86 * smoothstep(70.0, 330.0, y + 90.0 * (sin(p.x / 390.0) + sin(p.y / 310.0)));
  t.pos = vec3(p.x, y, p.y);
  t.kind = min(2, int(v.x * 3.0)) + (conifer ? 0 : 3);
  t.h = (conifer ? 15.0 + 15.0 * r.y : 10.0 + 9.0 * r.y) * (1.0 - 0.5 * smoothstep(900.0, 1450.0, y)) * (0.72 + 0.28 * min(1.0, t.density * 2.5));
  t.w = 0.88 + 0.3 * fract(v.x * 7.0);
  t.yaw = s.x * 6.2831853;
  t.tint = v.y;
  t.lot = fract(v.y * 17.0 + s.x);
  return true;
}
`;
