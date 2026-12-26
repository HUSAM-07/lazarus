import { fromGrid } from "../layout";
import { REFLECT_SITES } from "./glass";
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
#ifdef CITY_NOISE
// The same value noise with its lattice in a repeating texture: one read for four hashes, and there are a dozen to a pixel.
uniform sampler2D uNoise;
float vnoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return textureLod(uNoise, (mod(i, 256.0) + f * f * (3.0 - 2.0 * f) + 0.5) * 0.00390625, 0.0).r;
}
#else
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y);
}
#endif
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
vec3 lit(vec3 n, vec3 wp, float ao, float sun) { return (eSunAt(wp.y) * max(dot(n, eSunDir), 0.0) * sun + eAmbient(n) * ao + eSunAt(wp.y) * 0.13 * (1.0 - ao)) * 0.31830989; }
// Sun highlight, energy-normalised and capped: one white-hot pixel is a spark, a thousand is a bug.
vec3 sunSpec(vec3 n, vec3 v, float rough, float f0, float sun) {
  float nl = max(dot(n, eSunDir), 0.0);
  if (nl * sun <= 0.0) return vec3(0.0);
  vec3 h = normalize(eSunDir - v);
  float f = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, eSunDir), 0.0), 5.0);
  return eSunColor * min(ggx(max(dot(n, h), 0.0), rough * rough) * f * nl * 0.25 / max(0.15, max(nl, -dot(n, v))), 14.0) * sun;
}
`;

/** Metres of wall to a pixel: up to the first a room shows behind its window, from the second on a wall is an average with a grid of windows. */
export const NEAR_WALL = 0.075, FAR_WALL = 0.4;

/**
 * Standing boxes, skewed to their plots. Walls are measured in metres from the middle of each face, so window grids
 * always fit; each wall also knows whether it stands on a street, on a neighbour's wall or over the back yard.
 */
export const BOX_VERTEX = /* glsl */ `
${CITY_VERTEX}
attribute vec3 aLip;
#ifdef ROUND
attribute vec3 aArc;
#endif
attribute vec4 aPos;   // x, y, z, angle
attribute vec4 aSize;  // half-width, height, half-depth, skew
attribute vec4 aStyle; // skin + 16 roof + 128 rim, seed, lit, corner radius / unit width / -taper
attribute vec4 aCell;  // bay, storey, height of its foot above the street, canyon
attribute vec4 aTint;  // colour, flags + 64 storeys of base
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
// What a vertex carries costs as much as what a pixel works out, with a million of them: packed, and undone in main.
flat varying vec4 vA; // width, height, depth, unit width
flat varying vec4 vB; // bay, storey, height of its foot, canyon
flat varying vec4 vC; // kind + 4 face + 16 skin + 256 roof + 2048 rim + lit, flags + 64 storeys of base, seed, colour (3 x 8 bits, as roots)
bool has(float f, float bit) { return mod(floor(f / bit), 2.0) > 0.5; }
#ifdef ZONE
uniform vec2 uCut; // how far the near and the middle program reach (m)
invariant gl_Position; // two programs share an edge: shops below, wall above
#endif
void main() {
  #ifdef ZONE
    // Each building is drawn by the one program made for its distance: the others fold it up here.
    vec3 away = cameraPosition - aPos.xyz;
    float gap = length(vec2(max(length(away.xz) - length(vec2(aSize.x + abs(aSize.w) * aSize.z, aSize.z)), 0.0), max(max(away.y - aSize.y, -away.y), 0.0)));
    if (gap < ZONE.x || gap >= ZONE.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  #endif
  float rim = floor(aStyle.x / 128.0), st = aStyle.x - rim * 128.0, roof = floor(st / 16.0), base = floor(aTint.w / 64.0), flags = aTint.w - base * 64.0;
  vec3 n = normal, at = position;
  if (aLip.z < -0.5) {
    // A far box's wall: turned half round if it is the other one that faces us (a turn, not a mirror: it stays wound).
    vec2 r = cameraPosition.xz - aPos.xz;
    float co = cos(aPos.w), sn = sin(aPos.w), across = r.x * sn + r.y * co, turn = abs(n.z) > 0.5 ? across : r.x * co - r.y * sn - aSize.w * across;
    if (turn < 0.0) { n = -n; at.xz = -at.xz; }
  }
  vec2 half2 = aSize.xz;
  float par = rim > 1.5 ? 0.5 : rim > 0.5 ? 1.0 : 0.0, taper = 1.0, s, w, kind = step(0.5, n.y), unit = 0.0;
  if (fract(aTint.w) > .7) par = 0.0;
  float street = n.z > 0.5 ? 1.0 : n.x < -0.5 ? (has(flags, 2.0) ? 1.0 : 0.0) : n.x > 0.5 ? (has(flags, 4.0) ? 1.0 : 0.0) : has(flags, 8.0) ? 1.0 : 2.0;
  vec3 l = vec3(at.x * (half2.x - aLip.x * 0.32 * par), at.y * aSize.y + aLip.y * par, at.z * (half2.y - aLip.x * 0.32 * par));
  #ifdef ROUND
    // Rounded plan: a corner arc between straight sides; s runs along the outline of each quarter.
    float r = min(aStyle.w, min(half2.x, half2.y));
    vec2 q = half2 - r;
    l = vec3(at.x * q.x + aArc.x * r, min(at.y, 1.0) * aSize.y, at.z * q.y + aArc.y * r);
    kind = step(1.5, at.y);
    n = kind > 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(aArc.x, 0.0, aArc.y);
    bool alongX = aArc.z > 0.0;
    float a = abs(aArc.z) - 1.0; // 0 at the middle of the corner, 1 at the straight
    float q1 = alongX ? q.x : q.y;
    w = 2.0 * (q1 + r * 0.7854);
    s = sign((alongX ? at.x : at.z)) * (q1 + r * 0.7854 * (1.0 - a));
    street = 1.0;
  #else
    if (aStyle.w < 0.0) taper = mix(1.0, -aStyle.w, at.y > 0.5 ? 1.0 : 0.0);
    else unit = aStyle.w;
    if (aLip.z > 0.5) {
      // Cornice: 0.55 m out, from 0.75 m under the roof to a little over it; round the corner where a street is.
      bool on = fract(aTint.w) < .7 && rim > 1.5 && (aLip.z < 1.5 || has(flags, aLip.z)), front = aLip.z < 1.5 || aLip.z > 7.5;
      float out1 = 0.55 * aLip.x;
      vec2 o = front ? vec2(at.x < 0.0 ? (has(flags, 2.0) ? out1 : 0.0) : has(flags, 4.0) ? out1 : 0.0, out1) : vec2(out1, at.z > 0.0 ? out1 : has(flags, 8.0) ? out1 : 0.0);
      l = vec3(at.x * (half2.x + o.x), aSize.y + mix(-0.75, 0.52, aLip.y), at.z * (half2.y + o.y));
      if (!on) l = vec3(0.0, aSize.y * 0.5, 0.0);
      kind = 2.0;
    }
    #if defined(SHOP) || defined(NEAR) || defined(MID)
      // A front with shops is cut where they end (the fragment's shopH): SHOP draws what is below, the wall programs the rest.
      float shops = street == 1.0 && aCell.z < 0.5 && has(flags, 1.0) ? min(unit > 0.0 && abs(n.z) > 0.5 ? aCell.y + 1.1 : 4.7, aSize.y) : 0.0;
      #ifdef SHOP
        if (shops == 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        l.y = at.y * shops;
      #else
        l.y = max(l.y, shops);
      #endif
    #endif
    l.xz *= taper;
    s = abs(n.z) > 0.5 ? l.x * n.z : -l.z * n.x;
    w = 2.0 * (abs(n.z) > 0.5 ? half2.x : half2.y);
    if (kind > 1.5 && abs(n.y) > 0.5) s = l.x;
    // Skew: sides lean along x with depth, and get that much longer.
    float k = sqrt(1.0 + aSize.w * aSize.w);
    if (abs(n.x) > 0.5) { s *= k; w *= k; n = normalize(vec3(n.x, 0.0, -n.x * aSize.w)); unit = 0.0; }
    if (abs(n.z) < 0.5 && n.y < 0.5) unit = 0.0;
  #endif
  // Hipped roofs and spires lean back.
  if (aStyle.w < 0.0 && aStyle.w > -0.6 && n.y < 0.5) n = normalize(n + vec3(0.0, (abs(n.z) > 0.5 ? half2.y : half2.x) * (1.0 + aStyle.w) / aSize.y, 0.0));
  vP = kind == 1.0 ? l : vec3(s, l.y, 0.0);
  vA = vec4(kind == 1.0 ? half2.x * taper : w * taper, aSize.y, half2.y * taper, unit);
  vB = aCell;
  vec3 q8 = floor(sqrt(clamp(aTint.rgb, 0.0, 1.0)) * 255.0 + 0.5);
  vC = vec4(kind + 4.0 * street + 16.0 * (st - roof * 16.0) + 256.0 * roof + 2048.0 * rim + min(aStyle.z, 0.98), aTint.w, aStyle.y, q8.r + 256.0 * q8.g + 65536.0 * q8.b);
  l.x += aSize.w * l.z;
  float c = cos(aPos.w), si = sin(aPos.w);
  vWp = vec3(aPos.x + l.x * c + l.z * si, aPos.y + l.y, aPos.z - l.x * si + l.z * c);
  vN = vec3(n.x * c + n.z * si, n.y, -n.x * si + n.z * c);
  gl_Position = cityClip(vWp);
}
`;

/** The middle of Times Square: its screens light the walls around. */
const SQUARE = fromGrid(3690, -345);
/**
 * One text, several programs. A long one is slow for every pixel, whatever it branches past (it leaves room for fewer
 * pixels at a time), so each distance compiles only what it can show: NEAR walls, MID walls, and out to where MID ends
 * SHOP (the band along the pavement) and TOPS (roofs, parapets, cornices); FAR is all of it, simply. With none of them
 * defined: everything, for the odd ones.
 */
export const BOX_FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
uniform sampler2D uSigns; // shop names, 4 across and 16 down
#if defined(NEAR) || defined(MID) || defined(SHOP)
#define WALLS
#endif
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec4 vA;
flat varying vec4 vB;
flat varying vec4 vC;
vec4 vDim;  // width, height, depth, 0 wall / 1 top / 2 cornice
vec4 vSt;   // skin, roof, seed, lit
vec4 vCell; // bay, storey, height of its foot, canyon
vec4 vTint; // colour, storeys of base
vec4 vFace; // 0 neighbour's side, 1 street, 2 back; unit width; flags; rim
void unpack() {
  vec4 c = floor(vC), t = floor(c.x / vec4(4.0, 16.0, 256.0, 2048.0)), q = floor(c.w / vec4(1.0, 256.0, 65536.0, 1.0));
  vec3 rgb = (q.rgb - vec3(256.0 * q.gb, 0.0)) / 255.0;
  float base = floor(c.y / 64.0);
  vDim = vec4(vA.xyz, c.x - 4.0 * t.x);
  vSt = vec4(t.y - 16.0 * t.z, t.z - 8.0 * t.w, vC.z, vC.x - c.x);
  vCell = vB;
  vTint = vec4(rgb * rgb, base);
  vFace = vec4(t.x - 4.0 * t.y, vA.w, c.y - 64.0 * base, t.w);
}
bool has(float f, float bit) { return mod(floor(f / bit), 2.0) > 0.5; }

// The street across the way, in a window: a jagged skyline of warm and dark blocks, lower the higher you are.
/** What mirrored() comes to over many panes: the share of the view its made-up skyline hides, and that skyline's mean colour. */
vec3 mirroredMean(vec3 r, float up, float canyon) {
  float el = r.y / max(length(r.xz), 0.05), top = max(canyon * 1.3 - up, 0.0) / 30.0 + 1e-3;
  vec3 face = mix(vec3(0.05, 0.055, 0.07), vec3(0.36, 0.28, 0.2), 0.45 * smoothstep(-0.2, 0.3, el)) * 0.95;
  return mix(eSky(normalize(vec3(r.x, max(r.y, 0.015), r.z))), face, 0.85 * clamp((1.0 - el / top) / 0.85, 0.0, 1.0));
}
${REFLECT_SITES}
vec3 mirrored(vec3 r, float up, float canyon, float seed) {
  #ifdef LOW
    return mirroredMean(r, up, canyon);
  #else
  vec3 sky = eSky(normalize(vec3(r.x, max(r.y, 0.015), r.z)));
  float turn = r.z / (abs(r.x) + abs(r.z) + 1e-4), az = (r.x < 0.0 ? 2.0 - turn : turn) * 7.854 + seed * 40.0, id = floor(az);
  float e = (0.15 + 0.85 * h11(id)) * max(canyon * 1.3 - up, 0.0) / 30.0;
  float el = r.y / max(length(r.xz), 0.05);
  float block = 1.0 - smoothstep(e - 0.015, e + 0.015, el);
  vec3 face = mix(vec3(0.05, 0.055, 0.07), vec3(0.36, 0.28, 0.2), step(0.55, h11(id + 7.0)) * smoothstep(-0.2, 0.3, el));
  return fallingReflection(r, sky, mix(sky, face * (0.7 + 0.5 * h11(id + 3.0)), block * 0.85));
  #endif
}

// A room behind the pane (van Dongen's interior mapping): q metres into it, d the view ray in the wall's frame (x along, y up, z in).
vec3 room(vec2 q, vec2 cell, vec3 d, vec2 id, float on, float deep) {
  vec3 rnd = h32(id * 1.7 + 3.1), inv = 1.0 / (abs(d) + 1e-4);
  float depth = deep + 3.0 * rnd.x;
  float tx = (d.x > 0.0 ? cell.x - q.x : q.x) * inv.x, ty = (d.y > 0.0 ? cell.y - q.y : q.y) * inv.y, tz = depth * inv.z;
  float t = min(tx, min(ty, tz));
  vec3 hit = vec3(q, 0.0) + d * t;
  vec3 wall = mix(vec3(0.42, 0.38, 0.33), vec3(0.3, 0.33, 0.36), rnd.y) * (0.7 + 0.5 * rnd.z), c = wall * 0.8;
  if (t == ty) c = d.y > 0.0 ? wall * 1.25 : vec3(0.17, 0.13, 0.1);
  // Furniture, shelves: dark lumps along the back wall.
  if (t == tz) c *= hit.y < cell.y * (0.18 + 0.3 * step(0.45, h12(id + floor(hit.x * 1.1)))) ? 0.45 : 1.0;
  float fall = 1.0 / (1.0 + 0.45 * hit.z);
  vec3 lamp = mix(vec3(1.0, 0.58, 0.29), vec3(0.75, 0.68, 0.56), step(0.6, rnd.y)) * (0.6 + 0.5 * rnd.z);
  float strip = t == ty && d.y > 0.0 ? smoothstep(0.35, 0.3, abs(fract(hit.x * 0.5) - 0.5)) * smoothstep(0.35, 0.2, abs(fract(hit.z * 0.5) - 0.5)) : 0.0;
  return c * (vec3(0.17, 0.19, 0.23) * fall + lamp * on * (0.55 + 0.45 * clamp(hit.y / cell.y, 0.0, 1.0))) + lamp * strip * on * 1.1;
}

vec3 brick(vec3 a, vec2 at, vec2 px, float k) {
  if (k <= 0.0) return a;
  float row = floor(at.y / 0.075), sh = 0.5 * mod(row, 2.0), b = pulse(at.y / 0.075, 0.0, 0.86, px.y / 0.075) * pulse(at.x / 0.225 + sh, 0.0, 0.95, px.x / 0.225);
  return a * mix(1.0, mix(1.28, 0.86 + 0.28 * h12(vec2(row, floor(at.x / 0.225 + sh))), b), k);
}

#ifndef TOPS
#define FAR_WALL ${FAR_WALL}
vec3 facade(vec3 wp, vec3 n, vec3 v) {
  vec2 at = vP.xy, size = vDim.xy;
  float skin = vSt.x, seed = vSt.z, litShare = vSt.w, base = vCell.z, canyon = vCell.w, up = base + at.y, face = vFace.x, unit = vFace.y, flags = vFace.z, rim = vFace.w;
  vec3 tint = vTint.rgb;
  float sun = dot(n, eSunDir) > -0.2 ? eSunWall(wp) : 0.0; // half of all walls never see it
  // Sky lost to the street: darkest at the foot of a canyon, open at the roofline.
  float ao = mix(1.0, mix(0.42, 1.0, smoothstep(0.0, max(canyon, 6.0), up + 2.0)), 0.85) * mix(0.75, 1.0, smoothstep(0.0, 5.0, up));
  vec2 px = vec2(length(vec2(dFdx(at.x), dFdy(at.x))), length(vec2(dFdx(at.y), dFdy(at.y)))) + 1e-5;
  float dist = distance(wp, cameraPosition);
  bool street = face > 0.5 && face < 1.5, party = face < 0.5;

  // A row of houses is one box: which house is this, and where in it?
  float W = unit > 0.0 ? unit : size.x, xs = at.x + size.x * 0.5, house = unit > 0.0 ? floor(xs / unit) : 0.0, xu = xs - house * W, key = seed;
  if (unit > 0.0) {
    key = fract(seed + house * 0.381966);
    float own = (1.0 - smoothstep(1.5, 5.0, px.x)) * (house > 0.5 ? 1.0 : 0.0);
    // Neighbours were built together but painted, patched and cleaned apart.
    vec3 other = skin > 2.5 && skin < 3.5 ? mix(vec3(0.2, 0.115, 0.08), vec3(0.3, 0.2, 0.15), key) : skin > 3.5 && skin < 4.5 ? mix(vec3(0.58, 0.55, 0.49), vec3(0.3, 0.3, 0.29), key) : mix(vec3(0.27, 0.12, 0.085), vec3(0.45, 0.33, 0.24), key * key);
    tint = mix(tint, other, own * step(0.42, h11(key * 57.0)));
    if (h11(key * 91.0) > 0.93) tint = mix(tint, vec3(0.52, 0.5, 0.46), own);
  }
  // Blind sides are common brick, whatever the front is dressed in.
  bool dressed = skin > 0.5 && skin < 4.5;
  if (dressed && !street) {
    tint = mix(tint, mix(vec3(0.24, 0.155, 0.12), vec3(0.31, 0.27, 0.23), step(0.62, h11(seed * 17.0))), 0.8) * (0.75 + 0.4 * h11(seed * 31.0));
    if (skin != 2.0) skin = 2.0;
  }
  float style = fract(key * 7.31), shop = street && base < 0.5 && has(flags, 1.0) ? 1.0 : 0.0;
  float shopH = unit > 0.0 ? vCell.y + 1.1 : 4.7, attic = rim > 1.5 && unit > 0.0 ? 0.85 : rim > 0.5 ? 0.6 : 0.0;
  #ifdef SHOP
  const bool inShop = true;
  #elif defined(WALLS)
  const bool inShop = false; // cut off in the vertex shader
  #else
  bool inShop = shop > 0.5 && at.y < shopH;
  #endif
  float y0 = shop > 0.5 ? shopH : 0.0, H = max(size.y - y0 - attic, 1.0);

  // --- Families: where the glass is (shares of bay and storey), what is between.
  vec4 g = vec4(0.27, 0.73, 0.24, 0.78);
  vec3 wall = tint, band = tint, trim = mix(tint, vec3(0.5, 0.46, 0.39), 0.6);
  float f0 = 0.07, rough = 0.8, wave = 0.006, rev = 0.2, stone = 0.0, sash = 1.0;
  vec2 bf = vCell.xy;
  if (skin < 0.5) {
    float m = 0.035 / bf.x;
    g = vec4(m, 1.0 - m, style < 0.35 ? 0.05 : 0.24, 0.985);
    wall = mix(vec3(0.34, 0.35, 0.36), tint * 1.3, step(0.4, style));
    band = tint * 0.55 + 0.02;
    f0 = 0.16 + 0.16 * style; rough = 0.35; wave = 0.014; rev = 0.0; sash = 0.0;
  } else if (skin < 1.5) {
    // Piers run up unbroken; spandrels between them are set back and darker.
    g = style < 0.5 ? vec4(0.22, 0.78, 0.2, 0.8) : style < 0.8 ? vec4(0.15, 0.85, 0.26, 0.84) : vec4(0.27, 0.73, 0.22, 0.8);
    band = tint * (style < 0.55 ? 0.62 : 0.85); rev = 0.32; stone = 1.0;
  } else if (skin < 2.5) {
    if (unit > 0.0) g = vec4(0.2, 0.8, 0.2, 0.76);
    rev = 0.16;
  } else if (skin < 3.5) { g = vec4(0.23, 0.77, 0.14, 0.76); rev = 0.26; }
  else if (skin < 4.5) { g = vec4(0.13, 0.87, 0.12, 0.8); rev = 0.38; trim = tint * 1.1; }
  else if (skin < 5.5) g = vec4(0.0);
  else if (skin < 6.5) {
    float m = 0.09 / bf.x;
    g = style < 0.72 ? vec4(m, 1.0 - m, 0.27, 0.99) : vec4(0.0, 1.0, 0.38, 0.88);
    band = style < 0.72 ? tint * 0.7 : tint; f0 = 0.12; rough = 0.4; rev = 0.1; sash = 0.0; wave = 0.01;
  } else if (skin < 7.5) { g = vec4(0.2, 0.8, 0.3, 0.8); rev = 0.14; trim = tint * 0.9; }
  else { g = vec4(0.12, 0.88, 0.8, 0.9); rough = 0.45; rev = 0.0; sash = 0.0; }
  if (!street && dressed) { g = vec4(0.32, 0.68, 0.27, 0.74); trim = tint * 0.85; stone = 0.0; }
  if (inShop) g = vec4(0.0);

  vec2 cell = vec2(W / max(1.0, floor(W / bf.x + 0.5)), H / max(1.0, floor(H / bf.y + 0.5)));
  vec2 p = vec2(xu, at.y - y0) / cell, w = px / cell, id = floor(p), f = p - id;
  float storey = id.y + (shop > 0.5 ? 1.0 : 0.0), seen = 1.0 - smoothstep(0.3, 0.85, max(w.x, w.y));
  bool foot = base < 0.5 && storey < vTint.w && street;
  float mx = pulse(p.x, g.x, g.y, w.x), my = pulse(p.y, g.z, g.w, w.y), glass = mx * my;
  if (at.y > y0 + H || at.y < y0) glass = 0.0;
  // Only here and there does a window look out over the neighbour's roof.
  if (party && skin > 0.5) glass *= mix(0.2, step(0.8, h12(vec2(id.x, seed * 71.0))), 1.0 - smoothstep(0.3, 0.85, w.x));

  vec3 alb = skin < 0.5 || skin > 5.5 && skin < 6.5 ? mix(wall, band, mx * (1.0 - my)) : stone > 0.5 ? mix(wall, band, mx * (1.0 - my) * (foot ? 0.0 : 1.0)) : wall;

  // --- Far away: one average of wall and window, and out.
  #ifndef NEAR
  #ifdef FAR
  const float gone = 1.0;
  #else
  float gone = smoothstep(FAR_WALL * 0.75, FAR_WALL, px.y);
  #endif
  vec3 afar = vec3(0.0);
  if (gone > 0.0) {
    vec3 alb0 = alb; float glass0 = glass;
    if (inShop) { alb = vec3(0.13, 0.11, 0.1); glass = 0.55; }
    // The means of what the long way works out below, from the same random numbers: the change-over moves nothing.
    vec3 sh = lit(n, wp, ao, sun), gl = vec3(0.0);
    if (glass > 0.0) {
      vec3 rnd = h32(id);
      float fr = f0 + (1.0 - f0) * pow(1.0 - max(-dot(n, v), 0.0), 5.0), share = litShare * 0.45, on = inShop ? 0.6 : mix(share, step(rnd.x, share), seen);
      vec3 cloth = vec3(0.34, 0.32, 0.28) * (0.3 * ao * (0.6 + 0.6 * rnd.x) + vec3(0.3, 0.19, 0.1) * on);
      vec3 avg = vec3(0.028, 0.03, 0.034) * (0.6 + 0.4 * ao) + vec3(0.4, 0.24, 0.12) * on * (0.2 + 0.9 * mix(0.5, rnd.y * rnd.y, seen));
      avg = mix(avg, cloth, mix(0.2, max(rnd.z - 0.55, 0.0) * 1.9, seen) * (skin < 0.5 ? 0.4 : 1.0));
      if (skin < 0.5) avg = avg * mix(vec3(1.0), tint * 5.0, 0.6) + tint * 0.12 * sh;
      gl = avg * (1.0 - fr) + mirroredMean(reflect(v, n), up, canyon) * fr * (rev > 0.0 ? 0.91 : 1.0) + sunSpec(n, v, 0.16, f0, sun * (rev > 0.0 ? 0.65 : 1.0));
    }
    afar = mix(alb * (0.93 + 0.14 * h11(floor(at.y / 9.0) + key * 50.0)) * sh, gl, glass);
    if (gone >= 1.0) return afar;
    alb = alb0; glass = glass0;
  }
  #endif
  #ifndef FAR

  #ifdef MID
  const float near = 0.0;
  #else
  float near = 1.0 - smoothstep(0.015, ${NEAR_WALL}, max(px.x, px.y));
  #endif
  id += vec2(key * 91.0 + house * 7.0, seed * 37.0 + (n.x > 0.5 ? 17.0 : 0.0) + (n.z > 0.5 ? 31.0 : 0.0));
  vec3 along = vec3(n.z, 0.0, -n.x), d = vec3(dot(v, along), v.y, max(-dot(v, n), 0.06)), nn = n;
  float under = 1.0; // shade cast by ledges
  if (inShop) {
    // Shopfronts: stall riser, plate glass, transom, a fascia with the name; every third bay a door.
    float n1 = max(1.0, floor(W / 6.4 + 0.5)), sw = W / n1, si = floor(xu / sw), sx = xu - si * sw;
    vec3 r = h32(vec2(si + house * 5.0, seed * 173.0) + (n.x > 0.0 ? 9.0 : 2.0)), r2 = h32(r.xy * 90.0);
    bool lobby = unit == 0.0 && r.z > 0.7;
    vec3 paint1 = r.x < 0.3 ? vec3(0.03, 0.032, 0.035) : r.x < 0.45 ? vec3(0.05, 0.12, 0.08) : r.x < 0.6 ? vec3(0.3, 0.035, 0.03) : r.x < 0.72 ? vec3(0.05, 0.08, 0.2) : r.x < 0.85 ? vec3(0.45, 0.42, 0.36) : vec3(0.42, 0.26, 0.05);
    vec3 frame = lobby ? mix(vec3(0.5, 0.46, 0.38), tint, 0.4) : r2.x < 0.5 ? vec3(0.04) : vec3(0.3, 0.3, 0.31);
    float pier = 1.0 - pulse(sx / sw, 0.045, 0.955, px.x / sw), sign0 = lobby ? 0.0 : pulse(at.y / shopH, 0.74, 0.92, px.y / shopH), top1 = shopH * (lobby ? 0.86 : 0.72);
    float dw = 1.25, dx = r2.y < 0.5 ? sw * 0.5 : r2.y < 0.75 ? sw * 0.2 : sw * 0.8, door = line(sx, dx, dw * 0.5, px.x);
    float gx = 1.0 - pier, gy = line(at.y, (0.5 + top1) * 0.5, (top1 - 0.5) * 0.5, px.y);
    float pane = gx * max(gy, door * step(at.y, top1)), bars = max(line(abs(sx - dx), dw * 0.5, 0.05, px.x), max(line(at.y, 2.55, 0.04, px.y), pulse(sx / 2.1, 0.0, 0.03, px.x / 2.1) * (1.0 - door)));
    // Closed for good, or not open yet: a rolled steel shutter.
    bool shut = !lobby && r2.z > 0.87;
    if (shut) { alb = vec3(0.2, 0.2, 0.2) * (0.6 + 0.5 * mix(0.5, fract(at.y / 0.1), near)); pane = 0.0; }
    alb = mix(mix(frame, trim, pier * 0.8), alb, shut ? 1.0 - pier : 0.0);
    alb = mix(alb, paint1, sign0);
    vec3 glow = vec3(0.0);
    if (sign0 > 0.01 && r2.x > 0.12 && sw > 2.5) {
      // The name, painted or in lit letters.
      float tw = min(sw * 0.8, 4.6), hgt = tw / 8.0;
      vec2 q = vec2((sx - sw * 0.5) / tw + 0.5, (at.y / shopH - 0.83) * shopH / hgt + 0.5);
      float which = floor(h11(r.y * 77.0 + r.z) * 64.0);
      vec2 org = vec2(mod(which, 4.0), floor(which / 4.0)), sc = vec2(0.25, 0.0625);
      if (q.x > 0.01 && q.x < 0.99 && q.y > 0.02 && q.y < 0.98) {
        float ink = textureGrad(uSigns, (org + q) * sc, vec2(px.x / tw, 0.0) * sc, vec2(0.0, px.y / hgt) * sc).r;
        vec3 letters = r.x > 0.72 && r.x < 0.85 ? vec3(0.03) : r2.y > 0.4 ? vec3(0.62, 0.6, 0.53) : vec3(0.6, 0.42, 0.12);
        alb = mix(alb, letters, ink);
        glow = letters * ink * step(0.55, r2.z) * 1.6;
      }
    }
    vec3 col = alb * lit(n, wp, ao, sun) + glow;
    if (pane > 0.003) {
      float nv = max(-dot(n, v), 0.0), fr = 0.05 + 0.95 * pow(1.0 - nv, 5.0);
      // Lamps along the ceiling, dark goods and people below.
      float trade = 0.12 + 0.6 * r.y * r.y;
      vec3 inside = mix(vec3(0.42, 0.25, 0.13), vec3(0.36, 0.33, 0.27), step(0.7, r2.y)) * trade * mix(0.35, 1.5, smoothstep(0.6, top1, at.y + 0.9 * fnoise(vec2(at.x * 1.7, seed * 7.0), px.x * 1.7))) + 0.02;
      #ifndef LOW
      if (near > 0.0) {
        vec3 deep = room(vec2(sx, at.y), vec2(sw, shopH * 0.86), d, vec2(si + house * 3.0, seed * 57.0), trade, 5.0);
        // Goods in the window: two low shelves, most of a metre in.
        vec2 wq = vec2(sx, at.y) + d.xy / d.z * 0.7;
        if (!lobby && wq.y > 0.5 && wq.y < 1.55 && abs(wq.x - dx) > 0.75) {
          float shelf = floor((wq.y - 0.5) / 0.52), fy = (wq.y - 0.5) / 0.52 - shelf, wide = 0.13 + 0.2 * h11(shelf + r.x * 60.0), n0 = floor(wq.x / wide), tall = 0.35 + 0.5 * h12(vec2(n0, shelf + r.z * 50.0)), fx = abs(fract(wq.x / wide) - 0.5);
          vec3 good = mix(paint1 + 0.06, h32(vec2(n0, shelf + r.y * 40.0)), 0.35) * (0.35 + 0.5 * fy);
          vec3 shown = fy < 0.06 ? vec3(0.09, 0.075, 0.06) : fy < tall && fx < 0.42 ? good : deep * 0.55;
          deep = shown * (0.16 + trade * 1.3);
        }
        inside = mix(inside, deep, near);
      }
      #endif
      vec3 gl = inside * (1.0 - fr) + mirrored(reflect(v, n), up, canyon, seed) * fr + sunSpec(n, v, 0.06, 0.05, sun);
      vec3 metalLight = lit(n, wp, ao, sun);
      col = mix(col, mix(gl, frame * metalLight, bars * gx), pane);
      #ifndef LOW
      if (door > 0.0 && at.y < 1.75 && max(px.x, px.y) < 0.08) {
        // A 42 cm pull with stand-offs and a brushed kick plate, in metres across the door leaf.
        float handleX = dx + (r.x < 0.5 ? -0.43 : 0.43);
        float handle = line(sx, handleX, 0.016, px.x) * line(at.y, 1.04, 0.21, px.y);
        float mounts = line(sx, handleX, 0.026, px.x) * line(abs(at.y - 1.04), 0.18, 0.025, px.y);
        float kick = line(sx, dx, 0.55, px.x) * line(at.y, 0.145, 0.11, px.y);
        vec3 steel = metalLight * vec3(0.34, 0.35, 0.35) + mirrored(reflect(v, n), up, canyon, seed) * 0.27;
        col = mix(col, steel * 0.78, kick * (1.0 - smoothstep(0.035, 0.08, max(px.x, px.y))));
        col = mix(col, steel * (1.0 + line(sx, handleX - 0.006, 0.004, px.x)), max(handle, mounts) * (1.0 - smoothstep(0.035, 0.08, max(px.x, px.y))));
      }
      #endif
    }
    #ifndef NEAR
    col = mix(col, afar, gone);
    #endif
    return col;
  }
  #ifndef SHOP

  // Fire escapes, once the real ones are too far off to be drawn.
  float iron = 1.0;
  if (has(flags, 16.0) && street && at.y > y0 && unit > 0.0) {
    float k = smoothstep(280.0, 360.0, dist) * step(abs(xu - W * 0.5), W * 0.23) * (0.25 + 0.5 * pulse(p.y, 0.02, 0.3, w.y));
    iron = 1.0 - k;
    glass *= 1.0 - 0.7 * k;
  }

  bool balconies = skin > 6.5 && skin < 7.5 && street && tint.r > 0.42 && cell.y < 3.3;
  if (foot && (dressed || skin > 6.5 && skin < 7.5)) alb = mix(alb, vec3(0.5, 0.46, 0.38), 0.85); // jambs too
  vec3 col = vec3(0.0);
  // The wall, where any of it shows: up close half of all pixels are nothing but pane.
  if (glass < 0.998 || balconies) {
    // --- Dressing of the wall.
    if (dressed || skin > 6.5 && skin < 7.5) {
      bool ashlar = skin < 1.5 || skin > 2.5 && skin < 3.5 || foot;
      if (ashlar) {
        // Coursed stone; the base storeys have deep joints.
        vec2 c = foot || skin > 2.5 ? vec2(1.1, 0.56) : vec2(1.4, 0.62);
        float row = floor(at.y / c.y), j = max(pulse(at.y / c.y, 0.0, (foot ? 0.05 : 0.018) / c.y, px.y / c.y), pulse(at.x / c.x + 0.5 * mod(row, 2.0), 0.0, 0.015 / c.x, px.x / c.x));
        alb *= (1.0 - (foot ? 0.55 : 0.3) * j) * mix(1.0, 0.92 + 0.16 * h12(vec2(row, floor(at.x / c.x + 0.5 * mod(row, 2.0)))), near);
      } else if (skin < 2.5 || skin > 6.5) alb = brick(alb, at, px, near);
      if (street && !inShop && at.y < y0 + H) {
        // Lintels over and sills under the windows; a hood on brownstones; a ledge at every floor of cast iron.
        float wide = 0.12 / cell.x, sill = pulse(p.y, g.z - 0.14 / cell.y, g.z, w.y) * pulse(p.x, g.x - wide, g.y + wide, w.x), lint = pulse(p.y, g.w, g.w + 0.2 / cell.y, w.y) * pulse(p.x, g.x - wide, g.y + wide, w.x);
        if (skin > 1.5 && skin < 3.5) {
          alb = mix(alb, trim * 1.05, clamp(sill + lint, 0.0, 1.0) * (skin > 2.5 ? 0.55 : step(0.2, style)));
          under -= 0.5 * pulse(p.y, g.z - 0.26 / cell.y, g.z - 0.14 / cell.y, w.y) * mx;
        } else if (skin > 3.5 && skin < 4.5) {
          float ledge = pulse(p.y, 0.89, 1.0, w.y);
          alb = mix(alb, trim * 1.12, ledge);
          under -= 0.55 * pulse(p.y, 0.82, 0.89, w.y);
          // Columns: round, so light turns across them.
          float col = (fract(p.x + g.x) * cell.x - g.x * cell.x) / (g.x * cell.x);
          if (abs(col) < 1.0 && f.y < 0.82) nn = normalize(n + along * col * 0.75 * (1.0 - smoothstep(0.1, 0.3, px.x)));
        }
        if (vTint.w > 0.5 && base < 0.5) alb = mix(alb, vec3(0.5, 0.46, 0.38), pulse((at.y - y0) / size.y, (cell.y * max(vTint.w - (shop > 0.5 ? 1.0 : 0.0), 0.0) - 0.3) / size.y, (cell.y * max(vTint.w - (shop > 0.5 ? 1.0 : 0.0), 0.0) + 0.2) / size.y, px.y / size.y));
        // Party line between houses: a downpipe's shadow.
        if (unit > 0.0) alb *= 1.0 - 0.4 * line(min(xu, W - xu), 0.0, 0.05, px.x);
      }
      // Painted-over advertisements on blind walls, nearly gone.
      if (party && size.y > 14.0 && h11(seed * 13.0) > 0.86) alb = mix(alb, vec3(0.42, 0.4, 0.36), 0.35 * step(abs(at.x), size.x * 0.33) * step(size.y * 0.62, at.y) * step(at.y, size.y * 0.9) * smoothstep(0.35, 0.6, fnoise(at * 0.9, px.x)));
    }
    if (rim > 1.5 && street && at.y > size.y - 0.75) alb = trim * 0.95; // behind the cornice, or in its place far off
    if (rim > 1.5 && street) under -= 0.5 * smoothstep(size.y - 1.7, size.y - 0.75, at.y) * step(at.y, size.y - 0.75);
    if (skin > 7.5) {
      float k = 1.0 - smoothstep(0.25, 0.6, px.x / 0.28);
      nn = normalize(n + along * sin(at.x * 22.44) * 0.45 * k);
    }
    if (skin > 4.5 && skin < 5.5) alb *= size.y > 20.0 ? 0.9 + 0.2 * pulse(at.x / 3.0, 0.0, 0.03, px.x / 3.0) : mix(0.82, 0.55 + 0.6 * smoothstep(0.1, 0.8, fract(at.y / 0.3)), (1.0 - smoothstep(0.25, 0.6, px.y / 0.3)) * step(2.9, size.y));
    // Weather: soot in patches, rain streaks under ledges, splash at the foot.
    float grain = fnoise(at * vec2(0.9, 0.16) + seed * 50.0, px.x * 0.9) - 0.5;
    alb *= 1.0 + 0.2 * (vnoise(at * 0.07 + seed * 20.0) - 0.5) + 0.24 * grain * (skin < 0.5 ? 0.4 : 1.0);
    if (dressed) alb *= 1.0 - 0.2 * smoothstep(9.0, 0.0, size.y - at.y) * smoothstep(0.45, 0.75, fnoise(vec2(at.x * 0.8, seed * 9.0), px.x * 0.8));
    alb *= 1.0 - 0.3 * smoothstep(1.2, 0.0, up);
    vec2 sq = wp.xz - vec2(${SQUARE.x.toFixed(1)}, ${SQUARE.z.toFixed(1)});
    vec3 spill = mix(vec3(0.26, 0.13, 0.2), vec3(0.12, 0.17, 0.28), 0.5 + 0.5 * sin(at.x * 0.13 + seed * 20.0)) * exp(-dot(sq, sq) / 16900.0) * smoothstep(80.0, 15.0, up);
    alb *= iron;
    col = alb * (lit(nn, wp, ao, sun) + spill) * clamp(under, 0.25, 1.0) + (rough < 0.6 ? sunSpec(nn, v, max(rough, 0.3), 0.04, sun) * 0.4 : vec3(0.0));
  }

  // White-brick blocks and some projects have balconies: a slab edge and a rail, in runs up the front.
  if (balconies) {
    float run = step(0.62, h11(floor(p.x / 2.0) + seed * 19.0)) * step(1.0, storey), many = mix(0.38, run, seen);
    float slab = pulse(p.y, 0.0, 0.07, w.y), rail = pulse(p.y, 0.07, 0.4, w.y);
    col = mix(col, col * 0.55, many * (1.0 - slab) * (1.0 - rail));
    col = mix(col, vec3(0.5, 0.48, 0.45) * lit(n, wp, ao, sun), slab * many);
    col = mix(col, tint * 0.8 * lit(n, wp, ao, sun), rail * many * mix(0.55, pulse(at.x / 0.14, 0.0, 0.4, px.x / 0.14), near));
    glass *= 1.0 - 0.55 * rail * many;
  }

  if (glass > 0.002) {
    vec3 rnd = h32(id);
    vec2 lo = g.xz * cell, hi = g.yw * cell, mp = f * cell;
    float side = 0.0;
    vec3 reveal = vec3(0.0);
    #ifndef LOW
    if (rev > 0.0 && near > 0.0) {
      // The pane sits back in the wall: look past the edge and see the jamb, the sill or the head instead.
      vec2 q = mp + d.xy / d.z * rev;
      vec3 jn = vec3(0.0);
      if (q.x < lo.x) jn = along; else if (q.x > hi.x) jn = -along;
      if (q.y < lo.y) jn = vec3(0.0, 1.0, 0.0); else if (q.y > hi.y) jn = vec3(0.0, -1.0, 0.0);
      if (dot(jn, jn) > 0.5) { side = near; reveal = (jn.y > 0.5 ? trim : alb) * lit(jn, wp, ao * 0.7, sun * 0.6); }
      mp = mix(mp, clamp(q, lo, hi), near);
    }
    #endif
    vec3 pane = n + (vec3(rnd.xy, rnd.z) - 0.5) * wave * seen * 2.0;
    #ifndef LOW
      // Float glass is never flat: each pane bows a little and bends what it mirrors.
      pane += (along * (f.x - 0.5) + vec3(0.0, f.y - 0.5, 0.0)) * wave * 1.6 * seen * (rnd.x - 0.3);
    #endif
    pane = normalize(pane);
    float fr = f0 + (1.0 - f0) * pow(1.0 - max(-dot(pane, v), 0.0), 5.0), share = litShare * 0.45; // the sun is still up
    vec3 refl = mirrored(reflect(v, pane), up, canyon, seed);
    float on = mix(share, step(rnd.x, share), seen), blind = rnd.z > 0.55 ? (rnd.z - 0.55) * 1.9 : 0.0, by = (mp.y - lo.y) / (hi.y - lo.y);
    vec3 cloth = vec3(0.34, 0.32, 0.28) * (0.3 * ao * (0.6 + 0.6 * rnd.x) + vec3(0.3, 0.19, 0.1) * on) * (0.8 + 0.4 * rnd.y);
    vec3 avg = vec3(0.028, 0.03, 0.034) * (0.6 + 0.4 * ao) + vec3(0.4, 0.24, 0.12) * on * (0.2 + 0.9 * mix(0.5, rnd.y * rnd.y, seen));
    // Shades drawn to different heights: what gives a wall of windows its flicker.
    avg = mix(avg, cloth, mix(0.2, smoothstep(1.0 - blind - 0.04, 1.0 - blind + 0.04, by), seen) * (skin < 0.5 ? 0.4 : 1.0));
    vec3 inside = avg;
    #ifndef LOW
    if (near > 0.0 && side < 1.0) inside = mix(avg, by > 1.0 - blind ? cloth : room(mp, cell, d, id, on, 4.0), near);
    #endif
    vec3 body = inside * (skin < 0.5 ? mix(vec3(1.0), tint * 5.0, 0.6) : vec3(1.0)) + (skin < 0.5 ? tint * 0.12 * lit(n, wp, ao, sun) : vec3(0.0));
    float shade = 1.0;
    if (rev > 0.0) {
      // How far the lintel's and jamb's shadow reaches down the pane.
      float nl = max(dot(n, eSunDir), 0.05), drop = rev * eSunDir.y / nl / cell.y, lean = rev * dot(along, eSunDir) / nl / cell.x;
      float s1 = smoothstep(-0.03, 0.03, g.w - drop - f.y), s2 = lean > 0.0 ? smoothstep(-0.03, 0.03, g.y - lean - f.x) : smoothstep(-0.03, 0.03, f.x - g.x + lean);
      shade = mix(0.65, s1 * s2, seen);
    }
    vec3 gl = body * (1.0 - fr) + refl * fr * (rev > 0.0 ? 0.75 + 0.25 * shade : 1.0) + sunSpec(pane, v, mix(0.16, 0.045, seen), f0, sun * shade);
    if (sash > 0.5 && px.x < 0.26) {
      // Double-hung sashes: a frame, and a bar half way up; big panes also have one down the middle.
      vec2 e = min(mp - lo, hi - mp), span = hi - lo;
      float bar = max(max(line(e.x, 0.0, 0.055, px.x), line(e.y, 0.0, 0.055, px.y)), max(line(mp.y, lo.y + span.y * (skin > 3.5 && skin < 4.5 ? 0.72 : 0.5), 0.03, px.y), span.x > 1.5 ? line(mp.x, (lo.x + hi.x) * 0.5, 0.035, px.x) : 0.0));
      gl = mix(gl, (h11(key * 23.0) < 0.5 ? vec3(0.32, 0.31, 0.29) : vec3(0.06, 0.055, 0.05)) * lit(n, wp, ao * 0.8, sun * shade), bar * (1.0 - smoothstep(0.1, 0.26, px.x)));
      // An air conditioner on the sill.
      if (skin > 1.5 && skin < 3.5 && rnd.y > 0.84 || skin > 6.5 && rnd.y > 0.66) {
        float ac = line(mp.x, (lo.x + hi.x) * 0.5, 0.32, px.x) * line(mp.y, lo.y + 0.2, 0.2, px.y) * (1.0 - smoothstep(0.12, 0.26, px.x));
        gl = mix(gl, vec3(0.36, 0.35, 0.32) * (0.55 + 0.6 * pulse(mp.y / 0.05, 0.0, 0.6, px.y / 0.05)) * lit(n, wp, ao, sun), ac);
      }
    }
    col = mix(col, mix(gl, reveal, side), glass);
  }
  // Front doors: up the stoop on the parlour floor of a brownstone, at the pavement for the rest.
  if (street && base < 0.5 && shop < 0.5 && unit > 0.0 && px.x < 0.27) {
    bool stoop = has(flags, 32.0);
    float dy = stoop ? 1.55 : 0.15, dx = W * 0.77, o = line(xu, dx, 0.62, px.x) * line(at.y, dy + 1.25, 1.25, px.y), rim1 = line(xu, dx, 0.92, px.x) * line(at.y, dy + 1.4, 1.5, px.y);
    col = mix(col, trim * lit(n, wp, ao, sun), rim1);
    vec3 dc = key < 0.35 ? vec3(0.07, 0.035, 0.02) : key < 0.6 ? vec3(0.02) : key < 0.8 ? vec3(0.16, 0.025, 0.02) : vec3(0.02, 0.05, 0.035);
    float panel = max(line(abs(xu - dx), 0.3, 0.2, px.x) * pulse((at.y - dy) / 0.85, 0.1, 0.85, px.y / 0.85), 0.0);
    col = mix(col, mix(dc, dc * 1.7, panel) * lit(n, wp, ao * 0.7, sun * 0.6) + vec3(0.5, 0.32, 0.16) * step(dy + 2.0, at.y) * 0.5, o);
  }
  #ifndef NEAR
  col = mix(col, afar, gone);
  #endif
  return col;
  #endif
  #else
  return afar;
  #endif
}
#endif
#ifndef WALLS

vec3 flatRoof(vec3 wp, vec3 v) {
  vec3 q = vP;
  vec2 half2 = vDim.xz;
  float kind = vSt.y, seed = vSt.z, up = vCell.z + vDim.y, canyon = vCell.w, unit = vFace.y, sun = eSun(wp), px = length(fwidth(q.xz)) * 0.7 + 1e-5;
  vec2 e2 = half2 - abs(q.xz);
  float e = min(e2.x, e2.y), key = seed;
  if (unit > 0.0) {
    // Each house has its own roof, and a low wall between it and the next.
    float x = q.x + half2.x, i = floor(x / unit);
    key = fract(seed + i * 0.381966);
    e = min(e, min(x - i * unit, (i + 1.0) * unit - x));
    if (px < 3.0) kind = h11(key * 41.0) < 0.55 ? 0.0 : h11(key * 77.0) < 0.75 ? 1.0 : 3.0;
  }
  float tone = fract(key * 5.0), blot = fnoise(q.xz * 0.22 + key * 40.0, px * 0.22) - 0.5;
  // Tar and gravel, silver-painted felt, planting, pale membrane, terraces.
  vec3 a = vec3(0.095, 0.092, 0.088) * (0.75 + 0.7 * tone);
  if (kind > 0.5 && kind < 1.5) a = vec3(0.4, 0.4, 0.39) * (0.8 + 0.3 * tone) * (1.0 - 0.2 * smoothstep(0.5, 0.75, vnoise(q.xz * 0.3 + key * 31.0)));
  else if (kind > 1.5 && kind < 2.5) {
    a = mix(vec3(0.075, 0.12, 0.035), vec3(0.15, 0.15, 0.06), fnoise(q.xz * 0.6 + key * 9.0, px * 0.6));
    a = mix(vec3(0.38, 0.36, 0.33), a, smoothstep(1.4, 1.5, e));
  } else if (kind > 2.5 && kind < 3.5) a = vec3(0.42, 0.41, 0.38) * (0.85 + 0.25 * tone);
  else if (kind > 3.5) {
    a = vec3(0.33, 0.25, 0.2) * (1.0 - 0.14 * max(pulse(q.x, 0.0, 0.05, px), pulse(q.z, 0.0, 0.05, px)));
    a = mix(a, vec3(0.07, 0.11, 0.035), step(0.6, h12(floor(q.xz / 3.0) + key * 30.0)) * smoothstep(2.6, 2.4, e));
  }
  #ifndef FAR
  a *= 1.0 + 0.25 * (fnoise(q.xz * 3.0, px * 3.0) - 0.5);
  if (kind < 1.5 || kind > 2.5 && kind < 3.5) a *= 1.0 - 0.22 * pulse(q.x, 0.0, 0.05, px);
  #endif
  a *= 1.0 + 0.36 * blot;
  // Patches, ponding stains and a dirty strip along the parapet.
  a *= 1.0 - 0.25 * smoothstep(0.62, 0.8, vnoise(q.xz * 0.11 + key * 77.0)) - 0.2 * smoothstep(1.2, 0.1, e) + 0.25 * step(0.86, h12(floor(q.xz / vec2(2.3, 3.4)) + key * 63.0)) * (1.0 - smoothstep(0.5, 2.0, px));
  #ifndef FAR
  // Skylights and hatches.
  if (kind < 3.5 && px < 1.2 && vDim.x > 4.0) {
    vec2 c = floor(q.xz / 7.0), l = abs(fract(q.xz / 7.0) - 0.5) * 7.0;
    float k = step(0.72, h12(c + key * 19.0)) * line(l.x, 0.0, 0.7, px) * line(l.y, 0.0, 1.1, px) * step(2.2, e);
    a = mix(a, vec3(0.2, 0.23, 0.25), k);
  }
  #endif
  if (vFace.w < 0.5 || px > 0.8) a = mix(a, vTint.rgb, 0.5 * smoothstep(0.55 + px, 0.2, e)); // the parapet's top, when it isn't built
  if (unit > 0.0 && px < 2.0) a = mix(a, vec3(0.2, 0.15, 0.12), line(e, 0.0, 0.16, px));
  float ao = mix(0.55, 1.0, smoothstep(0.0, max(canyon, 6.0), up + 6.0)) * mix(0.72, 1.0, smoothstep(0.0, 1.6, e));
  return a * lit(vec3(0.0, 1.0, 0.0), wp, ao, sun) + sunSpec(vec3(0.0, 1.0, 0.0), v, 0.55, 0.03, sun);
}
#endif

void main() {
  unpack();
  vec3 v = normalize(vWp - cameraPosition), col;
  #ifdef WALLS
  col = facade(vWp, normalize(vN), v);
  #else
  #ifndef FAR
  if (vDim.w > 1.5) {
    // Cornice: brackets under a moulded face, in the trim's own colour.
    vec3 n = normalize(vN), a = mix(vTint.rgb, vec3(0.5, 0.46, 0.39), 0.6);
    if (vFace.y > 0.0) {
      float k = fract(vSt.z + floor((vP.x + vDim.x * 0.5) / vFace.y) * 0.381966);
      a = mix(a, k < 0.3 ? vec3(0.07, 0.05, 0.04) : k < 0.5 ? vec3(0.1, 0.14, 0.11) : a, step(0.4, h11(k * 9.0)));
    }
    float y = vP.y - vDim.y, px = max(fwidth(vP.x), fwidth(vP.y)) + 1e-5;
    if (abs(n.y) < 0.5) a *= (1.0 - 0.6 * pulse(vP.x / 0.62, 0.0, 0.5, px / 0.62) * line(y, -0.5, 0.2, px)) * (1.0 - 0.35 * line(y, 0.25, 0.03, px) - 0.35 * line(y, -0.2, 0.03, px));
    col = a * lit(n, vWp, n.y < -0.5 ? 0.45 : 0.9, eSun(vWp));
  } else
  #endif
  if (vDim.w > 0.5) col = vP.y > vDim.y + 0.3 ? mix(vTint.rgb, vec3(0.36, 0.34, 0.31), 0.6) * lit(vec3(0.0, 1.0, 0.0), vWp, 0.95, eSun(vWp)) : flatRoof(vWp, v);
  #ifdef TOPS
  else col = (vFace.w > 1.5 ? mix(vTint.rgb, vec3(0.5, 0.46, 0.39), 0.6) * 0.95 : vTint.rgb) * lit(normalize(vN), vWp, 0.95, eSun(vWp)); // the inner face of a parapet
  #else
  else col = facade(vWp, normalize(vN), v);
  #endif
  #endif
  // Only damaged instances sample the fracture material. The stage rides in the existing flag word.
  float damage = fract(vC.y);
  if (damage > 0.1) {
    vec2 at = vDim.w == 1.0 ? vWp.xz : vec2(vP.x, vP.y);
    float px = max(fwidth(at.x), fwidth(at.y));
    float grain = fnoise(at * .64 + vSt.z * 31.0, px * .64);
    float seam = abs(at.y - vDim.y * (.48 + .16 * vSt.z)
                     - sin(at.x * .29 + vSt.z * 14.0) * 1.5 - (grain - .5) * 2.9);
    float scar = 1.0 - smoothstep(.16, (damage > .4 ? 2.8 : 1.5) + px, seam);
    col = mix(col, col * .16 + vec3(.016, .012, .010), scar * .94);
    if (damage > .7) {
      vec2 shard = mat2(.86,.51,-.51,.86) * at / vec2(1.9,.94);
      shard.x += floor(shard.y) * .38;
      float edge = min(abs(fract(shard.x)-.5)*1.9,abs(fract(shard.y)-.5)*.94);
      float joint = (1.0-smoothstep(.015,.10+px,edge)) * (1.0-smoothstep(.17,.55,px));
      float fleck = mix(h12(floor(shard+.5)), .5, smoothstep(.12,.8,px));
      vec3 stone = mix(vec3(.090,.072,.059), vec3(.25,.22,.18), .68*grain+.32*fleck);
      col = stone * (1.0-.57*joint) * lit(normalize(vN),vWp,.92,eSun(vWp));
    }
  }
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
