import { BufferAttribute, BufferGeometry } from "three";
import type { SolidBox } from "../types";

/** Surface kinds of one-off structures (bridge, cranes, hangars, boats). */
export const enum Mat {
  Matte = 0,
  Metal = 1,
  Glass = 2,
  Concrete = 3,
  Glow = 4,
  /** White steel with rows of windows (ships, terminal). */
  Hull = 5,
  Pitch = 6,
  Seats = 7,
  /** Sheet metal with ribs. */
  Ribbed = 8,
}
export type RGB = readonly [number, number, number];
type V3 = readonly [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crs = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Builds one merged mesh of flat-shaded pieces, and notes what is solid. Frame: x along (cos a, −sin a) like three.js and SolidBox. */
export class Mason {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private f: number[] = [];
  private i: number[] = [];
  readonly solids: SolidBox[] = [];
  /** Local frame: every point goes through it. */
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private ca = 1;
  private sa = 0;
  private turn = 0;

  at(x: number, y: number, z: number, angle = 0): this {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.turn = angle;
    this.ca = Math.cos(angle);
    this.sa = Math.sin(angle);
    return this;
  }
  private put(v: V3, n: V3, col: RGB, mat: Mat, fat: V3 = [0, 0, 0]) {
    const { ca, sa } = this;
    this.p.push(this.ox + v[0] * ca + v[2] * sa, this.oy + v[1], this.oz - v[0] * sa + v[2] * ca);
    this.n.push(n[0] * ca + n[2] * sa, n[1], -n[0] * sa + n[2] * ca);
    this.f.push(fat[0] * ca + fat[2] * sa, fat[1], -fat[0] * sa + fat[2] * ca);
    this.c.push(col[0], col[1], col[2], mat);
    return this.p.length / 3 - 1;
  }
  /** A flat face, corners counter-clockwise seen from outside. */
  face(v: readonly V3[], col: RGB, mat: Mat = Mat.Matte, out?: V3) {
    let n = norm(crs(sub(v[1], v[0]), sub(v[2], v[0])));
    if (Math.hypot(...n) < 0.5 && v[3]) n = norm(crs(sub(v[2], v[0]), sub(v[3], v[0])));
    if (out && n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) (n = [-n[0], -n[1], -n[2]]), (v = [...v].reverse());
    const k = v.map((q) => this.put(q, n, col, mat));
    for (let j = 1; j + 1 < k.length; j++) this.i.push(k[0], k[j], k[j + 1]);
  }
  /** Eight corners: bottom ring then top ring, both in the same order. */
  hexa(b: readonly V3[], t: readonly V3[], col: RGB, mat: Mat = Mat.Matte, top: RGB = col) {
    const m: [number, number, number] = [0, 0, 0];
    for (const v of [...b, ...t]) (m[0] += v[0] / (b.length * 2)), (m[1] += v[1] / (b.length * 2)), (m[2] += v[2] / (b.length * 2));
    const away = (vs: readonly V3[]): V3 => {
      const c: [number, number, number] = [0, 0, 0];
      for (const v of vs) (c[0] += v[0] / vs.length), (c[1] += v[1] / vs.length), (c[2] += v[2] / vs.length);
      return sub(c, m);
    };
    for (let k = 0; k < b.length; k++) {
      const j = (k + 1) % b.length, q = [b[k], b[j], t[j], t[k]];
      this.face(q, col, mat, away(q));
    }
    this.face(t, top, mat, away(t));
    this.face(b, col, mat, away(b));
  }
  /** Upright box: centre, half-sizes, from y0 to y1; `solid` to collide with it. */
  box(x: number, z: number, hx: number, hz: number, y0: number, y1: number, col: RGB, mat: Mat = Mat.Matte, solid = false) {
    const r = (y: number): V3[] => [[x - hx, y, z - hz], [x + hx, y, z - hz], [x + hx, y, z + hz], [x - hx, y, z + hz]];
    this.hexa(r(y0), r(y1), col, mat);
    if (solid) this.solid(x, z, hx, hz, y0, y1);
  }
  solid(x: number, z: number, hx: number, hz: number, y0: number, y1: number, angle = 0) {
    const { ca, sa } = this;
    this.solids.push({ x: this.ox + x * ca + z * sa, z: this.oz - x * sa + z * ca, hx, hz, angle: this.turn + angle, y0: this.oy + y0, y1: this.oy + y1 });
  }
  /** A straight member from a to b with a w × h section. `thin`: never drawn narrower than a pixel. */
  beam(a: V3, b: V3, w: number, h: number, col: RGB, mat: Mat = Mat.Metal, thin = false) {
    const d = norm(sub(b, a)), side = Math.abs(d[1]) > 0.98 ? ([1, 0, 0] as V3) : norm(crs([0, 1, 0], d)), up = crs(d, side);
    const o = (s: number, u: number): V3 => [side[0] * s * w * 0.5 + up[0] * u * h * 0.5, side[1] * s * w * 0.5 + up[1] * u * h * 0.5, side[2] * s * w * 0.5 + up[2] * u * h * 0.5];
    const ring = [o(-1, -1), o(1, -1), o(1, 1), o(-1, 1)];
    for (let k = 0; k < 4; k++) {
      const p = ring[k], q = ring[(k + 1) % 4], n = norm([p[0] + q[0], p[1] + q[1], p[2] + q[2]]);
      const v = [[a, p], [b, p], [b, q], [a, q]] as const;
      const id = v.map(([e, f]) => (thin ? this.put(e, n, col, mat, f) : this.put([e[0] + f[0], e[1] + f[1], e[2] + f[2]], n, col, mat)));
      this.i.push(id[0], id[1], id[2], id[0], id[2], id[3]);
    }
  }
  /** Round (or n-sided) shaft; radii at foot and top. */
  drum(x: number, z: number, r0: number, r1: number, y0: number, y1: number, col: RGB, mat: Mat = Mat.Matte, sides = 20, cap = true) {
    const rim = (r: number, y: number, k: number): V3 => [x + Math.cos((k / sides) * Math.PI * 2) * r, y, z + Math.sin((k / sides) * Math.PI * 2) * r];
    const slope = (r0 - r1) / (y1 - y0 || 1);
    for (let k = 0; k < sides; k++) {
      const id = [[k, 0], [k + 1, 0], [k + 1, 1], [k, 1]].map(([j, t]) => {
        const a = (j / sides) * Math.PI * 2;
        return this.put(rim(t ? r1 : r0, t ? y1 : y0, j), norm([Math.cos(a), slope, Math.sin(a)]), col, mat);
      });
      this.i.push(id[0], id[2], id[1], id[0], id[3], id[2]);
    }
    if (cap) this.face(Array.from({ length: sides }, (_, k) => rim(r1, y1, k)), col, mat, [0, 1, 0]);
  }
  get empty() {
    return this.i.length === 0;
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("aCol", new BufferAttribute(new Float32Array(this.c), 4));
    g.setAttribute("aFat", new BufferAttribute(new Float32Array(this.f), 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}
