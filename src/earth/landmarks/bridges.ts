import { bridgeDeck, BRIDGES, type Bridge } from "../layout";
import { Layer, lerp, ngon, rect, type Hole, type V3 } from "./forge";
import type { Builder, Kit } from "./kit";
import { Kind, S, SKINS } from "./skins";

/**
 * The great bridges. The city draws the road surface itself, at `bridgeDeck`; everything under, beside and over it is here.
 * Local frame: x along the road from a to b, y above the sea, z to the right of it. Nothing solid stands on the road.
 */
class Span {
  readonly len: number;
  readonly half: number;
  /** Towers' x. */
  readonly t: readonly [number, number];
  private ga: number;
  private gb: number;
  private heights: number[] = [];
  readonly step: number;

  constructor(
    readonly k: Kit,
    readonly b: Bridge,
  ) {
    const dx = b.b.x - b.a.x, dz = b.b.z - b.a.z;
    this.len = Math.hypot(dx, dz);
    this.half = b.half;
    this.t = [b.at[0] * this.len, b.at[1] * this.len];
    k.at(b.a.x, 0, b.a.z, Math.atan2(-dz, dx));
    this.ga = Math.max(k.ground(b.a.x, b.a.z), 0) || 4;
    this.gb = Math.max(k.ground(b.b.x, b.b.z), 0) || 4;
    // The city lays its road in straight lengths of about ten metres: follow the same ones.
    const n = Math.round(this.len / 10);
    this.step = this.len / n;
    for (let i = 0; i <= n; i++) {
      const y = bridgeDeck(b, i / n, this.ga, this.gb);
      this.heights.push(Math.min(i, n - i) * this.step < 160 ? Math.max(y, this.ground(i * this.step) + 0.2) : y);
    }
  }
  ground(x: number, z = 0) {
    const w = this.k.f.world([x, 0, z]);
    return this.k.ground(w[0], w[2]);
  }
  /** Height of the road. */
  deck(x: number) {
    const u = Math.max(0, Math.min(this.heights.length - 1.001, x / this.step)), i = Math.floor(u);
    return lerp(this.heights[i], this.heights[i + 1], u - i);
  }
  /** Every place along [x0, x1] where the road bends, and the two ends. */
  joints(x0: number, x1: number) {
    const out = [x0];
    for (let i = Math.ceil(x0 / this.step + 0.01); i * this.step < x1 - 0.1; i++) out.push(i * this.step);
    return [...out, x1];
  }
  /** Where the road is `up` metres above the ground, from either end. */
  lifts(up: number): [number, number] {
    let a = 0, b = this.len;
    while (a < this.len / 2 && this.deck(a) - this.ground(a) < up) a += 4;
    while (b > this.len / 2 && this.deck(b) - this.ground(b) < up) b -= 4;
    return [a, b];
  }

  bar(a: V3, b: V3, w: number, h: number, skin: S) {
    (SKINS[skin].kind === Kind.Laced ? this.k.lace : this.k.f).beam(a, b, w, h, skin);
  }
  on(layer: Layer, f: () => void) {
    this.k.f.on(layer, () => this.k.lace.on(layer, f));
  }

  /** Slab, kerb and railing on both sides, and the cross girders below. `edge`: how far the slab goes beyond the road. */
  slab(x0: number, x1: number, skin: S, o: { edge?: number; deep?: number; cross?: number; rail?: S; solid?: boolean } = {}) {
    const { k, half } = this, { f } = k, edge = o.edge ?? 1.2, W = half + edge, deep = o.deep ?? 0.7, xs = this.joints(x0, x1), had = f.sky;
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = xs[i], b = xs[i + 1], ya = this.deck(a), yb = this.deck(b);
      f.sky = 0.55;
      f.facet([[a, ya - deep, -W], [b, yb - deep, -W], [b, yb - deep, W], [a, ya - deep, W]], S.concrete, [0, -1, 0]);
      f.sky = had;
      for (const q of [-1, 1]) {
        // Fascia, walkway edge, and a barrier a car can lean on.
        f.facet([[a, ya - deep, q * W], [b, yb - deep, q * W], [b, yb + 0.25, q * W], [a, ya + 0.25, q * W]], skin, [0, 0, q]);
        f.facet([[a, ya + 0.25, q * W], [b, yb + 0.25, q * W], [b, yb + 0.25, q * (half + 0.45)], [a, ya + 0.25, q * (half + 0.45)]], S.concrete, [0, 1, 0]);
        for (const [z, side] of [[half + 0.05, -1], [half + 0.45, 1]]) f.facet([[a, ya - 0.1, q * z], [b, yb - 0.1, q * z], [b, yb + 0.85, q * (half + 0.25 + side * 0.1)], [a, ya + 0.85, q * (half + 0.25 + side * 0.1)]], S.concrete, [0, 0.1, q * side]);
        f.facet([[a, ya + 0.85, q * (half + 0.15)], [b, yb + 0.85, q * (half + 0.15)], [b, yb + 0.85, q * (half + 0.35)], [a, ya + 0.85, q * (half + 0.35)]], S.concrete, [0, 1, 0]);
        if (o.solid !== false) f.solid((a + b) / 2, q * (half + 0.3), (b - a) / 2 + 0.05, 0.3, Math.min(ya, yb) - deep, Math.max(ya, yb) + 1);
        for (const h of [0.55, 0.95, 1.35]) k.wires.line([a, ya + 0.25 + h, q * (W - 0.1)], [b, yb + 0.25 + h, q * (W - 0.1)], 0.028, o.rail ?? skin);
      }
    }
    const gap = o.cross ?? 6;
    this.on(Layer.Mid, () => {
      for (let x = x0 + gap / 2; x < x1; x += gap) this.bar([x, this.deck(x) - deep - 0.45, -W], [x, this.deck(x) - deep - 0.45, W], 0.4, 0.9, skin);
      for (const z of [-0.62, -0.2, 0.2, 0.62]) for (let i = 0; i + 1 < xs.length; i++) this.bar([xs[i], this.deck(xs[i]) - deep - 0.25, z * W], [xs[i + 1], this.deck(xs[i + 1]) - deep - 0.25, z * W], 0.3, 0.5, skin);
    });
  }

  /** A truss with parallel chords in the plane z, from `y0` to `y1` metres above the road. */
  truss(x0: number, x1: number, z: number, y0: number, y1: number, panel: number, skin: S, lace: S, o: { chord?: number; web?: number; crossed?: boolean } = {}) {
    const n = Math.max(1, Math.round((x1 - x0) / panel)), c = o.chord ?? 0.6, w = o.web ?? 0.35, X = (i: number) => lerp(x0, x1, i / n), P = (i: number, y: number): V3 => [X(i), this.deck(X(i)) + y, z];
    // Far away the whole truss is one strip of lattice.
    this.on(Layer.Far, () => {
      const q = this.k.lace, h = (y1 - y0) / 2, had = q.canyon;
      q.canyon = h * 10;
      for (const side of [-1, 1]) {
        const id = Array.from({ length: n + 1 }, (_, i) => [q.put(P(i, y0), [0, 0, side], -h, X(i), lace), q.put(P(i, y1), [0, 0, side], h, X(i), lace)]);
        for (let i = 0; i < n; i++) {
          const [a, b, d, e] = [id[i][0], id[i + 1][0], id[i + 1][1], id[i][1]];
          if (side > 0) q.tri(a, b, d), q.tri(a, d, e);
          else q.tri(a, d, b), q.tri(a, e, d);
        }
      }
      q.canyon = had;
    });
    this.on(Layer.Mid, () => {
      for (let i = 0; i < n; i++) {
        this.bar(P(i, y0), P(i + 1, y0), c, c, skin), this.bar(P(i, y1), P(i + 1, y1), c, c, skin);
        this.bar(P(i, i % 2 ? y1 : y0), P(i + 1, i % 2 ? y0 : y1), w, w, skin);
        if (o.crossed) this.bar(P(i, i % 2 ? y0 : y1), P(i + 1, i % 2 ? y1 : y0), w, w, skin);
      }
      for (let i = 0; i <= n; i++) this.bar(P(i, y0), P(i, y1), w, w, skin);
    });
    for (let i = 0; i < n; i += 2) {
      const a = X(i), b = X(Math.min(n, i + 2)), ya = this.deck(a), yb = this.deck(b);
      this.k.f.solid((a + b) / 2, z, (b - a) / 2, c / 2, Math.min(ya, yb) + y0, Math.max(ya, yb) + y1);
    }
  }

  /** Cable height between the towers (a parabola down to `low` over the middle of the road) and out to its anchorages. One that hangs over the lanes (`low` > 5) stays above the traffic to its very end. */
  cable(x: number, top: number, low: number, ends: [number, number]) {
    const [p, q] = this.t, mid = (p + q) / 2, sagTo = this.deck(mid) + low;
    if (x >= p && x <= q) return sagTo + (top - sagTo) * ((x - mid) / ((q - p) / 2)) ** 2;
    const [e, s] = x < p ? [ends[0], p] : [ends[1], q], u = Math.max(0, (x - e) / (s - e)), foot = this.deck(e) + Math.max(0.5, low > 5 ? low : 0);
    // Side spans hang too, more tautly.
    return lerp(foot, top, u) - 0.12 * (top - foot) * 4 * u * (1 - u) * 0.6;
  }
  suspend(zs: readonly number[], r: number, top: number, low: number, ends: [number, number], gap: number, o: { rope?: number; sides?: boolean; at?: number; skin?: S } = {}) {
    const { k } = this, y = (x: number) => this.cable(x, top, low, ends);
    for (const z of zs) {
      const line = (a: number, b: number, n: number) => k.wires.path(Array.from({ length: n + 1 }, (_, i): V3 => { const x = lerp(a, b, i / n); return [x, y(x), z]; }), r, o.skin ?? S.cable);
      line(ends[0], this.t[0], 12), line(this.t[0], this.t[1], 40), line(this.t[1], ends[1], 12);
      const hang = (a: number, b: number) => {
        const n = Math.round((b - a) / gap);
        for (let i = 1; i < n; i++) {
          const x = lerp(a, b, i / n), foot = this.deck(x) + (o.at ?? 0);
          if (y(x) - foot < 0.6) continue;
          for (const d of r > 0.3 ? [-0.18, 0.18] : [0]) k.wires.line([x + d, y(x), z], [x + d, foot, z], o.rope ?? 0.035, S.rope);
        }
      };
      hang(this.t[0], this.t[1]);
      if (o.sides !== false) hang(ends[0], this.t[0]), hang(this.t[1], ends[1]);
    }
  }
  /** Lamp posts along both kerbs, leaning over the road. */
  lamps(x0: number, x1: number, gap: number, z: number, h: number, skin: S) {
    const n = Math.max(1, Math.round((x1 - x0) / gap));
    for (let i = 0; i <= n; i++) for (const q of [-1, 1]) {
      const x = lerp(x0, x1, i / n), y = this.deck(x);
      this.k.wires.path([[x, y + 0.2, q * z], [x, y + h - 0.6, q * z], [x, y + h, q * (z - 0.6)], [x, y + h + 0.1, q * (z - 1.8)]], 0.07, skin);
      this.on(Layer.Near, () => this.k.f.box(x, q * (z - 2), 0.18, 0.42, y + h - 0.02, y + h + 0.14, S.white));
      this.k.lamp(x, y + h - 0.1, q * (z - 2), 0.8, 1.5);
    }
  }
  /** Is this stretch of ground free of streets (and dry)? */
  free(x: number, r: number) {
    return this.k.free(this.k.f.world([x, 0, 0]), this.half + 4, r);
  }
  /** Places for the piers of an approach: about `want` apart, moved off the streets. */
  piers(x0: number, x1: number, want: number, r: number) {
    const out = [x0], dir = Math.sign(x1 - x0);
    for (let x = x0; ; ) {
      let next = x + dir * want;
      for (let i = 0; i < 40 && !this.free(next, r); i++) next += dir * 1.5;
      if ((next - x1) * dir > -want * 0.45) break;
      out.push(next);
      x = next;
    }
    return [...out, x1];
  }
  /** A masonry approach: arches from pier to pier under the road, wide ones over the streets. */
  arcade(x0: number, x1: number, want: number, stone: S, soffit: S, o: { point?: boolean; edge?: number } = {}) {
    const { k: { f } } = this, W = this.half + (o.edge ?? 1.2) + 0.2, ps = this.piers(x0, x1, want, 1.6), base = Math.min(...ps.map((x) => this.ground(x))) - 1;
    for (let i = 0; i + 1 < ps.length; i++) {
      const [a, b] = ps[i] < ps[i + 1] ? [ps[i], ps[i + 1]] : [ps[i + 1], ps[i]], top = Math.min(this.deck(a), this.deck(b)) - 0.9, g = Math.min(this.ground(a), this.ground(b)), w = (b - a) / 2 - 1.15, h = top - g;
      const rise = Math.min(w, h * 0.42), hole: Hole = { c: (b - a) / 2, w, sill: base, spring: Math.max(g + 0.6, top - 1 - rise), rise, point: o.point && rise >= w };
      const open = h > 3.2 && w > 1.2;
      for (const q of [-1, 1]) {
        // Both outer walls; the vault between them is the soffit of one deep opening.
        if (open) f.pierced(q < 0 ? [a, -W] : [b, W], q < 0 ? [b, -W] : [a, W], 1.4, base, top, stone, [hole], { ends: false, top: null, cuts: 10 });
        else f.facet([[a, base, q * (W + 0.7)], [b, base, q * (W + 0.7)], [b, top, q * (W + 0.7)], [a, top, q * (W + 0.7)]], stone, [0, 0, q]);
        // The strip between this level course and the sloping road, and a string course.
        f.facet([[a, top, q * (W + 0.7)], [b, top, q * (W + 0.7)], [b, this.deck(b) - 0.6, q * (W + 0.7)], [a, this.deck(a) - 0.6, q * (W + 0.7)]], stone, [0, 0, q]);
      }
      if (open) {
        const N = 10, had = f.sky, y = (x: number) => hole.spring + hole.rise * Math.sqrt(Math.max(0, 1 - (x / w) ** 2));
        f.sky = 0.45;
        for (let j = 0; j < N; j++) {
          const u = -Math.cos((j / N) * Math.PI) * w, v = -Math.cos(((j + 1) / N) * Math.PI) * w, m = (a + b) / 2;
          f.facet([[m + u, y(u), -W], [m + v, y(v), -W], [m + v, y(v), W], [m + u, y(u), W]], soffit, [-(u + v), hole.spring - y((u + v) / 2) - 0.01, 0]);
        }
        for (const e of [-1, 1]) { const x = (a + b) / 2 + e * w; f.facet([[x, base, -W], [x, base, W], [x, hole.spring, W], [x, hole.spring, -W]], stone, [-e, 0, 0]); }
        f.sky = had;
        f.solid(a, 0, 1.15, W + 0.7, base, top), f.solid(b, 0, 1.15, W + 0.7, base, top);
        f.solid((a + b) / 2, 0, w, W + 0.7, hole.spring + rise * 0.86, top);
      } else f.solid((a + b) / 2, 0, (b - a) / 2, W + 0.7, base, top);
    }
  }
  /** A steel viaduct: bents of two columns and an arched cross beam, deep girders between. */
  viaduct(x0: number, x1: number, want: number, skin: S, o: { foot?: S; girder?: number } = {}) {
    const ps = this.piers(x0, x1, want, 2.2), W = this.half + 0.4, G = o.girder ?? 2.2, { f } = this.k;
    ps.forEach((x, i) => {
      const y = this.deck(x) - 0.8, g = this.ground(x);
      if (i + 1 < ps.length) {
        const x2 = ps[i + 1], y2 = this.deck(x2) - 0.8;
        for (const q of [-1, -0.34, 0.34, 1]) this.on(Layer.Open, () => this.bar([x, y - G / 2, q * W], [x2, y2 - G / 2, q * W], 0.5, G, skin));
      }
      if (y - g < 3.5) return;
      for (const q of [-1, 1]) {
        this.on(Layer.Body, () => this.bar([x, g - 1, q * W * 0.86], [x, y - G, q * W * 0.86], 1.3, 1.3, skin));
        f.box(x, q * W * 0.86, 1.3, 1.3, Math.min(0, g) - 2, g + 1, o.foot ?? S.granite);
        f.solid(x, q * W * 0.86, 0.7, 0.7, g - 1, y - G);
      }
      this.on(Layer.Open, () => this.bar([x, y - G - 0.6, -W], [x, y - G - 0.6, W], 0.8, 1.4, skin));
      if (y - g > 10) this.on(Layer.Mid, () => { for (const q of [-1, 1]) this.bar([x, g + 1.5, -q * W * 0.86], [x, y - G - 1, q * W * 0.86], 0.45, 0.45, skin); });
    });
  }
  /** A stone or concrete block that holds the cables' ends, the road passing over or through it. */
  anchorage(x: number, hx: number, hz: number, stone: S, over = 1.2) {
    const y = this.deck(x), g = Math.min(this.ground(x - hx), this.ground(x + hx)) - 3, { f } = this.k;
    f.box(x, 0, hx, hz, g, y - 0.95, stone, true);
    for (const q of [-1, 1]) f.box(x, q * ((hz + this.half + over) / 2), hx, (hz - this.half - over) / 2, y - 0.95, y + 2.2, stone, true);
  }
}
const span = (k: Kit, name: string) => new Span(k, BRIDGES.find((b) => b.name.startsWith(name))!);
/** From the shore ends of the deck to the anchorages. */
const between = (s: Span, west: number, east = west): [number, number] => {
  const [a, b] = s.lifts(4.5);
  return [Math.max(a + 8, s.t[0] - west), Math.min(b - 8, s.t[1] + east)];
};

/** Queensboro: a cantilever of silver-tan steel. You drive through the inside of it. */
export const queensboro: Builder = (k) => {
  const s = span(k, "Queensboro"), { f } = k, skin = S.tanSteel, lace = S.tanLace, Z = 12.7, [a0, b0] = s.lifts(4);
  // Two towers on the shores of Roosevelt Island besides the two in the layout.
  const T = [s.t[0], 480, 562, s.t[1]], X0 = T[0] - 138, X1 = T[3] + 138, P = 10.6;
  const PEAK = 36;
  /** Top chord above the road: sharp peaks over the towers, sagging between. */
  const rise = (x: number) => {
    let i = 0;
    while (i < 4 && x > T[i]) i++;
    const lo = i === 0 ? X0 : T[i - 1], hi = i === 4 ? X1 : T[i], u = (x - lo) / (hi - lo);
    if (i === 0) return 9.5 + (PEAK - 9.5) * u ** 1.7;
    if (i === 4) return 9.5 + (PEAK - 9.5) * (1 - u) ** 1.7;
    const low = i === 2 ? 22 : 12.5;
    return low + (PEAK - low) * Math.abs(2 * u - 1) ** 1.8;
  };
  // Panel points: towers are always among them.
  const xs: number[] = [];
  for (const [p, q] of [[X0, T[0]], [T[0], T[1]], [T[1], T[2]], [T[2], T[3]], [T[3], X1]]) {
    const n = 2 * Math.max(2, Math.round((q - p) / P / 2));
    for (let i = 0; i < n; i++) xs.push(lerp(p, q, i / n));
  }
  xs.push(X1);
  const D = (x: number) => s.deck(x), LOW = -1.3, up = (x: number) => D(x) + rise(x), tower = (x: number) => T.some((t) => Math.abs(t - x) < 0.1);
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1];
    for (const z of [-Z, Z]) {
      s.on(Layer.Open, () => {
        // Chords: two plates with lacing between them.
        s.bar([a, up(a), z], [b, up(b), z], 1.05, 0.95, i % 2 ? skin : skin);
        s.bar([a, D(a) + LOW, z], [b, D(b) + LOW, z], 1.05, 1.15, skin);
        // Diagonals run down towards the towers' feet.
        const mid = T.reduce((m, t) => (Math.abs(t - a) < Math.abs(m - a) ? t : m), T[0]), down = (a + b) / 2 < mid;
        s.bar([a, down ? up(a) : D(a) + LOW, z], [b, down ? D(b) + LOW : up(b), z], 0.8, 0.8, lace);
      });
      // Half-panel struts where the truss is deep.
      s.on(Layer.Mid, () => {
        const m = (a + b) / 2, h = (rise(a) + rise(b)) / 2, y = (D(a) + D(b)) / 2 + LOW;
        s.bar([m, y, z], [m, y + (h - LOW) / 2, z], 0.5, 0.5, lace);
        if (h > 16) s.bar([a, D(a) + LOW + (rise(a) - LOW) / 2, z], [b, D(b) + LOW + (rise(b) - LOW) / 2, z], 0.42, 0.42, lace);
        // Gusset plates at the joints.
        f.box(a, z, 0.95, 0.56, D(a) + LOW - 0.9, D(a) + LOW + 1.0, skin), f.box(a, z, 0.9, 0.56, up(a) - 0.95, up(a) + 0.6, skin);
      });
      const ya = Math.min(D(a), D(b)), yt = Math.min(up(a), up(b));
      f.solid((a + b) / 2, z, (b - a) / 2, 0.55, ya + LOW - 0.6, yt + 0.4);
      // Hand rail and mesh between the road and the truss, and the walk outside it.
      const o = Math.sign(z) * (Z + 3.6);
      for (const h of [0.5, 0.9, 1.3, 2.4]) k.wires.line([a, D(a) + h, o], [b, D(b) + h, o], 0.028, skin);
    }
  }
  for (const [i, x] of xs.entries()) {
    const y = D(x), r = rise(x);
    s.on(Layer.Open, () => { for (const z of [-Z, Z]) if (!tower(x)) s.bar([x, y + LOW, z], [x, y + r, z], 0.85, 0.72, lace); });
    // Frames over the road: a lattice strut between the top chords, knee braces, and a second strut lower down where there is room.
    const levels = [r - 0.6];
    if (r > 19) levels.push(10.6);
    if (r > 30) levels.push(20.5);
    for (const [n, h] of levels.entries()) {
      if (h < 8.6) continue;
      s.on(n ? Layer.Mid : Layer.Open, () => {
        s.bar([x, y + h, -Z], [x, y + h, Z], 0.55, 1.5, lace);
        for (const e of [-0.75, 0.75]) s.bar([x, y + h + e, -Z], [x, y + h + e, Z], 0.5, 0.16, skin);
      });
      s.on(Layer.Mid, () => {
        for (const q of [-1, 1]) s.bar([x, y + h - 3.4, q * (Z - 0.4)], [x, y + h - 0.6, q * (Z - 4.4)], 0.34, 0.34, skin);
        // Sway bracing up to the next strut.
        const next = levels.filter((l) => l > h + 1).sort((p, q) => p - q)[0];
        if (next) for (const q of [-1, 1]) s.bar([x, y + h + 0.7, -q * (Z - 0.4)], [x, y + next - 0.7, q * (Z - 0.4)], 0.4, 0.4, lace);
      });
      f.solid(x, 0, 0.3, Z - 0.6, y + h - 0.8, y + h + 0.8);
    }
    if (i + 1 < xs.length) {
      const b = xs[i + 1];
      s.on(Layer.Mid, () => {
        // Laterals between the top chords.
        for (const q of [-1, 1]) s.bar([x, y + r, -q * Z], [b, up(b), q * Z], 0.42, 0.3, lace);
      });
    }
    // Lanterns on the posts, one on every other.
    if (i % 2 === 0) for (const q of [-1, 1]) {
      k.wires.path([[x, y + 5.4, q * (Z - 0.4)], [x, y + 6.3, q * (Z - 0.9)], [x, y + 6.4, q * (Z - 1.8)]], 0.055, skin);
      s.on(Layer.Near, () => { f.lathe(x, q * (Z - 1.9), [[0.1, y + 6.3], [0.3, y + 6.12], [0.34, y + 5.95]], 10, skin); f.ball(x, y + 5.82, q * (Z - 1.9), 0.24, S.globe, 10); });
      k.lamp(x, y + 5.8, q * (Z - 1.9), 1.15, 1.7);
    }
  }
  // Floor: slab and cross girders out to the walks beyond the trusses.
  s.slab(Math.max(6, a0 - 40), Math.min(s.len - 6, b0 + 40), skin, { edge: 1.0, cross: 1e9 });
  s.on(Layer.Mid, () => {
    for (const x of xs) s.bar([x, D(x) - 1.6, -Z - 3.8], [x, D(x) - 1.6, Z + 3.8], 0.5, 1.5, skin);
    for (const z of [-7.5, -2.5, 2.5, 7.5]) for (let i = 0; i + 1 < xs.length; i++) s.bar([xs[i], D(xs[i]) - 1.05, z], [xs[i + 1], D(xs[i + 1]) - 1.05, z], 0.35, 0.7, skin);
  });
  s.on(Layer.Open, () => {
    for (let i = 0; i + 1 < xs.length; i++) for (const q of [-1, 1]) s.bar([xs[i], D(xs[i]) - 0.35, q * (Z + 2.2)], [xs[i + 1], D(xs[i + 1]) - 0.35, q * (Z + 2.2)], 2.9, 0.25, skin);
  });
  // Towers: four laced columns each, portals with arched braces, and the famous spikes.
  for (const x of T) {
    const y = D(x), top = y + PEAK, foot = Math.max(s.ground(x), 0) + 7.5;
    for (const q of [-1, 1]) {
      const z = q * Z;
      for (const d of [-1, 1]) s.on(Layer.Body, () => s.bar([x + d * 1.7, foot, z], [x + d * 1.15, top + 1.5, z], 1.0, 1.35, skin));
      s.on(Layer.Open, () => { for (let h = foot; h < top - 4; h += 5.2) for (const e of [-1, 1]) s.bar([x - e * 1.4, h, z], [x + e * 1.4, h + 5.2, z], 0.3, 0.3, skin); });
      f.solid(x, z, 2.3, 0.75, foot, top + 2);
      // Granite pier, battered, with a cope.
      f.tier(rect(5.4, 4.4, x, z), 0, foot - 1.1, S.granite, { to: rect(4.6, 3.6, x, z), roof: S.granite, parapet: 0 });
      f.box(x, z, 5.2, 4.2, foot - 1.1, foot, S.granite);
      f.tier(rect(6.4, 5.4, x, z), -14, 1.5, S.granite, { roof: S.granite, parapet: 0 });
      // Finial: a pierced steeple, collar, ball and point.
      f.box(x, z, 1.9, 1.3, top + 1.2, top + 2.6, skin);
      f.tier(rect(1.3, 0.95, x, z), top + 2.6, top + 6.5, skin, { to: rect(0.75, 0.6, x, z), roof: skin, parapet: 0, solid: false });
      f.lathe(x, z, [[1.05, top + 6.5], [1.15, top + 6.9], [0.55, top + 7.3], [0.5, top + 9], [0.85, top + 9.6], [0.95, top + 10.2], [0.6, top + 10.9], [0.2, top + 11.4], [0.14, top + 14], [0.02, top + 16.4]], 10, skin);
      for (const d of [-1, 1]) f.lathe(x + d * 1.6, z, [[0.34, top + 2.6], [0.4, top + 3.4], [0.12, top + 4], [0.02, top + 6]], 7, skin);
    }
    // Arched portal brace over the road.
    s.on(Layer.Open, () => {
      const N = 12, pt = (i: number, d: number): V3 => { const a = (i / N) * Math.PI; return [x, y + 9 + Math.sin(a) * 6 + d, -Math.cos(a) * (Z - 0.7)]; };
      for (let i = 0; i < N; i++) s.bar(pt(i, 0), pt(i + 1, 0), 0.9, 0.5, skin);
      for (let i = 1; i < N; i++) s.bar(pt(i, 0), [x, y + 17.6, pt(i, 0)[2]], 0.32, 0.32, skin);
      s.bar([x, y + 17.8, -Z], [x, y + 17.8, Z], 1.0, 0.7, skin);
      s.bar([x, y + 26.5, -Z], [x, y + 26.5, Z], 0.9, 1.6, lace);
      s.bar([x, top - 0.6, -Z], [x, top - 0.6, Z], 1.1, 2.0, lace);
      for (const [h0, h1] of [[18.2, 25.8], [27.4, PEAK - 1.6]]) for (const q of [-1, 1]) s.bar([x, y + h0, -q * Z], [x, y + h1, q * Z], 0.5, 0.5, lace);
      // Below the road, down to the piers.
      if (y - foot > 6) for (const q of [-1, 1]) s.bar([x, foot + 0.5, -q * Z], [x, y - 2.4, q * Z], 0.6, 0.6, lace);
    });
    k.beacon(x, top + 16.6, Z), k.beacon(x, top + 16.6, -Z);
  }
  // Manhattan: vaulted halls of tile and granite under the ramp. Queens: steel.
  s.arcade(X0, Math.min(a0 + 2, X0 - 12), 11, S.granite, S.brickVault);
  s.viaduct(X1, b0, 19, skin);
};

export const brooklyn: Builder = (k) => {
  const s = span(k, "Brooklyn"), { f } = k, stone = S.brooklynStone, skin = S.tanSteel, half = s.half, top = s.b.tower, ends = between(s, 235), CABLES = [-12.6, -2.7, 2.7, 12.6];
  for (const x of s.t) {
    const y = s.deck(x), foot = y - 2.2, hx = 6.6;
    // Below the road: one battered block, stepping out twice towards the water.
    f.tier(rect(hx + 2.6, 22.6, x), -16, 3.5, stone, { roof: stone, parapet: 0 });
    f.tier(rect(hx + 1.5, 21.6, x), 3.5, foot, stone, { to: rect(hx + 0.8, 21, x), roof: stone, parapet: 0 });
    // The two great gothic openings. At the road the middle pier is cut back so that three lanes a side fit past it.
    const cut = y + 5.6, line: [[number, number], [number, number]] = [[x, 21], [x, -21]], inner = 2.05, outer = 11.4;
    f.pierced(line[0], line[1], hx * 2, foot, cut, stone, [-1, 1].map((q) => ({ c: 21 + q * ((0.85 + outer) / 2), w: (outer - 0.85) / 2, sill: foot, spring: cut, rise: 0 })), { top: null });
    const w = (outer - inner) / 2, c = (outer + inner) / 2;
    f.pierced(line[0], line[1], hx * 2, cut, top - 7, stone, [-1, 1].map((q) => ({ c: 21 + q * c, w, sill: cut, spring: y + 27.5, rise: w * 1.732, point: true })), { top: null, cuts: 18 });
    f.flat(rect(hx, inner, x), cut, stone, -1);
    f.box(x, 0, hx + 0.02, 0.86, foot, y - 0.05, stone);
    // Buttresses between and beside the arches, on both faces.
    for (const e of [-1, 1]) {
      for (const [z, b] of [[0, 1.5], [-15.6, 2.4], [15.6, 2.4]]) f.box(x + e * (hx + 0.55), z, 0.6, b, z ? foot : cut + 1, top - 7, stone);
      // Hood moulds over the arches.
      for (const q of [-1, 1]) {
        const N = 16, R = 2 * w, ring = Array.from({ length: N + 1 }, (_, i): V3 => { const u = -1 + (2 * i) / N, t = Math.abs(u) * w * 1.08, yy = Math.sqrt(Math.max(0, (R * 1.04) ** 2 - (t + w) ** 2)); return [x + e * (hx + 0.12), y + 27.5 + yy, q * c + Math.sign(u) * t]; });
        f.tube(ring, 0.38, 6, stone);
      }
    }
    // Three courses of cornice, and the flat top the cables lie on.
    f.box(x, 0, hx + 1.4, 21.7, top - 7, top - 5.6, stone), f.box(x, 0, hx + 0.7, 21.2, top - 5.6, top - 2.6, stone), f.box(x, 0, hx + 1.9, 22.2, top - 2.6, top - 1.2, stone), f.box(x, 0, hx + 1.1, 21.4, top - 1.2, top, stone);
    f.solid(x, 0, hx, 0.86, -16, cut), f.solid(x, 0, hx, inner, cut, top);
    for (const q of [-1, 1]) f.solid(x, q * (outer + 21) / 2, hx + 0.8, (21 - outer) / 2, -16, top), f.solid(x, q * c, hx, w, y + 39.5, top);
    f.solid(x, 0, hx + 1.4, 21.5, -16, foot);
    k.beacon(x, top + 1, 18), k.beacon(x, top + 1, -18);
    k.wires.line([x, top, 0], [x, top + 13, 0], 0.09, S.white);
    // Stays fan out from the towers, crossing the suspenders: the net the bridge is known by.
    for (const z of CABLES) for (const dir of [-1, 1]) for (let i = 1; i <= 22; i++) {
      const x1 = x + dir * (8 + i * 4.9);
      if (x1 < ends[0] || x1 > ends[1]) continue;
      if (Math.abs(x1 - x) < Math.abs(s.t[1] - s.t[0]) / 2) k.wires.line([x + dir * 2, top - 2.6, z], [x1, s.deck(x1) + (Math.abs(z) < 5 ? 5.5 : 1.4), z], 0.034, S.rope);
    }
  }
  // The inner pair hangs over the lanes: its ropes end at the promenade, clear of the traffic.
  s.suspend([-12.6, 12.6], 0.22, top + 0.3, 4.2, ends, 4.6, { rope: 0.03, at: 1.2 });
  s.suspend([-2.7, 2.7], 0.22, top + 0.3, 6.6, ends, 4.6, { rope: 0.03, at: 5.5 });
  for (const x of ends) {
    const y = s.deck(x);
    s.on(Layer.Open, () => { s.bar([x, y + 6.3, -13], [x, y + 6.3, 13], 0.8, 1, skin); for (const q of [-1, 1]) s.bar([x, y - 0.5, q * 12.8], [x, y + 6.4, q * 12.8], 0.7, 0.7, skin); });
  }
  // Six low trusses carry the floor; two show beside the promenade.
  for (const z of [-12.6, 12.6]) s.truss(ends[0], ends[1], z, -0.8, 4.2, 4.6, skin, S.tanLace, { chord: 0.32, web: 0.2, crossed: true });
  s.slab(Math.max(6, s.lifts(2)[0] - 20), Math.min(s.len - 6, s.lifts(2)[1] + 20), skin, { edge: 1.4, cross: 4.6 });
  // The promenade: planks down the middle, over the traffic, splitting round the towers' middle piers.
  const near = (x: number) => Math.min(...s.t.map((t) => Math.abs(x - t))), H = 5.75, px = s.joints(ends[0] + 30, ends[1] - 30);
  for (let i = 0; i + 1 < px.length; i++) {
    const cuts = near((px[i] + px[i + 1]) / 2) < 34 ? 3 : 1;
    for (let j = 0; j < cuts; j++) {
      const a = lerp(px[i], px[i + 1], j / cuts), b = lerp(px[i], px[i + 1], (j + 1) / cuts), ya = s.deck(a) + H, yb = s.deck(b) + H;
      const gap = (x: number) => 2.35 * Math.max(0, Math.min(1, (26 - near(x)) / 14));
      for (const q of [-1, 1]) {
        const z0a = q * gap(a), z0b = q * gap(b), z1a = q * (gap(a) + 2.4), z1b = q * (gap(b) + 2.4), quad: V3[] = [[a, ya, z0a], [b, yb, z0b], [b, yb, z1b], [a, ya, z1a]];
        f.on(Layer.Open, () => { f.facet(quad, S.wood, [0, 1, 0]); f.facet(quad.map(([x, y, z]) => [x, y - 0.3, z] as V3), skin, [0, -1, 0]); f.facet([[a, ya - 0.3, z1a], [b, yb - 0.3, z1b], [b, yb, z1b], [a, ya, z1a]], skin, [0, 0, q]); });
        for (const h of [0.45, 0.85, 1.2]) k.wires.line([a, ya + h, z1a], [b, yb + h, z1b], 0.024, skin);
      }
    }
  }
  for (let x = ends[0] + 32; x < ends[1] - 30; x += 9.2) {
    if (near(x) < 9) continue;
    const y = s.deck(x);
    s.on(Layer.Mid, () => { s.bar([x, y + H - 0.55, -12.6], [x, y + H - 0.55, 12.6], 0.3, 0.5, skin); for (const q of [-1, 1]) s.bar([x, y - 0.5, q * 12.6], [x, y + H - 0.4, q * 12.6], 0.3, 0.3, skin); });
  }
  s.lamps(ends[0], ends[1], 34, half + 1.1, 5.2, skin);
  for (const [i, e] of ends.entries()) s.anchorage(e + (i ? 9 : -9), 17, 16.5, stone);
  const [a, b] = s.lifts(3);
  s.arcade(ends[0] - 26, a, 10.5, stone, S.brickVault), s.arcade(ends[1] + 26, b, 10.5, stone, S.brickVault);
};

export const manhattan: Builder = (k) => {
  const s = span(k, "Manhattan"), { f } = k, skin = S.blueSteel, lace = S.blueLace, top = s.b.tower;
  // The west side cable starts 284.3 m along the alignment, over its existing shore anchorage.
  const ends = between(s, s.t[0] - 284.3, 220), C = [-20.5, -15.8, 15.8, 20.5];
  for (const x of s.t) {
    const y = s.deck(x);
    for (const z of [-18.2, 18.2]) f.tier(rect(9, 5, x, z), -16, 6, S.granite, { to: rect(8, 4.4, x, z), roof: S.granite, parapet: 0 });
    f.box(x, 0, 7, 22, 2.5, 6.4, S.granite, true);
    // Four slim columns, thin along the road: the tower bends rather than its saddles roll.
    for (const z of C) {
      s.on(Layer.Body, () => { s.bar([x, 6, z], [x, y + 6, z], 1.7, 4.6, skin); s.bar([x, y + 6, z], [x, top - 7, z], 1.5, 3.6, skin); });
      f.solid(x, z, 2, 0.85, 6, top - 5);
    }
    s.on(Layer.Open, () => {
      // Each outer pair braced into one leg.
      for (const q of [-1, 1]) for (let h = 9; h < top - 12; h += 7.4) {
        s.bar([x, h, q * 15.8], [x, h, q * 20.5], 2.6, 0.7, skin);
        for (const e of [0, 1]) s.bar([x, h, q * (e ? 15.8 : 20.5)], [x, h + 7.4, q * (e ? 20.5 : 15.8)], 0.7, 0.55, lace);
      }
      // Below the road, and the arched portal at the top.
      for (const q of [-1, 1]) s.bar([x, 8, -q * 15.8], [x, y - 3, q * 15.8], 1.0, 0.9, lace);
      s.bar([x, y - 2.6, -21], [x, y - 2.6, 21], 2, 2.4, skin);
      const N = 14, arch = (i: number, w: number, h: number, d: number): V3 => { const a = (i / N) * Math.PI; return [x, top - 25 + Math.sin(a) * h + d, -Math.cos(a) * w]; };
      for (let i = 0; i < N; i++) s.bar(arch(i, 15, 13, 0), arch(i + 1, 15, 13, 0), 2.4, 0.9, skin);
      for (let i = 1; i < N; i++) s.bar(arch(i, 15, 13, 0.3), [x, top - 9.4, arch(i, 15, 13, 0)[2]], 0.7, 0.45, skin);
      for (let i = 0; i < 6; i++) { const z0 = lerp(-15, 15, i / 6), z1 = lerp(-15, 15, (i + 1) / 6); s.bar([x, top - 9.4, z0], [x, top - 5.6, z1], 0.6, 0.45, skin), s.bar([x, top - 5.6, z0], [x, top - 9.4, z1], 0.6, 0.45, skin); }
      s.bar([x, top - 9.4, -21.4], [x, top - 9.4, 21.4], 3, 0.9, skin);
    });
    // Cornice, and a ball on every column.
    f.box(x, 0, 2.9, 22.4, top - 6, top - 4.6, skin), f.box(x, 0, 2.3, 21.6, top - 4.6, top - 3.4, skin);
    for (const z of C) f.box(x, z, 1.5, 1.3, top - 3.4, top - 1.6, skin), f.lathe(x, z, [[1.1, top - 1.6], [0.6, top - 1], [0.5, top - 0.5]], 12, skin), f.ball(x, top + 0.9, z, 1.55, skin, 14);
    f.solid(x, 0, 2.4, 22, top - 10, top - 3);
    k.beacon(x, top + 3, 20.5), k.beacon(x, top + 3, -20.5);
  }
  s.suspend(C, 0.27, top - 3, 5, ends, 6, { at: 6.5, rope: 0.035 });
  for (const z of C) s.truss(ends[0], ends[1], z, -2.2, 5.1, 6, skin, lace, { chord: 0.5, web: 0.3 });
  s.slab(Math.max(6, s.lifts(2)[0] - 20), Math.min(s.len - 6, s.lifts(2)[1] + 20), skin, { edge: 1.2 });
  s.on(Layer.Mid, () => { for (let x = ends[0]; x < ends[1]; x += 6) s.bar([x, s.deck(x) - 2.4, -21], [x, s.deck(x) - 2.4, 21], 0.5, 1.3, skin); });
  s.on(Layer.Open, () => { const xs = s.joints(ends[0], ends[1]); for (let i = 0; i + 1 < xs.length; i++) for (const q of [-1, 1]) s.bar([xs[i], s.deck(xs[i]) - 1.4, q * 18.2], [xs[i + 1], s.deck(xs[i + 1]) - 1.4, q * 18.2], 4, 0.4, skin); });
  s.lamps(ends[0], ends[1], 34, s.half + 1, 7, skin);
  for (const [i, e] of ends.entries()) s.anchorage(e + (i ? 14 : -14), 22, 21.8, S.granite);
  const [a, b] = s.lifts(3);
  s.arcade(ends[0] - 36, a, 13, S.granite, S.brickVault), s.arcade(ends[1] + 36, b, 13, S.granite, S.brickVault);
};

export const williamsburg: Builder = (k) => {
  const s = span(k, "Williamsburg"), { f } = k, skin = S.greySteel, lace = S.greyLace, top = s.b.tower, ends = between(s, 180), Z = 15.6;
  for (const x of s.t) {
    const y = s.deck(x), L = (h: number) => lerp(9.5, 4.2, Math.min(1, (h - 7) / (top - 14)));
    for (const q of [-1, 1]) for (const d of [-1, 1]) {
      f.tier(rect(4.4, 6.4, x + d * 9, q * 18.6), -16, 7, S.granite, { to: rect(3.8, 5.8, x + d * 9, q * 18.6), roof: S.granite, parapet: 0 });
      // Eight columns, leaning together towards the top.
      for (const z of [16, 21.4]) s.on(Layer.Body, () => { s.bar([x + d * L(7), 7, q * z], [x + d * L(y + 8), y + 8, q * z], 1.1, 1.3, skin); s.bar([x + d * L(y + 8), y + 8, q * z], [x + d * L(top - 7), top - 7, q * z], 0.95, 1.1, skin); });
    }
    for (const q of [-1, 1]) f.solid(x, q * 18.7, 8, 3.4, 7, top - 5);
    s.on(Layer.Open, () => {
      for (let i = 0; i < 6; i++) {
        const h0 = lerp(8, top - 8, i / 6), h1 = lerp(8, top - 8, (i + 1) / 6);
        for (const q of [-1, 1]) for (const z of [16, 21.4]) for (const d of [-1, 1]) s.bar([x - d * L(h0), h0, q * z], [x + d * L(h1), h1, q * z], 0.5, 0.5, lace);
        for (const q of [-1, 1]) for (const z of [16, 21.4]) s.bar([x - L(h1), h1, q * z], [x + L(h1), h1, q * z], 0.5, 0.7, skin);
        for (const d of [-1, 1]) for (const q of [-1, 1]) s.bar([x + d * L(h1), h1, q * 16], [x + d * L(h1), h1, q * 21.4], 0.4, 0.6, skin), s.bar([x + d * L(h0), h0, q * 16], [x + d * L(h1), h1, q * 21.4], 0.35, 0.35, skin);
      }
      // X-braced across, above the road and below it.
      for (const [h0, h1] of [[9, y - 9], [y + 16, y + 34], [y + 34, top - 9]]) for (const d of [-1, 1]) {
        for (const q of [-1, 1]) s.bar([x + d * L(h0), h0, -q * 16], [x + d * L(h1), h1, q * 16], 0.8, 0.8, lace);
        s.bar([x + d * L(h1), h1, -16], [x + d * L(h1), h1, 16], 0.8, 1.5, lace);
        if (h0 > y) s.bar([x + d * L(h0), h0, -16], [x + d * L(h0), h0, 16], 0.8, 1.7, lace);
      }
    });
    f.box(x, 0, 5.4, 23, top - 7, top - 5.2, skin);
    for (const q of [-1, 1]) f.box(x, q * 18.7, 4.4, 3.6, top - 5.2, top - 1.4, skin), f.tier(rect(3, 2.6, x, q * 18.7), top - 1.4, top + 1.2, skin, { to: rect(1, 0.8, x, q * 18.7), roof: skin, parapet: 0, solid: false });
    f.solid(x, 0, 5, 23, top - 8, top - 5);
    k.beacon(x, top + 2, 18.7), k.beacon(x, top + 2, -18.7);
  }
  // Only the main span hangs: over the shores the trusses stand on their own legs.
  s.suspend([-Z - 1.6, -Z, Z, Z + 1.6], 0.24, top - 5, 13, ends, 6.1, { sides: false, at: 10, rope: 0.03 });
  for (const z of [-Z, Z]) s.truss(ends[0], ends[1], z, -2.2, 10, 6.1, skin, lace, { chord: 0.75, web: 0.42, crossed: true });
  s.on(Layer.Mid, () => { for (let x = ends[0]; x <= ends[1]; x += 12.2) if (Math.min(...s.t.map((t) => Math.abs(t - x))) > 8) s.bar([x, s.deck(x) + 9.8, -Z], [x, s.deck(x) + 9.8, Z], 0.4, 0.8, lace); for (let x = ends[0]; x <= ends[1]; x += 6.1) s.bar([x, s.deck(x) - 2.3, -Z - 0.5], [x, s.deck(x) - 2.3, Z + 0.5], 0.5, 1.4, skin); });
  s.slab(Math.max(6, s.lifts(2)[0] - 20), Math.min(s.len - 6, s.lifts(2)[1] + 20), skin);
  s.lamps(ends[0], ends[1], 34, s.half + 1, 7, skin);
  for (const [i, e] of ends.entries()) {
    s.anchorage(e + (i ? 12 : -12), 19, 20, S.granite);
    const m = lerp(e, s.t[i], 0.42);
    for (const q of [-1, 1]) s.on(Layer.Body, () => s.bar([m, s.ground(m) - 1, q * Z], [m, s.deck(m) - 2.4, q * Z], 2, 2, skin));
  }
  const [a, b] = s.lifts(3);
  s.viaduct(ends[0] - 31, a, 20, skin), s.viaduct(ends[1] + 31, b, 20, skin);
};

export const washington: Builder = (k) => {
  const s = span(k, "George"), { f } = k, skin = S.silverSteel, lace = S.silverLace, top = s.b.tower, ends = between(s, 230), H0 = 8;
  for (const x of s.t) {
    const y = s.deck(x), n = 12, g = Math.max(s.ground(x), 0), base = Math.max(H0, g + 3);
    const dx = (h: number) => lerp(9.5, 7, (h - base) / (top - base)), zi = (h: number) => lerp(17.2, 16.2, (h - base) / (top - base)), zo = (h: number) => lerp(32, 26, (h - base) / (top - base)), zm = (h: number) => (zi(h) + zo(h)) / 2;
    for (const q of [-1, 1]) f.tier(rect(14, 11, x, q * 24.6), -14, base, S.concrete, { to: rect(12.5, 10, x, q * 24.6), roof: S.concrete, parapet: 0 });
    const lv = (i: number) => lerp(base, top - 5, i / n), at = (d: number, z: (h: number) => number, q: number, h: number): V3 => [x + d * dx(h), h, q * z(h)];
    for (const q of [-1, 1]) {
      for (const z of [zi, zm, zo]) for (const d of [-1, 0, 1]) if (d || z !== zm) s.on(Layer.Body, () => s.bar(at(d, z, q, base), at(d, z, q, top - 5), 1.25, 1.25, skin));
      s.on(Layer.Open, () => {
        for (let i = 0; i < n; i++) {
          const a = lv(i), b = lv(i + 1);
          for (const d of [-1, 1]) {
            // Broad faces: an X in each half of the leg, a deep strut at every storey.
            for (const [z0, z1] of [[zi, zm], [zm, zo]]) s.bar(at(d, z0, q, a), at(d, z1, q, b), 0.75, 0.75, lace), s.bar(at(d, z1, q, a), at(d, z0, q, b), 0.75, 0.75, lace);
            s.bar(at(d, zi, q, b), at(d, zo, q, b), 0.8, 1.2, skin);
          }
          for (const z of [zi, zo]) {
            for (const [d0, d1] of [[-1, 0], [0, 1]]) s.bar(at(d0, z, q, a), at(d1, z, q, b), 0.7, 0.7, lace), s.bar(at(d1, z, q, a), at(d0, z, q, b), 0.7, 0.7, lace);
            s.bar(at(-1, z, q, b), at(1, z, q, b), 0.8, 1.2, skin);
          }
        }
      });
      for (let i = 0; i < 4; i++) { const a = lerp(base, top - 4, i / 4), b = lerp(base, top - 4, (i + 1) / 4), m = (a + b) / 2; f.solid(x, q * (zi(m) + zo(m)) / 2, dx(m) + 0.6, (zo(m) - zi(m)) / 2 + 0.6, a, b); }
    }
    // Two arches of lattice: one high, one over the road.
    const arch = (spring: number, crown: number, up: number) => {
      const N = 16, w = zi(spring) + 0.4, p = (i: number, d: number, e: number): V3 => { const a = (i / N) * Math.PI; return [x + d * dx(crown), spring + Math.sin(a) * (crown - spring) + e, -Math.cos(a) * w]; };
      s.on(Layer.Open, () => {
        for (const d of [-1, 1]) {
          for (let i = 0; i < N; i++) s.bar(p(i, d, 0), p(i + 1, d, 0), 0.9, 1.1, skin);
          for (let i = 1; i < N; i++) { const a = p(i, d, 0); s.bar(a, [a[0], up, a[2]], 0.6, 0.6, skin); const b = p(Math.min(N - 1, i + 1), d, 0); if (up - a[1] > 3) s.bar(a, [b[0], up, b[2]], 0.5, 0.5, lace); }
          s.bar([x + d * dx(up), up, -w], [x + d * dx(up), up, w], 0.9, 1.4, skin), s.bar([x + d * dx(up), up + 7, -w], [x + d * dx(up), up + 7, w], 0.9, 1.2, skin);
          for (let i = 0; i < 8; i++) { const a = lerp(-w, w, i / 8), b = lerp(-w, w, (i + 1) / 8); s.bar([x + d * dx(up), up, a], [x + d * dx(up), up + 7, b], 0.5, 0.5, lace), s.bar([x + d * dx(up), up + 7, a], [x + d * dx(up), up, b], 0.5, 0.5, lace); }
        }
        for (let i = 1; i < N; i += 2) s.bar(p(i, -1, 0), p(i, 1, 0), 0.6, 0.6, lace);
      });
      f.solid(x, 0, dx(up) + 0.4, w, crown, up + 7.5);
    };
    arch(top - 42, top - 21, top - 13), arch(y + 14, y + 27, y + 32);
    f.box(x, 0, dx(top) + 1.4, zo(top) + 1.2, top - 5, top - 3.4, skin), f.box(x, 0, dx(top) + 0.5, zo(top) + 0.4, top - 3.4, top - 1.2, skin);
    f.solid(x, 0, 8, 26, top - 5, top - 1);
    for (const q of [-1, 1]) k.beacon(x, top + 1, q * 24);
  }
  s.suspend([-18.4, -16.6, 16.6, 18.4], 0.46, top - 1, 7, ends, 18.3, { at: 0.6, rope: 0.05, skin: S.silverSteel });
  for (const z of [-17.5, 17.5]) s.truss(ends[0], ends[1], z, -9.6, -0.4, 9, skin, lace, { chord: 0.8, web: 0.5 });
  s.slab(Math.max(6, s.lifts(2)[0] - 20), Math.min(s.len - 6, s.lifts(2)[1] + 20), skin, { edge: 2.4 });
  s.on(Layer.Mid, () => { for (let x = ends[0]; x < ends[1]; x += 9) s.bar([x, s.deck(x) - 9.6, -17.5], [x, s.deck(x) - 9.6, 17.5], 0.6, 1.2, skin), s.bar([x, s.deck(x) - 1.6, -18.6], [x, s.deck(x) - 1.6, 18.6], 0.6, 1.6, skin); });
  s.lamps(ends[0], ends[1], 40, s.half + 1.6, 9, skin);
  for (const [i, e] of ends.entries()) s.anchorage(e + (i ? 14 : -14), 22, 22, S.concrete);
  const [a, b] = s.lifts(3);
  s.viaduct(ends[0] - 36, a, 24, skin), s.viaduct(ends[1] + 36, b, 24, skin);
};

export const narrows: Builder = (k) => {
  const s = span(k, "Narrows"), { f } = k, skin = S.narrowsSteel, top = s.b.tower, ends = between(s, 420);
  for (const x of s.t) {
    const y = s.deck(x), L = (h: number) => lerp(7.4, 5.2, (h - 9) / (top - 9)), z0 = (h: number) => lerp(18.2, 17, (h - 9) / (top - 9)), z1 = (h: number) => lerp(27.5, 25.2, (h - 9) / (top - 9));
    f.tier(ngon(24, 21, 34, x), -20, 6, S.concrete, { roof: S.concrete, parapet: 0 });
    f.box(x, 0, 13, 30, 6, 9.2, S.concrete);
    const ring = (h: number, q: number): V3[] => rect(L(h), (z1(h) - z0(h)) / 2, x, (q * (z0(h) + z1(h))) / 2).map(([a, b]) => [a, h, b] as V3);
    for (const q of [-1, 1]) {
      f.hexa(ring(9, q), ring(top - 5, q), skin);
      f.solid(x, q * 22.2, 6.6, 4.7, 9, top - 3);
      // Deep grooves down each leg.
      for (const d of [-1, 1]) f.hexa([[x + d * (L(9) - 0.2), 9, q * 21.4], [x + d * (L(9) + 0.45), 9, q * 21.4], [x + d * (L(9) + 0.45), 9, q * 24.2], [x + d * (L(9) - 0.2), 9, q * 24.2]], [[x + d * (L(top) - 0.2), top - 6, q * 20], [x + d * (L(top) + 0.45), top - 6, q * 20], [x + d * (L(top) + 0.45), top - 6, q * 22.4], [x + d * (L(top) - 0.2), top - 6, q * 22.4]], skin);
    }
    // Two portals, flat above and arched below.
    const portal = (spring: number, crown: number, up: number) => {
      const N = 16, w = z0(crown) + 0.6, hx = L(crown) * 0.72, yy = (z: number) => spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - (z / w) ** 2));
      for (let i = 0; i < N; i++) {
        const a = -Math.cos((i / N) * Math.PI) * w, b = -Math.cos(((i + 1) / N) * Math.PI) * w;
        for (const d of [-1, 1]) f.facet([[x + d * hx, yy(a), a], [x + d * hx, yy(b), b], [x + d * hx, up, b], [x + d * hx, up, a]], skin, [d, 0, 0]);
        f.facet([[x - hx, yy(a), a], [x + hx, yy(a), a], [x + hx, yy(b), b], [x - hx, yy(b), b]], skin, [0, -1, -(a + b) * 0.05]);
      }
      f.flat(rect(hx, w, x), up, skin);
      f.solid(x, 0, hx, w, crown - 2, up);
    };
    portal(top - 26, top - 13, top - 4), portal(y + 16, y + 27, y + 38);
    f.box(x, 0, 6.2, z0(y), y - 9.4, y - 7.4, skin);
    for (const q of [-1, 1]) f.box(x, q * 21.4, 6.4, 5, top - 5, top - 3.4, skin), f.box(x, q * 21.4, 5.2, 4, top - 3.4, top, skin), k.beacon(x, top + 1, q * 21.4);
  }
  s.suspend([-19.8, -17.8, 17.8, 19.8], 0.46, top - 0.5, 8, ends, 18.4, { at: 0.4, rope: 0.05, skin: S.narrowsSteel });
  for (const z of [-17.4, 17.4]) s.truss(ends[0], ends[1], z, -8, -0.6, 9.2, skin, S.narrowsLace, { chord: 0.8, web: 0.45 });
  s.slab(Math.max(6, s.lifts(2)[0] - 20), Math.min(s.len - 6, s.lifts(2)[1] + 20), skin, { edge: 2.4 });
  s.on(Layer.Mid, () => { for (let x = ends[0]; x < ends[1]; x += 9.2) s.bar([x, s.deck(x) - 8, -17.4], [x, s.deck(x) - 8, 17.4], 0.6, 1.2, skin), s.bar([x, s.deck(x) - 1.6, -19.8], [x, s.deck(x) - 1.6, 19.8], 0.6, 1.6, skin); });
  s.lamps(ends[0], ends[1], 46, s.half + 1.6, 9, skin);
  // Necklace lights on the cables: the first thing you see from the sea.
  for (const z of [-18.8, 18.8]) for (let x = ends[0] + 20; x < ends[1]; x += 36.8) k.lamp(x, s.cable(x, top, 8, ends) + 0.8, z, 0.55, 1.8);
  for (const [i, e] of ends.entries()) s.anchorage(e + (i ? 20 : -20), 30, 25, S.concrete);
  const [a, b] = s.lifts(3);
  s.viaduct(ends[0] - 50, a, 26, skin, { foot: S.concrete }), s.viaduct(ends[1] + 50, b, 26, skin, { foot: S.concrete });
};
