import {
  BufferGeometry,
  Camera,
  DataTexture,
  Float32BufferAttribute,
  FloatType,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  RawShaderMaterial,
  RedFormat,
  RGBAFormat,
  RGFormat,
  Scene,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type IUniform,
  type Material,
  type PixelFormat,
  type TextureDataType,
  type WebGLRenderer,
} from "three";
import { OUT_GLSL } from "./place";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { EARTH, GRID } from "../layout";
import type { Field } from "./field";
import { INNER, NOISE_GLSL, OUTER, RILL_GLSL, RIVER_GLSL, SPLINE_GLSL } from "./glsl";
import { INNER_N, INNER_SPAN, OUTER_N, PLAN_INNER_N, PLAN_OUTER_N, SHORE_N, type Landscape } from "./landscape";

/**
 * From the worker's bones to the finished ground, on the GPU:
 *   1. weather: 16 m grid of the inner square; pipe-model water (Mei 2007) cuts gullies and drops silt, loose rock
 *      slides until it rests (scree);
 *   2. compose: 8 m heights = weathered ground + rock beds and rills + the plan of the place (shore, river, graded ground);
 *   3. slopes and masks for the material; 4. read back for the CPU.
 * Work is cut into pieces of a few ms, and each batch waits for the GPU (a fence), so frames keep coming.
 */
export interface Baked {
  inner: WebGLRenderTarget;
  outer: WebGLRenderTarget;
  innerSlope: WebGLRenderTarget;
  outerSlope: WebGLRenderTarget;
  innerMask: WebGLRenderTarget;
  outerMask: WebGLRenderTarget;
}

const HEAD = /* glsl */ `precision highp float; precision highp int; precision highp sampler2D;
uniform vec2 uSize; // metres across, texels across
`;
const VERT = /* glsl */ `in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** Texel centre → metres. Row 0 is north (−z). */
const WHERE = /* glsl */ `vec2 where() { return (gl_FragCoord.xy / uSize.y - 0.5) * uSize.x; }\n`;

const target = (n: number, format: PixelFormat, type: TextureDataType, mips: boolean, anisotropy = 1) =>
  new WebGLRenderTarget(n, n, {
    format, type, depthBuffer: false, generateMipmaps: false, anisotropy,
    minFilter: mips ? LinearMipmapLinearFilter : LinearFilter, magFilter: LinearFilter,
  });

export function bakeTargets(inner: number, outer: number, mask: number, outerSlope: number): Baked {
  // Half floats: 8 mm steps at the airport, 3 cm in the city, half a metre on the peaks. `heightAt` reads the same numbers back.
  const height = (n: number) => target(n, RedFormat, HalfFloatType, true);
  const slope = (n: number) => target(n, RGFormat, UnsignedByteType, true, 2);
  const masks = (n: number) => target(n, RGBAFormat, UnsignedByteType, true);
  return { inner: height(inner), outer: height(outer), innerSlope: slope(Math.min(inner, 2048)), outerSlope: slope(outerSlope), innerMask: masks(mask), outerMask: masks(outer / 2) };
}

/** Bicubic B-spline from texelFetch: rounds off the solver's 32 m staircase. */
const BASE_GLSL = /* glsl */ `
float cubic(sampler2D t, vec2 q) {
  int n = textureSize(t, 0).x;
  q -= 0.5;
  vec2 c = floor(q), f = q - c, g = 1.0 - f;
  vec4 wx = vec4(g.x*g.x*g.x, 3.0*f.x*f.x*f.x - 6.0*f.x*f.x + 4.0, 3.0*g.x*g.x*g.x - 6.0*g.x*g.x + 4.0, f.x*f.x*f.x) / 6.0;
  vec4 wy = vec4(g.y*g.y*g.y, 3.0*f.y*f.y*f.y - 6.0*f.y*f.y + 4.0, 3.0*g.y*g.y*g.y - 6.0*g.y*g.y + 4.0, f.y*f.y*f.y) / 6.0;
  float s = 0.0;
  for (int b = 0; b < 4; b++) for (int a = 0; a < 4; a++)
    s += wx[a] * wy[b] * texelFetch(t, clamp(ivec2(c) + ivec2(a - 1, b - 1), ivec2(0), ivec2(n - 1)), 0).r;
  return s;
}
`;

/** The plan of the place, laid over the natural ground. Same rules at every resolution. */
const PLAN_GLSL = /* glsl */ `
uniform sampler2D uPlan; uniform sampler2D uKind; uniform sampler2D uShore;
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
// (inland, levelled, its height, mountain). The shoreline comes from its own finer map where there is one.
vec4 planAt(vec2 p) {
  vec4 q = texture(uPlan, p / uSize.x + 0.5);
  if (textureSize(uShore, 0).x > 1) q.x = texture(uShore, p / uSize.x + 0.5).r;
  return q;
}
// The Palisades: a wall of basalt along the Hudson's west bank. Scree and woods at its foot, columns above, a wooded table behind.
// How much of it is here, and its height at d metres from the water.
vec2 palisade(vec2 p, float d, float g) {
  vec2 q = p - vec2(${GRID.x.toFixed(1)}, ${GRID.z.toFixed(1)});
  float s = q.x * ${GRID.sin.toFixed(6)} - q.y * ${GRID.cos.toFixed(6)}, e = q.x * ${GRID.cos.toFixed(6)} + q.y * ${GRID.sin.toFixed(6)};
  float on = smoothstep(6150.0, 6700.0, s) * (1.0 - smoothstep(13000.0, 14400.0, s)) * smoothstep(-700.0, -850.0, e) * (1.0 - g) * smoothstep(0.0, 6.0, d);
  if (on <= 0.0) return vec2(0.0);
  float n = tNoise(p / 760.0 + 3.0).x, r = tFbm(p / 95.0, 3);
  // A notch where the George Washington Bridge lands on top.
  float top = mix(45.0, 80.0 + 16.0 * n + 5.0 * r, smoothstep(70.0, 330.0, abs(s - 9000.0)));
  float foot = 13.0 + 14.0 * r, talus = 0.36 * top;
  float h = min(1.0 + 0.09 * d, 2.4) + clamp((d - foot) * 0.66, 0.0, talus) + (top - talus) * smoothstep(0.0, 12.0, d - foot - talus / 0.66);
  h *= 1.0 - 0.85 * smoothstep(500.0, 2300.0, d);
  return vec2(on, h);
}
// plan: from planAt. kind: (town over suburb, quay, marsh, beach). cell: metres per texel.
float lay(float h, vec2 p, vec4 plan, vec4 kind, float cell) {
  float d = plan.x, g = plan.y, wall = smoothstep(0.35, 0.8, kind.y);
  h = mix(h, plan.z, g);
  vec2 pal = palisade(p, d, g);
  h = mix(h, max(h, pal.y), pal.x);
  // Shore. Wild coast is a beach or, by turns and under hills, a low cliff.
  float ripple = tFbm(p / 90.0, 3);
  float cliff = smoothstep(0.15, 0.6, tNoise(p / 1500.0 + 4.0).x + 1.3 * plan.w) * (1.0 - g) * (1.0 - kind.w) * (1.0 - kind.z);
  float shelf = 0.09 * d + 0.0016 * max(d - 40.0, 0.0) * max(d - 40.0, 0.0);
  // The Atlantic's: 60 m of sand, a line of dunes, level ground behind.
  float sand = 0.042 * d + 3.2 * smoothstep(48.0, 74.0, d + 14.0 * ripple) * (0.75 + 0.5 * ripple) + 0.10 * max(d - 90.0, 0.0);
  float bluff = 0.12 * d + 1.5 * max(d - 9.0 - 9.0 * ripple, 0.0);
  float cap = mix(mix(shelf, sand, kind.w), bluff, cliff) + 200.0 * pal.x;
  if (d > 0.0) h = max(smin(h, cap + 300.0 * wall, 0.3 + 0.02 * d), min(0.05 * d, 2.2) * (1.0 - wall));
  else {
    // Sea bed: shelving sand, bars parallel to the shore, a drop-off, then the deep.
    float s = -d;
    float bed = -0.045 * s - 0.05 * max(s - 140.0, 0.0) + 0.035 * max(s - 900.0, 0.0);
    bed += (0.5 * sin(s / 19.0 + 4.0 * ripple) * smoothstep(300.0, 60.0, s) + 5.0 * tFbm(p / 700.0, 3) * smoothstep(100.0, 900.0, s)) * smoothstep(5.0, 60.0, s);
    // Off a quay, and in the fjord, it is deep at once.
    float deep = max(wall * smoothstep(400.0, 100.0, s), 0.9 * smoothstep(0.05, 0.3, plan.w));
    bed = mix(bed, -8.0 - 0.3 * min(s, 24.0) + min(0.0, bed + 8.0), deep);
    h = max(min(bed, -0.03 * s), -140.0 - 40.0 * ripple);
  }
  // A quay: the drawn wall (quay.ts) stands at d = 0 and its paving hides the first 21 m. Under that the ground falls
  // away, early enough that the spline over 8 m texels never shows on the water side, late enough that it is exact behind.
  if (wall > 0.0 && d > -40.0 && d < 7.0) h = min(h, mix(h, -8.0 + 3.0 * max(d - 3.0, 0.0), wall));
  // Salt marsh: grass a hand above the tide, cut by winding creeks; islands of it out in the bay.
  if (kind.z > 0.0 && d < 460.0 && d > -900.0) {
    vec2 q = p + 70.0 * vec2(tNoise(p / 130.0).x, tNoise(p / 130.0 + 31.0).x);
    float creek = min(abs(tNoise(q / 330.0).x), 1.7 * abs(tNoise(q / 170.0 + 17.0).x));
    float grass = 0.62 + 0.5 * ripple, out_ = smoothstep(0.02, 0.12, tFbm(p / 420.0 + 7.0, 3) + 0.10 - 0.0005 * max(-d, 0.0)) * smoothstep(30.0, 90.0, -d);
    float m = mix(-1.3 - 0.002 * max(-d, 0.0), grass, max(out_, smoothstep(-6.0, 14.0, d)));
    m = mix(-1.5, m, smoothstep(0.035, 0.085, creek));
    m += 0.022 * max(d - 230.0, 0.0);
    h = mix(h, min(h, m) * step(0.0, d) + m * step(d, 0.0), kind.z * smoothstep(-900.0, -600.0, d) * (1.0 - g));
  }
  // River: bed below the water, banks just above it, a flood plain, then the valley side.
  vec3 r = tRiver(p);
  if (r.x < 700.0) {
    float w = r.z, sea = smoothstep(0.0, -60.0, d);
    if (r.x < 0.0) h = min(h, r.y - (1.2 + 0.055 * w) * smoothstep(0.0, 0.7, -r.x / min(w, 14.0)) - 0.35 * min(-r.x, 6.0));
    else if (sea < 1.0) {
      float plain = mix(5.0, 2.5, g) * w * (0.8 + 0.5 * ripple), off = max(r.x - 8.0, 0.0);
      float bank = r.y + 0.15 * min(r.x, 8.0);
      float top = bank + 0.012 * off + mix(0.9, 0.34, g) * max(off - mix(plain, 6.0, g), 0.0);
      float low = bank + 0.004 * min(off, 120.0);
      h = mix(clamp(smin(h, top, 1.0 + 0.05 * off), min(low, top), 1e5), h, max(sea, smoothstep(500.0, 700.0, r.x)));
    }
  }
  return h;
}
// The solver's few highest tops are pressed down: ~1,550 m at most.
float crown(float h) { return h > 1200.0 ? 1200.0 + 350.0 * (1.0 - exp((1200.0 - h) / 350.0)) : h; }
`;

const START = /* glsl */ `
uniform sampler2D uBase;
out vec4 o;
void main() {
  vec2 p = where();
  // Bend the solver's straight runs: water never flows in eight directions only.
  vec2 warp = vec2(tFbm(p / 420.0, 3), tFbm(p / 420.0 + 37.0, 3)) * 46.0 + vec2(tNoise(p / 71.0).x, tNoise(p / 71.0 + 9.0).x) * 7.0;
  float h = cubic(uBase, (p + warp) / uSpan + 0.5 * vec2(textureSize(uBase, 0)));
  h = crown(h);
  vec4 plan = planAt(p), kind = texture(uKind, p / uSize.x + 0.5);
  h += (0.8 + 9.0 * smoothstep(60.0, 700.0, h)) * tFbm(p / 130.0, 4) * (1.0 - plan.y);
  o = vec4(lay(h, p, plan, kind, uSize.x / uSize.y), 0.0, 0.0, 0.0);
}
`;

/**
 * One step of weather. State: (height, water, silt, loose rock); pipes: outflow to −x, +x, −z, +z.
 * Everything in metres; the cell is 16 m and a "step" is whatever makes it stable: this is carving, not forecasting.
 */
const PIPES = /* glsl */ `
uniform sampler2D uState; uniform sampler2D uPipes;
out vec4 o;
float level(ivec2 c) { vec4 s = texelFetch(uState, clamp(c, ivec2(0), textureSize(uState, 0) - 1), 0); return s.x + s.y; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float here = level(c), water = texelFetch(uState, c, 0).y;
  vec4 drop = here - vec4(level(c - ivec2(1, 0)), level(c + ivec2(1, 0)), level(c - ivec2(0, 1)), level(c + ivec2(0, 1)));
  vec4 f = max(vec4(0.0), 0.92 * texelFetch(uPipes, c, 0) + 0.012 * drop);
  float sum = f.x + f.y + f.z + f.w;
  o = f * min(1.0, water / max(sum, 1e-6));
}
`;
const WEAR = /* glsl */ `
uniform sampler2D uState; uniform sampler2D uPipes; uniform sampler2D uPlan; uniform float uRain; uniform float uWear;
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), hi = textureSize(uState, 0) - 1;
  ivec2 l = max(c - ivec2(1, 0), ivec2(0)), r = min(c + ivec2(1, 0), hi), n = max(c - ivec2(0, 1), ivec2(0)), s = min(c + ivec2(0, 1), hi);
  vec4 me = texelFetch(uState, c, 0), out4 = texelFetch(uPipes, c, 0);
  vec4 L = texelFetch(uState, l, 0), R = texelFetch(uState, r, 0), N = texelFetch(uState, n, 0), S = texelFetch(uState, s, 0);
  vec4 fL = texelFetch(uPipes, l, 0), fR = texelFetch(uPipes, r, 0), fN = texelFetch(uPipes, n, 0), fS = texelFetch(uPipes, s, 0);
  float outSum = out4.x + out4.y + out4.z + out4.w;
  // Silt rides with the water that carries it: exact bookkeeping, nothing is lost to interpolation.
  float inW = fL.y + fR.x + fN.w + fS.z;
  float inS = fL.y * L.z / max(L.y, 1e-5) + fR.x * R.z / max(R.y, 1e-5) + fN.w * N.z / max(N.y, 1e-5) + fS.z * S.z / max(S.y, 1e-5);
  float silt = me.z * (1.0 - outSum / max(me.y, 1e-5)) + inS;
  float water = max(me.y - outSum + inW, 0.0);
  vec2 slope = vec2(R.x - L.x, S.x - N.x) / 32.0;
  float steep = length(slope), flow = 0.5 * (outSum + inW);
  vec2 p = where();
  vec4 plan = texture(uPlan, p / uSize.x + 0.5);
  float free = (1.0 - plan.y) * smoothstep(0.0, 80.0, plan.x);
  // Stream power again, at the scale of a gully: what the water can carry goes with how much there is and how steep it runs.
  float carry = uWear * pow(flow, 0.6) * min(steep + 0.02, 1.4);
  float cut = silt < carry ? min(0.18 * (carry - silt), 0.5) * mix(1.0, 1.9, step(0.05, me.w)) : -0.10 * (silt - carry);
  cut *= free;
  float h = me.x - cut;
  silt += cut;
  // Loose rock slides wherever it lies steeper than it can rest; bare rock breaks only where it is steeper still.
  float hard = 1.02 + 0.42 * tNoise(vec2(p.x + 0.35 * p.y, p.y) / 900.0 + 2.0).x + 0.2 * tNoise(p / 210.0).x;
  float move = 0.0, gain = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    vec4 q = texelFetch(uState, clamp(c + ivec2(i, j), ivec2(0), hi), 0);
    float dist = 16.0 * length(vec2(i, j)), dh = q.x - me.x;
    float loose = dh > 0.0 ? q.w : me.w;
    float rest = mix(hard, 0.66, smoothstep(0.3, 1.5, loose)) * dist;
    float m = sign(dh) * max(abs(dh) - rest, 0.0) * 0.055;
    move += m; gain += m;
  }
  h += move * free;
  float loose = max(0.0, me.w + gain * free - max(cut, 0.0)) * 0.999 + max(-cut, 0.0) * 0.3;
  water = water * 0.985 + uRain;
  if (plan.x <= 0.0) { silt = 0.0; water = 0.0; }
  o = vec4(h, water, max(silt, 0.0), loose);
}
`;

const COMPOSE = /* glsl */ `
uniform sampler2D uState; uniform sampler2D uCoarse; uniform sampler2D uPark; uniform ivec2 uParkAt;
out vec4 o;
float grid(vec2 q) { return cubic(uState, q); }
void main() {
  vec2 p = where();
  vec2 q = (p / uSize.x + 0.5) * vec2(textureSize(uState, 0));
  float h = grid(q);
  vec2 slope = vec2(grid(q + vec2(1.0, 0.0)) - grid(q - vec2(1.0, 0.0)), grid(q + vec2(0.0, 1.0)) - grid(q - vec2(0.0, 1.0))) / 32.0;
  float steep = length(slope);
  vec4 plan = planAt(p), kind = texture(uKind, p / uSize.x + 0.5);
  float wild = 1.0 - smoothstep(0.0, 0.3, plan.y);
  float rock = smoothstep(0.5, 1.0, steep) * wild;
  float rill = 5.0 * tRill(p, slope, 74.0) + 2.2 * tRill(p + 500.0, slope, 33.0);
  h += rill * smoothstep(0.35, 0.8, steep) * wild;
  // Beds: harder layers stand out as ledges a few metres high, tilted, never quite level.
  float bed = (h + 0.16 * p.x - 0.09 * p.y + 90.0 * tFbm(p / 610.0, 4)) / 43.0, fr = fract(bed), hard = tHash(ivec2(int(floor(bed)), 7));
  float ledge = (smoothstep(0.0, 0.35 + 0.5 * hard, fr) - fr) * 13.0 * hard;
  h += ledge * rock * smoothstep(0.0, 0.35, tFbm(p / 1900.0 + 5.0, 3));
  h += tFbm(p / 38.0, 3) * (0.3 + 7.0 * rock) * wild;
  h = lay(h, p, plan, kind, uSize.x / uSize.y);
  // Join the coarse square well before the edge.
  float far = smoothstep(14700.0, 16250.0, max(abs(p.x), abs(p.y)));
  if (far > 0.0) h = mix(h, tSpline(uCoarse, p, ${OUTER}).x, far);
  // Central Park has a drawing of its own, on these very texels.
  ivec2 k = ivec2(gl_FragCoord.xy) - uParkAt;
  if (all(greaterThanEqual(k, ivec2(0))) && all(lessThan(k, textureSize(uPark, 0)))) { vec4 q = texelFetch(uPark, k, 0); h = mix(h, q.r, q.g); }
  o = vec4(h, 0.0, 0.0, 1.0);
}
`;

const COARSE = /* glsl */ `
uniform sampler2D uBase;
out vec4 o;
void main() {
  vec2 p = where();
  vec2 warp = vec2(tFbm(p / 2600.0, 4), tFbm(p / 2600.0 + 37.0, 4)) * 300.0;
  float h = cubic(uBase, (p + warp) / uSpan + 0.5 * vec2(textureSize(uBase, 0)));
  h = crown(h);
  vec4 plan = planAt(p), kind = texture(uKind, p / uSize.x + 0.5);
  // The coarse solver only knows valleys half a kilometre wide: cut spurs into their sides, and gullies into those.
  float e = 200.0 / uSpan;
  vec2 q = (p + warp) / uSpan + 0.5 * vec2(textureSize(uBase, 0));
  vec2 slope = vec2(cubic(uBase, q + vec2(e, 0.0)) - cubic(uBase, q - vec2(e, 0.0)), cubic(uBase, q + vec2(0.0, e)) - cubic(uBase, q - vec2(0.0, e))) / 400.0;
  float wild = smoothstep(0.12, 0.5, length(slope)) * (1.0 - plan.y);
  h += wild * (110.0 * tRill(p, slope, 1250.0) + 55.0 * tRill(p + 3000.0, slope, 560.0));
  // Crests: the rills fade where the ground levels out, and round tops would be left. Break them into teeth.
  h += max(wild * smoothstep(250.0, 900.0, h), smoothstep(800.0, 1200.0, h)) * 170.0 * (0.35 - abs(tFbm(p / 1700.0 + 2.0, 5)) * 2.0);
  o = vec4(lay(h, p, plan, kind, uSize.x / uSize.y), 0.0, 0.0, 1.0);
}
`;
/** The coarse square's middle is the detailed one, averaged. */
const INSET = /* glsl */ `
uniform sampler2D uFine; uniform sampler2D uCoarse; uniform float uLod;
out vec4 o;
void main() {
  vec2 p = where();
  float c = texture(uCoarse, p / uSize.x + 0.5).r;
  if (max(abs(p.x), abs(p.y)) < ${INNER} * 0.5 - 64.0) c = textureLod(uFine, p / ${INNER} + 0.5, uLod).r;
  o = vec4(c, 0.0, 0.0, 1.0);
}
`;

const SLOPE = /* glsl */ `
uniform sampler2D uHeight;
out vec4 o;
float at(ivec2 c) { return texelFetch(uHeight, clamp(c, ivec2(0), textureSize(uHeight, 0) - 1), 0).r; }
// The spline's own derivative at a texel centre.
vec2 slopeAt(ivec2 c) {
  float a = at(c + ivec2(-1, -1)), b = at(c + ivec2(0, -1)), d = at(c + ivec2(1, -1));
  float e = at(c + ivec2(-1, 0)), f = at(c + ivec2(1, 0));
  float g = at(c + ivec2(-1, 1)), h = at(c + ivec2(0, 1)), i = at(c + ivec2(1, 1));
  return vec2(d - a + 6.0 * (f - e) + i - g, g - a + 6.0 * (h - b) + i - d) / (16.0 * uSize.x / float(textureSize(uHeight, 0).x));
}
void main() {
  // The detailed square's slopes are kept every 16 m, like the solver's own grid: the mean of the four 8 m ones.
  ivec2 c = ivec2(gl_FragCoord.xy);
  int k = textureSize(uHeight, 0).x / int(uSize.y);
  vec2 s = vec2(0.0);
  for (int j = 0; j < k; j++) for (int i = 0; i < k; i++) s += slopeAt(c * k + ivec2(i, j));
  s /= float(k * k);
  // Into bytes: see SLOPE_GLSL.
  vec2 grain = vec2(tHash(c), tHash(c + 7001)) - 0.5;
  o = vec4((s / (0.5 + abs(s)) * 127.0 + 128.0 + grain * step(1e-3, abs(s))) / 255.0, 0.0, 1.0);
}
`;

const COPY = /* glsl */ `
uniform sampler2D uHeight;
out vec4 o;
void main() { o = texelFetch(uHeight, ivec2(gl_FragCoord.xy), 0); }
`;

/** (forest, moisture from drainage, open sky, scree). */
const MASK = /* glsl */ `
uniform sampler2D uHeight; uniform sampler2D uFlow; uniform sampler2D uState; uniform float uLoose;
out vec4 o;
void main() {
  vec2 p = where(), uv = p / uSize.x + 0.5;
  float cell = uSize.x / uSize.y, lod0 = log2(float(textureSize(uHeight, 0).x) / uSize.y);
  float h = textureLod(uHeight, uv, lod0).r;
  vec2 e = vec2(cell / uSize.x, 0.0);
  vec2 slope = vec2(textureLod(uHeight, uv + e, lod0).r - textureLod(uHeight, uv - e, lod0).r, textureLod(uHeight, uv + e.yx, lod0).r - textureLod(uHeight, uv - e.yx, lod0).r) / (2.0 * cell);
  float steep = length(slope);
  // Open sky: the horizon in eight directions, each looked for at growing distance in ever coarser heights.
  float open = 0.0;
  float turn = 0.7 * tHash(ivec2(gl_FragCoord.xy));
  for (int k = 0; k < 8; k++) {
    float a = (float(k) + turn) * 0.7854;
    vec2 dir = vec2(cos(a), sin(a));
    float top = 0.0, dist = cell * 1.6;
    for (int s = 0; s < 7; s++) {
      top = max(top, (textureLod(uHeight, (p + dir * dist) / uSize.x + 0.5, lod0 + float(s) * 0.75).r - max(h, 0.0)) / dist);
      dist *= 1.95;
    }
    open += 1.0 - top / sqrt(1.0 + top * top);
  }
  open /= 8.0;
  vec4 plan = planAt(p), kind = texture(uKind, uv);
  // Further out the suburbs break up into towns, with farms and woods between them.
  float apart = smoothstep(5800.0, 8500.0, tOut(p));
  if (kind.x < 0.5) kind.x *= mix(1.0, smoothstep(-0.02, 0.10, tFbm(p / 2900.0 + 7.0, 4)), apart);
  float flow = (cubic(uFlow, p / uSpan + 0.5 * vec2(textureSize(uFlow, 0))) - 12.0) / 14.0;
  float loose = uLoose > 0.0 ? smoothstep(0.4, 3.0, texture(uState, uv).a) : 0.35 * smoothstep(0.5, 0.75, steep);
  // Woods: all over the hills but the highest tops, half the plain, and the gardens and streets of the suburbs.
  float patches = tFbm(p / 1700.0 + 3.0, 5), grain = tFbm(p / 230.0, 3), homes = kind.x < 0.5 ? 2.0 * kind.x : 0.0;
  float hill = smoothstep(0.05, 0.2, steep) + 0.8 * smoothstep(50.0, 150.0, h);
  float wood = smoothstep(0.42, 0.62, hill * 0.85 + patches * 1.15 + grain * 0.35 + 0.25 * flow + 0.12 - 0.5 * homes);
  wood = max(wood, homes * clamp(0.30 + 0.5 * grain + 0.5 * patches, 0.05, 0.6));
  float line = 1420.0 + 260.0 * patches + 190.0 * grain + 120.0 * flow;
  wood *= smoothstep(line + 60.0, line - 190.0, h) * smoothstep(1.35, 1.0, steep + 0.4 * grain);
  vec3 r = tRiver(p);
  flow = max(flow, smoothstep(24.0, 6.0, r.x) * smoothstep(-80.0, 0.0, plan.x)); // gravel bed and bars
  // A belt of trees along the river, broken here and there.
  wood = max(wood, smoothstep(90.0, 40.0, r.x + 90.0 * grain) * smoothstep(0.0, 0.16, grain + patches * 0.6) * 0.85 * step(h, 1300.0));
  wood *= smoothstep(6.0, 16.0, r.x) * smoothstep(14.0, 40.0, plan.x + 40.0 * grain) * (1.0 - smoothstep(0.02, 0.35, plan.y) * (1.0 - smoothstep(0.2, 0.5, homes))) * smoothstep(2.0, 5.0, h) * (1.0 - smoothstep(0.5, 0.6, kind.x));
  wood *= (1.0 - kind.z) * (1.0 - kind.w * smoothstep(170.0, 110.0, plan.x + 40.0 * grain));
  // The Palisades keep their woods, foot and brow; nobody builds on them.
  float pal = palisade(p, plan.x, plan.y).x * smoothstep(520.0, 380.0, plan.x);
  wood = max(wood, pal * (0.72 + 0.4 * grain) * smoothstep(1.5, 1.1, steep) * smoothstep(5.0, 16.0, plan.x));
  // Down on the plain the last one is the town map; up in the hills, loose stone.
  o = vec4(wood, clamp(flow, 0.0, 1.0), open, mix(kind.x * (1.0 - pal), loose, smoothstep(0.03, 0.10, plan.w)));
}
`;

/**
 * Compile without stopping the game: the driver works on its own thread (KHR_parallel_shader_compile) while frames go
 * by. A render target is bound meanwhile, because programs differ between the screen and an off-screen buffer.
 */
export async function compile(renderer: WebGLRenderer, materials: Material[], camera: Camera = new Camera()) {
  const scene = new Scene(), shape = new BufferGeometry(), linear = new WebGLRenderTarget(1, 1), was = renderer.getRenderTarget();
  shape.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
  for (const m of materials) scene.add(new Mesh(shape, m));
  renderer.setRenderTarget(linear);
  const done = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(was);
  await done;
  shape.dispose();
  linear.dispose();
}

export class Baker {
  private quad = new FullScreenQuad();
  private trash: { dispose(): void }[] = [];
  constructor(
    private renderer: WebGLRenderer,
    private breathe: () => Promise<void>,
    private fast?: () => boolean,
  ) {}

  private data(a: Float32Array | Uint8Array, n: number, format: PixelFormat, linear = false) {
    const t = new DataTexture(a, n, n, format, a instanceof Uint8Array ? UnsignedByteType : FloatType);
    t.minFilter = t.magFilter = linear ? LinearFilter : NearestFilter;
    t.needsUpdate = true;
    this.trash.push(t);
    return t;
  }
  private pass(body: string, uniforms: Record<string, IUniform>, chunks = "") {
    const m = new RawShaderMaterial({
      glslVersion: GLSL3, vertexShader: VERT, fragmentShader: HEAD + "uniform float uSpan;\n" + NOISE_GLSL + WHERE + chunks + body,
      uniforms: { uSize: { value: new Vector2() }, uSpan: { value: 1 }, ...uniforms }, depthTest: false, depthWrite: false, blending: NoBlending,
    });
    this.trash.push(m);
    return m;
  }
  /** Draw a pass, or just rows [y0, y1) of it. */
  private draw(m: RawShaderMaterial, to: WebGLRenderTarget, size: number, y0 = 0, y1 = to.height) {
    const r = this.renderer, was = r.getRenderTarget(), auto = r.autoClear;
    m.uniforms.uSize.value.set(size, to.width);
    to.scissorTest = true;
    to.scissor.set(0, y0, to.width, y1 - y0);
    r.autoClear = false;
    r.setRenderTarget(to);
    this.quad.material = m;
    this.quad.render(r);
    to.scissorTest = false;
    r.setRenderTarget(was);
    r.autoClear = auto;
  }
  private submitted=0;
  /** Bound the GPU queue during flight. Large allocations get their own
   * fence, small draws can share one. Always drain before CPU readback. */
  private async settle(readback=false,large=false) {
    if (!readback && (this.fast?.() || (!large && ++this.submitted%3!==0))) return this.breathe();
    const gl = this.renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const t0 = performance.now();
    do {
      await new Promise((r) => setTimeout(r, 0));
      await this.breathe();
    } while (sync && gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - t0 < 2000);
    if (sync) gl.deleteSync(sync);
  }
  private async strips(m: RawShaderMaterial, to: WebGLRenderTarget, size: number, count: number) {
    const step = Math.ceil(to.height / count);
    for (let y = 0; y < to.height; y += step) {
      this.draw(m, to, size, y, Math.min(to.height, y + step));
      await this.settle();
    }
  }
  private mips(t: WebGLRenderTarget) {
    const r = this.renderer, gl = r.getContext() as WebGL2RenderingContext;
    r.initTexture(t.texture);
    const h = (r.properties.get(t.texture) as { __webglTexture: WebGLTexture }).__webglTexture;
    r.state.bindTexture(gl.TEXTURE_2D, h);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  async run(land: Landscape, to: Baked, field: Field, steps: number): Promise<void> {
    const S = EARTH.innerSize, O = EARTH.outerSize;
    const base = { value: this.data(land.inner, INNER_N, RedFormat) }, flow = { value: this.data(land.innerFlow, INNER_N, RedFormat) };
    const far = { value: this.data(land.outer, OUTER_N, RedFormat) }, farFlow = { value: this.data(land.outerFlow, OUTER_N, RedFormat) };
    const plan = { value: this.data(land.planInner, PLAN_INNER_N, RGBAFormat, true) }, farPlan = { value: this.data(land.planOuter, PLAN_OUTER_N, RGBAFormat, true) };
    const kind = { value: this.data(land.kindInner, PLAN_INNER_N, RGBAFormat, true) }, farKind = { value: this.data(land.kindOuter, PLAN_OUTER_N, RGBAFormat, true) };
    const shore = { value: this.data(land.shore, SHORE_N, RedFormat, true) }, noShore = { value: this.data(new Float32Array(1), 1, RedFormat, true) };
    const park = this.data(land.park.ground, land.park.w, RGFormat);
    park.image.height = land.park.h;
    const near = { uPlan: plan, uKind: kind, uShore: shore }, wide = { uPlan: farPlan, uKind: farKind, uShore: noShore };
    const chunks = BASE_GLSL + RILL_GLSL + RIVER_GLSL + PLAN_GLSL + OUT_GLSL;
    const n = to.inner.width / 2;
    let a = target(n, RGBAFormat, FloatType, false), b = target(n, RGBAFormat, FloatType, false);
    let fa = target(n, RGBAFormat, FloatType, false), fb = target(n, RGBAFormat, FloatType, false);
    const rough = target(to.outerSlope.width, RedFormat, FloatType, false);
    this.trash.push(a, b, fa, fb, rough);
    const start = this.pass(START, { uBase: base, ...near, uSpan: { value: INNER_SPAN / INNER_N } }, chunks);
    const coarse = this.pass(COARSE, { uBase: far, ...wide, uSpan: { value: O / OUTER_N } }, chunks);
    const pipes = this.pass(PIPES, { uState: { value: null }, uPipes: { value: null } });
    const wear = this.pass(WEAR, { uState: { value: null }, uPipes: { value: null }, uPlan: plan, uRain: { value: 0.02 }, uWear: { value: 1 } });
    const compose = this.pass(COMPOSE, { uState: { value: null }, ...near, uCoarse: { value: rough.texture }, uPark: { value: park }, uParkAt: { value: new Vector2(land.park.x0, land.park.z0) } }, chunks + SPLINE_GLSL);
    const inset = this.pass(INSET, { uFine: { value: to.inner.texture }, uCoarse: { value: rough.texture }, uLod: { value: Math.log2((O / to.outer.width) / (S / to.inner.width)) } });
    const slope = this.pass(SLOPE, { uHeight: { value: null } }), copy = this.pass(COPY, { uHeight: { value: null } });
    const mask = this.pass(MASK, { uHeight: { value: null }, uFlow: flow, ...near, uState: { value: null }, uLoose: { value: 1 }, uSpan: { value: 1 } }, chunks);

    await compile(this.renderer, [start, coarse, pipes, wear, compose, inset, slope, copy, mask]);
    await this.settle();
    // Uploads (6–16 MB each) and allocations one at a time.
    for (const t of [base, flow, far, farFlow, plan, farPlan, kind, farKind, shore, noShore]) {
      this.renderer.initTexture(t.value);
      await this.settle(false,true);
    }
    for (const t of [a, b, fa, fb, rough, ...Object.values(to)]) {
      this.renderer.initRenderTarget(t);
      await this.settle(false,true);
    }
    this.draw(start, a, S);
    await this.settle();
    this.draw(coarse, rough, O);
    await this.settle();
    this.renderer.setRenderTarget(fa);
    this.renderer.clearColor();
    this.renderer.setRenderTarget(null);
    // Weather where there are hills: the rows south of Staten Island are flat coast and sea.
    const rows = Math.ceil(n * (0.5 + 11000 / S));
    let batch = 1, last = performance.now();
    this.draw(start, b, S);
    await this.settle();
    for (let i = 0; i < steps; ) {
      for (let k = 0; k < batch && i < steps; k++, i++) {
        pipes.uniforms.uState.value = a.texture;
        pipes.uniforms.uPipes.value = fa.texture;
        this.draw(pipes, fb, S, 0, rows);
        [fa, fb] = [fb, fa];
        wear.uniforms.uState.value = a.texture;
        wear.uniforms.uPipes.value = fa.texture;
        // Rain for most of it, then let the water run off and the scree come to rest.
        wear.uniforms.uRain.value = i < steps * 0.75 ? 0.02 : 0;
        this.draw(wear, b, S, 0, rows);
        [a, b] = [b, a];
      }
      await this.settle(false,true);
      const now = performance.now(), ms = now - last;
      last = now;
      batch = ms > 24 ? Math.max(1, batch - 1) : ms < 13 ? Math.min(6, batch + 1) : batch;
    }

    compose.uniforms.uState.value = a.texture;
    // In full precision first: slopes are differences, and half-metre steps on a peak would show in them.
    const sharp = target(to.inner.width, RedFormat, FloatType, false);
    this.renderer.initRenderTarget(sharp);
    this.trash.push(sharp);
    await this.settle();
    await this.strips(compose, sharp, S, 16);
    copy.uniforms.uHeight.value = sharp.texture;
    await this.strips(copy, to.inner, S, 4);
    this.mips(to.inner);
    await this.settle();
    this.draw(inset, to.outer, O);
    this.mips(to.outer);
    await this.settle();

    for (const [h, s, size] of [[sharp, to.innerSlope, S], [rough, to.outerSlope, O]] as const) {
      slope.uniforms.uHeight.value = h.texture;
      await this.strips(slope, s, size, 4);
      this.mips(s);
      await this.settle();
    }
    sharp.dispose();
    mask.uniforms.uState.value = a.texture;
    mask.uniforms.uHeight.value = to.inner.texture;
    mask.uniforms.uSpan.value = INNER_SPAN / INNER_N;
    await this.strips(mask, to.innerMask, S, 16);
    this.mips(to.innerMask);
    mask.uniforms.uHeight.value = to.outer.texture;
    mask.uniforms.uFlow = farFlow;
    Object.assign(mask.uniforms, wide);
    mask.uniforms.uLoose.value = 0;
    mask.uniforms.uSpan.value = O / OUTER_N;
    await this.strips(mask, to.outerMask, O, 8);
    this.mips(to.outerMask);
    await this.settle();

    field.innerN = to.inner.width;
    field.outerN = to.outer.width;
    field.forestN = to.innerMask.width;
    const inner = new Float32Array(field.innerN ** 2), outer = new Float32Array(field.outerN ** 2), forest = new Uint8Array(field.forestN ** 2);
    await this.read(to.inner, inner);
    await this.read(to.outer, outer);
    await this.readRed(to.innerMask, forest);
    field.inner = inner;
    field.outer = outer;
    field.forest = forest;
  }

  /** Heights back to the CPU through a pixel buffer: the copy happens on the GPU's time, we only collect. */
  private async read(t: WebGLRenderTarget, into: Float32Array) {
    const r = this.renderer, gl = r.getContext() as WebGL2RenderingContext, n = t.width, rows = 256;
    r.setRenderTarget(t);
    const red = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RED && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.FLOAT;
    r.setRenderTarget(null);
    const ch = red ? 1 : 4, buf = gl.createBuffer(), tmp = red ? null : new Float32Array(n * rows * 4);
    for (let y = 0; y < n; y += rows) {
      r.setRenderTarget(t);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, n * rows * ch * 4, gl.STREAM_READ);
      gl.readPixels(0, y, n, rows, red ? gl.RED : gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      r.setRenderTarget(null);
      await this.settle(true);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      if (tmp) {
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, tmp);
        for (let i = 0, o = y * n; i < tmp.length; i += 4) into[o++] = tmp[i];
      } else gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, into, y * n, n * rows);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    gl.deleteBuffer(buf);
  }
  private async readRed(t: WebGLRenderTarget, into: Uint8Array) {
    const r = this.renderer, gl = r.getContext() as WebGL2RenderingContext, n = t.width, rows = 256, tmp = new Uint8Array(n * rows * 4), buf = gl.createBuffer();
    for (let y = 0; y < n; y += rows) {
      r.setRenderTarget(t);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, tmp.length, gl.STREAM_READ);
      gl.readPixels(0, y, n, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      r.setRenderTarget(null);
      await this.settle(true);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, tmp);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      for (let i = 0, o = y * n; i < tmp.length; i += 4) into[o++] = tmp[i];
    }
    gl.deleteBuffer(buf);
  }

  dispose() {
    for (const t of this.trash) t.dispose();
    this.quad.dispose();
  }
}
