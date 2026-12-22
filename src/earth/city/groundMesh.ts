import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from "three";
import { FIELD } from "../layout";
import type { HeightField } from "../types";
import type { Plan } from "./buildings";
import { smooth, type P2 } from "./geo";
import { Ground } from "./ground.glsl";
import type { Ribbon } from "./roads";
import { AIRFIELD, PORT } from "./sites";
import { downtown, HALF, type Block } from "./streets";

/** Growing arrays; one vertex = position 3, road 4, kind 4, ao 1. */
class Sheet {
  private v = new Float32Array(1 << 14);
  private idx = new Uint32Array(1 << 13);
  n = 0;
  k = 0;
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
    g.setIndex(new BufferAttribute(this.idx.slice(0, this.k), 1));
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
  const aoAt = (x: number, z: number) => 0.52 + 0.48 * smooth(0.1, 1.5, downtown(x, z));
  const at = (S: Sheet, p: P2, up: number, r: readonly number[], k: readonly number[]) => S.vertex(p.x, h.heightAt(p.x, p.z) + up, p.z, r, k, aoAt(p.x, p.z));
  const wall = (S: Sheet, a: P2, c: P2, top: number, foot: number) => {
    const k = [Ground.Kerb, 0, 0, 0];
    S.quad(at(S, a, top, NONE, k), at(S, c, top, NONE, k), at(S, c, foot, NONE, k), at(S, a, foot, NONE, k));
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

  /** Our half of each street round a block. */
  const streetsOf = (b: Block, sheetFor: (p: P2) => Sheet) => {
    const n = b.outer.length;
    for (let e = 0; e < n; e++) {
      const p = b.outer[e], p1 = b.outer[(e + 1) % n], q = b.kerb[e], q1 = b.kerb[(e + 1) % n], { chain, s0, s1 } = b.edges[e], c = plan.chains[chain];
      const S = sheetFor(lerp(p, p1, 0.5)), l = Math.abs(s1 - s0) || 1, dx = (p1.x - p.x) / l, dz = (p1.z - p.z) / l, dir = s1 > s0 ? 1 : -1;
      const kind = [Ground.Road, c.setA, c.setB, c.road + (dir > 0 ? 0.5 : 0)], m = Math.max(1, Math.ceil(l / DRAPE));
      const put = (v: P2) => at(S, v, ROAD_Y, [Math.abs((v.x - p.x) * dz - (v.z - p.z) * dx), s0 + dir * ((v.x - p.x) * dx + (v.z - p.z) * dz), c.length, HALF[c.road]], kind);
      let a = put(p), d = put(q);
      for (let k = 1; k <= m; k++) {
        const b1 = put(lerp(p, p1, k / m)), c1 = put(lerp(q, q1, k / m));
        S.quad(a, b1, c1, d);
        a = b1;
        d = c1;
      }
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
    for (let e = 0; e < m; e++) {
      const a = R[e], a1 = R[(e + 1) % m], w = b.walk[e], w1 = b.walk[(e + 1) % m], l = Math.hypot(a1.x - a.x, a1.z - a.z);
      if (l < 0.05) continue;
      const k = [Ground.Pavement, 0, 0, 0], steps = Math.max(1, Math.ceil(l / DRAPE));
      const wide = Math.max(0.5, Math.abs((w.x - a.x) * (a1.z - a.z) - (w.z - a.z) * (a1.x - a.x)) / l);
      let p = at(S, a, WALK_Y, [0, 0, 0, seed], k), q = at(S, w, WALK_Y, [wide, 0, 0, seed], k);
      for (let j = 1; j <= steps; j++) {
        const p1 = at(S, lerp(a, a1, j / steps), WALK_Y, [0, 0, 0, seed], k), q1 = at(S, lerp(w, w1, j / steps), WALK_Y, [wide, 0, 0, seed], k);
        S.quad(p, p1, q1, q);
        p = p1;
        q = q1;
      }
    }
    const u = plan.use[i];
    const kind = u === "house" ? Ground.Garden : u === "park" ? Ground.Park : u === "industry" ? Ground.Apron : Ground.Paving;
    fill(S, b.inner, WALK_Y, [0, 0, u === "mid" ? 1 : u === "condo" ? 0.7 : 0, seed], [kind, 0, 0, 0]);
  }

  // The edge of town: the far half of its outermost streets, then a pavement, or a broad promenade where there is water.
  for (const b of plan.rims) {
    streetsOf(b, (p) => sheetAt(chunkOf(p.x, p.z)));
    const n = b.outer.length;
    for (let e = 0; e < n; e++) {
      if (e % 40 === 0) await breathe();
      const a = b.kerb[e], a1 = b.kerb[(e + 1) % n], w = b.walk[e], w1 = b.walk[(e + 1) % n], l = Math.hypot(a1.x - a.x, a1.z - a.z);
      if (l < 0.3) continue;
      const S = sheetAt(chunkOf(a.x, a.z)), prom = Math.hypot(w.x - a.x, w.z - a.z) > 8, W = prom ? 13 : 3, s = b.edges[e].s0;
      const k = [prom ? Ground.Promenade : Ground.Pavement, 0, 0, 0], steps = Math.max(1, Math.ceil(l / DRAPE));
      let p = at(S, a, WALK_Y, [0, s, 0, W], k), q = at(S, w, WALK_Y, [W, s, 0, W], k);
      for (let j = 1; j <= steps; j++) {
        const t = j / steps, p1 = at(S, lerp(a, a1, t), WALK_Y, [0, s + l * t, 0, W], k), q1 = at(S, lerp(w, w1, t), WALK_Y, [W, s + l * t, 0, W], k);
        S.quad(p, p1, q1, q);
        p = p1;
        q = q1;
      }
      wall(S, a, a1, WALK_Y, ROAD_Y - 0.05);
      wall(S, w, w1, WALK_Y, -1.2);
    }
  }
  await breathe();

  // Highways and bridge decks: two halves, each driven its own way, and a shoulder.
  for (const r of ribbons) {
    const n = r.pts.length, s = [0];
    for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].z - r.pts[i - 1].z));
    const L = s[n - 1];
    for (const side of [1, -1]) {
      const kind = [Ground.Road, r.setA, r.setB, r.road + (side > 0 ? 0.5 : 0)], edge = [Ground.Junction, 0, 0, 0];
      const row = (S: Sheet, i: number) => {
        const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(n - 1, i + 1)], p = r.pts[i], l = Math.hypot(b.x - a.x, b.z - a.z);
        const lx = ((b.z - a.z) / l) * side, lz = (-(b.x - a.x) / l) * side;
        const v = (w: number, k: readonly number[], drop: number) => {
          const x = p.x + lx * w, z = p.z + lz * w;
          return S.vertex(x, r.deck ? p.y + 0.02 : h.heightAt(x, z) + 0.1 - drop, z, [w, s[i], L, r.half], k, 1);
        };
        return [v(0, kind, 0), v(r.half, kind, 0), v(r.half, edge, 0), v(r.half + 1.4, edge, 0.12)];
      };
      for (let i = 0; i + 1 < n; i++) {
        const S = sheetAt(chunkOf(r.pts[i].x, r.pts[i].z)), a = row(S, i), b = row(S, i + 1);
        S.quad(a[0], b[0], b[1], a[1]);
        S.quad(a[2], b[2], b[3], a[3]);
      }
    }
    await breathe();
  }

  yard(sheetAt("port"));
  field(sheetAt("field"));
  const out: GroundPiece[] = [];
  for (const [key, s] of sheets) {
    if (s.k) out.push({ key, geometry: s.geometry() });
    await breathe();
  }
  return out;
}

function yard(S: Sheet) {
  const c = Math.cos(PORT.angle), s = Math.sin(PORT.angle), k = [Ground.Yard, 0, 0, 0];
  // In squares under 90 m: the sea bends with the Earth, and one flat sheet would cut the corner.
  const nx = 10, nz = 4;
  const v = (i: number, j: number) => {
    const a = (i / nx) * 2 - 1, b = (j / nz) * 2 - 1;
    return S.vertex(PORT.x + a * PORT.hx * c + b * PORT.hz * s, PORT.top + 0.05, PORT.z - a * PORT.hx * s + b * PORT.hz * c, NONE, k, 1);
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) S.quad(v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1));
}

/**
 * Halden Field's paving. The rectangles overlap in the list below (last one wins); cutting them all at each
 * other's edges leaves one flat sheet with every spot painted once. Cells stay under 60 m: a 3 km chord would dive
 * 18 cm below the curve of the Earth, and the runway with it.
 */
function field(S: Sheet) {
  interface R { x0: number; x1: number; z0: number; z1: number; kind: Ground; mid?: "x" | "z"; hold?: boolean }
  const { runway, pad } = FIELD, T = AIRFIELD.taxiway, A = AIRFIELD.apron;
  const rects: R[] = AIRFIELD.links.map((x) => ({ x0: x - 12.5, x1: x + 12.5, z0: runway.z + 30, z1: T.z + 12.5, kind: Ground.Taxiway, mid: "x" as const, hold: true }));
  rects.push(
    { x0: runway.x0 - 40, x1: runway.x1 + 40, z0: T.z - T.half, z1: T.z + T.half, kind: Ground.Taxiway, mid: "z" },
    // Links from the taxiway to the pad and the west hangars.
    { x0: pad.x - 12.5, x1: pad.x + 12.5, z0: T.z + T.half, z1: pad.z - 58, kind: Ground.Taxiway, mid: "x" },
    { x0: -5262.5, x1: -5237.5, z0: T.z + T.half, z1: -700, kind: Ground.Taxiway, mid: "x" },
    { x0: pad.x - 60, x1: pad.x + 60, z0: pad.z - 60, z1: pad.z + 60, kind: Ground.Pad },
    { x0: A.x0, x1: A.x1, z0: A.z0, z1: A.z1, kind: Ground.Apron },
    { x0: -3730, x1: -3670, z0: T.z + T.half, z1: A.z0, kind: Ground.Apron },
    { x0: A.x0 - 140, x1: A.x1, z0: A.z1, z1: -486, kind: Ground.Apron },
    { x0: pad.x + 60, x1: A.x0, z0: -760, z1: -680, kind: Ground.Apron },
    { x0: -5480, x1: -4960, z0: -700, z1: -486, kind: Ground.Apron },
    { x0: runway.x0 - 60, x1: runway.x1 + 60, z0: runway.z - 38, z1: runway.z + 38, kind: Ground.Runway },
  );
  const cuts = (f: (r: R) => number[]) => [...new Set(rects.flatMap(f))].sort((a, b) => a - b);
  const xs = cuts((r) => [r.x0, r.x1, ...Array.from({ length: Math.floor((r.x1 - r.x0) / 60) }, (_, i) => Math.ceil(r.x0 / 60) * 60 + i * 60)]), zs = cuts((r) => [r.z0, r.z1]), y = AIRFIELD.y + 0.04;
  for (let j = 0; j + 1 < zs.length; j++) {
    const mz = (zs[j] + zs[j + 1]) / 2;
    for (let i = 0; i + 1 < xs.length; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      let r: R | null = null;
      for (const q of rects) if (mx > q.x0 && mx < q.x1 && mz > q.z0 && mz < q.z1) r = q;
      if (!r) continue;
      const { kind, mid, hold, x0, x1, z0, z1 } = r, k = [kind, 0, 0, 0];
      const v = (x: number, z: number) => S.vertex(x, y, z, [mid === "x" ? x - (x0 + x1) / 2 : mid === "z" ? z - (z0 + z1) / 2 : 0, 0, hold ? 1 : 0, 0], k, 1);
      S.quad(v(xs[i], zs[j]), v(xs[i + 1], zs[j]), v(xs[i + 1], zs[j + 1]), v(xs[i], zs[j + 1]));
    }
  }
}
