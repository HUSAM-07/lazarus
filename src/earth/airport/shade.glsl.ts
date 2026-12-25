import { GRAIN_GLSL } from "./grain";
import { EARTH_CURVE_GLSL, EARTH_LIGHT_GLSL } from "../light";
import { indoorUniforms, INDOOR_GLSL } from "./indoor";
import { EAST_DOOR, RADAR, ROOM, WEST_DOOR, Y } from "./plan";

export { indoorUniforms };
const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${+v.toFixed(4)}`);

/** The airfield is drawn a hair nearer the eye than the terrain under it (0.14 % from 700 m on), as the city is: no flicker, nothing shifts. */
export const CLIP_GLSL = /* glsl */ `
${EARTH_CURVE_GLSL}
vec4 fieldClip(vec3 wp, float pull) {
  vec4 mv = viewMatrix * vec4(eBend(wp), 1.0);
  float d = length(mv.xyz);
  mv.xyz *= 1.0 - 0.0014 * smoothstep(120.0, 700.0, d) - pull;
  return projectionMatrix * mv;
}
`;

/** Hashes, noise, and patterns filtered over the pixel (from the city's shaders). */
export const TOOLS_GLSL = /* glsl */ `
${EARTH_LIGHT_GLSL}
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; return fract(p * (p + p)); }
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
${GRAIN_GLSL}
float pulse(float x, float a, float b, float w) {
  w = max(w, 1e-4);
  float p = x + 0.5 * w, q = x - 0.5 * w, l = b - a;
  float ip = floor(p) * l + clamp(fract(p) - a, 0.0, l), iq = floor(q) * l + clamp(fract(q) - a, 0.0, l);
  return clamp((ip - iq) / w, 0.0, 1.0);
}
float line(float x, float c, float h, float w) {
  w = max(w, 1e-4);
  return clamp((min(x + 0.5 * w, c + h) - max(x - 0.5 * w, c - h)) / w, 0.0, 1.0);
}
float ggx(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
vec3 sunSpec(vec3 n, vec3 v, float rough, vec3 f0, float sun) {
  vec3 h = normalize(eSunDir - v);
  float nl = max(dot(n, eSunDir), 0.0);
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, eSunDir), 0.0), 5.0);
  return eSunColor * F * (min(ggx(max(dot(n, h), 0.0), rough * rough) * nl * 0.25 / max(0.15, max(nl, -dot(n, v))), 14.0) * sun);
}
#ifndef INDOOR
uniform vec3 hWall;
// Lamplight that spills out of the hangar's doors onto the ground and walls round them.
vec3 spill(vec3 wp, vec3 n) {
  vec3 e = vec3(0.0);
  vec3 d = vec3(${f(ROOM.x1)}, ${f(Y + 6)}, clamp(wp.z, ${f(EAST_DOOR.u0)}, ${f(EAST_DOOR.u1)})) - wp;
  float r = dot(d, d);
  if (r < 6400.0 && wp.x > ${f(ROOM.x1 - 1)}) e += hWall * 3.1416 * 260.0 * max(dot(n, d) / sqrt(r), 0.12) * clamp(-d.x / sqrt(r) + 0.1, 0.0, 1.0) / (r + 160.0);
  d = vec3(${f(ROOM.x0)}, ${f(Y + 2.5)}, clamp(wp.z, ${f(WEST_DOOR.u0)}, ${f(WEST_DOOR.u1)})) - wp;
  r = dot(d, d);
  if (r < 900.0 && wp.x < ${f(ROOM.x0 + 0.5)}) e += hWall * 3.1416 * 20.0 * max(dot(n, d) / sqrt(r), 0.12) * clamp(d.x / sqrt(r) + 0.1, 0.0, 1.0) / (r + 14.0);
  return e;
}
#endif
`;

/**
 * One shader for everything that stands on the field: a colour and a surface kind per vertex (`Mat` in smith.ts).
 * INDOOR: lit by the hangar's own light. JET: instanced, wearing an airline's colours. DECAL: paint, words and fences, blended.
 * WIRE: slim members, blended by how much of a pixel they fill.
 */
export const WORKS_VERTEX = /* glsl */ `
${CLIP_GLSL}
uniform float eTime;
uniform float uPx;
attribute vec4 aCol;
attribute vec2 aUv;
attribute vec3 aFat;
varying vec3 vWp;
varying vec3 vN;
varying vec4 vCol;
varying vec2 vUv;
#ifdef DECAL
flat varying vec3 vFat;
#endif
#ifdef WIRE
varying float vWeight;
#endif
#ifdef JET
attribute vec4 aAt;    // x, z, cos, sin
attribute vec4 aTone;  // tail colour, airline
attribute vec4 aTone2; // engine colour, main gear station
attribute vec4 aFlight; // altitude above apron, pitch, bank, gear extension
varying vec3 vL;
flat varying vec4 vTone;
flat varying vec3 vTone2;
#endif
void main() {
  vCol = aCol;
  vUv = aUv;
  vec3 p = position, n = normal;
  float pull = 0.0;
  #ifdef JET
    vL = p;
    vTone = aTone;
    vTone2 = aTone2.rgb;
    // Rotate about the main wheels during rotation and flare. Gear folds into the belly.
    if (aFat.x > 0.5 && aFlight.w < 1.0) p = mix(vec3(-aTone2.w, 4.0, 0.0), p, aFlight.w);
    if (aFlight.y != 0.0 || aFlight.z != 0.0) {
      float cp = cos(aFlight.y), sp = sin(aFlight.y), cb = cos(aFlight.z), sb = sin(aFlight.z);
      mat2 roll = mat2(cb,sb,-sb,cb), pitch = mat2(cp,sp,-sp,cp);
      p.x += aTone2.w;
      p.yz = roll * p.yz;
      p.xy = pitch * p.xy;
      p.x -= aTone2.w;
      n.yz = roll * n.yz;
      n.xy = pitch * n.xy;
    }
    p.y += aFlight.x;
    p = vec3(aAt.x + p.x * aAt.z + p.z * aAt.w, p.y + ${f(Y)}, aAt.y - p.x * aAt.w + p.z * aAt.z);
    n = vec3(n.x * aAt.z + n.z * aAt.w, n.y, -n.x * aAt.w + n.z * aAt.z);
  #endif
  #ifdef DECAL
    vFat = aFat;
    pull = 0.00035;
  #endif
  #if !defined(JET) && !defined(DECAL) && !defined(WIRE) && !defined(INDOOR)
    // The radar's dish, once in five seconds.
    if (aFat.x > 0.5) {
      float w = eTime * 1.26, c = cos(w), s = sin(w);
      p.xz = vec2(${f(RADAR.x)}, ${f(RADAR.z)}) + mat2(c, -s, s, c) * (p.xz - vec2(${f(RADAR.x)}, ${f(RADAR.z)}));
      n.xz = mat2(c, -s, s, c) * n.xz;
    }
  #endif
  #ifdef WIRE
    // Masts, stays, posts: never drawn thinner than ~0.9 px, or they break into dashes; what is gained in width is lost in weight.
    float wider = max(1.0, 0.62 * distance(p, cameraPosition) / (uPx * length(aFat)));
    p += aFat * wider;
    vWeight = 1.0 / wider;
  #endif
  vWp = p;
  vN = n;
  gl_Position = fieldClip(p, pull);
}
`;

export const WORKS_FRAGMENT = /* glsl */ `
${TOOLS_GLSL}
#ifdef INDOOR
${INDOOR_GLSL}
uniform sampler2D hFloorAo;
#endif
uniform sampler2D uWords;
varying vec3 vWp;
varying vec3 vN;
varying vec4 vCol;
varying vec2 vUv;
#ifdef DECAL
flat varying vec3 vFat;
#endif
#ifdef WIRE
varying float vWeight;
#endif
#ifdef JET
varying vec3 vL;
flat varying vec4 vTone;
flat varying vec3 vTone2;
#endif

// How it all comes together: light from the sun, the sky or the room, and what a shiny face mirrors.
vec3 shade(vec3 a, vec3 n, vec3 v, float rough, vec3 f0, float ao, float mirror) {
  #ifdef INDOOR
    // By the true face, not the ribs' bent one: else a wall with its back to the sun catches it through its own thickness.
    vec3 face = normalize(vN);
    if (dot(face, v) > 0.0) face = -face;
    float sun = dot(face, eSunDir) > 0.0 ? hSun(vWp) * eClouds(vec3(${f(ROOM.x0)}, 20.0, ${f(ROOM.z)})) : 0.0;
    vec2 car = hCarShade(vWp);
    if (eWalker.w > 0.0) { float w = ePerson(vWp); car *= vec2(w, mix(1.0, w, 0.35)); }
    sun *= car.x;
    ao *= car.y;
    vec3 col = a * (eSunColor * (sun * max(dot(n, eSunDir), 0.0)) + hAmbient(vWp, n) * ao) * 0.31830989;
    if (mirror > 0.0) {
      vec3 F = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - max(-dot(n, v), 0.0), 5.0);
      // Dull things take the room as one soft glow; only what is polished gets windows and lamps in it.
      col += F * (rough > 0.4 ? hWall * 1.6 : hReflect(vWp, reflect(v, n), rough)) * mirror * mix(0.4, 1.0, ao);
    }
    return sun > 0.0 ? col + sunSpec(n, v, max(rough, 0.12), f0, sun) : col;
  #else
    float sun = eSun(vWp);
    vec3 E = eSunAt(vWp.y) * (max(dot(n, eSunDir), 0.0) * sun) + eAmbient(n) * ao + eSunAt(vWp.y) * 0.07 * (1.0 - ao) + spill(vWp, n);
    vec3 col = a * E * 0.31830989;
    if (mirror > 0.0) {
      vec3 r = reflect(v, n), F = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - max(-dot(n, v), 0.0), 5.0);
      // Below the horizon it mirrors the apron.
      vec3 env = mix(vec3(0.11, 0.105, 0.095) * (0.4 + 0.6 * sun), eSky(normalize(vec3(r.x, max(r.y, 0.01), r.z))), smoothstep(-0.12 - rough * 0.5, 0.06 + rough * 0.5, r.y));
      col += F * env * mirror * ao;
    }
    return col + sunSpec(n, v, max(rough, 0.09), f0, sun);
  #endif
}

vec4 words(vec2 uv) { return texture2D(uWords, uv); }
float star(vec2 p) {
  float a = atan(p.x, p.y), k = 1.2566;
  a = mod(a + 0.5 * k, k) - 0.5 * k;
  vec2 q = length(p) * vec2(cos(a), abs(sin(a)));
  return dot(q - vec2(1.0, 0.0), normalize(vec2(0.363, 1.12 - 0.5)));
}
vec3 flag(vec2 uv, vec2 w) {
  vec3 red = vec3(0.42, 0.022, 0.045), navy = vec3(0.02, 0.028, 0.11), pale = vec3(0.72, 0.7, 0.66);
  vec3 c = mix(pale, red, pulse(uv.y * 6.5 + 0.0, 0.0, 0.5, w.y * 6.5));
  if (uv.x < 0.4 && uv.y > 0.4615) {
    vec2 q = vec2(uv.x / 0.4, (uv.y - 0.4615) / 0.5385) * vec2(12.0, 10.0), id = floor(q + 0.5);
    float on = step(0.5, id.x) * step(id.x, 11.5) * step(0.5, id.y) * step(id.y, 9.5) * (1.0 - step(0.5, mod(id.x + id.y, 2.0)));
    vec2 p = (q - id) * vec2(0.633, 0.539) * 1.9;
    float px = w.x * 30.0 * 1.2;
    c = mix(navy, pale, on * smoothstep(0.5 * px + 0.02, -0.5 * px, star(p / 0.62) * 0.62));
  }
  return c;
}

void main() {
  vec3 v = normalize(vWp - cameraPosition), n = normalize(vN), a = vCol.rgb, col = vec3(0.0);
  #ifndef DECAL
  if (dot(n, v) > 0.0) n = -n;
  #endif
  float m = floor(vCol.a + 0.5), alpha = 1.0;
  vec3 side = normalize(vec3(n.z, 1e-4, -n.x));
  bool flat3 = abs(n.y) > 0.7;
  vec2 q = flat3 ? vWp.xz : vec2(dot(vWp, side), vWp.y);
  vec2 pw = vec2(length(vec2(dFdx(q.x), dFdy(q.x))), length(vec2(dFdx(q.y), dFdy(q.y)))) + 1e-5;
  float px = max(pw.x, pw.y), ao = mix(0.72, 1.0, smoothstep(-0.6, 0.6, n.y)), rough = 0.8, mirror = 0.0;
  vec3 f0 = vec3(0.04);
  #ifdef INDOOR
    // Low down among things: less light gets in.
    ao = mix(1.0, 0.62, (1.0 - smoothstep(0.0, 1.1, vWp.y - ${f(Y)})) * step(abs(n.y), 0.7));
  #endif

#ifdef DECAL
  float dist = distance(vWp, cameraPosition);
  if (m < 20.5) {
    float w = max(fwidth(vUv.x), 1e-4);
    alpha = line(vUv.x, 0.0, vFat.x, w);
    if (vFat.y > 0.0) alpha *= pulse(vUv.y / vFat.y, 0.0, vFat.z, fwidth(vUv.y) / vFat.y);
    // Worn by tyres and weather.
    alpha *= 0.95 - 0.35 * smoothstep(0.5, 0.8, blot(vWp.xz * 4.6, px * 4.6)) - 0.2 * fnoise(vWp.xz * 21.0, px * 21.0);
    #ifdef INDOOR
      rough = 0.3; mirror = 0.6;
    #endif
  } else if (m < 21.5) {
    float s = words(vUv).r, w = fwidth(s) + 1e-3;
    // Up close the mask is magnified: cut it at half, so letters stay sharp.
    float tx = length(vec2(dFdx(vUv.x), dFdy(vUv.x))) * 2048.0;
    alpha = mix(smoothstep(0.5 - w, 0.5 + w, s), s, smoothstep(0.35, 0.8, tx));
    if (flat3) alpha *= 0.92 - 0.35 * smoothstep(0.5, 0.8, blot(vWp.xz * 4.6, px * 4.6));
  } else if (m < 22.5) {
    // Chain link: 5 cm diamonds, posts apart.
    vec2 g = vec2(vUv.x + vUv.y, vUv.x - vUv.y) / 0.075;
    float w = max(fwidth(g.x), fwidth(g.y));
    alpha = max(pulse(g.x, 0.0, 0.07, w), pulse(g.y, 0.0, 0.07, w)) + line(vUv.y, 2.35, 0.025, fwidth(vUv.y));
    alpha *= mix(1.0, 0.75, smoothstep(0.3, 2.0, w));
    n.y = 0.4;
  } else if (m < 23.5) {
    alpha = pulse((vUv.x + vUv.y) / 1.2, 0.0, 0.5, px / 0.85) * step(abs(vUv.x), vFat.x) * step(abs(vUv.y), vFat.y) * (0.9 - 0.35 * smoothstep(0.5, 0.8, blot(vWp.xz * 4.6, px * 4.6)));
  } else if (m > 24.5) {
    // Rubber left by a tyre: darkest at the shoulders, broken where it slipped less, tread only underfoot.
    float o = abs(vUv.y) / vFat.y, wy = fwidth(vUv.y) / vFat.y, ends = smoothstep(0.0, 2.6, vUv.x) * smoothstep(0.0, 2.6, vFat.x - vUv.x);
    alpha = (1.0 - smoothstep(0.92 - wy, 0.96 + wy, o)) * (0.72 + 0.28 * smoothstep(0.35, 0.85, o)) * ends;
    alpha *= 1.0 - 0.5 * pulse(vUv.y / vFat.y * 2.5, 0.0, 0.22, wy * 2.5);
    alpha *= (0.2 + 0.75 * fnoise(vec2(vUv.x * 0.45 + vFat.z, vFat.z), px * 0.45)) * (0.55 + 0.6 * fnoise(vWp.xz * 11.0, px * 11.0));
  } else {
    vec2 e = 1.0 - smoothstep(0.55, 1.0, abs(vUv) / vFat.xy);
    alpha = e.x * e.y * clamp(0.15 + 0.9 * fnoise(vUv * vec2(0.35, 5.0) + vFat.z, px * 5.0) * fnoise(vUv * 0.9 + vFat.z, px), 0.0, 1.0) * 0.6;
    #ifdef INDOOR
      rough = 0.35; mirror = 0.5;
    #endif
  }
  if (alpha < 0.004) discard;
  #ifndef INDOOR
    // Paint takes the grain of the concrete under it.
    if (flat3 && m < 24.0) {
      vec2 dx = dFdx(vWp.xz), dy = dFdy(vWp.xz);
      float gx = sqrt(max(abs(dx.x * dy.y - dx.y * dy.x), 1e-10));
      a *= 1.0 + 0.3 * (grit(vWp.xz, 0.016, gx) - 0.5) + 0.3 * (grit(vWp.xz + 1.7, 0.006, gx) - 0.5);
    }
  #endif
  #ifdef INDOOR
    if (flat3) ao *= texture2D(hFloorAo, vec2((vWp.x - hLo.x) / (hHi.x - hLo.x), (hHi.z - vWp.z) / (hHi.z - hLo.z))).r;
  #endif
  col = shade(a, n, v, rough, f0, ao, mirror);
  if (m > 20.5 && m < 21.5) col += a * vFat.x;
#else
  if (m == 4.0) col = a;
  else {
    if (m == 0.0) { a *= 0.93 + 0.14 * fnoise(q * vec2(1.1, 0.35), px); rough = 0.55; mirror = 0.35; }
    else if (m == 1.0) {
      rough = 0.42; f0 = a * 0.9; mirror = 0.6;
      a *= 0.55 * (1.0 - 0.35 * smoothstep(0.55, 0.85, fnoise(vec2(q.x, q.y * 0.3), px)));
    } else if (m == 2.0) {
      // Curtain wall: 1.5 m panes, floors every 4.2 m, warm rooms behind.
      vec2 g = q / vec2(1.5, 4.2);
      float bars = max(pulse(g.x, 0.0, 0.045, pw.x / 1.5), flat3 ? pulse(q.y / 1.5, 0.0, 0.045, pw.y / 1.5) : max(pulse(g.y, 0.0, 0.07, pw.y / 4.2), pulse(g.y * 3.0, 0.0, 0.03, pw.y / 1.4)));
      float far = smoothstep(0.25, 0.8, px / 1.5), on = mix(0.35 + 0.65 * h12(floor(g * vec2(0.25, 1.0))), 0.62, far);
      vec3 r = reflect(v, n);
      float fr = 0.07 + 0.93 * pow(1.0 - max(-dot(n, v), 0.0), 5.0);
      // A hall behind the glass: floor, lit back wall, rows of downlights on the ceiling (one interior plane, 9 m in).
      vec3 d = vec3(dot(v, side), v.y, max(-dot(v, n), 0.08));
      vec2 h = q + d.xy / d.z * 9.0;
      float fy = fract(h.y / 4.2), wall = step(floor(h.y / 4.2), floor(g.y) + 0.5) * step(floor(g.y) - 0.5, floor(h.y / 4.2));
      vec3 room = mix(vec3(0.5, 0.33, 0.18) * 0.55, vec3(0.62, 0.42, 0.24) * (0.45 + 0.6 * fnoise(vec2(h.x * 0.4, floor(g.y)), px * 0.4)) * (0.55 + 0.45 * fy), wall);
      room += vec3(1.5, 1.05, 0.65) * (1.0 - wall) * step(q.y, h.y) * pulse(h.x / 3.0, 0.3, 0.42, pw.x / 3.0 + far);
      col = room * on * 0.75 * (1.0 - fr) + eSky(normalize(vec3(r.x, max(r.y, 0.015), r.z))) * fr * mix(0.35, 1.0, smoothstep(-0.1, 0.05, r.y));
      col += sunSpec(n, v, 0.07, vec3(0.07), eSun(vWp));
      col = mix(col, shade(vec3(0.34, 0.34, 0.33), n, v, 0.5, f0, ao, 0.0), bars);
    } else if (m == 3.0) {
      a *= 1.0 + 0.34 * (fnoise(vec2(q.x * 0.3, q.y * 0.08), px * 0.3) - 0.5) + 0.2 * (fnoise(q * 2.0, px * 2.0) - 0.5) + 0.1 * (fnoise(q * 30.0, px * 30.0) - 0.5);
      // Rain runs down it.
      if (!flat3) a *= 1.0 - 0.22 * smoothstep(0.55, 0.9, fnoise(vec2(q.x * 1.7, q.y * 0.05), px * 1.7));
      rough = 0.85;
    } else if (m == 5.0) {
      float x = flat3 || abs(n.y) > 0.25 ? vWp.x : q.x, w = length(vec2(dFdx(x), dFdy(x))), k = 1.0 - smoothstep(0.07, 0.2, w / 0.3);
      // A real rib, as a bend of the normal, while it is wider than a pixel.
      vec3 t = abs(n.y) > 0.25 ? vec3(1.0, 0.0, 0.0) : side;
      n = normalize(n + t * (smoothstep(0.55, 0.7, fract(x / 0.3)) * smoothstep(1.0, 0.85, fract(x / 0.3)) * sign(fract(x / 0.3) - 0.775)) * 0.9 * k);
      a *= (1.0 - 0.1 * pulse(x / 3.6, 0.0, 0.01, w / 3.6)) * (0.86 + 0.28 * fnoise(vec2(x * 0.7, q.y * 0.13), max(w, px) * 0.7));
      a = mix(a, vec3(0.16, 0.075, 0.035), 0.5 * smoothstep(0.7, 0.92, fnoise(vec2(x * 1.3, q.y * 0.2) + 7.0, max(w, px) * 1.3)));
      rough = 0.45; mirror = 0.4;
    } else if (m == 6.0) a *= (0.85 + 0.3 * fnoise(q * 0.13, px * 0.13)) * (1.0 - 0.12 * pulse(q.x / 6.0, 0.0, 0.02, pw.x / 6.0)) * (1.0 - 0.12 * pulse(q.y / 6.0, 0.0, 0.02, pw.y / 6.0));
    else if (m == 7.0) rough = 0.7;
    else if (m == 8.0) { rough = 0.2; mirror = 1.0; f0 = vec3(0.05); }
    else if (m == 9.0) { a = vec3(0.012); rough = 0.06; mirror = 1.0; f0 = vec3(0.06); }
    else if (m == 10.0) {
      a = flag(vUv, fwidth(vUv));
      // Cloth in front of a low sun lights up from behind.
      #ifdef INDOOR
        col = a * eSunColor * (hSun(vWp) * max(-dot(n, eSunDir), 0.0) * 0.16);
      #else
        col = a * eSunColor * (eSun(vWp) * max(-dot(n, eSunDir), 0.0) * 0.16);
      #endif
    }
    #ifdef INDOOR
    else if (m == 11.0) {
      // Sealed concrete: grey epoxy, a little worn and scratched, 6 m joints, old drips. How shiny it is varies as much as its colour.
      float big = blot(q * 0.14, px * 0.14), mid = blot(q * 0.9 + 5.0, px * 0.9), fine = fnoise(q * 23.0, px * 23.0);
      a = mix(vec3(0.15, 0.165, 0.17), vec3(0.21, 0.215, 0.21), smoothstep(0.35, 0.65, big)) * (0.9 + 0.2 * mid) * (0.94 + 0.12 * fine);
      a *= 1.0 - 0.2 * smoothstep(0.58, 0.78, blot(q * 1.7 + 31.0, px * 1.7));
      float joint = max(pulse(q.x / 6.0, 0.0, 0.0035, pw.x / 6.0), pulse(q.y / 6.0, 0.0, 0.0035, pw.y / 6.0));
      a *= 1.0 - 0.6 * joint;
      rough = 0.1 + 0.12 * mid + 0.08 * big + 0.05 * fine;
      n = normalize(n + vec3(fnoise(q * 0.8, px * 0.8) - 0.5, 0.0, fnoise(q * 0.8 + 9.0, px * 0.8) - 0.5) * 0.012);
      mirror = 1.0 - 0.6 * joint;
      ao = texture2D(hFloorAo, vec2((vWp.x - hLo.x) / (hHi.x - hLo.x), (hHi.z - vWp.z) / (hHi.z - hLo.z))).r;
    }
    #endif
    else if (m == 12.0) { a *= 0.75 + 0.4 * fnoise(vec2(q.x * 0.9, q.y * 14.0), px * 9.0); rough = 0.6; }
    else if (m == 13.0) { a = mix(vec3(0.62, 0.36, 0.03), vec3(0.03), pulse((q.x + q.y) / 0.5, 0.0, 0.5, (pw.x + pw.y) / 0.5)); rough = 0.5; }
    else if (m == 14.0) {
      vec2 b = q / vec2(0.225, 0.075);
      b.x += 0.5 * mod(floor(b.y), 2.0);
      float k = 1.0 - smoothstep(0.25, 0.8, px / 0.075);
      a *= mix(1.0, 0.75 + 0.5 * h12(floor(b)), k) * (0.85 + 0.3 * fnoise(q * 0.4, px * 0.4));
      a = mix(a, vec3(0.3, 0.28, 0.25), max(pulse(b.x, 0.0, 0.05, pw.x / 0.225), pulse(b.y, 0.0, 0.13, pw.y / 0.075)) * 0.7);
    } else if (m == 15.0) {
      // Wired glass, some panes replaced, dust and rain marks on all. The bars are real.
      vec2 id = floor(vUv / vec2(1.175, 1.2));
      float dirt = 0.55 + 0.45 * fnoise(q * vec2(2.2, 0.7), px * 2.2), r = h12(id + 3.0), haze = r > 0.86 ? 0.85 : 0.42 + 0.3 * dirt;
      vec3 through = eSky(normalize(vec3(v.x, max(v.y, 0.015), v.z)));
      if (v.y < 0.015) through *= 0.45;
      #ifdef INDOOR
        // The sun itself in the dirt: the pane glows when you look towards it.
        float c = max(dot(v, eSunDir), 0.0);
        vec3 scatter = eSunColor * step(0.0, -dot(n, eSunDir)) * (0.05 + 0.2 * pow(c, 6.0)) * dirt * eClouds(vWp) + eAmbient(-n) * 0.06;
        col = through * vec3(0.8, 0.86, 0.8) * (1.0 - haze * 0.7) + scatter;
      #else
        vec3 r2 = reflect(v, n);
        float fr = 0.06 + 0.94 * pow(1.0 - max(-dot(n, v), 0.0), 5.0);
        col = hWall * 1.6 * (0.7 + 0.5 * r) + eSky(normalize(vec3(r2.x, max(r2.y, 0.015), r2.z))) * fr + shade(vec3(0.05), n, v, 0.4, f0, 1.0, 0.0) + sunSpec(normalize(n + 0.01 * (h12(id) - 0.5)), v, 0.1, vec3(0.06), eSun(vWp));
      #endif
    }
    #ifdef JET
    else if (m >= 16.0) {
      // Local frame: nose at +x (0 = nose tip, negative aft), y up from the ground, z to the right. uv: metres aft of the nose, height over the cabin floor line.
      float air = vTone.a, s = vUv.x, h = vUv.y, ws = fwidth(s), wh = fwidth(h);
      vec3 white3 = vec3(0.74, 0.74, 0.73);
      rough = 0.22; mirror = 1.0; f0 = vec3(0.045);
      if (m < 16.5) {
        float L = a.r, belly = a.g; // fuselage length, height of the belly line
        a = mix(vTone2, white3, smoothstep(belly - wh, belly + wh, h));
        // The colour sweeps up into the tail.
        float sweep = s - L * 0.72 - (h + 0.4) * 1.9;
        a = mix(a, vTone.rgb, smoothstep(-ws, ws, sweep) * step(air, 2.5));
        a = mix(a, vTone2, smoothstep(-ws, ws, sweep + 1.6) * (1.0 - smoothstep(-ws, ws, sweep + 0.5)) * step(air, 2.5));
        if (air > 2.5) a = mix(a, vTone.rgb, smoothstep(belly - wh, belly + wh, h) * smoothstep(-ws, ws, s - L * 0.1 - (3.0 - h) * 1.2) * smoothstep(ws, -ws, s - L * 0.17 - (3.0 - h) * 1.2));
        a *= 1.0 - 0.2 * pulse(s / 5.6, 0.0, 0.004, ws / 5.6);
        // Doors: rounded outlines.
        float door = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 e = abs(vec2(s - L * (i == 0 ? 0.105 : i == 1 ? 0.31 : i == 2 ? 0.63 : 0.84), h - 0.24 * vCol.b)) - vec2(0.42, 0.8);
          float b = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
          door = max(door, line(b, 0.1, 0.035, max(ws, wh)));
        }
        a *= 1.0 - 0.6 * door;
        float pane = 0.0, R = vCol.b, hr = h / R, sr = s / R, wr = max(ws, wh) / R;
        if (air < 2.5 && s > L * 0.125 && s < L * 0.83) pane = pulse(s / 0.6, 0.22, 0.78, ws / 0.6) * line(h, 0.31 * R, 0.21, wh);
        // The flight deck: a dark band round the nose, split by posts. On the freighter it sits up in the hump.
        if (air > 2.5) { hr -= 0.72; sr -= 0.55; }
        float w = sr - 0.52 - max(0.0, hr - 0.3) * 0.75;
        float deck = smoothstep(-wr, wr, w) * smoothstep(wr, -wr, w - 0.74 + 0.7 * max(hr - 0.4, 0.0)) * line(hr, 0.44, 0.15, wr);
        deck *= 1.0 - max(line(vL.z, 0.0, 0.05, fwidth(vL.z)), line(abs(vL.z), 0.36 * R, 0.05, fwidth(vL.z)));
        pane = max(pane, deck);
        a = mix(a, vec3(0.012), pane);
        f0 = mix(f0, vec3(0.08), pane);
        rough = mix(rough, 0.06, pane);
        // Cabin lights.
        col += vec3(0.6, 0.42, 0.24) * pane * (1.0 - deck) * mix(step(0.35, h12(vec2(floor(s / 0.6), air))), 0.6, smoothstep(0.3, 1.0, ws / 0.6)) * 0.5;
      } else if (m < 17.5) a = mix(vTone.rgb, vTone2, smoothstep(-ws, ws, vUv.x - 0.72) * step(air, 2.5));
      else a = vUv.x < 0.0 ? vec3(0.55) : mix(vTone2, white3, air == 1.0 ? 1.0 : 0.0);
    }
    #endif
    if (m != 2.0 && m != 15.0) col += shade(a, n, v, rough, f0, ao, mirror);
  }
#endif
  #ifdef INDOOR
    if (alpha > 0.5) col += hShafts(vWp);
    #ifndef DECAL
      gl_FragColor = vec4(max(col, 0.0), 1.0);
      return;
    #endif
  #endif
  #ifdef WIRE
    alpha = vWeight;
  #endif
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), alpha);
}
`;

