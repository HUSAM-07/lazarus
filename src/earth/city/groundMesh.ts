import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from "three";
import { lanesOf } from "../street/lanes";
import { Signals } from "../street/signals";
import { fromGrid, PARK_LAND, toGrid } from "../layout";
import type { HeightField } from "../types";
import type { Plan } from "./buildings";
import { smooth, type P2 } from "./geo";
import { Ground, Paint, SHUT } from "./ground.glsl";
import { openMouths, type Ribbon } from "./roads";
import { downtown, HALF, Road, type Block, type Chain } from "./streets";

/** Growing arrays; one vertex = position 3, road 4, kind 4, ao 1. */
class Sheet {
  private v = new Float32Array(1 << 14);
  private idx = new Uint32Array(1 << 13);
  n = 0;
  k = 0;
  /** Kerb faces, drawn last: only the squares near the eye need them. */
  private kerbs: number[] = [];
  vertex(x: number, y: number, z: number, r: readonly number[], kind: readonly number[], ao: number) {
    if ((this.n + 1) * 12 > this.v.length) {
      const b = new Float32Array(this.v.length * 2);
      b.set(this.v);
      this.v = b;
    }
    const o = this.n * 12, v = this.v;
    (v[o] = x), (v[o + 1] = y), (v[o + 2] = z);
    for (let i = 0; i < 4; i++) (v[o + 3 + i] = r[i]), (v[o + 7 + i] = kind[i]);
    v[o + 11] = ao;
    return this.n++;
  }
  /** Wound so it faces up (walls: whichever way; the material is double-sided). */
  tri(a: number, b: number, c: number) {
    if (this.k + 3 > this.idx.length) {
      const t = new Uint32Array(this.idx.length * 2);
      t.set(this.idx);
      this.idx = t;
    }
    const v = this.v, ax = v[a * 12], az = v[a * 12 + 2];
    const up = (v[b * 12 + 2] - az) * (v[c * 12] - ax) - (v[b * 12] - ax) * (v[c * 12 + 2] - az);
    this.idx[this.k++] = a;
    this.idx[this.k++] = up >= 0 ? b : c;
    this.idx[this.k++] = up >= 0 ? c : b;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  kerb(a: number, b: number, c: number, d: number) {
    this.kerbs.push(a, b, c, a, c, d);
  }
  geometry(): BufferGeometry {
    const n = this.n, v = this.v, g = new BufferGeometry();
    const take = (at: number, size: number) => {
      const a = new Float32Array(n * size);
      for (let i = 0; i < n; i++) for (let j = 0; j < size; j++) a[i * size + j] = v[i * 12 + at + j];
      return new BufferAttribute(a, size);
    };
    g.setAttribute("position", take(0, 3));
    g.setAttribute("aRoad", take(3, 4));
    g.setAttribute("aKind", take(7, 4));
    g.setAttribute("aAo", take(11, 1));
    // Roads first (group 0): near the eye they have a program to themselves. Then the rest, kerbs last (group 1).
    const idx = new Uint32Array(this.k + this.kerbs.length), road = (i: number) => v[this.idx[i] * 12 + 7] === Ground.Road;
    let k = 0;
    for (const first of [true, false]) {
      for (let i = 0; i < this.k; i += 3) if (road(i) === first) (idx[k] = this.idx[i]), (idx[k + 1] = this.idx[i + 1]), (idx[k + 2] = this.idx[i + 2]), (k += 3);
      if (first) g.addGroup(0, k, 0);
    }
    idx.set(this.kerbs, k);
    g.addGroup(g.groups[0].count, idx.length - g.groups[0].count, 1);
    g.setIndex(new BufferAttribute(idx, 1));
    g.userData.flat = k;
    g.computeBoundingSphere();
    return g;
  }
}

/** Heights above the terrain: the road just clears it, the pavement stands a kerb above the road. */
const ROAD_Y = 0.05, WALK_Y = 0.17;
/** Longest edge laid over the ground in one piece (m). The city's slopes bend by centimetres over this. */
const DRAPE = 44;
const NONE = [0, 0, 0, 0] as const;
const lerp = (u: P2, v: P2, t: number): P2 => ({ x: u.x + (v.x - u.x) * t, z: u.z + (v.z - u.z) * t });

/** What is painted on a street: which lines, and which way its traffic runs (fraction .0: b → a, .25: both, .5: a → b). */
function paintOf(c: Chain): number {
  const a = c.pts[0], b = c.pts[c.pts.length - 1], l = lanesOf(c.road, a, b), way = (l.way + 1) * 0.25;
  if (l.closed) return Paint.Plaza + way;
  if (c.road === Road.Lane) return Paint.Lane + way;
  if (c.road === Road.Street) return (l.way ? Paint.Street : Paint.TwoWay) + way;
  if (!l.way) return (c.name === "Park Avenue" && c.length > 50 ? Paint.Median : Paint.Avenue) + way;
  // Red bus lanes, on the avenues that have them.
  return (/^(Madison|First|Second|Lexington|Eighth) /.test(c.name ?? "") ? Paint.Bus : Paint.OneWay) + way;
}

/** Paving round Central Park ends on the park's own line, where its wall stands. */
function toPark(p: P2): P2 {
  const { s, e } = toGrid(p.x, p.z), snap = (v: number, a: number, b: number) => (Math.abs(v - a) < 4 ? a : Math.abs(v - b) < 4 ? b : v);
  return fromGrid(snap(s, PARK_LAND.s0, PARK_LAND.s1), snap(e, PARK_LAND.e0, PARK_LAND.e1));
}

export interface GroundPiece {
  key: string;
  geometry: BufferGeometry;
}

export async function buildGround(plan: Plan, ribbons: Ribbon[], h: HeightField, chunkOf: (x: number, z: number) => string, breathe: () => Promise<void>): Promise<GroundPiece[]> {
  const sheets = new Map<string, Sheet>();
  const sheetAt = (key: string) => {
    let s = sheets.get(key);
    if (!s) sheets.set(key, (s = new Sheet()));
    return s;
  };
  // Streets between towers see less sky.
  const aoAt = (x: number, z: number) => 0.52 + 0.48 * smooth(0.2, 1.4, downtown(x, z));
  const at = (S: Sheet, p: P2, up: number, r: readonly number[], k: readonly number[]) => S.vertex(p.x, h.heightAt(p.x, p.z) + up, p.z, r, k, aoAt(p.x, p.z));
  const wall = (S: Sheet, a: P2, c: P2, top: number, foot: number) => {
    const k = [Ground.Kerb, 0, 0, 0];
    S.kerb(at(S, a, top, NONE, k), at(S, c, top, NONE, k), at(S, c, foot, NONE, k), at(S, a, foot, NONE, k));
  };
  const fill = (S: Sheet, poly: P2[], up: number, r: readonly number[], k: readonly number[]) => {
    const cut = (a: P2, c: P2, d: P2, depth: number) => {
      const la = Math.hypot(c.x - a.x, c.z - a.z), lc = Math.hypot(d.x - c.x, d.z - c.z), ld = Math.hypot(a.x - d.x, a.z - d.z), m = Math.max(la, lc, ld);
      if (m < 80 || depth > 7) return S.tri(at(S, a, up, r, k), at(S, c, up, r, k), at(S, d, up, r, k));
      if (m === la) cut(a, lerp(a, c, 0.5), d, depth + 1), cut(lerp(a, c, 0.5), c, d, depth + 1);
      else if (m === lc) cut(a, c, lerp(c, d, 0.5), depth + 1), cut(a, lerp(c, d, 0.5), d, depth + 1);
      else cut(a, c, lerp(a, d, 0.5), depth + 1), cut(lerp(a, d, 0.5), c, d, depth + 1);
    };
    for (const f of ShapeUtils.triangulateShape(poly.map((p) => new Vector2(p.x, p.z)), [])) cut(poly[f[0]], poly[f[1]], poly[f[2]], 0);
  };

  const mouths = openMouths(plan, ribbons), paint = plan.chains.map(paintOf), { shut } = new Signals(plan);
  /** Streets with a bridge coming down in their side, away from any junction: their lines stop there. */
  const beside = new Map(mouths.filter((m) => m.node < 0).map((m) => [m.chain, m]));
  /** Two avenues crossing: a yellow box keeps the middle clear. The set-back's sign says so. */
  const boxed = plan.nodes.map((n) => {
    const wide = n.chains.filter((i) => plan.chains[i].road === Road.Avenue && plan.chains[i].name).length;
    return wide >= 3 && toGrid(n.x, n.z).s > 2200 && downtown(n.x, n.z) < 1.3;
  });

  /** Our half of each street round a block. */
  const streetsOf = (b: Block, sheetFor: (p: P2) => Sheet) => {
    const n = b.outer.length;
    for (let e = 0; e < n; e++) {
      const p = b.outer[e], p1 = b.outer[(e + 1) % n], q = b.kerb[e], q1 = b.kerb[(e + 1) % n], { chain, s0, s1 } = b.edges[e], c = plan.chains[chain];
      const S = sheetFor(lerp(p, p1, 0.5)), l = Math.abs(s1 - s0) || 1, dx = (p1.x - p.x) / l, dz = (p1.z - p.z) / l, dir = s1 > s0 ? 1 : -1;
      const back = (set: number, node: number, end: 0 | 1) => (set + (shut[chain * 2 + end] ? SHUT : 0)) * (boxed[node] ? -1 : 1);
      const kind = [Ground.Road, back(c.setA, c.a, 0), back(c.setB, c.b, 1), paint[chain]], m = Math.max(1, Math.ceil(l / DRAPE));
      // The block lies on the left of its own outline: going a → b, this half is the left one (negative).
      const put = (v: P2) => at(S, v, ROAD_Y, [-dir * Math.abs((v.x - p.x) * dz - (v.z - p.z) * dx), s0 + dir * ((v.x - p.x) * dx + (v.z - p.z) * dz), c.length, HALF[c.road]], kind);
      const open = beside.get(chain), cuts = Array.from({ length: m + 1 }, (_, k) => k / m);
      if (open) {
        for (const s of [open.s0, open.s1]) if (dir * (s - s0) > 1 && dir * (s1 - s) > 1) cuts.push((dir * (s - s0)) / l);
        cuts.sort((u, v) => u - v);
      }
      let a = put(p), d = put(q), was = false;
      for (let k = 1; k < cuts.length; k++) {
        const s = s0 + dir * l * (cuts[k - 1] + cuts[k]) * 0.5, now = !!open && s > open.s0 && s < open.s1;
        if (now !== was) {
          // What a piece is belongs to its corners: the next one gets its own.
          kind[3] = now ? Paint.Open + 0.25 : paint[chain];
          (a = put(lerp(p, p1, cuts[k - 1]))), (d = put(lerp(q, q1, cuts[k - 1]))), (was = now);
        }
        const b1 = put(lerp(p, p1, cuts[k])), c1 = put(lerp(q, q1, cuts[k]));
        S.quad(a, b1, c1, d);
        a = b1;
        d = c1;
      }
    }
  };
  /** A strip of pavement along one side of a kerb line. */
  const pavement = (S: Sheet, a: P2, a1: P2, w: P2, w1: P2, s: number, seed: number) => {
    const l = Math.hypot(a1.x - a.x, a1.z - a.z);
    if (l < 0.05) return;
    const k = [Ground.Pavement, 0, 0, 0], steps = Math.max(1, Math.ceil(l / DRAPE)), dx = (a1.x - a.x) / l, dz = (a1.z - a.z) / l;
    const wide = Math.max(0.5, Math.abs((w.x - a.x) * dz - (w.z - a.z) * dx));
    const put = (v: P2, d: number) => at(S, v, WALK_Y, [d, s + (v.x - a.x) * dx + (v.z - a.z) * dz, wide, seed], k);
    let p = put(a, 0), q = put(w, wide);
    for (let j = 1; j <= steps; j++) {
      const p1 = put(lerp(a, a1, j / steps), 0), q1 = put(lerp(w, w1, j / steps), wide);
      S.quad(p, p1, q1, q);
      p = p1;
      q = q1;
    }
  };

  for (let i = 0; i < plan.blocks.length; i++) {
    if (i % 4 === 0) await breathe();
    const b = plan.blocks[i], S = sheetAt(chunkOf(b.centre.x, b.centre.z)), seed = (i * 0.61803) % 1;
    if (b.round.length < 3) {
      fill(S, b.outer, ROAD_Y, NONE, [Ground.Junction, 0, 0, 0]);
      continue;
    }
    streetsOf(b, () => S);
    const R = b.round, m = R.length;
    // Kerb corners are cut off: that sliver is still road.
    for (const p of b.kerb)
      for (let j = 0; j < m; j++) {
        const a = R[j], c = R[(j + 1) % m], da = Math.hypot(a.x - p.x, a.z - p.z), dc = Math.hypot(c.x - p.x, c.z - p.z);
        if (da < 0.05 || dc < 0.05 || Math.abs(da - dc) > 0.05 || da > 4.1) continue;
        const k = [Ground.Junction, 0, 0, 0];
        S.tri(at(S, p, ROAD_Y, NONE, k), at(S, a, ROAD_Y, NONE, k), at(S, c, ROAD_Y, NONE, k));
      }
    for (let e = 0; e < m; e++) wall(S, R[e], R[(e + 1) % m], WALK_Y, ROAD_Y - 0.03);
    if (!b.inner.length) {
      fill(S, R, WALK_Y, [0.6, 0, 0, seed], [Ground.Paving, 0, 0, 0]);
      continue;
    }
    const u = plan.use[i], edge = u === "centralpark" ? b.walk.map(toPark) : b.walk;
    for (let e = 0; e < m; e++) pavement(S, R[e], R[(e + 1) % m], edge[e], edge[(e + 1) % m], e * 37, seed);
    // Central Park is the terrain's; everywhere else the block is floored: yards behind buildings, lawns, plazas.
    if (u === "centralpark") continue;
    const kind = u === "house" ? Ground.Garden : u === "park" || u === "projects" ? Ground.Park : u === "industry" ? Ground.Lot : u === "plaza" || u === "core" ? Ground.Paving : Ground.Yard;
    fill(S, b.inner, WALK_Y, [0, 0, 0, seed], [kind, 0, 0, 0]);
  }

  // Park Avenue's planted middle: a low kerb round flower beds, broken at the crossings.
  for (const [i, c] of plan.chains.entries()) {
    if (Math.floor(paint[i]) !== Paint.Median) continue;
    const a = c.pts[0], b = c.pts[c.pts.length - 1], ux = (b.x - a.x) / c.length, uz = (b.z - a.z) / c.length, s0 = c.setA + 5.5, s1 = c.length - c.setB - 5.5;
    if (s1 - s0 < 12) continue;
    const S = sheetAt(chunkOf((a.x + b.x) / 2, (a.z + b.z) / 2)), n = Math.ceil((s1 - s0) / DRAPE), k = [Ground.Bed, 0, 0, 0];
    const p = (s: number, w: number): P2 => ({ x: a.x + ux * s - uz * w, z: a.z + uz * s + ux * w }), v = (s: number, w: number, up: number) => at(S, p(s, w), up, [w, s, 0, 0], k);
    for (let j = 0; j < n; j++) {
      const t0 = s0 + ((s1 - s0) * j) / n, t1 = s0 + ((s1 - s0) * (j + 1)) / n;
      S.quad(v(t0, -1.1, 0.42), v(t1, -1.1, 0.42), v(t1, 1.1, 0.42), v(t0, 1.1, 0.42));
      for (const w of [-1.1, 1.1]) wall(S, p(t0, w), p(t1, w), 0.42, ROAD_Y - 0.03);
    }
    for (const s of [s0, s1]) wall(S, p(s, -1.1), p(s, 1.1), 0.42, ROAD_Y - 0.03);
  }

  // The edge of town: the far half of its outermost streets, then a pavement (up to the esplanade where there is water).
  for (const b of plan.rims) {
    streetsOf(b, (p) => sheetAt(chunkOf(p.x, p.z)));
    const n = b.outer.length;
    for (let e = 0; e < n; e++) {
      if (e % 40 === 0) await breathe();
      const a = b.kerb[e], a1 = b.kerb[(e + 1) % n], w = b.walk[e], w1 = b.walk[(e + 1) % n];
      if (Math.hypot(a1.x - a.x, a1.z - a.z) < 0.3) continue;
      const S = sheetAt(chunkOf(a.x, a.z));
      pavement(S, a, a1, w, w1, e * 37, 0.4);
      wall(S, a, a1, WALK_Y, ROAD_Y - 0.05);
      wall(S, w, w1, WALK_Y, -0.6);
    }
  }
  await breathe();

  // Expressway and bridges: three lanes each way, and a shoulder up to the barrier. The gate road lies on the ground.
  for (const [i, r] of ribbons.entries()) {
    const n = r.pts.length, s = [0];
    for (let k = 1; k < n; k++) s.push(s[k - 1] + Math.hypot(r.pts[k].x - r.pts[k - 1].x, r.pts[k].z - r.pts[k - 1].z));
    // Where it runs into a street its crossing and stop line are measured from that street's kerb, and the street's own asphalt carries on from there.
    const L = s[n - 1], feet = r.feet.map((f, end) => (f && mouths.some((m) => m.ribbon === i && m.end === end) ? f : null));
    const kind = [Ground.Road, feet[0] ? feet[0].s + 1e-3 : 0, feet[1] ? feet[1].s + 1e-3 : 0, (r.kind === "gate" ? Paint.TwoWay : Paint.Highway) + 0.25];
    const row = (S: Sheet, i: number) => {
      const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(n - 1, i + 1)], p = r.pts[i], l = Math.hypot(b.x - a.x, b.z - a.z), rx = -(b.z - a.z) / l, rz = (b.x - a.x) / l;
      return [-1, 1].map((w) => {
        const x = p.x + rx * w * r.half, z = p.z + rz * w * r.half;
        return S.vertex(x, r.deck ? p.y : h.heightAt(x, z) + 0.1, z, [w * r.half, s[i], L, r.half], kind, 1);
      });
    };
    const from = feet[0] ? s.findIndex((v) => v > feet[0]!.s + feet[0]!.depth - 0.4) : 0, to = feet[1] ? n - 1 - [...s].reverse().findIndex((v) => L - v > feet[1]!.s + feet[1]!.depth - 0.4) : n - 1;
    for (let k = from; k < to; k++) {
      const S = sheetAt(chunkOf(r.pts[k].x, r.pts[k].z)), a = row(S, k), b = row(S, k + 1);
      S.quad(a[0], b[0], b[1], a[1]);
    }
    feet.forEach((f, end) => {
      if (!f) return;
      // The mouth: from the kerb line, which may lie at a slant, to the first row of the ramp. The street's own surface until the
      // deck comes up through it, just as wheels find it.
      const k = end ? to : from, S = sheetAt(chunkOf(f.x, f.z)), out = end ? -1 : 1;
      const deck = (up: number) => {
        const v = end ? L - f.s - up : f.s + up, i = Math.max(1, Math.min(n - 1, s.findIndex((q) => q >= v))), t = Math.max(0, Math.min(1, (v - s[i - 1]) / (s[i] - s[i - 1] || 1)));
        return r.pts[i - 1].y + (r.pts[i].y - r.pts[i - 1].y) * t;
      };
      const put = (w: number, t: number) => {
        const up = f.skew * w * r.half * (1 - t) + f.depth * t, x = f.x - f.dz * w * r.half + f.dx * up, z = f.z + f.dx * w * r.half + f.dz * up, g = h.heightAt(x, z);
        const y = t === 1 ? r.pts[k].y : Math.max(g + ROAD_Y, deck(up));
        // The crossing lies along the kerb however the road slants: `t`, not the axis, says how far in this is.
        const d = f.s + f.depth * t;
        return S.vertex(x, y, z, [w * r.half * out, end ? L - d : d, L, r.half], kind, aoAt(x, z) * (1 - t) + t);
      };
      const rows = Math.ceil(f.depth / 2);
      for (let j = 0; j < rows; j++) for (const w of [-1, -0.5, 0, 0.5]) S.quad(put(w, j / rows), put(w, (j + 1) / rows), put(w + 0.5, (j + 1) / rows), put(w + 0.5, j / rows));
      // Between the road's edge and the rounded kerb.
      const m = mouths.find((m) => m.ribbon === i && m.end === end)!, R = plan.blocks[m.block].round, J = [Ground.Junction, 0, 0, 0], way = Math.sign(m.tx * -f.dz + m.tz * f.dx);
      for (const w of [-1, 1]) {
        const v = w * way * r.half, g = f.skew * v, c = at(S, { x: f.x - f.dz * v + f.dx * g, z: f.z + f.dx * v + f.dz * g }, ROAD_Y, NONE, J), q = m.first + (w < 0 ? 0 : m.count - m.turns[1]);
        for (let j = 0; j + 1 < m.turns[w < 0 ? 0 : 1]; j++) S.tri(c, at(S, R[q + j], ROAD_Y, NONE, J), at(S, R[q + j + 1], ROAD_Y, NONE, J));
      }
    });
    await breathe();
  }

  const out: GroundPiece[] = [];
  for (const [key, s] of sheets) {
    if (s.k) out.push({ key, geometry: s.geometry() });
    await breathe();
  }
  return out;
}
