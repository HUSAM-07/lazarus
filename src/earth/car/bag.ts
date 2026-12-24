import { settle, thin, type Field, type Skin } from "./solid";

/** What a face is, beyond colour and roughness (the shader's `vKind`). */
export const KIND = {
  Plain: 0, Paint: 1, Beam: 2, Blade: 3, Turn: 4, Tail: 5, Stop: 6, Reverse: 7, Screen: 8, Plate: 9, Grille: 10, Leather: 11, Spoke: 12, Blur: 13, Mirror: 14, Tread: 15, Carbon: 16, Disc: 17, Carpet: 18, Glass: 19, Lens: 20,
} as const;
export interface Look { c: readonly [number, number, number]; rough: number; metal?: number; kind?: number }
/** Geometry ready to upload: `look` is colour (square root of linear) and kind, `par` roughness, metal, sky seen, free; `uv` a pair of distances to lines (m), or a place on a picture. */
export interface Part { p: Float32Array; n: Int16Array; look: Uint8Array; par: Uint8Array; uv: Float32Array; i: Uint32Array }

const N = [0, 0, 0];
/** Collects faces into one mesh. */
export class Bag {
  p: number[] = [];
  n: number[] = [];
  look: number[] = [];
  par: number[] = [];
  uv: number[] = [];
  i: number[] = [];

  /**
   * Add a skin. `both`: its mirror image in x = 0 as well. `uv(x, y, z)` fills the pair. Faces are wound to agree with
   * their normals, so nobody upstream has to care which way round a triangle was cut.
   */
  add(s: Skin, n: readonly number[], look: Look, both = false, uv?: (x: number, y: number, z: number) => readonly [number, number]) {
    if (s.i.length > 600) {
      const fine = look.kind === KIND.Paint || look.kind === KIND.Glass, line = (v: number) => Math.abs(v) < 0.022;
      const q = thin(s, n, fine ? 0.00025 : 0.0009, fine ? 0.9993 : 0.975, (v) => {
        const at = uv?.(s.p[v * 3], s.p[v * 3 + 1], s.p[v * 3 + 2]);
        return !!at && look.kind !== KIND.Grille && (line(at[0]) || line(at[1]));
      });
      (s = q.s), (n = q.n);
    }
    for (const m of both ? [1, -1] : [1]) {
      const base = this.p.length / 3, c = look.c.map((v) => Math.round(255 * Math.sqrt(v)));
      for (let k = 0; k < s.p.length; k += 3) {
        const x = s.p[k] * m, y = s.p[k + 1], z = s.p[k + 2], q = uv?.(x, y, z);
        this.p.push(x, y, z);
        this.n.push(n[k] * m, n[k + 1], n[k + 2]);
        this.look.push(c[0], c[1], c[2], look.kind ?? 0);
        this.par.push(Math.round(255 * look.rough), Math.round(255 * (look.metal ?? 0)), 255, 0);
        this.uv.push(q ? q[0] : 1, q ? q[1] : 1);
      }
      for (let k = 0; k < s.i.length; k += 3) {
        const a = s.i[k] + base, b = s.i[k + 1] + base, d = s.i[k + 2] + base;
        if (this.facing(a, b, d) >= 0) this.i.push(a, b, d);
        else this.i.push(a, d, b);
      }
    }
    return this;
  }
  private facing(a: number, b: number, c: number) {
    const { p, n } = this, ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    for (let k = 0; k < 3; k++) N[k] = n[a * 3 + k] + n[b * 3 + k] + n[c * 3 + k];
    return (uy * vz - uz * vy) * N[0] + (uz * vx - ux * vz) * N[1] + (ux * vy - uy * vx) * N[2];
  }
  part(): Part {
    const n = new Int16Array((this.n.length / 3) * 4);
    for (let k = 0, q = 0; k < this.n.length; k += 3, q += 4) for (let e = 0; e < 3; e++) n[q + e] = Math.round(32767 * this.n[k + e]);
    return { p: new Float32Array(this.p), n, look: new Uint8Array(this.look), par: new Uint8Array(this.par), uv: new Float32Array(this.uv), i: new Uint32Array(this.i) };
  }
}

/** The side of a hole: from its rim along `by`, turned to face into the hole (`d` < 0 there). */
export function wall(s: Skin, rim: readonly number[], by: (x: number, y: number, z: number) => readonly [number, number, number], d: Field): { s: Skin; n: number[] } {
  const id = new Map<number, number>(), out: Skin = { p: [], i: [] }, n: number[] = [], E = 1e-3;
  const at = (v: number) => {
    const had = id.get(v);
    if (had !== undefined) return had;
    const x = s.p[v * 3], y = s.p[v * 3 + 1], z = s.p[v * 3 + 2], [bx, by_, bz] = by(x, y, z), l = Math.hypot(bx, by_, bz) || 1;
    let gx = d(x - E, y, z) - d(x + E, y, z), gy = d(x, y - E, z) - d(x, y + E, z), gz = d(x, y, z - E) - d(x, y, z + E);
    const k = (gx * bx + gy * by_ + gz * bz) / (l * l);
    (gx -= bx * k), (gy -= by_ * k), (gz -= bz * k);
    const g = Math.hypot(gx, gy, gz) || 1, q = out.p.length / 3;
    out.p.push(x, y, z, x + bx, y + by_, z + bz);
    n.push(gx / g, gy / g, gz / g, gx / g, gy / g, gz / g);
    id.set(v, q);
    return q;
  };
  for (let k = 0; k < rim.length; k += 2) {
    const a = at(rim[k]), b = at(rim[k + 1]);
    out.i.push(a, b, b + 1, a, b + 1, a + 1);
  }
  return { s: out, n };
}
/** The same skin moved: the floor of a recess. */
export const shifted = (s: Skin, by: (x: number, y: number, z: number) => readonly [number, number, number]): Skin => {
  const p = s.p.slice();
  for (let k = 0; k < p.length; k += 3) {
    const d = by(p[k], p[k + 1], p[k + 2]);
    for (let e = 0; e < 3; e++) p[k + e] += d[e];
  }
  return { p, i: s.i };
};
export const flipped = (n: readonly number[]) => n.map((v) => -v);
/** Settle every point of a skin on another field, where `near` says so. */
export function resettle(f: Field, s: Skin, near: (x: number, y: number, z: number) => boolean) {
  for (let k = 0; k < s.p.length; k += 3) if (near(s.p[k], s.p[k + 1], s.p[k + 2])) settle(f, s.p, k, 4);
}

/** Turned on a lathe about the x axis: profile of [radius, x], its outside on the left as you go (so a face towards +x runs inwards), with a crease where a point is given twice. */
export function lathe(profile: readonly (readonly [number, number])[], seg: number): { s: Skin; n: number[] } {
  const s: Skin = { p: [], i: [] }, n: number[] = [];
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, x0] = profile[k], [r1, x1] = profile[k + 1], l = Math.hypot(r1 - r0, x1 - x0);
    if (l < 1e-6) continue;
    // Smooth across a joint unless the angle is sharp or the point is doubled.
    const nr = (x1 - x0) / l, nx = -(r1 - r0) / l;
    const blend = (j: number): [number, number] => {
      const a = profile[j], b = profile[j + 1];
      if (!a || !b) return [nr, nx];
      const q = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (q < 1e-6) return [nr, nx];
      const ar = (b[1] - a[1]) / q, ax = -(b[0] - a[0]) / q;
      if (ar * nr + ax * nx < 0.72) return [nr, nx];
      const m = Math.hypot(ar + nr, ax + nx);
      return [(ar + nr) / m, (ax + nx) / m];
    };
    const [ar, ax] = blend(k - 1), [br, bx] = blend(k + 1), base = s.p.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * 2 * Math.PI, c = Math.cos(t), z = Math.sin(t);
      s.p.push(x0, r0 * c, r0 * z, x1, r1 * c, r1 * z);
      n.push(ax, ar * c, ar * z, bx, br * c, br * z);
      if (i < seg) s.i.push(base + 2 * i, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i, base + 2 * i + 3, base + 2 * i + 2);
    }
  }
  return { s, n };
}

/** Parts put at their places and welded on a grid of `cell` metres: points sharing a cell become their average, triangles that collapse or repeat go. For silhouettes. */
export function coarse(parts: readonly (readonly [Part, number, number, number])[], cell: number): Part {
  const id = new Map<number, number>(), sum: number[] = [], count: number[] = [], i: number[] = [], seen = new Set<string>();
  for (const [part, dx, dy, dz] of parts) {
    const at = new Uint32Array(part.p.length / 3);
    for (let k = 0; k < at.length; k++) {
      const x = part.p[k * 3] + dx, y = part.p[k * 3 + 1] + dy, z = part.p[k * 3 + 2] + dz, key = (Math.floor(x / cell) + 512) * 1048576 + (Math.floor(y / cell) + 512) * 1024 + Math.floor(z / cell) + 512;
      let q = id.get(key);
      if (q === undefined) id.set(key, (q = count.length)), count.push(0), sum.push(0, 0, 0);
      count[q]++, (sum[q * 3] += x), (sum[q * 3 + 1] += y), (sum[q * 3 + 2] += z);
      at[k] = q;
    }
    for (let k = 0; k < part.i.length; k += 3) {
      const a = at[part.i[k]], b = at[part.i[k + 1]], c = at[part.i[k + 2]];
      if (a === b || b === c || c === a) continue;
      const key = [a, b, c].sort((u, v) => u - v).join();
      if (!seen.has(key)) seen.add(key), i.push(a, b, c);
    }
  }
  return { p: new Float32Array(sum.map((v, k) => v / count[Math.floor(k / 3)])), n: new Int16Array(0), look: new Uint8Array(0), par: new Uint8Array(0), uv: new Float32Array(0), i: new Uint32Array(i) };
}
