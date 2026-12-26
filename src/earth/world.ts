import { Scene, type Object3D, type PerspectiveCamera, type Vector4, type WebGLRenderer } from "three";
import type { Pass } from "postprocessing";
import { createAirport } from "./airport";
import { createCity } from "./city";
import { createClouds } from "./clouds";
import { Ground } from "./ground";
import { createLandmarks } from "./landmarks";
import { createLight, earthUniforms } from "./light";
import { createNature } from "./nature";
import { TimesSquare } from "./square";
import { SolidHub } from "./solids";
import { createStreet } from "./street";
import { createTerrain } from "./terrain";
import type { EarthCtx, EarthFrame, EarthModule, HeightField } from "./types";
import { createWater } from "./water";
import type { DubaiNavigation } from "./dubai/navigation";

/**
 * The Earth you can enter: its own scene with its own frame (see layout.ts),
 * built in slices while you're still in space. The space scene and this one
 * never draw together: the plasma of entry hides the swap.
 */
export class EarthWorld {
  readonly scene = new Scene();
  readonly terrain = createTerrain();
  readonly city = createCity();
  readonly light = createLight();
  readonly clouds = createClouds();
  readonly water = createWater(this.city);
  readonly nature = createNature();
  readonly landmarks = createLandmarks();
  readonly airport = createAirport();
  readonly square = new TimesSquare();
  readonly street = createStreet(this.city, () => !this.skip.has("square"));
  /** Everything you can hit or stand on. */
  readonly solids = new SolidHub();
  readonly ground = new Ground(this.terrain, this.solids);
  readonly gulfSolids = new SolidHub();
  inDubai = false;
  private gulf: EarthModule[] = [];
  private preparingGulf?: Promise<void>;
  private gulfHeight?: HeightField;
  dubaiMap?: HTMLCanvasElement;
  neighbours?: import("./dubai/neighbours").Neighbours;
  dubaiRoads?: DubaiNavigation;
  private shadowReady = 0;
  /** 0..1 while building; 1 = ready to enter. */
  progress = 0;
  ready = false;
  /** Set while the player is waiting behind the plasma: build in long slices instead of polite ones. */
  hurry = false;
  /** Build time per module (ms), and its longest unbroken slice: hitches show up here. */
  readonly timings: Record<string, { total: number; longest: number }> = {};
  private modules: EarthModule[] = [this.light, this.terrain, this.city, this.landmarks, this.airport, this.square, this.street, this.water, this.nature, this.clouds];

  constructor(
    private renderer: WebGLRenderer,
    private camera: PerspectiveCamera,
    private quality: "high" | "low",
    /** Leave parts out (the lab page). */
    private skip: ReadonlySet<string> = new Set(),
  ) {
    this.city.onShape = (id, scale) => {
      this.light.buildingChanged(id, scale);
      this.water.buildingChanged(id);
    };
  }

  /** Build everything, a few milliseconds at a time (`eager`: flat out, for a loading screen). */
  async build(eager = false) {
    let sliceStart = performance.now(), longest = 0;
    const budget = eager ? 60 : 7;
    const ctx: EarthCtx = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      quality: this.quality,
      height: this.terrain,
      solids: this.solids,
      breathe: async () => {
        const t = performance.now() - sliceStart;
        longest = Math.max(longest, t);
        if (t < (this.hurry ? 40 : budget)) return;
        await new Promise<void>((r) => (eager || this.hurry ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
        sliceStart = performance.now();
      },
    };
    const parts = this.modules.filter((m) => !this.skip.has(m.name));
    const steps = parts.length + 1;
    const run = async (name: string, job: () => Promise<void>) => {
      const t0 = performance.now();
      sliceStart = t0;
      longest = 0;
      await job();
      longest = Math.max(longest, performance.now() - sliceStart);
      this.timings[name] = { total: Math.round(performance.now() - t0), longest: Math.round(longest) };
      this.progress += 1 / steps;
    };
    for (const m of parts) {
      await run(m.name, () => m.init(ctx));
      if (m.object) this.scene.add(m.object);
      if (m.solids) this.solids.add(m.solids);
    }
    await run("shadows", () => this.light.bakeShadows(ctx, this.casters()));
    this.modules = parts;
    this.progress = 1;
    this.ready = true;
  }

  private casters(): Object3D[] {
    return this.modules.filter((m) => !this.skip.has(m.name)).flatMap((m) => m.shadowCasters?.() ?? []);
  }

  /** Build the second region only for a flight that visits it. Keep both local coordinate frames small. */
  prepareDubai() {
    return this.preparingGulf ??= this.buildDubai().catch(error => {
      this.preparingGulf = undefined;
      throw error;
    });
  }

  private async buildDubai() {
    const [{ createDubai, paintDubai, DubaiNavigation }, { createDubaiLandmarks }] = await Promise.all([
      import("./dubai"), import("./dubai/landmarks"),
    ]);
    const district = createDubai(), landmarks = createDubaiLandmarks();
    const height: HeightField = {
      region: "dubai", inner: this.terrain.inner, outer: this.terrain.outer,
      heightAt: (x, z) => district.heightAt(x, z),
      normalAt: (x, z, out) => out.set(district.heightAt(x-1,z)-district.heightAt(x+1,z), 2,
        district.heightAt(x,z-1)-district.heightAt(x,z+1)).normalize(),
      forestAt: () => 0,
    };
    let started = performance.now();
    const ctx: EarthCtx = {
      renderer: this.renderer, scene: this.scene, camera: this.camera, quality: this.quality,
      solids: this.gulfSolids, height,
      breathe: async () => {
        if (performance.now() - started < 6) return;
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        started = performance.now();
      },
    };
    const modules = [district, landmarks];
    try {
      for (const part of modules) {
        await part.init(ctx);
        await this.renderer.compileAsync(part.object, this.camera, this.scene);
      }
      const chart = document.createElement("canvas");
      chart.width = chart.height = 1536;
      const pen = chart.getContext("2d")!;
      pen.setTransform(1536/20000, 0, 0, 1536/20000, 768, 768);
      paintDubai(pen);
      await ctx.breathe();
      this.neighbours = district.neighbours;
      this.dubaiRoads = new DubaiNavigation();
      this.dubaiMap = chart;
    } catch (error) {
      for (const part of modules) part.dispose();
      throw error;
    }
    for (const part of modules) {
      part.object.visible = false;
      this.scene.add(part.object);
      this.gulfSolids.add(part.solids);
    }
    this.gulfHeight = height;
    this.gulf = modules;
  }

  setDubai(active: boolean) {
    if (this.inDubai === active) return;
    if (active && !this.gulfHeight) throw new Error("Dubai is still loading");
    this.inDubai = active;
    this.ground.height = active ? this.gulfHeight! : this.terrain;
    this.solids.region = active ? this.gulfSolids : undefined;
    for (const part of this.modules) {
      if (part.object && part !== this.light && part !== this.clouds) part.object.visible = !active;
    }
    for (const part of this.gulf) part.object!.visible = active;
    const ny = (earthUniforms.eShadowTexel.value as Vector4[])[0];
    if (active) this.shadowReady = ny.w;
    ny.w = active ? 0 : this.shadowReady;
  }

  get passes(): Pass[] {
    return this.modules.flatMap((m) => m.passes ?? []);
  }

  update(f: EarthFrame) {
    if (this.inDubai) {
      this.light.update(f);
      for (const part of this.gulf) part.update(f);
      this.clouds.update(f);
      return;
    }
    for (const m of this.modules) m.update(f);
  }

  dispose() {
    for (const m of this.gulf) m.dispose();
    for (const m of this.modules) m.dispose();
  }
}
