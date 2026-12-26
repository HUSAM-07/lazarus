import { EARTH_LIGHT_GLSL } from "../light";
import { DECK } from "./weather";

const f = (v: number) => v.toFixed(6);

export const FULL_VERT = /* glsl */ `void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }`;

/** The one description of the deck: the view, its shadows and (in index.ts, by hand) the CPU all use it. */
export const SHAPE = {
  /** Repeat of the base and the detail noise (m). */
  base: 5200,
  detail: 940,
  /** Extinction of solid cloud (1/m): you see about 60 m inside it. */
  sigma: 0.05,
};
const DENSITY = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform sampler3D tBase, tDetail;
uniform sampler2D tCells, tRegion;
uniform vec2 uWind;
const float BOTTOM = ${f(DECK.bottom)}, TOP = ${f(DECK.top)}, SIGMA = ${f(SHAPE.sigma)};
// x: how solid this column is (0 = clear), y: its top (m).
vec2 columnAt(vec2 xz, float lod) {
  vec2 c = textureLod(tCells, (xz - uWind) / ${f(DECK.cellTile)}, lod).rg;
  vec2 r = textureLod(tRegion, xz / ${f(DECK.regionSize)} + 0.5, 0.0).rg;
  float k = clamp((c.r - 1.0 + r.r) / 0.34, 0.0, 1.0);
  // Height follows the size of the whole group (c.g: the cells blurred over 2 km): big ones tower, scraps stay flat.
  float grown = clamp((c.g - 0.86 + r.r) / 0.5, 0.0, 1.0);
  k *= smoothstep(0.0, 0.16, grown);
  return vec2(k, BOTTOM + 300.0 + (TOP - BOTTOM - 300.0) * r.g * grown * (0.45 + 0.55 * k));
}
// Flat base, billowing sides, rounded top: how much of the base noise may show at this height.
float shapeAt(vec2 col, float h) {
  float y = (h - BOTTOM) / (col.y - BOTTOM);
  if (y <= 0.0 || y >= 1.0) return 0.0;
  // Under a big cloud the lowest part is one flat sheet, less broken than what boils up from it.
  float foot = (1.0 - smoothstep(60.0, 420.0, h - BOTTOM)) * smoothstep(0.25, 0.8, col.x);
  return (0.4 + 0.6 * col.x + 0.2 * foot) * smoothstep(0.0, 0.2, col.x) * smoothstep(0.0, 90.0, h - BOTTOM) * (1.0 - y * y * y);
}
float baseAt(vec3 p, vec2 col, float lod) {
  float s = shapeAt(col, p.y);
  if (s <= 0.0) return 0.0;
  float n = textureLod(tBase, (p - vec3(uWind.x, 0.0, uWind.y)) / ${f(SHAPE.base)}, lod).r;
  return clamp((n - 1.0 + s) / 0.42, 0.0, 1.0);
}
`;

/** March: a sixteenth to a ninth of the pixels. Out: light + transmittance, and how far away it is. */
export const marchFrag = (steps: number, sunSteps: number) => /* glsl */ `
${DENSITY}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
uniform sampler2D tDepth, tBlue, tCirrus;
uniform vec2 uMarch, uFull, uJitter;
uniform mat4 uProjInv, uCamera;
uniform vec4 uProj;
// uFrameFoot: a march pixel's width per metre of distance.
uniform float uFrame, uCurveK, uFrameFoot;
#define SUN_GAIN 5.2
#define AMB_GAIN 0.95
${EARTH_LIGHT_GLSL}

const float FAR = 170000.0;

// Dual lobe: 0.8 forward for the silver lining, −0.25 back so clouds opposite the sun aren't flat.
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566371 * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }
float phase(float c, float k) { return mix(hg(c, -0.25 * k), hg(c, 0.8 * k), 0.5); }

// The finest noise read near the eye: what streams past in a white-out.
float wisp = 0.5;
float detailed(vec3 p, float d, float t, float y) {
  // Billows above, wisps below (Schneider: the same noise, inverted near the base).
  vec3 q = (p - vec3(uWind.x, 0.0, uWind.y) * 1.4) / ${f(SHAPE.detail)};
  float lod = max(0.0, log2(t * uFrameFoot / ${f(SHAPE.detail / 64)}));
  float e = textureLod(tDetail, q, lod).r;
  // Close by, finer curls: 200 m, then 40 m across the tile.
  if (t < 7000.0) e = mix(e, textureLod(tDetail, q * 4.7 + 0.31, max(0.0, log2(t * uFrameFoot / ${f(SHAPE.detail / 64 / 4.7)}))).r, 0.42 * (1.0 - t / 7000.0));
  if (t < 900.0) {
    float w = textureLod(tDetail, q * 21.0 + 0.77, 0.0).r;
    wisp = 0.5 * (w + e);
    e = mix(e, w, 0.3 * (1.0 - t / 900.0));
  }
  e = mix(1.0 - e, e, clamp(y * 3.0, 0.0, 1.0));
  // Eat into the soft rim, leave the heart; then steepen, so a cloud has a surface.
  return clamp((d - (1.0 - e) * 0.85 * (1.0 - d * 0.6)) * 2.2, 0.0, 1.0);
}

// Optical depth from p towards the sun: strides doubling out to ~2 km.
float sunDepth(vec3 p, float dither, float t) {
  float od = 0.0, s = 0.0, ds = t > 20000.0 ? 130.0 : 38.0;
  int n = t > 20000.0 ? ${Math.max(3, sunSteps - 1)} : ${sunSteps};
  for (int i = 0; i < n; i++) {
    vec3 q = p + eSunDir * (s + ds * (0.4 + 0.25 * dither));
    if (q.y > TOP) break;
    vec2 c = columnAt(q.xz, 0.0);
    float d = c.x > 0.0 ? baseAt(q, c, 1.0 + float(i) * 0.5) : 0.0;
    // The first stride sees the billows, so they shade each other; beyond, the smooth shape will do.
    if (i == 0 && d > 0.0 && t < 12000.0) d = detailed(q, d, t, (q.y - BOTTOM) / (c.y - BOTTOM));
    od += d * ds;
    s += ds;
    ds *= 2.1;
  }
  return od * SIGMA * 0.8;
}

void main() {
  oColor = vec4(0.0, 0.0, 0.0, 1.0);
  vec2 uv = (gl_FragCoord.xy + uJitter) / uMarch;
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 rv = normalize(v.xyz / v.w), dir = normalize(mat3(uCamera) * rv), cam = cameraPosition;
  float z = texelFetch(tDepth, ivec2(clamp(uv, 0.0, 0.99999) * uFull), 0).r;
  float scene = z >= 0.9999999 ? 4.0e5 : min(uProj.y / (z * 2.0 - 1.0 + uProj.x) / rv.z, 4.0e5);
  oDepth = vec4(400.0, 400.0, scene * 1e-3, 1.0);

  // The scene is drawn bent (eBend), so along a straight ray the true height is a parabola: h(t) = y + dy·t + k·t².
  float k = max(uCurveK * dot(dir.xz, dir.xz), 1e-13), dy = dir.y;
  #define ROOTS(level, a, b) { float c0 = cam.y - (level), D = dy * dy - 4.0 * k * c0; if (D < 0.0) { a = 1e9; b = -1e9; } else { float q = -0.5 * (dy + (dy < 0.0 ? -1.0 : 1.0) * sqrt(D)); float r0 = q / k, r1 = abs(q) < 1e-9 ? 0.0 : c0 / q; a = min(r0, r1); b = max(r0, r1); } }
  float a0, a1, b0, b1;
  ROOTS(TOP, a0, a1)
  ROOTS(BOTTOM, b0, b1)
  float t = max(a0, 0.0), end = min(min(a1, scene), FAR);
  if (cam.y < BOTTOM) t = max(t, b1);

  float mu = dot(dir, eSunDir);
  vec3 sunPh = vec3(phase(mu, 1.0), phase(mu, 0.55), phase(mu, 0.28));
  sunPh.x = min(sunPh.x, 0.62);
  // Radiance from the upper and lower half of the sky (irradiance / π), the upper leaning to the zenith's blue: shade
  // on a tower faces that more than the pale horizon, and blue shade is what makes the lit side gold.
  vec3 above = mix(eAmbientRaw(vec3(0.0, 1.0, 0.0)) * 0.318, eSky(vec3(0.0, 1.0, 0.0)), 0.6), below = eAmbientRaw(vec3(0.0, -1.0, 0.0)) * 0.318;
  vec3 cool = above / max(dot(above, vec3(0.3, 0.6, 0.1)), 1e-3);
  vec3 col = vec3(0.0);
  float T = 1.0, dSum = 0.0, wSum = 0.0, front = -1.0;

  ivec2 bp = ivec2(gl_FragCoord.xy) & 63;
  float dither = fract(texelFetch(tBlue, bp, 0).r + 0.61803399 * uFrame);

  if (t < end) {
    float ds = 0.0;
    bool fine = false, first = true;
    int miss = 0;
    for (int i = 0; i < ${steps}; i++) {
      // A step is about four pixels long, growing once most of the budget is gone so far rays still arrive.
      ds = (34.0 + t * 0.0085) * (1.0 + max(0.0, float(i) - ${f(steps * 0.45)}) * 0.05);
      if (first) { t += ds * dither; first = false; }
      if (t > end || T < 0.015) break;
      vec3 p = cam + dir * t;
      p.y += k * t * t;
      if (p.y < BOTTOM - 1.0) {
        if (t >= b1) { t += ds; continue; }
        t = b1 + ds * dither; fine = false; continue;
      }
      vec2 c = columnAt(p.xz, clamp(log2(t * 2.5e-5), 0.0, 4.0));
      float lod = max(0.0, log2(t * uFrameFoot / ${f(SHAPE.base / 128)}));
      float d = c.x > 0.0 ? baseAt(p, c, lod) : 0.0;
      if (!fine) {
        if (d > 0.0) { fine = true; miss = 0; t -= ds * 1.6; t = max(t, 0.0); }
        else t += ds * (c.x > 0.0 ? 2.6 : 3.4);
        continue;
      }
      float y = (p.y - BOTTOM) / (c.y - BOTTOM), hull = d;
      if (d > 0.0 && t < 60000.0) d = detailed(p, d, t, y);
      if (d > 0.004) {
        miss = 0;
        float streak = wisp, od = sunDepth(p, dither, t), sig = d * SIGMA, e = exp(-sig * ds);
        // Wrenninge octaves (a = b = c ≈ 0.5): light scattered many times arrives dimmer, deeper and from everywhere.
        // The last is diffusion proper, 1 / (1 + ¾(1 − g)τ), not an exponential: the heart of a cloud is white, not black.
        float near = exp(-t / 160.0);
        float sun = sunPh.x * exp(-od) + sunPh.y * 0.6 * exp(-od * 0.42), deep = sunPh.z * 0.3 / (1.0 + od * 0.16);
        // Thin edges facing away from the sun haven't gathered light yet (Schneider's powder), fading as we look into it.
        float powder = mix(1.0, 0.45 + 0.55 * (1.0 - exp(-(od * 1.5 + d * 2.2))), 0.7 - 0.6 * smoothstep(0.2, 0.9, mu));
        sun *= powder; deep *= powder;
        float hy = smoothstep(-250.0, 1300.0, p.y - BOTTOM);
        vec3 amb = mix(below * 1.3, above, hy) * AMB_GAIN * (0.35 + 0.75 * (1.0 - hull) * (1.0 - hull * 0.5));
        vec3 light = eSunAt(p.y * 0.55);
        // Deep light has mixed with the sky's on its way in: half as warm.
        vec3 S = (light * sun + mix(light, cool * dot(light, vec3(0.3, 0.6, 0.1)), 0.5) * deep) * SUN_GAIN + amb;
        // Inside, the eye adapts: the dark heart (~0.1) comes up fourfold, a sunlit skin (~1) stays put instead of clipping.
        float lum = dot(S, vec3(0.3, 0.6, 0.1));
        S = mix(S, vec3(lum * 1.1 / (lum + 0.15) * (0.4 + 1.2 * streak)), near);
        float w = T * (1.0 - e);
        col += S * w;
        dSum += t * w; wSum += w;
        if (front < 0.0) front = t;
        T *= e;
      } else if (++miss > 3) fine = false;
      t += ds;
    }
  }
  // The march stops at 1.5% left: take that off too, or the sun's glint on the sea burns through solid cloud.
  T = max(T - 0.015, 0.0) / 0.985;
  // Far away the deck thins into the haze instead of ending.
  float mean = wSum > 1e-5 ? dSum / wSum : 4.0e5;
  if (wSum > 1e-5) {
    float keep = 1.0 - smoothstep(0.6 * FAR, 0.97 * FAR, mean), a = (1.0 - T);
    vec3 wp = cam + dir * mean;
    wp.y += k * mean * mean;
    col = eAerial(col / max(wSum, 1e-4), wp) * a * keep;
    T = 1.0 - a * keep;
  }

  // Cirrus: one sheet of ice at 9 km; faded out while you pass through it, so it never shows as a plane.
  float c0, c1;
  ROOTS(${f(DECK.cirrus)}, c0, c1)
  float tc = cam.y > ${f(DECK.cirrus)} ? c0 : c1;
  if (tc > 0.0 && tc < min(scene, 260000.0)) {
    vec3 wp = cam + dir * tc;
    wp.y = ${f(DECK.cirrus)};
    vec2 q = (wp.xz - uWind * 2.5);
    q = vec2(q.x * 0.914 - q.y * 0.406, q.x * 0.406 + q.y * 0.914) / 48000.0;
    float slant = abs(dy + 2.0 * k * tc);
    float tau = textureLod(tCirrus, q, clamp(log2(tc * uFrameFoot / 47.0 / max(slant, 0.08)), 0.0, 7.0)).r;
    tau *= 0.34 * smoothstep(60.0, 1500.0, abs(cam.y - ${f(DECK.cirrus)})) * (1.0 - smoothstep(120000.0, 260000.0, tc));
    float a = 1.0 - exp(-tau / max(slant, 0.22));
    if (a > 0.002) {
      vec3 S = eSunHigh * (min(phase(mu, 0.9), 0.5) * 1.5 + 0.16) + above * 0.9;
      vec3 ice = eAerial(S, wp) * a;
      if (tc < mean) { col = ice + col * (1.0 - a); front = tc; mean = mix(mean, tc, wSum > 1e-5 ? a / (a + (1.0 - a) * (1.0 - T) + 1e-4) : 1.0); }
      else { col += ice * T; mean = mix(tc, mean, wSum > 1e-5 ? (1.0 - T) / (1.0 - T + T * a + 1e-4) : 0.0); if (front < 0.0) front = tc; }
      T *= 1.0 - a;
    }
  }
  if (front < 0.0) front = 4.0e5;
  if (!(col.r + col.g + col.b + T < 1e4)) { col = vec3(0.0); T = 1.0; }
  oColor = vec4(clamp(col, 0.0, 40.0), clamp(T, 0.0, 1.0));
  oDepth = vec4(mean * 1e-3, front * 1e-3, scene * 1e-3, 1.0);
}`;

/**
 * Resolve, at twice the march's resolution each way: four frames of offset
 * samples fill the grid. History is found where the cloud WAS (its own
 * distance, not the scene's), clipped to what this frame's neighbours allow.
 */
export const RESOLVE_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
uniform sampler2D tColor, tAux, tHistColor, tHistAux, tDepth;
uniform vec2 uMarch, uFull, uJitter, uHist;
uniform mat4 uProjInv, uCamera, uPrevViewProj;
uniform vec4 uProj;
uniform vec3 uMove;
uniform float uCurveK, uReset;
vec4 fetchHist(vec2 uv) {
  // Catmull–Rom in five taps: bilinear would blur a little every frame until moving clouds went soft.
  vec2 p = uv * uHist, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (c - 1.0) / uHist, t3 = (c + 2.0) / uHist, t12 = (c + w2 / w12) / uHist;
  float a = w12.x * w0.y, b = w0.x * w12.y, m = w12.x * w12.y, d = w3.x * w12.y, e = w12.x * w3.y;
  vec4 s = texture(tHistColor, vec2(t12.x, t0.y)) * a + texture(tHistColor, vec2(t0.x, t12.y)) * b + texture(tHistColor, t12) * m
         + texture(tHistColor, vec2(t3.x, t12.y)) * d + texture(tHistColor, vec2(t12.x, t3.y)) * e;
  return max(s / (a + b + m + d + e), 0.0);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uHist;
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 rv = normalize(v.xyz / v.w);
  float z = texelFetch(tDepth, ivec2(uv * uFull), 0).r;
  float scene = z >= 0.9999999 ? 400.0 : min(uProj.y / (z * 2.0 - 1.0 + uProj.x) / rv.z * 1e-3, 400.0);

  vec2 mp = uv * uMarch - uJitter;
  ivec2 c = ivec2(floor(mp)), hi = ivec2(uMarch) - 1;
  vec4 sum = vec4(0.0), m1 = vec4(0.0), m2 = vec4(0.0);
  vec4 soft = vec4(0.0);
  float wSum = 0.0, mW = 0.0, sW = 0.0, near = 0.0, mean = 400.0, front = 400.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 q = clamp(c + ivec2(i, j), ivec2(0), hi);
    vec4 s = texelFetch(tColor, q, 0), a = texelFetch(tAux, q, 0);
    vec2 o = vec2(c + ivec2(i, j)) + 0.5 - mp;
    float g = exp(-2.6 * dot(o, o));
    // A sample stopped by a tower says nothing about the sky beside it, unless its cloud lies in front of both.
    float lim = max(a.x * 1.6, 1.0), rel = abs(min(a.z, lim) - min(scene, lim)) / min(min(a.z, lim), min(scene, lim) + 1e-3);
    float same = 1.0 / (1.0 + 400.0 * rel * rel);
    sum += s * g * same; wSum += g * same;
    float b = exp(-0.7 * dot(o, o)) * same;
    soft += s * b; sW += b;
    near = max(near, g * same);
    m1 += s * same; m2 += s * s * same; mW += same;
    if (a.x < mean && s.a < 0.985 && same > 0.2) { mean = a.x; }
    if (same > 0.2) front = min(front, a.y);
  }
  vec4 cur = sum / max(wSum, 1e-5);
  m1 /= max(mW, 1e-5); m2 /= max(mW, 1e-5);
  vec4 dev = sqrt(max(m2 - m1 * m1, 0.0)) * 1.25 + 0.0005;

  // Where this cloud was last frame (heights are bent about the camera, so unbend here and bend there).
  float t = min(mean, 170.0) * 1000.0;
  vec3 p = mat3(uCamera) * rv * t;
  p.y += uCurveK * dot(p.xz, p.xz);
  p += uMove;
  p.y -= uCurveK * dot(p.xz, p.xz);
  vec4 clip = uPrevViewProj * vec4(p, 1.0);
  vec2 puv = clip.xy / max(clip.w, 1e-3) * 0.5 + 0.5;
  // With no history, the wider average: soft for a frame or two rather than grainy.
  soft /= max(sW, 1e-5);
  vec4 outC = soft;
  float n = 1.0;
  if (uReset < 0.5 && clip.w > 0.0 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)))) {
    vec4 ha = texelFetch(tHistAux, ivec2(puv * uHist), 0);
    // It was hidden behind the ship or a ridge then, or is now: that history belongs to something else.
    float lim = max(mean * 1.6, 1.0), a = min(ha.z, lim), b = min(scene, lim);
    if (abs(a - b) < 0.12 * min(a, b) + 0.01) {
      vec4 h = fetchHist(puv);
      vec4 lo = min(m1 - dev, cur), up = max(m1 + dev, cur);
      vec4 hc = clamp(h, lo, up);
      float off = length((h - hc).ra);
      n = min(ha.w * (1.0 - clamp(off * 2.0, 0.0, 0.5)), 15.0) + 1.0;
      // This frame's nearest sample may be up to a pixel away: trust it by how near it is.
      float w = max(1.0 / n, 0.06) * clamp(near * 1.15, 0.12, 1.0);
      outC = mix(hc, mix(soft, cur, clamp(n / 5.0, 0.0, 1.0)), w);
    }
  }
  if (!(outC.r + outC.g + outC.b + outC.a < 1e4)) { outC = vec4(0.0, 0.0, 0.0, 1.0); n = 1.0; }
  oColor = outC;
  oDepth = vec4(mean, front, scene, n);
}`;

/** Over the picture: each pixel takes the cloud of neighbours at its own depth. */
export const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 oColor;
uniform sampler2D tScene, tColor, tAux, tDepth;
uniform float uFade;
uniform vec2 uHist, uFull;
uniform mat4 uProjInv;
uniform vec4 uProj;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec2 uv = gl_FragCoord.xy / uFull;
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  float z = texelFetch(tDepth, px, 0).r;
  float len = length(v.xyz / v.w) / abs(v.z / v.w);
  float scene = z >= 0.9999999 ? 400.0 : min(-uProj.y / (z * 2.0 - 1.0 + uProj.x) * len * 1e-3, 400.0);
  vec3 scn = texelFetch(tScene, px, 0).rgb;
  if (uFade <= 0.0) { oColor = vec4(scn, 1.0); return; }
  // Nearly everywhere the four neighbours see to the same depth as this pixel: one filtered sample will do.
  vec4 m = texture(tAux, uv);
  float cap = max(m.x * 1.6, 1.0);
  if (abs(min(m.z, cap) - min(scene, cap)) < 0.015 * min(scene, cap)) {
    vec4 s = mix(vec4(0.0, 0.0, 0.0, 1.0), texture(tColor, uv), uFade);
    oColor = vec4(scn * s.a + s.rgb, 1.0);
    return;
  }
  vec2 hp = uv * uHist - 0.5;
  ivec2 c = ivec2(floor(hp)), hi = ivec2(uHist) - 1;
  vec2 f = hp - vec2(c);
  vec4 sum = vec4(0.0);
  float wSum = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1), q = clamp(c + o, ivec2(0), hi);
    vec4 a = texelFetch(tAux, q, 0), s = texelFetch(tColor, q, 0);
    vec2 b = mix(1.0 - f, f, vec2(o));
    float lim = max(a.x * 1.6, 1.0), sa = min(a.z, lim), sb = min(scene, lim), rel = abs(sa - sb) / min(sa, sb + 1e-3);
    // If its cloud starts behind this pixel's surface, this pixel sees none of it; part way in, part of it.
    float part = sb >= sa ? 1.0 : clamp((scene - a.y) / max(2.0 * (a.x - a.y), 0.05), 0.0, 1.0);
    s = mix(vec4(0.0, 0.0, 0.0, 1.0), s, part);
    float w = (b.x * b.y + 1e-3) / (1.0 + 600.0 * rel * rel);
    sum += s * w; wSum += w;
  }
  sum = mix(vec4(0.0, 0.0, 0.0, 1.0), sum / wSum, uFade);
  oColor = vec4(scn * sum.a + sum.rgb, 1.0);
}`;

/** Sun transmittance through the deck, looking along the sunlight down to sea level. One tile a frame. */
export const SHADOW_FRAG = /* glsl */ `
${DENSITY}
layout(location = 0) out vec4 oColor;
uniform vec4 uRect;
uniform float uRes;
uniform vec3 eSunDir;
void main() {
  vec2 g = uRect.xy + gl_FragCoord.xy / uRes / uRect.z, slope = eSunDir.xz / eSunDir.y;
  float od = 0.0, dh = (TOP - BOTTOM) / 22.0;
  for (int i = 0; i < 22; i++) {
    float h = BOTTOM + (float(i) + 0.5) * dh;
    vec3 p = vec3(g.x + slope.x * h, h, g.y + slope.y * h);
    vec2 c = columnAt(p.xz, 0.0);
    if (c.x > 0.0) od += max(baseAt(p, c, 2.0) - 0.12, 0.0);
  }
  oColor = vec4(exp(-od * SIGMA * dh / eSunDir.y * 0.35), 0.0, 0.0, 1.0);
}`;
