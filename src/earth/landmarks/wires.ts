import { add, mul, norm, sub, type Forge, type V3 } from "./forge";
import type { S } from "./skins";

/** Ropes and rods: each a strip of quads that the vertex shader turns to face the eye (`WIRE_VERTEX`). */
export class Wires {
  private p: number[] = [];
  private d: number[] = [];
  private w: number[] = [];
  private i: number[] = [];
  /** Points go through this forge's frame. */
  constructor(private frame: Forge) {}

  path(points: readonly V3[], r: number, skin: S) {
    const q = points.map((v) => this.frame.world(v)), n = q.length, base = this.p.length / 3;
    q.forEach((v, k) => {
      const t = norm(sub(q[Math.min(n - 1, k + 1)], q[Math.max(0, k - 1)]));
      for (const side of [-1, 1]) this.p.push(...v), this.d.push(...t), this.w.push(side, r, skin, 0);
      if (k) {
        const a = base + k * 2;
        this.i.push(a - 2, a - 1, a + 1, a - 2, a + 1, a);
      }
    });
  }
  line(a: V3, b: V3, r: number, skin: S) {
    this.path([a, b], r, skin);
  }
  /** A rope that sags by `drop` below the straight line between its ends. */
  sag(a: V3, b: V3, drop: number, r: number, skin: S, cuts = 12) {
    this.path(Array.from({ length: cuts + 1 }, (_, k) => add(add(a, mul(sub(b, a), k / cuts)), [0, -4 * drop * (k / cuts) * (1 - k / cuts), 0])), r, skin);
  }
  get empty() {
    return this.i.length === 0;
  }
  pack(): PackedWires {
    return { position: new Float32Array(this.p), dir: new Float32Array(this.d), wire: new Float32Array(this.w), index: new Uint32Array(this.i) };
  }
}
export interface PackedWires {
  position: Float32Array;
  dir: Float32Array;
  wire: Float32Array;
  index: Uint32Array;
}
