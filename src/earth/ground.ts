import { Vector3 } from "three";
import type { GroundHit, HeightField, SolidBox, Solids } from "./types";
import { FIELD, riverDistance } from "./layout";
import { riverLevel } from "./terrain/river";

/** What's under a point: terrain, water, a paved field, or a roof. One question for the gear, the hull, the camera and the radar altimeter. */
export class Ground {
  private boxes: SolidBox[] = [];
  constructor(
    private height: HeightField,
    private solids: Solids,
  ) {}

  /** The highest thing at (x, z) whose top is no higher than `y` + 2 m. Fills and returns `out`. */
  at(x: number, z: number, y: number, out: GroundHit): GroundHit {
    out.y = this.height.heightAt(x, z);
    out.kind = "ground";
    const water = this.waterAt(x, z);
    if (out.y < water) {
      out.y = water;
      out.kind = "water";
      out.normal.set(0, 1, 0);
    } else {
      this.height.normalAt(x, z, out.normal);
      if (Math.abs(x - FIELD.center.x) < FIELD.half.x && Math.abs(z - FIELD.center.z) < FIELD.half.z) out.kind = "paved";
    }
    const n = this.solids.query(x, z, 0.5, this.boxes);
    for (let i = 0; i < n; i++) {
      const b = this.boxes[i];
      if (b.y1 > y + 2 || b.y1 < out.y) continue;
      const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * c - dz * s) > b.hx || Math.abs(dx * s + dz * c) > b.hz) continue;
      out.y = b.y1;
      out.kind = "roof";
      out.normal.set(0, 1, 0);
    }
    return out;
  }

  /** Where a boot lands: like `at`, but water is the bed under it, not its surface. */
  footing(x: number, z: number, y: number, out: GroundHit): number {
    const g = this.at(x, z, y, out);
    return g.kind === "water" ? this.height.heightAt(x, z) : g.y;
  }

  /** Height the water stands at here, whether or not the ground is above it: the sea, or the river's own level. */
  waterAt(x: number, z: number): number {
    return riverDistance(x, z) < 0 ? Math.max(0, riverLevel(x, z)) : 0;
  }

  /** Water depth here (m); 0 on land. */
  depth(x: number, z: number): number {
    return Math.max(0, this.waterAt(x, z) - this.height.heightAt(x, z));
  }

  static hit(): GroundHit {
    return { y: 0, kind: "ground", normal: new Vector3(0, 1, 0) };
  }
}
