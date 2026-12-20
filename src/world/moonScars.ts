import { BufferAttribute, Vector3, type Mesh } from "three";
import { moonTint, moonVertex, type MoonSample, type MoonShape } from "./moon";
import { moonScarUniforms, SCARS } from "./rockMaterial";
import type { TerrainPatch } from "./terrainPatch";

/** Bolts landing within this distance (m) of each other count toward the same crater. */
const SPOT = 8;
/** Every this many bolts on one spot digs (deepens) a small crater there. */
const BOLTS_PER_DIG = 10;
/** Melt glow half-life (s). */
const COOL_HALF_LIFE = 6;

/**
 * Damage to the Moon's surface. The shape function (MoonShape) is the one
 * truth for collisions, the landing patch and the coarse mesh, so a crater is
 * dug there first; then the coarse mesh's vertices around it are re-sampled
 * (normals by finite differences of the same function), and the landing
 * patch rebuilds if it covers the spot. The molten floor glows through the
 * rock shader's scar uniforms and cools over half a minute.
 *
 * Missiles dig 25–35 m craters on their own; sustained gunfire on one spot
 * digs a small one and keeps deepening and widening it.
 */
export class MoonScars {
  private pos: BufferAttribute;
  private col: BufferAttribute;
  private glow: BufferAttribute;
  private nrm: BufferAttribute;
  private home: { pos: Float32Array; col: Float32Array; glow: Float32Array; nrm: Float32Array };
  /** Unit direction of every vertex (never changes: craters move vertices radially). */
  private dirs: Float32Array;
  private tint = moonTint();
  private s: MoonSample = { height: 0, glow: 0, mare: 0, fresh: 0 };
  private spots: { dir: Vector3; bolts: number }[] = [];
  private scars = moonScarUniforms.uScar.value;
  private heat = moonScarUniforms.uScarHeat.value;
  private dirty = false;
  private d = new Vector3();
  private at = new Vector3();
  private e1 = new Vector3();
  private e2 = new Vector3();
  private p0 = new Vector3();
  private p1 = new Vector3();
  private p2 = new Vector3();
  private du = new Vector3();
  private dv = new Vector3();

  constructor(
    private shape: MoonShape,
    mesh: Mesh,
    private patch: TerrainPatch,
  ) {
    const g = mesh.geometry;
    this.pos = g.getAttribute("position") as BufferAttribute;
    this.col = g.getAttribute("color") as BufferAttribute;
    this.glow = g.getAttribute("glow") as BufferAttribute;
    this.nrm = g.getAttribute("normal") as BufferAttribute;
    const arr = (a: BufferAttribute) => (a.array as Float32Array).slice();
    this.home = { pos: arr(this.pos), col: arr(this.col), glow: arr(this.glow), nrm: arr(this.nrm) };
    const P = this.pos.array as Float32Array;
    this.dirs = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) {
      const l = Math.hypot(P[i], P[i + 1], P[i + 2]);
      this.dirs[i] = P[i] / l;
      this.dirs[i + 1] = P[i + 1] / l;
      this.dirs[i + 2] = P[i + 2] / l;
    }
  }

  /**
   * Dig a crater at world point `at` on the surface: `radius` (rim, m),
   * `depth` (m), `heat` 0..1 for the melt glow. Returns false if the ground
   * there can't be dug (around Tranquility Base).
   */
  dig(at: Vector3, radius: number, depth: number, heat: number): boolean {
    at = this.at.copy(at); // the scratch vectors below may be what was passed in
    const dir = this.d.copy(at).normalize();
    if (!this.shape.addCrater(dir, radius, depth)) return false;
    this.remesh(dir, radius * 3.4 + 30);
    this.patch.touch(dir, radius * 3.4);
    this.warm(at, radius, heat);
    return true;
  }

  /** One bolt struck the ground at `at`: enough of them on one spot dig a crater. */
  bolt(at: Vector3) {
    const dir = this.d.copy(at).normalize();
    const R = this.shape.radius;
    let spot = this.spots.find((s) => s.dir.angleTo(dir) * R < SPOT);
    if (!spot) {
      if (this.spots.length >= 24) this.spots.shift();
      spot = { dir: dir.clone(), bolts: 0 };
      this.spots.push(spot);
    }
    spot.bolts++;
    // Drift the spot toward where the bolts are landing now (a strafing run drags it along).
    spot.dir.lerp(dir, 0.15).normalize();
    if (spot.bolts % BOLTS_PER_DIG === 0) {
      const grow = Math.min(1, spot.bolts / 120);
      this.dig(this.p0.copy(spot.dir).multiplyScalar(this.shape.surfaceRadius(spot.dir)), 4 + grow * 8, 1.2 + grow, 0.45);
    }
  }

  /** Light (or re-light) a melt glow at `at`. */
  private warm(at: Vector3, radius: number, heat: number) {
    let slot = -1;
    for (let i = 0; i < SCARS; i++) {
      const s = this.scars[i];
      if (this.heat[i] > 0.004 && Math.hypot(s.x - at.x, s.y - at.y, s.z - at.z) < s.w) slot = i;
    }
    if (slot < 0) {
      // The coldest slot.
      slot = 0;
      for (let i = 1; i < SCARS; i++) if (this.heat[i] < this.heat[slot]) slot = i;
      this.scars[slot].set(at.x, at.y, at.z, radius * 0.75);
      this.heat[slot] = heat;
      return;
    }
    const s = this.scars[slot];
    s.w = Math.max(s.w, radius * 0.75);
    this.heat[slot] = Math.min(1, this.heat[slot] + heat * 0.5);
  }

  /** Re-sample the coarse Moon within `reach` m of `dir`. */
  private remesh(dir: Vector3, reach: number) {
    const R = this.shape.radius;
    const cosReach = Math.cos(reach / R);
    const D = this.dirs;
    const P = this.pos.array as Float32Array;
    const C = this.col.array as Float32Array;
    const G = this.glow.array as Float32Array;
    const N = this.nrm.array as Float32Array;
    const v = this.p0;
    const eps = 6;
    for (let i = 0, k = 0; i < D.length; i += 3, k++) {
      if (D[i] * dir.x + D[i + 1] * dir.y + D[i + 2] * dir.z < cosReach) continue;
      v.set(D[i], D[i + 1], D[i + 2]);
      const r = moonVertex(this.shape, this.tint, v, this.s, C, k);
      P[i] = v.x * r;
      P[i + 1] = v.y * r;
      P[i + 2] = v.z * r;
      G[k] = this.s.glow;
      // Normal: central differences of the shape function across the vertex.
      const e1 = this.e1.crossVectors(v, Math.abs(v.y) < 0.9 ? this.p1.set(0, 1, 0) : this.p1.set(1, 0, 0)).normalize();
      const e2 = this.e2.crossVectors(v, e1);
      const du = this.surface(v, e1, eps, this.du).sub(this.surface(v, e1, -eps, this.p2));
      const dv = this.surface(v, e2, eps, this.dv).sub(this.surface(v, e2, -eps, this.p2));
      const n = du.cross(dv).normalize();
      if (n.dot(v) < 0) n.negate();
      N[i] = n.x;
      N[i + 1] = n.y;
      N[i + 2] = n.z;
    }
    this.dirty = true;
  }

  /** The surface point `off` metres along `t` from direction `v`. */
  private surface(v: Vector3, t: Vector3, off: number, out: Vector3) {
    const R = this.shape.radius;
    out.copy(v).multiplyScalar(R).addScaledVector(t, off).normalize();
    return out.multiplyScalar(this.shape.surfaceRadius(out));
  }

  update(dt: number) {
    if (this.dirty) {
      this.dirty = false;
      this.pos.needsUpdate = this.col.needsUpdate = this.glow.needsUpdate = this.nrm.needsUpdate = true;
    }
    const k = Math.pow(0.5, dt / COOL_HALF_LIFE);
    for (let i = 0; i < SCARS; i++) if (this.heat[i] > 0) this.heat[i] = this.heat[i] * k < 0.004 ? 0 : this.heat[i] * k;
  }

  /** Whole again (new mission). */
  reset() {
    this.shape.resetCraters();
    (this.pos.array as Float32Array).set(this.home.pos);
    (this.col.array as Float32Array).set(this.home.col);
    (this.glow.array as Float32Array).set(this.home.glow);
    (this.nrm.array as Float32Array).set(this.home.nrm);
    this.dirty = true;
    this.heat.fill(0);
    this.spots.length = 0;
    this.patch.reset();
  }
}
