import {
  ClampToEdgeWrapping, FloatType, HalfFloatType, LinearFilter, NearestFilter, RGBAFormat, Vector3, WebGL3DRenderTarget, WebGLRenderTarget, type WebGLRenderer,
} from "three";
import { EARTH } from "../layout";
import { compiled, nextFrame, offscreen, pass, passMaterial } from "./gpu";

/**
 * The air, after Hillaire 2020 ("A Scalable and Production Ready Sky and
 * Atmosphere Rendering Technique"): Rayleigh + Mie + ozone with infinite
 * bounces from a small multiple-scattering table.
 *
 * Our sun never moves, and the planet always bends away from directly under
 * the camera (eBend), so the light of the sky depends on just three numbers:
 * camera height, elevation, and azimuth from the sun. That fits a 3D texture
 * baked ONCE: at run time the sky is one fetch, at any height, with nothing
 * to refresh. The haze in front of things adds a fourth (distance), so that
 * table is for the current height only: one tiny draw when you climb or sink.
 *
 * The planet here is the art-scaled one the horizon bends by (1,400 km), so
 * the baked horizon and the drawn one are the same line. All in km.
 */
const RG = EARTH.curveRadius / 1000;
const RT = RG + 100;
/** Sunlight above the air, in shading units: leaves ~(4.4, 2.7, 1.2) at the ground, so sunlit white ≈ 1. */
const SUN_SPACE = new Vector3(8.0, 7.7, 7.8);
/**
 * The sun's light comes through twice the air it should: the colour of a sun 9° up, with the shorter shadows of one at 18°.
 * The sky keeps nearer the truth (1.4×) and stays blue: warm light and cool shade, the look of the last good hour.
 */
const SUN_PATH = 2, SKY_PATH = 1.4;
/** What the sky is lit by: the same sun, less the brightness that makes up for the longer path. */
const SKY_SUN = new Vector3(6.2, 6.2, 6.5);
const RAYLEIGH = [5.802e-3, 13.558e-3, 33.1e-3];
/** Haze: 2.6× a clear day, and warm (it absorbs blue): the golden hour has dust in it. */
const MIE_S = [11.2e-3, 10.0e-3, 8.0e-3];
const MIE_A = [0.8e-3, 1.1e-3, 2.2e-3];
const OZONE = [0.65e-3, 1.881e-3, 0.085e-3];
const H_R = 8, H_M = 1.2, G_MIE = 0.78;
/** A camera's eye sees the sky brighter than the numbers say (~1.4×): an art knob. */
const SKY_GAIN = 1.4;

export const SKY_SIZE = { az: 96, el: 192, h: 32 } as const;
export const SKY_TOP = 34;
export const AIR_SIZE = { az: 24, el: 48, d: 32 } as const;
export const AIR_FAR = 420;

const v3 = (a: readonly number[]) => `vec3(${a.map((x) => x.toFixed(8)).join(", ")})`;
const f = (x: number) => x.toFixed(6);

const AIR_GLSL = /* glsl */ `
const float RG = ${f(RG)}, RT = ${f(RT)};
const vec3 SUN = ${v3([EARTH.sun.x, EARTH.sun.y, EARTH.sun.z])};
const vec3 SUN_E = ${v3([SKY_SUN.x, SKY_SUN.y, SKY_SUN.z])};
const float PI_ = 3.14159265;
void air(float h, out vec3 sR, out vec3 sM, out vec3 ext) {
  h = max(h, 0.0);
  sR = ${v3(RAYLEIGH)} * exp(-h / ${f(H_R)});
  float m = exp(-h / ${f(H_M)});
  sM = ${v3(MIE_S)} * m;
  ext = sR + sM + ${v3(MIE_A)} * m + ${v3(OZONE)} * max(0.0, 1.0 - abs(h - 25.0) / 15.0);
}
// Height and distances from h·(2R+h), not r² − R²: 32-bit floats lose metres otherwise.
float toTop(float h, float mu) { float b = (RG + h) * mu; return -b + sqrt(max(b * b + (RT - RG - h) * (RT + RG + h), 0.0)); }
float toGround(float h, float mu) { float b = (RG + h) * mu, q = b * b - h * (2.0 * RG + h); return mu < 0.0 && q > 0.0 ? -b - sqrt(q) : -1.0; }
float heightAlong(float h, float mu, float t) { float r = RG + h; float d = h * (2.0 * RG + h) + t * t + 2.0 * r * mu * t; return d / (sqrt(max(RG * RG + d, 1.0)) + RG); }
vec2 transUv(float h, float mu) {
  float H = sqrt((RT - RG) * (RT + RG)), rho = sqrt(max(h * (2.0 * RG + h), 0.0));
  float d = toTop(h, mu), a = RT - RG - h, b = rho + H;
  return vec2((0.5 + 255.0 * clamp((d - a) / (b - a), 0.0, 1.0)) / 256.0, (0.5 + 63.0 * rho / H) / 64.0);
}
`;

const LIT_GLSL = /* glsl */ `
uniform sampler2D tTrans;
uniform sampler2D tMulti;
vec3 sunAt(float h, float mu) {
  float hor = -sqrt(max(h * (2.0 * RG + h), 0.0)) / (RG + h);
  return pow(texture2D(tTrans, transUv(h, mu)).rgb, vec3(${f(SKY_PATH)})) * smoothstep(-0.005, 0.005, mu - hor);
}
vec3 multiAt(float h, float mu) { return texture2D(tMulti, vec2(0.5 + 31.0 * (mu * 0.5 + 0.5), 0.5 + 31.0 * clamp(h / (RT - RG), 0.0, 1.0)) / 32.0).rgb; }
// Add one step of air at distance t (length dt) to the light L gathered so far, dimmed by T.
void airStep(float h0, vec3 dir, float t, float dt, vec2 phase, inout vec3 L, inout vec3 T) {
  float h = max(heightAlong(h0, dir.y, t), 0.0);
  vec3 up = (vec3(0.0, RG + h0, 0.0) + dir * t) / (RG + h);
  vec3 sR, sM, ext;
  air(h, sR, sM, ext);
  float mu = dot(up, SUN);
  // Light that dust throws forward has come the long way through more of it: gold round the sun and along the horizon under it.
  vec3 S = sunAt(h, mu) * (sR * phase.x + sM * phase.y * vec3(1.18, 0.92, 0.6)) + multiAt(h, mu) * (sR + sM);
  vec3 Ts = exp(-ext * dt);
  L += T * (S - S * Ts) / max(ext, vec3(1e-9));
  T *= Ts;
}
vec2 phases(float c) {
  const float g = ${f(G_MIE)};
  float r = 3.0 / (16.0 * PI_) * (1.0 + c * c);
  float m = 3.0 / (8.0 * PI_) * ((1.0 - g * g) * (1.0 + c * c)) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * c, 1e-4), 1.5));
  return vec2(r, m);
}
// Direction for (azimuth, elevation) table coordinates in 0..1; el < 0: below the horizon.
vec3 skyDir(float u, float q, bool above, float h) {
  float yh = -sqrt(max(h * (2.0 * RG + h), 0.0)) / (RG + h);
  float y = above ? yh + q * q * (1.0 - yh) : yh - q * q * (1.0 + yh);
  float c = 1.0 - 2.0 * u * u, s = sqrt(max(1.0 - c * c, 0.0)), r = sqrt(max(1.0 - y * y, 0.0));
  vec2 a = normalize(SUN.xz);
  return vec3(r * (a.x * c - a.y * s), y, r * (a.y * c + a.x * s));
}
`;

const TRANS_FRAG = /* glsl */ `${AIR_GLSL}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / vec2(255.0, 63.0);
  float H = sqrt((RT - RG) * (RT + RG)), rho = H * uv.y, r = sqrt(rho * rho + RG * RG);
  float h = rho * rho / (r + RG), a = RT - r, d = a + uv.x * (rho + H - a);
  float mu = d <= 0.0 ? 1.0 : clamp((H * H - rho * rho - d * d) / (2.0 * r * d), -1.0, 1.0);
  vec3 tau = vec3(0.0), sR, sM, ext;
  const int N = 64;
  for (int i = 0; i < N; i++) {
    air(heightAlong(h, mu, d * (float(i) + 0.5) / float(N)), sR, sM, ext);
    tau += ext * d / float(N);
  }
  gl_FragColor = vec4(exp(-tau), 1.0);
}`;

const MULTI_FRAG = /* glsl */ `${AIR_GLSL}
uniform sampler2D tTrans;
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / 31.0;
  float muS = uv.x * 2.0 - 1.0, h = max(uv.y * (RT - RG), 0.002);
  vec3 sun = vec3(sqrt(max(1.0 - muS * muS, 0.0)), muS, 0.0), L2 = vec3(0.0), F = vec3(0.0);
  for (int k = 0; k < 64; k++) {
    float z = 1.0 - (2.0 * float(k) + 1.0) / 64.0, a = 2.39996323 * float(k), s = sqrt(1.0 - z * z);
    vec3 dir = vec3(s * cos(a), z, s * sin(a));
    float tg = toGround(h, dir.y), tm = tg > 0.0 ? tg : toTop(h, dir.y);
    vec3 T = vec3(1.0);
    for (int i = 0; i < 24; i++) {
      float x0 = float(i) / 24.0, x1 = float(i + 1) / 24.0, t = tm * (x0 * x0 + x1 * x1) * 0.5, dt = tm * (x1 * x1 - x0 * x0);
      float hh = max(heightAlong(h, dir.y, t), 0.0), mu = dot((vec3(0.0, RG + h, 0.0) + dir * t) / (RG + hh), sun);
      float hor = -sqrt(hh * (2.0 * RG + hh)) / (RG + hh);
      vec3 sR, sM, ext;
      air(hh, sR, sM, ext);
      vec3 Ts = exp(-ext * dt), S = sR + sM, Tsun = pow(texture2D(tTrans, transUv(hh, mu)).rgb, vec3(${f(SKY_PATH)})) * smoothstep(-0.005, 0.005, mu - hor);
      vec3 w = T * (1.0 - Ts) / max(ext, vec3(1e-9));
      L2 += w * S * Tsun / (4.0 * PI_);
      F += w * S;
      T *= Ts;
    }
    if (tg > 0.0) {
      float mu = dot(normalize(vec3(0.0, RG + h, 0.0) + dir * tg), sun);
      L2 += T * pow(texture2D(tTrans, transUv(0.0, mu)).rgb, vec3(${f(SKY_PATH)})) * max(mu, 0.0) * 0.12 / PI_;
    }
  }
  L2 /= 64.0;
  F /= 64.0;
  gl_FragColor = vec4(L2 / (1.0 - F), 1.0);
}`;

const SKY_FRAG = /* glsl */ `${AIR_GLSL}${LIT_GLSL}
uniform float uH;
void main() {
  const float half_ = ${f(SKY_SIZE.el / 2)};
  vec2 p = gl_FragCoord.xy - 0.5;
  bool above = p.y >= half_;
  float q = above ? (p.y - half_) / (half_ - 1.0) : (half_ - 1.0 - p.y) / (half_ - 1.0);
  vec3 dir = skyDir(p.x / ${f(SKY_SIZE.az - 1)}, q, above, uH);
  // On the horizon itself rounding decides whether the ray hits: say so instead.
  float tg = above ? -1.0 : (q == 0.0 ? sqrt(uH * (2.0 * RG + uH)) : toGround(uH, dir.y));
  float tm = tg > 0.0 ? tg : toTop(uH, dir.y);
  vec3 L = vec3(0.0), T = vec3(1.0);
  vec2 ph = phases(dot(dir, SUN));
  const int N = 96;
  for (int i = 0; i < N; i++) {
    float x0 = float(i) / float(N), x1 = float(i + 1) / float(N);
    airStep(uH, dir, tm * (x0 * x0 + x1 * x1) * 0.5, tm * (x1 * x1 - x0 * x0), ph, L, T);
  }
  if (tg > 0.0) {
    // What's down there where nothing is drawn: open sea (a dark blue body and a little of the sky's shine).
    vec3 n = normalize(vec3(0.0, RG + uH, 0.0) + dir * tg);
    float mu = dot(n, SUN), fr = 0.02 + 0.6 * pow(1.0 - clamp(-dot(n, dir), 0.0, 1.0), 5.0);
    vec3 sky = multiAt(0.0, mu) + vec3(0.012, 0.016, 0.022);
    L += T * (vec3(0.010, 0.026, 0.040) * (sunAt(0.0, mu) * mu + 0.25) / PI_ * 2.0 + fr * sky);
  }
  gl_FragColor = vec4(L * SUN_E * ${f(SKY_GAIN)}, 1.0);
}`;

const HAZE_FRAG = /* glsl */ `${AIR_GLSL}${LIT_GLSL}
uniform float uH;
uniform highp sampler3D tSky;
void main() {
  const float A = ${f(AIR_SIZE.az)}, half_ = ${f(AIR_SIZE.el / 2)};
  vec2 p = gl_FragCoord.xy - 0.5;
  float k = floor((p.x + 0.5) / A);
  p.x -= k * A;
  bool above = p.y >= half_;
  float q = above ? (p.y - half_) / (half_ - 1.0) : (half_ - 1.0 - p.y) / (half_ - 1.0);
  float u = p.x / (A - 1.0);
  vec3 dir = skyDir(u, q, above, uH);
  float s = k / ${f(AIR_SIZE.d - 1)}, d = ${f(AIR_FAR)} * s * s;
  vec3 L = vec3(0.0), T = vec3(1.0);
  vec2 ph = phases(dot(dir, SUN));
  int n = int(4.0 + k * 0.7);
  float dt = d / float(n);
  // No stop at the ground: the air goes on at sea-level density, so the table stays smooth where a ray lands between two distances.
  for (int i = 0; i < n; i++) airStep(uH, dir, dt * (float(i) + 0.5), dt, ph, L, T);
  // Near air a third clearer than it should be: the layers stay crisp, and the far ones still meet the sky.
  L *= SUN_E * ${f(SKY_GAIN)} * mix(0.62, 1.0, smoothstep(0.0, 90.0, d));
  // From high up, let the last stretch before the horizon melt into the limb: no hard line between sea and sky.
  float dh = sqrt(uH * (2.0 * RG + uH)), hp = heightAlong(uH, dir.y, d);
  float melt = smoothstep(0.62, 1.0, d / max(dh, 1.0)) * smoothstep(1.0, 9.0, uH) * (1.0 - smoothstep(0.8, 3.0, hp));
  if (melt > 0.0) {
    vec3 limb = textureLod(tSky, vec3((0.5 + u * ${f(SKY_SIZE.az - 1)}) / ${f(SKY_SIZE.az)}, ${f((SKY_SIZE.el / 2 + 0.5) / SKY_SIZE.el)}, (0.5 + sqrt(uH / ${f(SKY_TOP)}) * ${f(SKY_SIZE.h - 1)}) / ${f(SKY_SIZE.h)}), 0.0).rgb;
    L = mix(L, limb, melt);
    T *= 1.0 - melt;
  }
  gl_FragColor = vec4(L, T.g);
}`;

/** Light of the whole sky + bounce on a surface facing n, as E(n) = c0 + c1·x + c2·y + c3·z (one pixel each). */
const AMBIENT_FRAG = (skyGlsl: string) => /* glsl */ `
${skyGlsl}
void main() {
  int k = int(gl_FragCoord.x);
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2048; i++) {
    float z = 1.0 - (2.0 * float(i) + 1.0) / 2048.0, a = 2.39996323 * float(i), s = sqrt(1.0 - z * z);
    vec3 d = vec3(s * cos(a), z, s * sin(a));
    vec3 L = eEnvLight(d, 0.0, 0.0);
    sum += L * (k == 0 ? 1.0 : 2.0 * (k == 1 ? d.x : k == 2 ? d.y : d.z));
  }
  gl_FragColor = vec4(sum / 2048.0 * 3.14159265, 1.0);
}`;

/** How thick the air is between a height (km) and space along the sun's direction: CPU twin of the table, for the sun's colour. */
function sunTransmittance(h: number, out: Vector3): Vector3 {
  const tau = [0, 0, 0], mu = EARTH.sun.y, r = RG + h, b = r * mu, d = -b + Math.sqrt(b * b + RT * RT - r * r), n = 200;
  for (let i = 0; i < n; i++) {
    const x0 = i / n, x1 = (i + 1) / n, t = (d * (x0 * x0 + x1 * x1)) / 2, dt = d * (x1 * x1 - x0 * x0);
    const y = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG);
    const m = Math.exp(-y / H_M), ra = Math.exp(-y / H_R), o = Math.max(0, 1 - Math.abs(y - 25) / 15);
    for (let c = 0; c < 3; c++) tau[c] += (RAYLEIGH[c] * ra + (MIE_S[c] + MIE_A[c]) * m + OZONE[c] * o) * dt;
  }
  return out.set(Math.exp(-tau[0]), Math.exp(-tau[1]), Math.exp(-tau[2]));
}
const luma = (v: Vector3) => 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z;
const through = (metres: number, out: Vector3) => {
  sunTransmittance(Math.max(0, metres) / 1000, out);
  return out.set(out.x ** SUN_PATH, out.y ** SUN_PATH, out.z ** SUN_PATH).multiply(SUN_SPACE);
};
const groundLuma = luma(through(0, new Vector3()));
/**
 * Sunlight (irradiance on a face turned to the sun, linear) at a height in metres. Truly it more than doubles on the
 * way up; an eye adapts, so the colour whitens in full but the brightness rises only by the 0.35th power.
 */
export function sunlightAt(metres: number, out: Vector3): Vector3 {
  through(metres, out);
  return out.multiplyScalar((groundLuma / luma(out)) ** 0.65);
}

/** The haze table keeps only green transmittance; red and blue follow by this power (air at 1 km). */
export const HAZE_POWER = (() => {
  const m = Math.exp(-1 / H_M), r = Math.exp(-1 / H_R);
  const e = [0, 1, 2].map((c) => RAYLEIGH[c] * r + (MIE_S[c] + MIE_A[c]) * m);
  return new Vector3(e[0] / e[1], 1, e[2] / e[1]);
})();

export class Atmosphere {
  readonly sky = new WebGL3DRenderTarget(SKY_SIZE.az, SKY_SIZE.el, SKY_SIZE.h, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  readonly haze = new WebGLRenderTarget(AIR_SIZE.az * AIR_SIZE.d, AIR_SIZE.el, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private trans = new WebGLRenderTarget(256, 64, { type: FloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private multi = new WebGLRenderTarget(32, 32, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private h = { value: 0 };
  private tables = { tTrans: { value: this.trans.texture }, tMulti: { value: this.multi.texture }, uH: this.h };
  private hazePass = passMaterial(HAZE_FRAG, { ...this.tables, tSky: { value: this.sky.texture } });
  private hazeAt = -1;

  constructor(private renderer: WebGLRenderer) {
    for (const t of [this.sky.texture, this.haze.texture, this.trans.texture, this.multi.texture]) t.wrapS = t.wrapT = ClampToEdgeWrapping;
  }

  async bake(breathe: () => Promise<void>, fast?:()=>boolean) {
    const { renderer } = this;
    const trans = passMaterial(TRANS_FRAG, {}), multi = passMaterial(MULTI_FRAG, { tTrans: this.tables.tTrans }), sky = passMaterial(SKY_FRAG, this.tables);
    await compiled(renderer, breathe, [trans, multi, sky, this.hazePass]);
    await breathe();
    offscreen(renderer, () => pass(renderer, trans, this.trans));
    await breathe();
    offscreen(renderer, () => pass(renderer, multi, this.multi));
    await breathe();
    for (let i = 0; i < SKY_SIZE.h; i++) {
      this.h.value = Math.max(0.001, SKY_TOP * (i / (SKY_SIZE.h - 1)) ** 2);
      offscreen(renderer, () => pass(renderer, sky, this.sky, i));
      if (i % 4 === 3 && !fast?.()) await nextFrame();
      await breathe();
    }
    for (const m of [trans, multi, sky]) m.dispose();
    this.hazeAt = -1;
    this.setHeight(0);
  }

  /** Redo the haze table when the camera's height has changed enough to see (0.2 %): one 768×48 draw. */
  setHeight(metres: number) {
    const h = Math.min(Math.max(metres, 1), SKY_TOP * 1000);
    if (Math.abs(h - this.hazeAt) < 0.002 * (h + 60)) return;
    this.hazeAt = h;
    this.h.value = h / 1000;
    offscreen(this.renderer, () => pass(this.renderer, this.hazePass, this.haze));
  }

  /** Sky light on a surface as four coefficients (see AMBIENT_FRAG). `skyGlsl` must define eEnvLight. */
  async ambient(breathe: () => Promise<void>, skyGlsl: string, uniforms: Record<string, { value: unknown }>, out: Vector3[]) {
    const rt = new WebGLRenderTarget(4, 1, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
    const mat = passMaterial(AMBIENT_FRAG(skyGlsl), uniforms);
    await compiled(this.renderer, breathe, [mat]);
    offscreen(this.renderer, () => pass(this.renderer, mat, rt));
    const px = new Float32Array(16);
    await breathe();
    await this.renderer.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1, px);
    await breathe();
    out.forEach((v, i) => v.set(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]));
    rt.dispose();
    mat.dispose();
  }

  dispose() {
    for (const t of [this.sky, this.haze, this.trans, this.multi]) t.dispose();
    this.hazePass.dispose();
  }
}

/** Slope of the drawn horizon (a parabola, see eBend) as a unit direction's y, from a height in metres. */
export function horizonY(metres: number): number {
  const s = Math.sqrt((2 * Math.max(metres, 0)) / EARTH.curveRadius);
  return -s / Math.sqrt(1 + s * s);
}
export const skySlice = (metres: number) => Math.sqrt(Math.min(Math.max(metres / 1000, 0), SKY_TOP) / SKY_TOP);
