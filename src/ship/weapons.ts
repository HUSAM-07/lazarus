import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type Scene,
} from "three";
import type { ShipGuns } from "./shipModel";
import type { FlightModel } from "./flight";
import type { Turret } from "./turret";
import type { Collider, DebrisField } from "../world/debris";
import type { MoonShape } from "../world/moon";
import type { ImpactFX } from "../fx/impacts";
import type { HitTarget } from "../game/targets";

const BOLT_SPEED = 2400; // m/s, added to the ship's own velocity
const BOLT_LIFE = 1.5; // s → ~3.6 km range
const FIRE_INTERVAL = 0.09; // s between nose shots (barrels alternate)
const HEAT_PER_SHOT = 0.045;
const COOL_RATE = 0.32; // heat/s
/** Turrets: lighter rounds, faster cycle, their own barrels and heat. */
const TURRET = { speed: 2700, interval: 0.075, heat: 0.03, cool: 0.38, tolerance: 0.035, range: 1600 };
/** Guns are angled so both streams cross this far ahead (the reticle). */
export const CONVERGENCE = 1100;

/** 1: nose cannons, 2: turrets (they pick their own targets), 3: everything on the reticle. */
export type WeaponGroup = 1 | 2 | 3;
export const GROUP_NAMES: Record<WeaponGroup, string> = { 1: "Cannons", 2: "Turrets", 3: "Linked" };

interface Bolt {
  pos: Vector3;
  prev: Vector3;
  vel: Vector3;
  life: number;
}

export interface WeaponEvents {
  /** kind: which guns; where: −1 below, 0 nose, +1 above (for panning). */
  onFire(kind: "nose" | "turret", where: number): void;
  /** `at` / `normal`: where the bolt struck (reused vectors: copy if kept); `what` it struck. */
  onHit(destroyed: boolean, target: Collider | null, at: Vector3, normal: Vector3, what: "moon" | "rock" | "shard" | "harbor"): void;
}

/** One pool of bolts drawn by one InstancedMesh (one draw call for the lot). */
class BoltPool {
  readonly bolts: Bolt[] = [];
  readonly mesh: InstancedMesh;
  constructor(scene: Scene, size: number, radius: number, length: number, color: Color) {
    const geo = new CylinderGeometry(radius, radius, length, 8, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new MeshBasicMaterial({ color, blending: AdditiveBlending, transparent: true, depthWrite: false });
    this.mesh = new InstancedMesh(geo, mat, size);
    this.mesh.frustumCulled = false;
    const hidden = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < size; i++) {
      this.bolts.push({ pos: new Vector3(), prev: new Vector3(), vel: new Vector3(), life: 0 });
      this.mesh.setMatrixAt(i, hidden);
    }
    scene.add(this.mesh);
  }
  spawn(from: Vector3, vel: Vector3) {
    const b = this.bolts.find((b) => b.life <= 0);
    if (!b) return false;
    b.pos.copy(from);
    b.prev.copy(from);
    b.vel.copy(vel);
    b.life = BOLT_LIFE;
    return true;
  }
}

/**
 * The Lazarus's guns, in three groups the pilot selects with 1 / 2 / 3.
 *
 * Bolts are drawn with an InstancedMesh per pool. Each frame a bolt moves
 * from `prev` to `pos`; we test that whole *segment* against targets, not
 * just the end point. At 2400 m/s a bolt travels 40 m per frame — more than a
 * small rock is wide — so point tests would tunnel straight through things.
 * Segment-vs-sphere is the classic fix.
 *
 * Turrets fire along their barrels, wherever the drive has got them to: a
 * round only leaves when the barrels are within ~2° of the target, so a
 * fast-slewing turret visibly catches up before it opens up.
 */
export class Weapons {
  /** Starts in combat configuration: wings fanned, like the concept art. */
  deployed = true;
  deployT = 1;
  shots = 0;
  hits = 0;
  heat = 0;
  overheated = false;
  turretHeat = 0;
  turretOverheated = false;
  group: WeaponGroup = 1;
  /** The ventral turret is locked out while the gear is down (it would hit the legs). */
  gearDown = false;

  private nose: BoltPool;
  private rounds: BoltPool;
  private cooldown = 0;
  private turretCooldown: number[];
  private barrel = 0;
  private turretBarrel = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3(1, 1, 1);
  private zAxis = new Vector3(0, 0, -1);
  private dir = new Vector3();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private aim = new Vector3();
  private hit = new Vector3();
  private normal = new Vector3();
  private inv = new Matrix4();
  private hidden = new Matrix4().makeScale(0, 0, 0);
  private auto: Collider | null = null;
  /** Other things the bolts can hit (Harbor). */
  targets: HitTarget[] = [];
  private tHit = new Vector3();
  private tNormal = new Vector3();
  private local = new Vector3();
  private autoPos = new Vector3();
  private reacquire = 0;

  constructor(
    scene: Scene,
    private guns: ShipGuns,
    private turrets: Turret[],
    private debris: DebrisField,
    private moon: MoonShape,
    private fx: ImpactFX,
    private events: WeaponEvents,
  ) {
    // Long thin glowing rods, HDR-bright so bloom makes them glow: amber for
    // the cannons, blue-white for the turrets, so you can see who is firing.
    this.nose = new BoltPool(scene, 160, 0.9, 42, new Color(1, 0.35, 0.12).multiplyScalar(9));
    this.rounds = new BoltPool(scene, 160, 0.5, 30, new Color(0.55, 0.8, 1).multiplyScalar(10));
    this.turretCooldown = turrets.map(() => 0);
  }

  toggle() {
    this.deployed = !this.deployed;
  }

  get ready() {
    return this.deployT > 0.97 && !this.overheated;
  }

  /** The heat that matters for the selected group (the hotter one when linked). */
  get groupHeat() {
    return this.group === 1 ? this.heat : this.group === 2 ? this.turretHeat : Math.max(this.heat, this.turretHeat);
  }

  get groupOverheated() {
    return this.group === 1 ? this.overheated : this.group === 2 ? this.turretOverheated : this.overheated && this.turretOverheated;
  }

  /** Back to a cold, fully loaded start (mission launch). */
  reset(combat: boolean) {
    this.deployed = combat;
    this.deployT = combat ? 1 : 0;
    this.heat = this.turretHeat = 0;
    this.overheated = this.turretOverheated = false;
    this.shots = this.hits = 0;
    this.group = 1;
  }

  /**
   * `lock`: the missile seeker's target (world), if any. The nose guns always
   * fire at the reticle; the turrets follow the group's rule.
   */
  update(dt: number, triggerHeld: boolean, flight: FlightModel, lock: Vector3 | null) {
    // Deploy / stow animation (≈0.7 s).
    const target = this.deployed ? 1 : 0;
    this.deployT += Math.sign(target - this.deployT) * Math.min(Math.abs(target - this.deployT), dt * 1.4);
    this.guns.setDeploy(this.deployT);

    // Heat management: overheat locks the guns until they cool to 35 %.
    this.heat = Math.max(0, this.heat - COOL_RATE * dt);
    if (this.overheated && this.heat < 0.35) this.overheated = false;
    this.turretHeat = Math.max(0, this.turretHeat - TURRET.cool * dt);
    if (this.turretOverheated && this.turretHeat < 0.35) this.turretOverheated = false;
    this.guns.setHeat(Math.max(this.heat, this.turretHeat));

    this.cooldown -= dt;
    if (triggerHeld && this.group !== 2 && this.ready && this.cooldown <= 0) {
      this.fire(flight);
      this.cooldown = FIRE_INTERVAL;
      this.heat += HEAT_PER_SHOT;
      if (this.heat >= 1) {
        this.heat = 1;
        this.overheated = true;
      }
    }

    // Turrets: pick a point, slew, fire when on target. With the wings folded
    // (cruise) they park facing forward.
    const reticle = this.aim.copy(flight.position).addScaledVector(flight.forward(this.tmp), CONVERGENCE);
    let point: Vector3 | null = dt > 0 && this.deployT > 0.6 ? reticle : null;
    if (point && this.group === 2) point = lock ?? this.autoTarget(dt, flight) ?? reticle;
    else if (point && this.group === 3 && lock) point = lock;
    const live = triggerHeld && this.group !== 1 && !this.turretOverheated;
    this.turrets.forEach((t, i) => {
      const stowed = t.name === "ventral" && this.gearDown;
      const err = t.track(stowed ? null : point, dt);
      this.turretCooldown[i] -= dt;
      if (!live || stowed || err > TURRET.tolerance || this.turretCooldown[i] > 0) return;
      this.turretCooldown[i] = TURRET.interval * 2; // the two barrels alternate within the cycle
      const k = this.turretBarrel++;
      const muzzle = t.muzzles[k % t.muzzles.length];
      const from = muzzle.getWorldPosition(this.tmp2);
      this.dir.copy(this.zAxis).applyQuaternion(muzzle.getWorldQuaternion(this.q));
      if (!this.rounds.spawn(from, this.dir.multiplyScalar(TURRET.speed).add(flight.velocity))) return;
      t.fire(k);
      this.shots++;
      this.turretHeat += TURRET.heat;
      if (this.turretHeat >= 1) {
        this.turretHeat = 1;
        this.turretOverheated = true;
      }
      this.events.onFire("turret", t.name === "dorsal" ? 1 : -1);
    });

    this.step(this.nose, dt);
    this.step(this.rounds, dt);
  }

  /** Turrets on their own: the nearest live rock that isn't behind us, re-picked 4× a second. */
  private autoTarget(dt: number, flight: FlightModel): Vector3 | null {
    this.reacquire -= dt;
    if (this.reacquire <= 0 || !this.auto?.alive) {
      this.reacquire = 0.25;
      const group = this.debris.group;
      const local = group.worldToLocal(this.tmp.copy(flight.position));
      const fwd = flight.forward(this.tmp2).transformDirection(this.inv.copy(group.matrixWorld).invert());
      let best: Collider | null = null;
      let bestD = TURRET.range;
      for (const c of this.debris.colliders) {
        if (!c.alive || c.smallIndex === undefined) continue;
        const dx = c.local.x - local.x, dy = c.local.y - local.y, dz = c.local.z - local.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= bestD || d < 40) continue;
        if ((dx * fwd.x + dy * fwd.y + dz * fwd.z) / d < -0.2) continue;
        best = c;
        bestD = d;
      }
      this.auto = best;
    }
    return this.auto ? this.debris.group.localToWorld(this.autoPos.copy(this.auto.local)) : null;
  }

  private fire(flight: FlightModel) {
    const i = this.barrel++ % this.guns.muzzles.length;
    const muzzle = this.guns.muzzles[i].getWorldPosition(this.tmp);
    // Aim at the convergence point straight ahead of the ship.
    const aim = this.tmp2.copy(flight.position).addScaledVector(flight.forward(this.hit), CONVERGENCE);
    const dir = aim.sub(muzzle).normalize();
    if (!this.nose.spawn(muzzle, dir.multiplyScalar(BOLT_SPEED).add(flight.velocity))) return;
    this.shots++;
    this.guns.fire(i);
    this.events.onFire("nose", 0);
  }

  private step(pool: BoltPool, dt: number) {
    const group = this.debris.group;
    for (let i = 0; i < pool.bolts.length; i++) {
      const b = pool.bolts[i];
      if (b.life <= 0) continue;
      b.life -= dt;
      b.prev.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);

      if (b.life <= 0 || this.collide(b, group)) {
        b.life = 0;
        pool.mesh.setMatrixAt(i, this.hidden);
        continue;
      }
      this.q.setFromUnitVectors(this.zAxis, this.tmp.copy(b.vel).normalize());
      this.m.compose(b.pos, this.q, this.s);
      pool.mesh.setMatrixAt(i, this.m);
    }
    pool.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Returns true if the bolt hit something (and spawns the effects). */
  private collide(b: Bolt, group: DebrisField["group"]): boolean {
    // Moon: the end point dipped below the real surface?
    const r = b.pos.length();
    if (r < this.moon.radius + 200) {
      this.normal.copy(b.pos).divideScalar(r);
      const surface = this.moon.surfaceRadius(this.normal);
      if (r < surface) {
        this.hit.copy(this.normal).multiplyScalar(surface);
        this.fx.spawn(this.hit, this.normal, false);
        this.events.onHit(false, null, this.hit, this.normal, "moon");
        return true;
      }
    }

    // Debris: segment vs sphere, in the debris group's local space.
    const a = group.worldToLocal(this.tmp.copy(b.prev));
    const e = group.worldToLocal(this.tmp2.copy(b.pos));
    const seg = e.sub(a); // reuse tmp2 as the segment vector
    const segLen2 = seg.lengthSq();
    if (segLen2 === 0) return false;
    let best: (typeof this.debris.colliders)[number] | undefined;
    let bestT = Infinity;
    for (const c of this.debris.colliders) {
      if (!c.alive) continue;
      // Closest point on segment a→a+seg to the sphere centre.
      const t = Math.max(0, Math.min(1, ((c.local.x - a.x) * seg.x + (c.local.y - a.y) * seg.y + (c.local.z - a.z) * seg.z) / segLen2));
      const dx = a.x + seg.x * t - c.local.x;
      const dy = a.y + seg.y * t - c.local.y;
      const dz = a.z + seg.z * t - c.local.z;
      if (dx * dx + dy * dy + dz * dz < c.radius * c.radius && t < bestT) {
        bestT = t;
        best = c;
      }
    }
    // Harbor (and anything else registered): nearer than the rock?
    for (const t of this.targets) {
      const f = t.segment(b.prev, b.pos, 0, this.tHit, this.tNormal);
      if (f >= 0 && (!best || f <= bestT)) {
        this.fx.spawn(this.tHit, this.tNormal, false);
        t.hit(this.tHit, this.tNormal, 1);
        this.hits++;
        this.events.onHit(false, null, this.tHit, this.tNormal, "harbor");
        return true;
      }
    }
    if (!best) return false;

    // Hit point: back the contact off to the sphere's surface along the normal.
    this.hit.copy(a).addScaledVector(seg, bestT);
    this.normal.copy(this.hit).sub(best.local).normalize();
    this.hit.copy(best.local).addScaledVector(this.normal, best.radius);
    group.localToWorld(this.hit);
    this.normal.transformDirection(group.matrixWorld);
    // A shard: the sphere is a proxy, find the rock's real surface along the bolt's path
    // (no surface there: the bolt flies on past an overhang or a cut face).
    if (best.chunk !== undefined) {
      const far = b.prev.distanceTo(b.pos) + best.radius * 2;
      if (!this.debris.surfaceHit(best, b.prev, b.pos, far, this.hit, this.normal)) return false;
    }

    const destroyed = this.debris.damage(best, 1, group.worldToLocal(this.local.copy(this.hit)));
    if (destroyed) {
      group.localToWorld(this.tmp.copy(best.local));
      this.fx.spawn(this.tmp, this.normal, true);
    } else {
      this.fx.spawn(this.hit, this.normal, false);
    }
    this.hits++;
    this.events.onHit(destroyed, best, this.hit, this.normal, best.chunk !== undefined ? "shard" : "rock");
    return true;
  }
}
