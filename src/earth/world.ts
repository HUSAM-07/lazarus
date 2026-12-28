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
import { arrivalGround } from "./terrain/arrival";
import { createTerrain } from "./terrain";
import type { EarthCtx, EarthFrame, EarthModule, HeightField } from "./types";
import { createWater } from "./water";
import { districtCode } from "./dubai/stream";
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
  private jobs = new Map<EarthModule, Promise<void>>();
  private installed = new Set<EarthModule>();
  private buildingHome=false;
  private fieldJob?: Promise<void>;
  private transit?: Promise<void>;
  private apron?: ReturnType<typeof arrivalGround>;
  fieldReady = false;
  readonly ground = new Ground(this.terrain, this.solids);
  readonly gulfSolids = new SolidHub();
  inDubai = false;
  private gulf: EarthModule[] = [];
  private preparingGulf?: Promise<void>;
  private resumeGulf?: ()=>void;
  private demandGulf?: ()=>void;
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
  inMenu = false;

  // No interactive simulation during menu previews. Yield to input and
  // painting between batches without paying a whole refresh per batch.
  private async startupYield() {
    if (this.inMenu || this.hurry) await new Promise<void>(r=>setTimeout(r,0));
    else await new Promise<void>(r=>requestAnimationFrame(()=>r()));
  }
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
    const existing = this.jobs.get(m);
    if (existing) return existing;
    const job = (async () => {
      await m.init(ctx);
      if (m.object) {
        if (this.fieldReady && !shared) {
          await this.compileObject(m.object);
          await ctx.breathe();
        }
        if (!shared && (this.inDubai || this.aloft >= 1)) m.object.visible = false;
        this.scene.add(m.object);
      }
      if (m.solids) this.homeSolids.add(m.solids);
      this.installed.add(m);
      if (m === this.terrain) {
        this.apron?.dispose();
        this.apron = undefined;
      }
    })();
    this.jobs.set(m, job);
    void job.catch(() => this.jobs.delete(m));
    return job;
  }

  private compileObject(object:Object3D){
    const prev=this.renderer.getRenderTarget();
    try{
      if(this.renderTarget)this.renderer.setRenderTarget(this.renderTarget());
      return this.renderer.compileAsync(object,this.camera,this.scene).then(()=>{});
    }finally{this.renderer.setRenderTarget(prev);}
  }

  private startupContext():EarthCtx {
    let started=performance.now();
    return {
      renderer:this.renderer,scene:this.scene,camera:this.camera,quality:this.quality,
      height:this.terrain,solids:this.homeSolids,fastStart:()=>this.hurry,
      breathe:async()=>{
        if(performance.now()-started<(this.hurry?22:7))return;
        await this.startupYield();
        started=performance.now();
      },
    };
  }

  private hangarHold?:Promise<void>;
  private resumeHangar?:()=>void;

  // Stop speculative airport lighting and mesh work at the next yield
  // if Dubai wins. Reuse the same job for a later return flight.
  pauseHangar(){
    if(this.fieldJob || this.buildingHome || this.installed.has(this.airport) || !this.jobs.has(this.airport))return;
    this.hangarHold??=new Promise<void>(r=>{this.resumeHangar=r;});
  }
  private releaseHangar(){
    this.resumeHangar?.();
    this.hangarHold=this.resumeHangar=undefined;
  }
  prepareHangar(){
    const ctx=this.startupContext(),yieldTime=ctx.breathe;
    ctx.breathe=async()=>{
      if(this.hangarHold)await this.hangarHold;
      await yieldTime();
    };
    return this.initPart(this.airport,ctx);
  }

  prepareSky(){
    const ctx=this.startupContext();
    // These passes are independent of the region's height or geometry.
    ctx.fastStart=()=>true;
    ctx.surfaceStart=true;
    return Promise.all([this.light,this.clouds].filter(m=>!this.skip.has(m.name)).map(m=>this.initPart(m,ctx)));
  }

  /** Direct starts use the exact airfield. No terrain readback, road graph
   * or downtown geometry is needed to move around the hangar or fly. */
  prepareField(){
    if (this.buildingHome && !this.fieldJob) return Promise.resolve();
    this.releaseHangar();
    return this.fieldJob ??= (async()=>{
      const ctx=this.startupContext();
      ctx.fastStart=()=>this.hurry || this.inMenu;
      // A first uniform readback after the dense city and cover pass
      // drains the GPU queue. Link the tree camera alongside the sky.
      await Promise.all([this.prepareSky(),this.initPart(this.airport,ctx),
        !this.skip.has(this.nature.name) && this.nature.prepareCapture(ctx)]);
      this.apron=arrivalGround(this.terrain);
      this.airport.object!.add(this.apron.mesh);
      await Promise.all([
        this.compileObject(this.airport.object!),
        this.light.bakeShadows(ctx,this.airport.shadowCasters(),true),
      ]);
      this.fieldReady=true;
      performance.mark("earth:field");
    })();
  }

  /** Build everything, a few milliseconds at a time (`eager`: flat out, for a loading screen). */
  async build(eager = false, streetsReady?: () => Promise<void>) {
    this.buildingHome=true;
    this.releaseHangar();
    if(this.fieldJob)await this.fieldJob;
    let sliceStart = performance.now();
    const budget = eager ? 60 : this.fieldReady ? 5 : 7;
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
      if (m === this.street) await streetsReady?.();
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
    let started=performance.now(), previous=0, budget=2.5;
    return {...ctx,fastStart:()=>false,breathe:async()=>{
      if(performance.now()-started<budget)return;
      const now=await new Promise<number>(r=>requestAnimationFrame(r));
      // Stay under a quarter of a display interval, and back off after a
      // missed frame. A 120 Hz panel gets shorter batches than a 60 Hz one.
      const dt=now-previous;
      budget=dt>21 ? 1.5 : Math.min(4,dt*.24,budget+.25);
      previous=now;
      started=performance.now();
    }};
  }

  private casters(): Object3D[] {
    return this.modules.filter((m) => !this.skip.has(m.name)).flatMap((m) => m.shadowCasters?.() ?? []);
  }

  // On a new desktop visit the compact district can use idle menu time.
  // A different selection parks that work before any more expensive batches.
  pauseDubai(){
    if(this.demandGulf)this.pausedGulf=true;
  }
  private pausedGulf=false;
  async prepareDubai(speculative=false,deferTransit=false) {
    if (!speculative) {
      this.pausedGulf=false;
      this.resumeGulf?.();
      this.demandGulf?.();
      this.resumeGulf=this.demandGulf=undefined;
    }
    if(!this.preparingGulf){
      const demand=speculative ? new Promise<void>(r=>{this.demandGulf=r;}) : undefined;
      this.preparingGulf=this.buildDubai(demand).catch(error=>{
        this.preparingGulf=undefined;
        throw error;
      });
    }
    await this.preparingGulf;
    if(!deferTransit && !speculative)await this.transit;
  }

  private async buildDubai(demand?:Promise<void>) {
    const [{ createDubai, paintDubai, DubaiNavigation, DUBAI_SHADOWS }, { createDubaiLandmarks }] = await districtCode();
    performance.mark('earth:gulf');
    if(this.pausedGulf)await new Promise<void>(r=>{this.resumeGulf=r;});
    const district = createDubai(demand), landmarks = createDubaiLandmarks();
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
    let waiting:Promise<void>|undefined;
    const ctx: EarthCtx = {
      renderer: this.renderer, scene: this.scene, camera: this.camera, quality: this.quality,
      solids: this.gulfSolids, fastStart:()=>this.hurry || this.inMenu, height,
      breathe: async () => {
        if(this.pausedGulf)await (waiting??=new Promise<void>(r=>{this.resumeGulf=r;}));
        if (performance.now() - started < (this.hurry ? 24 : 8)) return;
        await this.startupYield();
        started = performance.now();
      },
    };
    const modules = [district, landmarks];
    try {
      const sky=this.prepareSky();
      // Flat Gulf shadows depend on the geometry alone. Submit that bake
      // while the shared atmosphere finishes, then compile against its lights.
      const geometry=Promise.all(modules.map(part=>part.init(ctx)));
      const bake=geometry.then(async()=>{
        await this.light.bakeRegion(ctx,modules.flatMap(m=>m.shadowCasters?.()??[]),DUBAI_SHADOWS);
        performance.mark("earth:bake");
      });
      const programs=Promise.all([geometry,sky]).then(async()=>{
        performance.mark("earth:assembled");
        const jobs=[district.prepareMirror(landmarks.object),...modules.map(part=>this.compileObject(part.object))];
        performance.mark("earth:compile");
        await Promise.all(jobs);
      });
      // Draw the first navigation tile while the district shaders link.
      const chart = document.createElement("canvas");
      chart.width = chart.height = 2048;
      const pen = chart.getContext("2d")!;
      pen.setTransform(2048/32000, 0, 0, 2048/32000, 1024, 1024);
      await Promise.all([geometry.then(()=>paintDubai(pen,district.survey)),bake,programs]);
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
    if(district.finishTransit){
      const stage=this.background(ctx);
      const buildTransit=district.finishTransit;
      this.transit=(async()=>{
        // A New York selection must not start a second, unused traffic
        // simulation once the speculative district has finished building.
        if(demand)await demand;
        await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
        await buildTransit({...stage,breathe:()=>this.hurry?ctx.breathe():stage.breathe()},obj=>this.compileObject(obj));
      })();
      void this.transit.catch(error=>console.warn("Dubai transport unavailable",error));
    }
    if (district.finishDetail) {
      performance.mark("dubai:skyline");
      const background=this.background(ctx);
      const finish=district.finishDetail;
      void Promise.resolve(this.transit).then(()=>finish(background, casters => this.light.bakeRegion(background,
        [...casters, ...(landmarks.shadowCasters?.() ?? [])], DUBAI_SHADOWS),object=>this.compileObject(object))).then(async () => {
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
    for (const m of this.modules) if (this.ready || this.installed.has(m)) m.update(f);
  }

  dispose() {
    this.apron?.dispose();
    for (const m of this.gulf) m.dispose();
    for (const m of this.modules) m.dispose();
  }
}
