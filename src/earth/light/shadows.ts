import {
  BatchedMesh, ClampToEdgeWrapping, DoubleSide, FloatType, HalfFloatType, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, RedFormat, RGFormat,
  Scene, ShaderMaterial, Sphere, Box3, Vector2, Vector3, Vector4, WebGLArrayRenderTarget, WebGLRenderTarget, type Material, type Object3D, type WebGLRenderer,
} from "three";
import { CITY, EARTH, FIELD } from "../layout";
import type { EarthCtx } from "../types";
import { SHADOW_LAYERS, SUN_FLAT } from "./glsl";
import { compiled, nextFrame, offscreen, pass, passMaterial, screenTriangle } from "./gpu";

/**
 * Shadows for a sun that never moves, baked once.
 *
 * For every (x, z) we store the height below which the sun is hidden:
 *   S(p) = max over t of  height(p + t·sun) − t·tan(elevation)
 * so any point, on the ground, a wall, a tree or a wing, is in shadow when it
 * is lower than S. One texture serves the whole world at any distance.
 *
 * The maximum comes from doubling: after pass k every texel knows the best of
 * the first 2^k steps towards the sun, so ten passes reach 1,024 texels. The
 * maps are turned to lie along the sun's direction, which makes each step a
 * whole number of texels: no resampling, no blur, and each band of rows can be
 * swept on its own (that is how the work is sliced).
 *
 * Four layers of one array texture: downtown (2 m), the spaceport (1.4 m), the
 * range (14 m), and the far coast (100 m). Finer ones start from coarser ones,
 * so a peak outside a map still darkens it.
 */
const tan = EARTH.sun.y / Math.hypot(EARTH.sun.x, EARTH.sun.z);
const along = (x: number, z: number) => x * SUN_FLAT.x + z * SUN_FLAT.y;
const across = (x: number, z: number) => -x * SUN_FLAT.y + z * SUN_FLAT.x;
interface Layer { u: number; v: number; size: number; passes: number; from: number; casters: boolean }
const LAYERS: Layer[] = [
  { u: along(CITY.x, CITY.z), v: across(CITY.x, CITY.z), size: 5500, passes: 10, from: 2, casters: true },
  { u: along(FIELD.center.x, FIELD.center.z), v: across(FIELD.center.x, FIELD.center.z), size: 3560, passes: 10, from: 2, casters: true },
  { u: 0, v: 0, size: 36000, passes: 10, from: 3, casters: false },
  { u: 0, v: 0, size: EARTH.outerSize, passes: 7, from: -1, casters: false },
];
/** Coarse to fine. */
const ORDER = [3, 2, 0, 1];
const BAND = 256;
/** Casters' heights are drawn with this vertical range (m). */
const TOP = 5000;

const CASTER_VERT = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
uniform vec4 uRect;
varying float vY;
void main() {
  #include <batching_vertex>
  vec4 wp = vec4(position, 1.0);
  #ifdef USE_BATCHING
    wp = batchingMatrix * wp;
  #endif
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  wp = modelMatrix * wp;
  vY = wp.y;
  vec2 p = vec2(dot(wp.xz, vec2(${SUN_FLAT.x}, ${SUN_FLAT.y})), dot(wp.xz, vec2(${-SUN_FLAT.y}, ${SUN_FLAT.x})));
  gl_Position = vec4((p - uRect.xy) * uRect.zw * 2.0 - 1.0, -wp.y / ${TOP.toFixed(1)}, 1.0);
}`;

const START_FRAG = /* glsl */ `
uniform sampler2D tInner;
uniform sampler2D tOuter;
uniform sampler2D tCasters;
uniform highp sampler2DArray tShadow;
uniform vec4 uRect;   // u0, v0 of this band, metres per texel, 1: has casters
uniform vec4 uFrom;   // the coarser layer: u0, v0, 1/size, metres per texel
uniform float uLayer; // its index (−1: none)
void main() {
  vec2 q = uRect.xy + gl_FragCoord.xy * uRect.z;
  vec2 xz = vec2(q.x * ${SUN_FLAT.x} - q.y * ${SUN_FLAT.y}, q.x * ${SUN_FLAT.y} + q.y * ${SUN_FLAT.x});
  vec2 a = xz / ${EARTH.innerSize.toFixed(1)} + 0.5, b = xz / ${EARTH.outerSize.toFixed(1)} + 0.5;
  bool inside = max(abs(a.x - 0.5), abs(a.y - 0.5)) < 0.499;
  float h = max(inside ? textureLod(tInner, a, 0.0).r : textureLod(tOuter, b, 0.0).r, 0.0);
  if (uRect.w > 0.0) {
    // A lamp post caught by one row of texels would cast the shadow of a wall: things one row wide cast none.
    ivec2 c = ivec2(gl_FragCoord.xy);
    float top = texelFetch(tCasters, c, 0).r;
    if (c.y > 0 && c.y < ${BAND - 1}) top = min(top, max(texelFetch(tCasters, c - ivec2(0, 1), 0).r, texelFetch(tCasters, c + ivec2(0, 1), 0).r));
    h = max(h, top);
  }
  vec2 s = vec2(h, 0.0);
  if (uLayer >= 0.0) {
    vec2 c = textureLod(tShadow, vec3((q - uFrom.xy) * uFrom.z, uLayer), 0.0).rg;
    // Only what is well beyond the coarse map's own roughness: nearer things are in this map, sharper.
    c.r -= uFrom.w * 0.3;
    if (c.g > uFrom.w * 5.0 && c.r > s.r) s = c;
  }
  gl_FragColor = vec4(s, 0.0, 1.0);
}`;

const SWEEP_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform ivec2 uStep; // texels towards the sun, map width
uniform vec2 uDrop;  // the ray's fall and length over that
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 a = texelFetch(tSrc, p, 0).rg;
  if (p.x + uStep.x < uStep.y) {
    vec2 b = texelFetch(tSrc, p + ivec2(uStep.x, 0), 0).rg + vec2(-uDrop.x, uDrop.y);
    if (b.r > a.r) a = b;
  }
  gl_FragColor = vec4(a, 0.0, 1.0);
}`;

const STORE_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform int uRow;
void main() { gl_FragColor = vec4(texelFetch(tSrc, ivec2(gl_FragCoord.xy) - ivec2(0, uRow), 0).rg, 0.0, 1.0); }`;

export class StaticShadows {
  private rt: WebGLArrayRenderTarget;
  constructor(
    private renderer: WebGLRenderer,
    private size: number,
  ) {
    this.rt = new WebGLArrayRenderTarget(size, size, SHADOW_LAYERS, { type: HalfFloatType, format: RGFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.rt.texture.wrapS = this.rt.texture.wrapT = ClampToEdgeWrapping;
  }

  get texture() {
    return this.rt.texture;
  }

  async bake(ctx: EarthCtx, casters: Object3D[], rects: Vector4[]) {
    const { renderer, size: n, rt } = this;
    const opts = { type: FloatType, format: RGFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false } as const;
    const ping = [new WebGLRenderTarget(n, BAND, opts), new WebGLRenderTarget(n, BAND, opts)];
    const tops = new WebGLRenderTarget(n, BAND, { ...opts, format: RedFormat, depthBuffer: true });
    const start = passMaterial(START_FRAG, {
      tInner: { value: ctx.height.inner }, tOuter: { value: ctx.height.outer }, tCasters: { value: tops.texture }, tShadow: { value: rt.texture },
      uRect: { value: new Vector4() }, uFrom: { value: new Vector4() }, uLayer: { value: -1 },
    });
    const sweep = passMaterial(SWEEP_FRAG, { tSrc: { value: null }, uStep: { value: new Vector2() }, uDrop: { value: new Vector2() } });
    const store = passMaterial(STORE_FRAG, { tSrc: { value: null }, uRow: { value: 0 } });
    const caster = new ShaderMaterial({
      uniforms: { uRect: { value: new Vector4() } }, vertexShader: CASTER_VERT,
      fragmentShader: "varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }", side: DoubleSide, blending: NoBlending,
    });
    await compiled(renderer, ctx.breathe, [start, sweep, store]);
    const batch = new BatchedMesh(1, 3, 0, caster);
    batch.addInstance(batch.addGeometry(screenTriangle));
    await compiled(renderer, ctx.breathe, [caster], (m) => [new Mesh(screenTriangle, m), new InstancedMesh(screenTriangle, m, 1), batch]);
    batch.dispose();
    await ctx.breathe();
    // Borrow the casters without taking them from their parents: a scene that only lists them.
    const scene = new Scene();
    scene.children = casters;
    scene.overrideMaterial = caster;
    for (const c of casters) c.updateWorldMatrix(true, true);
    const camera = new OrthographicCamera(-1e5, 1e5, 1e5, -1e5, 0, 2e5);
    camera.position.y = 1e5;
    camera.rotation.x = -Math.PI / 2;
    camera.updateMatrixWorld();

    // Their first draw uploads them (~20 ms for the whole city): one at a time.
    for (const c of casters) {
      scene.children = [c];
      offscreen(renderer, () => (renderer.setRenderTarget(tops), renderer.render(scene, camera)));
      await ctx.breathe();
    }
    scene.children = casters;

    for (const k of ORDER) {
      const L = LAYERS[k], texel = L.size / n, u0 = L.u - L.size / 2, v0 = L.v - L.size / 2, withCasters = L.casters && casters.length > 0;
      for (let row = 0; row < n; row += BAND) {
        const rows = Math.min(BAND, n - row);
        offscreen(renderer, () => {
          if (withCasters) {
            caster.uniforms.uRect.value.set(u0, v0 + row * texel, 1 / L.size, 1 / (BAND * texel));
            renderer.setRenderTarget(tops);
            renderer.clear(true, true, false);
            renderer.render(scene, camera);
          }
          start.uniforms.uRect.value.set(u0, v0 + row * texel, texel, withCasters ? 1 : 0);
          start.uniforms.uLayer.value = L.from;
          if (L.from >= 0) start.uniforms.uFrom.value.copy(rects[L.from]);
          pass(renderer, start, ping[0]);
          let at = 0;
          for (let i = 0; i < L.passes; i++) {
            const step = 1 << i;
            sweep.uniforms.tSrc.value = ping[at].texture;
            sweep.uniforms.uStep.value.set(step, n);
            sweep.uniforms.uDrop.value.set(step * texel * tan, step * texel);
            at = 1 - at;
            pass(renderer, sweep, ping[at]);
          }
          store.uniforms.tSrc.value = ping[at].texture;
          store.uniforms.uRow.value = row;
          rt.viewport.set(0, row, n, rows);
          pass(renderer, store, rt, k);
        });
        if (row % (BAND * 3) === 0) await nextFrame();
        await ctx.breathe();
      }
      rects[k].set(u0, v0, 1 / L.size, texel);
    }
    rt.viewport.set(0, 0, n, n);
    scene.children = [];
    for (const t of [...ping, tops]) t.dispose();
    for (const m of [start, sweep, store, caster]) m.dispose();
  }

  dispose() {
    this.rt.dispose();
  }
}

/**
 * The ship's own shadow: its silhouette from the sun in a 1024² target fitted
 * round it, with mip levels. A higher mip is a softer edge, so the shadow
 * sharpens as she comes down, for one fetch per pixel.
 */
const CASTER_LAYER = 21;
export class ShipShadow {
  private rt = new WebGLRenderTarget(1024, 1024, { type: HalfFloatType, format: RGFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: true });
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: ShaderMaterial;
  private box = new Box3();
  private part = new Box3();
  private sphere = new Sphere();
  private scanned = 0;
  private who: Object3D | null = null;
  private offset = new Vector3();
  private radius = 1;

  constructor(
    private renderer: WebGLRenderer,
    private pos: Vector4,
  ) {
    this.rt.texture.wrapS = this.rt.texture.wrapT = ClampToEdgeWrapping;
    this.material = new ShaderMaterial({
      uniforms: { uPos: { value: pos }, uSun: { value: EARTH.sun } },
      vertexShader: /* glsl */ `
        uniform vec4 uPos;
        uniform vec3 uSun;
        varying float vZ;
        void main() {
          vec4 wp = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp;
          vZ = dot(wp.xyz - uPos.xyz, uSun);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: "varying float vZ; void main() { gl_FragColor = vec4(1.0, vZ, 0.0, 1.0); }",
      side: DoubleSide,
      blending: NoBlending,
    });
    this.scene.overrideMaterial = this.material;
    this.scene.matrixWorldAutoUpdate = false;
    this.camera.layers.set(CASTER_LAYER);
  }

  get texture() {
    return this.rt.texture;
  }

  compile(breathe: () => Promise<void>) {
    return compiled(this.renderer, breathe, [this.material]);
  }

  /** Solid parts only: no flames, glows or glass. Measured in the ship's own frame, so turning doesn't resize it. */
  private scan(who: Object3D) {
    this.box.makeEmpty();
    who.updateWorldMatrix(true, true);
    who.traverseVisible((o) => {
      const m = o as Mesh, mat = m.material as Material | undefined;
      const solid = m.isMesh && !!mat && !Array.isArray(mat) && !mat.transparent && mat.depthWrite && mat.visible;
      if (!solid) return void o.layers.disable(CASTER_LAYER);
      o.layers.enable(CASTER_LAYER);
      this.box.union(this.part.setFromObject(m));
    });
    this.box.getBoundingSphere(this.sphere);
    this.radius = Math.max(1, this.sphere.radius * 1.3);
    this.offset.copy(this.sphere.center);
    who.worldToLocal(this.offset);
  }

  /** Returns the shadow's strength (0: nothing drawn). */
  update(who: Object3D | null, agl: number, time: number): number {
    if (!who || agl > 500) return 0;
    if (who !== this.who || Math.abs(time - this.scanned) > 2) {
      this.scan(who);
      this.who = who;
      this.scanned = time;
    }
    who.updateWorldMatrix(true, true);
    const { camera, renderer, radius: R } = this, c = this.part.min.copy(this.offset);
    who.localToWorld(c);
    this.pos.set(c.x, c.y, c.z, R);
    camera.left = camera.bottom = -R;
    camera.right = camera.top = R;
    camera.far = 4 * R;
    camera.updateProjectionMatrix();
    camera.position.copy(c).addScaledVector(EARTH.sun, 2 * R);
    camera.lookAt(c);
    camera.updateMatrixWorld();
    this.scene.children = [who];
    offscreen(renderer, () => {
      const alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(this.rt);
      renderer.setClearAlpha(0);
      renderer.clear(true, true, false);
      renderer.render(this.scene, camera);
      renderer.setClearAlpha(alpha);
    });
    return 1 - Math.min(1, Math.max(0, (agl - 350) / 150));
  }

  dispose() {
    this.rt.dispose();
    this.material.dispose();
  }
}
