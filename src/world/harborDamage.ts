import { BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from "three";
import { DamageMarks } from "../fx/hullDamage";
import type { Chips } from "../fx/chips";
import type { Explosions } from "../fx/explosions";
import type { HitTarget } from "../game/targets";
import type { Capsule, Harbor } from "./harbor";

/** Integrity lost per HP of damage (a bolt is 1 HP): ~450 bolts or ~5 missiles bring it down. */
const PER_HP = 0.22;
/** What happens as integrity falls. */
const BREACH = 75;
const POWER = 50;
const CRITICAL = 25;

export type HarborStage = "breach" | "power" | "critical" | "destroyed";

export interface HarborDamageEvents {
  /** Integrity crossed a threshold. */
  onStage(stage: HarborStage): void;
  /** Something blew up on the station (a tank, a section coming apart): world point, size 0..2. */
  onExplosion(at: Vector3, scale: number): void;
}

/**
 * One piece of the wreck: a group pivoting on its own centre, holding the
 * triangles of every baked mesh that fell in its part of the station.
 */
interface Section {
  group: Group;
  centre: Vector3;
  vel: Vector3;
  axis: Vector3;
  rate: number;
  capsules: Capsule[];
  /** Station-local → where that point is now (station-local), and back. */
  m: Matrix4;
  inv: Matrix4;
}

const SECTIONS = ["russian", "core", "forward", "kibo", "trussP", "trussS", "pvP1", "pvP2", "pvS1", "pvS2"] as const;

/**
 * Which part of the station a station-local point belongs to. The cuts sit
 * at real joints: PMA-1 between Zarya and Unity, Destiny's forward ring, the
 * rotary joints (±62 m) and between the PV modules (±123 m).
 */
function sectionOf(x: number, y: number, z: number): number {
  const onTruss = y > 9 || (Math.abs(x) > 18 && z > 12 && z < 40);
  if (onTruss) {
    if (x < -66) return x < -123 ? 7 : 6;
    if (x > 66) return x > 123 ? 9 : 8;
    return x < 0 ? 4 : 5;
  }
  if (z < -21) return 0;
  if (z < 37.5) return 1;
  return x > 12 ? 3 : 2;
}

/**
 * Harbor can be shot. Hits scorch its hull (the station's own damage marks)
 * and knock panels off; its integrity falls with every hit:
 *   ≤ 75 %  hull breaches: air vents from the holes as white jets that die down
 *   ≤ 50 %  power fails: strobes, nav lights and guide lamps go dark, docking refused
 *   ≤ 25 %  secondary explosions (tanks, batteries) every few seconds
 *      0    it breaks apart: a chain of explosions along the stack, then ten
 *           sections (Russian segment, US core, Harmony end, Kibo, the inner
 *           truss halves, four PV modules) drift and tumble away from the blast.
 * The wreck can still be hit (sparks, no damage). A new mission rebuilds it.
 */
export class HarborDamage implements HitTarget {
  integrity = 100;
  broken = false;
  private marks: DamageMarks;
  /** Where air is venting from: station-local point and outward normal, and how hard (0..1). */
  private vents: { p: Vector3; n: Vector3; flow: number }[] = [];
  private lastHits: { p: Vector3; n: Vector3 }[] = [];
  private sections: Section[] = [];
  private originals: Object3D[] = [];
  private job: Generator<void, void> | null = null;
  private chain: { t: number; p: Vector3; scale: number }[] = [];
  private nextPop = 0;
  private clock = 0;
  private origin = new Vector3();
  private a = new Vector3();
  private b = new Vector3();
  private p = new Vector3();
  private q = new Quaternion();
  private m = new Matrix4();

  constructor(
    private harbor: Harbor,
    private fx: Explosions,
    private chips: Chips,
    private events: HarborDamageEvents,
  ) {
    this.marks = new DamageMarks(harbor.root, harbor.damage, false, 9);
  }

  // ---------------------------------------------------------------- HitTarget

  segment(a: Vector3, b: Vector3, pad: number, point: Vector3, normal: Vector3): number {
    // Quick reject: nowhere near the station.
    const c = this.harbor.root.position;
    if (a.distanceToSquared(c) > 450 * 450 && b.distanceToSquared(c) > 450 * 450) {
      const ab = this.p.copy(b).sub(a);
      const t = Math.max(0, Math.min(1, this.a.copy(c).sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
      if (this.b.copy(a).addScaledVector(ab, t).distanceToSquared(c) > 450 * 450) return -1;
    }
    const inv = this.harbor.inverse;
    const la = this.a.copy(a).applyMatrix4(inv);
    const lb = this.b.copy(b).applyMatrix4(inv);
    let best = -1;
    if (!this.broken) best = this.test(this.harbor.colliders, la, lb, pad, point, normal, null);
    else
      for (const s of this.sections) {
        const f = this.test(s.capsules, this.p.copy(la).applyMatrix4(s.inv), this.tmpB.copy(lb).applyMatrix4(s.inv), pad, this.tp, this.tn, s);
        if (f >= 0 && (best < 0 || f < best)) {
          best = f;
          point.copy(this.tp);
          normal.copy(this.tn);
        }
      }
    if (best < 0) return -1;
    point.applyMatrix4(this.harbor.root.matrixWorld);
    normal.transformDirection(this.harbor.root.matrixWorld);
    return best;
  }
  private tmpB = new Vector3();
  private tp = new Vector3();
  private tn = new Vector3();

  /** Segment a→b (capsule frame) against capsules: first entry; point/normal written in station-local. */
  private test(caps: Capsule[], a: Vector3, b: Vector3, pad: number, point: Vector3, normal: Vector3, s: Section | null): number {
    const seg = this.segV.copy(b).sub(a);
    const len2 = seg.lengthSq();
    let best = -1;
    for (const cap of caps) {
      // Closest points between the segment and the capsule's axis.
      const axis = this.axV.copy(cap.b).sub(cap.a);
      const r = this.rV.copy(a).sub(cap.a);
      const aa = axis.lengthSq(), e = len2, f = seg.dot(r), cc = axis.dot(r), bb = axis.dot(seg);
      const den = aa * e - bb * bb;
      let t = den > 1e-9 ? Math.max(0, Math.min(1, (bb * f - cc * e) / den)) : 0; // along the axis
      let u = e > 1e-9 ? (bb * t + f) / e : 0; // along the segment
      if (u < 0 || u > 1) {
        u = Math.max(0, Math.min(1, u));
        t = Math.max(0, Math.min(1, (bb * u + cc) / aa));
      }
      const onAxis = this.cV.copy(cap.a).addScaledVector(axis, t);
      const rr = cap.r + pad;
      const d2 = this.dV.copy(a).addScaledVector(seg, u).distanceToSquared(onAxis);
      if (d2 > rr * rr) continue;
      // Back off to where the segment enters that sphere.
      const m = this.mV.copy(a).sub(onAxis);
      const bq = m.dot(seg), cq = m.lengthSq() - rr * rr;
      const disc = bq * bq - len2 * cq;
      const enter = len2 > 1e-9 && disc > 0 ? Math.max(0, (-bq - Math.sqrt(disc)) / len2) : u;
      if (best >= 0 && enter >= best) continue;
      best = enter;
      point.copy(a).addScaledVector(seg, enter);
      normal.copy(point).sub(onAxis).normalize();
      // Back onto the hull (the capsule is a little fatter than the module), then into station space.
      point.addScaledVector(normal, -pad);
      if (s) {
        point.applyMatrix4(s.m);
        normal.transformDirection(s.m);
      }
    }
    return best;
  }
  private segV = new Vector3();
  private axV = new Vector3();
  private rV = new Vector3();
  private cV = new Vector3();
  private dV = new Vector3();
  private mV = new Vector3();

  hit(point: Vector3, normal: Vector3, amount: number) {
    this.chips.spawn(point, normal, null, 1 + Math.round(Math.random() * amount), 9, 0.7, 5);
    if (this.broken) return;
    this.marks.add(point, 1.4 + amount * 0.3);
    this.remember(point, normal);
    this.harm(amount);
  }

  blast(at: Vector3, radius: number) {
    // Distance from the blast to the hull.
    const local = this.a.copy(at).applyMatrix4(this.harbor.inverse);
    let d = Infinity;
    const caps = this.broken ? [] : this.harbor.colliders;
    let nearest: Capsule | null = null;
    for (const cap of caps) {
      const ab = this.b.copy(cap.b).sub(cap.a);
      const t = Math.max(0, Math.min(1, this.p.copy(local).sub(cap.a).dot(ab) / ab.lengthSq()));
      const dist = this.p.copy(cap.a).addScaledVector(ab, t).distanceTo(local) - cap.r;
      if (dist < d) [d, nearest] = [dist, cap];
    }
    if (!nearest || d > radius) return;
    const ab = this.b.copy(nearest.b).sub(nearest.a);
    const t = Math.max(0, Math.min(1, this.p.copy(local).sub(nearest.a).dot(ab) / ab.lengthSq()));
    const axisPt = this.p.copy(nearest.a).addScaledVector(ab, t);
    const n = this.tn.copy(local).sub(axisPt).normalize();
    const hullPt = this.tp.copy(axisPt).addScaledVector(n, nearest.r - 1);
    const world = hullPt.clone().applyMatrix4(this.harbor.root.matrixWorld);
    const worldN = n.clone().transformDirection(this.harbor.root.matrixWorld);
    const k = 1 - Math.max(0, d) / radius;
    this.marks.add(world, 4 + k * 5);
    this.chips.spawn(world, worldN, null, 6 + Math.round(k * 10), 18, 1.4, 7);
    this.remember(world, worldN);
    this.harm(18 + k * 72); // 4–20 % of the station's integrity
  }

  /** Keep the last few hit points (world in, station-local stored): where breaches open. */
  private remember(point: Vector3, normal: Vector3) {
    const p = point.clone().applyMatrix4(this.harbor.inverse);
    const n = normal.clone().transformDirection(this.harbor.inverse);
    this.lastHits.push({ p, n });
    if (this.lastHits.length > 6) this.lastHits.shift();
    // Once breached, every heavy hit can hole the hull somewhere new.
    if (this.integrity <= BREACH && this.vents.length < 6 && Math.random() < 0.12) this.vents.push({ p, n, flow: 1 });
  }

  private harm(hp: number) {
    const before = this.integrity;
    this.integrity = Math.max(0, this.integrity - hp * PER_HP);
    const now = this.integrity;
    const crossed = (t: number) => before > t && now <= t;
    if (crossed(BREACH)) {
      for (const h of this.lastHits.slice(-2)) this.vents.push({ p: h.p.clone(), n: h.n.clone(), flow: 1 });
      this.events.onStage("breach");
    }
    if (crossed(POWER)) {
      this.harbor.powered = false;
      this.events.onStage("power");
    }
    if (crossed(CRITICAL)) {
      this.nextPop = this.clock + 1;
      this.events.onStage("critical");
    }
    if (now <= 0 && !this.broken) this.destroy();
  }

  // ---------------------------------------------------------------- breakup

  private destroy() {
    this.broken = true;
    this.harbor.powered = false;
    this.vents.length = 0;
    const last = this.lastHits[this.lastHits.length - 1];
    this.origin.copy(last?.p ?? new Vector3(0, 0, 0));
    // A chain of explosions running along the stack from where it was hit, then the truss.
    const spots: [number, number, number, number][] = [
      [this.origin.x, this.origin.y, this.origin.z, 1.6],
      [0, 0, 5, 1.4], [0, 0, -40, 1.2], [0, 0, 48, 1.3], [0, 17, 22, 1.1], [-62, 17, 22, 0.9], [62, 17, 22, 0.9], [0, 0, -85, 1],
    ];
    spots.sort((p, q) => Math.hypot(p[0] - this.origin.x, p[1] - this.origin.y, p[2] - this.origin.z) - Math.hypot(q[0] - this.origin.x, q[1] - this.origin.y, q[2] - this.origin.z));
    this.chain = spots.map(([x, y, z, s], i) => ({ t: this.clock + i * 0.22 + (i ? 0.1 : 0), p: new Vector3(x, y, z), scale: s }));
    this.job = this.split();
    this.events.onStage("destroyed");
  }

  /**
   * Cut every baked mesh into the sections, a few meshes per frame (the
   * opening explosions cover it). Triangles go by centroid; the pieces share
   * the original vertex buffers and get index buffers of their own.
   */
  private *split(): Generator<void, void> {
    const root = this.harbor.root;
    const sec: Section[] = SECTIONS.map(() => ({
      group: new Group(), centre: new Vector3(), vel: new Vector3(), axis: new Vector3(), rate: 0, capsules: [], m: new Matrix4(), inv: new Matrix4(),
    }));
    const weight = new Float64Array(SECTIONS.length);
    const sums = SECTIONS.map(() => new Vector3());
    const meshes: Mesh[] = [];
    root.traverse((o) => {
      const m = o as Mesh;
      // Baked parts only: they sit in the station's own frame (the docking ring and hooks don't).
      const frame = m.parent === root || m.parent === this.harbor.hull || m.parent === this.harbor.detail;
      if (m.isMesh && frame && !(m as unknown as InstancedMesh).isInstancedMesh && m.geometry.getAttribute("position").count > 300) meshes.push(m);
    });
    const pieces: { mesh: Mesh; parts: number[][] }[] = [];
    for (const mesh of meshes) {
      const g = mesh.geometry;
      const P = g.getAttribute("position").array as ArrayLike<number>;
      const index = g.getIndex()?.array as ArrayLike<number> | undefined;
      const tris = index ? index.length / 3 : P.length / 9;
      const parts: number[][] = SECTIONS.map(() => []);
      for (let t = 0; t < tris; t++) {
        const i0 = index ? index[t * 3] : t * 3, i1 = index ? index[t * 3 + 1] : t * 3 + 1, i2 = index ? index[t * 3 + 2] : t * 3 + 2;
        const x = (P[i0 * 3] + P[i1 * 3] + P[i2 * 3]) / 3;
        const y = (P[i0 * 3 + 1] + P[i1 * 3 + 1] + P[i2 * 3 + 1]) / 3;
        const z = (P[i0 * 3 + 2] + P[i1 * 3 + 2] + P[i2 * 3 + 2]) / 3;
        const k = sectionOf(x, y, z);
        parts[k].push(i0, i1, i2);
        sums[k].x += x;
        sums[k].y += y;
        sums[k].z += z;
        weight[k]++;
      }
      pieces.push({ mesh, parts });
      yield;
    }
    for (let k = 0; k < sec.length; k++) if (weight[k]) sec[k].centre.copy(sums[k]).divideScalar(weight[k]);
    for (const { mesh, parts } of pieces) {
      parts.forEach((idx, k) => {
        if (!idx.length) return;
        const g = new BufferGeometry();
        for (const [name, attr] of Object.entries(mesh.geometry.attributes)) g.setAttribute(name, attr);
        g.setIndex(idx);
        g.computeBoundingSphere();
        const m = new Mesh(g, mesh.material);
        m.position.copy(sec[k].centre).negate();
        m.castShadow = mesh.castShadow;
        m.receiveShadow = mesh.receiveShadow;
        sec[k].group.add(m);
      });
    }
    for (const cap of this.harbor.colliders) {
      const mid = this.p.copy(cap.a).add(cap.b).multiplyScalar(0.5);
      sec[sectionOf(mid.x, mid.y, mid.z)].capsules.push(cap);
    }
    // Hide the whole station; show the sections in its place, moving off.
    this.originals = [...root.children];
    for (const o of this.originals) o.visible = false;
    this.harbor.wrecked = true;
    const centre = new Vector3(0, 6, 5);
    for (const s of sec) {
      if (!s.group.children.length) continue;
      s.group.position.copy(s.centre);
      root.add(s.group);
      // Away from the blast and from the station's middle; heavy modules slowly, light arrays faster.
      const away = s.centre.clone().sub(this.origin).normalize().multiplyScalar(1.6);
      away.add(s.centre.clone().sub(centre).normalize());
      const light = Math.abs(s.centre.x) > 66;
      const nearBlast = Math.max(0.4, 1.6 - s.centre.distanceTo(this.origin) / 120);
      s.vel.copy(away.normalize()).multiplyScalar((light ? 3.5 : 1.8) * nearBlast + Math.random() * 1.5);
      s.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      s.rate = (light ? 0.05 : 0.015) + Math.random() * (light ? 0.08 : 0.03);
      this.sections.push(s);
    }
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number) {
    this.clock += dt;
    this.marks.update(dt);
    if (this.job) {
      const end = performance.now() + 4;
      while (this.job && performance.now() < end) if (this.job.next().done) this.job = null;
    }
    const world = this.harbor.root.matrixWorld;
    // The chain of explosions at the breakup.
    while (this.chain.length && this.chain[0].t <= this.clock) {
      const c = this.chain.shift()!;
      const at = c.p.clone().applyMatrix4(world);
      this.fx.blast(at, c.scale);
      this.chips.spawn(at, this.p.set(0, 0, 0), null, 14, 30, 2, 10);
      this.events.onExplosion(at, c.scale);
    }
    // Wreck: drift and tumble.
    for (const s of this.sections) {
      s.group.position.addScaledVector(s.vel, dt);
      this.q.setFromAxisAngle(s.axis, s.rate * dt);
      s.group.quaternion.premultiply(this.q);
      s.group.updateMatrix();
      s.m.multiplyMatrices(s.group.matrix, this.m.makeTranslation(-s.centre.x, -s.centre.y, -s.centre.z));
      s.inv.copy(s.m).invert();
    }
    // Venting: white jets of freezing air, weakening as the module empties (~a minute).
    for (const v of this.vents) {
      if (v.flow <= 0.02) continue;
      v.flow *= Math.exp(-dt / 25);
      if (Math.random() > v.flow * 1.2) continue;
      const p = this.a.copy(v.p).applyMatrix4(world);
      const n = this.b.copy(v.n).transformDirection(world);
      const sp = 22 + Math.random() * 18;
      this.fx.smoke.spawn(
        p.x, p.y, p.z,
        n.x * sp + (Math.random() - 0.5) * 6, n.y * sp + (Math.random() - 0.5) * 6, n.z * sp + (Math.random() - 0.5) * 6,
        { life: 1.6 + Math.random() * 1.2, size0: 1.2, size1: 9 + v.flow * 8, alpha: 0.4 * v.flow + 0.1, drag: 0, shade: 0.95 },
      );
    }
    // Critical: tanks and batteries let go every few seconds.
    if (!this.broken && this.integrity <= CRITICAL && this.clock >= this.nextPop && this.lastHits.length) {
      this.nextPop = this.clock + 2.5 + Math.random() * 3.5;
      const h = this.lastHits[Math.floor(Math.random() * this.lastHits.length)];
      const at = this.a.copy(h.p).addScaledVector(h.n, 2).applyMatrix4(world);
      this.fx.blast(at, 0.35);
      this.chips.spawn(at, this.b.copy(h.n).transformDirection(world), null, 6, 16, 1, 6);
      this.events.onExplosion(at, 0.35);
    }
  }

  /** Whole again (a new mission). */
  restore() {
    this.integrity = 100;
    this.broken = false;
    this.harbor.powered = true;
    this.vents.length = 0;
    this.lastHits.length = 0;
    this.chain.length = 0;
    this.job = null;
    this.marks.clear();
    for (const s of this.sections) {
      this.harbor.root.remove(s.group);
      for (const c of s.group.children) (c as Mesh).geometry.dispose(); // index buffers only: the vertex buffers are the station's
    }
    this.sections.length = 0;
    for (const o of this.originals) o.visible = true;
    this.originals.length = 0;
    this.harbor.wrecked = false;
  }
}
