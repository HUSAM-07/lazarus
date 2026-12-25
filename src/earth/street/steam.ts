import { CustomBlending, DataTexture, LinearFilter, LinearMipmapLinearFilter, OneFactor, OneMinusSrcAlphaFactor, RedFormat, RepeatWrapping, ShaderMaterial } from "three";
import { mulberry32 } from "../../engine/noise";
import { CITY_VERTEX } from "../city/glsl";
import { EARTH_LIGHT_GLSL, earthUniforms } from "../light";
import { Crowd, PAINT_GLSL, Shape } from "./mesh";
import { ITEM, Scatter } from "./scatter";

const puffs = (n: number) => {
  const s = new Shape();
  for (let i = 0; i < n; i++) s.quad([-1, -1, i / n], [1, -1, i / n], [1, 1, i / n], [-1, 1, i / n]);
  return s;
};

/** Use the street's existing steam shader, uniforms and noise texture for leaking radiators. */
export function engineSteam(street: Scatter, low: boolean) {
  return new Crowd(puffs(5).geometry(), street.meshes[0].material as ShaderMaterial, low ? 4 : 8, ITEM, "radiator-steam", 8);
}

/** Steam from stacks and manholes: soft puffs that rise, spread, lean with the wind and thin out. */
export async function createSteam(spots: readonly { x: number; y: number; z: number; force: number }[], share: number, breathe: () => Promise<void>): Promise<Scatter> {
  const material = new ShaderMaterial({
    uniforms: { ...earthUniforms, tPuff: { value: billows() } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  const out = new Scatter([{ name: "steam", levels: [{ shape: puffs(9), to: 90, most: 8 }, { shape: puffs(5), to: 420, most: 40 }] }], material, share);
  for (const s of spots) out.add(0, s.x, s.y, s.z, 0, Math.abs(s.x * 0.37 + s.z * 0.11) % 1, s.force);
  await out.build(breathe);
  for (const m of out.meshes) m.renderOrder = 8;
  return out;
}

/** Value noise, 16 units across and tiled, 8 texels to a unit: one read a pixel instead of four hashes. */
function billows(): DataTexture {
  const n = 128, rand = mulberry32(5), at = Float32Array.from({ length: 256 }, rand), d = new Uint8Array(n * n), ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = x >> 3, j = y >> 3, u = ease((x & 7) / 8), v = ease((y & 7) / 8), a = (p: number, q: number) => at[((j + q) & 15) * 16 + ((i + p) & 15)];
    d[y * n + x] = 255 * ((a(0, 0) * (1 - u) + a(1, 0) * u) * (1 - v) + (a(0, 1) * (1 - u) + a(1, 1) * u) * v);
  }
  const t = new DataTexture(d, n, n, RedFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const VERTEX = /* glsl */ `
${CITY_VERTEX}
${PAINT_GLSL}
${EARTH_LIGHT_GLSL}
attribute vec4 aPos;
attribute vec4 aSet; // phase, force
varying vec2 vUv;
varying vec4 vPuff; // age, turn, force, thickness
// Lit at the corners of each puff: per pixel this cost 2.4 ms where a few overlap.
varying vec3 vCol;
void main() {
  float id = position.z, life = mix(2.6, 5.5, aSet.y), t = eTime / life + id + aSet.x, age = fract(t), seed = fract(sin(floor(t) * 12.99 + id * 78.2) * 43758.5);
  float r = mix(0.22, 1.9, sqrt(age)) * mix(0.55, 1.0, aSet.y), up = (1.0 - exp(-age * 2.2)) * mix(2.4, 7.0, aSet.y);
  vec3 c = aPos.xyz + vec3(age * age * 2.6 + sin(seed * 40.0 + age * 5.0) * 0.35 * age, up, age * age * 1.1 + cos(seed * 70.0 + age * 4.0) * 0.35 * age);
  vec3 to = normalize(cameraPosition - c), side = normalize(vec3(to.z, 0.0, -to.x)), over = cross(to, side);
  vec3 wp = c + (side * position.x + over * position.y) * r;
  vUv = position.xy;
  // Close to the eye it would fill the screen: fade it.
  vPuff = vec4(age, seed * 6.2832, aSet.y, smoothstep(0.0, 0.12, age) * pow(1.0 - age, 1.5) * smoothstep(1.0, 6.0, distance(cameraPosition, c)));
  // Droplets throw light forwards: bright against the sun, soft grey away from it.
  float hg = 0.35 + 1.5 * pow(max(dot(-to, eSunDir), 0.0), 6.0);
  vCol = eAerial((eSunAt(wp.y) * eSun(c) * hg + eAmbient(vec3(0.0, 1.0, 0.0)) * 0.95) * 0.3183, wp);
  gl_Position = cityClip(wp);
  if (vPuff.w < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
const FRAGMENT = /* glsl */ `
uniform sampler2D tPuff;
varying vec2 vUv;
varying vec4 vPuff;
varying vec3 vCol;
void main() {
  float c = cos(vPuff.y), s = sin(vPuff.y), r = length(vUv);
  float n = texture2D(tPuff, (mat2(c, -s, s, c) * vUv * 3.1 + vPuff.y * 9.0 + vPuff.x) / 16.0).r;
  float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9) * smoothstep(1.0, 0.72, r) * vPuff.w * mix(0.32, 0.55, vPuff.z);
  gl_FragColor = vec4(vCol * (0.75 + 0.4 * n) * a, a);
}
`;
