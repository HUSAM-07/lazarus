import { BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3, type Material } from "three";

/**
 * Detail by distance, with nothing to see change. Two things at once, on one set of vertices:
 * every piece knows how wide it is, and the index runs from the widest to the narrowest, so that a frame draws only as
 * much of it as is wider than CUT pixels: things go one by one, each when it is a speck. And round shapes are indexed
 * again for LEVELS of distance, leaving out the rings and ribs that stray less than a third of a pixel there.
 */
export interface Piece {
  /** First index and count, per level. */
  at: number[];
  n: number[];
  /** Narrower side (m), and box in the ground plane's frame of the whole mesh. */
  wide: number;
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
}
/** Metres to a pixel from which each level serves (at 1890 lines and 62°: 0, 470, 900 and 1,900 m away), and how far its shapes may stray. */
export const LEVELS = [0, 0.3, 0.6, 1.2] as const;
export const stray = (level: number) => LEVELS[level] / 3;
/** Pixels: narrower than this is not drawn. */
const CUT = 1.2;

/** The pieces of one mesh, or of one part of the field: its indices sorted, and how much of them to draw. */
export class Detail {
  private levels: { index: BufferAttribute; wide: Float32Array; upto: Uint32Array }[] = [];
  readonly x0: number; readonly y0: number; readonly z0: number; readonly x1: number; readonly y1: number; readonly z1: number;
  constructor(readonly geometry: BufferGeometry, pieces: readonly Piece[], index: readonly number[], size: Uint16ArrayConstructor | Uint32ArrayConstructor) {
    const sorted = [...pieces].sort((a, b) => b.wide - a.wide), min = (k: "x0" | "y0" | "z0") => pieces.reduce((s, p) => Math.min(s, p[k]), Infinity), max = (k: "x1" | "y1" | "z1") => pieces.reduce((s, p) => Math.max(s, p[k]), -Infinity);
    (this.x0 = min("x0")), (this.y0 = min("y0")), (this.z0 = min("z0")), (this.x1 = max("x1")), (this.y1 = max("y1")), (this.z1 = max("z1"));
    for (let l = 0; l < LEVELS.length; l++) {
      // What is under the cut even at the level's nearest is left out of it.
      const list = l ? sorted.filter((p) => p.wide > LEVELS[l] * CUT) : sorted, out = new size(list.reduce((s, p) => s + p.n[l], 0)), wide = new Float32Array(list.length), upto = new Uint32Array(list.length);
      let k = 0;
      list.forEach((p, i) => {
        for (let j = 0; j < p.n[l]; j++) out[k++] = index[p.at[l] + j];
        wide[i] = p.wide;
        upto[i] = k;
      });
      this.levels.push({ index: new BufferAttribute(out, 1), wide, upto });
    }
    geometry.setIndex(this.levels[0].index);
  }
  /** `cam` in the mesh's frame; `px`: pixels per radian. False: nothing left to draw. */
  update(x: number, y: number, z: number, px: number): boolean {
    const dx = Math.max(this.x0 - x, 0, x - this.x1), dy = Math.max(this.y0 - y, 0, y - this.y1), dz = Math.max(this.z0 - z, 0, z - this.z1);
    return this.set(Math.sqrt(dx * dx + dy * dy + dz * dz) / px);
  }
  /** `pixel`: metres to a pixel at the nearest of it. */
  set(pixel: number): boolean {
    let l = LEVELS.length - 1;
    while (l && pixel < LEVELS[l]) l--;
    const { index, wide, upto } = this.levels[l], cut = pixel * CUT;
    let a = 0, b = wide.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (wide[m] >= cut) a = m + 1;
      else b = m;
    }
    if (this.geometry.index !== index) this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, a ? upto[a - 1] : 0);
    return a > 0;
  }
  /** All of it, at its best (the sun's shadow map). */
  full() {
    this.geometry.setIndex(this.levels[0].index);
    this.geometry.setDrawRange(0, Infinity);
  }
}

/** One mesh cut into parts by where its pieces stand, all on the same vertices: each part has its own distance, and is skipped when out of view. */
export function split(whole: BufferGeometry, pieces: readonly Piece[], index: readonly number[], material: Material, part: (x: number, z: number, p: Piece) => number): { mesh: Mesh; detail: Detail }[] {
  const by = new Map<number, Piece[]>(), size = whole.getAttribute("position").count > 65535 ? Uint32Array : Uint16Array;
  for (const p of pieces) {
    const k = part((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2, p), list = by.get(k);
    if (list) list.push(p);
    else by.set(k, [p]);
  }
  return [...by.values()].map((list) => {
    const g = new BufferGeometry();
    for (const [n, a] of Object.entries(whole.attributes)) g.setAttribute(n, a);
    const detail = new Detail(g, list, index, size), a = new Vector3(detail.x0, detail.y0, detail.z0), b = new Vector3(detail.x1, detail.y1, detail.z1);
    g.boundingSphere = new Sphere(a.clone().add(b).multiplyScalar(0.5), a.distanceTo(b) / 2 + 1);
    return { mesh: new Mesh(g, material), detail };
  });
}
