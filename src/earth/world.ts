import { Scene, type Object3D, type PerspectiveCamera, type WebGLRenderer } from "three";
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
import type { EarthCtx, EarthFrame, EarthModule } from "./types";
import { createWater } from "./water";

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
  ) {}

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

  get passes(): Pass[] {
    return this.modules.flatMap((m) => m.passes ?? []);
  }

  update(f: EarthFrame) {
    for (const m of this.modules) m.update(f);
  }

  dispose() {
    for (const m of this.modules) m.dispose();
  }
}
