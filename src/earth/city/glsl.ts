import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL } from "../light";

/**
 * Everything the city draws is pulled towards the eye: by 0.14 % of its distance from 700 m on. That is far
 * more than the depth buffer's error (d² / 2²⁴: 4 m at 8 km), so streets never flicker through the ground, and since all of the city moves together along the view ray nothing shifts on screen.
 */
export const CITY_VERTEX = /* glsl */ `
${EARTH_CURVE_GLSL}
vec4 cityClip(vec3 wp) {
  vec4 mv = viewMatrix * vec4(eBend(wp), 1.0);
  float d = length(mv.xyz);
  mv.xyz *= 1.0 - 0.0014 * smoothstep(120.0, 700.0, d);
  return projectionMatrix * mv;
}
`;

/** Hashes, noise, and patterns filtered analytically over the pixel: grids fade to their average instead of to moiré. */
export const CITY_FRAGMENT = /* glsl */ `
${EARTH_LIGHT_GLSL}
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 h32(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y);
}
// Noise that fades to its mean once its features are under a pixel (w: pixel size in noise units).
float fnoise(vec2 p, float w) { return w > 0.9 ? 0.5 : mix(vnoise(p), 0.5, smoothstep(0.35, 0.9, w)); }
// Share of the pixel [x − w/2, x + w/2] covered by a stripe [a, b] of a pattern with period 1.
float pulse(float x, float a, float b, float w) {
  w = max(w, 1e-4);
  float p = x + 0.5 * w, q = x - 0.5 * w, l = b - a;
  float ip = floor(p) * l + clamp(fract(p) - a, 0.0, l), iq = floor(q) * l + clamp(fract(q) - a, 0.0, l);
  return clamp((ip - iq) / w, 0.0, 1.0);
}
// The same for one line of half-width h round c.
float line(float x, float c, float h, float w) {
  w = max(w, 1e-4);
  return clamp((min(x + 0.5 * w, c + h) - max(x - 0.5 * w, c - h)) / w, 0.0, 1.0);
}
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
// eDiffuse with the sun's visibility already looked up.
// Where the sky is hidden something else shows instead: sunlit walls across the street, throwing warm light back.
vec3 lit(vec3 n, vec3 wp, float ao, float sun) { return (eSunAt(wp.y) * max(dot(n, eSunDir), 0.0) * sun + eAmbient(n) * ao + eSunAt(wp.y) * 0.07 * (1.0 - ao)) * 0.31830989; }
// Sun highlight, energy-normalised and capped: one white-hot pixel is a spark, a thousand is a bug.
vec3 sunSpec(vec3 n, vec3 v, float rough, float f0, float sun) {
  vec3 h = normalize(eSunDir - v);
  float nl = max(dot(n, eSunDir), 0.0), f = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, eSunDir), 0.0), 5.0);
  return eSunColor * min(ggx(max(dot(n, h), 0.0), rough * rough) * f * nl * 0.25 / max(0.15, max(nl, -dot(n, v))), 14.0) * sun;
}
`;

/** Standing boxes: walls are measured in metres from the middle of each face, so window grids always fit. */
export const BOX_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec2 aLip;
#ifdef ROUND
attribute vec3 aArc;
#endif
attribute vec4 aPos;
attribute vec4 aSize;
attribute vec4 aStyle;
attribute vec4 aCell;
attribute vec4 aTint;
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec4 vDim;
flat varying vec4 vSt;
flat varying vec4 vCell;
flat varying vec4 vTint;
void main() {
  float st = aStyle.x, par = floor(st / 64.0);
  st -= par * 64.0;
  float roof = floor(st / 8.0);
  vSt = vec4(st - roof * 8.0, roof, aStyle.y, aStyle.z);
  vCell = aCell;
  vTint = aTint;
  par = par > 0.5 ? 1.1 : 0.0;
  vec3 n = normal;
  vec2 half2 = aSize.xz;
  vec3 l = vec3(position.x * (half2.x - aLip.x * 0.35), position.y * aSize.y + aLip.y * par, position.z * (half2.y - aLip.x * 0.35));
  float s, w;
  #ifdef ROUND
    // Rounded plan: a corner arc between straight sides; s runs along the outline of each quarter.
    float r = min(aStyle.w, min(half2.x, half2.y));
    vec2 q = half2 - r;
    l.xz = position.xz * q + aArc.xy * r;
    n = position.y > 1.5 ? vec3(0.0, 1.0, 0.0) : vec3(aArc.x, 0.0, aArc.y);
    if (position.y > 1.5) l.y = aSize.y;
    bool alongX = aArc.z > 0.0;
    float a = abs(aArc.z) - 1.0; // 0 at the middle of the corner … 1 at the straight
    float q1 = alongX ? q.x : q.y;
    w = 2.0 * (q1 + r * 0.7854);
    s = sign((alongX ? position.x : position.z)) * (q1 + r * 0.7854 * (1.0 - a));
  #else
    vec2 t = vec2(n.z, -n.x);
    s = dot(l.xz, t);
    w = 2.0 * dot(abs(t), half2);
  #endif
  float k = mix(1.0, aSize.w, position.y > 0.5 ? 1.0 : 0.0);
  l.xz *= k;
  float top = step(0.5, n.y);
  vP = top > 0.5 ? vec3(l.x, l.y, l.z) : vec3(s, l.y, 0.0);
  vDim = vec4(top > 0.5 ? half2.x * k : w, aSize.y, half2.y * k, top);
  float c = cos(aPos.w), si = sin(aPos.w);
  vWp = vec3(aPos.x + l.x * c + l.z * si, aPos.y + l.y, aPos.z - l.x * si + l.z * c);
  vN = vec3(n.x * c + n.z * si, n.y, -n.x * si + n.z * c);
  gl_Position = cityClip(vWp);
}
`;

const FACADE = /* glsl */ `
// The street across the way, in a window: a jagged skyline of warm and dark blocks, lower the higher you are.
vec3 mirrored(vec3 r, float up, float canyon, float seed) {
  vec3 sky = eSky(normalize(vec3(r.x, max(r.y, 0.015), r.z)));
  #ifdef LOW
    return r.y > 0.0 ? sky : sky * 0.3;
  #else
  float az = atan(r.z, r.x) * 5.0 + seed * 40.0, id = floor(az);
  float e = (0.15 + 0.85 * h11(id)) * max(canyon * 1.3 - up, 0.0) / 34.0;
  float el = r.y / max(length(r.xz), 0.05);
  float block = 1.0 - smoothstep(e - 0.015, e + 0.015, el);
  vec3 face = mix(vec3(0.05, 0.055, 0.07), vec3(0.36, 0.28, 0.2), step(0.55, h11(id + 7.0)) * smoothstep(-0.2, 0.3, el));
  return mix(sky, face * (0.7 + 0.5 * h11(id + 3.0)), block * 0.85);
  #endif
}

// A room behind the pane (van Dongen's interior mapping): p in the cell 0..1, d the view ray in the wall's frame (x along, y up, z in).
vec3 room(vec2 p, vec2 cell, vec3 d, vec2 id, float on) {
  vec3 rnd = h32(id * 1.7 + 3.1);
  float depth = 4.0 + 3.0 * rnd.x;
  vec2 q = p * cell;
  vec3 inv = 1.0 / (abs(d) + 1e-4);
  float tx = (d.x > 0.0 ? cell.x - q.x : q.x) * inv.x, ty = (d.y > 0.0 ? cell.y - q.y : q.y) * inv.y, tz = depth * inv.z;
  float t = min(tx, min(ty, tz));
  vec3 hit = vec3(q, 0.0) + d * t;
  vec3 wall = mix(vec3(0.42, 0.38, 0.33), vec3(0.3, 0.33, 0.36), rnd.y) * (0.7 + 0.5 * rnd.z);
  vec3 c = wall * 0.8;
  if (t == ty) c = d.y > 0.0 ? wall * 1.25 : vec3(0.17, 0.13, 0.1);
  // Furniture: dark lumps along the back wall.
  if (t == tz) c *= hit.y < cell.y * (0.18 + 0.3 * step(0.45, h12(id + floor(hit.x * 1.1)))) ? 0.45 : 1.0;
  float fall = 1.0 / (1.0 + 0.45 * hit.z);
  vec3 day = vec3(0.17, 0.19, 0.23) * fall;
  vec3 lamp = mix(vec3(1.5, 0.92, 0.5), vec3(1.15, 1.05, 0.9), step(0.6, rnd.y)) * (0.75 + 0.5 * rnd.z);
  // Ceiling lights seen directly.
  float strip = t == ty && d.y > 0.0 ? smoothstep(0.35, 0.3, abs(fract(hit.x * 0.5) - 0.5)) * smoothstep(0.35, 0.2, abs(fract(hit.z * 0.5) - 0.5)) : 0.0;
  return c * (day + lamp * on * (0.55 + 0.45 * hit.y / cell.y)) + lamp * strip * on * 1.1;
}

vec3 facade(vec3 wp, vec3 n, vec3 v, vec2 at, vec2 size, float skin, float seed, float litShare, vec2 bayFloor, float base, float canyon, vec3 tint) {
  float up = base + at.y;
  float sun = dot(n, eSunDir) > -0.2 ? eSun(wp) : 0.0; // half of all walls never see it
  // Sky lost to the street: darkest at the foot of a canyon, open at the roofline.
  float ao = mix(1.0, mix(0.45, 1.0, smoothstep(0.0, max(canyon, 6.0), up + 2.0)), 0.85) * mix(0.75, 1.0, smoothstep(0.0, 5.0, up));
  vec2 px = vec2(length(vec2(dFdx(at.x), dFdy(at.x))), length(vec2(dFdx(at.y), dFdy(at.y)))) + 1e-5;
  float near = 1.0 - smoothstep(0.02, 0.09, px.y);

  // Shopfronts and lobbies at the foot of anything that stands on the street.
  float shop = base < 0.5 && size.y > 7.0 && skin < 3.5 ? 1.0 : 0.0;
  float shopH = 4.4;
  bool inShop = shop > 0.5 && at.y < shopH;
  vec2 bf = inShop ? vec2(4.8, shopH) : bayFloor;
  float y0 = shop > 0.5 && !inShop ? shopH : 0.0, H = inShop ? shopH : size.y - y0;
  vec2 count = max(vec2(1.0), floor(vec2(size.x, H) / bf + 0.5));
  vec2 cell = vec2(size.x, H) / count;
  vec2 p = vec2(at.x + size.x * 0.5, at.y - y0) / cell, w = px / cell, id = floor(p), f = fract(p);
  float seen = 1.0 - smoothstep(0.3, 0.85, max(w.x, w.y));
  id += vec2(seed * 91.0, seed * 37.0 + (n.x > 0.5 ? 17.0 : 0.0) + (n.z > 0.5 ? 31.0 : 0.0) + (inShop ? 77.0 : 0.0));

  // Where the glass is, and what is between: per family, in shares of the bay and storey.
  vec4 g = vec4(0.27, 0.73, 0.26, 0.78);
  vec3 wall = tint, band = tint;
  float f0 = 0.07, rough = 0.8, wave = 0.006, glassTint = 1.0, bandMask = 0.0;
  float style = fract(seed * 7.31);
  if (skin < 0.5) {
    // Curtain wall: thin mullions, a dark opaque spandrel at each floor.
    float m = 0.035 / cell.x;
    g = vec4(m, 1.0 - m, style < 0.35 ? 0.06 : 0.24, 0.985);
    wall = mix(vec3(0.34, 0.35, 0.36), tint * 1.3, step(0.4, style));
    band = tint * 0.55 + 0.02;
    f0 = 0.16 + 0.16 * style; rough = 0.35; wave = 0.014;
  } else if (skin < 1.5) {
    if (style < 0.36) g = vec4(0.17, 0.83, 0.28, 0.84);
    else if (style < 0.68) g = vec4(0.0, 1.0, 0.36, 0.86);
    else g = vec4(0.3, 1.0, 0.13, 1.0);
  } else if (skin < 2.5) {
    bandMask = pulse(p.y, 0.80, 0.87, w.y) + pulse(p.y, 0.20, 0.25, w.y);
    band = mix(tint, vec3(0.6, 0.55, 0.47), 0.55);
  } else if (skin < 3.5) {
    g = vec4(0.06, 0.94, 0.12, 0.9);
    f0 = 0.09;
  } else if (skin < 4.5) {
    g = vec4(0.08, 0.92, 0.80, 0.9);
    rough = 0.45;
  } else if (skin > 6.5) {
    g = vec4(0.3, 0.7, 0.32, 0.8);
  } else g = vec4(0.0);
  if (inShop) g = vec4(0.05, 0.95, 0.1, 0.72);
  float mx = pulse(p.x, g.x, g.y, w.x), my = pulse(p.y, g.z, g.w, w.y), glass = mx * my;
  if (shop > 0.5 && at.y > size.y - 0.9 || at.y > size.y) glass = 0.0;

  // --- The solid part.
  float grain = fnoise(at * vec2(0.9, 0.16) + seed * 50.0, px.x * 0.9) - 0.5, patch0 = vnoise(at * 0.07 + seed * 20.0) - 0.5;
  vec3 alb = mix(wall, band, clamp(skin < 0.5 ? mx * (1.0 - my) : bandMask, 0.0, 1.0));
  if (skin > 1.5 && skin < 2.5 && near > 0.0) {
    float row = floor(at.y / 0.075), b = pulse(at.y / 0.075, 0.0, 0.86, px.y / 0.075) * pulse(at.x / 0.225 + 0.5 * mod(row, 2.0), 0.0, 0.95, px.x / 0.225);
    alb *= mix(1.0, mix(1.25, 0.9 + 0.22 * h12(vec2(row, floor(at.x / 0.225 + 0.5 * mod(row, 2.0)))), b), near);
  }
  vec3 nn = n;
  vec3 along = vec3(n.z, 0.0, -n.x);
  if (skin > 3.5 && skin < 4.5 || skin > 5.5 && skin < 6.5) {
    // Corrugated sheet.
    float pitch = skin > 5.0 ? 0.28 : 0.32, k = 1.0 - smoothstep(0.25, 0.6, px.x / pitch);
    nn = normalize(n + along * sin(at.x * 6.2832 / pitch) * 0.45 * k);
    rough = 0.5;
  }
  if (skin > 4.5 && skin < 5.5) {
    // Plant screens: louvres.
    float k = 1.0 - smoothstep(0.25, 0.6, px.y / 0.3);
    alb *= mix(0.82, 0.55 + 0.6 * smoothstep(0.1, 0.8, fract(at.y / 0.3)), k * step(1.4, size.y));
  }
  // Weather: rain streaks under the parapet and sills, splash at the foot.
  alb *= 1.0 + 0.2 * patch0 + 0.24 * grain * (skin < 0.5 ? 0.4 : 1.0);
  alb *= 1.0 - 0.22 * smoothstep(9.0, 0.0, size.y - at.y) * smoothstep(0.45, 0.75, fnoise(vec2(at.x * 0.8, seed * 9.0), px.x * 0.8)) * step(skin, 4.4);
  alb *= 1.0 - 0.3 * smoothstep(1.4, 0.0, up);
  if (inShop) {
    float sign0 = pulse(p.y, 0.76, 0.93, w.y);
    vec3 r = h32(id.xx + 5.0);
    alb = mix(vec3(0.16, 0.15, 0.14), mix(vec3(0.42), pow(r, vec3(2.0)), 0.4), sign0 * mix(0.5, step(0.3, r.x), seen));
  }

  // Openings are set back: shade under the lintel and on the sunny side's jamb.
  float recess = (skin < 0.5 ? 0.0 : skin > 2.5 && skin < 3.5 ? 1.3 : 0.24) * (inShop ? 2.0 : 1.0);
  vec3 col = alb * lit(nn, wp, ao, sun) + (skin < 0.5 || rough < 0.6 ? sunSpec(nn, v, max(rough, 0.3), 0.05, sun) : vec3(0.0));

  if (skin > 2.5 && skin < 3.5 && !inShop && at.y < size.y) {
    // Balconies: a slab edge at each floor and a glass rail with light behind it, in runs of a few bays.
    float run = step(0.35, h11(floor(p.x / 2.0) + seed * 19.0));
    float slab = pulse(p.y, 0.0, 0.1, w.y), rail = pulse(p.y, 0.1, 0.42, w.y) * mix(0.62, run, seen);
    col = mix(col, vec3(0.62, 0.6, 0.57) * lit(n, wp, ao, sun), slab * mix(0.62, run, seen));
    glass *= 1.0 - 0.45 * rail;
    col = mix(col, mirrored(reflect(v, n), up, canyon, seed) * 0.35 + col * 0.45, rail * 0.6);
  }

  if (glass > 0.002) {
    vec3 rnd = h32(id);
    vec3 pane = n + (vec3(rnd.xy, rnd.z) - 0.5) * wave * seen * 2.0;
    #ifndef LOW
      // Float glass is never flat: each pane bows a little and bends what it mirrors.
      pane += (along * (f.x - 0.5) + vec3(0.0, f.y - 0.5, 0.0)) * wave * 1.6 * seen * (rnd.x - 0.3);
    #endif
    pane = normalize(pane);
    float nv = max(-dot(pane, v), 0.0), fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
    vec3 refl = mirrored(reflect(v, pane), up, canyon, seed);
    float share = inShop ? 0.75 : litShare * 0.6; // the sun is still up
    float on = mix(share, step(rnd.x, share), seen);
    vec3 avg = vec3(0.028, 0.03, 0.034) * (0.6 + 0.4 * ao) + vec3(0.62, 0.4, 0.22) * on * (0.6 + 0.6 * mix(0.5, rnd.y, seen));
    vec3 inside = avg;
    #ifndef LOW
    if (near > 0.0) {
      vec3 d = vec3(dot(v, along), v.y, -dot(v, n));
      // Blinds hang to a random height in some windows.
      float blind = rnd.z > 0.62 ? (rnd.z - 0.62) * 2.2 : 0.0;
      vec3 deep = room(f, cell, d, id, on);
      deep = mix(deep, vec3(0.3, 0.28, 0.25) * (0.25 * ao + 0.5 * on) + vec3(0.03), step(1.0 - blind, (f.y - g.z) / (g.w - g.z)) * (inShop ? 0.0 : 1.0));
      inside = mix(avg, deep, near);
    }
    #endif
    vec3 body = inside * (skin < 0.5 ? mix(vec3(1.0), tint * 5.0, 0.6) : vec3(1.0)) + (skin < 0.5 ? tint * 0.12 * lit(n, wp, ao, sun) : vec3(0.0));
    float shade = 1.0;
    if (recess > 0.0) {
      // How far the lintel's and jamb's shadow reaches down the pane.
      float nl = max(dot(n, eSunDir), 0.05), drop = recess * eSunDir.y / nl / cell.y, side = recess * dot(along, eSunDir) / nl / cell.x;
      float s1 = smoothstep(-0.03, 0.03, g.w - drop - f.y), s2 = side > 0.0 ? smoothstep(-0.03, 0.03, g.y - side - f.x) : smoothstep(-0.03, 0.03, f.x - g.x + side);
      shade = mix(0.65, s1 * s2, seen);
    }
    float rg = mix(0.16, 0.045, seen);
    vec3 gl = body * (1.0 - fr) + refl * fr * mix(1.0, 0.75 + 0.25 * shade, step(0.01, recess)) + sunSpec(pane, v, rg, f0, sun * shade);
    // Thin frames round punched windows.
    if (skin > 0.5 && near > 0.0) {
      vec2 e = min(vec2(f.x - g.x, f.y - g.z), vec2(g.y - f.x, g.w - f.y)) * cell;
      gl = mix(gl, vec3(0.35, 0.34, 0.33) * lit(n, wp, ao * 0.8, sun), near * smoothstep(0.075, 0.055, min(e.x, e.y)));
    }
    col = mix(col, gl, glass);
  }
  return col;
}

vec3 flatRoof(vec3 wp, vec3 v, vec3 q, vec2 half2, float kind, float seed, float up, float canyon, vec3 tint) {
  float sun = eSun(wp);
  float px = length(fwidth(q.xz)) * 0.7 + 1e-5;
  vec2 e2 = half2 - abs(q.xz);
  float e = min(e2.x, e2.y);
  float blot = fnoise(q.xz * 0.22 + seed * 40.0, px * 0.22) - 0.5, fine = fnoise(q.xz * 3.0, px * 3.0) - 0.5;
  vec3 a = vec3(0.21, 0.2, 0.185) * (0.75 + 0.6 * fract(seed * 5.0));
  if (kind > 0.5 && kind < 1.5) {
    // Membrane roof in 2 m sheets.
    a = vec3(0.46, 0.45, 0.42) * (0.85 + 0.25 * fract(seed * 5.0));
    a *= 1.0 - 0.16 * pulse(q.x * 0.5, 0.0, 0.04, px * 0.5);
  } else if (kind > 1.5 && kind < 2.5) {
    a = mix(vec3(0.075, 0.12, 0.035), vec3(0.15, 0.15, 0.06), fnoise(q.xz * 0.6 + seed * 9.0, px * 0.6));
    a = mix(vec3(0.38, 0.36, 0.33), a, smoothstep(1.4, 1.5, e));
  } else if (kind > 3.5) {
    a = vec3(0.36, 0.31, 0.25) * (1.0 - 0.14 * max(pulse(q.x, 0.0, 0.05, px), pulse(q.z, 0.0, 0.05, px)));
    vec2 t = floor(q.xz / 5.0) + seed * 30.0;
    a = mix(a, vec3(0.07, 0.11, 0.035), step(0.72, h12(t)) * smoothstep(2.0, 1.8, length(fract(q.xz / 5.0) * 5.0 - 2.5)));
  }
  a *= 1.0 + 0.36 * blot + 0.25 * fine;
  // Ponding stains and a dirty strip along the parapet.
  a *= 1.0 - 0.25 * smoothstep(0.62, 0.8, vnoise(q.xz * 0.11 + seed * 77.0)) - 0.2 * smoothstep(1.2, 0.1, e);
  if (kind > 2.5 && kind < 3.5) {
    float r = length(q.xz), R = min(half2.x, half2.y) - 1.0;
    float mark = line(r, R * 0.86, 0.28, px) + line(r, 3.6, 0.18, px) * 0.0;
    vec2 h = abs(q.xz);
    mark = max(mark, max(line(h.x, 1.5, 0.32, px) * step(h.y, 2.6), step(h.x, 1.5) * line(h.y, 0.0, 0.32, px)));
    a = mix(mix(a, vec3(0.13, 0.2, 0.16), smoothstep(R, R - 0.1, r)), vec3(0.75, 0.73, 0.66), clamp(mark, 0.0, 1.0));
  }
  float ao = mix(0.55, 1.0, smoothstep(0.0, max(canyon, 6.0), up + 6.0)) * mix(0.72, 1.0, smoothstep(0.0, 1.6, e));
  return a * lit(vec3(0.0, 1.0, 0.0), wp, ao, sun) + sunSpec(vec3(0.0, 1.0, 0.0), v, 0.55, 0.03, sun);
}
`;

export const BOX_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec4 vDim;
flat varying vec4 vSt;
flat varying vec4 vCell;
flat varying vec4 vTint;
${FACADE}
void main() {
  vec3 v = normalize(vWp - cameraPosition), col;
  if (vDim.w > 0.5) {
    if (vP.y > vDim.y + 0.5) col = mix(vTint.rgb, vec3(0.4), 0.5) * eDiffuse(vec3(0.0, 1.0, 0.0), vWp, 0.95);
    else col = flatRoof(vWp, v, vP, vec2(vDim.x, vDim.z), vSt.y, vSt.z, vCell.z + vDim.y, vCell.w, vTint.rgb);
  } else col = facade(vWp, normalize(vN), v, vP.xy, vDim.xy, vSt.x, vSt.z, vSt.w, vCell.xy, vCell.z, vCell.w, vTint.rgb);
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;

/** Pitched-roof houses: unit walls and gables stretched per house. */
export const HOUSE_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec4 aPos;
attribute vec4 aSize;
attribute vec4 aTint;
attribute vec4 aRoof;
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec4 vDim;
flat varying vec4 vTint;
flat varying vec4 vRoof;
void main() {
  float hx = aSize.x, hz = aSize.y, eaves = aSize.z, rise = aSize.w - eaves;
  vec3 l, n = normal;
  float part = position.y;
  if (part < 1.5) l = vec3(position.x * hx, part * eaves, position.z * hz); // walls
  else if (part < 2.5) l = vec3(position.x * hx, eaves + rise, 0.0); // gable tip
  else if (part < 4.5) {
    // Roof planes, 0.45 m past the walls; 3 = eaves edge, 4 = ridge.
    float over = 0.45, slope = rise / hz;
    l = part < 3.5 ? vec3(position.x * (hx + over), eaves - over * slope + 0.12, position.z * (hz + over)) : vec3(position.x * (hx + over), eaves + rise + 0.12, 0.0);
    n = normalize(vec3(0.0, hz, normal.z * rise));
  } else l = vec3(hx * 0.45 + position.x * 0.45, position.y > 5.5 ? aSize.w + 0.9 : eaves, hz * 0.25 + position.z * 0.35); // chimney
  vP = part > 2.5 && part < 4.5 ? vec3(l.x, length(vec2(l.z, aSize.w - l.y)), 2.0) : vec3(dot(l.xz, vec2(n.z, -n.x)), l.y, part > 4.5 ? 1.0 : 0.0);
  vDim = vec4(2.0 * dot(abs(vec2(n.z, n.x)), vec2(hx, hz)), eaves, aRoof.w, 0.0);
  vTint = aTint;
  vRoof = aRoof;
  float c = cos(aPos.w), s = sin(aPos.w);
  vWp = vec3(aPos.x + l.x * c + l.z * s, aPos.y + l.y, aPos.z - l.x * s + l.z * c);
  vN = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  gl_Position = cityClip(vWp);
}
`;
export const HOUSE_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec4 vDim;
flat varying vec4 vTint;
flat varying vec4 vRoof;
${FACADE}
void main() {
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN), col;
  float seed = vRoof.w;
  if (vP.z > 1.5) {
    float px = fwidth(vP.y) + 1e-5, k = 1.0 - smoothstep(0.3, 0.8, px / 0.34);
    float row = floor(vP.y / 0.34), course = fract(vP.y / 0.34);
    vec3 a = vRoof.rgb * (0.86 + 0.5 * (fnoise(vP.xy * vec2(0.5, 0.3) + seed * 30.0, px) - 0.5));
    a *= mix(1.0, (0.7 + 0.45 * course) * (0.85 + 0.3 * h12(vec2(floor(vP.x / 0.3 + 0.5 * mod(row, 2.0)), row))), k);
    a = mix(a, vec3(0.09, 0.1, 0.05), 0.35 * smoothstep(0.55, 0.8, vnoise(vP.xy * 0.4 + seed * 60.0)));
    col = a * eDiffuse(n, vWp, 1.0) + sunSpec(n, v, 0.6, 0.03, eSun(vWp));
  } else if (vP.z > 0.5) col = vec3(0.3, 0.17, 0.12) * eDiffuse(n, vWp, 1.0);
  else col = facade(vWp, n, v, vP.xy, vDim.xy, 7.0, seed, 0.22, vec2(3.1, 2.8), 0.0, 7.0, vTint.rgb);
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
