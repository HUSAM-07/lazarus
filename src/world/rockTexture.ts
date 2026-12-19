import {
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from "three";

/**
 * The rock surface texture, baked once on the GPU at load (~10 ms) instead of
 * downloaded or computed per pixel every frame.
 *
 * It is one seamless 1024² tile, so it can repeat over a 3 km moon:
 *   R, G  slope of the height field (∂h/∂u, ∂h/∂v), which is what lighting
 *         needs; slopes of several scales can simply be added together
 *   B     height (0 = bottom of a crack, 1 = top of a ridge), for parallax
 *   A     albedo: darker grit in cracks, lighter dusty faces
 *
 * What makes it read as hard rock rather than noise: Voronoi fractures
 * (the edges between cells become sharp cracks at two scales), a little
 * terracing so faces break into flat plates and ledges, and fine grain.
 * Every noise function wraps with the tile (period P), so there are no seams.
 */
const SIZE = 1024;

const target = new WebGLRenderTarget(SIZE, SIZE, {
  format: RGBAFormat,
  type: UnsignedByteType,
  generateMipmaps: true,
  minFilter: LinearMipmapLinearFilter,
  magFilter: LinearFilter,
  wrapS: RepeatWrapping,
  wrapT: RepeatWrapping,
  depthBuffer: false,
  // Sharp at grazing angles (the moon's surface is mostly seen edge-on);
  // three clamps this to what the GPU supports.
  anisotropy: 8,
});

/** Dev: the render target, for pixel read-back. */
export const rockTarget = target;

/** The baked rock tile (valid after bakeRockTexture). */
export const rockTexture: Texture = target.texture;

const NOISE = /* glsl */ `
  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }
  // Gradient noise that repeats every P cells.
  float gnoise(vec2 x, float P) {
    vec2 i = floor(x), f = fract(x);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 g00 = hash2(mod(i, P)) * 2.0 - 1.0;
    vec2 g10 = hash2(mod(i + vec2(1, 0), P)) * 2.0 - 1.0;
    vec2 g01 = hash2(mod(i + vec2(0, 1), P)) * 2.0 - 1.0;
    vec2 g11 = hash2(mod(i + 1.0, P)) * 2.0 - 1.0;
    float a = dot(g00, f), b = dot(g10, f - vec2(1, 0));
    float c = dot(g01, f - vec2(0, 1)), d = dot(g11, f - 1.0);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 uv, float P, int oct) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 8; i++) {
      if (i >= oct) break;
      s += a * gnoise(uv * P, P);
      a *= 0.5; P *= 2.0;
    }
    return s;
  }
  // Periodic Voronoi: returns F2 - F1 (0 on a cell edge) and the cell's random id.
  vec2 voronoi(vec2 uv, float P) {
    vec2 x = uv * P, c = floor(x);
    float f1 = 9.0, f2 = 9.0, id = 0.0;
    for (int j = -1; j <= 1; j++)
      for (int i = -1; i <= 1; i++) {
        vec2 n = c + vec2(i, j);
        vec2 h = hash2(mod(n, P));
        float d = length(x - n - (0.15 + 0.7 * h));
        if (d < f1) { f2 = f1; f1 = d; id = h.x; } else if (d < f2) f2 = d;
      }
    return vec2(f2 - f1, id);
  }
`;

const heightPass = /* glsl */ `
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 uv = vUv;
    // Warp the domain a little so fractures aren't perfectly straight.
    vec2 w = uv + 0.035 * vec2(fbm(uv + 0.31, 4.0, 4), fbm(uv + 0.77, 4.0, 4));
    float base = fbm(w, 3.0, 7);
    // Ridged multifractal: sharp crests and gullies, the "broken" look.
    float r1 = 1.0 - abs(fbm(w + 0.5, 4.0, 6) * 1.8);
    float ridged = r1 * r1;
    vec2 big = voronoi(w, 5.0);
    vec2 small = voronoi(w * 1.0 + 0.13, 19.0);
    // Real fractures don't close into neat polygons: mask each crack network
    // with noise so they run, branch and stop.
    float maskBig = smoothstep(0.02, 0.22, fbm(w * 1.0 + 3.1, 3.0, 4));
    float maskSmall = smoothstep(-0.05, 0.2, fbm(w + 7.7, 6.0, 4));
    float crackBig = (1.0 - smoothstep(0.0, 0.06, big.x)) * maskBig;
    float crackSmall = (1.0 - smoothstep(0.0, 0.045, small.x)) * maskSmall;
    // Where a fracture runs, the slabs either side sit at different heights.
    float plate = (big.y - 0.5) * 0.12 * maskBig + (small.y - 0.5) * 0.04 * maskSmall;
    float h = 0.5 + base * 0.45 + (ridged - 0.5) * 0.24 + plate - crackBig * 0.28 - crackSmall * 0.1;
    // Terraces: gentle steps that read as ledges and flat faces.
    float steps = 9.0;
    float t = h * steps;
    h = mix(h, (floor(t) + smoothstep(0.3, 0.7, fract(t))) / steps, 0.25);
    float grain = gnoise(uv * 256.0, 256.0) * 0.5 + gnoise(uv * 512.0, 512.0) * 0.25;
    h += grain * 0.03;
    h = clamp(h, 0.0, 1.0);
    // Albedo: dust settles in cracks (darker), faces vary plate to plate.
    float alb = 0.78 + (big.y - 0.5) * 0.12 * maskBig + base * 0.3 + (ridged - 0.5) * 0.12 + grain * 0.08;
    alb *= 1.0 - crackBig * 0.45 - crackSmall * 0.25;
    // Mineral speckle: a few darker grains and lighter flecks.
    float fleck = gnoise(uv * 160.0, 160.0);
    alb *= 1.0 - smoothstep(0.25, 0.45, fleck) * 0.3 + smoothstep(0.3, 0.5, -fleck) * 0.12;
    gl_FragColor = vec4(h, clamp(alb, 0.0, 1.0), 0.0, 1.0);
  }
`;

const slopePass = /* glsl */ `
  uniform sampler2D uHeight;
  varying vec2 vUv;
  void main() {
    const float e = 1.0 / ${SIZE}.0;
    float hx0 = texture2D(uHeight, vUv - vec2(e, 0.0)).r, hx1 = texture2D(uHeight, vUv + vec2(e, 0.0)).r;
    float hy0 = texture2D(uHeight, vUv - vec2(0.0, e)).r, hy1 = texture2D(uHeight, vUv + vec2(0.0, e)).r;
    vec2 c = texture2D(uHeight, vUv).rg;
    // Slope in "tile units", scaled so a full-height bump over 1/16 of the
    // tile is a ~45° face. Stored as 0.5 ± slope.
    vec2 slope = vec2(hx1 - hx0, hy1 - hy0) * ${SIZE / 2}.0 * 0.035;
    gl_FragColor = vec4(clamp(slope * 0.5 + 0.5, 0.0, 1.0), c.r, c.g);
  }
`;

const vertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }
`;

let baked = false;

/** Render the tile into `rockTexture`. Call once, after the renderer exists. */
export function bakeRockTexture(renderer: WebGLRenderer) {
  if (baked) return;
  baked = true;
  const height = new WebGLRenderTarget(SIZE, SIZE, {
    wrapS: RepeatWrapping,
    wrapT: RepeatWrapping,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  const scene = new Scene();
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ vertexShader: vertex, fragmentShader: heightPass }));
  quad.frustumCulled = false;
  scene.add(quad);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(height);
  renderer.render(scene, cam);
  const slope = new ShaderMaterial({ vertexShader: vertex, fragmentShader: slopePass, uniforms: { uHeight: { value: height.texture } } });
  (quad.material as ShaderMaterial).dispose();
  quad.material = slope;
  renderer.setRenderTarget(target);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  slope.dispose();
  quad.geometry.dispose();
  height.dispose();
}
