import { CITY, EARTH, FIELD, RIVER } from "../layout";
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

/**
 * Turf, crops and built ground: the colour of whatever grass stands in. The ground's own material calls
 * `tTurfAt`; anything standing on it (grass blades) calls `tTurf` and matches. Needs NOISE_GLSL before it and the
 * terrain's `surfaceUniforms` (tGrain). Only explicit-lod reads: works in a vertex shader.
 */
export const TURF_GLSL = /* glsl */ `
uniform highp sampler2D tGrain;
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
// n1, n2: the two noises at p, centred on 0. px: metres per pixel.
TTurf tTurfAt(vec2 p, float h, vec2 s, vec4 mask, vec4 n1, vec4 n2, float px) {
  float steep = length(s), flow = mask.g, facing = dot(s, vec2(-0.848, 0.53));
  // Around town mask.a says where the streets are (it is loose stone everywhere else); its edge frayed by a few metres.
  float ring = 1.0 - smoothstep(${f(CITY.radius * 1.3)}, ${f(CITY.radius * 1.45)}, length(vec2(p.x - ${f(CITY.x)}, (p.y - ${f(CITY.z)}) * 1.1)));
  float town = smoothstep(0.38, 0.62, mask.a + 0.5 * n2.w) * step(0.01, ring);
  vec2 q = abs(p - vec2(${f(FIELD.center.x)}, ${f(FIELD.center.z)})) - vec2(${f(FIELD.half.x)}, ${f(FIELD.half.z)});
  float field = 1.0 - smoothstep(0.0, 60.0, max(q.x, q.y));
  town *= 1.0 - field;
  // No fields on the headland and the islands: woods and rough grazing.
  float farm = (1.0 - smoothstep(900.0, 1300.0, p.y)) * (1.0 - smoothstep(170.0, 260.0, h + 160.0 * n1.z)) * (1.0 - smoothstep(0.13, 0.24, steep)) * smoothstep(3.0, 6.0, h) * (1.0 - town) * (1.0 - field) * (1.0 - smoothstep(0.86, 0.94, flow));
  farm = smoothstep(0.45, 0.55, farm + 0.3 * n2.w); // ploughed or not: nothing in between
  // Turf: lush by water and low down, straw on dry south slopes, thin and brown near the snow.
  vec3 col = mix(vec3(0.056, 0.092, 0.040), vec3(0.126, 0.132, 0.074), sat(0.45 + 1.1 * n1.w + 0.8 * n2.z - 0.35 * facing - 0.6 * (flow - 0.3)));
  col = mix(col, vec3(0.138, 0.128, 0.076), 0.75 * smoothstep(500.0, 1700.0, h + 500.0 * n1.y)) * (1.0 + 0.9 * n2.y);
  float grass = 1.0, hedge = 0.0;
  if (farm > 0.01) {
    // Smallholdings and allotments near town, a third the size.
    float small = ring > 0.5 ? 2.7 : 1.0;
    vec3 fd = tFields((p + 26.0 * n1.xy) * small);
    fd.yz /= small;
    float k = fd.x * 7.0, t = fract(k);
    // stubble, winter wheat, hay, pasture, plough, ley, fallow
    vec3 crop = k < 1.0 ? vec3(0.300, 0.236, 0.130) : k < 2.0 ? vec3(0.054, 0.106, 0.040) : k < 3.0 ? vec3(0.235, 0.208, 0.118) : k < 4.0 ? vec3(0.074, 0.118, 0.052) : k < 5.0 ? vec3(0.132, 0.098, 0.070) : k < 6.0 ? vec3(0.060, 0.114, 0.044) : vec3(0.172, 0.160, 0.090);
    float blades = k < 1.0 ? 0.0 : k < 2.0 ? 0.9 : k < 3.0 ? 0.5 : k < 4.0 ? 1.0 : k < 5.0 ? 0.0 : k < 6.0 ? 1.0 : 0.6;
    crop *= (0.82 + 0.4 * t) * (1.0 + 0.7 * n2.x + 0.35 * n2.w);
    // Tramlines every 16 m, while a pixel can still tell them apart.
    if (k < 5.0) crop *= 1.0 + 0.10 * smoothstep(0.6, 1.0, sin(fd.z * 0.3927) * (1.0 - smoothstep(1.5, 5.0, px)));
    float wide = 1.9 + 4.0 * max(n2.w, 0.0), verge = smoothstep(wide + 7.0, wide + 2.0, fd.y);
    hedge = smoothstep(wide + px, wide - px, fd.y) * min(1.0, 2.0 * wide / (wide + px)) * step(0.12, fract(fd.x * 31.0));
    // Scrub and copses in the corners nobody ploughs.
    hedge = max(hedge, ring * smoothstep(0.13, 0.19, n2.w + 0.6 * n2.x));
    crop = mix(crop, vec3(0.076, 0.112, 0.044), verge * 0.7);
    crop = mix(crop, vec3(0.022, 0.036, 0.013), hedge * 0.9);
    col = mix(col, crop, farm);
    grass = mix(1.0, max(blades, verge), farm);
    hedge *= farm;
  }
  col = mix(col, vec3(0.066, 0.108, 0.052) * (1.0 + 0.5 * n2.x + 0.07 * sign(sin(p.y * 0.105)) * (1.0 - smoothstep(4.0, 16.0, px))), field);
  col = mix(col, vec3(0.200, 0.192, 0.178) * (1.0 + 0.5 * n2.x + 0.4 * n2.w), town);
  return TTurf(max(col, 0.0), town, grass * (1.0 - town), hedge * (1.0 - town));
}
// rgb: linear albedo of turf or crop at p; a: how grassy (0 on soil, stubble, rock, sand, snow, in town; low under trees).
// slope: (dh/dx, dh/dz); mask: terrain.mask at p.
vec4 tTurf(vec2 p, float h, vec2 slope, vec4 mask) {
  vec4 n1 = textureLod(tGrain, p / T_N1, 0.0) - 0.5;
  vec4 n2 = 0.72 * (textureLod(tGrain, p.yx / T_N2, 0.0) + textureLod(tGrain, T_ROT * p / T_N3, 0.0) - 1.0);
  TTurf u = tTurfAt(p, h, slope, mask, n1, n2, 0.05);
  float steep = length(slope);
  float a = u.grass * (1.0 - smoothstep(0.55, 0.85, steep)) * (1.0 - 0.8 * smoothstep(0.3, 0.55, mask.r)) * (1.0 - smoothstep(0.1, 0.5, mask.a)) * smoothstep(2.0, 3.6, h) * (1.0 - smoothstep(1250.0, 1600.0, h + 400.0 * n1.x)) * (1.0 - smoothstep(0.88, 0.95, mask.g));
  return vec4(u.col, a);
}
`;
