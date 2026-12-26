import {
  Box3,
  DynamicDrawUsage,
  FloatType,
  InstancedMesh,
  Matrix4,
  Mesh,
  NearestFilter,
  type Object3D,
  RedFormat,
  type ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
} from "three";
import { SUN_FLAT } from "./glsl";
import type { SolidBox } from "../types";

export const STRIP_ROWS = 40;
export const STRIP_HEIGHT = STRIP_ROWS + 2; // one neighbour on each side for the original bake's pole filter
const BIN = 64;
const CACHE_LIMIT = 12;
const empty: readonly SolidBox[] = [];

type Extent = { u0: number; u1: number; v0: number; v1: number; top: number };
export type ShadowLayer = {
  u: number;
  v: number;
  su: number;
  sv: number;
  lean: number;
  passes: number;
  from: number;
  casters: boolean;
};
export interface ShadowStripJob {
  layer: number;
  row: number;
  left: number;
  right: number; // exclusive
  changed: Set<number>;
}
export type StripScene = { fixed: WebGLRenderTarget; moving: InstancedMesh; newFixed: boolean };
type Strip = {
  fixed: WebGLRenderTarget;
  moving: InstancedMesh;
  originals: number[];
  slots: Map<number, number[]>;
  loose: Set<number>;
};
const along = (x: number, z: number) => x * SUN_FLAT.x + z * SUN_FLAT.y;
const across = (x: number, z: number) => -x * SUN_FLAT.y + z * SUN_FLAT.x;

/** Conservative projected extent for the bake's skewed unit box (±1, 0..1, ±1). */
function extent(e: ArrayLike<number>, i: number): Extent {
  const u = along(e[i + 12], e[i + 14]), v = across(e[i + 12], e[i + 14]);
  const du = Math.abs(along(e[i], e[i + 2])) + Math.abs(along(e[i + 8], e[i + 10]));
  const dv = Math.abs(across(e[i], e[i + 2])) + Math.abs(across(e[i + 8], e[i + 10]));
  return { u0: u - du, u1: u + du, v0: v - dv, v1: v + dv, top: e[i + 13] + e[i + 5] };
}

/** Spatial index in sun coordinates. Fixed geometry is rasterized once per visited strip.
 * Moving parcels update their own matrices using the same scale as their collision boxes. */
export class ShadowRows {
  private bounds = new Map<number, Extent>();
  private bins = new Map<number, number[]>();
  private scales = new Map<number, number>();
  private queued = new Map<number, ShadowStripJob>();
  private cache = new Map<number, Strip>();
  private staticBounds = new Map<Object3D, Extent>();
  private matrix = new Matrix4();
  private size = new Vector3();
  private owners: Int32Array;
  private feet: Float32Array;
  private slabs: (id: number) => readonly SolidBox[];

  constructor(
    private source: InstancedMesh,
    private fixed: Object3D[],
    private material: ShaderMaterial,
    private layers: readonly ShadowLayer[],
    private width: number,
    private height: number,
    private slope: number,
  ) {
    this.owners = source.userData.shadowBuildings;
    this.feet = source.userData.shadowFeet;
    this.slabs = source.userData.shadowRubble ?? (() => empty);
  }

  async index(breathe: () => Promise<void>) {
    const data = this.source.instanceMatrix.array;
    for (let i = 0; i < this.source.count; i++) {
      const e = extent(data, i * 16), id = this.owners[i], old = this.bounds.get(id);
      if (old) {
        old.u0 = Math.min(old.u0, e.u0);
        old.u1 = Math.max(old.u1, e.u1);
        old.v0 = Math.min(old.v0, e.v0);
        old.v1 = Math.max(old.v1, e.v1);
        old.top = Math.max(old.top, e.top);
      } else this.bounds.set(id, e);
      // Use this part's extent, independent of other parts on the same parcel.
      for (let bin = Math.floor(e.v0 / BIN); bin <= Math.floor(e.v1 / BIN); bin++) {
        const refs = this.bins.get(bin);
        if (refs) refs.push(i);
        else this.bins.set(bin, [i]);
      }
      if ((i & 2047) === 2047) await breathe();
    }
    const box = new Box3();
    for (const object of this.fixed) {
      box.setFromObject(object);
      if (!box.isEmpty()) {
        const us = [], vs = [];
        for (const x of [box.min.x, box.max.x]) {
          for (const z of [box.min.z, box.max.z]) {
            us.push(along(x, z));
            vs.push(across(x, z));
          }
        }
        this.staticBounds.set(object, {
          u0: Math.min(...us),
          u1: Math.max(...us),
          v0: Math.min(...vs),
          v1: Math.max(...vs),
          top: box.max.y,
        });
      }
      await breathe();
    }
  }

  change(id: number, scale: number) {
    const site = this.bounds.get(id);
    if (!site) return;
    if (scale === 1 && !this.scales.has(id)) return;
    if (scale === 1) this.scales.delete(id);
    else this.scales.set(id, scale);
    this.schedule(id, site, [3, 0, 1, 2]);
  }

  private schedule(id: number, site: Extent, keys: readonly number[]) {
    // A coarse texel sampled by a finer layer can straddle the parcel or its shadow tip.
    const coarse = this.layers[3],
      acrossPad = 2 * coarse.sv / this.height + 2,
      alongPad = 3 * coarse.su / this.width + 2;
    for (const k of keys) {
      const l = this.layers[k], tv = l.sv / this.height, tu = l.su / this.width;
      const v0 = l.v - l.sv / 2, u0 = l.u - l.lean * l.v - l.su / 2;
      const first = Math.max(0, Math.floor((site.v0 - acrossPad - v0) / tv) - 2);
      const last = Math.min(this.height - 1, Math.ceil((site.v1 + acrossPad - v0) / tv) + 2);
      if (first > last) continue;
      for (let row = Math.floor(first / STRIP_ROWS) * STRIP_ROWS; row <= last; row += STRIP_ROWS) {
        const vLow = v0 + row * tv, vHigh = vLow + STRIP_ROWS * tv;
        const a = l.lean * vLow, b = l.lean * vHigh;
        const left = Math.max(
          0,
          Math.floor((site.u0 - Math.max(0, site.top + 1) / this.slope - alongPad - u0 - Math.max(a, b)) / tu) - 2,
        );
        const right = Math.min(this.width, Math.ceil((site.u1 + alongPad - u0 - Math.min(a, b)) / tu) + 2);
        if (right <= left) continue;
        const key = k * this.height + row;
        const job = this.queued.get(key);
        if (job) {
          job.left = Math.min(job.left, left);
          job.right = Math.max(job.right, right);
          job.changed.add(id);
        } else this.queued.set(key, { layer: k, row, left, right, changed: new Set([id]) });
      }
    }
  }

  take(): ShadowStripJob | undefined {
    const job = this.queued.values().next().value;
    if (job) this.queued.delete(job.layer * this.height + job.row);
    return job;
  }

  get pending() {
    return this.queued.size > 0;
  }

  finish(job: ShadowStripJob) {
    // A fine strip might already have been redrawn while a coarse one was waiting in the frame budget.
    if (job.layer === 3) { for (const id of job.changed) this.schedule(id, this.bounds.get(id)!, [0, 1, 2]); }
  }

  private makeMesh(capacity: number) {
    const mesh = new InstancedMesh(this.source.geometry, this.material, Math.max(1, capacity));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    return mesh;
  }

  private setPart(strip: Strip, slot: number) {
    const original = strip.originals[slot], id = this.owners[original], scale = this.scales.get(id) ?? 1;
    this.source.getMatrixAt(original, this.matrix);
    const m = this.matrix.elements;
    m[5] *= scale;
    m[13] = this.feet[id] + (m[13] - this.feet[id]) * scale;
    strip.moving.setMatrixAt(slot, this.matrix);
    strip.moving.instanceMatrix.addUpdateRange(slot * 16, 16);
  }

  private drawSlabs(strip: Strip) {
    let count = strip.originals.length;
    for (const id of strip.loose) count += this.slabs(id).length;
    if (count > strip.moving.instanceMatrix.count) {
      strip.moving.dispose();
      strip.moving = this.makeMesh(Math.ceil(count * 1.3));
      for (let i = 0; i < strip.originals.length; i++) this.setPart(strip, i);
    }
    let slot = strip.originals.length;
    for (const id of strip.loose) {
      for (const b of this.slabs(id)) {
        this.matrix.makeRotationY(b.angle).scale(this.size.set(b.hx, b.y1 - b.y0, b.hz)).setPosition(b.x, b.y0, b.z);
        strip.moving.setMatrixAt(slot++, this.matrix);
      }
    }
    if (slot > strip.originals.length) {
      strip.moving.instanceMatrix.addUpdateRange(strip.originals.length * 16, (slot - strip.originals.length) * 16);
    }
    strip.moving.count = slot;
  }

  getScene(job: ShadowStripJob): StripScene {
    const key = job.layer * this.height + job.row;
    let strip = this.cache.get(key);
    const newFixed = !strip;
    if (!strip) {
      const l = this.layers[job.layer], tv = l.sv / this.height, v0 = l.v - l.sv / 2 + (job.row - 1) * tv;
      const v1 = v0 + STRIP_HEIGHT * tv, u = l.u - l.lean * l.v - l.su / 2;
      const u0 = u + Math.min(l.lean * v0, l.lean * v1), u1 = u + l.su + Math.max(l.lean * v0, l.lean * v1);
      const originals: number[] = [], slots = new Map<number, number[]>(), seen = new Set<number>();
      const data = this.source.instanceMatrix.array;
      for (let bin = Math.floor(v0 / BIN); bin <= Math.floor(v1 / BIN); bin++) {
        for (const i of this.bins.get(bin) ?? []) {
          if (seen.has(i)) {
            continue;
          }
          seen.add(i);
          const e = extent(data, i * 16);
          if (e.u0 > u1 || e.u1 < u0 || e.v0 > v1 || e.v1 < v0) continue;
          const id = this.owners[i], old = slots.get(id);
          if (old) old.push(originals.length);
          else slots.set(id, [originals.length]);
          originals.push(i);
        }
      }
      const fixed = new WebGLRenderTarget(this.width, STRIP_HEIGHT, {
        type: FloatType,
        format: RedFormat,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        depthBuffer: true,
      });
      strip = { fixed, moving: this.makeMesh(originals.length + 32), originals, slots, loose: new Set() };
      for (let i = 0; i < originals.length; i++) this.setPart(strip, i);
      for (const id of slots.keys()) if (this.scales.has(id) && this.slabs(id).length) strip.loose.add(id);
      this.drawSlabs(strip);
      strip.moving.instanceMatrix.clearUpdateRanges();
      if (this.cache.size >= CACHE_LIMIT) {
        const oldest = this.cache.entries().next().value!;
        oldest[1].fixed.dispose();
        oldest[1].moving.dispose();
        this.cache.delete(oldest[0]);
      }
    } else {
      this.cache.delete(key);
      let looseChanged = false;
      for (const id of job.changed) {
        const slots = strip.slots.get(id);
        if (!slots) continue;
        for (const slot of slots) this.setPart(strip, slot);
        const was = strip.loose.has(id), has = this.scales.has(id) && this.slabs(id).length > 0;
        if (was !== has) {
          if (has) strip.loose.add(id);
          else strip.loose.delete(id);
          looseChanged = true;
        }
      }
      if (looseChanged) this.drawSlabs(strip);
    }
    strip.moving.instanceMatrix.needsUpdate = true;
    this.cache.set(key, strip);
    return { fixed: strip.fixed, moving: strip.moving, newFixed };
  }

  fixedScene(layer: number, row: number): Object3D[] {
    const l = this.layers[layer], tv = l.sv / this.height;
    const v0 = l.v - l.sv / 2 + (row - 1) * tv, v1 = v0 + STRIP_HEIGHT * tv;
    const u = l.u - l.lean * l.v - l.su / 2;
    const left = u + Math.min(l.lean * v0, l.lean * v1), right = u + l.su + Math.max(l.lean * v0, l.lean * v1);
    return this.fixed.filter((o) => {
      const e = this.staticBounds.get(o);
      return !e || (e.u1 >= left && e.u0 <= right && e.v1 >= v0 && e.v0 <= v1);
    });
  }

  dispose() {
    for (const strip of this.cache.values()) {
      strip.fixed.dispose();
      strip.moving.dispose();
    }
    this.cache.clear();
    this.queued.clear();
  }
}

/** The lone instanced proxy marked by City owns all destructible, projected building parts. */
export function cityCaster(casters: readonly Object3D[]) {
  return casters.find((c): c is InstancedMesh =>
    c instanceof Mesh && (c as InstancedMesh).isInstancedMesh && !!c.userData.shadowBuildings
  );
}
