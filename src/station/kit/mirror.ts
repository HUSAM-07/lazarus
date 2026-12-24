import {
  GLSL3, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RawShaderMaterial, RGBFormat, UnsignedInt101111Type, Vector3, WebGLCubeRenderTarget, type Object3D, type WebGLRenderer,
} from "three";

/**
 * Mirrors: a small cube picture of the surroundings every metre and a quarter of a module, taken in the game itself, with
 * one level per fifth of roughness (blurred as a rough surface would, by GGX). Panels, metal and glass reflect them, bent to
 * the room's box so that a lamp's reflection sits where the lamp hangs. One face a frame, so nobody notices the taking.
 *
 * A texel of the picture is some ten pixels wide in a sheet of glass, so every stair in it shows: the surroundings are drawn
 * twice as large and the sharpest level is averaged from that, a little wider than a texel.
 */
const SIZE = 256, DRAWN = 512, LEVELS = 6;

const face = (r: number[], u: number[]) => {
  const x = new Vector3(...r), y = new Vector3(...u);
  return new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y));
};
/** What is right and up in each face of a cube map (in the order the graphics card wants). */
const FACES = [face([0, 0, -1], [0, -1, 0]), face([0, 0, 1], [0, -1, 0]), face([1, 0, 0], [0, 0, 1]), face([1, 0, 0], [0, 0, -1]), face([1, 0, 0], [0, -1, 0]), face([-1, 0, 0], [0, -1, 0])];

const target = (levels: number) => {
  const t = new WebGLCubeRenderTarget(levels ? SIZE : DRAWN, { type: UnsignedInt101111Type, format: RGBFormat, depthBuffer: levels === 0, generateMipmaps: levels === 0, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  if (levels) t.texture.mipmaps = Array.from({ length: levels }, () => ({})) as never;
  return t;
};

const BLUR = /* glsl */ `precision highp float;
in vec2 q; out vec4 o;
uniform samplerCube src; uniform mat4 look; uniform float rough;
void main() {
  vec3 n = normalize(mat3(look) * vec3(q, -1.0));
  vec3 t = normalize(cross(abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n)), b = cross(n, t), sum = vec3(0.0); float a = rough * rough, w = 0.0;
  if (rough == 0.0) {
    // A soft dot of 25 readings, two texels across. Bright lamps are held back first, or their edges would stay hard.
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 d = vec2(x, y) * 0.5; float k = exp(-1.1 * dot(d, d));
      vec3 c = min(textureLod(src, mat3(look) * vec3(q + d * 2.0 / ${SIZE}.0, -1.0), 0.5).rgb, vec3(40.0)); k /= 1.0 + max(c.r, max(c.g, c.b)); sum += c * k; w += k;
    }
    o = vec4(sum / w, 1.0); return;
  }
  const int N = 40;
  for (int i = 0; i < N; i++) {
    float u = (float(i) + 0.5) / float(N), v = fract(float(i) * 0.6180339887), c = sqrt((1.0 - u) / (1.0 + (a * a - 1.0) * u)), s = sqrt(1.0 - c * c), f = v * 6.2831853;
    vec3 h = t * (s * cos(f)) + b * (s * sin(f)) + n * c, l = 2.0 * dot(n, h) * h - n; float nl = dot(n, l);
    if (nl <= 0.0) continue;
    // Read as much of the picture as one sample stands for.
    float k = c * c * (a * a - 1.0) + 1.0, d = a * a / (3.14159 * k * k), lod = 0.5 * log2(${(DRAWN * DRAWN * 6).toFixed(1)} / (4.0 * 3.14159) / (float(N) * max(d * 0.25, 1e-4))) + 0.8;
    vec3 x = min(textureLod(src, l, clamp(lod, 0.0, 8.0)).rgb, vec3(40.0)); sum += x * nl; w += nl;
  }
  o = vec4(sum / max(w, 1e-4), 1.0);
}`;

export interface Mirror {
  at: Vector3;
  target: WebGLCubeRenderTarget;
  /** Lamps' level it was taken at: scales it until it is taken anew. */
  taken: number;
}
export const newMirror = (at: Vector3): Mirror => ({ at, target: target(LEVELS), taken: 0 });

let kit: { raw: WebGLCubeRenderTarget; quad: Mesh<PlaneGeometry, RawShaderMaterial>; ortho: OrthographicCamera; cam: PerspectiveCamera } | null = null;

/** Takes one mirror's picture: a step per face, then the blurred levels. `scene` is drawn as it stands under `root` (station frame). */
export function* takeMirror(renderer: WebGLRenderer, m: Mirror, root: Object3D, scene: Object3D, before: (on: boolean, eye: Vector3) => void): Generator<void> {
  if (!kit) {
    const mat = new RawShaderMaterial({ glslVersion: GLSL3, uniforms: { src: { value: null }, look: { value: null }, rough: { value: 0 } }, vertexShader: "in vec3 position; out vec2 q; void main() { q = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: BLUR, depthTest: false, depthWrite: false });
    const quad = new Mesh(new PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    kit = { raw: target(0), quad, ortho: new OrthographicCamera(-1, 1, 1, -1, 0, 1), cam: new PerspectiveCamera(90, 1, 0.04, 40) };
    kit.cam.matrixAutoUpdate = kit.cam.matrixWorldAutoUpdate = false;
  }
  const { raw, quad, ortho, cam } = kit;
  raw.texture.generateMipmaps = false;
  for (let f = 0; f < 6; f++) {
    cam.matrixWorld.multiplyMatrices(root.matrixWorld, new Matrix4().makeTranslation(m.at).multiply(FACES[f]));
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const old = renderer.getRenderTarget(), vis = scene.visible;
    before(true, m.at);
    scene.visible = true;
    raw.texture.generateMipmaps = f === 5;
    renderer.setRenderTarget(raw, f);
    renderer.clear();
    renderer.render(scene, cam);
    scene.visible = vis;
    before(false, m.at);
    renderer.setRenderTarget(old);
    yield;
  }
  const u = quad.material.uniforms;
  for (let k = 0; k < LEVELS; k++) {
    const old = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    for (let f = 0; f < 6; f++) {
      u.src.value = raw.texture;
      u.look.value = FACES[f];
      u.rough.value = k / (LEVELS - 1);
      m.target.viewport.set(0, 0, SIZE >> k, SIZE >> k); // three keeps that of the largest level
      quad.material.uniformsNeedUpdate = true;
      renderer.setRenderTarget(m.target, f, k);
      renderer.render(quad, ortho);
    }
    renderer.autoClear = auto;
    renderer.setRenderTarget(old);
    if (k % 2) yield;
  }
}
