import {
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Object3D,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Hard-surface modelling helpers shared by every craft built in code: the
 * chamfered loft, bodies of revolution, and the Kit that bakes many small
 * parts into one mesh per material.
 */

export interface Section {
  z: number;
  /** half width, half height, corner chamfer, vertical offset */
  a: number;
  b: number;
  c: number;
  y?: number;
}

/**
 * Loft: skin a series of chamfered-rectangle cross-sections into one solid —
 * the bread and butter of hard-surface ship modelling. Non-indexed + per-face
 * normals gives crisp, flat panels that catch the light one facet at a time.
 */
export function loft(sections: Section[], vScale = 64): BufferGeometry {
  const ring = (s: Section) => {
    const { a, b, c } = s;
    const y = s.y ?? 0;
    // Counter-clockwise in XY so that, lofted toward +Z, faces point outward.
    return [
      [a, -b + c], [a, b - c], [a - c, b], [-a + c, b],
      [-a, b - c], [-a, -b + c], [-a + c, -b], [a - c, -b],
    ].map(([x, yy]) => [x, yy + y, s.z] as [number, number, number]);
  };
  const rings = sections.map(ring);
  const n = 8;
  const pos: number[] = [];
  const uv: number[] = [];
  const push = (p: number[], u: number, v: number) => {
    pos.push(p[0], p[1], p[2]);
    uv.push(u, v);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const r0 = rings[k], r1 = rings[k + 1];
    const v0 = r0[0][2] / vScale, v1 = r1[0][2] / vScale;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const u0 = j / n, u1 = (j + 1) / n;
      push(r0[j], u0, v0); push(r0[j1], u1, v0); push(r1[j1], u1, v1);
      push(r0[j], u0, v0); push(r1[j1], u1, v1); push(r1[j], u0, v1);
    }
  }
  // End caps (fans)
  const cap = (r: number[][], front: boolean) => {
    const cx = r.reduce((s, p) => s + p[0], 0) / n, cy = r.reduce((s, p) => s + p[1], 0) / n;
    const c = [cx, cy, r[0][2]];
    for (let j = 0; j < n; j++) {
      const a = r[j], b = r[(j + 1) % n];
      if (front) { push(c, 0.5, 0); push(b, 0.5, 0); push(a, 0.5, 0); }
      else { push(c, 0.5, 1); push(a, 0.5, 1); push(b, 0.5, 1); }
    }
  };
  cap(rings[0], true);
  cap(rings[rings.length - 1], false);

  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** Turn a lathe profile (radius, length) into a body of revolution along +Z. */
export function lathe(profile: [number, number][], segments = 28) {
  const geo = new LatheGeometry(profile.map(([r, l]) => new Vector2(r, l)), segments);
  geo.rotateX(Math.PI / 2); // lathe axis +Y → +Z
  return geo;
}

export function makeFlashTexture(): CanvasTexture {
  const s = 128;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,200,140,0.7)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new CanvasTexture(c);
}

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A bag of small parts that all share one material, baked into a single
 * mesh. The Lazarus is ~150 little boxes, pipes and fins; as separate meshes
 * that's ~150 draw calls, merged it's a handful, with identical pixels.
 */
export class Kit {
  private parts: BufferGeometry[] = [];
  private t = new Object3D();
  /** Add `geo` placed at `pos`, rotated by Euler `rot` (radians, XYZ). */
  add(geo: BufferGeometry, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) {
    this.t.position.set(...pos);
    this.t.rotation.set(...rot);
    this.t.updateMatrix();
    this.parts.push(geo.applyMatrix4(this.t.matrix));
    return this;
  }
  /** A rod (cylinder) from a to b. */
  rod(a: [number, number, number], b: [number, number, number], r: number, sides = 8) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const geo = new CylinderGeometry(r, r, len, sides);
    geo.translate(0, len / 2, 0);
    // Point the cylinder's +Y along (dx, dy, dz).
    this.t.position.set(...a);
    this.t.quaternion.setFromUnitVectors(UP, this.dir.set(dx / len, dy / len, dz / len));
    this.t.updateMatrix();
    this.parts.push(geo.applyMatrix4(this.t.matrix));
    this.t.quaternion.identity();
    return this;
  }
  private dir = new Vector3();
  bake(): BufferGeometry {
    if (this.parts.length === 0) return new BufferGeometry();
    const out = mergeGeometries(this.parts.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of this.parts) g.dispose();
    this.parts.length = 0;
    return out;
  }
  get empty() {
    return this.parts.length === 0;
  }
}
export const UP = new Vector3(0, 1, 0);
