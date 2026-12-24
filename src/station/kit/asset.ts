import { Box3, BufferAttribute, BufferGeometry, LinearFilter, NoColorSpace, RedFormat, Sphere, Texture, UnsignedByteType, Vector3 } from "three";
import MATERIALS from "./materials.json";

/**
 * A module's files (written by scripts/station/kit/pack.py): `<cell>.bin`, a gzipped JSON head with arrays behind it, and
 * `<cell>.webp`, its lightmap. Parts are stored once, here in memory, at four levels of detail. The graphics card gets them in
 * groups (a wall of a bay, by size): the coarsest level of all of them stays there, finer ones come and go with the viewer
 * (module.ts), so a module costs what is seen of it.
 */

type V3 = [number, number, number];
/** Position, then quaternion. */
export type Pose = [number, number, number, number, number, number, number];

export interface NodeMeta {
  id: string;
  at: Pose;
  /** 0, or the number of the node it rides on. */
  in: number;
  kind: string;
  axis: V3;
  range: [number, number];
  detents?: number[];
  motion: "turn" | "slide";
  shape: string;
  out: V3;
  along?: V3;
  radius?: number;
  label?: string;
  value?: number;
  spring?: number;
  tool?: string;
  size?: [number, number];
  use?: string;
  /** Moves with another control (a shutter with its crank): that one's id, and own degrees (or metres) per degree (or metre) of its value. */
  follow?: [string, number];
  /** Where it was for the bake, if not at rest. */
  baked?: Pose;
  /** The grip's place in the node's own frame. */
  grip: V3;
}
export interface LabelMeta { t: string; h: number; s: string; at: Pose; in: number; lm: [number, number]; w?: number; hh?: number; color?: string; lines?: number; seed?: number }
export interface ScreenMeta { page: string; w: number; h: number; at: Pose; in: number }

export interface Head {
  v: number;
  cell: string;
  size: number;
  scale: number;
  draft: boolean;
  layers: ("lamps" | "emergency" | "day")[];
  grid: { lo: V3; hi: V3; n: V3; scale: Record<string, number> };
  room: [V3, V3];
  probes: V3[];
  lamps: number[][];
  materials: string[];
  palettes: number[][];
  nodes: NodeMeta[];
  holds: [number, number, number, number, number, number, number, number, number, number, "rail" | "edge", number][];
  stows: { prop: string; how: "velcro" | "clip" | "bag" | "strap"; at: Pose; in: number }[];
  solids: number[][];
  labels: LabelMeta[];
  screens: ScreenMeta[];
  /** Window panes: an outline in the pane's own plane (m), +z towards the room. Files made before there were any have none. */
  glass?: { pts: [number, number][]; at: Pose; in: number }[];
  points: { id: string; kind: string; label: string; at: V3 }[];
  toc: Record<string, { at: number; n: number; stride: number; delta?: number; f?: number }>;
}

export interface Asset {
  head: Head;
  arrays: Record<string, Uint16Array | Float32Array>;
  lightmap: Texture;
}

const INDEX = new Map(Object.keys(MATERIALS).map((k, i) => [k, i]));

export async function loadAsset(cell: string, base = import.meta.env.BASE_URL): Promise<Asset> {
  const url = `${base}station/${cell}`;
  const [bin, page] = await Promise.all([
    fetch(`${url}.bin`).then(async (r) => {
      if (!r.ok || !r.body) throw new Error(`${url}.bin: ${r.status}`);
      const raw = new Uint8Array(await r.arrayBuffer());
      // Some servers unpack a gzipped file on the way, some don't.
      if (raw[0] !== 0x1f || raw[1] !== 0x8b) return raw.buffer;
      return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }),
    fetch(`${url}.webp`).then(async (r) => {
      if (!r.ok) throw new Error(`${url}.webp: ${r.status}`);
      return createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    }),
  ]);
  const n = new DataView(bin).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, n))) as Head;
  const data = new Uint8Array(bin, 4 + n), arrays: Asset["arrays"] = {};
  for (const [k, t] of Object.entries(head.toc)) arrays[k] = t.f ? floats(data, t.at, t.n * t.stride) : ints(data, t.at, t.n, t.stride, !!t.delta);
  // The browser unpacks the picture; one byte a texel on the graphics card.
  const lightmap = new Texture(page);
  lightmap.format = RedFormat;
  lightmap.type = UnsignedByteType;
  lightmap.colorSpace = NoColorSpace;
  lightmap.flipY = false;
  lightmap.generateMipmaps = false;
  lightmap.minFilter = lightmap.magFilter = LinearFilter;
  lightmap.unpackAlignment = 1;
  lightmap.needsUpdate = true;
  lightmap.onUpdate = () => page.close();
  return { head, arrays, lightmap };
}

function ints(d: Uint8Array, at: number, n: number, stride: number, delta: boolean) {
  const o = new Uint16Array(n * stride);
  for (let s = 0; s < stride; s++) {
    const lo = at + 2 * s * n, hi = lo + n;
    let v = 0;
    for (let i = 0, k = s; i < n; i++, k += stride) {
      const c = d[lo + i] | (d[hi + i] << 8);
      o[k] = v = delta ? (v + ((c >> 1) ^ -(c & 1))) & 0xffff : c;
    }
  }
  return o;
}
function floats(d: Uint8Array, at: number, n: number) {
  const b = new Uint8Array(n * 4);
  for (let k = 0; k < 4; k++) for (let i = 0; i < n; i++) b[i * 4 + k] = d[at + k * n + i];
  return new Float32Array(b.buffer);
}

const signed = (v: number) => (v << 16) >> 16;

/**
 * Bevels thinner than a pixel cost more than anything else here: every sliver is shaded as whole squares of 2 x 2 pixels, at
 * four samples each. So: coarser parts from this far on (m), where corners closer together than `merge` (m, a pixel
 * there) become one and what has no area left is dropped. The last level is always in memory: it is what a module seen through
 * a hatchway is made of, and what stands in while a finer one is on its way.
 */
export const LOD = [{ from: 0, merge: 0 }, { from: 0.7, merge: 0.0006 }, { from: 1.6, merge: 0.0013 }, { from: 3.2, merge: 0.0028 }, { from: 6.5, merge: 0.0058 }] as const;
export const COARSEST = LOD.length - 1;

/** What of a module is drawn from how far away: screws, then switches and labels' plates, then everything. */
export const FAR = [5, 10, 1e9] as const;
/** The level for something at distance d. */
export function levelAt(d: number) { let k = 0; while (k < COARSEST && d > LOD[k + 1].from) k++; return k; }
const SIZE = [0.03, 0.12], PS = 11;

/** One level of all parts: which of a part's corners are left, where they went, and the triangles between them. */
interface Level { v0: Uint32Array; from: Uint16Array; pos: Uint16Array; t0: Uint32Array; idx: Uint16Array }
export interface Cluster {
  /** Which mirror picture it uses. */
  bay: number;
  /** 0 small … 2 large: see FAR. */
  size: number;
  box: Box3;
  /** Its copies: a stretch of `order`. */
  first: number;
  last: number;
}

/** A growing list of 16-bit numbers. */
class Long {
  a = new Uint16Array(65536);
  n = 0;
  room(k: number) { if (this.n + k > this.a.length) { const b = new Uint16Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  done() { return this.a.slice(0, this.n); }
}

/**
 * Corners of a part closer than `merge` go to one place; of those, the ones that also look the same way, on the same piece of the
 * lightmap and near each other there too, become one (at a tube's seam both ends of its pattern meet: as one corner they would
 * squeeze all of it, light and texture, into the last facet). A face wider than that keeps its plane: its corners come first
 * and only join others that lie in it, and the bevels' corners go to them. A screen lies 0.2 mm before its glass and a label on its plate; were a plate to move to
 * its bevel's edge or its back, it would cover them.
 */
const FLAT = 0.00005;
function* coarser(NP: number, parts: Float32Array, v0: Uint32Array, t0: Uint32Array, local: Uint16Array, pos: Uint16Array, nor: Uint16Array, chart: Uint16Array, uv: Uint16Array, merge: number): Generator<void, Level> {
  const from = new Long(), out = new Long(), idx = new Long(), vs = new Uint32Array(NP + 1), ts = new Uint32Array(NP + 1);
  // Per corner: the place it went to, the corner that stands in for it, that one's new number (or -1).
  const spot = new Uint16Array(65536), wide = new Uint8Array(65536), chain = new Int32Array(65536), twin = new Uint16Array(65536), kept = new Int32Array(65536), next = new Int32Array(65536), look = new Uint32Array(65536);
  const reps: number[] = [], grid = new Map<number, number>();
  let work = 0;
  for (let i = 0; i < NP; i++) {
    const p = i * PS, base = v0[i], n = v0[i + 1] - base, r = merge / parts[p + 3], r2 = r * r, big = n > 1500;
    const flat = Math.max(FLAT / parts[p + 3], 1.5), near = (4 * merge / parts[p + 6]) ** 2;
    const alike = (a: number, b: number) => look[a] === look[b] && (uv[(base + a) * 2] - uv[(base + b) * 2]) ** 2 + (uv[(base + a) * 2 + 1] - uv[(base + b) * 2 + 1]) ** 2 <= near;
    reps.length = 0, grid.clear();
    wide.fill(0, 0, n);
    for (let t = t0[i]; t < t0[i + 1]; t += 3) {
      const a = local[t], b = local[t + 1], c = local[t + 2], A = (base + a) * 3, B = (base + b) * 3, C = (base + c) * 3;
      const ux = pos[B] - pos[A], uy = pos[B + 1] - pos[A + 1], uz = pos[B + 2] - pos[A + 2], wx = pos[C] - pos[A], wy = pos[C + 1] - pos[A + 1], wz = pos[C + 2] - pos[A + 2];
      const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
      const edge = Math.max(ux * ux + uy * uy + uz * uz, wx * wx + wy * wy + wz * wz, (ux - wx) ** 2 + (uy - wy) ** 2 + (uz - wz) ** 2);
      if (x * x + y * y + z * z > r2 * edge) wide[a] = wide[b] = wide[c] = 1; // higher than `merge` over its longest side
    }
    for (let pass = 1; pass >= 0; pass--) for (let v = 0; v < n; v++) {
      if (wide[v] !== pass) continue;
      const o = (base + v) * 3, x = pos[o], y = pos[o + 1], z = pos[o + 2];
      const a = signed(nor[(base + v) * 2]) / 2047, b = signed(nor[(base + v) * 2 + 1]) / 2047, e = 1 - Math.abs(a) - Math.abs(b);
      const X = e < 0 ? Math.sign(a) * (1 - Math.abs(b)) : a, Y = e < 0 ? Math.sign(b) * (1 - Math.abs(a)) : b, far = flat * Math.sqrt(X * X + Y * Y + e * e);
      const joins = (k: number) => { if (!pass) return true; const q = (base + reps[k]) * 3; return Math.abs((pos[q] - x) * X + (pos[q + 1] - y) * Y + (pos[q + 2] - z) * e) <= far; };
      let c = -1;
      // Large parts by a grid (quicker, a little less thorough), small ones by comparing.
      if (big) {
        const g = r * 1.6, key = (Math.round(x / g) * 65536 + Math.round(y / g)) * 65536 + Math.round(z / g), first = grid.get(key) ?? -1;
        for (c = first; c >= 0 && !joins(c); ) c = chain[c];
        if (c < 0) (chain[reps.length] = first), grid.set(key, reps.length);
      } else for (let k = 0; k < reps.length; k++) { const q = (base + reps[k]) * 3, a = pos[q] - x, b = pos[q + 1] - y, d = pos[q + 2] - z; if (a * a + b * b + d * d <= r2 && joins(k)) { c = k; break; } }
      if (c < 0) (c = reps.length), reps.push(v);
      spot[v] = c, kept[v] = -1, next[v] = -1;
      const ax = Math.abs(X), ay = Math.abs(Y), az = Math.abs(e);
      look[v] = (parts[p + 9] ? chart[base + v] * 8 : 0) + (ax > ay && ax > az ? (X > 0 ? 0 : 1) : ay > az ? (Y > 0 ? 2 : 3) : e > 0 ? 4 : 5);
      let t = reps[c];
      if (t !== v) { while (!alike(t, v) && next[t] >= 0) t = next[t]; if (!alike(t, v)) (next[t] = v), (t = v); }
      twin[v] = t;
    }
    let m = 0;
    from.room(n), out.room(n * 3), idx.room(t0[i + 1] - t0[i]);
    for (let t = t0[i]; t < t0[i + 1]; t += 3) {
      const a = local[t], b = local[t + 1], c = local[t + 2];
      if (spot[a] === spot[b] || spot[b] === spot[c] || spot[a] === spot[c]) continue;
      for (const v of [a, b, c]) {
        const w = twin[v];
        if (kept[w] < 0) {
          const q = (base + reps[spot[w]]) * 3;
          kept[w] = m++;
          from.a[from.n++] = w;
          out.a[out.n++] = pos[q], out.a[out.n++] = pos[q + 1], out.a[out.n++] = pos[q + 2];
        }
        idx.a[idx.n++] = kept[w];
      }
    }
    vs[i + 1] = from.n, ts[i + 1] = idx.n;
    if ((work += big ? n : n * (4 + reps.length * 0.1)) > 60000) (work = 0), yield;
  }
  return { v0: vs, from: from.done(), pos: out.done(), t0: ts, idx: idx.done() };
}

/** A module's parts in memory; makes buffers for the graphics card from them on demand. */
export class Stock {
  readonly lo = new Vector3(1e9, 1e9, 1e9);
  step = 0;
  /** Of everything at the finest level. */
  vertices = 0;
  triangles = 0;
  readonly clusters: Cluster[] = [];
  private levels: Level[] = [];
  private order = new Uint32Array(0);
  private c0 = new Uint32Array(0);
  private slots: number[][] = [];

  private constructor(private readonly a: Asset) {}

  static *unpack(asset: Asset): Generator<void, Stock> {
    const me = new Stock(asset), { head, arrays: A } = asset, { lo } = me;
    const parts = A.parts as Float32Array, inst = A.inst as Uint16Array, place = A.place as Float32Array;
    const pos = A.pos as Uint16Array, nor = A.nor as Uint16Array, chart = A.chart as Uint16Array, idx = A.idx as Uint16Array;
    const NP = parts.length / PS, NI = inst.length / 6;
    const v0 = new Uint32Array(NP + 1), t0 = new Uint32Array(NP + 1), c0 = (me.c0 = new Uint32Array(NP + 1));
    for (let i = 0; i < NP; i++) {
      const p = i * PS;
      v0[i + 1] = v0[i] + parts[p + 7], t0[i + 1] = t0[i] + parts[p + 8] * 3, c0[i + 1] = c0[i] + Math.max(1, parts[p + 9]);
    }
    // Indices back from "distance to the highest so far".
    const local = new Uint16Array(idx.length), all = new Uint16Array(pos.length / 3);
    for (let i = 0; i < NP; i++) for (let k = t0[i], top = 0; k < t0[i + 1]; k++) if ((local[k] = top - idx[k]) === top) top++;
    for (let i = 0; i < NP; i++) for (let v = v0[i]; v < v0[i + 1]; v++) all[v] = v - v0[i];
    delete A.idx;
    me.levels = [{ v0, from: all, pos, t0, idx: local }];
    yield;
    for (const { merge } of LOD.slice(1)) me.levels.push(yield* coarser(NP, parts, v0, t0, local, pos, nor, chart, A.uv as Uint16Array, merge));

    // Bounds of every copy, from the box of its part.
    const bx = new Float32Array(NP * 6), hi = new Vector3(-1e9, -1e9, -1e9);
    for (let i = 0; i < NP; i++) {
      const p = i * PS, q = parts[p + 3], b = [65535, 65535, 65535, 0, 0, 0];
      for (let v = v0[i] * 3; v < v0[i + 1] * 3; v++) { const k = v % 3; if (pos[v] < b[k]) b[k] = pos[v]; if (pos[v] > b[k + 3]) b[k + 3] = pos[v]; }
      for (let k = 0; k < 6; k++) bx[i * 6 + k] = parts[p + (k % 3)] + b[k] * q;
    }
    yield;
    const mid = new Float32Array(NI * 4), ext = new Float32Array(NI * 3), long = [0, 1, 2].sort((p, q) => head.grid.hi[q] - head.grid.lo[q] - (head.grid.hi[p] - head.grid.lo[p]))[0];
    const bays = head.probes.length, order = new Uint32Array(NI), key = new Uint16Array(NI);
    // How far a moving part can get from its place: a door turns about its own edge, a hatch swings up under the overhead.
    const reach = head.nodes.map((n) => { while (n.in) n = head.nodes[n.in - 1]; return n.id.startsWith("hatch:") ? 1.2 : n.follow ? 0.75 : 0; });
    for (let i = 0; i < NI; i++) {
      const p = inst[i * 6], b = p * 6;
      me.matrix(i);
      let r = 0;
      for (let k = 0; k < 3; k++) {
        let c = place[i * 4 + k], e = 0;
        for (let j = 0; j < 3; j++) c += (M[k * 3 + j] * (bx[b + j] + bx[b + 3 + j])) / 2, e += (Math.abs(M[k * 3 + j]) * (bx[b + 3 + j] - bx[b + j])) / 2;
        mid[i * 4 + k] = c, ext[i * 3 + k] = e;
        r += e * e;
        lo.setComponent(k, Math.min(lo.getComponent(k), c - e)), hi.setComponent(k, Math.max(hi.getComponent(k), c + e));
      }
      r = mid[i * 4 + 3] = Math.sqrt(r);
      // Groups are small, a wall of a bay each, so that most of them are far enough for coarser triangles. What runs through several
      // bays, and what swings with a hatch, has a group of its own, or it would make the others near.
      let bay = 0, best = 1e9;
      for (let k = 0; k < bays; k++) { const d = Math.abs(head.probes[k][long] - mid[i * 4 + long]); if (d < best) (best = d), (bay = k); }
      const size = r * 2 < SIZE[0] ? 0 : r * 2 < SIZE[1] ? 1 : 2;
      const a = (long + 1) % 3, c = (long + 2) % 3, da = mid[i * 4 + a] - (head.room[0][a] + head.room[1][a]) / 2, dc = mid[i * 4 + c] - (head.room[0][c] + head.room[1][c]) / 2;
      const node = inst[i * 6 + 2], wall = r > 0.95 || (node && reach[node - 1]) ? 4 : Math.abs(da) > Math.abs(dc) ? (da > 0 ? 0 : 1) : dc > 0 ? 2 : 3;
      key[i] = (bay * 5 + wall) * 3 + size;
      order[i] = i;
      me.vertices += parts[p * PS + 7], me.triangles += parts[p * PS + 8];
    }
    me.order = order.sort((p, q) => key[p] - key[q] || p - q);
    yield;
    me.step = Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) / 65534;
    me.slots = head.palettes.map((p) => p.map((m) => INDEX.get(head.materials[m]) ?? 0));
    for (let o = 0, was = -1; o < NI; o++) {
      const i = order[o], node = inst[i * 6 + 2];
      if (key[i] !== was) me.clusters.push({ bay: Math.floor(key[i] / 15), size: key[i] % 3, first: o, last: o, box: new Box3() });
      was = key[i];
      const c = me.clusters[me.clusters.length - 1];
      c.last = o;
      for (let k = 0; k < 3; k++) {
        const m = mid[i * 4 + k], e = node ? mid[i * 4 + 3] * 2 + reach[node - 1] : ext[i * 3 + k];
        c.box.min.setComponent(k, Math.min(c.box.min.getComponent(k), m - e)), c.box.max.setComponent(k, Math.max(c.box.max.getComponent(k), m + e));
      }
    }
    return me;
  }

  /** The turn and size of copy i, into M. */
  private matrix(i: number) {
    const turn = this.a.arrays.turn as Uint16Array, x = signed(turn[i * 4]) / 32767, y = signed(turn[i * 4 + 1]) / 32767, z = signed(turn[i * 4 + 2]) / 32767, w = signed(turn[i * 4 + 3]) / 32767, s = (this.a.arrays.place as Float32Array)[i * 4 + 3];
    M[0] = (1 - 2 * (y * y + z * z)) * s, M[1] = 2 * (x * y - z * w) * s, M[2] = 2 * (x * z + y * w) * s;
    M[3] = 2 * (x * y + z * w) * s, M[4] = (1 - 2 * (x * x + z * z)) * s, M[5] = 2 * (y * z - x * w) * s;
    M[6] = 2 * (x * z - y * w) * s, M[7] = 2 * (y * z + x * w) * s, M[8] = (1 - 2 * (x * x + y * y)) * s;
  }

  /**
   * A group's buffers at one level. 20 bytes a corner: place (3 x u16, `* step + lo`) and node (u16; the top bit: it only hides
   * behind that node, it doesn't ride on it); normal (octahedral, 2 x u8), row in materials.json, seed; uv in 1/4 mm (2 x u16);
   * lightmap in 1/16 texel (2 x u16).
   */
  *build(c: Cluster, level: number, slice = 5000): Generator<void, BufferGeometry> {
    const { lo, step, order, c0 } = this, A = this.a.arrays, { v0, from, pos, t0, idx } = this.levels[level], fine = this.levels[0].v0;
    const parts = A.parts as Float32Array, inst = A.inst as Uint16Array, place = A.place as Float32Array, nor = A.nor as Uint16Array, uv = A.uv as Uint16Array, chart = A.chart as Uint16Array, slot = A.slot as Uint16Array, charts = A.charts as Float32Array;
    let nv = 0, nt = 0;
    for (let o = c.first; o <= c.last; o++) { const p = inst[order[o] * 6]; nv += v0[p + 1] - v0[p], nt += t0[p + 1] - t0[p]; }
    const P = new Uint16Array(nv * 4), S = new Uint8Array(nv * 4), U = new Uint16Array(nv * 2), L = new Uint16Array(nv * 2), T = nv > 65535 ? new Uint32Array(nt) : new Uint16Array(nt);
    let v = 0, t = 0, due = slice;
    for (let o = c.first; o <= c.last; o++) {
      const i = order[o], q = i * 6, p = inst[q], b = p * PS, base = v;
      if (v0[p] === v0[p + 1]) continue;
      this.matrix(i);
      const m0 = M[0] / step, m1 = M[1] / step, m2 = M[2] / step, m3 = M[3] / step, m4 = M[4] / step, m5 = M[5] / step, m6 = M[6] / step, m7 = M[7] / step, m8 = M[8] / step;
      const r0 = M[0], r1 = M[1], r2 = M[2], r3 = M[3], r4 = M[4], r5 = M[5], r6 = M[6], r7 = M[7], r8 = M[8];
      const px = (place[i * 4] - lo.x) / step + 0.5, py = (place[i * 4 + 1] - lo.y) / step + 0.5, pz = (place[i * 4 + 2] - lo.z) / step + 0.5;
      const x0 = parts[b], y0 = parts[b + 1], z0 = parts[b + 2], qs = parts[b + 3], uq = parts[b + 6] * 4000, nc = parts[b + 9];
      const node = inst[q + 2] | (inst[q + 5] ? 0x8000 : 0), bu = inst[q + 3] * 4, bv = inst[q + 4] * 4, pal = this.slots[inst[q + 1]], seed = (i * 97 + 13) & 255;
      for (let j = v0[p], end = v0[p + 1]; j < end; j++, v++) {
        const k = fine[p] + from[j], x = x0 + pos[j * 3] * qs, y = y0 + pos[j * 3 + 1] * qs, z = z0 + pos[j * 3 + 2] * qs;
        P[v * 4] = m0 * x + m1 * y + m2 * z + px, P[v * 4 + 1] = m3 * x + m4 * y + m5 * z + py, P[v * 4 + 2] = m6 * x + m7 * y + m8 * z + pz, P[v * 4 + 3] = node;
        // Normal: out of its octahedron, turned, and in again.
        let nx = signed(nor[k * 2]) / 2047, ny = signed(nor[k * 2 + 1]) / 2047;
        const nz = 1 - Math.abs(nx) - Math.abs(ny);
        if (nz < 0) { const e = nx; nx = (1 - Math.abs(ny)) * (nx < 0 ? -1 : 1); ny = (1 - Math.abs(e)) * (ny < 0 ? -1 : 1); }
        const X = r0 * nx + r1 * ny + r2 * nz, Y = r3 * nx + r4 * ny + r5 * nz, Z = r6 * nx + r7 * ny + r8 * nz, l = Math.abs(X) + Math.abs(Y) + Math.abs(Z) || 1;
        let a1 = X / l, a2 = Y / l;
        if (Z < 0) { const e = a1; a1 = (1 - Math.abs(a2)) * (a1 < 0 ? -1 : 1); a2 = (1 - Math.abs(e)) * (a2 < 0 ? -1 : 1); }
        S[v * 4] = a1 * 127 + 127.5, S[v * 4 + 1] = a2 * 127 + 127.5, S[v * 4 + 2] = pal[slot[k]], S[v * 4 + 3] = seed;
        U[v * 2] = Math.min(65535, uv[k * 2] * uq), U[v * 2 + 1] = Math.min(65535, uv[k * 2 + 1] * uq);
        let lu: number, lv: number;
        if (nc) {
          const w = (c0[p] + chart[k]) * 7, u0 = parts[b + 4] + uv[k * 2] * parts[b + 6], w0 = parts[b + 5] + uv[k * 2 + 1] * parts[b + 6], sw = charts[w + 6] > 0.5;
          lu = charts[w] + ((sw ? w0 : u0) - charts[w + 2]) * charts[w + 4], lv = charts[w + 1] + ((sw ? u0 : w0) - charts[w + 3]) * charts[w + 5];
        } else {
          const w = c0[p] * 7;
          lu = charts[w] + x * charts[w + 2], lv = charts[w + 1] + y * charts[w + 3];
        }
        L[v * 2] = (lu + bu) * 16, L[v * 2 + 1] = (lv + bv) * 16;
      }
      for (let k = t0[p], end = t0[p + 1]; k < end; k++) T[t++] = base + idx[k];
      if (v > due) (due = v + slice), yield;
    }
    const g = new BufferGeometry();
    g.setAttribute("aPos", new BufferAttribute(P, 4)), g.setAttribute("aLook", new BufferAttribute(S, 4)), g.setAttribute("aUv", new BufferAttribute(U, 2)), g.setAttribute("aLm", new BufferAttribute(L, 2));
    g.setIndex(new BufferAttribute(T, 1));
    // The graphics card has them once they are drawn: let the arrays go.
    for (const x of [...Object.values(g.attributes), g.index!]) (x as BufferAttribute).onUpload(function (this: BufferAttribute) { (this as { array: unknown }).array = new (this.array.constructor as Uint16ArrayConstructor)(0); });
    g.boundingBox = c.box, g.boundingSphere = c.box.getBoundingSphere(new Sphere());
    g.userData.bytes = nv * 20 + T.byteLength, g.userData.triangles = nt / 3;
    return g;
  }
}
const M = new Float32Array(9);
