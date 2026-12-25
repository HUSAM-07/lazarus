import { Group, type IUniform, type Mesh, type Texture, type Vector3 } from "three";
import { graded, gradedHeight, inland, mountain, riverDistance } from "../layout";
import type { EarthCtx, EarthFrame, EarthModule, HeightField } from "../types";
import { Baker, bakeTargets, compile, type Baked } from "./bake";
import { bakeDetail, DETAIL_DRAWS } from "./detail";
import { Field } from "./field";
import type { Landscape } from "./landscape";
import { terrainMaterial } from "./material";
import { parkTexture } from "./parkMap";
import { Patches } from "./mesh";
import { createParkWorks } from "./parkWorks";
import { createQuays } from "./quay";

export { LAKES, lakeLevel } from "./park";
export { RIVER_LEVEL, riverLevel } from "./river";
export { HEIGHT_GLSL, NOISE_GLSL, TURF_GLSL } from "./glsl";

export interface Terrain extends EarthModule, HeightField {
  /** The ground's own mesh (its `uClear` uniform picks the squares), once built. */
  readonly ground: Mesh | null;
  /** (woods, drainage, open sky, scree) 0..1 over `innerSize`, row 0 = north; mipmapped. */
  readonly mask: Texture;
  /** dh/dx, dh/dz over `innerSize`, in bytes: read with `tUnslope` (SLOPE_GLSL); mipmapped. */
  readonly slope: Texture;
  /** `tInner`, `tOuter` for shaders that include NOISE_GLSL + HEIGHT_GLSL. */
  readonly heightUniforms: Record<string, IUniform>;
  /** Those plus `tInnerSlope`, `tInnerMask`, `tGrain` and `tDetail`: everything TURF_GLSL and its inputs need. Ready after `init`. */
  readonly surfaceUniforms: Record<string, IUniform>;
}

/** Before the ground is built (or if it's left out): the plan alone, so nobody falls through the world. */
function planHeight(x: number, z: number) {
  const d = inland(x, z);
  if (d < 0) return Math.max(-60, d * 0.045);
  const wild = Math.min(0.05 * d, 4) + d * 0.004 + mountain(x, z) * 1500, g = graded(x, z), r = riverDistance(x, z);
  const h = wild + (gradedHeight(x, z) - wild) * g;
  return r < 60 ? Math.min(h, r < 0 ? -3 : r * 0.3) : h;
}

/** The solver runs beside the game, started as soon as the Earth is asked for. */
function solve(quick: boolean, innerN: number): Promise<Landscape> {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return new Promise<Landscape>((done, fail) => {
    w.onmessage = (e: MessageEvent<Landscape>) => done(e.data);
    w.onerror = (e) => fail(new Error(`terrain worker: ${e.message}`));
    w.postMessage({ quick, innerN, file: new URL(`${import.meta.env.BASE_URL}earth/land.bin`, location.href).href });
  }).finally(() => w.terminate());
}

export function createTerrain(): Terrain {
  const field = new Field();
  const object = new Group();
  let quays: ReturnType<typeof createQuays> | null = null, works: ReturnType<typeof createParkWorks> | null = null;
  let targets: Baked | null = null, patches: Patches | null = null, detail: ReturnType<typeof bakeDetail> | null = null;
  let ready = false, size = { inner: 4096, outer: 2048, mask: 2048, outerSlope: 2048 };
  const maps = () => (targets ??= bakeTargets(size.inner, size.outer, size.mask, size.outerSlope));
  return {
    name: "terrain",
    object,
    get ground() {
      return patches?.mesh ?? null;
    },
    get inner() {
      return maps().inner.texture;
    },
    get outer() {
      return maps().outer.texture;
    },
    get mask() {
      return maps().innerMask.texture;
    },
    get slope() {
      return maps().innerSlope.texture;
    },
    get heightUniforms() {
      return { tInner: { value: maps().inner.texture }, tOuter: { value: maps().outer.texture } };
    },
    get surfaceUniforms() {
      return { ...this.heightUniforms, tInnerSlope: { value: maps().innerSlope.texture }, tInnerMask: { value: maps().innerMask.texture }, tDetail: { value: detail?.target.texture ?? null }, tGrain: { value: detail?.noise.texture ?? null }, tPark: { value: parkTexture } };
    },
    heightAt: (x, z) => (ready ? field.height(x, z) : planHeight(x, z)),
    dryRadius: (x, z) => patches?.dryRadius(x, z) ?? 0,
    normalAt: (x, z, out: Vector3) => (ready ? field.normal(x, z, out) : out.set(0, 1, 0)),
    forestAt: (x, z) => (ready ? field.forestAt(x, z) : 0),
    async init(ctx: EarthCtx) {
      const low = ctx.quality === "low";
      if (low && !targets) size = { inner: 2048, outer: 1024, mask: 1024, outerSlope: 1024 };
      field.step = low ? 2 : 1;
      const bones = solve(low, size.inner);
      detail = bakeDetail(ctx.renderer, low ? 512 : 768);
      await compile(ctx.renderer, [detail.material]);
      await ctx.breathe();
      ctx.renderer.initRenderTarget(detail.target);
      ctx.renderer.initRenderTarget(detail.noise);
      await ctx.breathe();
      for (let i = 0; i < DETAIL_DRAWS; i++) {
        detail.draw(i);
        await ctx.breathe();
      }
      detail.done();
      const t = maps(), baker = new Baker(ctx.renderer, ctx.breathe);
      let land: Landscape | null = null;
      void bones.then((l) => (land = l), () => {});
      // Waiting is not working: keep handing frames over until the worker is done.
      while (!land) await Promise.race([bones, new Promise((r) => setTimeout(r, 4))]).then(ctx.breathe);
      (parkTexture.image.data as Uint8Array).set((land as Landscape).park.map);
      parkTexture.needsUpdate = true;
      ctx.renderer.initTexture(parkTexture);
      await ctx.breathe();
      await baker.run(land, t, field, low ? 80 : 160);
      baker.dispose();
      const material = terrainMaterial(
        { inner: t.inner.texture, outer: t.outer.texture, innerSlope: t.innerSlope.texture, outerSlope: t.outerSlope.texture, innerMask: t.innerMask.texture, outerMask: t.outerMask.texture, detail: detail.target.texture, noise: detail.noise.texture, park: parkTexture },
        low,
      );
      patches = new Patches(material, field.step);
      await patches.measure(field, ctx.breathe);
      await ctx.breathe();
      quays = createQuays(field);
      await ctx.breathe();
      works = createParkWorks(field);
      await ctx.breathe();
      await compile(ctx.renderer, [material, ...quays.materials, works.material], ctx.camera);
      await ctx.breathe();
      object.add(patches.mesh, quays.object, works.object);
      ready = true;
    },
    update(f: EarthFrame) {
      if (!patches) return;
      quays?.update(f);
      works?.update(f);
      patches.update(f.camera);
      (patches.mesh.material as ReturnType<typeof terrainMaterial>).uniforms.uClear.value = patches.clearance;
    },
    dispose() {
      patches?.dispose();
      quays?.dispose();
      works?.dispose();
      (patches?.mesh.material as ReturnType<typeof terrainMaterial> | undefined)?.dispose();
      detail?.target.dispose();
      detail?.noise.dispose();
      if (targets) for (const t of Object.values(targets)) t.dispose();
    },
  };
}
