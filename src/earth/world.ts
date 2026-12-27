import { Scene, type Mesh, type Object3D, type PerspectiveCamera, type WebGLRenderer, type WebGLRenderTarget } from "three";
import type { Pass } from "postprocessing";
import { createAirport } from "./airport";
import { createCity } from "./city";
import { createClouds } from "./clouds";
import { Ground } from "./ground";
import { createLandmarks } from "./landmarks";
import { createLight } from "./light";
import { createNature } from "./nature";
import { TimesSquare } from "./square";
import { SolidHub } from "./solids";
import { createStreet } from "./street";
import { createTerrain } from "./terrain";
import type { EarthCtx, EarthFrame, EarthModule, HeightField } from "./types";
import { createWater } from "./water";
import type { DubaiNavigation } from "./dubai/navigation";
import type { CrossingGround } from "./crossing/ground";
import type { Under } from "./crossing/globe";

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
  // Construction queries for New York must never use Dubai collisions, even
  // if the return flight starts while the player is still over the Gulf.
  private readonly homeSolids = new SolidHub();
  private sky = new Map<EarthModule, Promise<void>>();
  readonly ground = new Ground(this.terrain, this.solids);
  readonly gulfSolids = new SolidHub();
  inDubai = false;
  private gulf: EarthModule[] = [];
  private preparingGulf?: Promise<void>;
  private gulfHeight?: HeightField;
  dubaiDistrict?: ReturnType<typeof import("./dubai").createDubai>;
  dubaiMap?: HTMLCanvasElement;
  neighbours?: import("./dubai/neighbours").Neighbours;
  dubaiRoads?: DubaiNavigation;
  private crossing?: CrossingGround;
  private preparingCrossing?: Promise<void>;
  /** How far the globe between the cities is laid over the landscape: 0 none, 1 it is all you see. */
  private aloft = 0;
  /** A region never drawn yet, waiting to be sent to the graphics card a piece at a time. */
  private veiled: Object3D[] = [];
  private showing: Object3D[] = [];
  private seen = { dubai: false };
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
    private renderTarget?: () => WebGLRenderTarget,
  ) {
    this.solids.add(this.homeSolids);
    this.city.onShape = (id, scale) => {
      this.light.buildingChanged(id, scale);
      this.water.buildingChanged(id);
    };
  }

  // Both regions use one atmosphere, light rig and cloud pass. Share
  // in-flight promises too, including a region change during loading.
  private initPart(m: EarthModule, ctx: EarthCtx) {
    const shared = m === this.light || m === this.clouds;
    const existing = this.sky.get(m);
    if (existing) return existing;
    const job = (async () => {
      await m.init(ctx);
      if (m.object) {
        if (!shared && this.inDubai) m.object.visible = false;
        this.scene.add(m.object);
      }
      if (m.solids) this.homeSolids.add(m.solids);
    })();
    if (shared) {
      this.sky.set(m, job);
      void job.catch(() => this.sky.delete(m));
    }
    return job;
  }

  /** Build everything, a few milliseconds at a time (`eager`: flat out, for a loading screen). */
  async build(eager = false) {
    let sliceStart = performance.now();
    const budget = eager ? 60 : 7;
    const ctx: EarthCtx = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      quality: this.quality,
      height: this.terrain,
      fastStart: () => this.hurry,
      solids: this.homeSolids,
      breathe: async () => {
        const t = performance.now() - sliceStart;
        if (t < (this.hurry ? 40 : budget)) return;
        await new Promise<void>((r) => (eager || this.hurry ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
        sliceStart = performance.now();
      },
    };
    const parts = this.modules.filter((m) => !this.skip.has(m.name));
    // Terrain readback, atmosphere and cloud noise are independent. Their
    // shaders can compile while the worker unpacks land and the GPU erodes it.
    const steps=parts.length+1;
    const run = async (m:EarthModule) => {
      const t0 = performance.now();
      let last=t0,longest=0;
      const measure=()=>{ longest=Math.max(longest,performance.now()-last); };
      await this.initPart(m,{...ctx, breathe:async()=>{
        measure(); await ctx.breathe(); last=performance.now();
      }});
      measure();
      this.timings[m.name] = { total: Math.round(performance.now() - t0), longest: Math.round(longest) };
      performance.mark(`earth:${m.name}`);
      this.progress += 1 / steps;
    };
    const independent = [this.light,this.terrain,this.clouds] as EarthModule[];
    await Promise.all([
      ...parts.filter(m=>independent.includes(m)).map(run),
      parts.includes(this.city) && this.city.preparePlan(ctx),
      parts.includes(this.nature) && this.nature.prepareTrees(ctx),
    ]);
    // City planning, street furniture and traffic share solids and depend on
    // their insertion order. Keep those deterministic.
    for(const m of parts) {
      if (!independent.includes(m)) await run(m);
    }
    const start=performance.now();
    await this.light.bakeShadows(ctx, this.casters());
    this.timings.shadows={total:Math.round(performance.now()-start),longest:0};
    performance.mark("earth:shadows");
    this.modules = parts;
    this.progress = 1;
    this.ready = true;
  }

  private background(ctx:EarthCtx):EarthCtx {
    let started=performance.now();
    return {...ctx,fastStart:()=>false,breathe:async()=>{
      if(performance.now()-started<2.5)return;
      await new Promise<void>(r=>requestAnimationFrame(()=>r()));
      started=performance.now();
    }};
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
    const [{ createDubai, paintDubai, DubaiNavigation, DUBAI_SHADOWS }, { createDubaiLandmarks }] = await Promise.all([
      import("./dubai"), import("./dubai/landmarks"),
    ]);
    performance.mark('earth:gulf');
    const district = createDubai(), landmarks = createDubaiLandmarks();
    const terrain = this.terrain;
    const height: HeightField = {
      region: "dubai",
      // The flat Gulf shadow plan never samples New York's height textures.
      get inner(){return terrain.inner;}, get outer(){return terrain.outer;},
      heightAt: (x, z) => district.heightAt(x, z),
      normalAt: (x, z, out) => out.set(district.terrainAt(x-1,z)-district.terrainAt(x+1,z), 2,
        district.terrainAt(x,z-1)-district.terrainAt(x,z+1)).normalize(),
      forestAt: () => 0,
    };
    let started = performance.now();
    const ctx: EarthCtx = {
      renderer: this.renderer, scene: this.scene, camera: this.camera, quality: this.quality,
      solids: this.gulfSolids, fastStart:()=>this.hurry, height,
      breathe: async () => {
        if (performance.now() - started < (this.hurry ? 18 : 6)) return;
        await new Promise<void>(resolve => this.hurry ? setTimeout(resolve, 0) : requestAnimationFrame(() => resolve()));
        started = performance.now();
      },
    };
    const modules = [district, landmarks];
    try {
      const sky = () => Promise.all([this.light,this.clouds]
        .filter(m=>!this.skip.has(m.name)).map(m=>this.initPart(m,ctx)));
      const assemble = async () => {
        for (const part of modules) await part.init(ctx);
      };
      await Promise.all([sky(), assemble()]);
      performance.mark('earth:assembled');
      // Compile the variant used by the HDR composer. Restore the target
      // synchronously since the menu can render while the driver works.
      const prev = this.renderer.getRenderTarget();
      const compile = () => {
        try {
          if (this.renderTarget) this.renderer.setRenderTarget(this.renderTarget());
          return modules.map(part => this.renderer.compileAsync(part.object, this.camera, this.scene));
        } finally {
          this.renderer.setRenderTarget(prev);
        }
      };
      const programs = compile();
      performance.mark('earth:compile');
      await this.light.bakeRegion(ctx, modules.flatMap((m) => m.shadowCasters?.() ?? []), DUBAI_SHADOWS);
      performance.mark('earth:bake');
      const chart = document.createElement("canvas");
      chart.width = chart.height = 2048;
      const pen = chart.getContext("2d")!;
      pen.setTransform(2048/32000, 0, 0, 2048/32000, 1024, 1024);
      await paintDubai(pen,district.survey);
      await ctx.breathe();
      await Promise.all(programs);
      this.neighbours = district.neighbours;
      this.dubaiDistrict = district;
      this.dubaiRoads = new DubaiNavigation(district.survey);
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
    if (district.finishDetail) {
      performance.mark("dubai:skyline");
      const background=this.background(ctx);
      const prepare=async (object:Object3D)=>{
        const prev=this.renderer.getRenderTarget();
        try {
          if(this.renderTarget)this.renderer.setRenderTarget(this.renderTarget());
          return this.renderer.compileAsync(object,this.camera,this.scene).then(()=>{});
        }finally{this.renderer.setRenderTarget(prev);}
      };
      void district.finishDetail(background, casters => this.light.bakeRegion(background,
        [...casters, ...(landmarks.shadowCasters?.() ?? [])], DUBAI_SHADOWS),prepare).then(async () => {
        if (district.finishDetail || !this.dubaiMap) return;
        this.dubaiRoads!.survey = district.survey;
        // Paint into a spare surface so U and the dashboard never see half a map.
        const full = document.createElement("canvas");
        full.width = full.height = this.dubaiMap.width;
        const pen = full.getContext("2d")!;
        pen.setTransform(full.width/32000, 0, 0, full.height/32000, full.width/2, full.height/2);
        await paintDubai(pen, district.survey, background.breathe);
        const target = this.dubaiMap.getContext("2d")!;
        target.resetTransform();
        target.drawImage(full, 0, 0);
        performance.mark("dubai:detail");
      }).catch(error => console.warn("Dubai detail unavailable", error));
    } else performance.mark("dubai:detail");
  }

  /** The planet between the cities, for the first flight over it. */
  prepareCrossing() {
    return this.preparingCrossing ??= this.buildCrossing().catch((error) => {
      this.preparingCrossing = undefined;
      throw error;
    });
  }

  private async buildCrossing() {
    const { CrossingGround } = await import("./crossing/ground");
    let started = performance.now();
    const ground = new CrossingGround();
    await ground.build(this.renderer, async () => {
      if (performance.now() - started < 6) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      started = performance.now();
    });
    this.scene.add(ground.mesh);
    this.crossing = ground;
  }

  /** Lay the globe over the landscape, seen from over `under`. */
  lift(under: Under, opacity: number) {
    this.crossing?.show(under, opacity);
    this.clouds.fade = 1 - opacity;
    if (opacity < 1 && this.veiled.length) this.unveil(Infinity);
    if ((opacity >= 1) !== (this.aloft >= 1)) {
      this.aloft = opacity;
      this.showRegion();
    }
    this.aloft = opacity;
  }

  /** While the globe hides it, draw the new region a few pieces a frame: its first sight then costs nothing. */
  unveil(pieces = 3) {
    for (const o of this.showing) o.frustumCulled = true;
    this.showing.length = 0;
    for (; pieces > 0 && this.veiled.length; pieces--) {
      const o = this.veiled.pop()!;
      o.layers.set(0);
      if (pieces === Infinity || !o.frustumCulled) continue;
      o.frustumCulled = false;
      this.showing.push(o);
    }
  }

  /** Out of sight under the globe a city isn't drawn, except the one ahead (`warm`), to have everything in place when it shows. */
  private showRegion(warm = false) {
    const hidden = this.aloft >= 1 && !warm;
    for (const part of this.modules)
      if (part.object && part !== this.light && part !== this.clouds) part.object.visible = !this.inDubai && !hidden;
    for (const part of this.gulf) part.object!.visible = this.inDubai && !hidden;
  }

  setDubai(active: boolean) {
    if (this.inDubai === active) return;
    if (active && !this.gulfHeight) throw new Error("Dubai is still loading");
    if (!active) this.dubaiDistrict?.releaseResidents();
    this.inDubai = active;
    this.ground.height = active ? this.gulfHeight! : this.terrain;
    this.solids.region = active ? this.gulfSolids : undefined;
    this.showRegion(true);
    if (active && !this.seen.dubai && this.aloft >= 1)
      for (const part of this.gulf) part.object!.traverse((o) => {
        if (!(o as Mesh).isMesh) return;
        o.layers.set(31);
        this.veiled.push(o);
      });
    this.seen.dubai ||= active;
    this.light.useRegion(active);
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
    if (!this.terrain.object?.visible) {
      this.light.update(f);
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
