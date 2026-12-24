import { Vector2 } from "three";
import { EARTH, FIELD, RIVER, PARK_LAND } from "../layout";
import { PARK_GLSL } from "./parkMap";
import { MARSH_GLSL, OUT_GLSL } from "./place";
import { RIVER_LEVEL } from "./river";

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
export const INNER = f(EARTH.innerSize), OUTER = f(EARTH.outerSize);

/** Hash and value noise with derivatives. Integer lattice hashing: the same bits here and in `field.ts`. */
export const NOISE_GLSL = /* glsl */ `
float tHash(ivec2 p) {
  uint h = uint(p.x) * 0x27d4eb2du ^ uint(p.y) * 0x165667b1u;
  h = (h ^ (h >> 15)) * 0x85ebca6bu;
  h = (h ^ (h >> 13)) * 0xc2b2ae35u;
  return float((h ^ (h >> 16)) >> 8) / 16777216.0;
}
// value −1..1 and its derivatives
vec3 tNoise(vec2 p) {
  vec2 c = floor(p), u = p - c;
  ivec2 i = ivec2(c);
  vec2 w = u * u * u * (u * (u * 6.0 - 15.0) + 10.0), d = 30.0 * u * u * (u * (u - 2.0) + 1.0);
  float a = tHash(i), b = tHash(i + ivec2(1, 0)), e = tHash(i + ivec2(0, 1)), g = tHash(i + ivec2(1, 1));
  float k = a - b - e + g;
  return vec3(2.0 * (a + (b - a) * w.x + (e - a) * w.y + k * w.x * w.y) - 1.0, 2.0 * d * (vec2(b - a, e - a) + k * w.yx));
}
const mat2 T_ROT = mat2(0.8, -0.6, 0.6, 0.8);
float tFbm(vec2 p, int octaves) {
  float s = 0.0, a = 0.5;
  for (int o = 0; o < octaves; o++) { s += a * tNoise(p).x; p = T_ROT * p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
`;

/**
 * Slopes in two bytes: e = s / (½ + |s|), so level ground has steps of 0.004 and cliffs coarse ones, dithered when baked
 * (`tUnslope` reads them back; nought is exactly nought: a runway has no grain). Half the memory of half floats, and no picture tells.
 */
export const SLOPE_GLSL = /* glsl */ `
vec2 tUnslope(vec2 t) { vec2 e = (t * 255.0 - 128.0) / 127.0; return 0.5 * e / (1.0 - min(abs(e), 0.985)); }
`;

/**
 * Rills: ridges and gullies running down the fall line (the idea behind Johansen's erosion filter, 2026). Stripes
 * across the slope, their phase re-seeded at scattered points and blended, so they fork and merge. −1..1.
 */
export const RILL_GLSL = /* glsl */ `
float tRill(vec2 p, vec2 slope, float size) {
  vec2 across = vec2(-slope.y, slope.x) / max(length(slope), 0.05), g = p / (size * 1.6), c = floor(g);
  float a = 0.0, b = 0.0, sum = 0.0;
  for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
    ivec2 e = ivec2(c) + ivec2(i, j);
    vec2 at = vec2(e) + 0.5 * vec2(tHash(e), tHash(e + 91));
    float w = exp(-2.2 * dot(g - at, g - at)), ph = dot(p - at * size * 1.6, across) * 6.2832 / size + 6.2832 * tHash(e + 57);
    a += w * cos(ph); b += w * sin(ph); sum += w;
  }
  // A triangle wave, not a sine: crests are sharp and gullies are cut, not moulded.
  return 0.6366 * asin(clamp(a / max(length(vec2(a, b)), 0.35 * sum), -1.0, 1.0));
}
`;

/** The river, straight from layout.ts: (signed distance to the water's edge, surface height, half-width). */
export const RIVER_GLSL = /* glsl */ `
const vec4 RIV[${RIVER.length}] = vec4[](${RIVER.map((p, i) => `vec4(${f(p.x)},${f(p.z)},${f(p.w)},${f(RIVER_LEVEL[i])})`).join(",")});
vec3 tRiver(vec2 p) {
  vec3 best = vec3(1e9, 0.0, 1.0);
  for (int i = 0; i < ${RIVER.length - 1}; i++) {
    vec4 a = RIV[i], b = RIV[i + 1];
    vec2 d = b.xy - a.xy;
    float t = clamp(dot(p - a.xy, d) / dot(d, d), 0.0, 1.0);
    vec2 wl = mix(a.zw, b.zw, t);
    float r = length(p - a.xy - d * t) - wl.x;
    if (r < best.x) best = vec3(r, wl.y, wl.x);
  }
  return best;
}
`;

export const SPLINE_GLSL = /* glsl */ `
// (height, dh/dx, dh/dz)
vec3 tSpline(highp sampler2D t, vec2 xz, float size) {
  int n = textureSize(t, 0).x;
  float cell = size / float(n);
  vec2 q = xz / cell + float(n) * 0.5 - 0.5, c = floor(q + 0.5), u = q - c;
  ivec2 i = ivec2(c), hi = ivec2(n - 1);
  vec3 wx = vec3(0.5 * (0.5 - u.x) * (0.5 - u.x), 0.75 - u.x * u.x, 0.5 * (0.5 + u.x) * (0.5 + u.x));
  vec3 wy = vec3(0.5 * (0.5 - u.y) * (0.5 - u.y), 0.75 - u.y * u.y, 0.5 * (0.5 + u.y) * (0.5 + u.y));
  vec3 dx = vec3(u.x - 0.5, -2.0 * u.x, u.x + 0.5), dy = vec3(u.y - 0.5, -2.0 * u.y, u.y + 0.5);
  vec3 r = vec3(0.0);
  for (int b = 0; b < 3; b++) {
    vec3 h;
    for (int a = 0; a < 3; a++) h[a] = texelFetch(t, clamp(i + ivec2(a - 1, b - 1), ivec2(0), hi), 0).r;
    float row = dot(h, wx);
    r += vec3(row * wy[b], dot(h, dx) * wy[b] / cell, row * dy[b] / cell);
  }
  return r;
}
`;

/**
 * Height of the ground (m) anywhere: a quadratic B-spline over the baked texels (smooth slopes, never overshoots,
 * flat stays flat), plus crags a few metres across where it's steep. `field.ts` holds the same function for the CPU.
 */
export const HEIGHT_GLSL = /* glsl */ `
uniform highp sampler2D tInner;
uniform highp sampler2D tOuter;
${SPLINE_GLSL}// 0 in the detailed square → 1 where only the coarse one is left.
float tFar(vec2 xz) { return smoothstep(15800.0, 16300.0, max(abs(xz.x), abs(xz.y))); }
// Crags: only where the ground is steeper than any road, field or runway. lod = log2(vertex spacing).
vec3 tCrag(vec2 p, vec2 slope, float lod) {
  float s = length(slope), amp = smoothstep(0.42, 1.1, s);
  if (amp <= 0.0 || lod >= 2.5) return vec3(0.0);
  vec3 a = tNoise(p / 13.0) * vec3(1.0, vec2(1.0 / 13.0)) * 1.5 * (1.0 - smoothstep(1.5, 2.5, lod));
  vec3 b = lod < 1.5 ? tNoise(T_ROT * p / 5.3) * 0.65 * (1.0 - smoothstep(0.5, 1.5, lod)) : vec3(0.0);
  b.yz = (b.yz * T_ROT) / 5.3;
  return (a + b) * amp;
}
`;

const SUN = new Vector2(EARTH.sun.x, EARTH.sun.z).normalize();
/**
 * Turf, crops and built ground: the colour of whatever grass stands in. The ground's own material calls
 * `tTurfAt`; anything standing on it (grass blades) calls `tTurf` and matches. Needs NOISE_GLSL before it and the
 * terrain's `surfaceUniforms` (tGrain). Only explicit-lod reads: works in a vertex shader.
 */
export const TURF_GLSL = /* glsl */ `
${PARK_GLSL}
${MARSH_GLSL}
${OUT_GLSL}
uniform highp sampler2D tGrain;
const vec2 T_SUN = vec2(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}); // towards the sun, on the ground
const float T_N1 = 5300.0, T_N2 = 410.0, T_N3 = 1130.0;
float sat(float x) { return clamp(x, 0.0, 1.0); }
struct TTurf { vec3 col; float town; float grass; float hedge; };
// Fields: parishes about 1.3 km across, each with its own lie of the land, split into strips and those into fields.
// (field number, metres to its edge, metres along the rows)
vec3 tFields(vec2 p) {
  vec2 q = p / 1300.0, c = floor(q - 0.5);
  float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    ivec2 e = ivec2(c) + ivec2(i, j);
    vec2 o = vec2(e) + 0.2 + 0.6 * vec2(tHash(e + 700), tHash(e + 1500));
    float d = length(q - o);
    if (d < d1) { d2 = d1; d1 = d; id = vec2(e); } else d2 = min(d2, d);
  }
  ivec2 pid = ivec2(id);
  float a = tHash(pid + 311) * 3.14159, edge = (d2 - d1) * 650.0;
  vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
  float w = mix(95.0, 190.0, tHash(pid + 77)), row = floor(r.y / w), fy = r.y - row * w;
  ivec2 rid = ivec2(int(row), pid.x * 57 + pid.y * 131);
  float l = mix(130.0, 420.0, tHash(rid)), col = floor(r.x / l + tHash(rid + 5)), fx = (r.x / l + tHash(rid + 5) - col) * l;
  edge = min(edge, min(min(fx, l - fx), min(fy, w - fy)));
  return vec3(tHash(rid + ivec2(int(col) * 17, int(col) * 3)), edge, r.y);
}
// Suburban streets: (metres to the middle of the nearest one, metres to the house on this lot, 0, its number).
vec4 tHomes(vec2 p) {
  vec2 q = p / 1700.0, c = floor(q - 0.5);
  float d1 = 9.0; vec2 id = vec2(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    ivec2 e = ivec2(c) + ivec2(i, j);
    float d = length(q - vec2(e) - 0.2 - 0.6 * vec2(tHash(e + 900), tHash(e + 1900)));
    if (d < d1) { d1 = d; id = vec2(e); }
  }
  float a = tHash(ivec2(id) + 411) * 1.571;
  vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * p, b = vec2(236.0, 74.0), k = floor(r / b), f = r - k * b;
  // Two rows of gardens back to back between streets; 17 m a lot.
  float side = f.y < 0.5 * b.y ? f.y : b.y - f.y, n = floor(f.x / 17.0), x = f.x - (n + 0.5) * 17.0;
  int row = int(k.y) * 2 + (f.y < 0.5 * b.y ? 0 : 1);
  float u = tHash(ivec2(int(n) + int(k.x) * 31, row)), w = tHash(ivec2(int(n) + int(k.x) * 31 + 7, row + 91));
  vec2 half_ = vec2(4.2 + 1.8 * u, 4.6 + 2.6 * w);
  vec2 h = abs(vec2(x, side - 17.0)) - half_;
  float road = min(side, min(f.x, b.x - f.x)), house = max(h.x, h.y);
  return vec4(road, (f.x < 9.0 || f.x > b.x - 11.0 || w < 0.06) ? 50.0 : house, 0.0, u);
}
// n1, n2: the two noises at p, centred on 0. px: metres per pixel.
TTurf tTurfAt(vec2 p, float h, vec2 s, vec4 mask, vec4 n1, vec4 n2, float px) {
  float steep = length(s), flow = mask.g, facing = dot(s, T_SUN);
  // Down on the plain mask.a is the town map: 0–0.5 how suburban, 0.5–1 how built up (in the hills it is loose stone).
  float plain = 1.0 - smoothstep(170.0, 230.0, h), town = plain * smoothstep(0.62, 0.70, mask.a + 0.10 * n2.w);
  float homes = plain * (1.0 - town) * smoothstep(0.10, 0.34, min(mask.a, 0.5) + 0.3 * n1.x);
  vec2 q = abs(p - vec2(${f(FIELD.center.x)}, ${f(FIELD.center.z)})) - vec2(${f(FIELD.half.x)}, ${f(FIELD.half.z)});
  float field = 1.0 - smoothstep(0.0, 60.0, max(q.x, q.y));
  town *= 1.0 - field;
  // The town map is too coarse for the park's edge: right up to its wall it is all pavement.
  vec2 uv = tParkUv(p), rim = (abs(uv - 0.5) - 0.5) * vec2(${f(PARK_LAND.e1 - PARK_LAND.e0)}, ${f(PARK_LAND.s1 - PARK_LAND.s0)});
  float kerb = max(rim.x, rim.y);
  if (kerb > 0.0) town = max(town, 1.0 - smoothstep(70.0, 90.0, kerb));
  homes *= (1.0 - town) * (1.0 - smoothstep(0.14, 0.26, steep));
  // Farms only out beyond the suburbs.
  float farm = (1.0 - smoothstep(0.08, 0.16, mask.a)) * smoothstep(6000.0, 7200.0, tOut(p)) * plain * (1.0 - smoothstep(170.0, 260.0, h + 160.0 * n1.z)) * (1.0 - smoothstep(0.13, 0.24, steep)) * smoothstep(3.0, 6.0, h) * (1.0 - town) * (1.0 - field) * (1.0 - smoothstep(0.86, 0.94, flow));
  farm = smoothstep(0.45, 0.55, farm + 0.3 * n2.w); // ploughed or not: nothing in between
  // Turf: lush by water and low down, straw on dry south slopes, thin and brown near the snow.
  vec3 col = mix(vec3(0.056, 0.092, 0.040), vec3(0.126, 0.132, 0.074), sat(0.45 + 1.1 * n1.w + 0.8 * n2.z - 0.35 * facing - 0.6 * (flow - 0.3)));
  col = mix(col, vec3(0.138, 0.128, 0.076), 0.75 * smoothstep(500.0, 1700.0, h + 500.0 * n1.y)) * (1.0 + 0.9 * n2.y);
  float grass = 1.0, hedge = 0.0;
  if (farm > 0.01) {
    vec3 fd = tFields(p + 26.0 * n1.xy);
    float k = fd.x * 7.0, t = fract(k);
    // stubble, winter wheat, hay, pasture, plough, ley, fallow
    vec3 crop = k < 1.0 ? vec3(0.300, 0.236, 0.130) : k < 2.0 ? vec3(0.054, 0.106, 0.040) : k < 3.0 ? vec3(0.235, 0.208, 0.118) : k < 4.0 ? vec3(0.074, 0.118, 0.052) : k < 5.0 ? vec3(0.132, 0.098, 0.070) : k < 6.0 ? vec3(0.060, 0.114, 0.044) : vec3(0.172, 0.160, 0.090);
    float blades = k < 1.0 ? 0.0 : k < 2.0 ? 0.9 : k < 3.0 ? 0.5 : k < 4.0 ? 1.0 : k < 5.0 ? 0.0 : k < 6.0 ? 1.0 : 0.6;
    crop *= (0.82 + 0.4 * t) * (1.0 + 0.7 * n2.x + 0.35 * n2.w);
    // Tramlines every 16 m, while a pixel can still tell them apart.
    if (k < 5.0) crop *= 1.0 + 0.10 * smoothstep(0.6, 1.0, sin(fd.z * 0.3927) * (1.0 - smoothstep(1.5, 5.0, px)));
    float wide = 1.9 + 4.0 * max(n2.w, 0.0), verge = smoothstep(wide + 7.0, wide + 2.0, fd.y);
    hedge = smoothstep(wide + px, wide - px, fd.y) * min(1.0, 2.0 * wide / (wide + px)) * step(0.12, fract(fd.x * 31.0));
    crop = mix(crop, vec3(0.076, 0.112, 0.044), verge * 0.7);
    crop = mix(crop, vec3(0.022, 0.036, 0.013), hedge * 0.9);
    col = mix(col, crop, farm);
    grass = mix(1.0, max(blades, verge), farm);
    hedge *= farm;
  }
  if (homes > 0.01) {
    // Streets of houses in gardens, each neighbourhood on its own grid; from high up only their average is left.
    vec4 lot = tHomes(p);
    float see = 1.0 - smoothstep(3.0, 9.0, px), road = 1.0 - smoothstep(4.2 - px * 0.5, 4.2 + px * 0.5, lot.x);
    vec3 roof = lot.w < 0.3 ? vec3(0.115, 0.108, 0.104) : lot.w < 0.55 ? vec3(0.165, 0.122, 0.096) : lot.w < 0.8 ? vec3(0.21, 0.205, 0.20) : vec3(0.30, 0.29, 0.275);
    float house = (1.0 - smoothstep(-0.5 * px, 0.5 * px, lot.y)) * see;
    vec3 yard = mix(col * 0.9, vec3(0.150, 0.148, 0.140), 0.06 + 0.4 * smoothstep(0.05, 0.35, n2.y));
    // Street trees and back gardens are half of what a suburb looks like from the air, and in November half of those have turned.
    vec3 crowns = mix(vec3(0.034, 0.044, 0.018), vec3(0.092, 0.062, 0.022), sat(0.5 + 2.2 * n2.z));
    vec3 there = mix(mix(mix(mix(yard, vec3(0.142, 0.138, 0.132), 0.24 * (1.0 - see)), crowns, sat(0.36 + 0.9 * n2.w) * (0.35 + 0.65 * smoothstep(1.5, 6.0, px))), roof, house), vec3(0.092, 0.092, 0.095), road * see);
    col = mix(col, there, homes);
    grass = mix(1.0, (1.0 - house) * (1.0 - road) * 0.8, homes);
    farm *= 1.0 - homes;
  }
  col = mix(col, vec3(0.066, 0.108, 0.052) * (1.0 + 0.5 * n2.x + 0.07 * sign(sin(p.y * 0.105)) * (1.0 - smoothstep(4.0, 16.0, px))), field);
  col = mix(col, vec3(0.158, 0.156, 0.152) * (1.0 + 0.4 * n2.x + 0.35 * n2.w), town);
  // Salt marsh: cordgrass gone gold by November, darker and redder on the lowest ground, black mud where the creeks run.
  float salt = tMarsh(p) * (1.0 - field) * (1.0 - smoothstep(3.0, 5.0, h));
  if (salt > 0.0) {
    vec3 reeds = mix(vec3(0.112, 0.094, 0.044), vec3(0.078, 0.080, 0.036), sat(0.5 + 1.8 * n2.z)) * (1.0 + 0.5 * n2.w);
    reeds = mix(vec3(0.054, 0.047, 0.036), reeds, smoothstep(0.25, 0.55, h + 0.25 * n2.x));
    col = mix(col, reeds, salt);
    grass = mix(grass, smoothstep(0.4, 0.7, h), salt);
  }
  if (tInPark(uv)) {
    town = hedge = 0.0;
    vec4 m = textureLod(tPark, uv, max(0.0, log2(px / 0.95)));
    float turf = m.b, off = (m.r - 0.5) * 16.0, soft = 0.5 * px + 0.05;
    // Lawns still green in the autumn, rough grass going to straw, last week's leaves lying under the trees.
    vec3 lawn = vec3(0.060, 0.104, 0.034) * (1.0 + 0.5 * n2.x + 0.3 * n2.w), rough = mix(vec3(0.082, 0.104, 0.040), vec3(0.128, 0.118, 0.056), sat(0.5 + 1.6 * n2.z));
    vec3 leaves = mix(vec3(0.088, 0.069, 0.044), vec3(0.112, 0.091, 0.051), sat(0.5 + 2.0 * n2.w));
    col = mix(mix(leaves, rough, smoothstep(0.24, 0.46, turf)), lawn, smoothstep(0.5, 0.9, turf));
    col = mix(col, leaves, 0.75 * smoothstep(0.25, 0.7, m.a + 0.5 * n2.x) * (1.0 - smoothstep(0.7, 0.95, turf)));
    col = mix(col, mix(vec3(0.040, 0.042, 0.030), vec3(0.225, 0.165, 0.112), smoothstep(0.01, 0.10, turf)), 1.0 - smoothstep(0.10, 0.16, turf));
    grass = mix(0.25, 1.0, smoothstep(0.15, 0.6, turf)) * smoothstep(0.10, 0.16, turf);
    // From far off, where the trees themselves are thinned out: the colour of their crowns.
    col = mix(col, mix(vec3(0.088, 0.062, 0.024), vec3(0.046, 0.054, 0.022), sat(0.5 + 2.5 * n2.x)), sat(1.3 * m.a) * smoothstep(1.0, 4.0, px));
    vec3 path = m.g < 0.25 ? vec3(0.128, 0.130, 0.131) : m.g < 0.75 ? vec3(0.225, 0.196, 0.172) : vec3(0.078, 0.079, 0.082);
    path *= 1.0 + 0.4 * n2.w + 0.3 * n2.x;
    float on = smoothstep(soft, -soft, off);
    path = mix(path, vec3(0.27, 0.26, 0.24), smoothstep(-0.32, -0.22, off) * (1.0 - smoothstep(0.1, 0.4, px))); // kerbstones
    col = mix(col, path, on);
    town = 0.95 * on; // smooth underfoot: no turf in it
    grass *= 1.0 - smoothstep(0.35, -0.1, off);
  }
  return TTurf(max(col, 0.0), town, grass * (1.0 - town), hedge * (1.0 - town));
}
// rgb: linear albedo of turf or crop at p; a: how grassy (0 on soil, stubble, rock, sand, snow, in town; low under trees).
// slope: (dh/dx, dh/dz); mask: terrain.mask at p.
vec4 tTurf(vec2 p, float h, vec2 slope, vec4 mask) {
  vec4 n1 = textureLod(tGrain, p / T_N1, 0.0) - 0.5;
  vec4 n2 = 0.72 * (textureLod(tGrain, p.yx / T_N2, 0.0) + textureLod(tGrain, T_ROT * p / T_N3, 0.0) - 1.0);
  TTurf u = tTurfAt(p, h, slope, mask, n1, n2, 0.05);
  float steep = length(slope);
  float a = u.grass * (1.0 - smoothstep(0.55, 0.85, steep)) * (1.0 - 0.8 * smoothstep(0.3, 0.55, mask.r)) * (1.0 - smoothstep(0.1, 0.5, mask.a) * smoothstep(170.0, 230.0, h)) * max(smoothstep(2.0, 3.6, h), tMarsh(p) * smoothstep(0.4, 0.8, h)) * (1.0 - smoothstep(1250.0, 1600.0, h + 400.0 * n1.x)) * (1.0 - smoothstep(0.88, 0.95, mask.g));
  return vec4(u.col, a);
}
`;
