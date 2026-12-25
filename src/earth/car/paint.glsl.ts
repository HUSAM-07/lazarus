import { SPEC } from "./spec";

export const BOXES = 12;
/** Vehicles the mirrors show: the nearest behind. */
export const CARS = 10;
const n = (v: number) => v.toFixed(4);
/** Eight places on a disc, evenly spread (a sunflower's spiral). */
const TAPS = Array.from({ length: 8 }, (_, i) => { const r = Math.sqrt((i + 0.5) / 8) * 0.0032, w = i * 2.39996; return `textureLod(uSelf, q + vec3(m * vec2(${(r * Math.cos(w)).toFixed(6)}, ${(r * Math.sin(w)).toFixed(6)}), 0.0), 0.0)`; }).join(" + ");

/** What a shiny part of the car sees: the street around it, traced as boxes, the road, the sky; or the hangar. */
export const MIRROR_GLSL = /* glsl */ `
uniform vec4 uBoxA[${BOXES}]; // x, z (from the car), half sizes
uniform vec4 uBoxB[${BOXES}]; // cos, sin of its turn, bottom, top (from the car)
uniform int uBoxes;
uniform vec3 uOrigin;         // the car, in the world
uniform vec2 uNose;           // the way it points: x, z
uniform vec3 uRoad;           // the colour of what it stands on
uniform float uRoadY;         // the road's height from the car's origin

// Vehicles behind, for the mirrors' glass alone: paint on a bonnet is too curved to tell a taxi from a van.
uniform vec4 uCarA[${CARS}]; // x, z (from the car), cos and sin of its turn: it faces (cos, -sin)
uniform vec4 uCarB[${CARS}]; // its road's height from the car's origin, half length, half width, height (negative: a van, lorry or bus, one box)
uniform vec4 uCarC[${CARS}]; // paint; are its lamps lit
uniform int uCars;
float seenAt = 1e5; // how far seen() looked

// Radiance from direction r at o (from the car's origin, world axes). cone: how far r turns within one pixel (a
// bonnet's curve fits a whole street into a hand's breadth); indoors: how far inside the hangar.
vec3 seen(vec3 o, vec3 r, float rough, float cone, float indoors) {
  vec3 wp = uOrigin + o;
  vec3 room = indoors > 0.0 ? hReflect(wp, r, rough) : vec3(0.0);
  seenAt = 1e5;
  if (indoors >= 1.0) return room;
  float t = 1e5, side = 0.0;
  vec3 face = vec3(0.0, 1.0, 0.0);
  vec2 at = vec2(0.0);
  float seed = 0.0;
  if (r.y < -1e-3) t = max(uRoadY - o.y, -8.0) / r.y;
  t = max(t, 0.02);
  for (int i = 0; i < uBoxes; i++) {
    vec4 a = uBoxA[i], b = uBoxB[i];
    vec2 q = o.xz - a.xy;
    vec3 p = vec3(q.x * b.x - q.y * b.y, o.y, q.x * b.y + q.y * b.x), d = vec3(r.x * b.x - r.z * b.y, r.y, r.x * b.y + r.z * b.x);
    vec3 inv = 1.0 / (d + vec3(1e-5)), lo = (vec3(-a.z, b.z, -a.w) - p) * inv, hi = (vec3(a.z, b.w, a.w) - p) * inv, m = min(lo, hi), f = max(lo, hi);
    float near = max(m.x, max(m.y, m.z)), far = min(f.x, min(f.y, f.z));
    if (near > 0.0 && near < far && near < t) {
      t = near;
      bool X = near == m.x, Y = near == m.y;
      vec3 l = X ? vec3(-sign(d.x), 0.0, 0.0) : Y ? vec3(0.0, -sign(d.y), 0.0) : vec3(0.0, 0.0, -sign(d.z)), h = p + d * near;
      face = vec3(l.x * b.x + l.z * b.y, l.y, -l.x * b.y + l.z * b.x);
      at = X ? h.zy : h.xy;
      side = Y ? 2.0 : 1.0;
      seed = fract(sin(dot(a.zw + b.zw, vec2(12.9898, 78.233))) * 43758.5453);
    }
  }
  if (side > 0.0 || r.y < -1e-3) seenAt = t;
  vec3 sky = eSky(normalize(vec3(r.x, max(r.y, 0.004), r.z)));
  vec3 col = sky;
  if (side > 0.0 || r.y < -1e-3) {
    vec3 p = wp + r * t, light = eSunAt(p.y) * (max(dot(face, eSunDir), 0.0) * eLand(p + face * 0.4)) + eAmbient(face);
    vec3 albedo = side > 0.0 ? mix(vec3(0.30, 0.22, 0.17), vec3(0.42, 0.40, 0.37), seed) : uRoad;
    col = albedo * light * 0.3183;
    if (side == 1.0) {
      // Windows: bays of 3.2 m, floors of 3.6 m, softened by distance so that they don't crawl over the paint.
      vec2 g = vec2(3.2, 3.6), c = abs(fract(at / g) - 0.5), w = vec2(0.03) + t * (0.004 + 0.03 * rough + cone) / g;
      float pane = (1.0 - smoothstep(0.30 - w.x, 0.30 + w.x, c.x)) * (1.0 - smoothstep(0.34 - w.y, 0.34 + w.y, c.y));
      pane = mix(pane, 0.41, smoothstep(0.16, 0.5, max(w.x, w.y)));
      col = mix(col, eSky(normalize(vec3(r.x - 2.0 * dot(r, face) * face.x, abs(r.y) + 0.05, r.z - 2.0 * dot(r, face) * face.z))) * 0.42 + 0.012, pane * step(0.5, side));
    } else if (side == 0.0) {
      // The road, darker where the car itself stands on it.
      vec2 q = o.xz + r.xz * t;
      vec2 k = abs(vec2(q.x * -uNose.y + q.y * uNose.x, q.x * uNose.x + q.y * uNose.y)) - vec2(${n(SPEC.width / 2 - 0.1)}, ${n(SPEC.length / 2 - 0.1)});
      col *= 0.22 + 0.78 * smoothstep(-0.25, 0.6, length(max(k, 0.0)) + min(max(k.x, k.y), 0.0));
    }
    // Far away everything fades into the haze on the horizon.
    col = mix(sky, col, exp(-t / 2600.0));
  }
  return mix(col, room, indoors);
}

// Where a ray meets a box whose front and back lean in by lean.x and lean.y metres over its height; 1e5: nowhere.
float hull(vec3 p, vec3 d, vec3 lo, vec3 hi, vec2 lean, out vec3 face) {
  vec3 inv = 1.0 / (d + vec3(1e-5)), a = (lo - p) * inv, b = (hi - p) * inv, m = min(a, b), f = max(a, b);
  float near = max(m.x, max(m.y, m.z)), far = min(f.x, min(f.y, f.z));
  face = near == m.x ? vec3(-sign(d.x), 0.0, 0.0) : near == m.y ? vec3(0.0, -sign(d.y), 0.0) : vec3(0.0, 0.0, -sign(d.z));
  for (int k = 0; k < 2; k++) {
    float l = k == 0 ? lean.x : lean.y, s = k == 0 ? 1.0 : -1.0;
    if (l <= 0.0) continue;
    vec2 q = normalize(vec2(s * (hi.y - lo.y), l));
    float e = dot(q, p.xy - vec2(k == 0 ? hi.x : lo.x, lo.y)), v = dot(q, d.xy), at = -e / (abs(v) < 1e-5 ? 1e-5 : v);
    if (v < 0.0) { if (at > near) { near = at; face = vec3(q, 0.0); } }
    else far = min(far, at);
  }
  return near > 0.0 && near < far ? near : 1e5;
}
// 1 inside a..b, soft over w.
float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }

// What seen() returned, with the traffic in front of it. cone: how far r turns within one pixel.
vec3 traffic(vec3 o, vec3 r, float cone, vec3 back) {
  float t = seenAt, shade = 1.0;
  int who = -1;
  bool cabin = false;
  vec3 at = vec3(0.0), face = vec3(0.0), dir = r;
  for (int i = 0; i < uCars; i++) {
    vec4 a = uCarA[i], b = uCarB[i];
    vec2 q = o.xz - a.xy;
    vec3 p = vec3(q.x * a.z - q.y * a.w, o.y - b.x, q.x * a.w + q.y * a.z), d = vec3(r.x * a.z - r.z * a.w, r.y, r.x * a.w + r.z * a.z), n1, n2;
    float H = abs(b.w), t1 = hull(p, d, vec3(-b.y, 0.2, -b.z), vec3(b.y, b.w < 0.0 ? H : 0.6 * H, b.z), vec2(b.w < 0.0 ? 0.25 : 0.1, 0.05), n1), t2 = 1e5;
    if (b.w > 0.0) t2 = hull(p, d, vec3(-0.84 * b.y, 0.6 * H, -0.86 * b.z), vec3(0.42 * b.y, H, 0.86 * b.z), vec2(0.62, 0.4), n2);
    float hit = min(t1, t2);
    if (hit < t) { t = hit; who = i; cabin = t2 < t1; at = p + d * hit; face = cabin ? n2 : n1; dir = d; }
    // The dark under it.
    if (r.y < 0.0) {
      vec2 k = abs(p.xz + d.xz * seenAt) - b.yz;
      shade *= 0.25 + 0.75 * smoothstep(-0.35, 0.35, max(k.x, k.y));
    }
  }
  if (who < 0) return back * shade;
  vec4 a = uCarA[who], b = uCarB[who], c = uCarC[who];
  float H = abs(b.w), w = 0.004 + 0.7 * t * cone, y = at.y, z = abs(at.z) / b.z, wz = w / b.z;
  bool tall = b.w < 0.0, ahead = face.x > 0.4, behind = face.x < -0.4;
  float glass = 0.0, dark = 0.0, lamp = 0.0;
  if (cabin) glass = face.y > 0.95 ? 0.0 : band(y, 0.6 * H + 0.03, H - 0.09, w) * (ahead || behind ? band(z, -1.0, 0.78, wz) : 1.0 - band(abs(at.x + 0.1), -1.0, 0.05, w));
  else if (tall) {
    if (ahead) { glass = band(y, 0.46 * H, 0.78 * H, w) * band(z, -1.0, 0.9, wz); dark = band(y, 0.0, 0.42, w) + band(y, 0.24 * H, 0.33 * H, w) * band(z, -1.0, 0.5, wz); lamp = band(y, 0.24 * H, 0.31 * H, w) * band(z, 0.66, 0.92, wz); }
    else if (behind) { dark = band(y, 0.0, 0.42, w); lamp = band(y, 0.26 * H, 0.36 * H, w) * band(z, 0.84, 0.96, wz); }
  } else {
    if (ahead) { dark = band(y, 0.0, 0.32, w) * 0.8 + band(y, 0.40, 0.58, w) * band(z, -1.0, 0.5, wz); lamp = band(y, 0.52, 0.68, w) * band(z, 0.6, 0.92, wz); }
    else if (behind) { dark = band(y, 0.0, 0.32, w) * 0.8; lamp = band(y, 0.6, 0.78, w) * band(z, 0.62, 0.95, wz); }
  }
  if (!cabin && abs(face.z) > 0.5) dark = 1.0 - smoothstep(0.36 - w, 0.36 + w, length(vec2(abs(at.x) - 0.6 * b.y, y - 0.34)));
  vec3 f = vec3(face.x * a.z + face.z * a.w, face.y, -face.x * a.w + face.z * a.z), wp = uOrigin + o + r * t;
  vec3 light = eSunAt(wp.y) * (max(dot(f, eSunDir), 0.0) * eLand(wp + f * 0.3)) + eAmbient(f), m = reflect(r, f), sky = eSky(normalize(vec3(m.x, abs(m.y) + 0.05, m.z)));
  vec3 col = mix(c.rgb, vec3(0.012), clamp(dark, 0.0, 1.0)) * light * 0.3183 + 0.05 * sky * (1.0 - clamp(dark, 0.0, 1.0));
  col = mix(col, vec3(0.006) + 0.22 * sky, glass);
  col = mix(col, ahead ? vec3(0.3) * light * 0.3183 + vec3(1.5, 1.45, 1.3) * c.a : vec3(0.35, 0.012, 0.01) * (light * 0.3183 + 0.35 * c.a), lamp);
  return mix(back, col, exp(-t / 2600.0));
}
`;

/** Out of the hangar's reach (hInside is 0 there for the whole car): its light costs nothing if it isn't in the program. */
export const OUTDOORS_GLSL = /* glsl */ `
float hInside(vec3 wp) { return 0.0; }
float hSun(vec3 wp) { return 0.0; }
vec3 hAmbient(vec3 wp, vec3 n) { return vec3(0.0); }
vec3 hReflect(vec3 wp, vec3 r, float rough) { return vec3(0.0); }
`;

/** Goes after the Earth's light. */
export const VERTEX = /* glsl */ `
uniform vec4 uDents;
uniform mat4 uPart;   // this part, in the car's frame
uniform float uSpin;  // 0..1: spokes smeared by speed
in vec4 look;
in vec4 par;
out vec3 vC;
out vec3 vCn;
out vec3 vL;
out vec3 vN;
out vec3 vO;
out vec3 vV;
out vec4 vLook;
out vec4 vPar;      // roughness, metal, sky seen; does the sun reach the car
out vec2 vAt;
flat out int vKind;
uniform vec3 uOrigin;
uniform vec3 uPaint;
void main() {
  vKind = int(look.a * 255.0 + 0.5);
  vec3 p = position;
#ifdef PANEL
  float endFold = 0.0, sideFold = 0.0;
  if (any(greaterThan(uDents, vec4(0.0)))) {
    endFold = smoothstep(1.0, 2.25, abs(p.z)) * (p.z < 0.0 ? uDents.x : uDents.y);
    sideFold = smoothstep(0.54, 0.97, abs(p.x)) * (p.x < 0.0 ? uDents.z : uDents.w) * (1.0 - smoothstep(0.7, 2.1, abs(p.z)));
    p.z -= sign(p.z) * 0.55 * endFold;
    p.x -= sign(p.x) * 0.26 * sideFold;
    p.y += endFold * (0.08 + 0.12 * sin(position.z * 12.0 + p.x)) - 0.08 * sideFold;
  }
#endif
  // Spokes and their blur take turns: whichever is off is folded into the hub, where it covers no pixel.
  if ((vKind == 12 && uSpin > 0.5) || (vKind == 13 && uSpin <= 0.5)) p *= 0.0;
  vec4 c = uPart * vec4(p, 1.0);
  vC = c.xyz;
  vL = position;
  vCn = mat3(uPart) * normal;
  vN = mat3(modelMatrix) * normal;
  vLook = vec4(vKind == 1 ? uPaint : look.rgb * look.rgb, 1.0);
#ifdef PANEL
  vLook.rgb *= 1.0 - 0.58 * max(endFold, sideFold);
#endif
  // One look for the whole car, a metre and a half up: what comes into the cabin off the road and the bonnet.
  vec3 roof = uOrigin + vec3(0.0, 1.5, 0.0);
  vPar = vec4(par.xyz, eLand(roof) * eClouds(roof));
  vAt = uv;
  // From the model-view matrix, which three works out in doubles: a world position is only good to half a millimetre out here, and a cockpit would shake.
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vV = (vec4(mv.xyz, 0.0) * viewMatrix).xyz;
  vO = mat3(modelMatrix) * p + (modelMatrix[3].xyz - uOrigin);
  vec2 d = vV.xz;
  mv.xyz -= viewMatrix[1].xyz * dot(d, d) * eCurve;
  gl_Position = projectionMatrix * mv;
}
`;

const COMMON = /* glsl */ `
in vec3 vC;
in vec3 vCn;
in vec3 vL;
in vec3 vN;
in vec3 vO;
in vec3 vV;
in vec4 vLook;
in vec4 vPar;
in vec2 vAt;
flat in int vKind;
uniform highp sampler2DShadow uSelf;
uniform mat4 uSelfAt;
uniform vec4 uLamps;  // headlamps, day lights, brake, reverse
uniform vec4 uTurn;   // indicators left, right (0..1), tail lamps, instrument light
uniform sampler2D uScreen;
uniform float uSpin;
uniform float uAjar;
uniform mat4 uPart;
uniform mat4 modelMatrix;

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
// Random numbers on a grid, smoothly joined: 32 to a side, then again.
uniform highp sampler3D uNoise;
float noise(vec3 p) {
  vec3 i = floor(p), f = p - i;
  return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 32.0, 0.0).r;
}
// Sun past the car's own body: taps on a small disc, 4 mm away from the skin so that it doesn't shade itself. Written out
// one by one: as a loop, with a sine and a cosine a turn, they were 2.4 of the car's 4.4 ms from the chase camera.
float selfSun(vec3 c, vec3 cn) {
  vec3 q = (uSelfAt * vec4(c + cn * 0.012, 1.0)).xyz;
  if (max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.499) return 1.0;
  q.z -= 0.0006;
#if defined(FAR) || SELF_TAPS < 8
  // A pixel is wider than the grain between taps: four in a square, each blurred by the sampler.
  return 0.25 * (textureLod(uSelf, q + vec3(0.0018, 0.0008, 0.0), 0.0) + textureLod(uSelf, q + vec3(-0.0008, 0.0018, 0.0), 0.0) + textureLod(uSelf, q + vec3(-0.0018, -0.0008, 0.0), 0.0) + textureLod(uSelf, q + vec3(0.0008, -0.0018, 0.0), 0.0));
#else
  // (Turned from pixel to pixel to hide the steps; not where a pixel is far finer than the map, as in the cabin: there the turning is what shows.)
  float a = 6.2832 * smoothstep(0.002, 0.005, length(fwidth(c))) * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
  return 0.125 * (${TAPS});
#endif
}
float D(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
// Sunlight off a rough face (GGX, Smith's visibility by Hammon), before Fresnel.
float sunSpec(vec3 n, vec3 v, float rough) {
  vec3 h = normalize(v + eSunDir);
  float nl = max(dot(n, eSunDir), 0.0), nv = max(dot(n, v), 1e-3), a = max(rough * rough, 0.002);
  return nl <= 0.0 ? 0.0 : D(max(dot(n, h), 0.0), a) * nl * 0.5 / mix(2.0 * nl * nv, nl + nv, a);
}
// The lobe of a rough mirror, integrated (Karis' fit): scale and bias of F0.
vec2 lobe(float rough, float nv) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float k = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * k + r.zw;
}
`;

export const BODY_FRAGMENT = /* glsl */ `
${COMMON}
uniform vec3 uPaint;
// Tilt n against the slope of a height h (m) drawn on the surface.
vec3 bump(vec3 n, float h) {
  vec3 px = dFdx(vO), py = dFdy(vO), a = cross(py, n), b = cross(n, px);
  float k = dot(px, a);
  return normalize(abs(k) * n - sign(k) * (dFdx(h) * a + dFdy(h) * b) + n * 1e-12);
}
// How much of a line 2w wide covers a pixel, d from its middle.
float inked(float d, float w) { float f = max(fwidth(d), 1e-6); return clamp((w - abs(d)) / f + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / f); }
void main() {
  vec3 v = -normalize(vV), n = normalize(vN), wp = uOrigin + vO, cn = normalize(vCn);
  float pix = max(length(fwidth(vC)), 1e-6), ao = vPar.z, rough = vPar.x, metal = vPar.y, coat = 0.0, seam = 0.0;
  vec3 c = vLook.rgb, glow = vec3(0.0);

  if (vKind == 1) {
    coat = 1.0;
    float a = inked(vAt.x, 0.0017), b = inked(vAt.y, 0.0014), d = min(abs(vAt.x), abs(vAt.y));
    seam = max(a, b);
    // Panel edges are rolled over a few millimetres: each catches a thread of light.
    if (d < 0.0065 && pix < 0.0016) n = bump(n, -0.0009 * exp(-max(d - 0.0015, 0.0) * 700.0) * (1.0 - smoothstep(0.0006, 0.0016, pix)));
  } else if (vKind == 16) {
    // Twill: each tow passes over two and under two.
    float k = 1.0 - smoothstep(0.0012, 0.004, pix);
    vec3 w = abs(cn);
    vec2 q = (w.x > w.y && w.x > w.z ? vC.zy : w.y > w.z ? vC.xz : vC.xy) / 0.0044;
    float over = step(2.0, mod(floor(q.x) + floor(q.y), 4.0));
    vec2 f = fract(q) - 0.5;
    c *= mix(1.0, mix(0.45, 1.75, over) * (1.0 - 1.2 * (over > 0.5 ? f.y * f.y : f.x * f.x)), k);
    coat = 0.8;
#ifndef FAR
  } else if (vKind == 11) {
    float k = 1.0 - smoothstep(0.0004, 0.0016, pix), s = abs(vAt.x), h = 0.0;
    h += k * 0.00016 * (noise(vC * 900.0) + 0.6 * noise(vC * 1900.0));
    if (vAt.y > 9.0) {
      // Fluted centre panels.
      float r = abs(fract((vAt.y - 10.0) / 0.052) - 0.5) * 0.052;
      h += 0.0045 * (1.0 - exp(-(0.026 - r) * 260.0));
      ao *= 0.55 + 0.45 * smoothstep(0.0, 0.006, 0.026 - r);
    }
    if (s < 0.02) {
      h -= 0.0012 * exp(-s * s * 1.2e5);
      ao *= 1.0 - 0.6 * inked(vAt.x, 0.0011);
      // Twin-needle stitching either side of the seam: 4 mm on, 1.6 mm off.
      float run = fract(dot(vC, vec3(0.62, 0.74, 0.78)) / 0.0056), th = inked(s - 0.0058, 0.0006) * step(run, 0.72) * (1.0 - smoothstep(0.0012, 0.003, pix));
      c = mix(c, vec3(0.62, 0.36, 0.17), th);
      h += 0.0005 * th;
    }
    n = bump(n, h);
    rough *= 0.92 + 0.16 * noise(vC * 60.0);
  } else if (vKind == 18) {
    float k = 1.0 - smoothstep(0.0006, 0.003, pix);
    c *= 1.0 + k * (noise(vC * 1300.0) - 0.5) * (c.r > 0.1 ? 0.35 : 1.0); // cloth overhead, carpet below
#endif
  } else if (vKind == 15) {
    // Tread blocks and sipes, a fine ring or two on the flank.
#ifndef FAR
    float R = length(vL.yz), top = smoothstep(0.004, 0.0, abs(R - ${n(SPEC.radiusF)})) + smoothstep(0.004, 0.0, abs(R - ${n(SPEC.radiusR)}));
    float cut = fract(vAt.x * 12.0 + vAt.y * 9.0 * sign(vAt.y));
    if (abs(vAt.y) > 0.035) ao *= mix(1.0, 0.45, min(top, 1.0) * inked(cut - 0.5, 0.06) * (1.0 - smoothstep(0.0012, 0.004, pix)));
    n = bump(n, 0.0006 * (1.0 - min(top, 1.0)) * smoothstep(0.35, 0.65, abs(fract(R * 130.0) - 0.5) * 2.0) * (1.0 - smoothstep(0.001, 0.003, pix)) * step(R, ${n(SPEC.radiusF - 0.03)}));
    c *= 0.8 + 0.5 * noise(vC * 40.0);
#endif
    ao *= 0.8;
  } else if (vKind == 17) {
    // Turned face, drilled in spirals.
    float a = vAt.y * 8.0 / 3.14159, r = (vAt.x - 0.1) / 0.0185, row = floor(r);
    vec2 q = vec2((fract(a * 1.5 + row * 0.33 + 0.12 * r) - 0.5) * 0.26 * vAt.x, (fract(r) - 0.5) * 0.0185);
    float hole = vAt.x > 0.102 ? 1.0 - smoothstep(0.003 - pix, 0.003 + pix, length(q)) : 0.0;
    hole *= 1.0 - smoothstep(0.004, 0.009, pix) ;
    if (uSpin > 0.5) hole = 0.12;
    c *= (0.86 + 0.28 * noise(vec3(vAt.x * 1800.0, 0.0, 0.0))) * (1.0 - 0.95 * hole);
    metal *= 1.0 - hole;
  } else if (vKind == 13) {
    float r = vAt.x;
    c *= mix(1.5, 0.75, smoothstep(0.2, 0.9, r)) * (0.9 + 0.2 * noise(vec3(r * 60.0, 0.0, 0.0)));
    ao *= 0.75;
  } else if (vKind == 10) {
    // A mesh of flat hexagons: gloss wires round black.
    vec2 q = vAt / 0.021, s = vec2(1.0, 1.7320508), a = mod(q, s) - 0.5 * s, b = mod(q + 0.5 * s, s) - 0.5 * s, g = abs(dot(a, a) < dot(b, b) ? a : b);
    float e = 0.5 - max(g.x, dot(g, vec2(0.5, 0.8660254))), w = pix / 0.021, wire = mix(1.0 - smoothstep(0.07 - w, 0.07 + w, e), 0.26, smoothstep(0.25, 0.7, w));
    c = mix(vec3(0.0006), vec3(0.012), wire);
    ao = mix(ao * 0.25, max(ao, 0.6), wire);
    rough = mix(0.9, 0.22, wire);
    coat = 0.7 * wire;
  } else if (vKind == 2) {
    float r = length(vAt) / 0.018;
    glow = vec3(1.0, 0.96, 0.9) * (uLamps.x * 26.0 * exp(-r * r * 2.2) + uLamps.y * 0.12);
    coat = 1.0;
  } else if (vKind == 3) {
    float s = vC.x < 0.0 ? uTurn.x : uTurn.y;
    // The indicator runs outwards along the blade.
    float on = smoothstep(-0.02, 0.02, s * 1.15 - (1.0 - vAt.x));
    glow = s > 0.0 ? vec3(9.0, 3.1, 0.25) * on : vec3(5.6, 6.2, 6.9) * uLamps.y;
  } else if (vKind == 5) {
    float x = abs(vAt.x), s = vC.x < 0.0 ? uTurn.x : uTurn.y, cell = smoothstep(0.42, 0.34, abs(fract(vAt.x / 0.017) - 0.5)), core = exp(-pow(vAt.y / 0.0085, 2.0));
    float fine = 1.0 - smoothstep(0.004, 0.012, pix);
    cell = mix(0.72, 0.35 + 0.65 * cell, fine);
    glow = vec3(1.0, 0.028, 0.016) * (uTurn.z * 1.5 + uLamps.z * 9.0 * smoothstep(0.32, 0.4, x)) * cell * (0.25 + 0.75 * core);
    if (s > 0.0 && x > 0.6) glow = vec3(8.0, 2.4, 0.12) * cell * core * smoothstep(-0.03, 0.03, s * 0.34 - (x - 0.6));
    if (x < 0.13) glow += vec3(5.0, 5.0, 4.8) * uLamps.w * cell * core;
    coat = 1.0;
  } else if (vKind == 8) {
    // Two displays side by side on one canvas, whose upper three quarters they fill.
    glow = textureLod(uScreen, vec2(vAt.x, 0.25 + 0.75 * vAt.y), 0.0).rgb;
    glow *= glow * uTurn.w;
    coat = 0.6;
  } else if (vKind == 9) {
    c = textureLod(uScreen, vec2(vAt.x * 0.5, vAt.y * 0.25), log2(max(pix / 0.0006, 1.0))).rgb;
    c *= c;
  }

  float indoors = hInside(wp), nv = clamp(dot(n, v), 1e-3, 1.0), sun = max(dot(n, eSunDir), 0.0), lit = 0.0;
  if (dot(vN, eSunDir) > -0.05) {
    lit = selfSun(vC, cn);
    // Leather the sun only just grazes, seen from a hand's breadth: there the map's own steps are all there is of the shadow, as dots. It goes dark a little early instead.
    if (vKind == 11) lit *= smoothstep(0.02, 0.1, dot(normalize(vN), eSunDir));
    if (lit > 0.0) lit *= mix(indoors < 1.0 ? eLand(wp) * eClouds(wp) : 0.0, indoors > 0.0 ? hSun(wp) : 0.0, indoors);
  }
  vec3 beam = eSunAt(wp.y) * lit, amb = mix(eAmbient(n), indoors > 0.0 ? hAmbient(wp, n) : vec3(0.0), indoors);
  // Close to the road its own light comes up instead of the sky's; every dark corner keeps a little that bounced twice.
  float open = max(ao * ao * 0.35 + ao * 0.65, 0.07);
  // The cabin is a glasshouse: sky through the panes, and sun off the road, the bonnet and the seats from below. Brighter
  // than a light meter would have it, as an eye that has got used to it sees it: the grade turns all that is five stops
  // under the road to black, and by day leather and its stitching can be made out in every corner.
  vec3 in3 = abs(vC - vec3(0.0, 0.78, 0.45)) - vec3(0.74, 0.5, 1.15);
  if (vKind == 11 || vKind == 18 || vKind == 8 || (vKind != 1 && max(in3.x, max(in3.y, in3.z)) < 0.0)) {
    const vec3 UP = vec3(0.0, 1.0, 0.0);
    float up = 0.5 + 0.5 * n.y;
    vec3 sky = mix(eAmbient(UP), indoors > 0.0 ? hAmbient(wp, UP) : vec3(0.0), indoors);
    vec3 day = (sky * mix(0.8, 1.0, up) + eSunAt(wp.y) * max(eSunDir.y, 0.0) * vPar.w * (1.0 - indoors) * mix(0.26, 0.16, up)) * (0.7 + 0.3 * open);
    day = max(day, amb * open);
    open = max(open, 0.4);
    amb = day / open;
  }
  if (vKind == 14) {
    // Mirrors: what is behind, and what of the car itself stands in between. d: the same direction in the car's frame.
    vec3 w = reflect(-v, n), d = mat3(uPart) * (w * mat3(modelMatrix)), back = seen(vO, w, 0.0, length(fwidth(w)), indoors);
    back = traffic(vO, w, length(fwidth(w)), back);
    d.z = max(d.z, 0.05);
    if (abs(vC.x) < 0.3) {
      // The rear window: its upper edge is 80 cm behind the middle of the car, its lower one 1.66 m; round it the roof's lining and the shelf.
      vec3 hi = vC + d * ((0.80 - vC.z) / d.z), lo = vC + d * ((1.66 - vC.z) / d.z), at = vC + d * ((1.2 - vC.z) / d.z);
      vec3 e = vec3(hi.y + 0.085 * hi.x * hi.x - 1.265, 1.045 - 0.085 * lo.x * lo.x - lo.y, abs(at.x) - 0.49), k = max(e + 0.05, 0.0);
      float edge = length(k) + min(max(e.x, max(e.y, e.z)) + 0.05, 0.0) - 0.05, soft = 0.004 + fwidth(edge);
      vec3 room = (e.y > max(e.x, e.z) ? vec3(0.05) : vec3(0.12, 0.114, 0.106)) * amb * 0.13;
      back = mix(back * 0.62, room, smoothstep(-soft, soft, edge));
      back = mix(back, vec3(0.002), smoothstep(-0.02, -0.016, edge) * (1.0 - smoothstep(-soft, soft, edge)));
    } else {
      // The car's own flank, widest over the rear wheel, with the sky in its lacquer.
      vec3 at = vC + d * ((1.3 - vC.z) / d.z);
      float x = abs(at.x) + 0.9 * max(at.y - 0.72, 0.0) * max(at.y - 0.72, 0.0), soft = 0.003 + fwidth(x), up = clamp((at.y - 0.45) / 0.5, 0.0, 1.0);
      vec3 paint = uPaint * eAmbient(vec3(0.0, up, 0.3)) * 0.4 + 0.10 * eSky(normalize(vec3(w.x, 0.15 + up, w.z)));
      back = mix(back, paint, (1.0 - smoothstep(0.968 - soft, 0.968 + soft, x)) * (1.0 - smoothstep(0.93, 0.95, at.y)) * (1.0 - indoors * 0.7));
    }
    gl_FragColor = vec4(back * c, 1.0);
    return;
  }
  // What the open door lets in: it was shut when the corners were measured.
  if (vKind != 1 && uAjar > 0.0 && vC.x < 0.0 && abs(vC.z) < 1.3) open = max(open, 0.17 + 0.5 * uAjar * smoothstep(-0.1, -0.95, vC.x));
  vec3 r = reflect(-v, n), f0 = mix(vec3(vKind == 15 ? 0.012 : 0.04), c, metal);
  float cone = length(fwidth(r));
  float see = clamp(pow(nv + open, exp2(-16.0 * rough - 1.0)) - 1.0 + open, 0.0, 1.0);
  bool mirror = coat > 0.0 || rough < 0.45;
  // One look round for the clear coat; the layer under it is rough enough to live on a blurred version of the same.
  vec3 sharp = mirror ? seen(vO, r, coat > 0.0 ? 0.03 : rough, cone, indoors) : vec3(0.0);
  vec3 soft = mix(eAmbient(r), indoors > 0.0 ? hAmbient(wp, r) : vec3(0.0), indoors) * 0.3183;
  vec2 ab = lobe(rough, nv);
  vec3 under = mix(sharp, soft, mirror ? smoothstep(0.1, 0.5, rough) : 1.0);

  vec3 col = (1.0 - metal) * c * (beam * sun + amb * open) * 0.3183;
  if (vKind == 1) {
    // Metallic base: aluminium flakes lying nearly flat in tinted lacquer. Bright facing you, deep and dark towards the edges.
    float face = nv * nv, k = 1.0 - smoothstep(0.0005, 0.0024, pix);
    float glint = 0.0;
#ifndef FAR
    if (k > 0.0 && lit > 0.0) {
      vec3 cell = floor(vC / 0.0009), tilt = vec3(hash(cell), hash(cell + 7.1), hash(cell + 13.7)) - 0.5;
      vec3 fn = normalize(n + tilt * 0.42), h = normalize(v + eSunDir);
      glint = k * pow(max(dot(fn, h), 0.0), 420.0) * step(0.55, hash(cell + 3.3)) * 26.0;
    }
#endif
    vec3 tint = mix(c * 0.35, c * 1.6, face);
    col = tint * (beam * (sunSpec(n, v, 0.52) * 1.15 + 0.16 * sun + glint * step(0.0, dot(n, eSunDir)) * 0.3183) + mix(soft * 3.1416, amb, 0.45) * open * 0.34);
    col += tint * under * see * 0.35;
  } else {
    col += beam * sunSpec(n, v, max(rough, 0.09)) * (f0 + (1.0 - f0) * pow(1.0 - max(dot(v, normalize(v + eSunDir)), 0.0), 5.0)) * min(1.0, open * 3.0) * (vKind == 15 ? 0.3 : 1.0);
    col += under * (f0 * ab.x + ab.y * (vKind == 15 ? 0.25 : 1.0)) * see;
  }
  if (coat > 0.0) {
    // Clear coat: a perfect thin mirror on top (index 1.5), and what it takes from below.
    float f = coat * (0.042 + 0.958 * pow(1.0 - nv, 5.0));
    col *= (1.0 - f) * (1.0 - f);
    col += sharp * f * min(1.0, see * 1.15) + beam * min(sunSpec(n, v, 0.075), 90.0) * f;
  }
  col *= 1.0 - 0.94 * seam;
  col += glow;
  gl_FragColor = vec4(eAerial(max(col, vec3(0.0)), wp), 1.0);
}
`;

/** Glass: premultiplied, so that what it mirrors is added in full and only what's behind it is dimmed. */
export const GLASS_FRAGMENT = /* glsl */ `
${COMMON}
void main() {
  vec3 v = -normalize(vV), n = normalize(vN), wp = uOrigin + vO;
  // Seen from inside: the same pane from its dark side, with only a trace of the cabin in it.
  float inside = dot(n, v) < 0.0 ? 1.0 : 0.0;
  if (inside > 0.5) n = -n;
  float nv = clamp(dot(n, v), 1e-3, 1.0), f = 0.045 + 0.955 * pow(1.0 - nv, 5.0), indoors = hInside(wp), pix = max(length(fwidth(vC)), 1e-6);
  float hold = vKind == 20 ? 0.05 : 0.30, frit = 0.0;
  if (vKind == 19) {
    // The black printed border: solid, then 2 mm dots that shrink to nothing over the next 14 mm.
    frit = 1.0 - smoothstep(0.013 - pix, 0.013 + pix, vAt.x);
    float r = 0.62 * (1.0 - clamp((vAt.x - 0.013) / 0.014, 0.0, 1.0)), w = 0.7 * pix / 0.002;
    vec2 q = fract((abs(n.y) > 0.5 ? vC.xz : vC.zy) / 0.002) - 0.5;
    frit = max(frit, mix((1.0 - smoothstep(r - w, r + w, length(q))) * smoothstep(0.0, 0.08, r), min(3.1416 * r * r, 1.0), smoothstep(0.12, 0.35, w)));
    // Longer way through at a slant: darker.
    hold = 1.0 - pow(0.74, 1.0 / max(sqrt(1.0 - (1.0 - nv * nv) * 0.44), 0.3));
  }
  vec3 m = reflect(-v, n);
  float lit = 0.0, cone = length(fwidth(m));
  if (inside < 0.5 && dot(n, eSunDir) > 0.0) {
    lit = selfSun(vC, normalize(vCn));
    if (lit > 0.0) lit *= mix(indoors < 1.0 ? eLand(wp) * eClouds(wp) : 0.0, indoors > 0.0 ? hSun(wp) : 0.0, indoors);
  }
  vec3 col = inside > 0.5 ? vec3(0.0) : seen(vO, m, 0.02, cone, indoors) * f + eSunAt(wp.y) * lit * min(sunSpec(n, v, 0.075), 90.0) * f;
  // Dust and wipe marks: light the pane scatters itself. It is what makes glass visible when it mirrors nothing.
  vec3 amb = mix(eAmbient(n), indoors > 0.0 ? hAmbient(wp, n) : vec3(0.0), indoors);
  col += (inside > 0.5 ? 0.25 : 1.0) * (amb + eSunAt(wp.y) * lit * max(dot(n, eSunDir), 0.0)) * 0.0022;
  col = mix(col, col + vec3(0.004) * amb, frit);
  float a = mix(clamp(hold + f * (1.0 - hold), 0.0, 1.0), 1.0, frit);
  // From behind, a pane is a metre from the eye and fills a third of the picture: no air to look up.
  gl_FragColor = vec4(inside > 0.5 ? col : eAerialAdd(max(col, vec3(0.0)), wp), a);
}
`;

/** The dark under a car: how much of the sky the road loses to the body over it, and to each tyre. In the car's plan, on the road. */
export const GROUND_FRAGMENT = /* glsl */ `
in vec3 vC;
in vec3 vO;
uniform float uFade;
float slab(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec3 wp = uOrigin + vO;
  float body = 1.0 - smoothstep(-0.42, 0.34, slab(vC.xz, vec2(0.93, 2.22), 0.35));
  float front = slab(vec2(abs(vC.x) - ${n(SPEC.trackF)}, vC.z - ${n(SPEC.front)}), vec2(${n(SPEC.widthF / 2)}, 0.07), 0.02), back = slab(vec2(abs(vC.x) - ${n(SPEC.trackR)}, vC.z - ${n(SPEC.rear)}), vec2(${n(SPEC.widthR / 2)}, 0.075), 0.02);
  float tyre = exp(-max(min(front, back), 0.0) * 15.0);
  // In the hangar the floor's own shader darkens it under the body; the tyres' last centimetres are left to this.
  float a = 1.0 - (1.0 - 0.80 * body * body * (1.0 - hInside(wp))) * (1.0 - 0.72 * tyre);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a * uFade);
}
`;
