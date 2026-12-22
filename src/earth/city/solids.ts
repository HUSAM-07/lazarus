import type { SolidBox, Solids } from "../types";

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

  /** Index what has been added. */
  build() {
    const C = SolidGrid.CELL, { boxes, reach } = this;
    let x1 = -Infinity, z1 = -Infinity;
    this.x0 = this.z0 = Infinity;
    for (const [i, b] of boxes.entries()) {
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
    for (let i = 0; i < boxes.length; i++) cells(i, (c) => this.start[c + 1]++);
    for (let c = 0; c < this.nx * this.nz; c++) this.start[c + 1] += this.start[c];
    this.items = new Int32Array(this.start[this.nx * this.nz]);
    const at = this.start.slice();
    for (let i = 0; i < boxes.length; i++) cells(i, (c) => (this.items[at[c]++] = i));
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
