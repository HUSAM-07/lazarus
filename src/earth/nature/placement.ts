import { DataTexture, LinearFilter, RedFormat, RGFormat, UnsignedByteType } from "three";
import { Simplex3 } from "../../engine/noise";
import { paved } from "../airport/paving";
import { GATE_HALF, GATE_LINE } from "../airport/plan";
import { curve } from "../city/geo";
import { BRIDGES, EARTH, FIELD, graded, HIGHWAY, inland, type P2, PARK_LAND, riverDistance, toGrid } from "../layout";
import { PARK_H, PARK_W } from "../terrain/park";
import { PARK_GLSL, parkMap, parkTexture } from "../terrain/parkMap";
import { beach, marsh } from "../terrain/place";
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
/** Where Idlewild and the road to it are paved, 4 m a texel: no blade grows there. */
const FW = 1024, FH = 384, FT = 4;
const paving = new Uint8Array(FW * FH);
const pavingTexture = new DataTexture(paving, FW, FH, RedFormat, UnsignedByteType);
for (const t of [coverTexture, farCoverTexture, pavingTexture]) t.minFilter = t.magFilter = LinearFilter;

let field: HeightField;

/** The gate road and the highway as they are drawn: curves, up to 20 m off the straight lines between their corners. */
const GATE: readonly P2[] = GATE_LINE.map(([x, z]) => ({ x, z })), VIADUCT = curve(HIGHWAY, 40);
const pieces = (r: readonly P2[]) => r.slice(1).map((q, i) => [r[i], q] as const);
const apart = (x: number, z: number, [a, b]: readonly [P2, P2]) => {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
};
/** Roads that run through gardens, some of them lower than a tree is tall: the airport's, the viaduct, and the bridges' approaches. */
const ROADS: readonly (readonly [P2, P2])[] = [
  ...pieces(GATE), ...pieces(VIADUCT),
  ...BRIDGES.map((b) => [b.a, b.b] as const),
];
/** Is a road closer than 55 m? That is 12 m of road, 10 of crown and a 32 m texel. */
function byRoad(x: number, z: number) {
  for (const r of ROADS) if (apart(x, z, r) < 55 * 55) return true;
  return false;
}
/** On the gate road, or the first 120 m of the highway, whose deck starts lower than the grass is tall (its other end is in paved Queens). */
const GATE_PIECES = pieces(GATE), FOOT = pieces(VIADUCT.slice(0, 4));
function onRoad(x: number, z: number) {
  if (x > GATE[0].x + 10 || x < FOOT[2][1].x - 20 || z > GATE[0].z + 20) return false;
  for (const r of GATE_PIECES) if (apart(x, z, r) < (GATE_HALF + 1) ** 2) return true;
  for (const r of FOOT) if (apart(x, z, r) < 14 * 14) return true;
  return false;
}

/** Central Park has a map of its own. A coarse texel of its woods here would reach across the wall, and plant the avenues round it. */
function roundPark(x: number, z: number) {
  const { s, e } = toGrid(x, z), out = 50;
  return s > PARK_LAND.s0 - out && s < PARK_LAND.s1 + out && e > PARK_LAND.e0 - out && e < PARK_LAND.e1 + out;
}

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
      const salt = marsh(x, z);
      if (y < 1.5 - salt) continue;
      const g = graded(x, z), river = riverDistance(x, z);
      let d = field.forestAt(x, z);
      if (d > 0.01) d *= 0.86 + 0.42 * noise.noise(x / 95, z / 95, 3);
      const onField = Math.abs(x - FIELD.center.x) < FIELD.half.x + 250 && Math.abs(z - FIELD.center.z) < FIELD.half.z + 120;
      const wild = g < 0.05 && river > 25 && y < 1500 && salt < 0.1 && (land > 200 || beach(x, z) < 0.1);
      // Copses and lone trees out in the open.
      if (wild && !onField && d < 0.3) d = Math.max(d, 0.012 + 0.5 * Math.max(0, noise.noise(x / 210, z / 210, 9) - 0.62));
      near[o] = Math.round(255 * Math.max(0, Math.min(1, onField || (d > 0 && (byRoad(x, z) || roundPark(x, z))) ? 0 : d)));
      const slope = Math.hypot(field.heightAt(x + 14, z) - y, field.heightAt(x, z + 14) - y) / 14;
      const grass = (onField || g < 0.35 ? 1 : 0) * (river > 12 ? 1 : 0) * Math.max(salt, Math.min(1, (y - 2) / 3)) * (1 - (land < 110 ? 0.9 * beach(x, z) : 0)) * Math.max(0, 1 - Math.max(0, slope - 0.45) / 0.3) * Math.max(0, Math.min(1, (1650 - y) / 300));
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
  // The rounded corners between taxiways aren't in `paved`: a spot with paving close by both along x and along z counts too.
  const hard = (x: number, z: number) => paved(x, z) || onRoad(x, z) || ((paved(x - 13, z) || paved(x + 13, z)) && (paved(x, z - 13) || paved(x, z + 13)));
  for (let j = 0; j < FH; j++) {
    for (let i = 0; i < FW; i++) paving[j * FW + i] = hard(FIELD.center.x + (i + 0.5 - FW / 2) * FT, FIELD.center.z + (j + 0.5 - FH / 2) * FT) ? 255 : 0;
    if (j % 8 === 7) await ctx.breathe();
  }
  pavingTexture.needsUpdate = coverTexture.needsUpdate = farCoverTexture.needsUpdate = true;
}

/** Bilinear read of a map, as the GPU does it. */
function read(map: Uint8Array, n: number, stride: number, size: number, x: number, z: number, channel = 0) {
  const u = Math.max(0, Math.min(n - 1.0001, (x / size + 0.5) * n - 0.5)), v = Math.max(0, Math.min(n - 1.0001, (z / size + 0.5) * n - 0.5));
  const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, o = (j * n + i) * stride + channel, e = i + 1 < n ? stride : 0, s = j + 1 < n ? n * stride : 0;
  return ((map[o] * (1 - f) + map[o + e] * f) * (1 - g) + (map[o + s] * (1 - f) + map[o + s + e] * f) * g) / 255;
}
/** Chance of a tree in Central Park, from its own map; −1 outside. */
function parkTrees(x: number, z: number) {
  if (x < 200 || x > 1750 || z > 0 || z < -2700) return -1;
  const { s, e } = toGrid(x, z), a = (e - PARK_LAND.e0) / (PARK_LAND.e1 - PARK_LAND.e0), b = (s - PARK_LAND.s0) / (PARK_LAND.s1 - PARK_LAND.s0);
  if (a <= 0 || b <= 0 || a >= 1 || b >= 1) return -1;
  const u = Math.max(0, a * PARK_W - 0.5), v = Math.max(0, b * PARK_H - 0.5), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
  const o = (j * PARK_W + i) * 4 + 3, r = i + 1 < PARK_W ? 4 : 0, q = j + 1 < PARK_H ? PARK_W * 4 : 0;
  return ((parkMap[o] * (1 - f) + parkMap[o + r] * f) * (1 - g) + (parkMap[o + q] * (1 - f) + parkMap[o + q + r] * f) * g) / 255;
}
export function treeDensity(x: number, z: number) {
  const park = parkTrees(x, z);
  if (park >= 0) return park;
  const inner = Math.max(Math.abs(x), Math.abs(z)) < EARTH.innerSize * 0.498;
  return inner ? read(near, N, 2, EARTH.innerSize, x, z) : read(far, M, 1, EARTH.outerSize, x, z);
}

/** How grassy it is, 0..1. */
export const grassAt = (x: number, z: number) => (parkTrees(x, z) >= 0 ? 1 : Math.max(Math.abs(x), Math.abs(z)) < EARTH.innerSize * 0.498 ? read(near, N, 2, EARTH.innerSize, x, z, 1) : 0);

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
  const conifer = s < 0.07 + 0.83 * smooth(380, 1150, y + 130 * (Math.sin(x / 390) + Math.sin(z / 310)));
  const hard = smooth(900, 1450, y);
  out.x = x;
  out.y = y;
  out.z = z;
  out.kind = Math.min(2, Math.floor(v * 3)) + (conifer ? 0 : 3);
  out.h = (conifer ? 15 + 15 * size : 11 + 10 * size) * (1 - 0.5 * hard) * (0.6 + 0.4 * Math.min(1, d * 2.5));
  out.w = 0.88 + 0.3 * (v * 7 - Math.floor(v * 7));
  out.yaw = ((hx & 0xffff) / 65535) * 6.2831853;
  out.tint = (hy >>> 16) / 65535;
  out.density = d;
  return true;
}

export const coverUniforms = { cNear: { value: coverTexture }, cFar: { value: farCoverTexture }, cPaving: { value: pavingTexture }, tPark: { value: parkTexture } };

/** Needs GROUND_GLSL first. `treeAt(ivec2, out …)`: false where the square is empty. */
export const TREE_GLSL = /* glsl */ `
uniform sampler2D cNear;
uniform sampler2D cFar;
uniform sampler2D cPaving;
${PARK_GLSL}
// 0..1: paved, at Idlewild and on the road from its gate.
float pavedAt(vec2 p) {
  vec2 u = (p - vec2(${FIELD.center.x.toFixed(1)}, ${FIELD.center.z.toFixed(1)})) / vec2(${(FW * FT).toFixed(1)}, ${(FH * FT).toFixed(1)}) + 0.5;
  return max(abs(u.x - 0.5), abs(u.y - 0.5)) < 0.499 ? textureLod(cPaving, u, 0.0).r : 0.0;
}
vec2 coverAt(vec2 p) {
  vec2 k = tParkUv(p);
  if (tInPark(k)) return vec2(textureLod(tPark, k, 0.0).a, 1.0);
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
  bool conifer = s.y < 0.07 + 0.83 * smoothstep(380.0, 1150.0, y + 130.0 * (sin(p.x / 390.0) + sin(p.y / 310.0)));
  t.pos = vec3(p.x, y, p.y);
  t.kind = min(2, int(v.x * 3.0)) + (conifer ? 0 : 3);
  t.h = (conifer ? 15.0 + 15.0 * r.y : 11.0 + 10.0 * r.y) * (1.0 - 0.5 * smoothstep(900.0, 1450.0, y)) * (0.6 + 0.4 * min(1.0, t.density * 2.5));
  t.w = 0.88 + 0.3 * fract(v.x * 7.0);
  t.yaw = s.x * 6.2831853;
  t.tint = v.y;
  t.lot = fract(v.y * 17.0 + s.x);
  return true;
}
`;
