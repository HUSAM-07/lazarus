import type { SolidBox } from "../types";
import { Kind, S, SKINS } from "./skins";

/**
 * Builds one landmark as one merged mesh: positions, normals, facade coordinates and a skin per vertex.
 *
 * Facade coordinates are counted in the skin's own bays and storeys, not metres. A wall's bays are fitted to its
 * width here, once, so the shader never meets half a window and needs to know nothing about the wall.
 *
 * Triangles go into layers. The index buffer holds them in the order below, so any level of detail is one range of it.
 */
export type V3 = readonly [number, number, number];
export type P = readonly [number, number];
export const enum Layer {
  /** Stand-ins drawn only from far off. */
  Far = 0,
  /** Always there, and in the shadow bake. */
  Body = 1,
  /** Always there, casts no shadow (trusses: the bake would make walls of them). */
  Open = 2,
  /** Within ~1.4 km. */
  Mid = 3,
  /** Within ~350 m. */
  Near = 4,
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Plans, seen from above, in the order every wall here expects: north side first, then clockwise (x east, z south). */
export const rect = (hx: number, hz: number, cx = 0, cz = 0): P[] => [[cx - hx, cz - hz], [cx + hx, cz - hz], [cx + hx, cz + hz], [cx - hx, cz + hz]];
export const notched = (hx: number, hz: number, c: number, cx = 0, cz = 0, d = c): P[] =>
  ([[-hx + c, -hz], [hx - c, -hz], [hx - c, -hz + d], [hx, -hz + d], [hx, hz - d], [hx - c, hz - d], [hx - c, hz], [-hx + c, hz], [-hx + c, hz - d], [-hx, hz - d], [-hx, -hz + d], [-hx + c, -hz + d]] as P[]).map(([x, z]) => [x + cx, z + cz] as const);
export const chamfered = (hx: number, hz: number, c: number, cx = 0, cz = 0, d = c): P[] =>
  ([[-hx + c, -hz], [hx - c, -hz], [hx, -hz + d], [hx, hz - d], [hx - c, hz], [-hx + c, hz], [-hx, hz - d], [-hx, -hz + d]] as P[]).map(([x, z]) => [x + cx, z + cz] as const);
export const ngon = (n: number, rx: number, rz = rx, cx = 0, cz = 0, turn = 0): P[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + turn;
    return [cx + Math.cos(a) * rx, cz + Math.sin(a) * rz] as const;
  });
export const scaled = (p: readonly P[], kx: number, kz = kx, cx = 0, cz = 0): P[] => p.map(([x, z]) => [cx + (x - cx) * kx, cz + (z - cz) * kz] as const);
/** Every side moved inwards by d. */
export function inset(p: readonly P[], d: number): P[] {
  const n = p.length;
  return p.map((q, i) => {
    const a = p[(i + n - 1) % n], b = p[(i + 1) % n];
    const u = [q[0] - a[0], q[1] - a[1]], v = [b[0] - q[0], b[1] - q[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
    if (lu < 1e-3 || lv < 1e-3) return q;
    const nu = [-u[1] / lu, u[0] / lu], nv = [-v[1] / lv, v[0] / lv], k = 1 + nu[0] * nv[0] + nu[1] * nv[1];
    return k < 0.05 ? q : ([q[0] + ((nu[0] + nv[0]) * d) / k, q[1] + ((nu[1] + nv[1]) * d) / k] as const);
  });
}

export interface TierOptions {
  /** Skin of the top (default: gravel roof); null: open. */
  roof?: S | null;
  /** Height of the parapet round the roof (m), 0 for none. */
  parapet?: number;
  /** Plan at the top, when it isn't the one at the foot. */
  to?: readonly P[];
  /** Add a box to collide with (default true). */
  solid?: boolean;
  /** Storeys are counted from here (default: the ground). */
  from?: number;
  /** Skin per side, when not all the same (null: no wall there). */
  sides?: (i: number) => S | null;
}
export interface Hole {
  /** Centre along the wall, half-width, sill, springing, rise of the head (0: flat). */
  c: number;
  w: number;
  sill: number;
  spring: number;
  rise: number;
  /** Gothic. */
  point?: boolean;
}

export class Forge {
  private p: number[] = [];
  private n: number[] = [];
  private t: number[] = [];
  private s: number[] = [];
  private index: number[][] = [[], [], [], [], []];
  readonly solids: SolidBox[] = [];
  layer: Layer = Layer.Body;
  /** 0..1: how much sky this piece sees; and how high the buildings round it stand (m), which darkens its foot. */
  sky = 1;
  canyon = 40;
  seed = 0.5;
  private o: V3 = [0, 0, 0];
  private ca = 1;
  private sa = 0;
  private turn = 0;

  /** The frame everything after is given in: turned `angle` about +y, like `SolidBox`. */
  at(x: number, y: number, z: number, angle = 0): this {
    this.o = [x, y, z];
    this.turn = angle;
    this.ca = Math.cos(angle);
    this.sa = Math.sin(angle);
    return this;
  }
  on(layer: Layer, f: () => void) {
    const had = this.layer;
    this.layer = layer;
    f();
    this.layer = had;
  }
  world(v: V3): V3 {
    const { o, ca, sa } = this;
    return [o[0] + v[0] * ca + v[2] * sa, o[1] + v[1], o[2] - v[0] * sa + v[2] * ca];
  }
  put(v: V3, n: V3, u: number, w: number, skin: S, sky = this.sky, seed = this.seed): number {
    const { ca, sa } = this, q = this.world(v);
    this.p.push(q[0], q[1], q[2]);
    this.n.push(n[0] * ca + n[2] * sa, n[1], -n[0] * sa + n[2] * ca, 0);
    this.t.push(u, w);
    this.s.push(skin, sky * 255, seed * 255, this.canyon);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.index[this.layer].push(a, b, c);
  }

  /**
   * A flat facet; `out` says which side is outside. Bays are fitted to `width` (default: what the facet spans) round `mid`.
   * Upright faces: u to the right, v up. Flat ones: x and z.
   */
  facet(v: readonly V3[], skin: S, out: V3, o: { width?: number; mid?: V3; from?: number } = {}) {
    let n: V3 = [0, 0, 0];
    for (let i = 1; i + 1 < v.length; i++) n = add(n, cross(sub(v[i], v[0]), sub(v[i + 1], v[0])));
    n = norm(n);
    let pts = v;
    if (dot(n, out) < 0) (n = mul(n, -1)), (pts = [...v].reverse());
    const k = SKINS[skin], flat = Math.abs(n[1]) > 0.92;
    let id: number[];
    if (flat) id = pts.map((q) => this.put(q, n, q[0] / k.bay, q[2] / k.floor, skin));
    else {
      const t = norm([n[2], 0, -n[0]]), a = pts.map((q) => dot(q, t)), lo = Math.min(...a), hi = Math.max(...a);
      const w = o.width ?? hi - lo, m = o.mid ? dot(o.mid, t) : (lo + hi) / 2, bays = Math.max(1, Math.round(w / k.bay)), from = o.from ?? 0;
      id = pts.map((q, i) => this.put(q, n, bays / 2 + ((a[i] - m) / w) * bays, (q[1] - from) / k.floor, skin));
    }
    for (let i = 1; i + 1 < id.length; i++) this.tri(id[0], id[i], id[i + 1]);
  }
  /** A flat top on any plan, convex or not: fanned from inside by ears. */
  flat(plan: readonly P[], y: number, skin: S, up = 1) {
    const k = SKINS[skin], id = plan.map(([x, z]) => this.put([x, y, z], [0, up, 0], x / k.bay, z / k.floor, skin));
    let left = id.map((_, i) => i);
    const area = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let guard = 0; left.length > 2 && guard < 400; guard++) {
      const n = left.length;
      let cut = -1;
      for (let i = 0; i < n && cut < 0; i++) {
        const a = plan[left[(i + n - 1) % n]], b = plan[left[i]], c = plan[left[(i + 1) % n]];
        if (area(a, b, c) <= 1e-9) continue;
        if (left.every((q, j) => j === i || j === (i + 1) % n || j === (i + n - 1) % n || !(area(a, b, plan[q]) >= 0 && area(b, c, plan[q]) >= 0 && area(c, a, plan[q]) >= 0))) cut = i;
      }
      if (cut < 0) cut = 0;
      const a = id[left[(cut + n - 1) % n]], b = id[left[cut]], c = id[left[(cut + 1) % n]];
      if (up > 0) this.tri(a, c, b);
      else this.tri(a, b, c);
      left = left.filter((_, i) => i !== cut);
    }
  }

  /** An upright solid on a plan, straight or tapering, with a roof and its parapet. */
  tier(plan: readonly P[], y0: number, y1: number, skin: S, o: TierOptions = {}) {
    const n = plan.length, top = o.to ?? plan, parapet = o.parapet ?? 1.1, foot = y0 === 0 ? -3 : y0; // the ground isn't level
    for (let i = 0; i < n; i++) {
      const s = o.sides ? o.sides(i) : skin, a = plan[i], b = plan[(i + 1) % n], c = top[(i + 1) % n], d = top[i];
      if (s === null) continue;
      const w = Math.hypot(b[0] - a[0], b[1] - a[1]), wt = Math.hypot(c[0] - d[0], c[1] - d[1]), out: V3 = w > 0.01 ? [b[1] - a[1], 0, a[0] - b[0]] : [c[1] - d[1], 0, d[0] - c[0]];
      if (w < 0.01 && wt < 0.01) continue;
      const q: V3[] = [[a[0], foot, a[1]], [b[0], foot, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]];
      this.facet(w < 0.01 ? q.slice(1) : wt < 0.01 ? q.slice(0, 3) : q, s, out, { width: Math.max(w, wt), from: o.from });
    }
    const roof = o.roof === undefined ? S.roof : o.roof;
    if (roof !== null) {
      const drop = parapet > 0 ? y1 - parapet : y1, rim = parapet > 0 ? inset(top, 0.45) : top;
      this.flat(rim, drop, roof);
      if (parapet > 0) {
        const sk = (o.sides ? o.sides(0) : skin) ?? skin, cope = SKINS[sk].plain ?? S.coping;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n, a = rim[i], b = rim[j], c = top[i], d = top[j];
          this.facet([[c[0], y1, c[1]], [d[0], y1, d[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], cope, [0, 1, 0]);
          this.facet([[a[0], drop, a[1]], [b[0], drop, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], cope, [a[1] - b[1], 0, b[0] - a[0]]);
        }
      }
    }
    if (o.solid !== false) this.solidPlan(plan, top, y0, y1);
  }
  private solidPlan(plan: readonly P[], top: readonly P[], y0: number, y1: number) {
    const cuts = plan !== top ? Math.max(1, Math.min(8, Math.round((y1 - y0) / 14))) : 1;
    for (let k = 0; k < cuts; k++) {
      const t = (k + 0.5) / cuts;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      plan.forEach((p, i) => {
        const x = lerp(p[0], top[i][0], t), z = lerp(p[1], top[i][1], t);
        (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (z0 = Math.min(z0, z)), (z1 = Math.max(z1, z));
      });
      this.solid((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, y0 + ((y1 - y0) * k) / cuts, y0 + ((y1 - y0) * (k + 1)) / cuts);
    }
  }
  solid(x: number, z: number, hx: number, hz: number, y0: number, y1: number, angle = 0) {
    const w = this.world([x, 0, z]);
    this.solids.push({ x: w[0], z: w[2], hx, hz, angle: this.turn + angle, y0: this.o[1] + y0, y1: this.o[1] + y1 });
  }

  /** A box without fuss: centre, half-sizes, bottom and top. */
  box(x: number, z: number, hx: number, hz: number, y0: number, y1: number, skin: S, solid = false, top: S = SKINS[skin].plain ?? skin) {
    this.tier(rect(hx, hz, x, z), y0, y1, skin, { parapet: 0, roof: top, solid });
    if (y0 > 0.5) this.flat(rect(hx, hz, x, z), y0, top, -1);
  }
  /** Any convex solid between two rings of as many points. */
  hexa(b: readonly V3[], t: readonly V3[], skin: S, caps = true) {
    const mean = (q: readonly V3[]) => mul(q.reduce((s, v) => add(s, v), [0, 0, 0] as V3), 1 / q.length), c = mean([...b, ...t]);
    const face = (q: V3[]) => this.facet(q, skin, sub(mean(q), c));
    b.forEach((_, i) => face([b[i], b[(i + 1) % b.length], t[(i + 1) % b.length], t[i]]));
    if (caps) face([...t]), face([...b]);
  }
  /** A straight member with a w (level) × h (upright) section. Steel skins read u as metres across, v as metres along. */
  beam(a: V3, b: V3, w: number, h: number, skin: S, caps = false) {
    const d = norm(sub(b, a)), len = Math.hypot(...sub(b, a)), side: V3 = Math.abs(d[1]) > 0.98 ? [1, 0, 0] : norm(cross([0, 1, 0], d)), up = cross(d, side);
    const at = (e: V3, s: number, u: number) => add(e, add(mul(side, (s * w) / 2), mul(up, (u * h) / 2)));
    const canyon = this.canyon, laced = SKINS[skin].kind === Kind.Laced;
    for (const [n, x0, y0, x1, y1, across] of [[mul(side, -1), -1, -1, -1, 1, h], [up, -1, 1, 1, 1, w], [side, 1, 1, 1, -1, h], [mul(up, -1), 1, -1, -1, -1, w]] as [V3, number, number, number, number, number][]) {
      if (laced) this.canyon = across * 5; // the lacing shader wants half the width of its face, in decimetres
      const id = [this.put(at(a, x0, y0), n, -across / 2, 0, skin), this.put(at(a, x1, y1), n, across / 2, 0, skin), this.put(at(b, x1, y1), n, across / 2, len, skin), this.put(at(b, x0, y0), n, -across / 2, len, skin)];
      const f = dot(cross(sub(at(a, x1, y1), at(a, x0, y0)), d), n) > 0;
      if (f) this.tri(id[0], id[1], id[2]), this.tri(id[0], id[2], id[3]);
      else this.tri(id[0], id[2], id[1]), this.tri(id[0], id[3], id[2]);
    }
    this.canyon = canyon;
    if (caps) for (const [e, n] of [[a, mul(d, -1)], [b, d]] as [V3, V3][]) this.facet([at(e, -1, -1), at(e, 1, -1), at(e, 1, 1), at(e, -1, 1)], skin, n);
  }
  /** Turned round an upright axis: (radius, height) from the bottom up, smooth unless `crease`. `arc`: part of a turn. */
  lathe(cx: number, cz: number, profile: readonly P[], sides: number, skin: S, o: { crease?: boolean; kx?: number; kz?: number; arc?: [number, number]; bays?: number } = {}) {
    const k = SKINS[skin], [a0, a1] = o.arc ?? [0, Math.PI * 2], kx = o.kx ?? 1, kz = o.kz ?? 1;
    const wide = Math.max(...profile.map((q) => q[0])), bays = o.bays ?? Math.max(1, Math.round((wide * Math.max(kx, kz) * (a1 - a0)) / k.bay));
    const ring = (r: number, y: number, slope: P) =>
      Array.from({ length: sides + 1 }, (_, i) => {
        const a = a0 + ((a1 - a0) * i) / sides, c = Math.cos(a), s = Math.sin(a);
        return this.put([cx + c * r * kx, y, cz + s * r * kz], norm([(c * slope[0]) / kx, slope[1], (s * slope[0]) / kz]), bays * (1 - i / sides), y / k.floor, skin);
      });
    const slopes = profile.slice(1).map((q, i): P => {
      const dr = q[0] - profile[i][0], dy = q[1] - profile[i][1], l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    });
    let prev: number[] | null = null;
    for (let j = 0; j + 1 < profile.length; j++) {
      const s = slopes[j], next = slopes[j + 1], hi: P = o.crease || !next ? s : [s[0] + next[0], s[1] + next[1]];
      const a: number[] = o.crease || !prev ? ring(profile[j][0], profile[j][1], s) : prev, b = ring(profile[j + 1][0], profile[j + 1][1], hi);
      for (let i = 0; i < sides; i++) this.tri(a[i], b[i], b[i + 1]), this.tri(a[i], b[i + 1], a[i + 1]);
      prev = b;
    }
  }
  /** Round shaft with a flat top. */
  drum(cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, skin: S, sides = 20, cap: S | null = SKINS[skin].plain ?? skin) {
    this.lathe(cx, cz, [[r0, y0], [r1, y1]], sides, skin);
    if (cap !== null) this.flat(ngon(sides, r1, r1, cx, cz), y1, cap);
  }
  ball(cx: number, cy: number, cz: number, r: number, skin: S, sides = 12, ky = 1) {
    const m = Math.max(4, Math.round(sides * 0.6));
    this.lathe(cx, cz, Array.from({ length: m + 1 }, (_, i) => [Math.max(0.001, r * Math.sin((i / m) * Math.PI)), cy - r * ky * Math.cos((i / m) * Math.PI)] as const), sides, skin);
  }
  /** A smooth sheet: `f(u, v)` over 0..1 × 0..1, facing cross(∂u, ∂v). `uv` gives its facade coordinates. */
  sheet(nu: number, nv: number, f: (u: number, v: number) => V3, skin: S, uv?: (u: number, v: number) => P, sky?: (u: number, v: number) => number) {
    const id: number[] = [], e = 1e-3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / nv, u0 = Math.max(0, u - e), u1 = Math.min(1, u + e), v0 = Math.max(0, v - e), v1 = Math.min(1, v + e);
        const n = norm(cross(sub(f(u1, v), f(u0, v)), sub(f(u, v1), f(u, v0)))), [a, b] = uv ? uv(u, v) : [u, v];
        id.push(this.put(f(u, v), n, a, b, skin, sky ? sky(u, v) : this.sky));
      }
    const w = nu + 1;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * w + i;
        this.tri(id[a], id[a + 1], id[a + w + 1]), this.tri(id[a], id[a + w + 1], id[a + w]);
      }
  }
  /** A bent round bar. */
  tube(path: readonly V3[], r: number | ((t: number) => number), sides: number, skin: S, squash = 1) {
    const n = path.length, k = SKINS[skin], R = typeof r === "number" ? () => r : r;
    let up: V3 = [0, 1, 0], prev: number[] | null = null, len = 0;
    for (let i = 0; i < n; i++) {
      const d = norm(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]));
      if (Math.abs(dot(up, d)) > 0.95) up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const x = norm(cross(up, d)), y = cross(d, x);
      up = y;
      if (i) len += Math.hypot(...sub(path[i], path[i - 1]));
      const rr = R(i / (n - 1));
      const ring: number[] = Array.from({ length: sides + 1 }, (_, j) => {
        const a = (j / sides) * Math.PI * 2, m = add(mul(x, Math.cos(a)), mul(y, Math.sin(a) * squash));
        return this.put(add(path[i], mul(m, rr)), norm(add(mul(x, Math.cos(a)), mul(y, Math.sin(a) / squash))), ((j / sides) * Math.PI * 2 * rr) / k.bay, len / k.floor, skin);
      });
      if (prev) for (let j = 0; j < sides; j++) this.tri(prev[j], prev[j + 1], ring[j + 1]), this.tri(prev[j], ring[j + 1], ring[j]);
      prev = ring;
    }
  }
  /** A wall with real openings through it, standing on the line from a to b (in plan), `depth` thick about it. Its outside is to the left going a → b (north, going east). */
  pierced(a: P, b: P, depth: number, y0: number, y1: number, skin: S, holes: readonly Hole[], o: { reveal?: S; top?: S | null; cuts?: number; ends?: boolean } = {}) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len, k = SKINS[skin], bays = Math.max(1, Math.round(len / k.bay)), reveal = o.reveal ?? k.plain ?? skin;
    const out: V3 = [dz, 0, -dx];
    const at = (s: number, y: number, side: number): V3 => [a[0] + dx * s + out[0] * side * depth * 0.5, y, a[1] + dz * s + out[2] * side * depth * 0.5];
    const face = (s0: number, s1: number, lo0: number, lo1: number, hi: number) => {
      if (s1 - s0 < 1e-4) return;
      for (const side of [1, -1]) {
        const n = mul(out, side), q: [number, number][] = [[s0, lo0], [s1, lo1], [s1, hi], [s0, hi]];
        const id = q.map(([s, y]) => this.put(at(s, y, side), n, side > 0 ? bays * (1 - s / len) : bays * (s / len), y / k.floor, skin));
        if (side > 0) this.tri(id[0], id[2], id[1]), this.tri(id[0], id[3], id[2]);
        else this.tri(id[0], id[1], id[2]), this.tri(id[0], id[2], id[3]);
      }
    };
    const cuts = o.cuts ?? 14;
    let s = 0;
    for (const h of [...holes].sort((p, q) => p.c - q.c)) {
      face(s, h.c - h.w, y0, y0, y1);
      const edge = h.rise > 0 ? Array.from({ length: cuts + 1 }, (_, i) => -Math.cos((i / cuts) * Math.PI) * h.w) : [-h.w, h.w];
      for (let i = 0; i + 1 < edge.length; i++) {
        const x0 = edge[i], x1 = edge[i + 1], h0 = archHead(h, x0), h1 = archHead(h, x1);
        face(h.c + x0, h.c + x1, h0, h1, y1);
        this.facet([at(h.c + x0, h0, 1), at(h.c + x1, h1, 1), at(h.c + x1, h1, -1), at(h.c + x0, h0, -1)], reveal, add(mul([dx, 0, dz], -(x0 + x1)), [0, h.spring - (h0 + h1) / 2 - 0.01, 0]));
      }
      if (h.sill > y0 + 0.01) {
        face(h.c - h.w, h.c + h.w, y0, y0, h.sill);
        this.facet([at(h.c - h.w, h.sill, 1), at(h.c + h.w, h.sill, 1), at(h.c + h.w, h.sill, -1), at(h.c - h.w, h.sill, -1)], reveal, [0, 1, 0]);
      }
      for (const e of [-1, 1]) this.facet([at(h.c + e * h.w, h.sill, 1), at(h.c + e * h.w, h.sill, -1), at(h.c + e * h.w, h.spring, -1), at(h.c + e * h.w, h.spring, 1)], reveal, [-dx * e, 0, -dz * e]);
      s = h.c + h.w;
    }
    face(s, len, y0, y0, y1);
    if (o.top !== null) this.facet([at(0, y1, 1), at(len, y1, 1), at(len, y1, -1), at(0, y1, -1)], o.top ?? reveal, [0, 1, 0]);
    if (o.ends !== false) for (const [x, e] of [[0, -1], [len, 1]]) this.facet([at(x, y0, 1), at(x, y0, -1), at(x, y1, -1), at(x, y1, 1)], reveal, [dx * e, 0, dz * e]);
  }

  get empty() {
    return this.p.length === 0;
  }
  /** The mesh as plain arrays (this runs in a worker), and how many indices each level of detail takes. */
  pack(): Packed {
    const [far, body, open, mid, near] = this.index, n = this.p.length / 3, index = new Uint32Array(this.index.reduce((s, l) => s + l.length, 0));
    let k = 0;
    for (const l of this.index) {
      for (let i = 0; i < l.length; i++) index[k + i] = l[i];
      k += l.length;
    }
    const skin = new Uint8Array(n * 4), normal = new Int16Array(n * 4);
    for (let i = 0; i < n * 4; i++) (skin[i] = Math.max(0, Math.min(255, Math.round(this.s[i])))), (normal[i] = Math.round(Math.max(-1, Math.min(1, this.n[i])) * 32767));
    const b0 = far.length, b1 = b0 + body.length + open.length;
    return {
      position: new Float32Array(this.p), normal, at: new Float32Array(this.t), skin, index,
      // From far off: stand-ins and body. Nearer: the body without them, then with each finer layer.
      ranges: [[0, b1], [b0, b1 - b0 + mid.length], [b0, b1 - b0 + mid.length + near.length]],
      casts: [b0, body.length],
    };
  }
}
/** Height of an opening's head at x from its middle. Round heads are ellipses, pointed ones two arcs struck beyond the middle. */
export function archHead(h: Pick<Hole, "w" | "spring" | "rise" | "point">, x: number): number {
  const t = Math.min(1, Math.abs(x) / h.w);
  if (h.rise <= 0) return h.spring;
  if (!h.point) return h.spring + h.rise * Math.sqrt(Math.max(0, 1 - t * t));
  const R = (h.w * h.w + h.rise * h.rise) / (2 * h.w), q = t * h.w + R - h.w;
  return h.spring + Math.sqrt(Math.max(0, R * R - q * q));
}
export interface Packed {
  position: Float32Array;
  normal: Int16Array;
  at: Float32Array;
  skin: Uint8Array;
  index: Uint32Array;
  /** Index start and count: far, mid, near. */
  ranges: [number, number][];
  casts: [number, number];
}
