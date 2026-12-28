import type { Object3D, PerspectiveCamera, Scene, Texture, Vector3, Vector4, WebGLRenderer } from "three";
import type { Pass } from "postprocessing";

/** The ground's shape. Implemented by `terrain/`; everything else only reads it. */
export interface HeightField {
  readonly region?: "dubai";
  /** Ground height (m) at a point: the same surface the mesh shows. Below 0 = sea bed. Cheap: thousands of calls a frame. */
  heightAt(x: number, z: number): number;
  /** Conservative radius with no sea-level water; absent for analytic test worlds. */
  dryRadius?(x: number, z: number): number;
  /** Unit ground normal. */
  normalAt(x: number, z: number, out: Vector3): Vector3;
  /** 0..1: how densely wooded this spot is (0 in the city, on rock, snow, sand, water). */
  forestAt(x: number, z: number): number;
  /** Heights in metres (red, float, linear filtering), covering `innerSize` centred on the origin; row 0 = north (−z). */
  readonly inner: Texture;
  /** The same for `outerSize`. */
  readonly outer: Texture;
}

/** An upright box you can hit or land on: centre (x, z), half-sizes in its own frame, turned `angle` rad about +y. */
export interface SolidBox {
  /** Stable scatter instance for a kerbside vehicle. */
  parkedCar?: number;
  /** Index of a breakable fixture in the street batch. */
  streetProp?: number;
  /** Owner of an instanced city structure, if present. */
  building?: number;
  x: number;
  z: number;
  hx: number;
  hz: number;
  angle: number;
  /** Bottom and top (world y). */
  y0: number;
  y1: number;
}

/** Things standing on the ground. */
export interface Solids {
  /** Boxes that may touch a circle (x, z, r); fills `out` and returns how many. No allocation. */
  query(x: number, z: number, r: number, out: SolidBox[]): number;
  /**
   * Sloping surfaces you can stand and drive on (bridge decks, ramps): the height of the highest one over (x, z)
   * that is no higher than `y`, or -Infinity. Flat tops are boxes; the bare ground is the height field.
   */
  deckAt?(x: number, z: number, y: number): number;
}

export type GroundKind = "ground" | "water" | "paved" | "roof";
export interface GroundHit {
  y: number;
  kind: GroundKind;
  normal: Vector3;
}

export interface EarthCtx {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  quality: "high" | "low";
  height: HeightField;
  solids: Solids;
  /**
   * Building the world happens while the player is flying: never block for more than ~8 ms.
   * `await ctx.breathe()` between slices of work; it resolves on a later task when over budget.
   */
  breathe(): Promise<void>;
  /** Direct arrival from the menu, with no high-altitude approach. */
  surfaceStart?: boolean;
  /** While preparing the menu or a loading screen, GPU passes can run in batches. */
  fastStart?(): boolean;
}

/** What modules may read each frame. Don't keep references to it. */
export interface EarthFrame {
  /** Height of the surface beneath a swimmer or floating ship. */
  waterline?: number;
  /** Up to four recent swimmer disturbances: x, z, emission time, strength. */
  waterWakes?: readonly Vector4[];
  time: number;
  dt: number;
  camera: PerspectiveCamera;
  /** The ship (or the walker): where detail matters. */
  focus: Vector3;
  velocity: Vector3;
  /** Height of the focus above whatever is under it (m). */
  agl: number;
  /** Render size in real pixels. */
  width: number;
  height: number;
}

/** One part of the world. Each lives in its own folder and exports a `create…()` that returns this (or more). */
export interface EarthModule {
  readonly name: string;
  /** Added to the scene once `init` is done. */
  readonly object?: Object3D;
  init(ctx: EarthCtx): Promise<void>;
  update(f: EarthFrame): void;
  /** Full-screen passes to run after the scene is drawn, before bloom and tone mapping. */
  readonly passes?: Pass[];
  /** What this part puts in the way: joined with everybody else's in `EarthWorld.solids` (read after `init`; boxes may move later, within their first footprint). */
  readonly solids?: Solids;
  /** Plain stand-ins for the baked sun shadows (not culled, no LOD), read after every `init`. */
  shadowCasters?(): Object3D[];
  dispose(): void;
}
