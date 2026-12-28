import {
  BatchedMesh, ClampToEdgeWrapping, Color, DataTexture, DoubleSide, FloatType, HalfFloatType, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, NoBlending, OrthographicCamera, RedFormat, RGFormat,
  Scene, ShaderMaterial, Sphere, Box3, Matrix4, Vector2, Vector3, Vector4, WebGLArrayRenderTarget, WebGLRenderTarget, type Material, type Object3D, type WebGLRenderer,
} from "three";
import { EARTH, FIELD, fromGrid, GRID } from "../layout";
import type { EarthCtx } from "../types";
import { SHADOW_LAYERS, SUN_FLAT } from "./glsl";
import { compiled, nextFrame, offscreen, pass, passMaterial, screenTriangle } from "./gpu";
import { cityCaster, ShadowRows, STRIP_HEIGHT, STRIP_ROWS, type ShadowStripJob } from "./shadowRows";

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
 * Six maps on five sheets of an array texture. Manhattan has two, laid slantwise: every row still runs towards the sun, but starts
 * a little further along than the row before, so the map leans with the island (its axis is 44° off the sun's) and
 * wastes nothing on the rivers: 1.9 × 1.75 m a texel (towards the sun × across), tip to tip. Then the airfield (2.0 × 0.8 m), the boroughs and Jersey's
 * shore (6.7 × 6.7 m); and, side by side on the last sheet, the detailed square and the far country (40 × 17 and 293 × 117 m:
 * coarser towards the sun, where the maps are straight ramps anyway). Finer ones start from coarser ones, so what
 * stands outside a map still darkens it.
 */
const tan = EARTH.sun.y / Math.hypot(EARTH.sun.x, EARTH.sun.z);
const along = (x: number, z: number) => x * SUN_FLAT.x + z * SUN_FLAT.y;
const across = (x: number, z: number) => -x * SUN_FLAT.y + z * SUN_FLAT.x;
export interface ShadowLayer {
  /** Middle (metres towards the sun, metres across), and size in each. */
  u: number;
  v: number;
  su: number;
  sv: number;
  /** How far each metre across moves the start of a row towards the sun. */
  lean: number;
  passes: number;
  from: number;
  casters: boolean;
}
/** One region's six maps. `eLand` (glsl.ts) reads 0 and 1 as neighbours sharing a lean, then 2, 3 and the two wide ones. */
export interface ShadowPlan {
  layers: readonly ShadowLayer[];
  /** Nothing but the casters stands in the sun's way: leave the terrain out. */
  flat?: boolean;
}
/** Metres towards the sun per metre across, going up an avenue. */
const LEAN = along(GRID.sin, -GRID.cos) / across(GRID.sin, -GRID.cos);
const island = (v: number): ShadowLayer => {
  // The middle of the island (e = 140) at this v.
  const o = fromGrid(0, 140), v0 = across(o.x, o.z);
  return { u: along(o.x, o.z) + (v - v0) * LEAN, v, su: 3480, sv: 4000, lean: LEAN, passes: 10, from: 3, casters: true };
};
const BATTERY = across(GRID.x, GRID.z);
const LAYERS: ShadowLayer[] = [
  island(BATTERY + 1700),
  island(BATTERY + 5685),
  { u: along(FIELD.center.x, FIELD.center.z), v: across(FIELD.center.x, FIELD.center.z), su: 3640, sv: 1760, lean: 0, passes: 10, from: 3, casters: true },
  { u: along(500, 0), v: across(500, 0), su: 12000, sv: 15000, lean: 0, passes: 9, from: 4, casters: true },
  { u: 0, v: 0, su: 36000, sv: 36000, lean: 0, passes: 10, from: 5, casters: false },
  { u: 0, v: 0, su: EARTH.outerSize, sv: EARTH.outerSize, lean: 0, passes: 7, from: -1, casters: false },
];
export const NEW_YORK_SHADOWS: ShadowPlan = { layers: LAYERS };
/** Coarse to fine. */
const ORDER = [5, 4, 3, 0, 1, 2];
const BAND = 256;
/** Which sheet a map is on, and where: the last two have half of one each. */
const place = (k: number) => (k < 4 ? { sheet: k, part: 1, at: 0 } : { sheet: 4, part: 0.5, at: (k - 4) * 0.5 });
/** Casters' heights are drawn with this vertical range (m). */
const TOP = 5000;

const CASTER_VERT = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
uniform vec4 uRect;
uniform float uLean;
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
  p.x -= uLean * p.y;
  gl_Position = vec4((p - uRect.xy) * uRect.zw * 2.0 - 1.0, -wp.y / ${TOP.toFixed(1)}, 1.0);
}`;

const START_FRAG = /* glsl */ `
uniform sampler2D tInner;
uniform sampler2D tOuter;
uniform sampler2D tCasters;
uniform sampler2D tFixed;
uniform int uHasFixed;
uniform int uFirstRow;
uniform highp sampler2DArray tShadow;
uniform vec4 uRect;   // u0, v0 of this band, metres per texel each way
uniform vec3 uKind;   // lean, 1: has casters, half a texel along for the wide maps
uniform vec2 uPart;   // where on its sheet the coarser map lies: width, start
uniform vec4 uFrom;   // the coarser layer: u0, v0, 1/size each way (none of those lean)
uniform float uFromTexel;
uniform float uLayer; // its sheet (−1: none)
float landAt(vec2 q) {
  vec2 xz = vec2(q.x * ${SUN_FLAT.x} - q.y * ${SUN_FLAT.y}, q.x * ${SUN_FLAT.y} + q.y * ${SUN_FLAT.x});
  vec2 a = xz / ${EARTH.innerSize.toFixed(1)} + 0.5, b = xz / ${EARTH.outerSize.toFixed(1)} + 0.5;
  bool inside = max(abs(a.x - 0.5), abs(a.y - 0.5)) < 0.499;
  return max(inside ? textureLod(tInner, a, 0.0).r : textureLod(tOuter, b, 0.0).r, 0.0);
}
float castingHeight(ivec2 p) {
  float h = texelFetch(tCasters, p, 0).r;
  return uHasFixed == 0 ? h : max(h, texelFetch(tFixed, p, 0).r);
}
void main() {
  vec2 q = uRect.xy + gl_FragCoord.xy * uRect.zw;
  q.x += uKind.x * q.y;
  float h = landAt(q);
  // Long texels: a crest half-way to the next one counts as well.
  if (uKind.z > 0.0) h = max(h, landAt(q + vec2(uKind.z, 0.0)) - uKind.z * ${tan.toFixed(6)});
  if (uKind.y > 0.0) {
    // A lamp post caught by one row of texels would cast the shadow of a wall: things one row wide cast none.
    ivec2 c = ivec2(gl_FragCoord.xy);
    float top = castingHeight(c);
    int bandRow = (c.y + uFirstRow) & ${BAND - 1};
    if (bandRow > 0 && bandRow < ${BAND - 1}) top = min(top, max(castingHeight(c - ivec2(0, 1)), castingHeight(c + ivec2(0, 1))));
    h = max(h, top);
  }
  vec2 s = vec2(h, 0.0);
  if (uLayer >= 0.0) {
    vec2 k = (q - uFrom.xy) * uFrom.zw;
    vec2 c = textureLod(tShadow, vec3(clamp(k.x, 0.001, 0.999) * uPart.x + uPart.y, k.y, uLayer), 0.0).rg;
    // Only what is well beyond the coarse map's own roughness: nearer things are in this map, sharper.
    c.r -= uFromTexel * 0.3;
    if (c.g > uFromTexel * 5.0 && c.r > s.r) s = c;
  }
  gl_FragColor = vec4(s, 0.0, 1.0);
}`;

const SWEEP_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform ivec2 uStep; // texels towards the sun, map width
uniform int uTaps;
uniform vec2 uDrop;  // the ray's fall and length over that
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 a = texelFetch(tSrc, p, 0).rg;
  for (int i = 1; i < 4; i++) {
    int along = i * uStep.x;
    if (i >= uTaps || p.x + along >= uStep.y) break;
    vec2 b = texelFetch(tSrc, p + ivec2(along, 0), 0).rg + float(i) * vec2(-uDrop.x, uDrop.y);
    if (b.r > a.r) a = b;
  }
  gl_FragColor = vec4(a, 0.0, 1.0);
}`;

const STORE_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uAt;
void main() { gl_FragColor = vec4(texelFetch(tSrc, ivec2(gl_FragCoord.xy) - ivec2(uAt), 0).rg, 0.0, 1.0); }`;

export class StaticShadows {
  private rt: WebGLArrayRenderTarget;
  private rows?: ShadowRows;
  private patch?: (job: ShadowStripJob) => void;
  private kept: { dispose(): void }[] = [];
  constructor(
    private renderer: WebGLRenderer,
    /** Texels towards the sun, and across. Fewer the first way: along it a shadow is a straight ramp, which filtering gives back whole. */
    private size: readonly [number, number],
    private plan: ShadowPlan = NEW_YORK_SHADOWS,
  ) {
    this.rt = new WebGLArrayRenderTarget(size[0], size[1], SHADOW_LAYERS - 1, { type: HalfFloatType, format: RGFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.rt.texture.wrapS = this.rt.texture.wrapT = ClampToEdgeWrapping;
  }

  get texture() {
    return this.rt.texture;
  }

  async bake(ctx: EarthCtx, casters: Object3D[], rects: Vector4[], texels: Vector4[]) {
    const { renderer, rt } = this, [n, m] = this.size, { layers, flat } = this.plan;
    const level = flat ? new DataTexture(new Uint8Array(4), 1, 1) : undefined;
    if (level) level.needsUpdate = true, this.kept.push(level);
    const opts = { type: FloatType, format: RGFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false } as const;
    const ping = [new WebGLRenderTarget(n, BAND, opts), new WebGLRenderTarget(n, BAND, opts)];
    const tops = new WebGLRenderTarget(n, BAND, { ...opts, format: RedFormat, depthBuffer: true });
    const start = passMaterial(START_FRAG, {
      tInner: { value: level ?? ctx.height.inner }, tOuter: { value: level ?? ctx.height.outer }, tCasters: { value: tops.texture }, tShadow: { value: rt.texture },
      tFixed: { value: tops.texture }, uHasFixed: { value: 0 }, uFirstRow: { value: 0 },
      uRect: { value: new Vector4() }, uKind: { value: new Vector3() }, uPart: { value: new Vector2(1, 0) }, uFrom: { value: new Vector4() }, uFromTexel: { value: 0 }, uLayer: { value: -1 },
    });
    const sweep = passMaterial(SWEEP_FRAG, { tSrc: { value: null }, uTaps: { value: 2 }, uStep: { value: new Vector2() }, uDrop: { value: new Vector2() } });
    const store = passMaterial(STORE_FRAG, { tSrc: { value: null }, uAt: { value: new Vector2() } });
    const caster = new ShaderMaterial({
      uniforms: { uRect: { value: new Vector4() }, uLean: { value: 0 } }, vertexShader: CASTER_VERT,
      fragmentShader: "varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }", side: DoubleSide, blending: NoBlending,
    });
    const batch = new BatchedMesh(1, 3, 0, caster);
    batch.addInstance(batch.addGeometry(screenTriangle));
    // Three also keys the depth shader on normals and per-instance
    // colours. Include the actual building formats before rendering a
    // shadow strip, so first use doesn't block on a second GPU link.
    const normal=screenTriangle.clone();
    normal.computeVertexNormals();
    const plain=new InstancedMesh(screenTriangle,caster,1);
    const lit=new InstancedMesh(normal,caster,1);
    const tinted=new InstancedMesh(normal,caster,1);
    tinted.setColorAt(0,new Color());
    try{
      // Queue all variants before waiting on the driver for the first one.
      await compiled(renderer, ctx.breathe, [start, sweep, store, caster], m=>m === caster ? [
        new Mesh(screenTriangle,m),new Mesh(normal,m),plain,lit,tinted,batch,
      ] : [new Mesh(screenTriangle,m)]);
    }finally{
      plain.dispose();lit.dispose();tinted.dispose();normal.dispose();batch.dispose();
    }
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

    // A background Gulf bake can overlap normal rendering. Only force
    // hidden LODs on during the synchronous depth draw, never across a yield.
    const hidden:Object3D[]=[];
    const drawCasters=()=>{
      if(flat)for(const c of scene.children)if(!c.visible){hidden.push(c);c.visible=true;}
      try { renderer.render(scene,camera); }
      finally {
        for(const c of hidden)c.visible=false;
        hidden.length=0;
      }
    };
    // Their first draw uploads them (~20 ms for the whole city): one at a time.
    for (const c of casters) {
      scene.children = [c];
      offscreen(renderer, () => (renderer.setRenderTarget(tops), drawCasters()));
      await ctx.breathe();
    }
    scene.children = casters;

    for (const k of ORDER) {
      const L = layers[k], { sheet, part, at: left } = place(k), wide = n * part, tu = L.su / wide, tv = L.sv / m, u0 = L.u - L.lean * L.v - L.su / 2, v0 = L.v - L.sv / 2, withCasters = L.casters && casters.length > 0;
      for (let row = 0; row < m; row += BAND) {
        const rows = Math.min(BAND, m - row);
        offscreen(renderer, () => {
          if (withCasters) {
            caster.uniforms.uRect.value.set(u0, v0 + row * tv, 1 / L.su, 1 / (BAND * tv));
            caster.uniforms.uLean.value = L.lean;
            renderer.setRenderTarget(tops);
            renderer.clear(true, true, false);
            drawCasters();
          }
          start.uniforms.uRect.value.set(u0, v0 + row * tv, tu, tv);
          start.uniforms.uKind.value.set(L.lean, withCasters ? 1 : 0, part < 1 ? tu / 2 : 0);
          const from = place(L.from);
          start.uniforms.uLayer.value = L.from < 0 ? -1 : from.sheet;
          start.uniforms.uPart.value.set(from.part, from.at);
          if (L.from >= 0) start.uniforms.uFrom.value.copy(rects[L.from]), (start.uniforms.uFromTexel.value = Math.min(texels[L.from].y, texels[L.from].z));
          pass(renderer, start, ping[0]);
          let at = 0;
          for (let i = 0; i < L.passes; i++) {
            const step = 1 << i;
            sweep.uniforms.tSrc.value = ping[at].texture;
            sweep.uniforms.uStep.value.set(step, wide);
            sweep.uniforms.uDrop.value.set(step * tu * tan, step * tu);
            at = 1 - at;
            pass(renderer, sweep, ping[at]);
          }
          store.uniforms.tSrc.value = ping[at].texture;
          store.uniforms.uAt.value.set(left * n, row);
          rt.viewport.set(left * n, row, wide, rows);
          pass(renderer, store, rt, sheet);
        });
        if (row % (BAND * 3) === 0 && !ctx.fastStart?.()) await nextFrame();
        await ctx.breathe();
      }
      rects[k].set(u0, v0, 1 / L.su, 1 / L.sv);
      texels[k].set(L.lean, tu, tv, 1);
    }
    rt.viewport.set(0, 0, n, m);
    scene.children = [];
    for (const t of [...ping, tops]) t.dispose();
    const crowd = cityCaster(casters);
    if (!crowd) {
      for (const material of [start, sweep, store, caster]) material.dispose();
      return;
    }
    const rows = this.rows = new ShadowRows(crowd, casters.filter((o) => o !== crowd), caster, layers as ShadowLayer[], n, m, tan);
    await rows.index(ctx.breathe);
    const work = [new WebGLRenderTarget(n, STRIP_HEIGHT, opts), new WebGLRenderTarget(n, STRIP_HEIGHT, opts)];
    const liveTops = new WebGLRenderTarget(n, STRIP_HEIGHT, { ...opts, format: RedFormat, depthBuffer: true });
    this.kept.push(...work, liveTops, start, sweep, store, caster);
    for (const scratch of [...work, liveTops]) {
      renderer.initRenderTarget(scratch);
      await ctx.breathe();
    }
    start.uniforms.tCasters.value = liveTops.texture;
    start.uniforms.uHasFixed.value = 1;
    const cut = (t: WebGLRenderTarget, x: number, right: number) => {
      t.scissor.set(x, 0, right - x, STRIP_HEIGHT);
      t.scissorTest = true;
    };
    this.patch = (job) => {
      const { row, layer: k, left, right } = job, l = layers[k], tu = l.su / n, tv = l.sv / m;
      const base = rects[k], v0 = base.y + (row - 1) * tv, reach = 1 << l.passes;
      const region = rows.getScene(job);
      const initialRight = Math.min(n, right + reach - 1);
      offscreen(renderer, () => {
        caster.uniforms.uRect.value.set(base.x, v0, 1 / l.su, 1 / (STRIP_HEIGHT * tv));
        caster.uniforms.uLean.value = l.lean;
        if (region.newFixed) {
          renderer.setRenderTarget(region.fixed);
          renderer.clear(true, true, false);
          scene.children = rows.fixedScene(k, row);
          renderer.render(scene, camera);
        }
        cut(liveTops, left, initialRight);
        renderer.setRenderTarget(liveTops);
        renderer.clear(true, true, false);
        scene.children = [region.moving];
        renderer.render(scene, camera);
        scene.children = [];
        start.uniforms.tFixed.value = region.fixed.texture;
        start.uniforms.uFirstRow.value = row - 1;
        start.uniforms.uRect.value.set(base.x, v0, tu, tv);
        start.uniforms.uKind.value.set(l.lean, 1, 0);
        const from = place(l.from);
        start.uniforms.uPart.value.set(from.part, from.at);
        start.uniforms.uLayer.value = from.sheet;
        start.uniforms.uFrom.value.copy(rects[l.from]);
        start.uniforms.uFromTexel.value = Math.min(texels[l.from].y, texels[l.from].z);
        cut(work[0], left, initialRight);
        pass(renderer, start, work[0]);
        let at = 0;
        // Four adjacent intervals per pass halves render-target switches on tile-based GPUs.
        for (let i = 0; i < l.passes; i += 2) {
          const step = 1 << i;
          const taps = i + 1 < l.passes ? 4 : 2;
          sweep.uniforms.tSrc.value = work[at].texture;
          sweep.uniforms.uTaps.value = taps;
          sweep.uniforms.uStep.value.set(step, n);
          sweep.uniforms.uDrop.value.set(step * tu * tan, step * tu);
          at = 1 - at;
          // A texel only depends on its up-sun neighbours. The halo shrinks at each level of the prefix maximum.
          cut(work[at], left, Math.min(n, right + reach - taps * step));
          pass(renderer, sweep, work[at]);
        }
        store.uniforms.tSrc.value = work[at].texture;
        store.uniforms.uAt.value.set(0, row - 1);
        rt.viewport.set(left, row, right - left, Math.min(STRIP_ROWS, m - row));
        pass(renderer, store, rt, k);
        rt.viewport.set(0, 0, n, m);
      });
      rows.finish(job);
    };
  }

  buildingChanged(id: number, scale: number) {
    this.rows?.change(id, scale);
  }

  update() {
    if (!this.rows?.pending || !this.patch) return false;
    // At most two small GPU strips enter the queue in a frame; coalesce all intermediate simulation steps.
    for (let i = 0; i < 2; i++) {
      const job = this.rows.take();
      if (!job) break;
      this.patch(job);
    }
    return this.rows.pending;
  }

  dispose() {
    this.rows?.dispose();
    for (const resource of this.kept) resource.dispose();
    this.rows = undefined;
    this.patch = undefined;
    this.kept.length = 0;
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

  private cachedRigid: Object3D | null = null;
  private cachedMatrix = new Matrix4();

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
    if (!who || !who.visible || agl > 500) return 0;
    const rigid = who.userData.rigidShadow === true;
    if (who !== this.who || (!rigid && Math.abs(time - this.scanned) > 2)) {
      this.cachedRigid = null;
      this.scan(who);
      this.who = who;
      this.scanned = time;
    }
    who.updateWorldMatrix(true, true);
    const strength = 1 - Math.min(1, Math.max(0, (agl - 350) / 150));
    const { camera, renderer, radius: R } = this;
    const center = this.part.min.copy(this.offset).applyMatrix4(who.matrixWorld);
    this.pos.set(center.x, center.y, center.z, R);
    // A rigid silhouette moves with this uniform. Only a turn or a change in scale
    // changes the sun-space image; tiny attitude changes accumulate against the last bake.
    if (rigid) {
      if (this.cachedRigid === who && this.sameOrientationAndScale(who.matrixWorld)) return strength;
      this.cachedRigid = who;
      this.cachedMatrix.copy(who.matrixWorld);
    } else this.cachedRigid = null;
    camera.left = camera.bottom = -R;
    camera.right = camera.top = R;
    camera.far = 4 * R;
    camera.updateProjectionMatrix();
    camera.position.copy(center).addScaledVector(EARTH.sun, 2 * R);
    camera.lookAt(center);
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
    return strength;
  }

  private sameOrientationAndScale(matrix: Matrix4) {
    const a = matrix.elements, b = this.cachedMatrix.elements;
    for (let column = 0; column < 3; column++) {
      for (let row = 0; row < 3; row++) {
        const i = 4 * column + row;
        if (Math.abs(a[i] - b[i]) > 0.0005) return false;
      }
    }
    return true;
  }

  dispose() {
    this.rt.dispose();
    this.material.dispose();
  }
}
