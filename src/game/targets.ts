import type { Vector3 } from "three";

/**
 * Something besides the debris field that the guns and missiles can hit
 * (Harbor). The weapons ask it about each bolt's path and each warhead.
 */
export interface HitTarget {
  /**
   * First contact along the segment a→b (world), with `pad` metres of
   * slack (a proximity fuse). Writes the point and outward normal; returns
   * the fraction 0..1 along the segment, or -1 for a miss.
   */
  segment(a: Vector3, b: Vector3, pad: number, point: Vector3, normal: Vector3): number;
  /** A bolt struck at `point` (world) for `amount` HP. */
  hit(point: Vector3, normal: Vector3, amount: number): void;
  /** A warhead went off at `at` (world) with this blast radius. */
  blast(at: Vector3, radius: number): void;
}
