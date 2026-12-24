import { BufferAttribute, BufferGeometry } from "three";
import type { SolidBox } from "../types";
import type { Atlas } from "./atlas";
import { LEVELS, stray, type Piece } from "./lod";

/** What a face is made of (see works.glsl.ts). */
export const enum Mat {
  Paint = 0,
  /** Bare or galvanised steel. */
  Steel = 1,
  /** Curtain wall: lit rooms behind, sky in front. */
  Glass = 2,
  Concrete = 3,
  /** Shines by itself: the colour is its radiance. */
  Glow = 4,
  /** Sheet steel with ribs. */
  Ribbed = 5,
  /** Pale roof membrane, gravel. */
  Roof = 6,
  Rubber = 7,
  /** Glossy: cars, jets, tool chests. */
  Gloss = 8,
  /** Dark window with a reflection. */
  Pane = 9,
  /** Stars and stripes: uv 0..1. */
  Flag = 10,
  /** The hangar's sealed floor. */
  Floor = 11,
  Wood = 12,
  /** Yellow and black. */
  Hazard = 13,
  Brick = 14,
  /** Industrial glazing seen from inside (the sky through dust) and outside. uv: metres in the opening. */
  Window = 15,
  /** Jet skins: airline's livery. */
  Hull = 16,
  Fin = 17,
  Nacelle = 18,
  /** Decals (blended). Line: uv = across, along; fat = half-width, dash length, painted share (0: solid). */
  Line = 20,
  Text = 21,
  Fence = 22,
  Hatch = 23,
  /** Tyre and oil marks. */
  Scuff = 24,
  /** One tyre's track: uv = along, across; fat = its length, half-width, seed. */
  Tyre = 25,
}
export type RGB = readonly [number, number, number];
export type V3 = readonly [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const NO: V3 = [0, 0, 0];
/** How far p is from the straight line a to b (at t of the way, or wherever it comes nearest). */
const gap = (p: V3, a: V3, b: V3, t: number) => {
  const d = sub(b, a), l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], q = sub(p, a), k = l > 1e-9 ? Math.max(0, Math.min(1, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / l)) : t;
  return Math.hypot(q[0] - d[0] * k, q[1] - d[1] * k, q[2] - d[2] * k);
};
/** Which of n in a row to keep, first and last always, so that `ok` holds for each one left out between its neighbours a and b. `least`: spans at least. */
const keep = (n: number, ok: (i: number, a: number, b: number, t: number) => boolean, least = 1): number[] => {
  const out = [0], most = Math.max(1, Math.ceil((n - 1) / least));
  for (let a = 0; a < n - 1; ) {
    let b = a + 1;
    for (let c = a + 2; c < n && c - a <= most; c++) {
      let good = true;
      for (let i = a + 1; i < c && good; i++) good = ok(i, a, c, (i - a) / (c - a));
      if (!good) break;
      b = c;
    }
    out.push((a = b));
  }
  return out;
};

/** Builds one merged mesh and notes what is solid. Local frame as three.js and SolidBox: x along (cos a, −sin a). Colours linear. */
export class Smith {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private u: number[] = [];
  private f: number[] = [];
  private i: number[] = [];
  /** What is built meanwhile goes round with the radar's dish (WORKS_VERTEX). */
  turning = false;
  readonly solids: SolidBox[] = [];
  readonly pieces: Piece[] = [];
  private depth = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private ca = 1;
  private sa = 0;
  private turn = 0;
  private k = 1;

  /** `wires`: where slim beams and poles go instead, to be drawn blended (WIRE in shade.glsl.ts): fainter as they get narrower than a pixel. */
  constructor(readonly atlas?: Atlas, private readonly wires?: Smith) {}

  at(x: number, y: number, z: number, angle = 0, scale = 1): this {
    (this.ox = x), (this.oy = y), (this.oz = z), (this.turn = angle), (this.k = scale);
    this.ca = Math.cos(angle);
    this.sa = Math.sin(angle);
    this.wires?.at(x, y, z, angle, scale);
    return this;
  }
  /**
   * Everything drawn by `f` is one piece, however it is put together: it shows or goes as a whole (lod.ts). `wide`: its
   * narrower side; without it, the middle one of its box's three. What is long shows as a line well under a pixel wide,
   * so it stays up to three times as long, unless `wide` has seen to that (`exact`).
   */
  piece(f: () => void, wide = 0, exact = false) {
    if (this.depth++) {
      f();
      this.depth--;
      return;
    }
    const i0 = this.i.length, v0 = this.p.length;
    this.coarse = [];
    f();
    this.depth--;
    const n = this.i.length - i0, a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
    if (!n) return;
    for (let k = v0; k < this.p.length; k++) (a[k % 3] = Math.min(a[k % 3], this.p[k])), (b[k % 3] = Math.max(b[k % 3], this.p[k]));
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]].sort((x, y) => x - y), at = [i0], count = [n];
    // The simpler levels: the round shapes' own, and whatever else is in the piece as it is.
    for (let l = 1; l < LEVELS.length; l++) {
      if (!this.coarse.length) {
        at.push(i0), count.push(n);
        continue;
      }
      const from = this.i.length;
      let k = i0;
      for (const c of this.coarse) {
        for (; k < c.from; k++) this.i.push(this.i[k]);
        for (const q of c.levels[l - 1]) this.i.push(q);
        k = c.to;
      }
      for (; k < i0 + n; k++) this.i.push(this.i[k]);
      at.push(from), count.push(this.i.length - from);
    }
    this.coarse = [];
    // No two of a kind go in the same frame.
    const h = Math.abs(Math.sin(this.pieces.length * 12.9898) * 43758.5453) % 1;
    const w = wide * this.k || e[1], long = exact ? 1 : Math.max(1, Math.min(3, Math.sqrt(e[2] / (w + 1e-3)) / 2));
    this.pieces.push({ at, n: count, wide: w * long * (0.85 + 0.3 * h), x0: a[0], y0: a[1], z0: a[2], x1: b[0], y1: b[1], z1: b[2] });
  }
  private coarse: { from: number; to: number; levels: number[][] }[] = [];
  vertex(v: V3, n: V3, col: RGB, mat: Mat, u = 0, w = 0, fat: V3 = NO): number {
    const { ca, sa, k } = this, x = v[0] * k, z = v[2] * k;
    this.p.push(this.ox + x * ca + z * sa, this.oy + v[1] * k, this.oz - x * sa + z * ca);
    this.n.push(n[0] * ca + n[2] * sa, n[1], -n[0] * sa + n[2] * ca);
    // Beams turn their thickness with them; for decals `fat` is parameters.
    if (mat >= Mat.Line) this.f.push(fat[0], fat[1], fat[2]);
    else if (this.turning) this.f.push(1, 0, 0);
    else this.f.push((fat[0] * ca + fat[2] * sa) * k, fat[1] * k, (-fat[0] * sa + fat[2] * ca) * k);
    this.c.push(col[0], col[1], col[2], mat);
    this.u.push(u, w);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.i.push(a, b, c);
  }
  /** A flat face; `out`: roughly which way it looks. */
  face(v: readonly V3[], col: RGB, mat: Mat = Mat.Paint, out?: V3, uv?: readonly (readonly [number, number])[], fat?: V3) {
    let n = norm(crs(sub(v[1], v[0]), sub(v[2], v[0])));
    if (Math.hypot(...n) < 0.5 && v[3]) n = norm(crs(sub(v[2], v[0]), sub(v[3], v[0])));
    if (out && n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) (n = [-n[0], -n[1], -n[2]]), (v = [...v].reverse()), (uv = uv && [...uv].reverse());
    this.piece(() => {
      const k = v.map((q, j) => this.vertex(q, n, col, mat, uv?.[j][0], uv?.[j][1], fat));
      for (let j = 1; j + 1 < k.length; j++) this.i.push(k[0], k[j], k[j + 1]);
    });
  }
  /** Bottom ring then top ring, both in the same order. */
  hexa(b: readonly V3[], t: readonly V3[], col: RGB, mat: Mat = Mat.Paint, top: RGB = col, topMat: Mat = mat) {
    const mid = (vs: readonly V3[]): V3 => [vs.reduce((s, v) => s + v[0], 0) / vs.length, vs.reduce((s, v) => s + v[1], 0) / vs.length, vs.reduce((s, v) => s + v[2], 0) / vs.length];
    const m = mid([...b, ...t]);
    this.piece(() => {
      for (let k = 0; k < b.length; k++) {
        const j = (k + 1) % b.length, q = [b[k], b[j], t[j], t[k]];
        this.face(q, col, mat, sub(mid(q), m));
      }
      this.face(t, top, topMat, sub(mid(t), m));
      const from = this.i.length;
      this.face(b, col, mat, sub(mid(b), m));
      // Nobody 900 m off looks under a thing that stands on the ground.
      if (this.oy + b[0][1] * this.k < 14) this.coarse.push({ from, to: this.i.length, levels: LEVELS.slice(1).map((_, l) => (l ? [] : this.i.slice(from))) });
    });
  }
  /** Upright box: centre, half-sizes, from y0 to y1; `solid` to collide with it. */
  box(x: number, z: number, hx: number, hz: number, y0: number, y1: number, col: RGB, mat: Mat = Mat.Paint, solid = false, top: RGB = col, topMat: Mat = mat) {
    const r = (y: number): V3[] => [[x - hx, y, z - hz], [x + hx, y, z - hz], [x + hx, y, z + hz], [x - hx, y, z + hz]];
    this.hexa(r(y0), r(y1), col, mat, top, topMat);
    if (solid) this.solid(x, z, hx, hz, y0, y1);
  }
  solid(x: number, z: number, hx: number, hz: number, y0: number, y1: number, angle = 0) {
    const { ca, sa, k } = this, u = x * k, w = z * k;
    this.solids.push({ x: this.ox + u * ca + w * sa, z: this.oz - u * sa + w * ca, hx: hx * k, hz: hz * k, angle: this.turn + angle, y0: this.oy + y0 * k, y1: this.oy + y1 * k });
  }
  /** A straight member with a w × h section. `thin`: goes to the wires, as what is slim anyway. */
  beam(a: V3, b: V3, w: number, h: number, col: RGB, mat: Mat = Mat.Steel, thin = false): void {
    const most = Math.max(w, h);
    if (this.wires && (thin || (most <= 0.2 && Math.hypot(...sub(b, a)) > 12 * most))) return this.wires.beam(a, b, w, h, col, mat, true);
    const d = norm(sub(b, a)), side = Math.abs(d[1]) > 0.98 ? ([1, 0, 0] as V3) : norm(crs([0, 1, 0], d)), up = crs(d, side);
    const o = (s: number, u: number): V3 => [side[0] * s * w * 0.5 + up[0] * u * h * 0.5, side[1] * s * w * 0.5 + up[1] * u * h * 0.5, side[2] * s * w * 0.5 + up[2] * u * h * 0.5];
    const ring = [o(-1, -1), o(1, -1), o(1, 1), o(-1, 1)];
    // Thin ones are kept up to a pixel wide by the shader and fade meanwhile: by the time they are dropped there is a tenth left of them.
    this.piece(() => {
      for (let k = 0; k < 4; k++) {
        const p = ring[k], q = ring[(k + 1) % 4], n = norm([p[0] + q[0], p[1] + q[1], p[2] + q[2]]);
        const id = ([[a, p], [b, p], [b, q], [a, q]] as const).map(([e, f]) => (thin ? this.vertex(e, n, col, mat, 0, 0, f) : this.vertex([e[0] + f[0], e[1] + f[1], e[2] + f[2]], n, col, mat)));
        this.i.push(id[0], id[2], id[1], id[0], id[3], id[2]);
      }
    }, most * (thin ? 12 : 1), thin);
  }
  /** A slim pole: vertices on its axis, their distance from it in `fat`. */
  private pole(o: V3, axis: 0 | 1 | 2, profile: readonly (readonly [number, number])[], col: RGB, mat: Mat, sides: number) {
    const a = (axis + 1) % 3, b = (axis + 2) % 3;
    this.piece(() => {
      const id = profile.map(([t, r]) => Array.from({ length: sides }, (_, k) => {
        const v: [number, number, number] = [o[0], o[1], o[2]], n: [number, number, number] = [0, 0, 0], g = (k / sides) * Math.PI * 2;
        v[axis] += t;
        n[a] = Math.cos(g);
        n[b] = Math.sin(g);
        return this.vertex(v, n, col, mat, 0, 0, [n[0] * r, n[1] * r, n[2] * r]);
      }));
      for (let i = 0; i + 1 < id.length; i++) for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        this.i.push(id[i][k], id[i][j], id[i + 1][j], id[i][k], id[i + 1][j], id[i + 1][k]);
      }
    }, profile.reduce((s, [, r]) => Math.max(s, r), 0) * 24, true);
  }
  /** Rings of the same number of points, skinned smoothly. `closed`: each ring joins up with itself. */
  loft(rings: readonly (readonly V3[])[], col: RGB | ((i: number, j: number) => RGB), mat: Mat | ((i: number) => Mat) = Mat.Paint, closed = true, uv?: (i: number, j: number) => readonly [number, number]) {
    const R = rings.length, N = rings[0].length, wrap = (j: number) => (closed ? (j + N) % N : Math.max(0, Math.min(N - 1, j)));
    // Which way is out: away from the middle of its own ring.
    const id: number[][] = [];
    let sum = 0;
    const normals = rings.map((r, i) =>
      r.map((p, j) => {
        const a = sub(rings[Math.min(R - 1, i + 1)][j], rings[Math.max(0, i - 1)][j]), b = sub(r[wrap(j + 1)], r[wrap(j - 1)]);
        let n = norm(crs(a, b));
        if (Math.hypot(...n) < 0.5) {
          // A pole: along the axis.
          const o = rings[i === 0 ? 1 : R - 2];
          n = norm(sub(p, [o.reduce((s, v) => s + v[0], 0) / N, o.reduce((s, v) => s + v[1], 0) / N, o.reduce((s, v) => s + v[2], 0) / N]));
          return n;
        }
        const m = r.reduce((s, v) => [s[0] + v[0] / N, s[1] + v[1] / N, s[2] + v[2] / N] as V3, [0, 0, 0] as V3), o = sub(p, m);
        sum += n[0] * o[0] + n[1] * o[1] + n[2] * o[2];
        return n;
      }),
    );
    const flip = closed && sum < 0;
    this.piece(() => {
      rings.forEach((r, i) => {
        const pole = (n: V3, j: number): V3 => {
          const a = r[0], b = r[Math.floor(N / 2)];
          return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6 && (i === 0 || i === R - 1) ? n : flip ? [-normals[i][j][0], -normals[i][j][1], -normals[i][j][2]] : n;
        };
        id.push(Array.from({ length: closed ? N + 1 : N }, (_, j) => {
          const q = j % N, t = uv?.(i, j);
          return this.vertex(r[q], pole(normals[i][q], q), typeof col === "function" ? col(i, q) : col, typeof mat === "function" ? mat(i) : mat, t?.[0], t?.[1]);
        }));
      });
      const from = this.i.length, skin = (put: number[], I: readonly number[], J: readonly number[]) => {
        for (let i = 0; i + 1 < I.length; i++)
          for (let j = 0; j + 1 < J.length; j++) {
            const a = id[I[i]][J[j]], b = id[I[i + 1]][J[j]], c = id[I[i + 1]][J[j + 1]], d = id[I[i]][J[j + 1]];
            if (flip) put.push(a, c, b, a, d, c);
            else put.push(a, b, c, a, c, d);
          }
      };
      const M = id[0].length, all = (n: number) => Array.from({ length: n }, (_, k) => k);
      skin(this.i, all(R), all(M));
      // A colour or surface that changes from ring to ring needs every ring.
      if (R * M < 12 || typeof col === "function" || typeof mat === "function") return;
      this.coarse.push({ from, to: this.i.length, levels: LEVELS.slice(1).map((_, l) => {
        const put: number[] = [], most = stray(l + 1) / this.k;
        skin(put, keep(R, (i, a, b, t) => rings[i].every((p, j) => gap(p, rings[a][j], rings[b][j], t) < most)), keep(M, (j, a, b, t) => rings.every((r) => gap(r[j % N], r[a % N], r[b % N], t) < most), closed ? Math.min(3, M - 1) : 1));
        return put;
      }) });
    });
  }
  /** A shape turned round an axis: [distance along it, radius] pairs from `o`. */
  lathe(o: V3, axis: 0 | 1 | 2, profile: readonly (readonly [number, number])[], col: RGB, mat: Mat = Mat.Paint, sides = 16) {
    const a = (axis + 1) % 3, b = (axis + 2) % 3, slim = Math.max(...profile.map((p) => p[1]));
    if (this.wires && slim <= 0.45 && profile[profile.length - 1][0] - profile[0][0] > 24 * slim) return this.wires.pole(o, axis, profile, col, mat, sides);
    this.loft(profile.map(([t, r]) => Array.from({ length: sides }, (_, k) => {
      const v: [number, number, number] = [o[0], o[1], o[2]], g = (k / sides) * Math.PI * 2;
      v[axis] += t;
      v[a] += Math.cos(g) * r;
      v[b] += Math.sin(g) * r;
      return v;
    })), col, mat);
  }
  /** Upright round shaft with a flat top. */
  drum(x: number, z: number, r0: number, r1: number, y0: number, y1: number, col: RGB, mat: Mat = Mat.Paint, sides = 16, cap = true) {
    this.piece(() => {
      this.lathe([x, 0, z], 1, [[y0, r0], [y1, r1]], col, mat, sides);
      if (cap) this.disc([x, y1, z], 1, r1, col, mat, sides);
    });
  }
  disc(o: V3, axis: 0 | 1 | 2, r: number, col: RGB, mat: Mat, sides = 16, way = 1) {
    const a = (axis + 1) % 3, b = (axis + 2) % 3, out: [number, number, number] = [0, 0, 0];
    out[axis] = way;
    this.face(Array.from({ length: sides }, (_, k) => {
      const v: [number, number, number] = [o[0], o[1], o[2]], g = (k / sides) * Math.PI * 2;
      v[a] += Math.cos(g) * r;
      v[b] += Math.sin(g) * r;
      return v;
    }), col, mat, out);
  }
  /** Rope, hose or pipe along points. */
  tube(pts: readonly V3[], r: number, col: RGB, mat: Mat = Mat.Rubber, sides = 6) {
    this.loft(pts.map((p, i) => {
      const d = norm(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)])), s = Math.abs(d[1]) > 0.98 ? ([1, 0, 0] as V3) : norm(crs([0, 1, 0], d)), u = crs(d, s);
      return Array.from({ length: sides }, (_, k) => {
        const g = (k / sides) * Math.PI * 2, c = Math.cos(g) * r, q = Math.sin(g) * r;
        return [p[0] + s[0] * c + u[0] * q, p[1] + s[1] * c + u[1] * q, p[2] + s[2] * c + u[2] * q] as V3;
      });
    }), col, mat);
  }

  // ---- decals: these go in a mesh of their own, blended over what is there.

  /** Painted line along points on the flat at height y; `half`: half its width. `dash`: [length of one repeat, painted share]. */
  line(pts: readonly (readonly [number, number])[], half: number, col: RGB, y = 0.012, dash: readonly [number, number] = [0, 0], closed = false) {
    // Drawn on a wider strip, so the shader can soften and filter its edges at any distance.
    const w = half + 0.5 + half * 2, n = pts.length;
    let s = 0;
    const put = (i: number) => {
      const p = pts[i], a = closed ? pts[(i + n - 2) % (n - 1)] : pts[Math.max(0, i - 1)], b = closed ? pts[(i + 1) % (n - 1)] : pts[Math.min(n - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      if (i > 0 && i < n - 1 && !closed) {
        // Mitre.
        const u = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, v = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
        dx = (p[0] - a[0]) / u + (b[0] - p[0]) / v;
        dz = (p[1] - a[1]) / u + (b[1] - p[1]) / v;
      }
      const l = Math.hypot(dx, dz) || 1, q = pts[Math.max(0, i - 1)];
      s += Math.hypot(p[0] - q[0], p[1] - q[1]);
      return [-1, 1].map((k) => this.vertex([p[0] - (dz / l) * w * k, y, p[1] + (dx / l) * w * k], [0, 1, 0], col, Mat.Line, w * k, s, [half, dash[0], dash[1]]));
    };
    // Its paint, not the strip it is drawn on; and as pale as it gets, a line is a line down to a tenth of a pixel.
    const wide = half * 24;
    let a: number[] = [];
    const join = (b: number[]) => {
      this.i.push(a[0], a[1], b[1], a[0], b[1], b[0]);
      a = b;
    };
    this.piece(() => {
    a = put(0);
    for (let i = 1; i < n; i++) {
      // Long straights are cut, so they bend with the Earth like the ground under them.
      const p = pts[i - 1], q = pts[i], m = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 60);
      if (m > 1 && !closed) {
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]), nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l;
        for (let j = 1; j < m; j++) {
          const x = p[0] + ((q[0] - p[0]) * j) / m, z = p[1] + ((q[1] - p[1]) * j) / m;
          const b = [-1, 1].map((k) => this.vertex([x + nx * w * k, y, z + nz * w * k], [0, 1, 0], col, Mat.Line, w * k, s + (l * j) / m, [half, dash[0], dash[1]]));
          join(b);
        }
      }
      join(put(i));
    }
    }, wide, true);
  }
  /**
   * Words on any flat surface: centre, the way they read, the way up, letter height (m). Returns the width.
   * `glow`: how much the letters shine by themselves.
   */
  text(words: string, o: V3, right: V3, up: V3, height: number, col: RGB, glow = 0, style = 0): number {
    const r = this.atlas!.word(words, style), h = height * r.tall, w = h * r.aspect, out = crs(right, up);
    const v = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): V3 => [o[0] + (right[0] * a * w + up[0] * b * h) / 2, o[1] + (right[1] * a * w + up[1] * b * h) / 2, o[2] + (right[2] * a * w + up[2] * b * h) / 2]);
    this.face(v, col, Mat.Text, out, [[r.u0, r.v0], [r.u1, r.v0], [r.u1, r.v1], [r.u0, r.v1]], [glow, 0, 0]);
    return w;
  }
  /** Hatched or worn patch on the flat. */
  patch(x: number, z: number, hx: number, hz: number, col: RGB, mat: Mat.Hatch | Mat.Scuff | Mat.Line, y = 0.01, fat: V3 = NO, angle = 0) {
    const c = Math.cos(angle), s = Math.sin(angle);
    this.face(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]): V3 => [x + a * hx * c + b * hz * s, y, z - a * hx * s + b * hz * c]), col, mat, [0, 1, 0], [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]], fat[0] || fat[1] ? fat : [hx, hz, 0]);
  }

  /** The track of a tyre through points a step apart, with the soft ends in the shader. */
  tyre(pts: readonly (readonly [number, number])[], half: number, col: RGB, y: number, seed: number) {
    const side = pts.map((_, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(-(b[1] - a[1]) / l) * half, ((b[0] - a[0]) / l) * half];
    });
    const at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    for (let i = 1; i < pts.length; i++) {
      const p = (k: number, o: number): V3 => [pts[k][0] + side[k][0] * o, y, pts[k][1] + side[k][1] * o];
      this.face([p(i - 1, -1), p(i, -1), p(i, 1), p(i - 1, 1)], col, Mat.Tyre, [0, 1, 0], [[at[i - 1], -half], [at[i], -half], [at[i], half], [at[i - 1], half]], [at[pts.length - 1], half, seed]);
    }
  }

  get vertices() {
    return this.p.length / 3;
  }
  /** The indices of all pieces, level after level (lod.ts). */
  get indices(): readonly number[] {
    return this.i;
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("aCol", new BufferAttribute(new Float32Array(this.c), 4));
    g.setAttribute("aUv", new BufferAttribute(new Float32Array(this.u), 2));
    g.setAttribute("aFat", new BufferAttribute(new Float32Array(this.f), 3));
    // As it is up close: the pieces' first level, one after the other.
    const near: number[] = [];
    for (const p of this.pieces) for (let k = 0; k < p.n[0]; k++) near.push(this.i[p.at[0] + k]);
    g.setIndex(near);
    g.computeBoundingSphere();
    return g;
  }
}
