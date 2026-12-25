import { Model, SIZE } from "./traffic";
import type { Material } from "three";
import type { SolidBox, Solids } from "../types";
import { Crowd, together, type Shape } from "./mesh";

/** What a thing looks like up to a distance (m, through a 50° lens). */
interface Level {
  shape: Shape;
  to: number;
  most: number;
  /** Levels with the same word here are drawn together. Their place in that mesh goes into the last number, times 16. */
  group?: string;
}
export interface Kind {
  name: string;
  levels: Level[];
  /** Half-sizes along its x and z, and height: what you bump into. */
  parked?: boolean;
  fragile?: boolean;
  solid?: readonly [number, number, number];
  /** Drawn by somebody else (parked cars): where its record starts, and its distance. */
  draw?: (data: Float32Array, at: number, d: number) => void;
  /** With `draw`: how far. */
  range?: number;
}

const CELL = 64;
/** Eight floats each: x, y, z, angle, and four numbers its shader understands. */
export const ITEM = { aPos: 4, aSet: 4 };

/**
 * Things that never move, by the hundred thousand: one flat array sorted by 64 m square. Each frame the squares in
 * view are read and what is near enough is copied into one instance buffer per kind and level.
 */
export class Scatter implements Solids {
  private data = new Float32Array(1 << 16);
  private kind = new Uint8Array(1 << 13);
  count = 0;
  private start = new Int32Array(1);
  private x0 = 0;
  private z0 = 0;
  private nx = 0;
  private nz = 0;
  /** Per kind and level (four each): the buffer it goes to, and what to add to its last number. */
  private into: Crowd[] = [];
  private tag: Float32Array;
  private crowds: Crowd[] = [];
  /** Squared ranges per kind, flat: four levels each. */
  private to: Float32Array;
  private range = 0;
  private pool: SolidBox[] = [];
  private turn = 0;
  private broken = new Map<number, number>();
  private damaged = new Set<number>();

  damageParked(id: number, power: number) {
    if (!this.kinds[this.kind[id]]?.parked || !Number.isFinite(power) || power <= 0) return false;
    const o = id * 8 + 7;
    if (this.data[o] >= 1) return false;
    this.data[o] = Math.min(1, this.data[o] + power);
    this.damaged.add(id);
    this.stale();
    return this.data[o] >= 1;
  }

  /** Reserve an actual empty sedan space before the game starts. Removes the original mesh and box together. */
  takeCurb(x: number, z: number, r: number) {
    let best = -1, closest = r * r;
    const { x0, z0, nx, nz, data, start } = this;
    for (let j = Math.max(0, Math.floor((z-r-z0)/CELL)); j <= Math.min(nz-1, Math.floor((z+r-z0)/CELL)); j++)
      for (let i = Math.max(0, Math.floor((x-r-x0)/CELL)); i <= Math.min(nx-1, Math.floor((x+r-x0)/CELL)); i++) {
        const cell = j * nx + i;
        for (let k = start[cell]; k < start[cell+1]; k++) {
          const o = k*8;
          if (!this.kinds[this.kind[k]]?.parked || data[o+5] !== Model.Sedan) continue;
          const d = (data[o]-x)**2 + (data[o+2]-z)**2;
          if (d < closest) { best = k; closest = d; }
        }
      }
    if (best < 0) return;
    this.kind[best] = 255;
    this.stale();
    const o = best*8;
    return { x: data[o], y: data[o+1], z: data[o+2], angle: data[o+3] };
  }

  breakProp(id: number) {
    const kind = this.kind[id];
    if (!this.kinds[kind]?.fragile) return false;
    this.broken.set(id, kind);
    this.kind[id] = 255; // Vacant instance in the static cell index.
    this.stale();
    return true;
  }

  resetDamage() {
    if (this.broken.size) {
      for (const [id, kind] of this.broken) this.kind[id] = kind;
      this.broken.clear();
      this.stale();
    }
    if (!this.damaged.size) return;
    for (const id of this.damaged) this.data[id * 8 + 7] = 0;
    this.damaged.clear();
    this.stale();
  }

  constructor(readonly kinds: readonly Kind[], material: Material, share: number) {
    this.tag = new Float32Array(kinds.length * 4);
    const groups = new Map<string, { shapes: Shape[]; most: number; at: number[] }>();
    kinds.forEach((k, i) => k.levels.forEach((l, j) => {
      const name = l.group ?? `${k.name}-${j}`, g = groups.get(name) ?? { shapes: [], most: 0, at: [] };
      groups.set(name, g);
      this.tag[i * 4 + j] = g.shapes.length * 16;
      g.shapes.push(l.shape);
      g.most += Math.ceil(l.most * share);
      g.at.push(i * 4 + j);
    }));
    for (const [name, g] of groups) {
      const c = new Crowd(together(g.shapes), material, g.most, ITEM, name);
      this.crowds.push(c);
      for (const a of g.at) this.into[a] = c;
    }
    this.to = new Float32Array(kinds.length * 4);
    kinds.forEach((k, i) => {
      k.levels.forEach((l, j) => (this.to[i * 4 + j] = l.to * l.to));
      if (k.draw) this.to[i * 4] = (k.range ?? 0) ** 2;
      this.range = Math.max(this.range, k.range ?? 0, ...k.levels.map((l) => l.to));
    });
  }
  get meshes() {
    return this.crowds.map((c) => c.mesh);
  }

  add(kind: number, x: number, y: number, z: number, angle: number, a = 0, b = 0, c = 0, d = 0) {
    if (this.count === this.kind.length) {
      const k = new Uint8Array(this.count * 2), f = new Float32Array(this.count * 16);
      k.set(this.kind);
      f.set(this.data);
      this.kind = k;
      this.data = f;
    }
    const o = this.count * 8, f = this.data;
    (f[o] = x), (f[o + 1] = y), (f[o + 2] = z), (f[o + 3] = angle), (f[o + 4] = a), (f[o + 5] = b), (f[o + 6] = c), (f[o + 7] = d);
    this.kind[this.count++] = kind;
  }

  /** Sort by square. */
  async build(breathe: () => Promise<void>) {
    const { data, kind, count } = this;
    let x1 = -Infinity, z1 = -Infinity;
    this.x0 = this.z0 = Infinity;
    for (let i = 0; i < count; i++) {
      if (i % 60000 === 59999) await breathe();
      const x = data[i * 8], z = data[i * 8 + 2];
      if (x < this.x0) this.x0 = x;
      if (x > x1) x1 = x;
      if (z < this.z0) this.z0 = z;
      if (z > z1) z1 = z;
    }
    if (!count) return;
    await breathe();
    this.nx = Math.floor((x1 - this.x0) / CELL) + 1;
    this.nz = Math.floor((z1 - this.z0) / CELL) + 1;
    const cell = (i: number) => Math.floor((data[i * 8 + 2] - this.z0) / CELL) * this.nx + Math.floor((data[i * 8] - this.x0) / CELL);
    const start = (this.start = new Int32Array(this.nx * this.nz + 1)), sorted = new Float32Array(count * 8), kinds = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      if (i % 60000 === 0) await breathe();
      start[cell(i) + 1]++;
    }
    for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c];
    await breathe();
    const at = start.slice();
    for (let i = 0; i < count; i++) {
      if (i % 40000 === 0) await breathe();
      const j = at[cell(i)]++;
      for (let k = 0; k < 8; k++) sorted[j * 8 + k] = data[i * 8 + k];
      kinds[j] = kind[i];
    }
    this.data = sorted;
    this.kind = kinds;
  }

  private seen = { x: 1e9, y: 0, z: 0, fx: 0, fy: 0, fz: 0, k: 0 };
  /** None of it moves: what was gathered last is good until the camera has gone a metre or so, or turned by 2.5°. */
  due(cam: { x: number; y: number; z: number }, fx: number, fy: number, fz: number, k: number, agl: number): boolean {
    const s = this.seen, far = Math.max(1.2, 0.015 * agl);
    return Math.abs(k / s.k - 1) > 0.015 || (cam.x - s.x) ** 2 + (cam.y - s.y) ** 2 + (cam.z - s.z) ** 2 > far * far || fx * s.fx + fy * s.fy + fz * s.fz < 0.99905;
  }
  /** What is drawn no longer fits: gather in the next frame. */
  stale() {
    this.seen.k = 0;
  }
  /** (fx, fy, fz): where the camera looks; cos: of the half-angle it sees, 3° and more to spare; k: metres count for this much less. */
  gather(cam: { x: number; y: number; z: number }, fx: number, fy: number, fz: number, cos: number, k: number) {
    const { data, kind, start, nx, nz, x0, z0, to, into, tag, kinds } = this, R = this.range / k, k2 = k * k, seen = this.seen;
    (seen.x = cam.x), (seen.y = cam.y), (seen.z = cam.z), (seen.fx = fx), (seen.fy = fy), (seen.fz = fz), (seen.k = k);
    const i0 = Math.max(0, Math.floor((cam.x - R - x0) / CELL)), i1 = Math.min(nx - 1, Math.floor((cam.x + R - x0) / CELL));
    const j0 = Math.max(0, Math.floor((cam.z - R - z0) / CELL)), j1 = Math.min(nz - 1, Math.floor((cam.z + R - z0) / CELL));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const c = j * nx + i, a = start[c], b = start[c + 1];
        if (a === b) continue;
        const cx = x0 + (i + 0.5) * CELL - cam.x, cz = z0 + (j + 0.5) * CELL - cam.z, cy = data[a * 8 + 1] - cam.y, d = Math.hypot(cx, cy, cz);
        if (d - 52 > R || (d > 60 && cx * fx + cy * fy + cz * fz < d * cos - 62)) continue;
        for (let n = a; n < b; n++) {
          const o = n * 8, dx = data[o] - cam.x, dy = data[o + 1] - cam.y, dz = data[o + 2] - cam.z, d2 = (dx * dx + dy * dy + dz * dz) * k2, q = kind[n], t = q * 4;
          if (q === 255) continue;
          const own = kinds[q].draw;
          if (own) {
            if (d2 < to[t] && dx * fx + dy * fy + dz * fz > Math.sqrt(d2) / k * cos - 7) own(data, o, Math.sqrt(d2));
            continue;
          }
          const l = d2 < to[t] ? 0 : d2 < to[t + 1] ? 1 : d2 < to[t + 2] ? 2 : d2 < to[t + 3] ? 3 : -1;
          if (l < 0) continue;
          const w = into[t + l], p = w.next();
          if (p < 0) continue;
          const f = w.data;
          (f[p] = data[o]), (f[p + 1] = data[o + 1]), (f[p + 2] = data[o + 2]), (f[p + 3] = data[o + 3]);
          (f[p + 4] = data[o + 4]), (f[p + 5] = data[o + 5]), (f[p + 6] = data[o + 6]), (f[p + 7] = data[o + 7] + tag[t + l]);
        }
      }
    for (const w of this.crowds) w.flush();
  }

  query(x: number, z: number, r: number, out: SolidBox[]): number {
    const { data, kind, start, nx, nz, x0, z0, kinds } = this, R = r + 5;
    let n = 0;
    for (let j = Math.max(0, Math.floor((z - R - z0) / CELL)); j <= Math.min(nz - 1, Math.floor((z + R - z0) / CELL)); j++)
      for (let i = Math.max(0, Math.floor((x - R - x0) / CELL)); i <= Math.min(nx - 1, Math.floor((x + R - x0) / CELL)); i++) {
        const c = j * nx + i;
        for (let m = start[c]; m < start[c + 1]; m++) {
          const prop = kinds[kind[m]], s = prop?.solid, o = m * 8;
          if (!s) continue;
          const dx = data[o] - x, dz = data[o + 2] - z, far = r + s[0] + s[1];
          if (dx * dx + dz * dz > far * far) continue;
          // The boxes handed out are reused after 512 more.
          const b = (this.pool[this.turn] ??= { x: 0, z: 0, hx: 0, hz: 0, angle: 0, y0: 0, y1: 0 });
          this.turn = (this.turn + 1) % 512;
          (b.x = data[o]), (b.z = data[o + 2]), (b.angle = data[o + 3]), (b.hx = s[0]), (b.hz = s[1]), (b.y0 = data[o + 1] - 0.3), (b.y1 = data[o + 1] + s[2]);
          b.streetProp = prop.fragile ? m : undefined;
          b.parkedCar = prop.parked ? m : undefined;
          if (prop.parked) {
            const size = SIZE[data[o + 5]];
            b.hx = size.len / 2; b.hz = size.hw;
            b.y1 = data[o + 1] + size.h;
          }
          out[n++] = b;
        }
      }
    return n;
  }

  dispose() {
    for (const c of this.crowds) c.dispose();
  }
}
