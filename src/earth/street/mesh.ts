import { BufferAttribute, BufferGeometry, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, type Material } from "three";
import { EARTH_LIGHT_GLSL } from "../light";

export type V3 = readonly [number, number, number];
export type RGB = readonly [number, number, number];

/**
 * A small modeller. Every vertex: position, normal, `aPaint` (colour, 0..1 sRGB-ish root so 8 bits are enough),
 * `aKind` (which surface the shader paints), `aUv` (whatever that surface needs).
 */
export class Shape {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly paint: number[] = [];
  readonly kind: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  /** What the next pieces are made of. */
  k = 0;
  c: RGB = [1, 1, 1];

  as(kind: number, colour: RGB = [1, 1, 1]) {
    this.k = kind;
    this.c = colour;
    return this;
  }
  get size() {
    return this.pos.length / 3;
  }
  v(p: V3, n: V3, u = 0, w = 0): number {
    this.pos.push(...p);
    this.nor.push(...n);
    this.paint.push(...this.c);
    this.kind.push(this.k);
    this.uv.push(u, w);
    return this.size - 1;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  /** Four corners, counter-clockwise from outside; uv runs 0..1 over them from the first corner. */
  quad(a: V3, b: V3, c: V3, d: V3, uv: readonly [number, number, number, number] = [0, 0, 1, 1]) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(n[0], n[1], n[2]) || 1, m: V3 = [n[0] / l, n[1] / l, n[2] / l];
    const o = this.v(a, m, uv[0], uv[1]);
    this.v(b, m, uv[2], uv[1]);
    this.v(c, m, uv[2], uv[3]);
    this.v(d, m, uv[0], uv[3]);
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    return this;
  }
  /** Box from corner to corner. `skip`: faces to leave out, any of "xXyYzZ" (lower case: the low side). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip = "y") {
    if (!skip.includes("X")) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    if (!skip.includes("x")) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!skip.includes("Z")) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    if (!skip.includes("z")) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    if (!skip.includes("Y")) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (!skip.includes("y")) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    return this;
  }
  /** A round bar from p to q, `sides` faces, radius r0 → r1; smooth. */
  bar(p: V3, q: V3, r0: number, r1 = r0, sides = 6, cap = false) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(d[0], d[1], d[2]) || 1, w = d.map((c) => c / l);
    const s = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let u = [s[1] * w[2] - s[2] * w[1], s[2] * w[0] - s[0] * w[2], s[0] * w[1] - s[1] * w[0]];
    const m = Math.hypot(u[0], u[1], u[2]);
    u = u.map((c) => c / m);
    const t = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]], o = this.size;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, c = Math.cos(a), e = Math.sin(a), n: V3 = [u[0] * c + t[0] * e, u[1] * c + t[1] * e, u[2] * c + t[2] * e];
      this.v([p[0] + n[0] * r0, p[1] + n[1] * r0, p[2] + n[2] * r0], n, i / sides, 0);
      this.v([q[0] + n[0] * r1, q[1] + n[1] * r1, q[2] + n[2] * r1], n, i / sides, 1);
    }
    for (let i = 0; i < sides; i++) {
      const a = o + i * 2;
      this.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    if (cap) {
      const n = w as unknown as V3, e = this.v(q, n, 0.5, 0.5);
      for (let i = 0; i <= sides; i++) {
        const k = (o + i * 2 + 1) * 3;
        this.v([this.pos[k], this.pos[k + 1], this.pos[k + 2]], n);
      }
      for (let i = 0; i < sides; i++) this.idx.push(e, e + 1 + i, e + 2 + i);
    }
    return this;
  }
  /** A round bar along many points; `round`: the last joins the first. */
  tube(pts: readonly V3[], r: number, sides = 6, round = false) {
    const m = pts.length, turn = (i: number) => pts[round ? (i + m) % m : Math.max(0, Math.min(m - 1, i))], n = round ? m + 1 : m, o = this.size;
    for (let j = 0; j < n; j++) {
      const p = turn(j), a = turn(j - 1), b = turn(j + 1), d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]) || 1, [x, y, z] = d.map((c) => c / l);
      // Across it: level where that can be told, else forwards.
      const flat = Math.hypot(x, z), u = flat > 0.05 ? [-z / flat, 0, x / flat] : [1, 0, 0], v = [u[1] * z - u[2] * y, u[2] * x - u[0] * z, u[0] * y - u[1] * x];
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2, c = Math.cos(t), e = Math.sin(t), q: V3 = [u[0] * c + v[0] * e, u[1] * c + v[1] * e, u[2] * c + v[2] * e];
        this.v([p[0] + q[0] * r, p[1] + q[1] * r, p[2] + q[2] * r], q, i / sides, j);
      }
    }
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i < sides; i++) {
      const a = o + j * (sides + 1) + i, b = a + sides + 1;
      this.idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return this;
  }
  /** A turned shape round the upright axis at (x, z): rings of [radius, y]. */
  lathe(x: number, z: number, rings: readonly (readonly [number, number])[], sides = 8, squash = 1) {
    const o = this.size, n = rings.length;
    for (let j = 0; j < n; j++) {
      const a = rings[Math.max(0, j - 1)], b = rings[Math.min(n - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nr = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        this.v([x + c * rings[j][0], rings[j][1], z - s * rings[j][0] * squash], [c * nr, ny, -s * nr], i / sides, j / (n - 1));
      }
    }
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i < sides; i++) {
      const a = o + j * (sides + 1) + i, b = a + sides + 1;
      this.idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    return this;
  }
  /**
   * Rings of the same number of points, skinned smoothly from the first to the last (counter-clockwise seen from
   * above, first ring lowest). `uv(j, i)` labels them. `open`: ring ends don't join.
   */
  skin(rings: readonly (readonly V3[])[], uv: (j: number, i: number) => readonly [number, number] = () => [0, 0]) {
    const m = rings[0].length, o = this.size, n = rings.length, acc = new Float64Array(n * m * 3);
    const faces: [number, number, number][] = [];
    for (let j = 0; j + 1 < n; j++) for (let i = 0; i < m; i++) {
      const k = (i + 1) % m;
      faces.push([j * m + i, j * m + k, (j + 1) * m + i], [(j + 1) * m + i, j * m + k, (j + 1) * m + k]);
    }
    const at = (q: number) => rings[Math.floor(q / m)][q % m];
    for (const [a, b, c] of faces) {
      const p = at(a), q = at(b), r = at(c), x = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], y = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const nn = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
      for (const v of [a, b, c]) for (let d = 0; d < 3; d++) acc[v * 3 + d] += nn[d];
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) {
      const q = (j * m + i) * 3, l = Math.hypot(acc[q], acc[q + 1], acc[q + 2]) || 1, [u, w] = uv(j, i);
      this.v(rings[j][i], [acc[q] / l, acc[q + 1] / l, acc[q + 2] / l], u, w);
    }
    for (const [a, b, c] of faces) this.idx.push(o + a, o + b, o + c);
    return this;
  }
  /** Copy another shape in, moved, turned about +y and scaled. */
  add(s: Shape, x = 0, y = 0, z = 0, turn = 0, scale = 1) {
    const o = this.size, c = Math.cos(turn), e = Math.sin(turn);
    for (let i = 0; i < s.size; i++) {
      const p = i * 3, a = s.pos[p] * scale, b = s.pos[p + 2] * scale, n = s.nor[p], m = s.nor[p + 2];
      this.pos.push(x + a * c + b * e, y + s.pos[p + 1] * scale, z - a * e + b * c);
      this.nor.push(n * c + m * e, s.nor[p + 1], -n * e + m * c);
      this.paint.push(s.paint[p], s.paint[p + 1], s.paint[p + 2]);
      this.kind.push(s.kind[i]);
      this.uv.push(s.uv[i * 2], s.uv[i * 2 + 1]);
    }
    for (const i of s.idx) this.idx.push(o + i);
    return this;
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry(), n = this.size, nor = new Int8Array(n * 4), paint = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      for (let d = 0; d < 3; d++) (nor[i * 4 + d] = Math.round(this.nor[i * 3 + d] * 127)), (paint[i * 4 + d] = Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, this.paint[i * 3 + d])))));
      paint[i * 4 + 3] = this.kind[i];
    }
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(nor, 4, true));
    g.setAttribute("aPaint", new BufferAttribute(paint, 4));
    g.setAttribute("aUv", new BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(n > 65535 ? new BufferAttribute(new Uint32Array(this.idx), 1) : new BufferAttribute(new Uint16Array(this.idx), 1));
    return g;
  }
}

/**
 * Several shapes in one mesh, so that they take one draw call. `aOf` says whose a vertex is: each instance shows one
 * shape and its vertex shader drops the others at once: a draw call (11 µs) costs more than a few hundred dropped triangles.
 */
export function together(shapes: readonly Shape[], first = 0): BufferGeometry {
  const all = new Shape(), of: number[] = [];
  shapes.forEach((s, i) => {
    all.add(s);
    while (of.length < all.size) of.push(first + i);
  });
  return all.geometry().setAttribute("aOf", new BufferAttribute(new Float32Array(of), 1));
}

/** Reading `aPaint`: colour as linear albedo, and the kind. */
export const PAINT_GLSL = /* glsl */ `
attribute vec4 aPaint;
attribute vec2 aUv;
vec3 paintOf() { vec3 c = aPaint.rgb / 255.0; return c * c; }
`;

/**
 * Haze and the shadows of clouds change over a hundred metres, and nothing on a street is that big: they are worked out
 * per vertex. At low quality so is the houses' shadow. `air(wp)` in the vertex shader; `sunAt` and `hazed` in the other.
 */
export const AIR_VERTEX = /* glsl */ `
${EARTH_LIGHT_GLSL}
varying vec3 vHaze;
varying vec3 vThin;
varying float vVeil;
void air(vec3 wp) {
  vHaze = eAerial(vec3(0.0), wp);
  vThin = eAerialAdd(vec3(1.0), wp);
#ifdef LOW
  vVeil = eSun(wp);
#else
  vVeil = eClouds(wp) * eShip(wp);
#endif
}
`;
export const AIR_FRAGMENT = /* glsl */ `
varying vec3 vHaze;
varying vec3 vThin;
varying float vVeil;
vec3 hazed(vec3 c, vec3 wp) { return c * vThin + vHaze; }
#ifdef LOW
float sunAt(vec3 wp) { return vVeil; }
#else
float sunAt(vec3 wp) { return vVeil > 0.0 ? eLand(wp) * vVeil : 0.0; }
#endif
`;

/** Instances written afresh every frame: `n` floats each, up to `most`. Fill `data` from `count · stride`, then `flush`. */
export class Crowd {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  readonly data: Float32Array;
  readonly stride: number;
  count = 0;
  /** The first so many stay from frame to frame. */
  private kept = 0;
  private fresh = true;
  private buffer: InstancedInterleavedBuffer;

  constructor(base: BufferGeometry, material: Material, readonly most: number, layout: Record<string, number>, name: string, order = -3) {
    const g = new InstancedBufferGeometry();
    for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
    g.setIndex(base.getIndex());
    this.stride = Object.values(layout).reduce((a, b) => a + b, 0);
    this.data = new Float32Array(most * this.stride);
    this.buffer = new InstancedInterleavedBuffer(this.data, this.stride);
    this.buffer.setUsage(DynamicDrawUsage);
    let at = 0;
    for (const [k, size] of Object.entries(layout)) {
      g.setAttribute(k, new InterleavedBufferAttribute(this.buffer, size, at));
      at += size;
    }
    g.instanceCount = 0;
    this.mesh = new Mesh(g, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }
  /** Where the next instance goes (−1: full). */
  next(): number {
    return this.count < this.most ? this.count++ * this.stride : -1;
  }
  /** Many at once, laid out as in `data`. */
  copy(rows: Float32Array, from: number, n: number) {
    n = Math.min(n, this.most - this.count);
    this.data.set(rows.subarray(from * this.stride, (from + n) * this.stride), this.count * this.stride);
    this.count += n;
  }
  /** Start over: nothing is kept. */
  open() {
    this.count = this.kept = 0;
    this.fresh = true;
  }
  /** What is in it now stays, and goes to the GPU once, until `open`. */
  hold() {
    this.kept = this.count;
  }
  flush() {
    const g = this.mesh.geometry, b = this.buffer, from = this.fresh || b.updateRanges.length ? 0 : this.kept; // still waiting for a frame that draws it: all of it again
    g.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > from) {
      b.clearUpdateRanges();
      b.addUpdateRange(from * this.stride, (this.count - from) * this.stride);
      b.needsUpdate = true;
    }
    this.fresh = false;
    this.count = this.kept;
  }
  dispose() {
    this.mesh.geometry.dispose();
  }
}
