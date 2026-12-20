import { Quaternion, Vector3, type Camera, type Group, type Scene } from "three";
import type { MissileRack } from "./shipModel";
import type { FlightModel } from "./flight";
import type { Collider, DebrisField } from "../world/debris";
import type { MoonShape } from "../world/moon";
import type { Explosions } from "../fx/explosions";
import { CONVERGENCE } from "./weapons";
import type { HitTarget } from "../game/targets";

/**
 * Guided missiles: six on the wing pylons, fired one per right-click.
 *
 * A launch has the beats of a real one:
 * 1. Release: the missile drops clear of the pylon on its own momentum
 *    (an ejector pushes it down at 7 m/s); the motor is not lit yet, so it
 *    can't scorch the wing.
 * 2. Ignition, 0.32 s later: the motor burns for 2.6 s at 65 g, laying a
 *    smoke trail, then the missile coasts.
 * 3. Guidance: if a rock was locked when it fired, the missile steers toward
 *    it with a limited turn rate (so it flies a visible curve, not a snap).
 *    Without a lock it flies straight at the reticle (dumb-fire).
 * 4. Fuse: a proximity fuse fires within 9 m of any rock, or on the Moon's
 *    surface, or after 9 s (self-destruct). The 55 m blast destroys every
 *    small rock in range.
 *
 * Lock-on works like a heat-seeker's: keep a rock inside a 5° cone around the
 * reticle for half a second and the seeker locks; the HUD box closes in on it.
 */
const SLOTS = 6;
const DROP = 0.32; // s before ignition
const BURN = 2.6; // s of motor burn
const ACCEL = 640; // m/s² (~65 g)
const TURN = 2.4; // rad/s max turn rate
const LIFE = 9; // s, then self-destruct
const FUSE = 9; // m proximity fuse
export const BLAST_RADIUS = 55; // m
const RELOAD = 14; // s per missile
const LOCK_COS = Math.cos((5 * Math.PI) / 180);
// Hysteresis: once tracking a rock, keep it until it leaves a wider 8° cone,
// so two rocks in the cone can't steal the lock from each other every frame.
const HOLD_COS = Math.cos((8 * Math.PI) / 180);
const LOCK_RANGE = 5200;
const LOCK_TIME = 0.5;
// Smoke puffs every 3 m at launch, sparser (and bigger) as the missile speeds
// up: same continuous trail, a third of the particles.
const trailSpacing = (speed: number) => 3 + speed * 0.006;

interface Flying {
  mesh: Group;
  pos: Vector3;
  prev: Vector3;
  vel: Vector3;
  dir: Vector3;
  t: number;
  roll: number;
  target: Collider | null;
  aim: Vector3;
  trail: number;
  active: boolean;
}

export interface MissileEvents {
  onLaunch(at: Vector3, side: number): void;
  /** A cell's bay doors started opening (fire or reload). */
  onDoors?(side: number): void;
  onLock(): void;
  /**
   * A warhead went off; `kills` are the rocks it destroyed (reused array: copy if kept);
   * `on` is what the fuse found: the Moon's surface (with its outward normal), Harbor, or open space.
   */
  onBlast(at: Vector3, kills: readonly Collider[], on: "moon" | "harbor" | null, normal: Vector3): void;
}

export class Missiles {
  /** Pylons with a missile on them. */
  readonly loaded: boolean[] = Array(SLOTS).fill(true);
  /** Progress of the next reload, 0..1. */
  reload = 0;
  lockTarget: Collider | null = null;
  /** 0..1 while the seeker acquires; 1 = locked. */
  lockT = 0;
  fired = 0;

  private flying: Flying[] = [];
  private appear = new Float32Array(SLOTS).fill(1);
  private queued = false;
  /** Cell whose doors are opening for the next launch (−1: none). */
  private pending = -1;
  /** Seconds until each cell's doors shut again (≤ 0: no timer). */
  private shut = new Float32Array(SLOTS);
  private q = new Quaternion();
  private qRoll = new Quaternion();
  private negZ = new Vector3(0, 0, -1);
  private zAxis = new Vector3(0, 0, 1);
  private v1 = new Vector3();
  private v2 = new Vector3();
  private v3 = new Vector3();
  private lockWorld = new Vector3();
  private lockedOnce = false;
  private blastAt = new Vector3();
  private blastN = new Vector3();
  private tHit = new Vector3();
  /** Other things a missile can hit (Harbor). */
  targets: HitTarget[] = [];

  constructor(
    scene: Scene,
    private rack: MissileRack,
    private debris: DebrisField,
    private moon: MoonShape,
    private fx: Explosions,
    private events: MissileEvents,
  ) {
    for (let i = 0; i < SLOTS; i++) {
      const mesh = rack.create();
      mesh.visible = false;
      scene.add(mesh);
      this.flying.push({
        mesh, pos: new Vector3(), prev: new Vector3(), vel: new Vector3(), dir: new Vector3(),
        t: 0, roll: 0, target: null, aim: new Vector3(), trail: 0, active: false,
      });
    }
  }

  get count() {
    return this.loaded.filter(Boolean).length;
  }

  get locked() {
    return this.lockT >= 1 && this.lockTarget !== null;
  }

  /** World position of the seeker's current target, or null. */
  lockPosition(): Vector3 | null {
    if (!this.lockTarget) return null;
    return this.debris.group.localToWorld(this.lockWorld.copy(this.lockTarget.local));
  }

  /** Fire on the next update (right mouse / F). */
  trigger() {
    this.queued = true;
  }

  reset() {
    this.loaded.fill(true);
    this.appear.fill(1);
    this.reload = 0;
    this.lockTarget = null;
    this.lockT = 0;
    this.lockedOnce = false;
    this.queued = false;
    this.pending = -1;
    this.shut.fill(0);
    this.fired = 0;
    for (const f of this.flying) {
      f.active = false;
      f.mesh.visible = false;
    }
    this.rack.slots.forEach((s, i) => {
      this.rack.setDoor(i, false);
      s.visible = true;
      s.scale.setScalar(1);
    });
  }

  /** `armed`: the Lazarus is flying and may fire/seek. */
  update(dt: number, craft: FlightModel, camera: Camera, armed: boolean) {
    // Reload, one missile at a time; it slides back onto its pylon.
    if (this.count < SLOTS) {
      this.reload += dt / RELOAD;
      if (this.reload >= 1) {
        this.reload = 0;
        const i = this.loaded.indexOf(false);
        this.loaded[i] = true;
        this.appear[i] = 0;
        this.rack.slots[i].visible = true;
        // The new round slides into its cell through open doors.
        this.rack.setDoor(i, true);
        this.events.onDoors?.(i % 2 === 0 ? -1 : 1);
      }
    }
    for (let i = 0; i < SLOTS; i++) {
      if (this.appear[i] >= 1) continue;
      this.appear[i] = Math.min(1, this.appear[i] + dt * 2.5);
      const e = 1 - Math.pow(1 - this.appear[i], 3);
      this.rack.slots[i].scale.setScalar(e);
      if (this.appear[i] >= 1) this.shut[i] = 0.35;
    }
    for (let i = 0; i < SLOTS; i++) {
      if (this.shut[i] <= 0) continue;
      this.shut[i] -= dt;
      if (this.shut[i] <= 0 && i !== this.pending) this.rack.setDoor(i, false);
    }

    if (armed) this.seek(dt, craft, camera);
    else {
      this.lockTarget = null;
      this.lockT = 0;
    }

    // Fire: open the next loaded cell, release once the doors are clear.
    if (this.queued && armed && this.count > 0 && this.pending < 0) {
      this.pending = this.loaded.indexOf(true);
      this.rack.setDoor(this.pending, true);
      this.events.onDoors?.(this.pending % 2 === 0 ? -1 : 1);
    }
    this.queued = false;
    if (this.pending >= 0) {
      if (!armed) {
        this.rack.setDoor(this.pending, false);
        this.pending = -1;
      } else if (this.rack.door(this.pending) > 0.92) {
        this.launch(craft, this.pending);
        this.shut[this.pending] = 0.7;
        this.pending = -1;
      }
    }

    for (const f of this.flying) if (f.active) this.step(f, dt);
  }

  // ---------------------------------------------------------------- seeker

  private seek(dt: number, craft: FlightModel, camera: Camera) {
    const group = this.debris.group;
    // The reticle ray, moved into the debris field's local space once,
    // so the 1,300 colliders never need transforming.
    const cam = group.worldToLocal(this.v1.copy(camera.position));
    const aim = this.v2.copy(craft.position).addScaledVector(craft.forward(this.v3), CONVERGENCE);
    const dir = group.worldToLocal(aim).sub(cam).normalize();
    let best: Collider | null = null;
    let bestCos = LOCK_COS;
    const held = this.lockTarget;
    if (held?.alive) {
      const x = held.local.x - cam.x, y = held.local.y - cam.y, z = held.local.z - cam.z;
      const d = Math.sqrt(x * x + y * y + z * z);
      if (d - (held.smallIndex === undefined ? held.radius : 0) > 60 && d < LOCK_RANGE * 1.1 && (x * dir.x + y * dir.y + z * dir.z) / d > HOLD_COS && !this.hidden(cam, held)) {
        this.lockT = Math.min(1, this.lockT + dt / LOCK_TIME);
        if (this.lockT >= 1 && !this.lockedOnce) this.events.onLock();
        this.lockedOnce = this.lockT >= 1;
        return;
      }
    }
    // Rocks and shards alike (a shard is aimed at its centre; the fuse finds its surface).
    for (const c of this.debris.colliders) {
      if (!c.alive) continue;
      const x = c.local.x - cam.x, y = c.local.y - cam.y, z = c.local.z - cam.z;
      const d = Math.sqrt(x * x + y * y + z * z);
      if (d - (c.smallIndex === undefined ? c.radius : 0) < 120 || d > LOCK_RANGE) continue;
      const cos = (x * dir.x + y * dir.y + z * dir.z) / d;
      if (cos > bestCos && !this.hidden(cam, c)) {
        bestCos = cos;
        best = c;
      }
    }
    this.lockTarget = best;
    this.lockT = 0;
    this.lockedOnce = false;
  }

  /**
   * Line of sight: is this rock behind one of the giant shards? A seeker
   * can't lock what it can't see, and a missile sent at it would only hit
   * the shard. Tested against the shards' collision spheres (few, so cheap).
   */
  private hidden(from: Vector3, c: Collider): boolean {
    const sx = c.local.x - from.x, sy = c.local.y - from.y, sz = c.local.z - from.z;
    const len2 = sx * sx + sy * sy + sz * sz;
    for (const m of this.debris.colliders) {
      if (m.smallIndex !== undefined || m === c || !m.alive) continue;
      const t = ((m.local.x - from.x) * sx + (m.local.y - from.y) * sy + (m.local.z - from.z) * sz) / len2;
      if (t <= 0 || t >= 1) continue;
      const dx = from.x + sx * t - m.local.x, dy = from.y + sy * t - m.local.y, dz = from.z + sz * t - m.local.z;
      if (dx * dx + dy * dy + dz * dz < m.radius * m.radius) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- flight

  private launch(craft: FlightModel, slot: number) {
    const f = this.flying.find((m) => !m.active);
    if (!this.loaded[slot] || !f) return;
    this.loaded[slot] = false;
    const pylon = this.rack.slots[slot];
    pylon.visible = false;

    pylon.getWorldPosition(f.pos);
    f.prev.copy(f.pos);
    pylon.getWorldQuaternion(this.q);
    f.dir.copy(this.negZ).applyQuaternion(this.q);
    // Ejector: 7 m/s straight down, away from the wing.
    f.vel.copy(craft.velocity).addScaledVector(this.v1.set(0, -1, 0).applyQuaternion(this.q), 7);
    f.t = 0;
    f.roll = 0;
    f.trail = 0;
    f.target = this.locked ? this.lockTarget : null;
    f.aim.copy(craft.position).addScaledVector(craft.forward(this.v1), 6000);
    f.active = true;
    f.mesh.visible = true;
    f.mesh.position.copy(f.pos);
    f.mesh.quaternion.copy(this.q);
    this.fired++;
    // Slot order alternates port, starboard.
    this.events.onLaunch(f.pos, slot % 2 === 0 ? -1 : 1);
  }

  private step(f: Flying, dt: number) {
    f.t += dt;
    f.prev.copy(f.pos);
    const burning = f.t > DROP && f.t < DROP + BURN;

    if (f.t > DROP) {
      // Steer: turn the heading toward the target at a limited rate.
      const goal = this.v1;
      if (f.target?.alive) this.debris.group.localToWorld(goal.copy(f.target.local));
      else goal.copy(f.aim);
      goal.sub(f.pos).normalize();
      const cos = Math.min(1, Math.max(-1, f.dir.dot(goal)));
      const angle = Math.acos(cos);
      const maxTurn = TURN * dt;
      if (angle > 1e-5) {
        const axis = this.v2.crossVectors(f.dir, goal);
        if (axis.lengthSq() < 1e-12) axis.set(0, 1, 0);
        f.dir.applyAxisAngle(axis.normalize(), Math.min(angle, maxTurn)).normalize();
      }
      if (burning) f.vel.addScaledVector(f.dir, ACCEL * dt);
      // Divert thrusters bleed off sideways drift so it flies where it points.
      const along = f.vel.dot(f.dir);
      const lateral = this.v2.copy(f.vel).addScaledVector(f.dir, -along);
      f.vel.addScaledVector(lateral, -(1 - Math.exp(-2.5 * dt)));
      f.roll += dt * 2.2;
    }
    f.pos.addScaledVector(f.vel, dt);

    // Pose: nose along the heading, rolling slowly like a real missile.
    this.q.setFromUnitVectors(this.negZ, f.dir);
    this.qRoll.setFromAxisAngle(this.zAxis, f.roll);
    f.mesh.quaternion.copy(this.q).multiply(this.qRoll);
    f.mesh.position.copy(f.pos);

    if (burning) this.exhaust(f);

    if (f.t > DROP && this.collide(f)) return;
    if (f.t > LIFE) this.detonate(f, f.pos);
  }

  private exhaust(f: Flying) {
    const back = this.v2.copy(f.dir).negate();
    const nozzle = this.v3.copy(f.pos).addScaledVector(back, 3.6);
    this.fx.flame(nozzle, back, f.vel);
    // Smoke puffs every few metres along this frame's path, so the trail is
    // continuous at any speed and frame rate. Each puff is blown backward
    // out of the nozzle and keeps a little of that speed.
    const seg = this.v1.copy(f.pos).sub(f.prev);
    const len = seg.length();
    f.trail += len;
    const spacing = trailSpacing(f.vel.length());
    const grow = spacing / 3;
    while (f.trail >= spacing) {
      f.trail -= spacing;
      const k = len > 0 ? f.trail / len : 0; // how far back along the segment
      const s = 14 + Math.random() * 8;
      this.fx.trail(
        nozzle.x - seg.x * k + (Math.random() - 0.5) * 0.8,
        nozzle.y - seg.y * k + (Math.random() - 0.5) * 0.8,
        nozzle.z - seg.z * k + (Math.random() - 0.5) * 0.8,
        back.x * s + (Math.random() - 0.5) * 4,
        back.y * s + (Math.random() - 0.5) * 4,
        back.z * s + (Math.random() - 0.5) * 4,
        grow,
      );
    }
  }

  /** Proximity fuse along this frame's path. */
  private collide(f: Flying): boolean {
    // The Moon.
    const r = f.pos.length();
    if (r < this.moon.radius + 300) {
      const n = this.v1.copy(f.pos).divideScalar(r);
      const surface = this.moon.surfaceRadius(n);
      if (r < surface + 2) {
        this.blastN.copy(n);
        this.detonate(f, n.multiplyScalar(surface + 2), "moon");
        return true;
      }
    }
    for (const t of this.targets) {
      if (t.segment(f.prev, f.pos, 3, this.tHit, this.blastN) >= 0) {
        this.detonate(f, this.tHit, "harbor", t);
        return true;
      }
    }
    // Rocks: segment vs (radius + fuse) spheres, in the field's local space.
    const group = this.debris.group;
    const a = group.worldToLocal(this.v2.copy(f.prev));
    const seg = group.worldToLocal(this.v3.copy(f.pos)).sub(a);
    const len2 = seg.lengthSq();
    let bestT = Infinity;
    for (const c of this.debris.colliders) {
      if (!c.alive) continue;
      const rr = c.radius + (c.smallIndex === undefined ? 2 : FUSE);
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((c.local.x - a.x) * seg.x + (c.local.y - a.y) * seg.y + (c.local.z - a.z) * seg.z) / len2)) : 0;
      const dx = a.x + seg.x * t - c.local.x;
      const dy = a.y + seg.y * t - c.local.y;
      const dz = a.z + seg.z * t - c.local.z;
      if (dx * dx + dy * dy + dz * dz < rr * rr && t < bestT) bestT = t;
    }
    if (bestT === Infinity) return false;
    this.detonate(f, group.localToWorld(a.addScaledVector(seg, bestT)));
    return true;
  }

  private detonate(f: Flying, hit: Vector3, on: "moon" | "harbor" | null = null, target?: HitTarget) {
    const at = this.blastAt.copy(hit); // `hit` may be one of the scratch vectors reused below
    f.active = false;
    f.mesh.visible = false;
    // Blast: rocks inside it are destroyed, shards take damage by distance, everything near is shoved.
    const group = this.debris.group;
    const kills = this.debris.blast(group.worldToLocal(this.v3.copy(at)), BLAST_RADIUS);
    for (const t of this.targets) if (t === target || !on) t.blast(at, BLAST_RADIUS);
    // The cloud keeps a share of the missile's momentum.
    this.fx.blast(at, 1, this.v2.copy(f.vel).multiplyScalar(0.12));
    if (!on) this.blastN.set(0, 0, 0);
    this.events.onBlast(at, kills, on, this.blastN);
  }

  /** Remove trails and missiles in flight (mission restart). */
  clearFlight() {
    for (const f of this.flying) {
      f.active = false;
      f.mesh.visible = false;
    }
  }
}
