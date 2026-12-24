import { HIGHWAY, inland, type P2 } from "../layout";
import type { EarthCtx } from "../types";
import { planRibbons } from "../city/roads";
import type { Streets } from "../city/streets";
import { HIGHWAY_LANES, JOIN, lanesOf, STOP_LINE } from "./lanes";
import type { Signals } from "./signals";

/**
 * Every lane anybody can drive, as links: running lanes (from just past one junction to the stop line of the next)
 * and the paths through the junctions that join them. A path knows which others it would touch: a car books its path
 * before it crosses the stop line, and nobody else gets one that touches it. That alone keeps cars out of each other.
 */
export const enum Turn {
  Ahead = 0,
  Right = 1,
  Left = 2,
  Back = 3,
}
/** Floats per point of a link's line: x, y, z, distance along, direction x, z. */
export const POINT = 6;

export interface Network {
  /** Links: lanes first, then paths. */
  count: number;
  lanes: number;
  /** Points of link l: from[l] ≤ p < from[l + 1]. */
  points: Float32Array;
  from: Int32Array;
  length: Float32Array;
  /** Speed limit (m/s). */
  speed: Float32Array;
  /** 1: bicycles only. */
  bike: Uint8Array;
  /** Road class: 0 avenue, 1 street, 2 lane, 3 expressway. */
  road: Uint8Array;
  /** Lanes too short to wait in: whatever follows must be booked along with them. */
  short: Uint8Array;
  /** Lane beside this one going the same way (−1: none). */
  left: Int32Array;
  right: Int32Array;
  /** Paths that leave a lane: outs[outFrom[l]..outFrom[l + 1]]. */
  outs: Int32Array;
  outFrom: Int32Array;
  /** Of a path: the lane before, the lane after, the junction, the phase it obeys (255: none), its turn, the crossing it leaves over (chain · 2 + end; behind those the
   *  mouths of the bridges, `Streets.mouths`; or −1). */
  into: Int32Array;
  lane: Int32Array;
  node: Int32Array;
  phase: Uint8Array;
  turn: Uint8Array;
  zebra: Int32Array;
  /** ... and how far from the middle of that road, in its own direction, the path crosses it. */
  zebraAt: Float32Array;
  /** Of a path off a bridge: the crossing over its mouth, which it drives onto first, and where. */
  over: Int32Array;
  overAt: Float32Array;
  /** How many crossings there are, mouths included. */
  crossings: number;
  /** Of a lane: 1 its traffic comes from nowhere, 2 it leads nowhere: cars dissolve there. */
  open: Uint8Array;
  /** Paths each path would touch: hits[hitFrom[p]..hitFrom[p + 1]], p counted from the first path. */
  hits: Int32Array;
  hitFrom: Int32Array;
  /** Lanes nothing leads into: traffic appears there. */
  sources: number[];
  /** Middle of each link (x, z). */
  mid: Float32Array;
}

interface Way {
  pts: { x: number; y: number; z: number }[];
  a: number;
  b: number;
  setA: number;
  setB: number;
  road: number;
  chain: number;
  lanes: readonly { at: number; dir: 1 | -1; bike?: boolean }[];
  /** Of a raised road: the mouth at each end where it runs into a street. */
  mouths?: (Landing | null)[];
}
/** A mouth's crossing, how much further from the end of the road the stop line lies for each metre to the right of a → b, and which way (−1 at the b end). */
interface Landing {
  zebra: number;
  skew: number;
  out: 1 | -1;
}
const LIMIT = [12, 9.5, 7.5, 21];

class Floats {
  a = new Float32Array(1 << 17);
  n = 0;
  point(x: number, y: number, z: number, s: number) {
    if (this.n + POINT > this.a.length) {
      const b = new Float32Array(this.a.length * 2);
      b.set(this.a);
      this.a = b;
    }
    const { a, n } = this;
    (a[n] = x), (a[n + 1] = y), (a[n + 2] = z), (a[n + 3] = s), (a[n + 4] = 0), (a[n + 5] = 0);
    this.n += POINT;
  }
}

export async function buildNetwork(plan: Streets, signals: Signals, ctx: Pick<EarthCtx, "height" | "breathe">): Promise<Network> {
  const { chains, nodes } = plan, { height: h, breathe } = ctx;
  const street = (x: number, z: number) => h.heightAt(x, z) + 0.05;
  const at: P2[] = nodes.map((n) => ({ x: n.x, z: n.z }));
  const ways: Way[] = [];
  /** Points no further than `step` apart, with their height. */
  const drape = (p: readonly P2[], step: number, y: (x: number, z: number, s: number) => number) => {
    const o: Way["pts"] = [];
    let s = 0;
    for (let i = 0; i + 1 < p.length; i++) {
      const l = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].z - p[i].z), n = Math.max(1, Math.ceil(l / step));
      for (let k = i ? 1 : 0; k <= n; k++) {
        const x = p[i].x + ((p[i + 1].x - p[i].x) * k) / n, z = p[i].z + ((p[i + 1].z - p[i].z) * k) / n;
        o.push({ x, z, y: y(x, z, s + (l * k) / n) });
      }
      s += l;
    }
    return o;
  };
  for (let c = 0; c < chains.length; c++) {
    if (c % 40 === 0) await breathe();
    const k = chains[c], p = k.pts;
    // The first 21 m from the water are the esplanade: people only.
    if (p.some((q) => inland(q.x, q.z) < 21)) continue;
    const L = lanesOf(k.road, p[0], p[p.length - 1]);
    const lanes: Way["lanes"] = L.bike ? [...L.lanes, { at: L.bike, dir: L.way as 1 | -1, bike: true }] : L.lanes;
    ways.push({ pts: drape(p, 22, street), a: k.a, b: k.b, setA: k.setA, setB: k.setB, road: k.road, chain: c, lanes });
  }
  // The expressway and the bridges come with their own heights. Each end joins a junction if there is one close by,
  // or makes one in the side of the street it runs into.
  const join = (p: P2): number => {
    let best = -1, d = JOIN;
    at.forEach((n, i) => {
      const q = Math.hypot(n.x - p.x, n.z - p.z);
      if (q < d) (d = q), (best = i);
    });
    if (best >= 0) return best;
    let w = -1, piece = 0, cut = p;
    d = 26;
    ways.forEach((o, k) => {
      if (o.road === 3 || Math.abs(o.pts[0].x - p.x) + Math.abs(o.pts[0].z - p.z) > 600) return;
      for (let i = 0; i + 1 < o.pts.length; i++) {
        const a = o.pts[i], b = o.pts[i + 1], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const x = a.x + dx * t, z = a.z + dz * t, q = Math.hypot(p.x - x, p.z - z);
        if (q < d) (d = q), (w = k), (piece = i), (cut = { x, z });
      }
    });
    const n = at.push({ x: cut.x, z: cut.z }) - 1;
    if (w < 0) return n;
    const o = ways[w], mid = { ...cut, y: street(cut.x, cut.z) };
    ways.push({ ...o, pts: [mid, ...o.pts.slice(piece + 1)], a: n, setA: 11 });
    ways[w] = { ...o, pts: [...o.pts.slice(0, piece + 1), mid], b: n, setB: 11 };
    return n;
  };
  const mouths = plan.mouths ?? [];
  /** How far before its end a ribbon must stop to stay out of the junction it runs into: at its mouth's crossing, if it has one. */
  const clear = (n: number, p: P2) => Math.max(1, 12 - Math.hypot(at[n].x - p.x, at[n].z - p.z));
  for (const [k, r] of planRibbons(plan, h).entries()) {
    await breathe();
    const land = r.feet.map((f, end) => {
      const i = f ? mouths.findIndex((m) => m.ribbon === k && m.end === end) : -1;
      return f && i >= 0 ? { zebra: chains.length * 2 + i, skew: f.skew * (end ? -1 : 1) * (1 - (STOP_LINE + 0.4) / f.depth), out: end ? (-1 as const) : (1 as const), s: f.s } : null;
    });
    if (r.kind === "gate") continue; // only the player drives to the hangar
    if (r.kind === "highway") {
      // By the airport the player joins it. Traffic leaves and comes in 420 m before that, dissolving, so the way on is clear.
      const [gate] = HIGHWAY, back = Math.hypot(r.pts[0].x - gate.x, r.pts[0].z - gate.z) > 60;
      const pts = cutBack(back ? [...r.pts].reverse() : r.pts, 420), end = pts[pts.length - 1], b = join(end);
      const foot = back ? land[0] : land[1];
      ways.push({ pts, a: at.push(pts[0]) - 1, b, setA: 1, setB: foot?.s ?? clear(b, end), road: 3, chain: -1, lanes: HIGHWAY_LANES, mouths: [null, foot && { ...foot, skew: back ? -foot.skew : foot.skew, out: -1 }] });
      continue;
    }
    const p = r.pts[0], q = r.pts[r.pts.length - 1], a = join(p), b = join(q);
    ways.push({ pts: r.pts, a, b, setA: land[0]?.s ?? clear(a, p), setB: land[1]?.s ?? clear(b, q), road: 3, chain: -1, lanes: HIGHWAY_LANES, mouths: land });
  }
  await breathe();

  const P = new Floats(), from: number[] = [], length: number[] = [], speed: number[] = [], bike: number[] = [], road: number[] = [], short: number[] = [], left: number[] = [], right: number[] = [], mid: number[] = [];
  /** Finish link l: the direction at each point is the average of the pieces that meet there. */
  const close = (l: number) => {
    const a = P.a, p0 = from[l], n = P.n / POINT;
    for (let i = p0; i < n; i++) {
      const p = Math.max(p0, i - 1) * POINT, q = Math.min(n - 1, i + 1) * POINT, dx = a[q] - a[p], dz = a[q + 2] - a[p + 2], d = Math.hypot(dx, dz) || 1;
      a[i * POINT + 4] = dx / d;
      a[i * POINT + 5] = dz / d;
    }
    const m = ((p0 + n) >> 1) * POINT;
    mid.push(a[m], a[m + 2]);
    length.push(a[(n - 1) * POINT + 3]);
  };
  interface End { link: number; at: number; dir: number; chain: number; road: number; way: number; bike: boolean }
  /** Which way each street leaves a junction, and half the width its lanes take up. */
  const arms: { way: number; dx: number; dz: number; half: number }[][] = at.map(() => []);
  ways.forEach((w, k) => {
    const n = w.pts.length, half = w.lanes.reduce((m, l) => Math.max(m, Math.abs(l.at)), 0) + 1.3;
    for (const [node, p, q] of [[w.a, w.pts[0], w.pts[1]], [w.b, w.pts[n - 1], w.pts[n - 2]]] as const) {
      const d = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      arms[node].push({ way: k, dx: (q.x - p.x) / d, dz: (q.z - p.z) / d, half });
    }
  });
  /** How far from a junction traffic on `way` must stand to be clear of the streets across it: further where they meet at a slant. */
  const stand = (way: number, node: number) => {
    const me = arms[node].find((o) => o.way === way);
    let far = 0;
    if (me) for (const o of arms[node]) {
      const cos = Math.abs(me.dx * o.dx + me.dz * o.dz), sin = Math.sqrt(1 - Math.min(1, cos * cos));
      if (o.way !== way && sin > 0.35) far = Math.max(far, (o.half + me.half * cos) / sin);
    }
    return Math.min(far, 30) + 1.5;
  };
  /** Lanes that end at and start from each junction. */
  const arrive: End[][] = at.map(() => []), leave: End[][] = at.map(() => []);
  for (let w = 0; w < ways.length; w++) {
    if (w % 30 === 0) await breathe();
    const { pts, a, b, setA, setB, lanes, road: cls, chain, mouths } = ways[w], n = pts.length;
    let L = 0;
    const s = pts.map((p, i) => (L += i ? Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0));
    const nor = pts.map((_, i) => {
      const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)], l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      return { x: -(q.z - p.z) / l, z: (q.x - p.x) / l };
    });
    const made: End[] = [];
    for (const lane of lanes) {
      const [setIn, setOut] = lane.dir > 0 ? [setA, setB] : [setB, setA];
      const from0 = mouths?.[lane.dir > 0 ? 0 : 1], to0 = mouths?.[lane.dir > 0 ? 1 : 0];
      let s0 = setIn + 4.4 + (from0 ? from0.skew * lane.at : 0);
      let s1 = L - (to0 ? setOut + STOP_LINE + 0.4 + to0.skew * lane.at : Math.max(setOut + STOP_LINE + 0.4, Math.min(L * 0.4, stand(w, lane.dir > 0 ? b : a))));
      const tight = s1 - s0 < 9;
      if (tight) {
        const m = Math.max(1, Math.min(L - 1, (s0 + s1) / 2));
        (s0 = m - 1), (s1 = m + 1);
      }
      const link = from.push(P.n / POINT) - 1;
      /** A point q metres from where this lane's traffic starts. */
      const put = (q: number) => {
        const u = lane.dir > 0 ? q : L - q;
        let i = 1;
        while (i < n - 1 && s[i] < u) i++;
        const t = Math.max(0, Math.min(1, (u - s[i - 1]) / (s[i] - s[i - 1] || 1))), A = pts[i - 1], B = pts[i], na = nor[i - 1], nb = nor[i], k = P.n;
        const x = A.x + (B.x - A.x) * t + (na.x + (nb.x - na.x) * t) * lane.at, z = A.z + (B.z - A.z) * t + (na.z + (nb.z - na.z) * t) * lane.at;
        P.point(x, A.y + (B.y - A.y) * t, z, k / POINT > from[link] ? P.a[k - POINT + 3] + Math.hypot(x - P.a[k - POINT], z - P.a[k - POINT + 2]) : 0);
      };
      put(s0);
      s.map((v) => (lane.dir > 0 ? v : L - v)).filter((v) => v > s0 + 1 && v < s1 - 1).sort((p, q) => p - q).forEach(put);
      put(s1);
      close(link);
      speed.push(lane.bike ? 5.6 : LIMIT[cls]);
      bike.push(lane.bike ? 1 : 0);
      road.push(cls);
      // Room for one car, or for two between a raised road's own junction and the next: nobody stops there, or a lorry shuts the junction behind it.
      short.push(s1 - s0 < (Math.max(a, b) >= nodes.length ? 24 : 15) ? 1 : 0);
      left.push(-1);
      right.push(-1);
      const end: End = { link, at: lane.at * lane.dir, dir: lane.dir, chain, road: cls, way: w, bike: !!lane.bike };
      arrive[lane.dir > 0 ? b : a].push(end);
      leave[lane.dir > 0 ? a : b].push(end);
      made.push(end);
    }
    for (const p of made) for (const q of made) {
      const d = q.at - p.at;
      if (p.dir === q.dir && !p.bike && !q.bike && Math.abs(d) > 1 && Math.abs(d) < 4) (d > 0 ? right : left)[p.link] = q.link;
    }
  }
  const lanes = from.length, wayOf = new Int32Array(lanes);
  for (const l of arrive) for (const e of l) wayOf[e.link] = e.way;

  // Paths through the junctions.
  const into: number[] = [], lane: number[] = [], node: number[] = [], phase: number[] = [], turn: number[] = [], zebra: number[] = [], zebraAt: number[] = [], over: number[] = [], overAt: number[] = [];
  const outs: number[][] = Array.from({ length: lanes }, () => []), hits: number[][] = [];
  const laneEnd = P.n / POINT;
  const tail = (l: number) => ((l + 1 < lanes ? from[l + 1] : laneEnd) - 1) * POINT;
  /**
   * A raised road ends beside its junction, not in the middle, and what comes off it sweeps wide of where other streets cross.
   * Shortens lane l until a car waiting at its end is clear of all these links.
   */
  const holdBack = (l: number, wide: number[]) => {
    const a = P.a, p0 = from[l], last = tail(l) / POINT, L = length[l], spot = { x: 0, z: 0 };
    const along = (s: number) => {
      let k = p0;
      while (k < last - 1 && a[(k + 1) * POINT + 3] < s) k++;
      const p = k * POINT, q = p + POINT, t = (s - a[p + 3]) / (a[q + 3] - a[p + 3] || 1);
      (spot.x = a[p] + (a[q] - a[p]) * t), (spot.z = a[p + 2] + (a[q + 2] - a[p + 2]) * t);
      return k;
    };
    const free = (s: number) => {
      along(s);
      for (const w of wide) for (let p = from[w] * POINT, e = ((w + 1 < from.length ? from[w + 1] : P.n / POINT) - 1) * POINT, far = a[e + 3]; p < e; p += POINT) {
        if (a[p + 3] > 80 && a[p + 9] < far - 80) continue;
        const q = p + POINT, dx = a[q] - a[p], dz = a[q + 2] - a[p + 2], t = Math.max(0, Math.min(1, ((spot.x - a[p]) * dx + (spot.z - a[p + 2]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(spot.x - a[p] - dx * t, spot.z - a[p + 2] - dz * t) < 2.8) return false;
      }
      return true;
    };
    let s = L;
    for (let u = L; u > Math.max(L * 0.5, L - 34); u--) if (!free(u)) s = u - 1;
    if (s === L) return;
    const k = along(s), { x, z } = spot, p = k * POINT, y = a[p + 1] + ((a[p + POINT + 1] - a[p + 1]) * (s - a[p + 3])) / (a[p + POINT + 3] - a[p + 3] || 1);
    const [x0, y0, z0, s0] = a.slice(p, p + 4);
    for (let i = k + 1; i <= last; i++) {
      const t = (i - k) / (last - k), o = i * POINT;
      (a[o] = x0 + (x - x0) * t), (a[o + 1] = y0 + (y - y0) * t), (a[o + 2] = z0 + (z - z0) * t), (a[o + 3] = s0 + (s - s0) * t);
      (a[o + 4] = (x - x0) / (s - s0 || 1)), (a[o + 5] = (z - z0) / (s - s0 || 1));
    }
    length[l] = s;
  };
  for (let n = 0; n < at.length; n++) {
    if (n % 4 === 0) await breathe();
    const ins = arrive[n].sort((p, q) => q.road - p.road), go = leave[n], first = from.length;
    const ramps = ins.filter((i) => i.road === 3).length;
    const A = ins.map((i) => P.a.slice(tail(i.link), tail(i.link) + POINT)), B = go.map((o) => P.a.slice(from[o.link] * POINT, from[o.link] * POINT + POINT));
    const path = (i: number, j: number, t: Turn) => {
      const a = A[i], b = B[j], l = from.push(P.n / POINT) - 1, d = Math.hypot(b[0] - a[0], b[2] - a[2]), m = t === Turn.Ahead ? 5 : 10;
      const k = t === Turn.Back ? Math.max(12, d) : d * (t === Turn.Ahead ? 0.36 : 0.5), c = ins[i], o = go[j];
      let run = 0, lx = a[0], lz = a[2];
      for (let q = 0; q <= m; q++) {
        const u = q / m, v = 1 - u, c0 = v * v * v, c1 = 3 * v * v * u, c2 = 3 * v * u * u, c3 = u * u * u;
        const x = c0 * a[0] + c1 * (a[0] + a[4] * k) + c2 * (b[0] - b[4] * k) + c3 * b[0], z = c0 * a[2] + c1 * (a[2] + a[5] * k) + c2 * (b[2] - b[5] * k) + c3 * b[2];
        run += Math.hypot(x - lx, z - lz);
        (lx = x), (lz = z);
        P.point(x, a[1] + (b[1] - a[1]) * u, z, run);
      }
      close(l);
      // Round a corner as fast as its radius allows at 2 m/s2: the 60 m sweep off a bridge is not a street corner.
      const most = Math.min(speed[c.link], speed[o.link]);
      speed.push(c.bike ? 5.6 : t === Turn.Ahead ? most + 0.5 : Math.min(most, Math.max(t === Turn.Right ? 4.4 : 6, Math.sqrt((2 * run) / (Math.PI / 2)))));
      bike.push(c.bike ? 1 : 0);
      road.push(Math.min(c.road, o.road));
      into.push(c.link);
      lane.push(o.link);
      node.push(n);
      phase.push(signals.has(n) ? (c.chain >= 0 ? signals.phaseOf(c.chain, n) : 0) : 255); // a raised road has the first phase wherever it comes down
      turn.push(t);
      zebraAt.push(o.at * o.dir);
      const [mi, mo] = [ways[c.way].mouths?.[c.dir > 0 ? 1 : 0], ways[o.way].mouths?.[o.dir > 0 ? 0 : 1]];
      over.push(mi ? mi.zebra : -1);
      overAt.push(c.at * c.dir);
      zebra.push(mo ? mo.zebra : t !== Turn.Ahead && o.chain >= 0 && n < nodes.length ? o.chain * 2 + (o.dir > 0 ? 0 : 1) : -1);
      outs[c.link].push(l);
      hits.push([]);
    };
    const kindOf = (i: number, j: number): Turn => {
      const a = A[i], b = B[j], cross = a[4] * b[5] - a[5] * b[4], dot = a[4] * b[4] + a[5] * b[5];
      return dot > 0.78 ? Turn.Ahead : dot < -0.8 ? Turn.Back : cross > 0 ? Turn.Right : Turn.Left;
    };
    // Coming off a raised road, is there no way straight on?
    const ramp = ins.findIndex((i) => i.road === 3 && !i.bike), tee = ramp >= 0 && !go.some((o, j) => o.way !== ins[ramp].way && !o.bike && kindOf(ramp, j) === Turn.Ahead) && go.some((o, j) => o.road < 3 && kindOf(ramp, j) === Turn.Left);
    for (let i = 0; i < ins.length; i++) {
      if (ramps && i === ramps) {
        const wide = [...go.filter((o) => o.road === 3).map((o) => o.link), ...ins.slice(0, ramps).map((o) => o.link)];
        for (let l = first; l < from.length; l++) if (turn[l - lanes] !== Turn.Back) wide.push(l);
        for (let q = ramps; q < ins.length; q++) {
          holdBack(ins[q].link, wide);
          A[q] = P.a.slice(tail(ins[q].link), tail(ins[q].link) + POINT);
        }
      }
      // Rank 0 is the lane by the right-hand kerb.
      const c = ins[i], peers = ins.filter((o) => o.way === c.way && o.bike === c.bike).sort((p, q) => q.at - p.at), rank = peers.indexOf(c), a = A[i];
      const roads = [...new Set(go.filter((o) => o.way !== c.way && o.bike === c.bike).map((o) => o.way))];
      // From the expressway to the bridge every lane goes on as itself, and only the one by the kerb may leave, to the right.
      const on = c.road === 3 ? roads.find((w) => ways[w].road === 3) : undefined;
      // Where a bridge ends at an avenue it takes all but the kerb lane, turning left; the street opposite may only turn right, into
      // that one. Then neither is in the other's way and they share the green.
      const opposite = tee && c.road !== 3 && A[ramp][4] * a[4] + A[ramp][5] * a[5] < -0.75;
      // Three lanes off a bridge into one street lane would go one car at a time: each gets a way out of its own, as far as there are any.
      if (c.road === 3 && !c.bike && on === undefined && peers.length > 1) {
        const ways = roads.map((w) => go.map((o, j) => ({ o, j })).filter((q) => q.o.way === w && !q.o.bike).sort((p, q) => q.o.at - p.o.at)).map((there) => ({ there, t: kindOf(i, there[0].j) }));
        const sort = [Turn.Right, Turn.Ahead, Turn.Left], exits = ways.filter((w) => w.t !== Turn.Back).sort((p, q) => sort.indexOf(p.t) - sort.indexOf(q.t)).flatMap((w) => w.there.map((q) => ({ j: q.j, t: w.t })));
        const ahead = exits.filter((e) => e.t === Turn.Ahead).length;
        if (exits.length && ahead < peers.length && !tee) {
          const e = exits[Math.round((rank * (exits.length - 1)) / (peers.length - 1))];
          path(i, e.j, e.t);
          continue;
        }
      }
      // Four lanes that must all turn into two: two each. Three into the same one go one car at a time, 7 s apart.
      const share = (k: number, there: number) => (peers.length > there ? Math.floor((k * there) / peers.length) : k);
      let made = 0;
      const add = (free: boolean) => {
        for (const w of roads) {
          if (on !== undefined && w !== on && rank > 0) continue;
          const there = go.map((o, j) => ({ o, j })).filter((q) => q.o.way === w && q.o.bike === c.bike).sort((p, q) => q.o.at - p.o.at), t = kindOf(i, there[0].j);
          let j = -1;
          if (opposite) j = t === Turn.Right ? there[0].j : -1;
          else if (w === on) j = there[Math.min(rank, there.length - 1)].j;
          else if (on !== undefined && t !== Turn.Right) continue;
          else if (t === Turn.Ahead) {
            // Straight on: whichever lane lies nearest dead ahead.
            const off = (k: number) => Math.abs((B[k][0] - a[0]) * -a[5] + (B[k][2] - a[2]) * a[4]);
            j = there.reduce((p, q) => (off(q.j) < off(p.j) ? q : p)).j;
          } else if (!c.bike && t === Turn.Right && (free || rank === 0)) j = there[share(rank, there.length)].j;
          else if (!c.bike && t === Turn.Left && (free || rank === peers.length - 1)) j = there[there.length - 1 - share(peers.length - 1 - rank, there.length)].j;
          if (j >= 0) path(i, j, t), made++;
        }
      };
      add(false);
      if (!made) add(true);
      if (!made && !c.bike) {
        // The end of the road: swing round, the innermost lane to the outermost, so nobody has to turn on the spot.
        const back = go.map((o, j) => ({ o, j })).filter((q) => q.o.way === c.way && q.o.dir !== c.dir && !q.o.bike).sort((p, q) => q.o.at - p.o.at);
        if (back.length) path(i, back[Math.min(back.length - 1, peers.length - 1 - rank)].j, Turn.Back);
      }
    }
    // Which of them touch.
    const last = from.length, stop = P.n / POINT;
    const range = (p: number) => [from[p] * POINT, ((p + 1 < last ? from[p + 1] : stop) - 1) * POINT] as const;
    for (let p = first; p < last; p++) {
      const i = p - lanes, [p0, p1] = range(p);
      for (let q = p + 1; q < last; q++) {
        // Side by side round the same corner: closer than two that cross.
        const j = q - lanes, [q0, q1] = range(q), r = bike[p] || bike[q] ? 1.9 : turn[i] === turn[j] && turn[i] !== Turn.Ahead && wayOf[into[i]] === wayOf[into[j]] ? 2.2 : 2.75;
        let touch = into[i] === into[j] || lane[i] === lane[j];
        for (let u = p0; u < p1 && !touch; u += POINT) for (let v = q0; v < q1 && !touch; v += POINT) touch = gap(P.a, u, v) < r;
        if (touch) hits[i].push(j), hits[j].push(i);
      }
    }
  }
  from.push(P.n / POINT);
  await breathe();

  const count = from.length - 1, fed = new Uint8Array(lanes);
  for (const l of lane) fed[l] = 1;
  const flat = (lists: number[][]) => {
    const start = new Int32Array(lists.length + 1);
    lists.forEach((l, i) => (start[i + 1] = start[i] + l.length));
    const all = new Int32Array(start[lists.length]);
    lists.forEach((l, i) => all.set(l, start[i]));
    return [all, start] as const;
  };
  const [outAll, outFrom] = flat(outs), [hitAll, hitFrom] = flat(hits);
  const pad = (v: number[], fill: number) => [...new Array<number>(lanes).fill(fill), ...v];
  return {
    count, lanes, points: P.a.slice(0, P.n), from: Int32Array.from(from), length: Float32Array.from(length), speed: Float32Array.from(speed), bike: Uint8Array.from(bike), road: Uint8Array.from(road),
    short: Uint8Array.from(short), left: Int32Array.from(left), right: Int32Array.from(right), outs: outAll, outFrom,
    into: Int32Array.from(pad(into, -1)), lane: Int32Array.from(pad(lane, -1)), node: Int32Array.from(pad(node, -1)), phase: Uint8Array.from(pad(phase, 255)), turn: Uint8Array.from(pad(turn, 0)), zebra: Int32Array.from(pad(zebra, -1)), zebraAt: Float32Array.from(pad(zebraAt, 0)), over: Int32Array.from(pad(over, -1)), overAt: Float32Array.from(pad(overAt, 0)), crossings: chains.length * 2 + mouths.length, open: Uint8Array.from(fed, (v, l) => (v ? 0 : 1) + (outs[l].length ? 0 : 2)),
    hits: hitAll, hitFrom, sources: Array.from({ length: lanes }, (_, l) => l).filter((l) => !fed[l]), mid: Float32Array.from(mid),
  };
}

/** The same line without its first `d` metres. */
function cutBack<P extends P2 & { y: number }>(pts: readonly P[], d: number): (P2 & { y: number })[] {
  let i = 0;
  for (; i + 2 < pts.length; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
    if (l > d) break;
    d -= l;
  }
  const a = pts[i], b = pts[i + 1], t = Math.min(0.99, d / Math.hypot(b.x - a.x, b.z - a.z));
  return [{ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }, ...pts.slice(i + 1)];
}

/** Distance between two pieces of path (points u → next and v → next). */
function gap(a: Float32Array, u: number, v: number): number {
  const ax = a[u], az = a[u + 2], bx = a[u + POINT], bz = a[u + POINT + 2], cx = a[v], cz = a[v + 2], dx = a[v + POINT], dz = a[v + POINT + 2];
  // Too far apart to matter: skip the rest.
  if (Math.abs(ax - cx) + Math.abs(az - cz) > 40) return 99;
  const s1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), s2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax), s3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), s4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  if (s1 * s2 < 0 && s3 * s4 < 0) return 0;
  return Math.min(pd(ax, az, cx, cz, dx, dz), pd(bx, bz, cx, cz, dx, dz), pd(cx, cz, ax, az, bx, bz), pd(dx, dz, ax, az, bx, bz));
}
function pd(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}
