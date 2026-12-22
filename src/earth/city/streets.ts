import { Simplex3 } from "../../engine/noise";
import { CITY, inland, RIVER, riverDistance } from "../layout";
import { area, centroid, clamp, curve, dedupe, inset, isSimple, segDist, smooth, type P2 } from "./geo";
import { BRIDGE, COMMON, FORD, STADIUM } from "./sites";

/**
 * The street plan. Real coastal cities are several grids that each obey the
 * nearest strong line (shore, river, main avenue) and meet at awkward angles,
 * so: a cross field (Chen et al. 2008) blended from those lines, streets traced
 * along it at even spacing (Jobard & Lefer), then the planar graph is cut into
 * blocks. Every block keeps its own half of the streets around it, so road,
 * kerb, pavement and lots tile the ground with no overlaps by construction.
 */
export const enum Road {
  /** Half-width 11 m: two lanes and a kerb lane each way. */
  Avenue = 0,
  /** 7 m: a lane and parking each way. */
  Street = 1,
  /** 4.6 m: residential. */
  Lane = 2,
}
export const HALF = [11, 7, 4.6] as const;
export const PAVEMENT = [4.6, 3.4, 2.2] as const;

export interface Chain {
  /** From junction to junction. */
  pts: P2[];
  a: number;
  b: number;
  road: Road;
  length: number;
  /** Where the crossings go: distance from each end to the edge of the widest street there. */
  setA: number;
  setB: number;
}

export interface BlockEdge {
  chain: number;
  /** Distance along the chain at the start and end of this edge. */
  s0: number;
  s1: number;
}
export interface Block {
  /** Centre line of the streets around, and the kerb line (same count, one point per centre point). */
  outer: P2[];
  kerb: P2[];
  /** The kerb with its corners cut, the back of the pavement (same count), and that again without repeated points: the land. */
  round: P2[];
  walk: P2[];
  inner: P2[];
  edges: BlockEdge[];
  centre: P2;
  area: number;
}

export interface Streets {
  chains: Chain[];
  /** Chains meeting at each junction. */
  nodes: { x: number; z: number; chains: number[] }[];
  blocks: Block[];
  /** The outside of town: the far half of the outermost streets. Not a real block (area < 0). */
  rims: Block[];
  /** How far along its axis (m from the middle) the Mouth Bridge's road runs before it meets a street at each end. */
  bridge: { west: number; east: number };
}

const riverX = (z: number) => {
  for (let i = 0; i + 1 < RIVER.length; i++) {
    const a = RIVER[i], b = RIVER[i + 1];
    if (z <= b.z || i === RIVER.length - 2) return a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z);
  }
  return 0;
};
const smin = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};

/** How far back from the water the shore road runs: further where the port's yard is. */
const shoreSet = (x: number) => 78 + 110 * smooth(-1050, -1220, x);
const westShore = (x: number, z: number) => smin(inland(x, z) - shoreSet(x), riverDistance(x, z) - 64, 120);
const eastShore = (x: number, z: number) => smin(inland(x, z) - 72, riverDistance(x, z) - 64, 100);

const noise = new Simplex3(4207);

/** > 0 where streets may run. */
export function buildable(x: number, z: number): number {
  const wob = 170 * noise.noise(x / 900, z / 900, 3);
  if (x < riverX(z)) {
    const d = Math.hypot(x - CITY.x, (z - CITY.z) * (z < CITY.z ? 1.08 : 0.8));
    return Math.min(westShore(x, z), 2440 - d + wob, x + 2030);
  }
  return Math.min(eastShore(x, z), 960 - Math.hypot(x - 3030, (z + 1020) * 0.9) + wob * 0.6);
}

/** 0 at the centre of downtown, 1 at its edge. */
export const downtown = (x: number, z: number) => Math.hypot((x - 560) / 640, (z + 830) / 780);

/** Street direction (radians, any of four). */
function heading(x: number, z: number): number {
  let c = 0, s = 0;
  const add = (a: number, w: number) => ((c += Math.cos(4 * a) * w), (s += Math.sin(4 * a) * w));
  const e = 25;
  const grad = (f: (x: number, z: number) => number) => Math.atan2(f(x, z + e) - f(x, z - e), f(x + e, z) - f(x - e, z));
  const i = Math.max(0, inland(x, z) - 60), r = Math.max(0, riverDistance(x, z) - 60);
  add(grad(inland), 1.5 * Math.exp(-((i / 520) ** 2)));
  add(grad(riverDistance), 1.1 * Math.exp(-((r / 330) ** 2)));
  add(-0.2, 1.7 * Math.exp(-(downtown(x, z) ** 2) / 1.6));
  add(0.09, 0.8 * Math.exp(-(((x + 1500) / 800) ** 2)));
  // Up the slopes the streets drift and curl.
  const hill = smooth(-1500, -2600, z);
  add(0.55 * noise.noise(x / 1500, z / 1500, 9) + 0.15, 0.35 + 0.8 * hill);
  return Math.atan2(s, c) / 4;
}

/** Spacing between parallel streets: `long` side of the block or the short one. */
function spacing(x: number, z: number, long: boolean): number {
  const d = downtown(x, z);
  const t = smooth(1, 2.2, d), out = smooth(2.2, 3.2, d);
  return long ? 118 + 34 * t + 20 * out : 88 - 6 * t - 2 * out;
}

interface Street {
  pts: P2[];
  road: Road;
  long: boolean;
}

/** Evenly spaced samples of all streets, to keep new ones at a distance. */
class Samples {
  private cells = new Map<number, number[]>();
  private data: number[] = [];
  constructor(private size = 40) {}
  private key(x: number, z: number) {
    return (Math.floor(x / this.size) + 2048) * 4096 + Math.floor(z / this.size) + 2048;
  }
  add(p: readonly P2[]) {
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const k = this.key(p[i].x, p[i].z), at = this.data.length;
      this.data.push(p[i].x, p[i].z, (b.x - a.x) / l, (b.z - a.z) / l);
      const c = this.cells.get(k);
      if (c) c.push(at);
      else this.cells.set(k, [at]);
    }
  }
  /** Is there a street within r running roughly the same way as (dx, dz)? */
  parallel(x: number, z: number, dx: number, dz: number, r: number): boolean {
    const { size, data } = this;
    for (let cx = Math.floor((x - r) / size); cx <= Math.floor((x + r) / size); cx++)
      for (let cz = Math.floor((z - r) / size); cz <= Math.floor((z + r) / size); cz++) {
        const c = this.cells.get((cx + 2048) * 4096 + cz + 2048);
        if (!c) continue;
        for (const i of c) {
          const px = data[i] - x, pz = data[i + 1] - z;
          if (px * px + pz * pz < r * r && Math.abs(data[i + 2] * dx + data[i + 3] * dz) > 0.72) return true;
        }
      }
    return false;
  }
}

/** Follow f = 0 from near (x, z), keeping f > 0 on the left. */
function contour(f: (x: number, z: number) => number, x: number, z: number, stop: (x: number, z: number, n: number) => boolean): P2[] {
  const out: P2[] = [];
  const e = 4;
  for (let n = 0; n < 1200; n++) {
    let gx = 0, gz = 0;
    for (let k = 0; k < 3; k++) {
      gx = (f(x + e, z) - f(x - e, z)) / (2 * e);
      gz = (f(x, z + e) - f(x, z - e)) / (2 * e);
      const g2 = gx * gx + gz * gz || 1, v = f(x, z);
      x -= (gx * v) / g2;
      z -= (gz * v) / g2;
    }
    if (stop(x, z, n)) break;
    out.push({ x, z });
    const l = Math.hypot(gx, gz) || 1;
    x -= (gz / l) * 12;
    z += (gx / l) * 12;
  }
  return out;
}

export async function planStreets(breathe: () => Promise<void>): Promise<Streets> {
  const streets: Street[] = [];
  const samples = new Samples();
  const queue: { x: number; z: number; long: boolean }[] = [];
  const put = (pts: P2[], road: Road, long: boolean) => {
    if (pts.length < 2) return;
    streets.push({ pts, road, long });
    samples.add(pts);
    // Every street is a place for the other family to start from.
    let run = 40;
    for (let i = 1; i < pts.length; i++) {
      run += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      if (run < 24) continue;
      run = 0;
      queue.push({ x: pts[i].x, z: pts[i].z, long: !long });
    }
  };

  // --- The strong lines first: shore drive, river drives, the avenue to Halden Field, the boulevard, the ring.
  put(contour(westShore, -1990, 780, (_, z, n) => n > 20 && z < -2700), Road.Avenue, true);
  await breathe();
  put(contour(eastShore, 2420, -1900, (x, z, n) => n > 20 && (x > 3620 || z < -2100)), Road.Street, true);
  await breathe();
  put(curve([{ x: -2060, z: -560 }, { x: -1100, z: -610 }, { x: -200, z: -700 }, { x: 560, z: -830 }, { x: 1300, z: -1010 }, { x: 1900, z: -1130 }, { x: FORD.x0 + 8, z: FORD.z }]), Road.Avenue, true);
  put(curve([{ x: FORD.x1 - 8, z: FORD.z }, { x: 2900, z: -1190 }, { x: 3700, z: -1290 }]), Road.Avenue, true);
  put(curve([{ x: 700, z: 1500 }, { x: 560, z: 900 }, { x: 470, z: 200 }, { x: 440, z: -500 }, { x: 330, z: -1200 }, { x: 130, z: -2100 }, { x: 60, z: -3100 }]), Road.Avenue, false);
  put(curve([{ x: -1330, z: 1000 }, { x: -1290, z: 300 }, { x: -1240, z: -600 }, { x: -1060, z: -1450 }, { x: -480, z: -2150 }, { x: 420, z: -2440 }, { x: 1400, z: -2400 }, { x: 2050, z: -2280 }, { x: 2560, z: -2200 }]), Road.Avenue, true);
  put(curve([{ x: 1600, z: 1330 }, { x: 1530, z: 500 }, { x: 1480, z: -200 }, { x: 1420, z: -1050 }, { x: 1300, z: -1800 }, { x: 1180, z: -2420 }]), Road.Avenue, false);
  await breathe();

  // --- Fill in between.
  const STEP = 10;
  const trace = (x: number, z: number, a0: number, sep: number): P2[] => {
    const half = (sign: number) => {
      const out: P2[] = [];
      let px = x, pz = z, a = a0 + (sign < 0 ? Math.PI : 0);
      for (let n = 0; n < 420; n++) {
        const h = heading(px, pz), k = Math.round((a - h) / (Math.PI / 2));
        const want = h + (k * Math.PI) / 2;
        a += clamp(want - a, -0.16, 0.16);
        px += Math.cos(a) * STEP;
        pz += Math.sin(a) * STEP;
        if (buildable(px, pz) < -26) break;
        if (n > 1 && samples.parallel(px, pz, Math.cos(a), Math.sin(a), sep * 0.62)) break;
        out.push({ x: px, z: pz });
      }
      return out;
    };
    const back = half(-1).reverse();
    return [...back, { x, z }, ...half(1)];
  };
  for (let q = 0; q < queue.length; q++) {
    if (q % 24 === 0) await breathe();
    const { x, z, long } = queue[q];
    if (buildable(x, z) < 6) continue;
    const near = streets.length ? heading(x, z) : 0;
    // The family that runs across the street we start on: the branch furthest from it.
    for (const a of [near, near + Math.PI / 2]) {
      const sep = spacing(x, z, !long);
      if (samples.parallel(x, z, Math.cos(a), Math.sin(a), sep * 0.92)) continue;
      const pts = trace(x, z, a, sep);
      if (pts.length < 9) continue;
      const d = downtown(x, z);
      put(pts, d < 1.9 || (long && noise.noise(x / 300, z / 300, 5) > 0.2) ? Road.Street : Road.Lane, long);
      break;
    }
  }
  await breathe();
  return cut(streets, breathe);
}

/** Streets → junctions and chains → blocks. */
async function cut(streets: Street[], breathe: () => Promise<void>): Promise<Streets> {
  // 1. Where segments cross.
  const segs: { a: P2; b: P2; street: number; i: number; cuts: { t: number; node: number }[] }[] = [];
  const cell = 40, grid = new Map<number, number[]>();
  const V: P2[] = [];
  streets.forEach((st, street) => {
    for (let i = 0; i + 1 < st.pts.length; i++) segs.push({ a: st.pts[i], b: st.pts[i + 1], street, i, cuts: [] });
  });
  for (let k = 0; k < segs.length; k++) {
    if (k % 400 === 0) await breathe();
    const { a, b } = segs[k];
    const seen = new Set<number>();
    for (let cx = Math.floor(Math.min(a.x, b.x) / cell); cx <= Math.floor(Math.max(a.x, b.x) / cell); cx++)
      for (let cz = Math.floor(Math.min(a.z, b.z) / cell); cz <= Math.floor(Math.max(a.z, b.z) / cell); cz++) {
        const key = (cx + 2048) * 4096 + cz + 2048, list = grid.get(key);
        if (!list) {
          grid.set(key, [k]);
          continue;
        }
        for (const o of list) {
          if (seen.has(o)) continue;
          seen.add(o);
          const s = segs[o];
          if (s.street === segs[k].street && Math.abs(s.i - segs[k].i) < 2) continue;
          const dx = b.x - a.x, dz = b.z - a.z, ex = s.b.x - s.a.x, ez = s.b.z - s.a.z, den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-6) continue;
          const t = ((s.a.x - a.x) * ez - (s.a.z - a.z) * ex) / den, u = ((s.a.x - a.x) * dz - (s.a.z - a.z) * dx) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const node = V.push({ x: a.x + dx * t, z: a.z + dz * t }) - 1;
          segs[k].cuts.push({ t, node });
          s.cuts.push({ t: u, node });
        }
        list.push(k);
      }
  }
  // 2. Edges between consecutive points; junctions absorb street points closer than 4 m.
  type E = { a: number; b: number; road: Road };
  let E: E[] = [];
  let at = 0;
  for (const st of streets) {
    await breathe();
    const list: number[] = [];
    const isX: boolean[] = [];
    const n = st.pts.length - 1;
    for (let i = 0; i <= n; i++) {
      list.push(V.push(st.pts[i]) - 1);
      isX.push(false);
      if (i < n) for (const c of segs[at + i].cuts.sort((p, q) => p.t - q.t)) list.push(c.node), isX.push(true);
    }
    at += n;
    let prev = -1, prevX = false;
    for (let i = 0; i < list.length; i++) {
      if (prev >= 0 && !isX[i]) {
        const v = V[list[i]];
        const next = isX[i + 1] ? V[list[i + 1]] : null;
        if ((prevX && Math.hypot(v.x - V[prev].x, v.z - V[prev].z) < 4) || (next && Math.hypot(v.x - next.x, v.z - next.z) < 4)) continue;
      }
      if (prev >= 0 && prev !== list[i]) E.push({ a: prev, b: list[i], road: st.road });
      prev = list[i];
      prevX = isX[i];
    }
  }
  // 3. Clear the big sites, and the ground the bridge's ramps need.
  const axis = (s: number): P2 => ({ x: BRIDGE.x + BRIDGE.dx * s, z: BRIDGE.z + BRIDGE.dz * s });
  const ramps = [[axis(-BRIDGE.half + 16), axis(-BRIDGE.half + 150)], [axis(BRIDGE.half - 150), axis(BRIDGE.half - 16)]] as const;
  const cleared = (p: P2) =>
    Math.hypot((p.x - COMMON.x) / COMMON.rx, (p.z - COMMON.z) / COMMON.rz) < 1 ||
    Math.hypot(p.x - STADIUM.x, p.z - STADIUM.z) < STADIUM.clear ||
    ramps.some(([a, b]) => segDist(p.x, p.z, a, b) < 17);
  await breathe();
  E = E.filter((e) => e.road === Road.Avenue || !(cleared(V[e.a]) || cleared(V[e.b])));
  await breathe();

  // 4. Prune dead ends, merge junctions closer than a street is wide, repeat until quiet.
  const parent = V.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  interface C {
    ids: number[];
    road: Road;
  }
  let chains: C[] = [];
  const avenue = new Uint8Array(V.length);
  for (const e of E) if (e.road === Road.Avenue) avenue[e.a] = avenue[e.b] = 1;
  for (let round = 0; round < 12; round++) {
    await breathe();
    const adj = new Map<number, number[]>();
    const seen = new Set<number>();
    const keep: E[] = [];
    let n = 0;
    for (const e of E) {
      if (++n % 1500 === 0) await breathe();
      const a = find(e.a), b = find(e.b);
      if (a === b) continue;
      const key = Math.min(a, b) * 1048576 + Math.max(a, b);
      if (seen.has(key)) continue;
      seen.add(key);
      const i = keep.push({ a, b, road: e.road }) - 1;
      for (const v of [a, b]) adj.get(v)?.push(i) ?? adj.set(v, [i]);
    }
    E = keep;
    await breathe();
    const dead = new Set<number>();
    const stack = [...adj].filter(([, l]) => l.length === 1).map(([v]) => v);
    while (stack.length) {
      const v = stack.pop()!, l = adj.get(v)!.filter((i) => !dead.has(i));
      if (l.length !== 1) continue;
      dead.add(l[0]);
      stack.push(E[l[0]].a === v ? E[l[0]].b : E[l[0]].a);
    }
    const live = (v: number) => adj.get(v)!.filter((i) => !dead.has(i));
    chains = [];
    const used = new Set<number>();
    await breathe();
    for (const [v] of adj) {
      if (++n % 1000 === 0) await breathe();
      const l = live(v);
      if (l.length < 3) continue;
      for (const first of l) {
        if (used.has(first)) continue;
        const ids = [v];
        let cur = v, e = first, road = Road.Lane;
        for (;;) {
          used.add(e);
          road = Math.min(road, E[e].road) as Road;
          cur = E[e].a === cur ? E[e].b : E[e].a;
          ids.push(cur);
          const m = live(cur);
          if (m.length !== 2) break;
          e = m[0] === e ? m[1] : m[0];
        }
        chains.push({ ids, road });
      }
    }
    await breathe();
    E = E.filter((_, i) => !dead.has(i));
    let merged = 0;
    for (const c of chains) {
      let len = 0;
      for (let i = 1; i < c.ids.length; i++) len += Math.hypot(V[c.ids[i]].x - V[c.ids[i - 1]].x, V[c.ids[i]].z - V[c.ids[i - 1]].z);
      const a = c.ids[0], b = c.ids[c.ids.length - 1];
      if (len > (c.road === Road.Lane ? 26 : 36) || a === b || find(a) !== a || find(b) !== b) continue;
      merged++;
      const [into, from] = avenue[a] ? [a, b] : [b, a];
      if (!avenue[into]) V[into] = { x: (V[a].x + V[b].x) / 2, z: (V[a].z + V[b].z) / 2 };
      for (const i of c.ids) if (i !== into) parent[find(i)] = into;
      parent[from] = into;
    }
    if (!merged && !dead.size) break;
  }

  // 5. Straighten: fewer points, kinks at merged junctions gone.
  const thin = (p: P2[], tol: number): P2[] => {
    if (p.length < 3) return p;
    let best = 0, k = 0;
    const a = p[0], b = p[p.length - 1];
    for (let i = 1; i < p.length - 1; i++) {
      const d = segDist(p[i].x, p[i].z, a, b);
      if (d > best) (best = d), (k = i);
    }
    return best < tol ? [a, b] : [...thin(p.slice(0, k + 1), tol).slice(0, -1), ...thin(p.slice(k), tol)];
  };
  const nodeOf = new Map<number, number>();
  const nodes: Streets["nodes"] = [];
  const nid = (v: number) => {
    let n = nodeOf.get(v);
    if (n === undefined) nodeOf.set(v, (n = nodes.push({ x: V[v].x, z: V[v].z, chains: [] }) - 1));
    return n;
  };
  const out: Chain[] = [];
  await breathe();
  for (const c of chains) {
    if (out.length % 200 === 0) await breathe();
    let p = c.ids.map((i) => V[i]);
    // A point right next to a junction bends the street sharply after a merge.
    p = p.filter((q, i) => i === 0 || i === p.length - 1 || (Math.hypot(q.x - p[0].x, q.z - p[0].z) > 14 && Math.hypot(q.x - p[p.length - 1].x, q.z - p[p.length - 1].z) > 14));
    p = thin(p, 0.7);
    let length = 0;
    for (let i = 1; i < p.length; i++) length += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
    const id = out.length, a = nid(c.ids[0]), b = nid(c.ids[c.ids.length - 1]);
    if (a === b && p.length < 4) continue;
    out.push({ pts: p, a, b, road: c.road, length, setA: 0, setB: 0 });
    nodes[a].chains.push(id);
    nodes[b].chains.push(id);
  }
  for (const c of out) {
    const set = (n: number) => Math.max(...nodes[n].chains.map((i) => HALF[out[i].road])) + 1.5;
    c.setA = set(c.a);
    c.setB = set(c.b);
  }
  await breathe();

  // 6. Faces: at each junction leave by the next chain clockwise. Half-chain h = 2·id (a→b) or 2·id + 1.
  const leave = (h: number) => {
    const c = out[h >> 1], p = c.pts;
    const [a, b] = h & 1 ? [p[p.length - 1], p[p.length - 2]] : [p[0], p[1]];
    return Math.atan2(b.z - a.z, b.x - a.x);
  };
  const next = new Int32Array(out.length * 2).fill(-1);
  nodes.forEach((_, n) => {
    const outs: { h: number; a: number }[] = [];
    for (const i of new Set(nodes[n].chains)) {
      if (out[i].a === n) outs.push({ h: i * 2, a: 0 });
      if (out[i].b === n) outs.push({ h: i * 2 + 1, a: 0 });
    }
    for (const o of outs) o.a = leave(o.h);
    outs.sort((p, q) => p.a - q.a);
    // Arriving by the twin of outs[i], keep the face on the left: take the next one round.
    outs.forEach((o, i) => (next[o.h ^ 1] = outs[(i + 1) % outs.length].h));
  });
  const done = new Uint8Array(next.length);
  const blocks: Block[] = [];
  const rims: Block[] = [];
  const waterside = (p: P2) => inland(p.x, p.z) < 150 || riverDistance(p.x, p.z) < 90;
  for (let h0 = 0; h0 < next.length; h0++) {
    if (done[h0] || next[h0] < 0) continue;
    await breathe();
    const outer: P2[] = [], edges: BlockEdge[] = [];
    for (let h = h0, k = 0; !done[h] && k < 400; h = next[h], k++) {
      done[h] = 1;
      const c = out[h >> 1], p = h & 1 ? [...c.pts].reverse() : c.pts;
      let s = 0;
      for (let i = 0; i + 1 < p.length; i++) {
        const l = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].z - p[i].z);
        outer.push(p[i]);
        edges.push(h & 1 ? { chain: h >> 1, s0: c.length - s, s1: c.length - s - l } : { chain: h >> 1, s0: s, s1: s + l });
        s += l;
      }
    }
    const A = area(outer);
    if (outer.length < 3) continue;
    const width = (i: number) => HALF[out[edges[i].chain].road];
    const base = { outer, edges, centre: centroid(outer), area: A };
    if (A <= 0 || A > 6e5) {
      const kerb = inset(outer, width, true);
      const walk = kerb && inset(kerb, (i) => (waterside(outer[i]) ? 13 : 3), true);
      if (kerb && walk) rims.push({ ...base, kerb, round: kerb, walk, inner: [] });
      continue;
    }
    const kerb = inset(outer, width) ?? [];
    const round = kerb.length ? corners(dedupe(kerb, 0.5)) : [];
    const pave = PAVEMENT[Math.max(1, Math.min(...edges.map((e) => out[e.chain].road)))];
    const walk = (round.length > 2 && inset(round, () => pave)) || [];
    const inner = walk.length && area(walk) > 260 ? dedupe(walk, 0.5) : [];
    blocks.push({ ...base, kerb, round, walk, inner });
  }
  // Where the bridge's road meets the first street past each ramp.
  const meet = (from: number, dir: number) => {
    let best = from + dir * 40;
    let found = Infinity;
    const p = axis(from - dir * 14), q = axis(from + dir * 320);
    for (const c of out)
      for (let i = 0; i + 1 < c.pts.length; i++) {
        const a = c.pts[i], b = c.pts[i + 1], dx = q.x - p.x, dz = q.z - p.z, ex = b.x - a.x, ez = b.z - a.z, den = dx * ez - dz * ex;
        const t = ((a.x - p.x) * ez - (a.z - p.z) * ex) / den, u = ((a.x - p.x) * dz - (a.z - p.z) * dx) / den;
        if (t > 0 && t < found && u >= 0 && u <= 1) (found = t), (best = from + dir * (-14 + t * 334));
      }
    return best;
  };
  return { chains: out, nodes, blocks, rims, bridge: { west: meet(-BRIDGE.half, -1), east: meet(BRIDGE.half, 1) } };
}

/** Cut the corners of a kerb line (4 m along each side), as kerbs are. */
export function corners(p: P2[]): P2[] {
  const o: P2[] = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const la = Math.hypot(a.x - b.x, a.z - b.z), lc = Math.hypot(c.x - b.x, c.z - b.z);
    const cos = ((a.x - b.x) * (c.x - b.x) + (a.z - b.z) * (c.z - b.z)) / (la * lc);
    const cut = Math.min(4, la * 0.3, lc * 0.3);
    if (cos < -0.86 || cut < 1) o.push(b);
    else {
      o.push({ x: b.x + ((a.x - b.x) / la) * cut, z: b.z + ((a.z - b.z) / la) * cut });
      o.push({ x: b.x + ((c.x - b.x) / lc) * cut, z: b.z + ((c.z - b.z) / lc) * cut });
    }
  }
  return isSimple(o) ? o : p;
}
