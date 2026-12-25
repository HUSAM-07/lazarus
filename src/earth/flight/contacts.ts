import { Quaternion, Vector3 } from "three";
import { BAY_FLOOR, BAY_Z, loadedInertia } from "../../ship/cargoInertia";
import { waveHeight } from "../water/waves";
import { Ground } from "../ground";
import { EARTH } from "../layout";
import type { GroundHit, GroundKind, SolidBox, Solids } from "../types";
import { clamp, HULL } from "./air";

/** Principal moments (kg·m²): pitch, yaw, roll. A 50 × 10 × 50 m box with the mass gathered inboard (×0.6). */
export const INERTIA = loadedInertia(0, new Vector3());

/** The rigid body the contacts push on. */
export interface Body {
  readonly payloadKg?: number;
  readonly momentOfInertia?: Vector3;
  position: Vector3;
  quaternion: Quaternion;
  velocity: Vector3;
  /** Body rates (rad/s). */
  angular: Vector3;
}

/**
 * Gear legs. The ship sits 0.35 m down on its oleos, and that is where the
 * model's soles are: at rest they touch the ground exactly. In the air each
 * foot hangs that much lower. Soft (≈0.8 Hz, half critically damped) for the
 * first metre, then a stop eight times stiffer.
 */
const SAG = 0.35;
const TRAVEL = 1.15;
const LEG_K = (HULL.mass * EARTH.g) / SAG;
const LEG_C = 2 * 0.5 * Math.sqrt(LEG_K * HULL.mass);
/** Sideways grip of one contact: a stiff spring to where it last held (so it stands on a slope), up to the friction limit. */
const GRIP_K = 2e6;
const GRIP_C = 3.4e5;
const HULL_K = 3e6;
const HULL_C = 5e5;

/** Friction by surface: sliding sideways, and rolling freely. Brakes reach 85 % of the first. */
const GRIP: Record<GroundKind, number> = { paved: 0.75, roof: 0.75, ground: 0.65, water: 0 };
const ROLL: Record<GroundKind, number> = { paved: 0.015, roof: 0.02, ground: 0.09, water: 0 };

/** Hull points (body frame, m): what scrapes when the gear is up, and what floats. `area`: m² of hull bottom each one stands for. */
const HULL_POINTS: readonly { at: Vector3; area: number }[] = [
  { at: new Vector3(0, -2.4, -30), area: 22 },
  { at: new Vector3(-3.5, -4.2, -14), area: 42 },
  { at: new Vector3(3.5, -4.2, -14), area: 42 },
  { at: new Vector3(0, BAY_FLOOR - .25, BAY_Z), area: 0 }, // ventral lift rail; the surrounding skin supplies buoyancy
  { at: new Vector3(-8, -4.2, 13), area: 52 },
  { at: new Vector3(8, -4.2, 13), area: 52 },
  { at: new Vector3(0, -3, 21), area: 26 },
  { at: new Vector3(-24, -1.5, 8), area: 22 },
  { at: new Vector3(24, -1.5, 8), area: 22 },
  { at: new Vector3(0, 7, 12), area: 20 },
  { at: new Vector3(0, 4.5, -14), area: 20 },
];
/** The hull as spheres, for walls (body frame, radius). All above the soles: a roof landing is the feet's business. */
const SPHERES: readonly { at: Vector3; r: number }[] = [
  { at: new Vector3(0, 0, -25), r: 5 },
  { at: new Vector3(0, 0, -8), r: 6.5 },
  { at: new Vector3(0, 1, 10), r: 7.5 },
  { at: new Vector3(-17, 0, 7), r: 5 },
  { at: new Vector3(17, 0, 7), r: 5 },
];
/** Main hull depth used by the airframe and radar datum (m). The ventral lift rail is a separate contact. */
export const BELLY = 4.2;
const RHO_WATER = 1025;

export interface WheelInput {
  /** 0 up .. 1 down and locked. */
  gear: number;
  /** 0..1 */
  brake: number;
  /** Nose legs' steering angle (rad), positive to the right. */
  steer: number;
}

/**
 * Everything solid or wet the ship can touch. `step` leaves the sum of the
 * forces in `force` (world) and `torque` (body), and what hit how hard this
 * step in `hit…` for the flight model to judge.
 */
export class Contacts {
  readonly force = new Vector3();
  readonly torque = new Vector3();
  /** Newtons on the legs, and on the hull. */
  legLoad = 0;
  hullLoad = 0;
  /** Legs on the ground this step (bits). */
  legs = 0;
  /** Whether any nose leg, any tail leg, is on the ground. */
  nose = false;
  tail = false;
  /** Hull points in the water. */
  wet = 0;
  kind: GroundKind = "ground";
  /** Closing speed (m/s) of new contacts this step: legs, hull on ground, hull on water, hull on a wall. */
  hitLeg = 0;
  hitHull = 0;
  hitWater = 0;
  hitWall = 0;
  /** Speed of hull metal scraping over ground (m/s). */
  scrape = 0;
  /** How far below the model's sole each foot has to reach to stand on the ground (m, ≥ 0): for `BellyHardware.reach`. */
  readonly reach: number[];
  readonly normal = new Vector3(0, 1, 0);

  private n: number;
  /** Per contact: where it grips, and how long since it last touched. */
  private anchors: Vector3[] = [];
  private since: number[] = [];
  private k: number[] = [];
  private c: number[] = [];
  private boxes: SolidBox[] = [];
  private boxCount = 0;
  private near = false;
  private standing = false;
  private hit: GroundHit = Ground.hit();
  private p = new Vector3();
  private r = new Vector3();
  private v = new Vector3();
  private f = new Vector3();
  private d = new Vector3();
  private side = new Vector3();
  private fore = new Vector3();
  private t = new Vector3();
  private inv = new Quaternion();

  constructor(
    private ground: Ground,
    private solids: Solids,
    private feet: Vector3[],
  ) {
    this.n = feet.length;
    this.reach = feet.map(() => 0);
    for (let i = 0; i < this.n + HULL_POINTS.length; i++) {
      this.anchors.push(new Vector3());
      this.since.push(9);
    }
    // Share the weight as the feet stand about the centre of mass, so all four sink by the same amount and she sits level.
    const zs = feet.map((f) => f.z), fore = Math.min(...zs), aft = Math.max(...zs);
    const front = aft - fore > 1 ? clamp(aft / (aft - fore), 0.1, 0.9) : 0.5;
    const nFront = Math.max(1, zs.filter((z) => z < (fore + aft) / 2).length), nAft = Math.max(1, zs.length - nFront);
    for (const z of zs) {
      const share = z < (fore + aft) / 2 ? front / nFront : (1 - front) / nAft;
      this.k.push(LEG_K * share);
      this.c.push(LEG_C * share);
    }
  }

  reset() {
    this.since.fill(9);
    this.legLoad = this.hullLoad = this.legs = this.wet = 0;
    this.reach.fill(0);
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
  }

  /** Once a frame: which buildings are in reach, and is there anything to touch at all. */
  begin(body: Body, dt: number, agl: number) {
    const reach = 45 + body.velocity.length() * dt;
    this.near = agl < 25 + reach;
    this.boxCount = this.solids.query(body.position.x, body.position.z, reach, this.boxes) || 0;
  }

  step(h: number, body: Body, w: WheelInput, time: number) {
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);
    this.standing = this.legs !== 0;
    this.legLoad = this.hullLoad = this.legs = this.wet = 0;
    this.nose = this.tail = false;
    this.hitLeg = this.hitHull = this.hitWater = this.hitWall = this.scrape = 0;
    for (let i = 0; i < this.since.length; i++) this.since[i] += h;
    if (this.boxCount > 0) this.walls(body);
    if (!this.near) return;
    this.inv.copy(body.quaternion).invert();
    if (w.gear > 0.9) for (let i = 0; i < this.n; i++) this.leg(i, body, w, h);
    for (let i = 0; i < HULL_POINTS.length; i++) this.hullPoint(i, body, time);
  }

  /** World position and velocity of a body point, into `p` and `v`; the arm stays in `r` (body frame). */
  private point(body: Body, x: number, y: number, z: number) {
    this.r.set(x, y, z);
    this.v.crossVectors(body.angular, this.r).applyQuaternion(body.quaternion).add(body.velocity);
    this.p.copy(this.r).applyQuaternion(body.quaternion).add(body.position);
  }

  /** Add the force in `f` (world) at the arm in `r` (body). */
  private push() {
    this.force.add(this.f);
    this.torque.add(this.t.crossVectors(this.r, this.d.copy(this.f).applyQuaternion(this.inv)));
  }

  private leg(i: number, body: Body, w: WheelInput, h: number) {
    const foot = this.feet[i];
    this.point(body, foot.x, foot.y - SAG, foot.z);
    const hit = this.ground.at(this.p.x, this.p.z, this.p.y + SAG, this.hit);
    if (hit.kind === "water" || !Number.isFinite(hit.y)) return void (this.reach[i] = 0);
    const n = hit.normal;
    const pen = (hit.y - this.p.y) * n.y;
    // Below where the model draws the sole: the little it hangs, or, standing on rough ground, the gap under this foot.
    const gap = SAG - pen;
    this.reach[i] = (pen > 0 || this.standing) && gap < 1.9 ? Math.max(0, gap) : 0;
    if (pen <= 0) return;
    const vn = this.v.dot(n);
    if (this.since[i] > 0.3) {
      this.hitLeg = Math.max(this.hitLeg, -vn);
      this.anchors[i].copy(this.p);
    }
    this.since[i] = 0;
    this.legs |= 1 << i;
    if (foot.z < 0) this.nose = true;
    else this.tail = true;
    this.kind = hit.kind;
    this.normal.copy(n);
    const stop = Math.max(0, pen - TRAVEL);
    // Oleos resist rebound harder than compression: no bouncing back up.
    const N = clamp(this.k[i] * (pen + 7 * stop) - this.c[i] * vn * (vn > 0 ? 1.5 : 1), 0, 5e6);
    this.legLoad += N;
    this.f.copy(n).multiplyScalar(N);

    // Which way this leg rolls: along the hull, the nose pair turned by the steering.
    const steer = foot.z < 0 ? w.steer : 0;
    this.fore.set(Math.sin(steer), 0, -Math.cos(steer)).applyQuaternion(body.quaternion);
    this.fore.addScaledVector(n, -this.fore.dot(n)).normalize();
    this.side.crossVectors(this.fore, n);
    const a = this.anchors[i];
    this.d.subVectors(this.p, a);
    let dx = this.d.dot(this.side), dz = this.d.dot(this.fore);
    const vx = this.v.dot(this.side), vz = this.v.dot(this.fore);
    const mu = GRIP[hit.kind] * N;
    // Sideways it always grips.
    let fx = -GRIP_K * dx - GRIP_C * vx;
    if (Math.abs(fx) > mu) {
      fx = Math.sign(fx) * mu;
      dx = clamp(dx, -mu / GRIP_K, mu / GRIP_K);
    }
    // Fore and aft it rolls, unless the brakes hold it.
    let fz: number;
    const hold = mu * 0.85 * w.brake;
    if (w.brake > 0.3 && Math.abs(vz) < 1.5) {
      fz = clamp(-GRIP_K * dz - GRIP_C * vz, -hold, hold);
      dz = clamp(dz, -hold / GRIP_K, hold / GRIP_K);
    } else {
      dz = 0;
      const drag = Math.max(hold, ROLL[hit.kind] * N);
      fz = -drag * clamp(vz / 0.5, -1, 1);
      // Never more than would stop it within this step.
      const most = (Math.abs(vz) * (HULL.mass + (body.payloadKg ?? 0))) / this.n / h;
      fz = clamp(fz, -most, most);
    }
    this.f.addScaledVector(this.side, fx).addScaledVector(this.fore, fz);
    a.copy(this.p).addScaledVector(this.side, -dx).addScaledVector(this.fore, -dz);
    this.push();
  }

  private hullPoint(i: number, body: Body, time: number) {
    const j = this.n + i, hp = HULL_POINTS[i];
    this.point(body, hp.at.x, hp.at.y, hp.at.z);
    const hit = this.ground.at(this.p.x, this.p.z, this.p.y, this.hit);
    if (!Number.isFinite(hit.y)) return;
    if (hit.kind === "water") {
      if (hp.area === 0) return;
      const surface = hit.y === 0 ? waveHeight(this.p.x, this.p.z, time) : hit.y;
      const depth = surface - this.p.y;
      if (depth <= 0) return;
      if (this.since[j] > 0.5) this.hitWater = Math.max(this.hitWater, -this.v.y);
      this.since[j] = 0;
      this.wet++;
      this.kind = "water";
      this.normal.set(0, 1, 0);
      // Archimedes, for a column as wide as its share of the hull and 4 m tall.
      const up = RHO_WATER * EARTH.g * hp.area * Math.min(depth, 4);
      const soak = Math.min(1, depth / 0.5) * hp.area;
      const heave = clamp(-this.v.y * (2300 + 500 * Math.abs(this.v.y)) * soak, -2e6, 2e6);
      // Sideways the hull planes: drag grows with speed but tops out near 0.5 g over the whole bottom.
      const vh = Math.hypot(this.v.x, this.v.z);
      const drag = Math.min(260 + 55 * vh, 2300 / Math.max(1, vh / 1.0)) * soak;
      this.f.set(-this.v.x * drag, up + heave, -this.v.z * drag);
      this.push();
      return;
    }
    const n = hit.normal;
    let pen = (hit.y - this.p.y) * n.y;
    if (pen <= 0) return;
    const vn = this.v.dot(n);
    const a = this.anchors[j];
    if (this.since[j] > 0.3) {
      this.hitHull = Math.max(this.hitHull, -vn);
      a.copy(this.p);
    }
    this.since[j] = 0;
    this.kind = hit.kind;
    this.normal.copy(n);
    if (pen > 1.5) {
      // Deeper than any spring should go (a crash at speed): put it back on the surface.
      body.position.addScaledVector(n, pen - 1.5);
      const into = body.velocity.dot(n);
      if (into < 0) body.velocity.addScaledVector(n, -into);
      pen = 1.5;
    }
    const N = clamp(HULL_K * pen - HULL_C * vn, 0, 6e6);
    this.hullLoad += N;
    this.f.copy(n).multiplyScalar(N);
    this.t.copy(this.v).addScaledVector(n, -vn);
    const slide = this.t.length();
    this.scrape = Math.max(this.scrape, slide);
    this.d.subVectors(this.p, a);
    this.d.addScaledVector(n, -this.d.dot(n));
    // Metal on ground: 0.45, gripped the same way as the feet.
    const mu = 0.45 * N;
    this.side.copy(this.d).multiplyScalar(-GRIP_K).addScaledVector(this.t, -GRIP_C);
    const len = this.side.length();
    if (len > mu) this.side.multiplyScalar(mu / len);
    if (this.d.length() > mu / GRIP_K) this.d.setLength(mu / GRIP_K);
    a.copy(this.p).sub(this.d);
    this.f.add(this.side);
    this.push();
  }

  /** Buildings: impulses, not springs. 30 % bounce, some of the slide lost, and a hit off-centre turns her. */
  private walls(body: Body) {
    const mass = HULL.mass + (body.payloadKg ?? 0), inertia = body.momentOfInertia ?? INERTIA;
    for (const s of SPHERES) {
      for (let i = 0; i < this.boxCount; i++) {
        const b = this.boxes[i];
        this.point(body, s.at.x, s.at.y, s.at.z);
        if (this.p.y - s.r > b.y1 || this.p.y + s.r < b.y0) continue;
        // Nearest point of the box, in the box's own frame.
        const c = Math.cos(b.angle), sn = Math.sin(b.angle), dx = this.p.x - b.x, dz = this.p.z - b.z;
        const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
        let nx = lx - clamp(lx, -b.hx, b.hx), nz = lz - clamp(lz, -b.hz, b.hz);
        let ny = this.p.y - clamp(this.p.y, b.y0, b.y1);
        let dist = Math.hypot(nx, ny, nz);
        if (dist >= s.r) continue;
        let depth: number;
        if (dist > 1e-4) {
          nx /= dist; ny /= dist; nz /= dist;
          depth = s.r - dist;
        } else {
          // Centre inside: out through the nearest face.
          const ex = b.hx - Math.abs(lx), ez = b.hz - Math.abs(lz), ey = b.y1 - this.p.y;
          nx = ny = nz = 0;
          if (ey < ex && ey < ez) ny = 1;
          else if (ex < ez) nx = Math.sign(lx) || 1;
          else nz = Math.sign(lz) || 1;
          depth = s.r + Math.min(ex, ey, ez);
        }
        const n = this.side.set(nx * c + nz * sn, ny, -nx * sn + nz * c);
        body.position.addScaledVector(n, depth);
        const vn = this.v.dot(n);
        if (vn >= 0) continue;
        this.hitWall = Math.max(this.hitWall, -vn);
        // Impulse at the arm: 1/m_eff = 1/m + (r×n)·I⁻¹(r×n).
        this.inv.copy(body.quaternion).invert();
        const rn = this.t.crossVectors(this.r, this.d.copy(n).applyQuaternion(this.inv));
        const k = 1 / mass + (rn.x * rn.x) / inertia.x + (rn.y * rn.y) / inertia.y + (rn.z * rn.z) / inertia.z;
        const J = (-vn * 1.3) / k;
        body.velocity.addScaledVector(n, J / mass);
        body.angular.x += (rn.x * J) / inertia.x;
        body.angular.y += (rn.y * J) / inertia.y;
        body.angular.z += (rn.z * J) / inertia.z;
        // Friction along the wall: up to a third of the blow.
        this.f.copy(this.v).addScaledVector(n, -vn);
        const slide = this.f.length();
        if (slide > 0.1) body.velocity.addScaledVector(this.f, -Math.min(0.5, (-vn * 0.35) / slide));
      }
    }
  }
}
