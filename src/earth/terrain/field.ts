import { DataTexture, type Texture, type Vector3 } from "three";
import { EARTH, inland } from "../layout";
import { APRON, quay, quayTop } from "./place";

const imul = Math.imul;
function hash(x: number, y: number) {
  let h = imul(x, 0x27d4eb2d) ^ imul(y, 0x165667b1);
  h = imul(h ^ (h >>> 15), 0x85ebca6b);
  h = imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 8) / 16777216;
}
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
  const p = hash(i, j), q = hash(i + 1, j), r = hash(i, j + 1), s = hash(i + 1, j + 1);
  return 2 * (p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b) - 1;
}
const smooth = (a: number, b: number, v: number) => {
  const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/** Quay squares along a side: 32 m over the detailed square. */
const QN = EARTH.innerSize / 32;

/** Results of the last spline: slopes along x and z. Module scope so nothing is allocated. */
let gx = 0, gz = 0;

/** The baked heights on the CPU, and the same surface the vertex shader draws (see HEIGHT_GLSL). */
export class Field {
  inner = new Float32Array(1);
  outer = new Float32Array(1);
  forest = new Uint8Array(1);
  innerN = 1;
  outerN = 1;
  forestN = 1;
  /** Finest vertex spacing the mesh uses (m): crags are read on the mesh's own triangles. */
  step = 1;

  /** 32 m squares a quay runs through: only there is the question asked. */
  private quays = new Uint8Array(QN * QN);
  markQuay(x: number, z: number) {
    for (const [a, b] of [[-24, -24], [24, -24], [-24, 24], [24, 24]]) {
      const i = Math.floor((x + a) / 32 + QN / 2), j = Math.floor((z + b) / 32 + QN / 2);
      if (i >= 0 && j >= 0 && i < QN && j < QN) this.quays[j * QN + i] = 1;
    }
  }
  /** Bow Bridge's deck (terrain/parkWorks.ts), or −1e9 off it. */
  span: ((x: number, z: number) => number) | null = null;
  /** The esplanade's paving at a point (terrain/quay.ts), or −1e9 where there is none. */
  private paving(x: number, z: number) {
    const i = Math.floor(x / 32 + QN / 2), j = Math.floor(z / 32 + QN / 2);
    if (i < 0 || j < 0 || i >= QN || j >= QN || !this.quays[j * QN + i]) return -1e9;
    const d = inland(x, z);
    return d >= 0 && d < APRON - 1 && quay(x, z) > 0.5 ? quayTop(x, z) + (d < 0.75 ? 0.16 : 0.02) : -1e9;
  }

  private spline(t: Float32Array, n: number, size: number, x: number, z: number) {
    const cell = size / n, qx = x / cell + n * 0.5 - 0.5, qz = z / cell + n * 0.5 - 0.5;
    const cx = Math.floor(qx + 0.5), cz = Math.floor(qz + 0.5), u = qx - cx, v = qz - cz;
    const x0 = 0.5 * (0.5 - u) * (0.5 - u), x1 = 0.75 - u * u, x2 = 0.5 * (0.5 + u) * (0.5 + u);
    const z0 = 0.5 * (0.5 - v) * (0.5 - v), z1 = 0.75 - v * v, z2 = 0.5 * (0.5 + v) * (0.5 + v);
    const top = n - 1, ia = cx < 1 ? 0 : cx > top ? top : cx - 1, ib = cx < 0 ? 0 : cx > top ? top : cx, ic = cx < 0 ? 0 : cx >= top ? top : cx + 1;
    const ja = (cz < 1 ? 0 : cz > top ? top : cz - 1) * n, jb = (cz < 0 ? 0 : cz > top ? top : cz) * n, jc = (cz < 0 ? 0 : cz >= top ? top : cz + 1) * n;
    const a0 = t[ja + ia], a1 = t[ja + ib], a2 = t[ja + ic], b0 = t[jb + ia], b1 = t[jb + ib], b2 = t[jb + ic], c0 = t[jc + ia], c1 = t[jc + ib], c2 = t[jc + ic];
    const ra = a0 * x0 + a1 * x1 + a2 * x2, rb = b0 * x0 + b1 * x1 + b2 * x2, rc = c0 * x0 + c1 * x1 + c2 * x2;
    const d0 = u - 0.5, d1 = -2 * u, d2 = u + 0.5;
    gx = ((a0 * d0 + a1 * d1 + a2 * d2) * z0 + (b0 * d0 + b1 * d1 + b2 * d2) * z1 + (c0 * d0 + c1 * d1 + c2 * d2) * z2) / cell;
    gz = (ra * (v - 0.5) - 2 * v * rb + rc * (v + 0.5)) / cell;
    return ra * z0 + rb * z1 + rc * z2;
  }

  /** The smooth ground; leaves its slope in gx, gz. */
  private smooth(x: number, z: number) {
    const far = smooth(15800, 16300, Math.max(Math.abs(x), Math.abs(z)));
    if (far >= 1) return this.spline(this.outer, this.outerN, EARTH.outerSize, x, z);
    const h = this.spline(this.inner, this.innerN, EARTH.innerSize, x, z);
    if (far <= 0) return h;
    const sx = gx, sz = gz, o = this.spline(this.outer, this.outerN, EARTH.outerSize, x, z);
    gx = sx + (gx - sx) * far;
    gz = sz + (gz - sz) * far;
    return h + (o - h) * far;
  }

  /** One mesh vertex at the finest level: smooth ground plus crags. */
  private vertex(x: number, z: number) {
    const h = this.smooth(x, z), amp = smooth(0.42, 1.1, Math.hypot(gx, gz));
    if (amp <= 0) return h;
    const a = 1.5 * noise(x / 13, z / 13), b = 0.65 * noise((0.8 * x + 0.6 * z) / 5.3, (-0.6 * x + 0.8 * z) / 5.3);
    return h + (a + (this.step < 1.5 ? b : 0)) * amp;
  }

  height(x: number, z: number): number {
    const quay = this.paving(x, z), h = this.smooth(x, z);
    if (quay > h) return quay;
    if (this.span && x > 640 && x < 800 && z > -1260 && z < -1080) {
      const deck = this.span(x, z);
      if (deck > h) return deck;
    }
    if (gx * gx + gz * gz < 0.13) return h;
    // Steep: crags bend within a metre, so read the triangle that's drawn, not the curve it approximates.
    const s = this.step, i = Math.floor(x / s), j = Math.floor(z / s), u = x / s - i, v = z / s - j;
    const b = this.vertex((i + 1) * s, j * s), c = this.vertex(i * s, (j + 1) * s);
    if (u + v <= 1) {
      const a = this.vertex(i * s, j * s);
      return a + (b - a) * u + (c - a) * v;
    }
    const d = this.vertex((i + 1) * s, (j + 1) * s);
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  normal(x: number, z: number, out: Vector3): Vector3 {
    if (this.paving(x, z) > this.smooth(x, z)) return out.set(0, 1, 0);
    return out.set(-gx, 1, -gz).normalize();
  }

  forestAt(x: number, z: number): number {
    const n = this.forestN, q = n / EARTH.innerSize, u = x * q + n * 0.5 - 0.5, v = z * q + n * 0.5 - 0.5;
    if (!(u >= 0 && v >= 0 && u < n - 1 && v < n - 1)) return 0;
    const i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * n + i, t = this.forest;
    return ((t[c] * (1 - a) + t[c + 1] * a) * (1 - b) + (t[c + n] * (1 - a) + t[c + n + 1] * a) * b) / 255;
  }
}

export type HeightTexture = Texture | DataTexture;
