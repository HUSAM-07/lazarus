import type { Object3D, PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderer } from "three";
import type { Pass } from "postprocessing";

/** The ground's shape. Implemented by `terrain/`; everything else only reads it. */
export interface HeightField {
  /** Ground height (m) at a point: the same surface the mesh shows. Below 0 = sea bed. Cheap: thousands of calls a frame. */
  heightAt(x: number, z: number): number;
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
  x: number;
  z: number;
  hx: number;
  hz: number;
  angle: number;
  /** Bottom and top (world y). */
  y0: number;
  y1: number;
}

/** Things standing on the ground. Implemented by `city/`. */
export interface Solids {
  /** Boxes that may touch a circle (x, z, r); fills `out` and returns how many. No allocation. */
  query(x: number, z: number, r: number, out: SolidBox[]): number;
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
}

/** What modules may read each frame. Don't keep references to it. */
export interface EarthFrame {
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
  dispose(): void;
}
