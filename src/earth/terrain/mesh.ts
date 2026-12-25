import { BufferGeometry, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Uint16BufferAttribute, Uint8BufferAttribute, type PerspectiveCamera, type ShaderMaterial } from "three";
import { EARTH } from "../layout";
import type { Field } from "./field";

/**
 * The ground as one instanced draw: a quadtree of square patches (CDLOD, Strugar 2010), 1 m between vertices
 * underfoot and twice as much each time the distance doubles. Towards the end of its range every patch
 * slides into the shape of the next coarser one, so there is nothing to pop and no seam to crack.
 */
const CELLS = 16;
/**
 * Triangles cost twice: under MSAA every pixel an edge crosses is shaded once per triangle. Small patches with a
 * range of 6.4 make half as many triangles as 32 cells with 4.8 did, for the same metre underfoot.
 */
/** A patch may be used out to RANGE × its size. Above 4.55 neighbours never differ by more than one level. */
export const RANGE = 6.4;
export const MORPH_FROM = 0.72;
const MAX = 2400;
/** Lowest and highest ground per 512 m square of the whole map, then per 1, 2, 4 … km. */
const BLOCK = 512;

export class Patches {
  readonly mesh: Mesh;
  count = 0;
  /** Height above the highest ground nearby: nothing below can be closer than this. */
  clearance = 0;
  private data = new Float32Array(MAX * 4);
  private attr = new InstancedBufferAttribute(this.data, 4);
  private geometry = new InstancedBufferGeometry();
  private lows: Float32Array[] = [];
  private highs: Float32Array[] = [];
  private roof = new Float32Array(1);
  private roofN = 1;
  private frustum = new Frustum();
  private m = new Matrix4();
  private cx = 0;
  private cy = 0;
  private cz = 0;

  constructor(
    material: ShaderMaterial,
    /** Metres between vertices at the finest level. */
    private step: number,
  ) {
    const grid: BufferGeometry = this.geometry, n = CELLS + 1, pos = new Uint8Array(n * n * 4), idx = new Uint16Array(CELLS * CELLS * 6);
    for (let j = 0, p = 0; j < n; j++) for (let i = 0; i < n; i++, p += 4) (pos[p] = i), (pos[p + 1] = j);
    // The diagonal runs from (i+1, j) to (i, j+1): field.ts reads the same two triangles.
    for (let j = 0, p = 0; j < CELLS; j++)
      for (let i = 0; i < CELLS; i++) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        idx.set([a, c, b, b, c, d], p);
        p += 6;
      }
    grid.setAttribute("position", new Uint8BufferAttribute(pos, 4));
    grid.setIndex(new Uint16BufferAttribute(idx, 1));
    this.attr.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute("patch4", this.attr);
    this.geometry.instanceCount = 0;
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  /** Bounds for culling, from the finished heights. */
  async measure(field: Field, breathe: () => Promise<void>) {
    const n = EARTH.outerSize / BLOCK, low = new Float32Array(n * n).fill(1e9), high = new Float32Array(n * n).fill(-1e9);
    const scan = async (t: Float32Array, tn: number, size: number) => {
      const per = (BLOCK / size) * tn, blocks = size / BLOCK, first = (n - blocks) / 2;
      for (let bj = 0; bj < blocks; bj++) {
        for (let bi = 0; bi < blocks; bi++) {
          let lo = 1e9, hi = -1e9;
          const j1 = Math.min(tn - 1, (bj + 1) * per), i1 = Math.min(tn - 1, (bi + 1) * per);
          for (let j = Math.max(0, bj * per - 1); j <= j1; j++)
            for (let i = Math.max(0, bi * per - 1), c = j * tn + i; i <= i1; i++, c++) {
              const h = t[c];
              if (h < lo) lo = h;
              if (h > hi) hi = h;
            }
          const c = (first + bj) * n + first + bi;
          low[c] = lo - 3;
          high[c] = hi + 3;
        }
        await breathe();
      }
    };
    await scan(field.outer, field.outerN, EARTH.outerSize);
    await scan(field.inner, field.innerN, EARTH.innerSize);
    this.lows = [low];
    this.highs = [high];
    for (let s = n; s > 1; s >>= 1) {
      const a = this.lows[this.lows.length - 1], b = this.highs[this.highs.length - 1], h = s >> 1, l2 = new Float32Array(h * h), h2 = new Float32Array(h * h);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < h; i++) {
          const c = 2 * j * s + 2 * i;
          l2[j * h + i] = Math.min(a[c], a[c + 1], a[c + s], a[c + s + 1]);
          h2[j * h + i] = Math.max(b[c], b[c + 1], b[c + s], b[c + s + 1]);
        }
      this.lows.push(l2);
      this.highs.push(h2);
    }
    // Highest ground within a block or two, per 1 km: read smoothly it gives a clearance that never jumps.
    const src = this.highs[1], q = (this.roofN = n >> 1);
    this.roof = new Float32Array(q * q);
    for (let j = 0; j < q; j++)
      for (let i = 0; i < q; i++) {
        let hi = 0;
        for (let b = Math.max(0, j - 1); b <= Math.min(q - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(q - 1, i + 1); a++) hi = Math.max(hi, src[b * q + a]);
        this.roof[j * q + i] = hi;
      }
  }

  /** Radius around the eye known to contain no sea surface. These minima
   * already cover the interpolation footprint and have a 3 m safety margin. */
  dryRadius(x: number, z: number) {
    if (!this.lows.length || Math.max(Math.abs(x), Math.abs(z)) > EARTH.innerSize / 2 - 4 * BLOCK) return 0;
    const n = EARTH.outerSize / BLOCK, i = Math.floor(x / BLOCK), j = Math.floor(z / BLOCK);
    let radius = BLOCK * 2;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (this.lows[0][(j + dz + n / 2) * n + i + dx + n / 2] > 1) continue;
      const left = (i + dx) * BLOCK, top = (j + dz) * BLOCK;
      radius = Math.min(radius, Math.hypot(Math.max(left - x, x - left - BLOCK, 0), Math.max(top - z, z - top - BLOCK, 0)));
    }
    return Math.max(0, radius - 32);
  }

  private roofAt(x: number, z: number) {
    const n = this.roofN, u = Math.max(0, Math.min(n - 1.001, (x / EARTH.outerSize + 0.5) * n - 0.5)), v = Math.max(0, Math.min(n - 1.001, (z / EARTH.outerSize + 0.5) * n - 0.5));
    const i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * n + i, r = this.roof;
    return (r[c] * (1 - a) + r[c + 1] * a) * (1 - b) + (r[c + n] * (1 - a) + r[c + n + 1] * a) * b;
  }

  update(camera: PerspectiveCamera) {
    this.cx = camera.position.x;
    this.cy = camera.position.y;
    this.cz = camera.position.z;
    this.clearance = Math.max(0, this.cy - this.roofAt(this.cx, this.cz));
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    this.count = 0;
    this.visit(-EARTH.outerSize / 2, -EARTH.outerSize / 2, EARTH.outerSize, false);
    this.geometry.instanceCount = this.count;
    this.attr.clearUpdateRanges();
    this.attr.addUpdateRange(0, this.count * 4);
    this.attr.needsUpdate = true;
  }

  /** Nearest first, so what's in front hides what's behind before it is shaded. */
  private visit(x: number, z: number, size: number, inside: boolean) {
    const level = Math.max(0, Math.round(Math.log2(size / BLOCK))), n = this.lows[level]?.length ? EARTH.outerSize / Math.max(size, BLOCK) : 1;
    const c = Math.min(n - 1, Math.floor((z + EARTH.outerSize / 2) / Math.max(size, BLOCK))) * n + Math.min(n - 1, Math.floor((x + EARTH.outerSize / 2) / Math.max(size, BLOCK)));
    const dx = Math.max(x - this.cx, this.cx - x - size, 0), dz = Math.max(z - this.cz, this.cz - z - size, 0);
    if (!inside) {
      const fx = Math.max(Math.abs(x - this.cx), Math.abs(x + size - this.cx)), fz = Math.max(Math.abs(z - this.cz), Math.abs(z + size - this.cz));
      const bend = 1 / (2 * EARTH.curveRadius), lo = this.lows[level][c] - (fx * fx + fz * fz) * bend, hi = this.highs[level][c] - (dx * dx + dz * dz) * bend;
      inside = true;
      for (let i = 0; i < 6; i++) {
        const p = this.frustum.planes[i], a = p.normal;
        const near = a.x * (a.x > 0 ? x + size : x) + a.y * (a.y > 0 ? hi : lo) + a.z * (a.z > 0 ? z + size : z) + p.constant;
        if (near < 0) return;
        if (inside && a.x * (a.x > 0 ? x : x + size) + a.y * (a.y > 0 ? lo : hi) + a.z * (a.z > 0 ? z : z + size) + p.constant < 0) inside = false;
      }
    }
    const half = size / 2;
    if (size > CELLS * this.step && Math.max(dx, dz, this.clearance) < RANGE * half) {
      const ex = this.cx > x + half ? 1 : 0, ez = this.cz > z + half ? 1 : 0;
      this.visit(x + ex * half, z + ez * half, half, inside);
      this.visit(x + (1 - ex) * half, z + ez * half, half, inside);
      this.visit(x + ex * half, z + (1 - ez) * half, half, inside);
      this.visit(x + (1 - ex) * half, z + (1 - ez) * half, half, inside);
      return;
    }
    if (this.count >= MAX) return;
    const o = this.count++ * 4;
    this.data[o] = x;
    this.data[o + 1] = z;
    this.data[o + 2] = size / CELLS;
    this.data[o + 3] = size >= EARTH.outerSize ? 1e9 : size * RANGE;
  }

  dispose() {
    this.geometry.dispose();
  }
}
