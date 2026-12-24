import { AVENUES, BRIDGES, BROADWAY, CAR_BAY, cityEdge, FIELD, fromGrid, GATE_ROAD, GRID, HIGHWAY, HOUSTON, inland, LAND, PARK, streetNumber, toGrid, type P2 } from "../layout";
import { curve } from "../city/geo";
import { lanesOf } from "../street/lanes";

/** A raised road's opening in the pavement: its middle, on the kerb line, and the street it opens on. */
interface Door {
  ribbon: number;
  end: number;
  chain: number;
  x: number;
  z: number;
}
/** What the car reads of the city's plan (city/streets.ts): centre lines, junctions, and blocks with their kerbs. */
export interface CityPlan {
  /** Where raised roads run out into a street, once the city has laid its ground (city/streets.ts `Mouth`): ribbon = index into BRIDGES, the expressway after them. */
  mouths?: readonly Door[];
  chains: { pts: P2[]; a: number; b: number; road: number; name?: string }[];
  nodes: { x: number; z: number }[];
  blocks: { kerb: P2[]; round?: P2[] }[];
}

/** Heights above the bare ground, as the city draws them (city/groundMesh.ts): the road just clears it, the pavement stands a kerb higher. */
const ROAD_Y = 0.05, WALK_Y = 0.17;
const CELL = 48;
const key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;

/** way: 1 one-way a → b, −1 b → a, 0 both. `closed`: a plaza of Broadway's, for people: no route and no recovery goes there. */
interface Seg { closed: boolean; ax: number; az: number; bx: number; bz: number; a: number; b: number; len: number; half: number; kind: number; way: number; name?: string; flat?: boolean }
/** Kinds of road on the map, beyond the plan's own (avenue, street, lane). The first two stand on decks, with streets below. */
const HIGH = 10, BRIDGE = 11, GATE = 12;
const raised = (kind: number) => kind === HIGH || kind === BRIDGE;
/** Half-widths on the map (m), and how slow each is to drive. */
const HALF: Record<number, number> = { 0: 8, 1: 5.5, 2: 4, [HIGH]: 11, [BRIDGE]: 10, [GATE]: 5 };
const SLOW: Record<number, number> = { 0: 1, 1: 1.3, 2: 1.7, [HIGH]: 0.6, [BRIDGE]: 0.7, [GATE]: 0.9 };
/** Driving up a one-way street costs this much more: the route line doesn't, unless there is no other way. */
const WRONG_WAY = 5;

/** Where the route ends: Broadway at the middle of Times Square. */
export const TIMES_SQUARE = fromGrid(3680, -318);

const ordinal = (n: number) => {
  const t = n % 100, u = n % 10;
  return n + (t > 10 && t < 14 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th");
};
const toLine = (x: number, z: number, a: P2, b: P2) => {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
};
const toPath = (x: number, z: number, p: readonly P2[]) => {
  let d = Infinity;
  for (let i = 0; i + 1 < p.length; i++) d = Math.min(d, toLine(x, z, p[i], p[i + 1]));
  return d;
};
/** The two roads outside the plan as the city really lays them: smoothed through their corners (city/roads.ts `planRibbons`). */
const EXPRESSWAY = curve(HIGHWAY, 10), GATE_WAY = curve(GATE_ROAD, 12);
/** A raised road, led through its opening in the pavement (`openMouths`): the city bends the last of it to meet the street squarely. */
const into = (pts: readonly P2[], m: P2, start: boolean): P2[] => {
  const p = start ? [...pts].reverse() : [...pts];
  for (let left = 60; p.length > 1; ) {
    const b = p.pop()!, a = p[p.length - 1], l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l > left) {
      p.push({ x: b.x + ((a.x - b.x) * left) / l, z: b.z + ((a.z - b.z) * left) / l });
      break;
    }
    left -= l;
  }
  p.push({ x: m.x, z: m.z });
  return start ? p.reverse() : p;
};
const BWAY = BROADWAY.map((p) => fromGrid(p.s, p.e));
const onField = (x: number, z: number) => Math.abs(x - FIELD.center.x) < FIELD.half.x && Math.abs(z - FIELD.center.z) < FIELD.half.z;

/**
 * Kerbs under the wheels, the name of the street you're on, the way to Times Square, and the map of it all.
 *
 * The expressway is a viaduct with streets passing under it, so a point alone doesn't say which road you're on:
 * wherever it matters, `deck` says whether the car stands on a deck (`Ground.at` answered "paved" away from the field).
 */
export class Roads {
  private kerbs = new Map<number, number[]>();
  private rings: P2[][] = [];
  private segs: Seg[] = [];
  private near = new Map<number, number[]>();
  private nodes: { x: number; z: number; out: number[] }[] = [];
  /** Cost to Times Square from every junction, and the road to take from it. */
  private cost = new Float64Array(0);
  private next = new Int32Array(0);

  private readonly way: number[] = [];
  /** `plan` null: only the expressway, the bridges and the gate road exist. */
  constructor(plan: CityPlan | null, work = true) {
    if (work) for (const _ of this.build(plan));
  }
  /** The same, a few milliseconds at a time. */
  static async make(plan: CityPlan | null, breathe: () => Promise<void>) {
    const r = new Roads(null, false);
    for (const _ of r.build(plan)) await breathe();
    return r;
  }

  private *build(plan: CityPlan | null) {
    let n = 0;
    for (const b of plan?.blocks ?? []) {
      const ring = b.round?.length ? b.round : b.kerb;
      if (++n % 800 === 0) yield;
      if (ring.length < 3) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of ring) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
      const id = this.rings.push(ring) - 1;
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) put(this.kerbs, i, j, id);
    }
    for (const n of plan?.nodes ?? []) this.nodes.push({ x: n.x, z: n.z, out: [] });
    const inPlan = this.nodes.length;
    for (const c of plan?.chains ?? []) {
      this.path(c.pts, c.road, c.a, c.b, c.name);
      if (++n % 1500 === 0) yield;
    }
    yield;
    // The roads the plan may not have. Only their ends meet the streets: in between they pass overhead.
    const ends: number[] = [], doors: { m: Door; id: number; in: number }[] = [];
    const end = (p: P2) => {
      const had = ends.find((i) => Math.hypot(this.nodes[i].x - p.x, this.nodes[i].z - p.z) < 3);
      if (had !== undefined) return had;
      const id = this.nodes.push({ x: p.x, z: p.z, out: [] }) - 1;
      ends.push(id);
      return id;
    };
    const lines: [readonly P2[], number][] = [[[CAR_BAY, ...GATE_WAY], GATE], [EXPRESSWAY, HIGH], ...BRIDGES.map((b): [P2[], number] => [[b.a, b.b], BRIDGE])];
    lines.forEach(([pts, kind], l) => {
      // In the order of the city's ribbons: the bridges, then the expressway. The gate road meets no street.
      const ribbon = kind === BRIDGE ? l - 2 : kind === HIGH ? BRIDGES.length : -1;
      const mouths = [0, 1].map((e) => plan?.mouths?.find((m) => m.ribbon === ribbon && m.end === e));
      let way = pts;
      if (mouths[0]) way = into(way, mouths[0], true);
      if (mouths[1]) way = into(way, mouths[1], false);
      // A mouth has a junction of its own; other ends may share one.
      const to = [way[0], way[way.length - 1]].map((p, e) => (mouths[e] ? this.nodes.push({ x: p.x, z: p.z, out: [] }) - 1 : end(p)));
      this.path(way, kind, to[0], to[1]);
      mouths.forEach((m, e) => m && doors.push({ m, id: to[e], in: -1 }));
    });
    for (const d of doors) {
      // At its foot a raised road is as low as the street: from here on both count, whichever the car is said to stand on.
      // Halfway across, still "on a deck", the line led 10 m back to the end of the ramp behind him.
      const first = this.segs.length;
      for (const id of this.nodes[d.id].out) this.segs[id].flat = true;
      // Out through the opening in the pavement to the middle of the street, and along that both ways.
      const c = plan!.chains[d.m.chain], p = c.pts;
      let k = 0, u = 0, near = Infinity;
      for (let i = 0; i + 1 < p.length; i++) {
        const dx = p[i + 1].x - p[i].x, dz = p[i + 1].z - p[i].z;
        const t = Math.max(0, Math.min(1, ((d.m.x - p[i].x) * dx + (d.m.z - p[i].z) * dz) / (dx * dx + dz * dz || 1)));
        const far = Math.hypot(p[i].x + dx * t - d.m.x, p[i].z + dz * t - d.m.z);
        if (far < near) (near = far), (k = i), (u = t);
      }
      const mid = { x: p[k].x + (p[k + 1].x - p[k].x) * u, z: p[k].z + (p[k + 1].z - p[k].z) * u };
      d.in = this.nodes.push({ ...mid, out: [] }) - 1;
      this.path([d.m, mid], 1, d.id, d.in);
      this.path([mid, ...p.slice(k + 1)], c.road, d.in, c.b, c.name);
      this.path([mid, ...p.slice(0, k + 1).reverse()], c.road, d.in, c.a, c.name);
      // The expressway comes down opposite the Queensboro Bridge: straight across.
      for (const o of doors) if (o !== d && o.in >= 0 && o.m.chain === d.m.chain) {
        this.path([o.m, d.m], 1, o.id, d.id);
        this.path([this.nodes[o.in], mid], 1, o.in, d.in);
      }
      for (let i = first; i < this.segs.length; i++) this.segs[i].flat = true;
    }
    for (const i of ends) {
      const p = this.nodes[i], close: { k: number; d: number }[] = [];
      for (let k = 0; k < inPlan; k++) {
        const d = Math.hypot(this.nodes[k].x - p.x, this.nodes[k].z - p.z);
        if (d < 140) close.push({ k, d });
      }
      for (const q of close.sort((a, b) => a.d - b.d).slice(0, 3)) this.path([p, this.nodes[q.k]], 1, i, q.k);
    }
    yield;
    yield* this.solve();
  }

  /** A road of several pieces between two junctions: a junction at every bend keeps the search simple. */
  private path(pts: readonly P2[], kind: number, a: number, b: number, name?: string) {
    let from = a;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i], q = pts[i + 1], to = i + 2 === pts.length ? b : this.nodes.push({ x: q.x, z: q.z, out: [] }) - 1;
      const len = Math.hypot(q.x - p.x, q.z - p.z), l = kind < 2 && len > 1 ? lanesOf(kind, p, q) : null, way = l?.way ?? 0, closed = !!l?.closed;
      const id = this.segs.push({ ax: p.x, az: p.z, bx: q.x, bz: q.z, a: from, b: to, len, half: HALF[kind] ?? 5, kind, way, name, closed }) - 1;
      this.nodes[from].out.push(id);
      this.nodes[to].out.push(id);
      const n = Math.max(1, Math.ceil(len / (CELL * 0.5)));
      let last = -1;
      for (let k = 0; k <= n; k++) {
        const cx = Math.floor((p.x + ((q.x - p.x) * k) / n) / CELL), cz = Math.floor((p.z + ((q.z - p.z) * k) / n) / CELL), h = key(cx, cz);
        if (h !== last) put(this.near, cx, cz, id);
        last = h;
      }
      from = to;
    }
  }

  /** What `len` metres of a road cost; dir 1: driven a → b. */
  private price(g: Seg, len: number, dir: number) {
    return len * (SLOW[g.kind] ?? 1.3) * (g.way && g.way !== dir ? WRONG_WAY : 1);
  }

  /** Dijkstra outwards from Times Square, once: after that every route is just following pointers. */
  private *solve() {
    const n = this.nodes.length, cost = (this.cost = new Float64Array(n).fill(Infinity)), heap: [number, number][] = [];
    this.next = new Int32Array(n).fill(-1);
    let goal = -1, best = Infinity;
    this.nodes.forEach((p, i) => {
      const d = Math.hypot(p.x - TIMES_SQUARE.x, p.z - TIMES_SQUARE.z);
      if (d < best && p.out.some((s) => !this.segs[s].closed)) (best = d), (goal = i);
    });
    if (goal < 0) return;
    const push = (c: number, v: number) => {
      let i = heap.push([c, v]) - 1;
      for (let p = (i - 1) >> 1; i > 0 && heap[p][0] > heap[i][0]; i = p, p = (i - 1) >> 1) [heap[p], heap[i]] = [heap[i], heap[p]];
    };
    const pop = () => {
      const top = heap[0], end = heap.pop()!;
      if (!heap.length) return top;
      heap[0] = end;
      for (let i = 0; ; ) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) return top;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    };
    cost[goal] = 0;
    push(0, goal);
    let n1 = 0;
    while (heap.length) {
      if (++n1 % 3000 === 0) yield;
      const [c, i] = pop();
      if (c > cost[i]) continue;
      for (const s of this.nodes[i].out) {
        // Searching backwards: the car will drive from j to i.
        const g = this.segs[s], j = g.a === i ? g.b : g.a;
        if (g.closed) continue;
        const d = c + this.price(g, g.len, g.b === i ? 1 : -1) + 6;
        if (d < cost[j]) (cost[j] = d), (this.next[j] = s), push(d, j);
      }
    }
  }

  /** What the city lays on the bare ground here (m): asphalt, or a pavement a kerb higher. Not for decks. */
  raise(x: number, z: number): number {
    const list = this.kerbs.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (list) for (const id of list) if (inRing(this.rings[id], x, z)) return WALK_Y;
    return this.rings.length && cityEdge(x, z) > 0 ? ROAD_Y : 0;
  }

  /** Bare ground: 1 on asphalt or paving, less on grass and earth. */
  grip(x: number, z: number): number {
    if (onField(x, z)) return 1;
    if (cityEdge(x, z) > 0) {
      const { s, e } = toGrid(x, z);
      if (s < PARK.s0 || s > PARK.s1 || e < PARK.e0 || e > PARK.e1) return 1;
    }
    return this.seg(x, z, 4, false) >= 0 ? 1 : 0.62;
  }

  /** The nearest road within `reach` metres of its edge: an index into `segs`, or −1. */
  private seg(x: number, z: number, reach: number, deck: boolean, hx = 0, hz = 0, open = false): number {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    let best = -1, score = Infinity;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const list = this.near.get(key(i + a, j + b));
        if (!list) continue;
        for (const id of list) {
          if (open && this.segs[id].closed) continue;
          const g = this.segs[id], dx = g.bx - g.ax, dz = g.bz - g.az, t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / (g.len * g.len || 1)));
          const d = Math.hypot(x - g.ax - dx * t, z - g.az - dz * t) - (g.flat && (t === 0 || t === 1) ? 0 : g.half); // no wider past its end: whoever has left a ramp isn't on it
          // The road on your own level first (the gate road has nothing over it, and the field's paving counts as a deck); then, between one you're along and one you're crossing, the one you're along.
          const s = d + (hx || hz ? 14 * (1 - Math.abs(dx * hx + dz * hz) / (g.len || 1)) : 0) + (g.kind !== GATE && !g.flat && raised(g.kind) !== deck ? 45 : 0);
          if (d < reach && s < score) (score = s), (best = id);
        }
      }
    return best;
  }

  /** The name on the sign: (hx, hz) is the way the car points. */
  street(x: number, z: number, hx: number, hz: number, deck: boolean): string {
    if (deck) {
      for (const b of BRIDGES) if (toLine(x, z, b.a, b.b) < b.half + 5) return b.name;
      if (toPath(x, z, EXPRESSWAY) < 24) return "Queens Expressway";
    }
    if (toPath(x, z, GATE_WAY) < 16) return "Gate Road";
    if (onField(x, z)) return "Idlewild Field";
    const on = this.seg(x, z, 6, false, hx, hz), sign = on < 0 ? undefined : this.segs[on].name;
    if (sign) return sign;
    const { s, e } = toGrid(x, z);
    if (inland(x, z) < 0) return s < 0 ? "Upper Bay" : e < 0 ? "Hudson River" : "East River";
    if (s < -60 || s > 10600 || e < -1080 || e > 1360) return e < -1100 ? "New Jersey" : s >= 9000 ? "The Bronx" : s > 1700 ? "Queens" : "Brooklyn";
    if (s > PARK.s0 + 12 && s < PARK.s1 - 12 && e > PARK.e0 + 14 && e < PARK.e1 - 14) return "Central Park";
    for (let i = 0; i + 1 < BWAY.length; i++) {
      const a = BWAY[i], b = BWAY[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
      if (toLine(x, z, a, b) < 13 && Math.abs(((b.x - a.x) * hx + (b.z - a.z) * hz) / l) > 0.8) return "Broadway";
    }
    if (s < HOUSTON - 30) return s < 500 ? "Financial District" : "Lower Manhattan";
    // Which way along the grid: up and down town, or across it.
    if (Math.abs(hx * GRID.sin - hz * GRID.cos) > 0.6) {
      let d = 19, way = "";
      for (const a of AVENUES) if (Math.abs(e - a.e) < d) (d = Math.abs(e - a.e)), (way = a.name);
      if (way) return way;
    }
    if (Math.abs(s - HOUSTON) < 24) return "Houston Street";
    return `${ordinal(Math.max(1, streetNumber(s)))} Street`; // as the plan's own signs have it
  }

  /** The way from here to Times Square, written into `out` as x, z pairs; returns the distance left (m), or −1 if no road is near. */
  route(x: number, z: number, hx: number, hz: number, deck: boolean, out: number[], max = 90): number {
    out.length = 0;
    const id = this.seg(x, z, 60, deck, hx, hz, true);
    if (id < 0) return -1;
    const g = this.segs[id], t = Math.max(0, Math.min(1, ((x - g.ax) * (g.bx - g.ax) + (z - g.az) * (g.bz - g.az)) / (g.len * g.len || 1)));
    const along = ((g.bx - g.ax) * hx + (g.bz - g.az) * hz) / (g.len || 1);
    // Turning round costs a block's worth: the line doesn't flip at every crossing.
    const ca = this.cost[g.a] + this.price(g, t * g.len, -1) + (along > 0.2 ? 90 : 0), cb = this.cost[g.b] + this.price(g, (1 - t) * g.len, 1) + (along < -0.2 ? 90 : 0);
    if (!Number.isFinite(Math.min(ca, cb))) return -1;
    let at = ca < cb ? g.a : g.b, px = g.ax + (g.bx - g.ax) * t, pz = g.az + (g.bz - g.az) * t, left = 0;
    out.push(x, z, px, pz);
    for (let k = 0; k < 4000; k++) {
      const n = this.nodes[at];
      left += Math.hypot(n.x - px, n.z - pz);
      (px = n.x), (pz = n.z);
      if (out.length < max * 2) out.push(px, pz);
      const s = this.next[at];
      if (s < 0) break;
      at = this.segs[s].a === at ? this.segs[s].b : this.segs[s].a;
    }
    return left;
  }

  /**
   * Where to put a car back: the right-hand lane of the road nearest to (x, z) (the expressway has a barrier down its
   * middle), pointing along (dx, dz): the way to Times Square, or as near to (hx, hz) as traffic allows where no road
   * leads there. Null out in the country.
   */
  lane(x: number, z: number, hx: number, hz: number, deck: boolean): { x: number; z: number; dx: number; dz: number } | null {
    // No heading given: the route is not to go on to the next corner first just because the car happened to face it.
    const way = this.way;
    if (this.route(x, z, 0, 0, deck, way, 12) >= 0) {
      // From the road's middle to the first point far enough off to tell a direction by.
      for (let k = 4; k + 1 < way.length; k += 2) {
        const l = Math.hypot(way[k] - way[2], way[k + 1] - way[3]);
        if (l > 1) { (hx = (way[k] - way[2]) / l), (hz = (way[k + 1] - way[3]) / l); break; }
      }
    }
    const id = this.seg(x, z, 60, deck, 0, 0, true);
    if (id < 0) return null;
    const g = this.segs[id];
    let dx = (g.bx - g.ax) / g.len, dz = (g.bz - g.az) / g.len;
    const t = Math.max(0, Math.min(g.len, (x - g.ax) * dx + (z - g.az) * dz)), px = g.ax + dx * t, pz = g.az + dz * t;
    if (g.way ? g.way < 0 : dx * hx + dz * hz < 0) (dx = -dx), (dz = -dz);
    const right = Math.hypot(px - CAR_BAY.x, pz - CAR_BAY.z) < 60 ? 0 : raised(g.kind) ? 5.35 : g.way ? 0 : g.kind === 0 ? 5.6 : g.kind === GATE ? 3.5 : 2.3; // the gate's booth stands in the middle
    return { x: px - dz * right, z: pz + dx * right, dx, dz };
  }

  /** Draw the map of the square `size` metres wide round (cx, cz), north up, into a square canvas. */
  paint(g: CanvasRenderingContext2D, cx: number, cz: number, size: number) {
    const px = g.canvas.width, k = px / size;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#0d1a26";
    g.fillRect(0, 0, px, px);
    g.setTransform(k, 0, 0, k, px / 2 - cx * k, px / 2 - cz * k);
    g.fillStyle = "#1c262e";
    g.beginPath();
    for (const ring of LAND) {
      ring.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.closePath();
    }
    g.fill("evenodd");
    const quad = (pts: P2[], fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
      g.fill();
    };
    quad([fromGrid(PARK.s0, PARK.e0), fromGrid(PARK.s1, PARK.e0), fromGrid(PARK.s1, PARK.e1), fromGrid(PARK.s0, PARK.e1)], "#1f3a30");
    const { center: c, half: h, runway: r } = FIELD;
    quad([{ x: c.x - h.x, z: c.z - h.z }, { x: c.x + h.x, z: c.z - h.z }, { x: c.x + h.x, z: c.z + h.z }, { x: c.x - h.x, z: c.z + h.z }], "#22303a");
    g.strokeStyle = "#5d6b76";
    g.lineWidth = r.width;
    g.lineCap = "butt";
    g.beginPath();
    g.moveTo(r.x0, r.z);
    g.lineTo(r.x1, r.z);
    g.stroke();
    g.lineCap = g.lineJoin = "round";
    const seen = new Set<number>(), reach = size / 2 + CELL;
    for (let i = Math.floor((cx - reach) / CELL); i <= Math.floor((cx + reach) / CELL); i++)
      for (let j = Math.floor((cz - reach) / CELL); j <= Math.floor((cz + reach) / CELL); j++) for (const id of this.near.get(key(i, j)) ?? []) seen.add(id);
    for (const [kinds, colour] of [[[2, 1], "#46545f"], [[0, GATE], "#6d7d89"], [[HIGH, BRIDGE], "#a7b4bd"]] as const)
      for (const kind of kinds) {
        g.strokeStyle = colour;
        g.lineWidth = (HALF[kind] ?? 5) * 1.7;
        g.beginPath();
        for (const id of seen) {
          const s = this.segs[id];
          if (s.kind === kind) g.moveTo(s.ax, s.az), g.lineTo(s.bx, s.bz);
        }
        g.stroke();
      }
  }
}

function put(m: Map<number, number[]>, i: number, j: number, id: number) {
  const k = key(i, j), list = m.get(k);
  if (list) list.push(id);
  else m.set(k, [id]);
}

function inRing(r: P2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i].z > z !== r[j].z > z && x < ((r[j].x - r[i].x) * (z - r[i].z)) / (r[j].z - r[i].z) + r[i].x) inside = !inside;
  return inside;
}
