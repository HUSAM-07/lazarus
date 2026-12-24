import { ClampToEdgeWrapping, DataTexture, FloatType, LinearFilter, RedFormat, Vector4 } from "three";
import { EARTH, inland } from "../layout";
import { marsh } from "../terrain/place";
import type { HeightField } from "../types";

/**
 * The swell: the waves big enough to be real geometry, and to lift a floating
 * ship. Seven deep-water waves (ω = √(g·k)) running up the coast from the
 * south-south-east, off the open Atlantic, each a sharpened sine: e^(s·(cos θ − 1)) gives peaked
 * crests and flat troughs without Gerstner's sideways motion, so the height at
 * a point is one direct sum: the same in the shader and here. No iteration.
 *
 * Significant height ≈ 1.1 m in the open sea; inside the Narrows and in
 * Jamaica Bay the shelter map takes most of it away; the last 5 m of depth, the rest.
 */
const G = EARTH.g;
/** Wavelength (m), height above the mean (m), heading (degrees from north towards east), phase. */
const SWELL: readonly [number, number, number, number][] = [
  [212, 0.42, -24, 0.3],
  [171, 0.38, -11, 2.1],
  [118, 0.27, -34, 4.4],
  [83, 0.2, 0, 1.2],
  [54, 0.13, -17, 5.6],
  [35, 0.085, 14, 3.3],
  [22, 0.05, -46, 0.9],
];
export const SWELL_COUNT = SWELL.length;
/** How peaked the crests are, and the mean of e^(s·(cos θ − 1)), so the sea stays at y = 0. */
const SHARP = 0.9;
const MEAN = 0.4932;

/** Per wave: k·direction (x, z), ω, phase; and the height. */
const waveK = SWELL.map(([l, , deg, phase]) => {
  const k = (2 * Math.PI) / l, a = (deg * Math.PI) / 180;
  return new Vector4(Math.sin(a) * k, -Math.cos(a) * k, Math.sqrt(G * k), phase);
});
const waveA = SWELL.map(([, a]) => a);

/** Exposure to the open sea, 0..1, over the inner square: 256 m a texel. */
const N = 128;
const shelter = new Float32Array(N * N).fill(1);
export const shelterTexture = new DataTexture(shelter, N, N, RedFormat, FloatType);
shelterTexture.minFilter = shelterTexture.magFilter = LinearFilter;
shelterTexture.wrapS = shelterTexture.wrapT = ClampToEdgeWrapping;

let field: HeightField | null = null;

/** March from every sea texel towards where the swell comes from, in 5 directions: the share that is clear for 9 km. */
export async function bakeShelter(height: HeightField, breathe: () => Promise<void>) {
  field = height;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N - 0.5) * EARTH.innerSize, z = ((j + 0.5) / N - 0.5) * EARTH.innerSize;
      let open = 0;
      if (inland(x, z) < 350)
        for (let d = -2; d <= 2; d++) {
          const a = -0.31 + d * 0.42, dx = -Math.sin(a), dz = Math.cos(a);
          let clear = 1;
          for (let s = 500; s < 9000 && clear > 0; s *= 1.45) clear = Math.min(clear, Math.max(0, 1 - Math.max(0, inland(x + dx * s, z + dz * s)) / 200));
          open += clear * (d === 0 ? 0.32 : 0.17);
        }
      shelter[j * N + i] = 0.12 + 0.88 * open * (1 - 0.9 * marsh(x, z));
    }
    await breathe();
  }
  shelterTexture.needsUpdate = true;
}

function exposure(x: number, z: number) {
  const u = Math.max(0, Math.min(N - 1.001, (x / EARTH.innerSize + 0.5) * N - 0.5)), v = Math.max(0, Math.min(N - 1.001, (z / EARTH.innerSize + 0.5) * N - 0.5));
  const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, o = j * N + i;
  return (shelter[o] * (1 - f) + shelter[o + 1] * f) * (1 - g) + (shelter[o + N] * (1 - f) + shelter[o + N + 1] * f) * g;
}

/** Height of the sea surface (m, about y = 0) at a point: what the shader draws. About 0.3 µs. */
export function waveHeight(x: number, z: number, time: number): number {
  const depth = field ? Math.max(0, Math.min(1, -field.heightAt(x, z) / 5)) : 1;
  if (depth === 0) return 0;
  let h = 0;
  for (let i = 0; i < SWELL_COUNT; i++) {
    const w = waveK[i];
    h += waveA[i] * (Math.exp(SHARP * (Math.cos(w.x * x + w.y * z - w.z * time + w.w) - 1)) - MEAN);
  }
  return h * exposure(x, z) * depth * depth * (3 - 2 * depth);
}

export const swellUniforms = {
  wK: { value: waveK },
  wA: { value: waveA },
  wShelter: { value: shelterTexture },
};

/** `swell(xz, t, lod, slope)`: height, and its gradient; `lod.x` = widest wave spacing the mesh or pixel can hold. */
export const SWELL_GLSL = /* glsl */ `
uniform vec4 wK[${SWELL_COUNT}];
uniform float wA[${SWELL_COUNT}];
uniform sampler2D wShelter;
float shelterAt(vec2 p) { return texture2D(wShelter, p / ${EARTH.innerSize.toFixed(1)} + 0.5).r; }
float swellHeight(vec2 p, float t, float spacing) {
  float h = 0.0;
  for (int i = 0; i < ${SWELL_COUNT}; i++) {
    vec4 w = wK[i];
    // Gone before the mesh is too coarse to hold it (under 5 vertices a wavelength).
    float keep = 1.0 - smoothstep(0.7, 1.25, length(w.xy) * spacing);
    if (keep > 0.0) h += keep * wA[i] * (exp(${SHARP} * (cos(dot(w.xy, p) - w.z * t + w.w) - 1.0)) - ${MEAN});
  }
  return h;
}
// Slope of the swell in this pixel; what the pixel can't resolve goes to variance instead (px, py: its footprint).
vec2 swellSlope(vec2 p, float t, vec2 px, vec2 py, float amp, inout float variance) {
  vec2 s = vec2(0.0);
  for (int i = 0; i < ${SWELL_COUNT}; i++) {
    vec4 w = wK[i];
    float a = dot(w.xy, p) - w.z * t + w.w;
    float f = abs(dot(w.xy, px)) + abs(dot(w.xy, py));
    float keep = exp(-0.35 * f * f);
    float e = ${SHARP} * wA[i] * amp;
    s -= w.xy * (e * keep * sin(a) * exp(${SHARP} * (cos(a) - 1.0)));
    variance += dot(w.xy, w.xy) * e * e * 0.121 * (1.0 - keep * keep);
  }
  return s;
}
`;
