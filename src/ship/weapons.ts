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
import type { Collider, DebrisField } from "../world/debris";
import type { MoonShape } from "../world/moon";
import type { ImpactFX } from "../fx/impacts";

const MAX_BOLTS = 160;
const BOLT_SPEED = 2400; // m/s, added to the ship's own velocity
const BOLT_LIFE = 1.5; // s → ~3.6 km range
const FIRE_INTERVAL = 0.09; // s between shots (barrels alternate)
const HEAT_PER_SHOT = 0.045;
const COOL_RATE = 0.32; // heat/s
/** Guns are angled so both streams cross this far ahead (the reticle). */
export const CONVERGENCE = 1100;

interface Bolt {
  pos: Vector3;
  prev: Vector3;
  vel: Vector3;
  life: number;
}

export interface WeaponEvents {
  onFire(): void;
  /** `at` / `normal`: where the bolt struck (reused vectors: copy if kept). */
  onHit(destroyed: boolean, target: Collider | null, at: Vector3, normal: Vector3): void;
}

/**
 * Plasma cannons.
 *
 * Bolts are drawn with ONE InstancedMesh (one draw call for all 160). Each
 * frame a bolt moves from `prev` to `pos`; we test that whole *segment*
 * against targets, not just the end point. At 2400 m/s a bolt travels 40 m per
 * frame — more than a small rock is wide — so point tests would tunnel
 * straight through things. Segment-vs-sphere is the classic fix.
 */
export class Weapons {
  /** Starts in combat configuration: wings fanned, like the concept art. */
  deployed = true;
  deployT = 1;
  shots = 0;
  hits = 0;
  heat = 0;
  overheated = false;

  private bolts: Bolt[] = [];
  private mesh: InstancedMesh;
  private cooldown = 0;
  private barrel = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3(1, 1, 1);
  private zAxis = new Vector3(0, 0, -1);
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private aim = new Vector3();
  private hit = new Vector3();
  private normal = new Vector3();
  private hidden = new Matrix4().makeScale(0, 0, 0);

  constructor(
    scene: Scene,
    private guns: ShipGuns,
    private debris: DebrisField,
    private moon: MoonShape,
    private fx: ImpactFX,
    private events: WeaponEvents,
  ) {
    // A long thin capsule-ish cylinder along -Z, HDR-bright so bloom makes it glow.
    const geo = new CylinderGeometry(0.9, 0.9, 42, 8, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new MeshBasicMaterial({
      color: new Color(1, 0.35, 0.12).multiplyScalar(9),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new InstancedMesh(geo, mat, MAX_BOLTS);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < MAX_BOLTS; i++) {
      this.bolts.push({ pos: new Vector3(), prev: new Vector3(), vel: new Vector3(), life: 0 });
      this.mesh.setMatrixAt(i, this.hidden);
    }
    scene.add(this.mesh);
  }

  toggle() {
    this.deployed = !this.deployed;
  }

  get ready() {
    return this.deployT > 0.97 && !this.overheated;
  }

  update(dt: number, triggerHeld: boolean, flight: FlightModel) {
    // Deploy / stow animation (≈0.7 s).
    const target = this.deployed ? 1 : 0;
    this.deployT += Math.sign(target - this.deployT) * Math.min(Math.abs(target - this.deployT), dt * 1.4);
    this.guns.setDeploy(this.deployT);

    // Heat management: overheat locks the guns until they cool to 35 %.
    this.heat = Math.max(0, this.heat - COOL_RATE * dt);
    if (this.overheated && this.heat < 0.35) this.overheated = false;
    this.guns.setHeat(this.heat);

    this.cooldown -= dt;
    if (triggerHeld && this.ready && this.cooldown <= 0) {
      this.fire(flight);
      this.cooldown = FIRE_INTERVAL;
      this.heat += HEAT_PER_SHOT;
      if (this.heat >= 1) {
        this.heat = 1;
        this.overheated = true;
      }
    }

    this.stepBolts(dt);
  }

  private fire(flight: FlightModel) {
    const i = this.barrel++ % this.guns.muzzles.length;
    const muzzle = this.guns.muzzles[i].getWorldPosition(this.tmp);
    // Aim at the convergence point straight ahead of the ship.
    this.aim.copy(flight.position).addScaledVector(flight.forward(this.tmp2), CONVERGENCE);
    const dir = this.aim.sub(muzzle).normalize();

    const b = this.bolts.find((b) => b.life <= 0);
    if (!b) return;
    b.pos.copy(muzzle);
    b.prev.copy(muzzle);
    b.vel.copy(dir).multiplyScalar(BOLT_SPEED).add(flight.velocity);
    b.life = BOLT_LIFE;
    this.shots++;
    this.guns.fire(i);
    this.events.onFire();
  }

  private stepBolts(dt: number) {
    const group = this.debris.group;
    for (let i = 0; i < MAX_BOLTS; i++) {
      const b = this.bolts[i];
      if (b.life <= 0) continue;
      b.life -= dt;
      b.prev.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);

      if (b.life <= 0 || this.collide(b, group)) {
        b.life = 0;
        this.mesh.setMatrixAt(i, this.hidden);
        continue;
      }
      this.q.setFromUnitVectors(this.zAxis, this.tmp.copy(b.vel).normalize());
      this.m.compose(b.pos, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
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
        this.events.onHit(false, null, this.hit, this.normal);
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
    if (!best) return false;

    // Hit point: back the contact off to the sphere's surface along the normal.
    this.hit.copy(a).addScaledVector(seg, bestT);
    this.normal.copy(this.hit).sub(best.local).normalize();
    this.hit.copy(best.local).addScaledVector(this.normal, best.radius);
    group.localToWorld(this.hit);
    this.normal.transformDirection(group.matrixWorld);

    const destroyed = this.debris.damage(best, 1);
    if (destroyed) {
      group.localToWorld(this.tmp.copy(best.local));
      this.fx.spawn(this.tmp, this.normal, true);
    } else {
      this.fx.spawn(this.hit, this.normal, false);
    }
    this.hits++;
    this.events.onHit(destroyed, best, this.hit, this.normal);
    return true;
  }
}
