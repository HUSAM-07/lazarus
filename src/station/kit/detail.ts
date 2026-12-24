import { GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, RawShaderMaterial, WebGLArrayRenderTarget, type Camera, type Object3D, type Texture, type WebGLRenderer, type WebGLRenderTarget } from "three";
import MATERIALS from "./materials.json";

/**
 * What surfaces are made of, up close: sixteen tiling patterns drawn once by the graphics card. rg: the slope of the surface,
 * b: lighter or darker, a: rougher or smoother (0.5 = as the material says). materials.json says which pattern a material has
 * (`d`), how large one tile of it is (`s`, metres) and how strong its relief (`b`) and mottling (`a`) are.
 */
export const LAYERS = ["paint", "powder", "brushed", "cast", "plastic", "cloth", "webbing", "velcro", "foam", "braid", "wrinkle", "paper", "carbon", "perforated", "smudge", "scratches"] as const;
export const SIZE = 1024;

const FRAG = /* glsl */ `precision highp float;
precision highp int;
in vec2 q;
out vec4 o;
uniform int layer;
uint h1(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; return x ^ (x >> 16u); }
vec4 hash(ivec2 c, int s) { uint a = h1(uint(c.x) * 73856093u ^ uint(c.y) * 19349663u ^ uint(s) * 83492791u), b = h1(a + 1u), d = h1(b + 1u), e = h1(d + 1u); return vec4(a, b, d, e) / 4294967295.0; }
ivec2 wrap(ivec2 c, ivec2 n) { return ((c % n) + n) % n; }
// All of these repeat every 1 in p.
float noise(vec2 p, vec2 n, int s) {
  p *= n; vec2 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); ivec2 c = ivec2(i), m = ivec2(n);
  return mix(mix(hash(wrap(c, m), s).x, hash(wrap(c + ivec2(1, 0), m), s).x, f.x), mix(hash(wrap(c + ivec2(0, 1), m), s).x, hash(wrap(c + ivec2(1, 1), m), s).x, f.x), f.y);
}
float fbm(vec2 p, vec2 n, int s, int k) { float a = 0.5, r = 0.0, w = 0.0; for (int i = 0; i < k; i++) { r += a * noise(p, n, s + i); w += a; a *= 0.55; n *= 2.0; } return r / w; }
// Distance to the nearest of scattered points (x), and that point's number.
vec2 cells(vec2 p, vec2 n, int s) {
  p *= n; ivec2 c = ivec2(floor(p)); float d = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 k = c + ivec2(x, y); vec4 h = hash(wrap(k, ivec2(n)), s); float e = distance(p, vec2(k) + h.xy); if (e < d) d = e, id = h.z; }
  return vec2(d, id);
}
// Thin straight marks in all directions: (depth).
float marks(vec2 p, float n, int s, float len, float wid) {
  float r = 0.0; vec2 g = p * n; ivec2 c = ivec2(floor(g));
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 k = c + ivec2(x, y); vec4 h = hash(wrap(k, ivec2(int(n))), s), h2 = hash(wrap(k, ivec2(int(n))), s + 7);
    if (h2.x > 0.55) continue;
    float a = h.z * 6.2832; vec2 d = g - vec2(k) - h.xy, e = vec2(cos(a), sin(a)); float u = dot(d, e), v = dot(d, vec2(-e.y, e.x)) + 0.12 * u * u * (h2.y - 0.5);
    float L = len * (0.3 + h.w);
    r = max(r, (1.0 - smoothstep(0.4 * wid, wid, abs(v))) * (1.0 - smoothstep(0.6 * L, L, abs(u))) * (0.3 + 0.7 * h2.z));
  }
  return r;
}
// x: height (about 1/1000 of a tile), y: light/dark, z: rough/smooth. The last two round 0.
vec3 surf(vec2 p) {
  if (layer == 0) { float a = fbm(p, vec2(48.0), 1, 3); return vec3(a * 1.7 + 0.5 * fbm(p, vec2(9.0), 5, 2), fbm(p, vec2(5.0), 9, 4) - 0.5, (fbm(p, vec2(16.0), 3, 3) - 0.5) * 0.6); }
  if (layer == 1) { vec2 c = cells(p, vec2(110.0), 2); float a = fbm(p, vec2(90.0), 1, 2); return vec3(a * 1.3 - c.x * 0.5, (c.y - 0.5) * 0.35 + (fbm(p, vec2(6.0), 4, 4) - 0.5), (a - 0.5) * 0.8); }
  if (layer == 2) { float a = noise(p, vec2(5.0, 420.0), 1), b = noise(p, vec2(14.0, 230.0), 2), c = noise(p, vec2(2.0, 90.0), 3); return vec3(a * 0.45 + b * 0.4, (a * 0.5 + b * 0.3 + c * 0.5 - 0.65), (b - 0.5) * 0.9 + (c - 0.5) * 0.5); }
  if (layer == 3) { vec2 c = cells(p, vec2(46.0), 2); float a = fbm(p, vec2(40.0), 1, 4); return vec3(a * 3.0 + smoothstep(0.0, 0.5, c.x) * 0.9, fbm(p, vec2(8.0), 7, 5) - 0.5, (a - 0.5) * 1.1); }
  if (layer == 4) { vec2 c = cells(p, vec2(72.0), 2); return vec3(smoothstep(0.1, 0.6, c.x) * 1.5 + fbm(p, vec2(100.0), 1, 2) * 0.5, fbm(p, vec2(6.0), 7, 3) - 0.5, (c.x - 0.4) * 0.6); }
  if (layer == 5) { // plain weave, threads a little uneven
    vec2 n = vec2(64.0), w = p * n + 0.12 * vec2(noise(p, vec2(12.0), 3), noise(p, vec2(12.0), 4)); ivec2 c = ivec2(floor(w)); vec2 f = fract(w) - 0.5; float up = (((c.x + c.y) & 1) == 0) ? 1.0 : -1.0;
    vec2 r = sqrt(max(vec2(0.0), 0.25 - f * f)) * 2.0; float a = r.x * (0.55 + 0.45 * up * cos(f.y * 3.1416)), b = r.y * (0.55 - 0.45 * up * cos(f.x * 3.1416));
    float t = a > b ? hash(wrap(ivec2(c.x, 0), ivec2(n)), 5).x : hash(wrap(ivec2(0, c.y), ivec2(n)), 6).x, k = max(a, b), fib = noise(p, a > b ? vec2(512.0, 64.0) : vec2(64.0, 512.0), 8);
    return vec3(k * 6.0 + fib * 1.2 + fbm(p, vec2(5.0), 11, 2) * 7.0, (k - 0.72) * 0.75 + (t - 0.5) * 0.3 + (fib - 0.5) * 0.25, (0.6 - k) * 0.5); }
  if (layer == 6) { // herringbone tape
    vec2 n = vec2(14.0, 28.0), w = p * n; float s = mod(floor(w.x), 2.0) < 1.0 ? 1.0 : -1.0, x = fract(w.x), y = fract(w.y + s * (x - 0.5) * 1.6), r = sqrt(max(0.0, 1.0 - pow(y * 2.0 - 1.0, 2.0))), e = smoothstep(0.0, 0.12, x) * smoothstep(1.0, 0.88, x);
    float fib = noise(p, vec2(160.0, 300.0), 3); return vec3(r * e * 11.0 + fib * 1.5, r * e - 0.75 + (fib - 0.5) * 0.4, 0.3 - r * 0.4); }
  if (layer == 7) { float a = 0.0; for (int i = 0; i < 4; i++) a = max(a, marks(p + float(i) * 0.137, 22.0, 20 + i, 0.75, 0.13) * (0.6 + 0.4 * noise(p, vec2(30.0), i))); float c = fbm(p, vec2(26.0), 4, 3); return vec3(a * 9.0 + c * 9.0, a * 0.7 + c * 0.5 - 0.55, 0.0); }
  if (layer == 8) { vec2 c = cells(p, vec2(40.0), 2), d = cells(p, vec2(90.0), 3); float h = smoothstep(0.05, 0.45, c.x) + 0.5 * smoothstep(0.05, 0.4, d.x); return vec3(-h * 4.0, 0.35 - h * 0.35, 0.0); }
  if (layer == 9) { // braid: two sets of strands crossing
    vec2 w = p * 20.0; float a = w.x + w.y, b = w.x - w.y; ivec2 c = ivec2(floor(vec2(a, b) * 0.5)); bool top = ((c.x + c.y) & 1) == 0; float t = top ? fract(a * 2.0) : fract(b * 2.0), r = sqrt(max(0.0, 1.0 - pow(t * 2.0 - 1.0, 2.0)));
    vec2 f = fract(vec2(a, b) * 0.5) - 0.5; float lift = top ? cos(f.y * 3.1416) : cos(f.x * 3.1416); return vec3(r * 3.5 + lift * 8.0, r * 0.5 + lift * 0.5 - 0.7, (0.5 - r) * 0.5); }
  if (layer == 10) { // creased foil and film
    float h = 0.0, k = 1.0; vec2 n = vec2(5.0); for (int i = 0; i < 4; i++) { h += k * abs(noise(p, n, 31 + i) - 0.5) * 2.0; n *= 2.0; k *= 0.5; } return vec3(h * 26.0, (h - 0.7) * 0.3, (h - 0.7) * 0.4); }
  if (layer == 11) { float a = fbm(p, vec2(70.0), 1, 3); return vec3(a * 1.6, (fbm(p, vec2(24.0), 5, 4) - 0.5) + marks(p, 40.0, 9, 0.9, 0.05) * 0.15, 0.0); }
  if (layer == 12) { // 2 x 2 twill
    vec2 w = p * 16.0; ivec2 c = ivec2(floor(w)); vec2 f = fract(w) - 0.5; bool a = ((c.x + c.y) & 3) < 2; float r = a ? cos(f.x * 2.6) : cos(f.y * 2.6), fib = noise(p, a ? vec2(256.0, 16.0) : vec2(16.0, 256.0), 2); return vec3(r * 5.0 + fib, (a ? 0.32 : -0.32) + (fib - 0.5) * 0.35, a ? 0.12 : -0.12); }
  if (layer == 13) { // round holes in staggered rows
    vec2 w = p * vec2(8.0, 14.0); float row = floor(w.y); w.x += mod(row, 2.0) * 0.5; vec2 f = (fract(w) - 0.5) * vec2(1.0, 8.0 / 14.0); float d = length(f), k = smoothstep(0.30, 0.345, d); return vec3(k * 12.0, k - 1.0, (1.0 - k) * 0.8 + (noise(p, vec2(90.0), 2) - 0.5) * 0.4 * k); }
  if (layer == 14) { // hands were here: prints, wipes, haze
    float a = 0.0; vec2 g = p * 5.0; ivec2 c = ivec2(floor(g));
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 k = c + ivec2(x, y); vec4 h = hash(wrap(k, ivec2(5)), 3), h2 = hash(wrap(k, ivec2(5)), 4); if (h2.x > 0.6) continue; float t = h.z * 6.28; vec2 d = g - vec2(k) - h.xy; d = vec2(d.x * cos(t) + d.y * sin(t), d.y * cos(t) - d.x * sin(t)) / (0.75 + 0.4 * h.w);
      float l = length(d * vec2(1.0, 0.72)) * 6.0, ridge = 0.5 + 0.5 * sin((length(d - vec2(0.03, 0.05)) + 0.02 * noise(d * 3.0 + 0.5, vec2(4.0), 6)) * 260.0); a = max(a, (1.0 - smoothstep(0.75, 1.0, l)) * (0.35 + 0.65 * ridge) * (0.4 + 0.6 * h2.y)); }
    float wipe = fbm(p + 0.03 * noise(p, vec2(4.0), 8), vec2(3.0, 24.0), 12, 3), haze = fbm(p, vec2(4.0), 15, 5);
    return vec3(0.0, (haze - 0.5) * 1.2, a * 0.55 + (wipe - 0.5) * 0.6 + (haze - 0.5) * 0.5); }
  // 15 scratches: long hairlines, clusters of scuffs
  float a = marks(p, 5.0, 2, 1.6, 0.007), b = marks(p, 14.0, 5, 0.8, 0.022) * smoothstep(0.52, 0.68, noise(p, vec2(5.0), 9)), c = smoothstep(0.62, 0.8, fbm(p, vec2(18.0), 21, 4)) * smoothstep(0.55, 0.7, noise(p, vec2(4.0), 23));
  return vec3(-(a + b) * 2.0 - c, max(a, b) * 0.6 + c * 0.4, max(max(a, b), c) * 0.8);
}
void main() {
  float e = 1.0 / ${SIZE}.0; vec3 c = surf(q);
  float dx = surf(q + vec2(e, 0.0)).x - surf(q - vec2(e, 0.0)).x, dy = surf(q + vec2(0.0, e)).x - surf(q - vec2(0.0, e)).x;
  vec2 n = -vec2(dx, dy) * 0.001 / (2.0 * e); // slope: height is in 1/1000 of a tile
  o = vec4(clamp(n * 0.5 + 0.5, 0.0, 1.0), clamp(c.y * 0.5 + 0.5, 0.0, 1.0), clamp(c.z * 0.5 + 0.5, 0.0, 1.0));
}`;

let made: { owner: WebGLRenderer; target: WebGLArrayRenderTarget } | null = null;

/** Has the driver make an object's shaders in the background, as they will be drawn into `target`; done when they are ready. */
export function* compiled(renderer: WebGLRenderer, o: Object3D, camera: Camera, target: WebGLRenderTarget): Generator<void> {
  const old = renderer.getRenderTarget();
  let ready = false;
  renderer.setRenderTarget(target);
  renderer.compileAsync(o, camera).finally(() => (ready = true));
  renderer.setRenderTarget(old);
  while (!ready) yield;
}

/** The patterns, drawn on first use, a layer at a time. */
export function* detailTexture(renderer: WebGLRenderer): Generator<void, Texture> {
  if (made?.owner === renderer) return made.target.texture;
  const target = new WebGLArrayRenderTarget(SIZE, SIZE, LAYERS.length, { depthBuffer: false });
  const t = target.texture;
  t.format = RGBAFormat;
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  const mat = new RawShaderMaterial({ glslVersion: GLSL3, uniforms: { layer: { value: 0 } }, vertexShader: "in vec3 position; out vec2 q; void main() { q = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: FRAG, depthTest: false, depthWrite: false });
  const quad = new Mesh(new PlaneGeometry(2, 2), mat), cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.frustumCulled = false;
  yield* compiled(renderer, quad, cam, target);
  for (let i = 0; i < LAYERS.length; i++) {
    const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    mat.uniforms.layer.value = i;
    mat.uniformsNeedUpdate = true;
    t.generateMipmaps = i === LAYERS.length - 1;
    renderer.setRenderTarget(target, i);
    renderer.render(quad, cam);
    renderer.setRenderTarget(old);
    renderer.autoClear = auto;
    yield;
  }
  mat.dispose(), quad.geometry.dispose();
  made = { owner: renderer, target };
  return t;
}

/**
 * How much of each pattern is left at each of its blurred sizes: spread of the slope, of light and dark, of rough and smooth, in
 * thousandths. Read back from the texture once; to be measured again when a pattern above changes.
 */
const LEFT: number[][][] = [
  [[25, 24, 21, 16, 10, 5, 2, 1, 0], [71, 70, 70, 69, 69, 67, 64, 56, 42], [44, 43, 43, 42, 40, 36, 24, 19, 10]],
  [[41, 39, 33, 22, 10, 4, 2, 1, 0], [75, 73, 70, 65, 59, 54, 48, 39, 25], [66, 65, 62, 54, 38, 22, 11, 6, 3]],
  [[36, 31, 21, 11, 5, 2, 1, 0, 0], [85, 82, 74, 66, 49, 38, 27, 17, 13], [115, 112, 104, 88, 66, 48, 33, 21, 12]],
  [[54, 52, 46, 36, 21, 10, 4, 2, 1], [74, 73, 73, 72, 71, 68, 62, 46, 34], [72, 72, 70, 66, 58, 44, 26, 12, 5]],
  [[104, 99, 87, 58, 21, 7, 3, 2, 0], [82, 82, 81, 80, 80, 78, 74, 64, 52], [57, 56, 52, 42, 24, 10, 4, 2, 2]],
  [[276, 260, 215, 184, 20, 10, 8, 6, 3], [89, 84, 76, 48, 38, 19, 12, 8, 7], [48, 46, 41, 17, 1, 1, 1, 1, 0]],
  [[390, 370, 328, 256, 148, 45, 26, 18, 12], [156, 153, 146, 128, 92, 48, 12, 7, 2], [45, 44, 42, 36, 23, 3, 1, 0, 0]],
  [[274, 257, 221, 164, 91, 44, 18, 6, 3], [92, 91, 87, 78, 62, 44, 26, 14, 7], [0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[235, 223, 190, 132, 66, 22, 8, 3, 2], [59, 58, 55, 46, 30, 14, 5, 2, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[255, 229, 195, 152, 100, 63, 23, 6, 3], [95, 93, 89, 80, 62, 40, 12, 2, 0], [56, 53, 47, 35, 13, 3, 0, 0, 0]],
  [[158, 156, 152, 143, 129, 109, 84, 45, 18], [44, 44, 44, 43, 42, 40, 36, 28, 14], [59, 59, 58, 58, 56, 54, 49, 38, 18]],
  [[33, 31, 26, 18, 10, 4, 2, 1, 0], [66, 65, 64, 62, 58, 49, 35, 19, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0]],
  [[111, 90, 79, 62, 55, 50, 8, 4, 0], [165, 164, 162, 160, 159, 158, 157, 77, 2], [61, 61, 61, 61, 61, 61, 61, 29, 0]],
  [[213, 205, 186, 150, 113, 63, 32, 4, 2], [243, 241, 237, 231, 206, 173, 6, 6, 0], [195, 194, 191, 185, 164, 138, 8, 6, 2]],
  [[0, 0, 0, 0, 0, 0, 0, 0, 0], [69, 69, 68, 68, 67, 66, 62, 54, 27], [61, 60, 59, 58, 56, 51, 44, 32, 20]],
  [[61, 48, 27, 12, 6, 2, 1, 0, 0], [30, 27, 24, 21, 17, 14, 10, 8, 4], [47, 45, 41, 37, 32, 26, 20, 15, 8]],
];
/**
 * The blurred size from which nobody can tell a material's pattern from plain colour: about 1 % of light. It is not read from
 * there on. Metal has nothing but its shine, so slope and roughness count for more.
 */
function gone(layer: number, m: Pick<Mat, "b" | "a" | "m">) {
  const metal = m.m > 0.3, left = (k: number) => Math.hypot((metal ? 6 : 2) * m.b * LEFT[layer][0][k], 2 * m.a * LEFT[layer][1][k], (metal ? 0.3 : 0.12) * LEFT[layer][2][k]) / 1000;
  for (let k = 0; k < 9; k++) if (left(k) < 0.012) return k ? k - 1 + (left(k - 1) - 0.012) / (left(k - 1) - left(k)) : 0;
  return 9;
}

type Mat = { c: string; r: number; m: number; d: string; s: number; b: number; a: number; w: number; g: number; e?: number[]; layer?: number };
const linear = (h: string) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
/** materials.json for the shader: four vectors a material (colour roughness; metal pattern tile relief; mottling wear grime which-light; glow, where the pattern ends). */
export function materialTable() {
  const list = Object.values(MATERIALS) as Mat[], d = new Float32Array(list.length * 16);
  list.forEach((m, i) => {
    const known = LAYERS.indexOf(m.d as (typeof LAYERS)[number]), layer = Math.max(known, 0);
    if (known < 0) console.info(`materials.json: ${Object.keys(MATERIALS)[i]} wants a pattern "${m.d}", which there is not; drawn as "${LAYERS[0]}"`);
    d.set([...linear(m.c), m.r, m.m, layer, m.s, m.b, m.a, m.w, m.g, m.layer ?? 3, ...(m.e ?? [0, 0, 0]), gone(layer, m)], i * 16);
  });
  return d;
}
/** For looking at: where each material's pattern ends. */
export const ends = () => Object.fromEntries(Object.entries(MATERIALS as unknown as Record<string, Mat>).map(([k, m]) => [k, +gone(LAYERS.indexOf(m.d as (typeof LAYERS)[number]), m).toFixed(1)]));
