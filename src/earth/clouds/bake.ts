import {
  GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial,
  UnsignedByteType, WebGL3DRenderTarget, WebGLRenderTarget, type WebGLRenderer,
} from "three";

const VERT = /* glsl */ `out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

const NOISE = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 o;
uniform float uZ;
uint h1(uvec3 p) {
  p = p * uvec3(1664525u, 1013904223u, 2654435761u) + 1013904223u;
  p.x += p.y * p.z; p.y += p.z * p.x; p.z += p.x * p.y;
  p ^= p >> 16u;
  p.x += p.y * p.z; p.y += p.z * p.x; p.z += p.x * p.y;
  return p.x ^ p.z;
}
vec3 h3(ivec3 c, int n, uint s) {
  uvec3 p = uvec3(((c % n) + n) % n) + uvec3(s, s * 7u, s * 13u);
  uint a = h1(p), b = h1(p + 71u), d = h1(p + 137u);
  return vec3(a & 0xffffu, b & 0xffffu, d & 0xffffu) / 65535.0;
}
// Tiling Worley, 1 at the cell centres.
float worley(vec3 p, int n, uint s) {
  p *= float(n);
  ivec3 c = ivec3(floor(p)); vec3 f = fract(p);
  float d = 9.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 q = vec3(i, j, k) + h3(c + ivec3(i, j, k), n, s) - f;
    d = min(d, dot(q, q));
  }
  return 1.0 - min(sqrt(d), 1.0);
}
float grad(ivec3 c, vec3 f, ivec3 o3, int n, uint s) { return dot(h3(c + o3, n, s) * 2.0 - 1.0, f - vec3(o3)); }
float perlin(vec3 p, int n, uint s) {
  p *= float(n);
  ivec3 c = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(grad(c, f, ivec3(0,0,0), n, s), grad(c, f, ivec3(1,0,0), n, s), u.x), mix(grad(c, f, ivec3(0,1,0), n, s), grad(c, f, ivec3(1,1,0), n, s), u.x), u.y),
    mix(mix(grad(c, f, ivec3(0,0,1), n, s), grad(c, f, ivec3(1,0,1), n, s), u.x), mix(grad(c, f, ivec3(0,1,1), n, s), grad(c, f, ivec3(1,1,1), n, s), u.x), u.y), u.z);
}
float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }
`;
// Perlin–Worley (Schneider 2015): Perlin's connected billows dilated by Worley's cauliflower, in ONE channel so a
// density sample is one fetch. 4–64 cells over the 5 km tile.
const BASE = NOISE + /* glsl */ `
void main() {
  vec3 p = vec3(vUv, uZ);
  float pf = 0.0, a = 1.0;
  for (int i = 0, n = 4; i < 4; i++, n *= 2, a *= 0.5) pf += a * perlin(p, n, uint(i + 1));
  pf = clamp(pf * 0.62 + 0.5, 0.0, 1.0);
  float w1 = worley(p, 5, 11u), w2 = worley(p, 11, 12u), w3 = worley(p, 23, 13u);
  float w = w1 * 0.58 + w2 * 0.28 + w3 * 0.14;
  float v = pf * 0.42 + w * 0.72;
  o = vec4(remap(v, 0.28, 0.92), 0.0, 0.0, 1.0);
}`;
// Erosion: high-frequency Worley, 64³ over ~900 m.
const DETAIL = NOISE + /* glsl */ `
void main() {
  vec3 p = vec3(vUv, uZ);
  p += 0.035 * vec3(perlin(p, 4, 31u), perlin(p, 4, 32u), perlin(p, 4, 33u));
  float w = worley(p, 5, 21u) * 0.55 + worley(p, 10, 22u) * 0.3 + worley(p, 19, 23u) * 0.15;
  o = vec4(remap(w, 0.2, 0.85), 0.0, 0.0, 1.0);
}`;
// Cirrus: combed ice, long along the wind. 1024² over 48 km.
const CIRRUS = NOISE + /* glsl */ `
float n2(vec2 p, ivec2 n, uint s) {
  p *= vec2(n); ivec2 c = ivec2(floor(p)); vec2 f = fract(p), u = f * f * (3.0 - 2.0 * f);
  #define H(i, j) (float(h1(uvec3(uvec2(((c + ivec2(i, j)) % n + n) % n), s)) & 0xffffu) / 65535.0)
  return mix(mix(H(0,0), H(1,0), u.x), mix(H(0,1), H(1,1), u.x), u.y);
}
void main() {
  vec2 p = vUv;
  vec2 q = p + 0.09 * vec2(n2(p, ivec2(3, 3), 1u) - 0.5, n2(p, ivec2(4, 3), 2u) - 0.5) + 0.02 * vec2(n2(p, ivec2(11, 9), 3u), n2(p, ivec2(9, 12), 4u));
  float f = 0.0, a = 0.5;
  ivec2 n = ivec2(3, 13);
  for (int i = 0; i < 6; i++) { f += a * n2(q, n, uint(10 + i)); a *= 0.66; n *= 2; }
  float patches = smoothstep(0.42, 0.74, 0.65 * n2(p + 0.05 * (q - p), ivec2(4, 5), 30u) + 0.35 * n2(q, ivec2(9, 13), 31u));
  float v = patches * smoothstep(0.42, 0.78, f / 1.35 + 0.08 * patches);
  o = vec4(v, 0.0, 0.0, 1.0);
}`;
// The base noise once more, 32³ as an 8×4 atlas, for densityAt() on the CPU.
const COPY = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec2 vUv;
layout(location = 0) out vec4 o;
uniform sampler3D tBase;
void main() {
  vec2 g = vUv * vec2(8.0, 4.0), c = floor(g);
  o = vec4(textureLod(tBase, vec3(fract(g), (c.y * 8.0 + c.x + 0.5) / 32.0), 2.0).r, 0.0, 0.0, 1.0);
}`;

const nextFrame = () => new Promise<void>((r) => (document.hidden ? setTimeout(r, 16) : requestAnimationFrame(() => r())));

/** All cloud noise, baked on the GPU a few slices per frame (~0.2 ms of GPU each: nobody flying notices). */
export async function bakeNoise(renderer: WebGLRenderer, breathe: () => Promise<void>, fast?:()=>boolean) {
  const scene = new Scene(), camera = new OrthographicCamera(), quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const draw = (mat: ShaderMaterial, rt: WebGLRenderTarget | WebGL3DRenderTarget, layer = 0) => {
    const prev = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    quad.material = mat;
    renderer.setRenderTarget(rt, layer);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    renderer.autoClear = auto;
  };
  const material = async (fragmentShader: string, uniforms: Record<string, { value: unknown }>, rt: WebGLRenderTarget | WebGL3DRenderTarget) => {
    const m = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    quad.material = m;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    const done = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(prev);
    await done;
    await breathe();
    return m;
  };
  const volume = async (frag: string, size: number) => {
    const rt = new WebGL3DRenderTarget(size, size, size, { format: RedFormat, type: UnsignedByteType, depthBuffer: false });
    const t = rt.texture;
    t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = false;
    const m = await material(frag, { uZ: { value: 0 } }, rt);
    for (let z = 0; z < size; z++) {
      m.uniforms.uZ.value = (z + 0.5) / size;
      // The mip chain once, with the last slice.
      if (z === size - 1) t.generateMipmaps = true;
      draw(m, rt, z);
      if (z % 6 === 5 && !fast?.()) await nextFrame();
      await breathe();
    }
    t.generateMipmaps = false;
    m.dispose();
    return rt;
  };
  const base = await volume(BASE, 128), detail = await volume(DETAIL, 64);
  const cirrus = new WebGLRenderTarget(1024, 1024, { format: RedFormat, type: UnsignedByteType, depthBuffer: false, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, wrapS: RepeatWrapping, wrapT: RepeatWrapping });
  const mc = await material(CIRRUS, {}, cirrus);
  draw(mc, cirrus);
  mc.dispose();
  await nextFrame();
  const atlas = new WebGLRenderTarget(256, 128, { format: RGBAFormat, type: UnsignedByteType, depthBuffer: false });
  const ma = await material(COPY, { tBase: { value: base.texture } }, atlas);
  draw(ma, atlas);
  const px = new Uint8Array(256 * 128 * 4);
  await renderer.readRenderTargetPixelsAsync(atlas, 0, 0, 256, 128, px);
  const cpu = new Uint8Array(32 * 32 * 32);
  for (let z = 0; z < 32; z++) for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++)
    cpu[(z * 32 + y) * 32 + x] = px[(((z >> 3) * 32 + y) * 256 + (z & 7) * 32 + x) * 4];
  ma.dispose();
  atlas.dispose();
  return { base, detail, cirrus, cpu };
}
