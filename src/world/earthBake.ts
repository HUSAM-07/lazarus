import {
  BufferAttribute,
  BufferGeometry,
  GLSL3,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  RepeatWrapping,
  RGFormat,
  Scene,
  ShaderMaterial,
  WebGL3DRenderTarget,
  WebGLCubeRenderTarget,
  type Texture,
  type WebGLRenderer,
} from "three";

/**
 * The Earth's maps, made once on the GPU a slice at a time while the game runs.
 *
 *  - land, 2048² × 6, RGBA8 (134 MB with mips): not colours but what colours
 *    come from: height (signed square root, sea level at 0.5), moisture, and
 *    the slope of the relief. The globe's shader turns them into biomes, so a
 *    coast is where the height crosses zero: a sharp line at any distance,
 *    where a painted one would be a row of 7 m texels.
 *  - clouds, 1024² × 6, RG8 (17 MB): thickness of the weather and of the cirrus.
 *  - noise, 64³, RGBA8 (1 MB): a repeating fbm with its gradient, for
 *    everything finer than a texel, up close.
 *
 * Continents: fbm over a domain-warped sphere. Mountains: a belt along the zero
 * line of a slow noise (long curving chains, as at plate edges), filled with
 * ridged noise and then cut by gullies that run downhill (the cell-stripe
 * erosion of Clay John's "Eroded Terrain Noise", here in 3D so there are no
 * seams). Moisture: latitude bands, less what a range upwind takes out of the
 * air: a dry side behind every chain.
 */

const NOISE = /* glsl */ `
  uvec3 pcg(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
  }
  vec3 hash3(ivec3 p) { return vec3(pcg(uvec3(p + 40000))) * (2.0 / 4294967295.0) - 1.0; }
  // Gradient noise and its derivative (after Inigo Quilez). period > 0: repeats.
  vec4 noised(vec3 x, int period) {
    ivec3 i = ivec3(floor(x));
    vec3 w = fract(x);
    vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0), du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
    ivec3 j = i + 1;
    if (period > 0) { i = ((i % period) + period) % period; j = ((j % period) + period) % period; }
    vec3 ga = hash3(i), gb = hash3(ivec3(j.x, i.y, i.z)), gc = hash3(ivec3(i.x, j.y, i.z)), gd = hash3(ivec3(j.x, j.y, i.z));
    vec3 ge = hash3(ivec3(i.x, i.y, j.z)), gf = hash3(ivec3(j.x, i.y, j.z)), gg = hash3(ivec3(i.x, j.y, j.z)), gh = hash3(j);
    float va = dot(ga, w), vb = dot(gb, w - vec3(1, 0, 0)), vc = dot(gc, w - vec3(0, 1, 0)), vd = dot(gd, w - vec3(1, 1, 0));
    float ve = dot(ge, w - vec3(0, 0, 1)), vf = dot(gf, w - vec3(1, 0, 1)), vg = dot(gg, w - vec3(0, 1, 1)), vh = dot(gh, w - 1.0);
    float v = va + u.x * (vb - va) + u.y * (vc - va) + u.z * (ve - va) + u.x * u.y * (va - vb - vc + vd)
      + u.y * u.z * (va - vc - ve + vg) + u.z * u.x * (va - vb - ve + vf) + u.x * u.y * u.z * (-va + vb + vc - vd + ve - vf - vg + vh);
    vec3 d = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.z * (ge - ga) + u.x * u.y * (ga - gb - gc + gd)
      + u.y * u.z * (ga - gc - ge + gg) + u.z * u.x * (ga - gb - ge + gf) + u.x * u.y * u.z * (-ga + gb + gc - gd + ge - gf - gg + gh)
      + du * (vec3(vb, vc, ve) - va + u.yzx * vec3(va - vb - vc + vd, va - vc - ve + vg, va - vb - ve + vf)
        + u.zxy * vec3(va - vb - ve + vf, va - vb - vc + vd, va - vc - ve + vg) + u.yzx * u.zxy * (-va + vb + vc - vd + ve - vf - vg + vh));
    return vec4(v, d);
  }
  float noise(vec3 x) { return noised(x, 0).x; }
  float fbm(vec3 p, int octaves) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < octaves; i++) { s += a * noise(p); p = p * 2.03 + 17.3; a *= 0.5; }
    return s;
  }
  vec3 warp3(vec3 p) { return vec3(fbm(p + 3.1, 3), fbm(p + 31.7, 3), fbm(p - 19.3, 3)); }
`;

const FACE = /* glsl */ `
  uniform int uFace;
  uniform float uSize;
  out vec4 outColor;
  // The direction a cube-map texel is looked up by (OpenGL's own layout).
  vec3 texelDir() {
    vec2 c = gl_FragCoord.xy / uSize * 2.0 - 1.0;
    vec3 d = uFace == 0 ? vec3(1.0, -c.y, -c.x) : uFace == 1 ? vec3(-1.0, -c.y, c.x) : uFace == 2 ? vec3(c.x, 1.0, c.y)
      : uFace == 3 ? vec3(c.x, -1.0, -c.y) : uFace == 4 ? vec3(c.x, -c.y, 1.0) : vec3(-c.x, -c.y, -1.0);
    return normalize(d);
  }
`;

const LAND = /* glsl */ `
  ${NOISE}
  ${FACE}
  // How continental a place is: > 0 is land. More octaves: more coast.
  float continent(vec3 p, int octaves, out vec3 q) {
    q = p + 0.42 * warp3(p * 1.35);
    return fbm(q * 1.45 + 5.2, octaves) * 1.5 - 0.075;
  }
  // Mountain belts: near the zero line of a slow noise. 1 on the crest line.
  float belt(vec3 q, float c) {
    float n = noise(q * 1.25 + 9.4) + 0.12 * noise(q * 5.0);
    float line = exp(-n * n * 420.0);
    float old = exp(-pow(noise(q * 1.7 - 14.0), 2.0) * 520.0) * 0.4; // a second, worn-down set
    return max(line, old) * (0.45 + 1.1 * smoothstep(-0.25, 0.3, noise(q * 5.3 + 2.2))) * smoothstep(-0.12, 0.06, c);
  }
  // Stripes running downhill in jittered cells: x their height, yzw its gradient.
  vec4 gullies(vec3 p, vec3 across) {
    ivec3 ip = ivec3(floor(p));
    vec3 fp = fract(p);
    vec4 s = vec4(0.0);
    float wt = 0.0;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec3 o = ivec3(i, j, k);
      vec3 d = fp - vec3(o) - 0.5 - 0.35 * hash3(ip + o);
      float w = exp(-dot(d, d) * 3.0);
      float a = dot(d, across) * 6.2832;
      s += vec4(cos(a), -sin(a) * across) * w;
      wt += w;
    }
    return s / wt;
  }
  // Height: sea level 0, highest peaks ~1.
  float height(vec3 p) {
    vec3 q;
    float c = continent(p, 9, q);
    float b = belt(q, c);
    // The big shapes of a range, with their slope.
    float h = 0.0, a = 0.5;
    vec3 g = vec3(0.0), x = q * 13.0;
    float f = 13.0;
    for (int i = 0; i < 4; i++) {
      vec4 n = noised(x, 0);
      float r = 1.0 - abs(n.x) * 1.7;
      h += a * r * r;
      g += a * f * -2.0 * r * 1.7 * sign(n.x) * n.yzw;
      x = x * 2.03 + 7.7; f *= 2.03; a *= 0.48;
    }
    float rough = b + 0.10 * smoothstep(0.0, 0.25, c); // plains and hills keep a little
    // Gullies, each scale following the slope the last one left.
    float e = 0.0, ea = 0.10, ef = 90.0;
    vec3 eg = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      vec3 s = g + eg;
      vec3 across = cross(p, s);
      across /= 1.2 + length(across) * 0.28;
      vec4 n = gullies(p * ef, across * 0.32);
      e += ea * n.x;
      eg += ea * ef * n.yzw * 0.32;
      ef *= 2.0; ea *= 0.5;
    }
    float land = max(c, 0.0);
    float base = c < 0.0 ? c * 1.6 : 0.30 * (1.0 - exp(-land * 2.2));
    float lift = smoothstep(-0.02, 0.10, c);
    return base + rough * lift * (h * 0.72 + e * smoothstep(0.1, 0.5, h) * 0.9);
  }
  void main() {
    vec3 p = texelDir();
    vec3 t1 = normalize(vec3(p.z, 1e-6, -p.x)), t2 = cross(p, t1);
    const float E = 0.0011; // ~10 m: a texel and a half
    float h = height(p);
    vec2 slope = vec2(height(normalize(p + t1 * E)) - h, height(normalize(p + t2 * E)) - h) / E;
    // Water in the air: wet at the equator, dry at 25°, wet again at 50°, dry at the poles.
    float lat = p.y, al = abs(lat);
    float bands = 0.60 + 0.34 * cos(al * 7.4) * (1.0 - al * 0.5) + 0.06 * al;
    vec3 q;
    float c = continent(p, 4, q);
    float m = bands + fbm(p * 3.1 - 8.0, 5) * 0.55 - max(c, 0.0) * 0.32; // interiors are drier
    // Trade winds blow west below 30°, the westerlies east above: what stands upwind takes the rain.
    vec3 upwind = t1 * (al < 0.5 ? 1.0 : -1.0) * mix(0.3, 1.0, smoothstep(0.02, 0.1, abs(al - 0.5)));
    float shadow = 0.0;
    for (int i = 1; i <= 4; i++) {
      vec3 u = normalize(p + upwind * float(i) * 0.028), uq;
      float uc = continent(u, 4, uq);
      shadow += belt(uq, uc) * (1.15 - float(i) * 0.2);
    }
    float here = belt(q, c);
    m += here * 0.18 - shadow * 0.20 * (1.0 - here);
    float e = 0.5 + 0.5 * sign(h) * sqrt(min(abs(h), 1.0));
    // Slopes are gentle numbers on a sphere of radius 1: ±24 covers the steepest gully.
    vec2 s = slope / 24.0;
    outColor = vec4(e, clamp(m, 0.0, 1.0), clamp(s / (1.0 + abs(s)) * 0.5 + 0.5, 0.0, 1.0));
  }
`;

const CLOUDS = /* glsl */ `
  ${NOISE}
  ${FACE}
  // Storms: where, how wide, which way they turn (Coriolis: by hemisphere).
  const int STORMS = 9;
  const vec4 storm[STORMS] = vec4[](
    vec4(0.62, 0.58, 0.53, 0.30), vec4(-0.55, 0.66, 0.51, 0.34), vec4(-0.30, -0.70, 0.65, 0.36), vec4(0.75, -0.62, -0.23, 0.33),
    vec4(0.10, 0.72, -0.69, 0.36), vec4(-0.82, -0.52, -0.22, 0.30), vec4(0.80, 0.22, 0.55, 0.13), vec4(-0.72, 0.24, -0.65, 0.14), vec4(0.28, -0.27, 0.92, 0.13));
  void main() {
    vec3 p = texelDir(), x = p;
    float eye = 0.0, wall = 0.0;
    for (int i = 0; i < STORMS; i++) {
      vec3 c = normalize(storm[i].xyz);
      float d = acos(clamp(dot(x, c), -1.0, 1.0)) / storm[i].w;
      if (d > 2.2) continue;
      // Wind the sky around the centre: tighter the nearer.
      float a = 3.6 * exp(-d * 2.4) * (1.0 - smoothstep(1.4, 2.2, d)) * sign(c.y);
      x = x * cos(a) + cross(c, x) * sin(a) + c * dot(c, x) * (1.0 - cos(a));
      wall = max(wall, exp(-pow(d * 2.1, 2.0)) * (storm[i].w < 0.2 ? 0.40 : 0.22));
      eye = max(eye, (1.0 - smoothstep(0.03, 0.09, d)) * (storm[i].w < 0.2 ? 1.0 : 0.4));
    }
    float al = abs(p.y);
    // Weather lives in bands, stretched east–west: the equator's towers, the storm tracks at 50°.
    vec3 s = x * vec3(1.0, 1.7, 1.0);
    vec3 w = warp3(s * 1.9);
    float big = fbm(s * 2.3 + w * 0.9, 6);
    float fine = 0.0, a = 0.5;
    vec3 y = s * 11.0 + w * 3.0;
    for (int i = 0; i < 6; i++) { fine += a * (0.45 - abs(noise(y))) * 1.6; y = y * 2.04 + 9.1; a *= 0.56; }
    float cover = 0.17 * cos(al * 8.2) - 0.02 + 0.20 * smoothstep(0.55, 0.8, al);
    float streets = fbm(s * 26.0 + w * 2.0, 5); // small cumulus in the clear parts
    float d = (big * 1.35 + cover + wall + (fine - 0.22) * 0.42) * 0.9;
    d = max(d, (streets - 0.12) * 0.8 + cover * 0.4 - 0.02);
    d -= eye;
    float cirrus = fbm(vec3(x.x, x.y * 2.6, x.z) * 3.4 + w * 2.2 + 40.0, 7) + 0.10;
    outColor = vec4(clamp(d * 1.25 + 0.30, 0.0, 1.0), clamp(cirrus * 1.4, 0.0, 1.0), 0.0, 1.0);
  }
`;

const VOLUME = /* glsl */ `
  ${NOISE}
  uniform float uLayer;
  out vec4 outColor;
  void main() {
    vec3 x = vec3(gl_FragCoord.xy, uLayer + 0.5) / 64.0;
    float v = 0.0, a = 0.5;
    vec3 g = vec3(0.0);
    int f = 4;
    for (int i = 0; i < 4; i++) {
      vec4 n = noised(x * float(f) + float(i) * float(f), f);
      v += a * n.x;
      g += a * float(f) * n.yzw;
      a *= 0.5; f *= 2;
    }
    outColor = vec4(clamp(v * 0.95 + 0.5, 0.0, 1.0), clamp(g / 14.0 + 0.5, 0.0, 1.0));
  }
`;

const VERTEX = /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export interface EarthMaps {
  land: Texture;
  clouds: Texture;
  noise: Texture;
}

const cube = (size: number, format?: typeof RGFormat) =>
  new WebGLCubeRenderTarget(size, { ...(format ? { format } : {}), depthBuffer: false, generateMipmaps: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4 });

/** Final land and cloud sizes, and the tile drawn per slice: 256², ~8 s in all. At 512² every frame of the bake missed its 16.7 ms. */
const LAND_SIZE = 2048;
const CLOUD_SIZE = 1024;
const TILE = 256;

/**
 * Bakes in steps: call `step` once a frame until it returns false. `ready` is
 * called twice: with small quick maps (after a third of a second), then with the real ones.
 */
export class EarthBake {
  private scene = new Scene();
  private cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: Mesh<BufferGeometry, ShaderMaterial>;
  private mats: Record<"land" | "clouds" | "volume", ShaderMaterial>;
  private jobs: Generator<void> | null = null;
  private compiled: boolean | null = null;

  constructor(private ready: (maps: EarthMaps) => void) {
    const mat = (fragmentShader: string) =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        glslVersion: GLSL3,
        uniforms: { uFace: { value: 0 }, uSize: { value: 1 }, uLayer: { value: 0 } },
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
        toneMapped: false,
      });
    this.mats = { land: mat(LAND), clouds: mat(CLOUDS), volume: mat(VOLUME) };
    const tri = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new Mesh(tri, this.mats.land);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** One slice of work. False: all done. */
  step(renderer: WebGLRenderer): boolean {
    if (this.compiled === null) {
      // Compile off the main thread first: these are big shaders.
      this.compiled = false;
      const all = new Scene();
      for (const m of Object.values(this.mats)) all.add(new Mesh(this.quad.geometry, m));
      const prev = renderer.getRenderTarget(), face = renderer.getActiveCubeFace();
      const target = cube(1);
      renderer.setRenderTarget(target);
      const done = () => ((this.compiled = true), target.dispose());
      renderer.compileAsync(all, this.cam).then(done, done);
      renderer.setRenderTarget(prev, face);
    }
    if (!this.compiled) return true;
    this.jobs ??= this.run(renderer);
    const prev = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), auto = renderer.autoClear;
    renderer.autoClear = false;
    const over = this.jobs.next().done;
    renderer.autoClear = auto;
    renderer.setRenderTarget(prev, face);
    if (over) {
      for (const m of Object.values(this.mats)) m.dispose();
      this.quad.geometry.dispose();
    }
    return !over;
  }

  private *run(renderer: WebGLRenderer): Generator<void> {
    const volume = new WebGL3DRenderTarget(64, 64, 64, { depthBuffer: false, generateMipmaps: false });
    const v = volume.texture;
    v.wrapS = v.wrapT = v.wrapR = RepeatWrapping;
    v.minFilter = LinearMipmapLinearFilter;
    v.magFilter = LinearFilter;
    for (let i = 0; i < 64; i++) {
      this.quad.material = this.mats.volume;
      v.generateMipmaps = i === 63;
      this.mats.volume.uniforms.uLayer.value = i;
      renderer.setRenderTarget(volume, i);
      renderer.render(this.scene, this.cam);
      if (i % 8 === 7) yield;
    }
    const quick = [cube(256), cube(128, RGFormat)] as const;
    yield* this.faces(renderer, quick[0], this.mats.land, TILE);
    yield* this.faces(renderer, quick[1], this.mats.clouds, TILE);
    this.ready({ land: quick[0].texture, clouds: quick[1].texture, noise: v });
    yield;
    const land = cube(LAND_SIZE), clouds = cube(CLOUD_SIZE, RGFormat);
    yield* this.faces(renderer, land, this.mats.land, TILE);
    yield* this.faces(renderer, clouds, this.mats.clouds, TILE);
    this.ready({ land: land.texture, clouds: clouds.texture, noise: v });
    for (const q of quick) q.dispose();
  }
  /** Draw a cube map tile by tile, mips after the last one. */
  private *faces(renderer: WebGLRenderer, target: WebGLCubeRenderTarget, mat: ShaderMaterial, tile: number): Generator<void> {
    const size = target.width;
    const n = Math.max(1, size / tile);
    target.scissorTest = true;
    for (let face = 0; face < 6; face++)
      for (let k = 0; k < n * n; k++) {
        const x = (k % n) * tile, y = Math.floor(k / n) * tile, s = Math.min(tile, size);
        target.viewport.set(0, 0, size, size);
        target.scissor.set(x, y, s, s);
        this.quad.material = mat;
        mat.uniforms.uFace.value = face;
        mat.uniforms.uSize.value = size;
        target.texture.generateMipmaps = face === 5 && k === n * n - 1;
        renderer.setRenderTarget(target, face);
        renderer.render(this.scene, this.cam);
        yield;
      }
  }
}
