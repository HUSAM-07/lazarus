import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import type { UV } from "./atlas";

/**
 * Geometry for the interior, written straight into flat arrays: quads with an
 * atlas rectangle each, boxes and rods, with a per-vertex tint. `bake()` then
 * lights every vertex once from the module's light fixtures (baked lighting:
 * no per-pixel lights at all at run time, the material is unlit).
 */
export type V3 = [number, number, number];

export interface Lamp {
  p: Vector3;
  /** Intensity; colour is applied by the tint. */
  i: number;
  /** Reach (m): falloff 1 / (1 + (d / reach)²). */
  reach: number;
}

const A = new Vector3(), B = new Vector3(), C = new Vector3(), D = new Vector3(), N = new Vector3(), T = new Vector3();

export class MeshBuilder {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  tint: number[] = [];
  private tr = 1;
  private tg = 1;
  private tb = 1;

  get empty() {
    return this.pos.length === 0;
  }

  /** Tint for the following parts (linear RGB multipliers on the texture). */
  color(r: number, g = r, b = r) {
    this.tr = r;
    this.tg = g;
    this.tb = b;
    return this;
  }

  private vert(p: Vector3, n: Vector3, u: number, v: number) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.tint.push(this.tr, this.tg, this.tb);
  }

  /**
   * Quad a → b → c → d, counter-clockwise seen from the side it faces.
   * The atlas rectangle maps a = (u0, v0), b = (u1, v0), c = (u1, v1), d = (u0, v1).
   */
  quad(a: V3 | Vector3, b: V3 | Vector3, c: V3 | Vector3, d: V3 | Vector3, r: UV) {
    set(A, a), set(B, b), set(C, c), set(D, d);
    N.subVectors(B, A).cross(T.subVectors(D, A)).normalize();
    this.vert(A, N, r[0], r[1]);
    this.vert(B, N, r[2], r[1]);
    this.vert(C, N, r[2], r[3]);
    this.vert(A, N, r[0], r[1]);
    this.vert(C, N, r[2], r[3]);
    this.vert(D, N, r[0], r[3]);
    return this;
  }

  /** Axis-aligned box, faces outward (`inward` flips them: a room you stand inside). */
  box(min: V3, max: V3, r: UV, inward = false, skip = "") {
    const [x0, y0, z0] = min, [x1, y1, z1] = max;
    const f = (name: string, a: V3, b: V3, c: V3, d: V3) => {
      if (skip.includes(name)) return;
      if (inward) this.quad(d, c, b, a, r);
      else this.quad(a, b, c, d, r);
    };
    f("+x", [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    f("-x", [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    f("+y", [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    f("-y", [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    f("+z", [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    f("-z", [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    return this;
  }

  /** Box centred at `c` with half sizes `h`. */
  cbox(c: V3, h: V3, r: UV, skip = "") {
    return this.box([c[0] - h[0], c[1] - h[1], c[2] - h[2]], [c[0] + h[0], c[1] + h[1], c[2] + h[2]], r, false, skip);
  }

  /** A prism rod from a to b (handrails, cables, struts). */
  rod(a: V3, b: V3, radius: number, r: UV, sides = 6) {
    const pa = new Vector3(...a), pb = new Vector3(...b);
    const axis = pb.clone().sub(pa).normalize();
    const ref = Math.abs(axis.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const u = new Vector3().crossVectors(axis, ref).normalize();
    const w = new Vector3().crossVectors(axis, u);
    const ring = (c: Vector3, k: number) => c.clone().addScaledVector(u, Math.cos(k) * radius).addScaledVector(w, Math.sin(k) * radius);
    for (let i = 0; i < sides; i++) {
      const k0 = (i / sides) * Math.PI * 2, k1 = ((i + 1) / sides) * Math.PI * 2;
      this.quad(ring(pa, k0), ring(pa, k1), ring(pb, k1), ring(pb, k0), r);
    }
    return this;
  }

  /** A sagging cable through points (a few rod segments). */
  cable(points: V3[], radius: number, r: UV) {
    for (let i = 1; i < points.length; i++) this.rod(points[i - 1], points[i], radius, r, 4);
    return this;
  }

  /**
   * Bake: each vertex gets tint × (ambient + Σ lamps · Lambert · falloff), with
   * a soft occlusion term toward the corners of the module (`occlusion(p)` in 0..1).
   */
  bake(lamps: Lamp[], ambient: number, occlusion?: (p: Vector3) => number): BufferGeometry {
    const n = this.pos.length / 3;
    const col = new Float32Array(n * 3);
    const p = new Vector3(), nn = new Vector3(), l = new Vector3();
    for (let i = 0; i < n; i++) {
      p.fromArray(this.pos, i * 3);
      nn.fromArray(this.nor, i * 3);
      let light = ambient;
      for (const lamp of lamps) {
        l.subVectors(lamp.p, p);
        const d = l.length();
        if (d > lamp.reach * 4) continue;
        const lambert = d < 1e-3 ? 1 : Math.max(0, nn.dot(l) / d) * 0.85 + 0.15;
        light += (lamp.i * lambert) / (1 + (d / lamp.reach) ** 2);
      }
      if (occlusion) light *= occlusion(p);
      col[i * 3] = this.tint[i * 3] * light;
      col[i * 3 + 1] = this.tint[i * 3 + 1] * light;
      col[i * 3 + 2] = this.tint[i * 3 + 2] * light;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.tint = [];
    return g;
  }
}

function set(v: Vector3, a: V3 | Vector3) {
  if (Array.isArray(a)) v.set(a[0], a[1], a[2]);
  else v.copy(a);
}
