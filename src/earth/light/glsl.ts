import { ClampToEdgeWrapping, Data3DTexture, DataArrayTexture, DataTexture, Vector2, Vector3, Vector4 } from "three";
import { EARTH } from "../layout";
import { AIR_FAR, AIR_SIZE, HAZE_POWER, horizonY, SKY_SIZE, sunlightAt } from "./atmosphere";

/**
 * The light contract: uniforms every Earth material shares (one object each,
 * updated in place) and the GLSL that reads them.
 */
const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
const black = new DataTexture(new Uint8Array(4), 1, 1);
const clear = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
const noSky = new Data3DTexture(new Uint8Array([60, 90, 140, 255]), 1, 1, 1);
const noShadow = new DataArrayTexture(new Uint8Array(4), 1, 1, 1);
white.wrapS = white.wrapT = ClampToEdgeWrapping;
for (const t of [white, black, clear, noSky, noShadow]) t.needsUpdate = true;

const flat = new Vector2(EARTH.sun.x, EARTH.sun.z).normalize();
/** Horizontal direction to the sun: the shadow maps' u axis (v is a quarter turn on). */
export const SUN_FLAT = flat;
export const SHADOW_LAYERS = 6;

export const earthUniforms = {
  eSunDir: { value: EARTH.sun.clone() },
  /** Sunlight at sea level and above the air (linear HDR irradiance): use eSunAt(y) for anything high up. */
  eSunColor: { value: sunlightAt(0, new Vector3()) },
  eSunHigh: { value: sunlightAt(12000, new Vector3()) },
  /** Light of the whole sky on an upward face at the ground. */
  eSkyColor: { value: new Vector3(0.42, 0.55, 0.8) },
  /** The same for any direction: E(n) = eAmb[0] + eAmb[1]·x + eAmb[2]·y + eAmb[3]·z. */
  eAmb: { value: [new Vector3(0.3, 0.38, 0.52), new Vector3(), new Vector3(0.12, 0.17, 0.28), new Vector3()] },
  /** How far the eye has opened up for the shade (see `fillAt`): every sky and bounce light is drawn this much brighter. */
  eFill: { value: new Vector3(1.2, 1.15, 1.05) },
  eTime: { value: 0 },
  eCurve: { value: 1 / (2 * EARTH.curveRadius) },
  eSkyTex: { value: noSky },
  eAirTex: { value: clear },
  /** x: the horizon's direction.y from the camera, y: the camera's height in the sky table. */
  eAirAt: { value: new Vector4(horizonY(2), 0, 0, 0) },
  eShadowTex: { value: noShadow },
  /** Per layer (Manhattan south, north, airfield, boroughs, range, far): u0, v0, 1/size each way. */
  eShadowRect: { value: Array.from({ length: SHADOW_LAYERS }, () => new Vector4(0, 0, 0, 0)) },
  /** How far a row leans per metre across, metres per texel along and across, 1 once baked. */
  eShadowTexel: { value: Array.from({ length: SHADOW_LAYERS }, () => new Vector4(0, 1, 1, 0)) },
  /** Filled by the clouds: sun let through (0..1), read where the sun's ray through a point meets sea level. */
  eCloudShadow: { value: white },
  eCloudShadowRect: { value: new Vector4(0, 0, 0, 0) },
  /** The ship's silhouette from the sun: coverage, and coverage × distance towards the sun from its centre. */
  eShipTex: { value: black },
  eShipPos: { value: new Vector4(0, 0, 0, 1) },
  eShipOn: { value: 0 },
  /** Someone on foot: where they stand, and w = 1 while they do. */
  eWalker: { value: new Vector4(0, 0, 0, 0) },
} as Record<string, { value: unknown }>;

/**
 * The light in the shade is right by the book (a wall turned from the sun gets 9 % of what one facing it does; the IES clear
 * sky says 10), but nobody sees a street that way: eyes and cameras open up for it, and take its blue for grey. So sky and
 * bounce are drawn brighter, and warmer, the nearer the eye is to the ground. Sunlit walls hardly change: the sun does most there.
 */
export function fillAt(agl: number, out: Vector3): Vector3 {
  const t = Math.max(0, Math.min(1, (agl - 40) / 260)), k = 1 - t * t * (3 - 2 * t);
  return out.set(1.2 + 0.8 * k, 1.15 + 0.6 * k, 1.05 + 0.35 * k);
}

/** Vertex helper: bend a world position down with distance from the camera (the planet's curve). */
export const EARTH_CURVE_GLSL = /* glsl */ `
#ifndef EARTH_CURVE
#define EARTH_CURVE
uniform float eCurve;
vec3 eBend(vec3 wp) {
  vec2 d = wp.xz - cameraPosition.xz;
  return vec3(wp.x, wp.y - dot(d, d) * eCurve, wp.z);
}
#endif
`;

const n = (x: number) => x.toFixed(6);
const az = SKY_SIZE.az, el = SKY_SIZE.el;

/** Reading the sky table, on its own: the dome and the bakes use it too. */
export const SKY_GLSL = /* glsl */ `
#ifndef EARTH_SKY
#define EARTH_SKY
uniform vec3 eSunDir;
uniform vec4 eAirAt;
uniform highp sampler3D eSkyTex;
// yh: the horizon's direction.y; w: height in the table (0 = the ground).
vec3 eSkyTable(vec3 dir, float yh, float w) {
  float c = dot(dir.xz, vec2(${n(flat.x)}, ${n(flat.y)})) / max(length(dir.xz), 1e-4);
  float u = sqrt(clamp(0.5 - 0.5 * c, 0.0, 1.0));
  float x = dir.y - yh;
  float q = sqrt(clamp(x > 0.0 ? x / (1.0 - yh) : -x / (1.0 + yh), 0.0, 1.0)) * ${n(el / 2 - 1)};
  float v = (x > 0.0 ? ${n(el / 2 + 0.5)} + q : ${n(el / 2 - 0.5)} - q) / ${n(el)};
  return textureLod(eSkyTex, vec3((0.5 + u * ${n(az - 1)}) / ${n(az)}, v, (0.5 + w * ${n(SKY_SIZE.h - 1)}) / ${n(SKY_SIZE.h)}), 0.0).rgb;
}
#endif
`;

/** Fragment helpers. `wp` is the UNBENT world position. */
export const EARTH_LIGHT_GLSL = /* glsl */ `
#ifndef EARTH_LIGHT
#define EARTH_LIGHT
${SKY_GLSL}
uniform vec3 eSunColor;
uniform vec3 eSunHigh;
uniform vec3 eSkyColor;
uniform vec3 eAmb[4];
uniform vec3 eFill;
uniform float eTime;
uniform sampler2D eAirTex;
uniform highp sampler2DArray eShadowTex;
uniform vec4 eShadowRect[${SHADOW_LAYERS}];
uniform vec4 eShadowTexel[${SHADOW_LAYERS}];
uniform sampler2D eCloudShadow;
uniform vec4 eCloudShadowRect;
uniform sampler2D eShipTex;
uniform vec4 eShipPos;
uniform float eShipOn;
uniform vec4 eWalker;
${EARTH_CURVE_GLSL}
// Sunlight (irradiance facing the sun) at a height: warm at sea level, whiter as the haze thins.
vec3 eSunAt(float y) { return mix(eSunColor, eSunHigh, 1.0 - exp(-max(y, 0.0) / 2300.0)); }

// The baked shadow: for every (x, z), the height below which the sun is hidden, and how far off the thing hiding it is.
// The maps lie along the sun's direction, so the long sides of every shadow run along texel rows: no staircase.
vec2 eOn(vec2 p, int i) { return (vec2(p.x - eShadowTexel[i].x * p.y, p.y) - eShadowRect[i].xy) * eShadowRect[i].zw; }
bool eIn(vec2 uv) { return max(abs(uv.x - 0.5), abs(uv.y - 0.5)) < 0.498; }
float eLand(vec3 wp) {
  if (eShadowTexel[0].w <= 0.0) return 1.0;
  vec2 p = vec2(dot(wp.xz, vec2(${n(flat.x)}, ${n(flat.y)})), dot(wp.xz, vec2(${n(-flat.y)}, ${n(flat.x)})));
  int layer = 0;
  vec2 uv = eOn(p, 0);
  // The two of the island share a lean and an origin line: which one is only a matter of how far across.
  if (uv.y > 0.997) uv = eOn(p, layer = 1);
  if (!eIn(uv)) {
    uv = eOn(p, layer = 2);
    if (!eIn(uv)) {
      uv = eOn(p, layer = 3);
      if (!eIn(uv)) uv = eOn(p, layer = 4);
      if (!eIn(uv)) uv = eOn(p, layer = 5);
      if (!eIn(uv)) return 1.0;
    }
  }
  vec4 r = eShadowRect[layer], q = eShadowTexel[layer];
  // Step along the ray to the sun first: a lit slope or wall must not shade itself (texels are flat, the ground isn't).
  // On the island a neighbouring row lies 2.4 m up the avenue, which is straight into a wall that faces down it: further there.
  // The hangar's long side is the same case. The two widest have texels twice as long as wide: half of that is step enough.
  float along = layer < 4 ? q.y : q.y * 0.5, push = along * (layer < 3 ? 2.4 : 1.5);
  uv.x += push * ${n(Math.hypot(EARTH.sun.x, EARTH.sun.z))} * r.z;
  float y = wp.y + push * eSunDir.y;
  vec3 v = wp - cameraPosition;
  // The wide maps are smooth, and 2.5 km away a texel of the fine ones is smaller than a pixel: one filtered read will do.
  if (layer >= 4 || dot(v, v) > 6.25e6) {
    // Far ground is drawn with ever larger triangles, metres off the true height: near-grazing slopes would flicker in and out of shade.
    float loose = 0.0005 * length(v);
    y += loose;
    // The two widest maps have half a sheet each.
    vec2 s = textureLod(eShadowTex, layer < 4 ? vec3(uv, float(layer)) : vec3(uv.x * 0.5 + float(layer - 4) * 0.5, uv.y, 4.0), 0.0).rg;
    float a = along * 0.16 + s.g * 0.006 + loose;
    return smoothstep(-a, a, y - s.r);
  }
  vec2 t = uv / (r.zw * q.yz) - 0.5, f = fract(t);
  ivec3 c = ivec3(ivec2(floor(t)), layer);
  vec2 s0 = mix(texelFetch(eShadowTex, c, 0).rg, texelFetch(eShadowTex, c + ivec3(1, 0, 0), 0).rg, f.x);
  vec2 s1 = mix(texelFetch(eShadowTex, c + ivec3(0, 1, 0), 0).rg, texelFetch(eShadowTex, c + ivec3(1, 1, 0), 0).rg, f.x);
  // Two rows shaded by the same edge differ a little: blend the heights, and a slanting roof line comes out straight.
  // Two rows with an edge between them differ a lot: blend the answers, and that edge is one texel soft.
  float side = smoothstep(1.0, 3.0, abs(s0.r - s1.r) / q.y);
  vec2 s = mix(s0, s1, f.y);
  float a = 0.12 + s.g * 0.006, a0 = 0.12 + s0.g * 0.006, a1 = 0.12 + s1.g * 0.006;
  return mix(smoothstep(-a, a, y - s.r), mix(smoothstep(-a0, a0, y - s0.r), smoothstep(-a1, a1, y - s1.r), f.y * f.y * (3.0 - 2.0 * f.y)), side);
}

float eClouds(vec3 wp) {
  if (eCloudShadowRect.w <= 0.0) return 1.0;
  vec2 uv = (wp.xz - eSunDir.xz / eSunDir.y * wp.y - eCloudShadowRect.xy) * eCloudShadowRect.z;
  vec2 e = 1.0 - smoothstep(0.42, 0.5, abs(uv - 0.5));
  float above = smoothstep(1400.0, 3400.0, wp.y);
  return mix(1.0, mix(0.75, textureLod(eCloudShadow, uv, 0.0).r, e.x * e.y), eCloudShadowRect.w * (1.0 - above));
}

float eShip(vec3 wp) {
  if (eShipOn <= 0.0) return 1.0;
  vec3 r = wp - eShipPos.xyz;
  float z = dot(r, eSunDir), R = eShipPos.w;
  vec2 q = vec2(dot(r.xz, vec2(${n(-flat.y)}, ${n(flat.x)})), dot(r, vec3(${n(-flat.x * EARTH.sun.y)}, ${n(Math.hypot(EARTH.sun.x, EARTH.sun.z))}, ${n(-flat.y * EARTH.sun.y)}))) / (2.0 * R) + 0.5;
  if (z > R || max(abs(q.x - 0.5), abs(q.y - 0.5)) > 0.5) return 1.0;
  // The sun is half a degree wide: the shadow softens by 1 cm per metre of gap. A blurrier mip is exactly that.
  float lod = log2(max(max(-z, 0.0) * 0.0093 / (2.0 * R) * float(textureSize(eShipTex, 0).x), 1.0)) + 0.5;
  vec2 m = textureLod(eShipTex, q, lod).rg;
  return 1.0 - eShipOn * m.r * smoothstep(0.1, 0.5, m.g / max(m.r, 1e-3) - z);
}

// A standing person: a capsule 0.64 m wide and 1.85 m tall between wp and the sun.
float ePerson(vec3 wp) {
  vec3 q = wp - eWalker.xyz;
  if (dot(q, q) > 64.0) return 1.0; // the shadow is 5.6 m long
  const float R = 0.32, L = 1.85 - 2.0 * R;
  vec3 a = q - vec3(0.0, R, 0.0);
  // On the body itself: that is for its own material to say.
  if (q.y > 0.05 && length(a - vec3(0.0, clamp(a.y, 0.0, L), 0.0)) < R + 0.05) return 1.0;
  // Nearest approach of the ray to the sun (length t) and the capsule's axis (h along it).
  float b = L * eSunDir.y, o = dot(a, eSunDir);
  float t = max(clamp((a.y * L - o * b) / (L * L - b * b), 0.0, 1.0) * b - o, 0.0);
  float h = clamp((a.y + t * eSunDir.y) / L, 0.0, 1.0);
  float gap = length(a + eSunDir * t - vec3(0.0, h * L, 0.0)) - R, soft = 0.015 + t * 0.0093;
  // And the dark right under the boots, where the sky can't reach either.
  float feet = 0.55 * exp(-dot(q.xz, q.xz) * 9.0) * (1.0 - smoothstep(0.05, 0.4, abs(q.y)));
  return smoothstep(-soft, soft, gap) * (1.0 - feet);
}

// 0..1: how much of the sun reaches wp (terrain, buildings, clouds, the ship, a person).
float eSunPast(vec3 wp, float clear) {
  float l = eLand(wp + eSunDir * clear);
  if (l > 0.0) l *= eClouds(wp) * eShip(wp);
  if (eWalker.w > 0.0) l *= ePerson(wp);
  return l;
}
float eSun(vec3 wp) { return eSunPast(wp, 0.0); }
// A tall wall stands on an edge of the baked map and would shade itself in long spikes: look from 6 m clear of it.
float eSunWall(vec3 wp) { return eSunPast(wp, 6.0); }

// Radiance of the sky in a direction as seen from the ground, no sun disc: reflections, water.
vec3 eSky(vec3 dir) { return eSkyTable(dir, 0.0, 0.0); }
// The same from the camera's own height: what is behind everything.
vec3 eSkyFrom(vec3 dir) { return eSkyTable(dir, eAirAt.x, eAirAt.y); }

// The air between the camera and wp: light it adds (rgb) and how much green light it lets through (a).
vec4 eAir(vec3 wp, out vec3 dir) {
  vec3 v = wp - cameraPosition;
  v.y -= dot(v.xz, v.xz) * eCurve;
  float d = max(length(v), 1e-3);
  dir = v / d;
  float s = min(sqrt(d * ${n(1 / (AIR_FAR * 1000))}), 0.9999) * ${n(AIR_SIZE.d - 1)}, k = floor(s);
  // Between two distances haze grows with the distance itself, not its root.
  float f = (s * s - k * k) / (2.0 * k + 1.0);
  float c = dot(dir.xz, vec2(${n(flat.x)}, ${n(flat.y)})) / max(length(dir.xz), 1e-4);
  float u = (0.5 + sqrt(clamp(0.5 - 0.5 * c, 0.0, 1.0)) * ${n(AIR_SIZE.az - 1)});
  float x = dir.y - eAirAt.x;
  float q = sqrt(clamp(x > 0.0 ? x / (1.0 - eAirAt.x) : -x / (1.0 + eAirAt.x), 0.0, 1.0)) * ${n(AIR_SIZE.el / 2 - 1)};
  float y = (x > 0.0 ? ${n(AIR_SIZE.el / 2 + 0.5)} + q : ${n(AIR_SIZE.el / 2 - 0.5)} - q) * ${n(1 / AIR_SIZE.el)};
  return mix(textureLod(eAirTex, vec2((u + k * ${n(AIR_SIZE.az)}) * ${n(1 / (AIR_SIZE.az * AIR_SIZE.d))}, y), 0.0),
             textureLod(eAirTex, vec2((u + (k + 1.0) * ${n(AIR_SIZE.az)}) * ${n(1 / (AIR_SIZE.az * AIR_SIZE.d))}, y), 0.0), f);
}
// The drawn world gives way to the dome's hazy sea before its edge (the coarse square ends at 131 km). Round, so no corner shows.
float eEdge(vec3 wp) { return smoothstep(${n(EARTH.outerSize * 0.32)}, ${n(EARTH.outerSize * 0.49)}, length(wp.xz)); }

// Haze between the camera and wp, over an already lit colour (linear HDR).
vec3 eAerial(vec3 color, vec3 wp) {
  vec3 dir;
  vec4 a = eAir(wp, dir);
  color = color * pow(vec3(max(a.a, 1e-4)), vec3(${n(HAZE_POWER.x)}, 1.0, ${n(HAZE_POWER.z)})) + a.rgb;
  float e = eEdge(wp);
  return e > 0.0 ? mix(color, eSkyFrom(dir), e) : color;
}
// For light that adds to the picture (glows, sparks): the air only dims it.
vec3 eAerialAdd(vec3 color, vec3 wp) {
  vec3 dir;
  return color * pow(vec3(max(eAir(wp, dir).a, 1e-4)), vec3(${n(HAZE_POWER.x)}, 1.0, ${n(HAZE_POWER.z)})) * (1.0 - eEdge(wp));
}

// Light of the sky and the bounce off the ground on a face turned to n (irradiance).
vec3 eAmbientRaw(vec3 n) { return max(eAmb[0] + eAmb[1] * n.x + eAmb[2] * n.y + eAmb[3] * n.z, vec3(0.0)); }
// The same as the eye takes it (see fillAt): what surfaces use. Raw is for things as bright as the sky itself, like clouds.
vec3 eAmbient(vec3 n) { return eAmbientRaw(n) * eFill; }

// Diffuse light on a surface: sun (shadowed) + sky + bounce. Multiply by albedo.
vec3 eDiffuse(vec3 n, vec3 wp, float ao) {
  float sun = max(dot(n, eSunDir), 0.0);
  if (sun > 0.0) sun *= eSun(wp);
  return (eSunAt(wp.y) * sun + eAmbient(n) * ao) * 0.31830989;
}
#endif
`;
