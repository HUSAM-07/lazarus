import { GLSL3, LinearFilter, LinearMipmapLinearFilter, NoBlending, RawShaderMaterial, RepeatWrapping, RGBAFormat, UnsignedByteType, WebGLArrayRenderTarget, WebGLRenderTarget, type WebGLRenderer } from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

/**
 * Close-up surface: six tiling materials in one texture array (one sampler), baked once on the GPU.
 * Per texel: (brightness around 0.5, slope x, slope z, height). Beside it one small texture of four plain noises,
 * read three times by every pixel: kept apart so it needn't pay for anisotropic filtering (that alone cost 1 ms).
 */
export const DETAIL = { grass: 0, canopy: 1, rock: 2, scree: 3, sand: 4, snow: 5 } as const;
const LAYERS = 6;

const FRAG = /* glsl */ `
precision highp float; precision highp int;
uniform float uSize; uniform int uLayer;
out vec4 o;
float h1(ivec2 p) {
  uint h = uint(p.x) * 0x27d4eb2du ^ uint(p.y) * 0x165667b1u ^ uint(uLayer + 3) * 0x9e3779b9u;
  h = (h ^ (h >> 15)) * 0x85ebca6bu; h = (h ^ (h >> 13)) * 0xc2b2ae35u;
  return float((h ^ (h >> 16)) >> 8) / 16777216.0;
}
ivec2 wrap(ivec2 p, int n) { return ((p % n) + n) % n; }
// Noise that repeats every n cells.
float vn(vec2 p, int n, int seed) {
  vec2 c = floor(p), u = p - c; u = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
  ivec2 i = ivec2(c), s = ivec2(seed * 131, seed * 57);
  return 2.0 * mix(mix(h1(wrap(i, n) + s), h1(wrap(i + ivec2(1, 0), n) + s), u.x), mix(h1(wrap(i + ivec2(0, 1), n) + s), h1(wrap(i + ivec2(1, 1), n) + s), u.x), u.y) - 1.0;
}
float fbm(vec2 uv, int n, int oct, int seed) {
  float s = 0.0, a = 0.5;
  for (int k = 0; k < oct; k++) { s += a * vn(uv * float(n), n, seed + k); n *= 2; a *= 0.5; }
  return s;
}
// Nearest and second nearest of n×n scattered points, and the nearest one's number.
vec3 cells(vec2 uv, int n, int seed) {
  vec2 p = uv * float(n), c = floor(p); vec3 r = vec3(9.0, 9.0, 0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 e = ivec2(c) + ivec2(i, j), w = wrap(e, n) + ivec2(seed * 71, seed * 37);
    vec2 q = vec2(e) + 0.5 + 0.8 * (vec2(h1(w), h1(w + 1013)) - 0.5) - p;
    float d = length(q);
    if (d < r.x) r = vec3(d, r.x, h1(w + 409)); else if (d < r.y) r.y = d;
  }
  return r;
}
// Angular blocks: distance measured in a skewed square, so the faces are flat and the edges straight; never a step.
vec2 block(vec2 uv, int n, int seed) {
  vec2 p = uv * float(n), c = floor(p), r = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 e = ivec2(c) + ivec2(i, j), w = wrap(e, n) + ivec2(seed * 71, seed * 37);
    vec2 q = p - vec2(e) - 0.5 - 0.7 * (vec2(h1(w), h1(w + 1013)) - 0.5);
    float t = 6.2832 * h1(w + 271), tall = 0.6 + 0.5 * h1(w + 409);
    q = mat2(cos(t), -sin(t), sin(t), cos(t)) * q;
    float h = tall - 0.62 * max(abs(q.x + 0.35 * q.y), abs(q.y - 0.2 * q.x)) - 0.10 * q.x;
    if (h > r.x) r = vec2(h, h1(w + 733));
  }
  return r;
}
// (height in tiles, brightness)
vec2 surf(vec2 uv) {
  if (uLayer == 0) { // grass: tufts, and blades leaning every way
    vec3 t = cells(uv + 0.012 * fbm(uv, 8, 2, 9), 22, 1);
    float blades = fbm(uv * vec2(1.0, 1.0), 90, 3, 2), tuft = 1.0 - smoothstep(0.0, 0.8, t.x);
    float bare = smoothstep(0.12, 0.45, fbm(uv, 5, 4, 5));
    return vec2((tuft * 0.55 + blades * 0.8) * 0.012, 0.5 + 0.17 * (tuft - 0.5) + 0.3 * blades + 0.10 * (t.z - 0.5) + 0.03 * bare);
  }
  if (uLayer == 1) { // forest from above: crowns, domed, each its own shade, dark between
    vec3 a = cells(uv, 13, 1), b = cells(uv + 0.31, 22, 4);
    float da = sqrt(max(0.0, 1.0 - a.x * a.x * 1.9)), db = 0.72 * sqrt(max(0.0, 1.0 - b.x * b.x * 2.2));
    float top = max(da * (0.75 + 0.35 * a.z), db), leaf = fbm(uv, 64, 3, 6);
    float tone = da * (0.75 + 0.35 * a.z) > db ? a.z : b.z;
    return vec2((top + 0.16 * leaf) * 0.05, 0.1 + 0.42 * top + 0.22 * (tone - 0.5) + 0.2 * leaf);
  }
  if (uLayer == 2) { // rock: angular blocks on angular blocks, split along the beds, rough all over
    vec2 w = uv + 0.035 * vec2(fbm(uv, 4, 4, 11), fbm(uv, 4, 4, 23));
    vec2 a = block(w, 5, 1), b = block(w + 0.21, 11, 2), c = block(w + 0.43, 26, 3);
    float rough = fbm(uv, 6, 8, 3), ridge = 1.0 - abs(fbm(w, 5, 5, 7)) * 2.6;
    float h = 0.52 * a.x + 0.30 * b.x + 0.15 * c.x + 0.30 * rough + 0.12 * ridge;
    return vec2(0.085 * h, 0.40 + 0.34 * (h - 0.45) + 0.34 * rough + 0.16 * fbm(uv, 97, 3, 41) + 0.10 * (a.y - 0.5) + 0.09 * (b.y - 0.5));
  }
  if (uLayer == 3) { // scree: stones on stones
    vec3 a = cells(uv, 12, 1), b = cells(uv + 0.17, 27, 2), c = cells(uv + 0.4, 60, 3);
    float ha = a.z > 0.45 ? sqrt(max(0.0, 1.0 - a.x * a.x * 3.2)) : 0.0, hb = 0.55 * sqrt(max(0.0, 1.0 - b.x * b.x * 3.0)), hc = 0.3 * sqrt(max(0.0, 1.0 - c.x * c.x * 3.0));
    float h = max(ha, max(hb, hc)), tone = ha >= h ? a.z : hb >= h ? b.z : c.z;
    return vec2(h * 0.035, 0.2 + 0.36 * h + 0.3 * (tone - 0.5) + 0.2 * fbm(uv, 70, 2, 5));
  }
  if (uLayer == 4) { // sand: wind ripples that fork, and grain
    float bend = fbm(uv, 3, 4, 1);
    float rip = sin(6.2832 * (uv.y * 24.0 + 3.2 * bend + 0.7 * fbm(uv, 9, 2, 3)));
    float grain = fbm(uv, 120, 2, 2);
    return vec2((rip * 0.5 * smoothstep(-0.3, 0.3, fbm(uv, 4, 2, 8)) + grain * 0.3) * 0.004, 0.5 + 0.05 * rip + 0.22 * grain + 0.14 * bend);
  }
  if (uLayer == 5) { // snow: soft drifts, a crust with a little sparkle
    float d = fbm(uv + 0.06 * fbm(uv, 3, 3, 4), 3, 5, 1), c = fbm(uv, 48, 3, 2);
    return vec2(d * 0.045 + c * 0.004, 0.5 + 0.16 * d + 0.08 * c);
  }
  return vec2(0.0);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uLayer == 6) { o = 0.5 + 0.62 * vec4(fbm(uv, 5, 7, 1), fbm(uv, 9, 7, 11), fbm(uv, 7, 6, 21), fbm(uv, 23, 5, 31)); return; }
  float e = 1.0 / uSize;
  vec2 s = surf(uv), r = surf(uv + vec2(e, 0.0)), u = surf(uv + vec2(0.0, e));
  vec2 g = vec2(r.x - s.x, u.x - s.x) / e;
  o = vec4(clamp(s.y, 0.0, 1.0), 0.5 + 0.5 * clamp(g / 2.0, -1.0, 1.0), clamp(s.x * 12.0, 0.0, 1.0));
}`;

export function bakeDetail(renderer: WebGLRenderer, size: number): { target: WebGLArrayRenderTarget; noise: WebGLRenderTarget; material: RawShaderMaterial; draw(layer: number): void; done(): void } {
  const target = new WebGLArrayRenderTarget(size, size, LAYERS, {
    format: RGBAFormat, type: UnsignedByteType, depthBuffer: false, generateMipmaps: false,
    minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 4,
  });
  const noise = new WebGLRenderTarget(512, 512, {
    format: RGBAFormat, type: UnsignedByteType, depthBuffer: false, generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
  });
  const mat = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: "in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: FRAG,
    uniforms: { uSize: { value: size }, uLayer: { value: 0 } }, depthTest: false, depthWrite: false, blending: NoBlending,
  });
  const quad = new FullScreenQuad(mat);
  return {
    target,
    noise,
    material: mat,
    draw(layer) {
      mat.uniforms.uLayer.value = layer;
      mat.uniforms.uSize.value = layer < LAYERS ? size : noise.width;
      const was = renderer.getRenderTarget();
      // The mip chain is built with the last layer.
      target.texture.generateMipmaps = layer === LAYERS - 1;
      if (layer < LAYERS) renderer.setRenderTarget(target, layer);
      else renderer.setRenderTarget(noise);
      quad.render(renderer);
      renderer.setRenderTarget(was);
    },
    done() {
      mat.dispose();
      quad.dispose();
    },
  };
}
/** Draws to make: the layers, then the noise. */
export const DETAIL_DRAWS = LAYERS + 1;
