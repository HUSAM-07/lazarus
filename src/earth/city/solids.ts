import type { SolidBox, Solids } from "../types";

/** A stretch of sloping road surface. */
interface Deck {
  x: number;
  z: number;
  /** Unit direction along it, length, half-width. */
  ux: number;
  uz: number;
  len: number;
  half: number;
  y0: number;
  y1: number;
}

/** Everything a ship can hit, in 64 m cells: a query reads the few cells its circle touches. */
export class SolidGrid implements Solids {
  readonly boxes: SolidBox[] = [];
  private reach: number[] = [];
  private stamp = new Uint32Array(0);
  private now = 0;
  private start = new Int32Array(0);
  private items = new Int32Array(0);
  private x0 = 0;
  private z0 = 0;
  private nx = 0;
  private nz = 0;
  private static CELL = 64;

  add(b: SolidBox) {
    this.boxes.push(b);
    this.reach.push(Math.hypot(b.hx, b.hz));
  }

  private decks = new Map<number, Deck[]>();
  private static key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;

  /** A road surface along `pts`: what `deckAt` answers with. */
  addDeck(pts: readonly { x: number; y: number; z: number }[], half: number) {
    const C = SolidGrid.CELL;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const d: Deck = { x: a.x, z: a.z, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len, len, half, y0: a.y, y1: b.y };
      for (let j = Math.floor((Math.min(a.x, b.x) - half) / C); j <= Math.floor((Math.max(a.x, b.x) + half) / C); j++)
        for (let k = Math.floor((Math.min(a.z, b.z) - half) / C); k <= Math.floor((Math.max(a.z, b.z) + half) / C); k++) {
          const key = SolidGrid.key(j, k);
          this.decks.get(key)?.push(d) ?? this.decks.set(key, [d]);
        }
    }
  }

  deckAt(x: number, z: number, y: number): number {
    const list = this.decks.get(SolidGrid.key(Math.floor(x / SolidGrid.CELL), Math.floor(z / SolidGrid.CELL)));
    let best = -Infinity;
    if (list)
      for (const d of list) {
        const px = x - d.x, pz = z - d.z, t = px * d.ux + pz * d.uz;
        // 0.6 m over each end: on the outside of a bend the pieces leave a wedge between them.
        if (t < -0.6 || t > d.len + 0.6 || Math.abs(px * d.uz - pz * d.ux) > d.half) continue;
        const at = d.y0 + (d.y1 - d.y0) * Math.min(1, Math.max(0, t / d.len));
        if (at <= y && at > best) best = at;
      }
    return best;
  }

  /** Index what has been added, all at once or a few thousand at a time. */
  build() {
    for (const _ of this.index());
  }
  async buildSlowly(breathe: () => Promise<void>) {
    for (const _ of this.index()) await breathe();
  }
  private *index() {
    const some = 8000;
    const C = SolidGrid.CELL, { boxes, reach } = this;
    let x1 = -Infinity, z1 = -Infinity;
    this.x0 = this.z0 = Infinity;
    for (let i = 0; i < boxes.length; i++) {
      if (i % some === 0) yield;
      const b = boxes[i];
      this.x0 = Math.min(this.x0, b.x - reach[i]);
      this.z0 = Math.min(this.z0, b.z - reach[i]);
      x1 = Math.max(x1, b.x + reach[i]);
      z1 = Math.max(z1, b.z + reach[i]);
    }
    this.nx = Math.max(1, Math.ceil((x1 - this.x0) / C + 1e-6));
    this.nz = Math.max(1, Math.ceil((z1 - this.z0) / C + 1e-6));
    const cells = (i: number, f: (c: number) => void) => {
      const b = boxes[i], c = Math.abs(Math.cos(b.angle)), s = Math.abs(Math.sin(b.angle));
      const ex = b.hx * c + b.hz * s, ez = b.hx * s + b.hz * c;
      for (let j = Math.floor((b.z - ez - this.z0) / C); j <= Math.floor((b.z + ez - this.z0) / C); j++)
        for (let k = Math.floor((b.x - ex - this.x0) / C); k <= Math.floor((b.x + ex - this.x0) / C); k++) if (k >= 0 && j >= 0 && k < this.nx && j < this.nz) f(j * this.nx + k);
    };
    this.start = new Int32Array(this.nx * this.nz + 1);
    for (let i = 0; i < boxes.length; i++) {
      if (i % some === 0) yield;
      cells(i, (c) => this.start[c + 1]++);
    }
    for (let c = 0; c < this.nx * this.nz; c++) this.start[c + 1] += this.start[c];
    this.items = new Int32Array(this.start[this.nx * this.nz]);
    const at = this.start.slice();
    for (let i = 0; i < boxes.length; i++) {
      if (i % some === 0) yield;
      cells(i, (c) => (this.items[at[c]++] = i));
    }
    this.stamp = new Uint32Array(boxes.length);
  }

  query(x: number, z: number, r: number, out: SolidBox[]): number {
    const C = SolidGrid.CELL, { nx, nz, x0, z0, start, items, stamp, boxes, reach } = this;
    if (nx === 0) return 0;
    const now = ++this.now;
    let n = 0;
    const i0 = Math.max(0, Math.floor((x - r - x0) / C)), i1 = Math.min(nx - 1, Math.floor((x + r - x0) / C));
    const j0 = Math.max(0, Math.floor((z - r - z0) / C)), j1 = Math.min(nz - 1, Math.floor((z + r - z0) / C));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * nx + i;
        for (let k = start[c]; k < start[c + 1]; k++) {
          const id = items[k];
          if (stamp[id] === now) continue;
          stamp[id] = now;
          const b = boxes[id], dx = b.x - x, dz = b.z - z, d = r + reach[id];
          if (dx * dx + dz * dz < d * d) out[n++] = b;
        }
      }
    return n;
  }
}
