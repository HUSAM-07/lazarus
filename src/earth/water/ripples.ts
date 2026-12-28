import { HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping, UnsignedByteType, Vector4, WebGLRenderTarget, type WebGLRenderer } from "three";
import { mulberry32 } from "../../engine/noise";
import { EARTH } from "../layout";
import { compiled } from "../light/gpu";
import { drawTo, texturePass } from "./gpu";

/**
 * Everything smaller than the swell: three square tiles of sea, drawn anew
 * each frame as plain sums of 36 waves whose wavelengths divide the tile, each
 * running at its true speed (ω = √(g·k + surface tension)). A texel holds the
 * slope, the SQUARED slope and the height; the mipmaps then average both, and
 * E[s²] − E[s]² is exactly the roughness that distance hides (LEAN mapping):
 * waves turn into gloss, never into shimmer, and the glitter keeps its size.
 *
 * Slope variance follows Cox & Munk (1954) for a 6 m/s breeze: 0.003 + 0.00512·U
 * ≈ 0.034, shared out between the tiles.
 */
export interface Tile {
  /** Tile edge (m), its turn against the world axes (rad), slope variance it carries. */
  size: number;
  turn: number;
  variance: number;
  target: WebGLRenderTarget;
}
const WAVES = 36;
/** size, longest and shortest wave (m), turn, variance, spread of headings (rad). */
const SPEC: readonly [number, number, number, number, number, number][] = [
  [173, 19, 2.6, 0.35, 0.0075, 0.75],
  [31, 3.9, 0.5, 1.21, 0.0095, 0.95],
  [4.7, 0.62, 0.07, 2.32, 0.0085, 1.3],
];
/** The wind blows towards the north-east-by-north: on to the coast. */
export const WIND = { x: 0.5, z: -0.866 } as const;

const FRAG = /* glsl */ `
#define TAU 6.28318530718
uniform vec4 uW[${WAVES}]; // whole waves per tile (x, z), slope, ω
uniform float uP[${WAVES}];
uniform float uT;
uniform float uInvH;
out vec4 outColor;
void main() {
  vec2 s = vec2(0.0);
  float h = 0.0;
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = uW[i];
    float a = TAU * dot(w.xy, vUv) - w.w * uT + uP[i];
    // Peaked crests again (see waves.ts), here with s = 1.2.
    float e = exp(1.2 * (cos(a) - 1.0));
    float k = length(w.xy);
    s -= (w.xy / k) * (w.z * 1.2 * sin(a) * e);
    h += w.z / k * (e - 0.4198);
  }
  outColor = vec4(s, dot(s, s), h * uInvH);
}`;

export function createRipples(renderer: WebGLRenderer, size: number, anisotropy: number) {
  const rand = mulberry32(EARTH.seed + 11);
  const passes = SPEC.map(([edge, long, short, turn, variance, spread]) => {
    const w: Vector4[] = [], p: number[] = [];
    let slopes = 0, heights = 0;
    for (let i = 0; i < WAVES; i++) {
      // Even steps in log wavelength, jittered; headings bunch round the wind (sum of two randoms).
      const lambda = long * (short / long) ** ((i + rand()) / WAVES);
      const a = Math.atan2(WIND.z, WIND.x) + turn + (rand() + rand() - 1) * spread;
      const n = edge / lambda;
      const x = Math.round(Math.cos(a) * n), z = Math.round(Math.sin(a) * n) || 1;
      const k = (2 * Math.PI * Math.hypot(x, z)) / edge;
      const slope = 0.6 + 0.8 * rand();
      w.push(new Vector4(x, z, slope, Math.sqrt(EARTH.g * k + 7.4e-5 * k * k * k)));
      p.push(rand() * 2 * Math.PI);
      slopes += slope * slope;
      heights += (slope / Math.hypot(x, z)) ** 2;
    }
    // Mean square of 1.2·sin a·e^(1.2(cos a − 1)) is 0.125; of the height term, 0.100.
    const scale = Math.sqrt(variance / (slopes * 0.125));
    for (const v of w) v.z *= scale;
    const target = new WebGLRenderTarget(size, size, {
      type: HalfFloatType, format: RGBAFormat, colorSpace: NoColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
      minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy,
    });
    const material = texturePass(FRAG, { uW: { value: w }, uP: { value: p }, uT: { value: 0 }, uInvH: { value: 1 / (scale * Math.sqrt(heights * 0.100)) } });
    return { tile: { size: edge, turn, variance, target } as Tile, material };
  });
  return {
    warm: (breathe: () => Promise<void>) => compiled(renderer, breathe, passes.map(p => p.material)),
    tiles: passes.map((p) => p.tile),
    update(time: number) {
      for (const p of passes) {
        p.material.uniforms.uT.value = time;
        drawTo(renderer, p.tile.target, p.material);
      }
    },
    dispose() {
      for (const p of passes) p.tile.target.dispose(), p.material.dispose();
    },
  };
}

/** Tileable noise, baked once: R and G smooth fields, B foam lace, A fine grain. */
export async function bakeNoise(renderer: WebGLRenderer, breathe: () => Promise<void>, size = 512) {
  const target = new WebGLRenderTarget(size, size, {
    type: UnsignedByteType, format: RGBAFormat, colorSpace: NoColorSpace, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
    minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy: 4,
  });
  const material = texturePass(/* glsl */ `
out vec4 outColor;
vec3 hash(vec2 p, float n, float seed) {
  p = mod(p, n);
  uvec3 v = uvec3(uint(p.x), uint(p.y), uint(seed)) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v >> 8u) / 16777216.0;
}
float value(vec2 p, float n, float seed) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i, n, seed).x, hash(i + vec2(1, 0), n, seed).x, f.x), mix(hash(i + vec2(0, 1), n, seed).x, hash(i + 1.0, n, seed).x, f.x), f.y);
}
float fbm(float n, float seed, int octaves) {
  float s = 0.0, a = 0.5, t = 0.0;
  for (int i = 0; i < octaves; i++) { s += a * value(vUv * n + 0.5, n, seed + float(i)); t += a; n *= 2.0; a *= 0.55; }
  return s / t;
}
// Distance to the nearest cell wall: foam is lace round bubbles of clear water.
float wall(vec2 p, float n, float seed) {
  vec2 i = floor(p); float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(x, y); float d = length(c + hash(c, n, seed).xy - p);
    if (d < a) { b = a; a = d; } else b = min(b, d);
  }
  return b - a;
}
void main() {
  vec2 q = vUv + 0.02 * vec2(fbm(8.0, 40.0, 3) - 0.5, fbm(8.0, 50.0, 3) - 0.5);
  float lace = max(1.0 - 3.2 * wall(q * 14.0, 14.0, 3.0), 0.75 * (1.0 - 3.0 * wall(q * 37.0, 37.0, 5.0)));
  float contrast = 1.7;
  outColor = clamp(vec4(
    (fbm(4.0, 60.0, 6) - 0.5) * contrast + 0.5,
    (fbm(5.0, 70.0, 6) - 0.5) * contrast + 0.5,
    clamp(lace, 0.0, 1.0) * 0.8 + 0.2 * fbm(64.0, 9.0, 2),
    fbm(48.0, 80.0, 3)), 0.0, 1.0);
}`, {});
  await compiled(renderer, breathe, [material]);
  drawTo(renderer, target, material);
  material.dispose();
  return target;
}
