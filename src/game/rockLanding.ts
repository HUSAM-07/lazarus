import { Matrix4, Quaternion, Vector3, type Mesh } from "three";
import type { RcsFlight } from "../ship/rcsFlight";
import type { Collider, DebrisField } from "../world/debris";
import { TOUCHDOWN, type LanderModel } from "./landing";
import type { StageEvents } from "./objectives";
import type { LandReadout } from "./readouts";

/** The smallest body you can put the Lazarus down on (collision radius, m): she's 64 m long. */
export const ROCK_LANDABLE = 30;
/** How close to a rock's surface (m) the gear has to come down for landing mode. */
export const ROCK_RANGE = 400;
const CRASH = { vs: 5, tilt: 25 };
const DEG = 180 / Math.PI;
const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));

/**
 * Landing on a drifting asteroid. The rock orbits with the debris field
 * (~9 m/s out at the shards) and tumbles slowly on its own axis, so
 * everything here is relative to it:
 *
 *  - "Up" is the ground under you: the normal of the rock's real mesh where
 *    a ray from the ship toward the rock's centre meets it.
 *  - The brake (B) and the hover hold null your velocity relative to that
 *    patch of ground (the rock's motion at your position, measured frame to
 *    frame from its matrix, so orbit and spin are both in it).
 *  - A weak pull toward the rock's centre (0.1–0.35 m/s², far more than a real
 *    rock this size, so a ship you set down stays down).
 *  - Touchdown is judged on the feet, with the Moon's limits (2 m/s down,
 *    1.2 m/s across, 10° off the surface). Landed, the ship rides the rock:
 *    its pose is stored in the rock's frame and follows it every frame.
 *  - Hold Space to lift off. If the rock breaks up under you, you're thrown clear.
 */
export class RockLanding {
  target: Collider | null = null;
  landed = false;
  settle = 0;
  /** Ground normal under the ship (smoothed, world). */
  readonly normal = new Vector3(0, 1, 0);
  /** The rock's surface velocity at the ship (world). */
  readonly refVel = new Vector3();
  readonly read: LandReadout = {
    kind: "land", alt: 0, vs: 0, hs: 0, tilt: 0, gear: false, dist: 0, relVelocity: new Vector3(),
    checks: { vs: false, hs: false, tilt: false, gear: false, pad: true, slope: true }, landed: false, slope: 0, padRequired: false,
  };
  private mesh: Mesh | null = null;
  private prev = new Matrix4();
  private hasPrev = false;
  private ride = new Matrix4();
  private m = new Matrix4();
  private inv = new Matrix4();
  private centre = new Vector3();
  private point = new Vector3();
  private faceN = new Vector3();
  private foot = new Vector3();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private one = new Vector3(1, 1, 1);
  private belly = [new Vector3(0, -4.2, 0)];
  private lift = 0;
  /** Seconds since we started flying relative to this rock (contact in the first second only pushes). */
  private sinceBind = 0;
  private planeN = new Vector3();
  private contacts: Vector3[] = [];
  private heights: number[] = [];
  private cyclic: number[] | null = null;
  private hitN = new Vector3();
  private from = new Vector3();
  private to = new Vector3();
  private e1 = new Vector3();
  private e2 = new Vector3();

  /**
   * Ground under each foot (rays along the down direction onto the rock's mesh), and the plane
   * through them: `planeN` (the cross product of the footprint's diagonals) and `heights[i]`,
   * each foot's height above its own patch. False if a foot hangs over the edge of the rock.
   */
  private footprint(c: Collider, feet: Vector3[], craft: RcsFlight) {
    const down = this.tmp2.copy(this.normal).negate();
    for (let i = 0; i < feet.length; i++) {
      this.foot.copy(feet[i]).applyQuaternion(craft.quaternion).add(craft.position);
      this.from.copy(this.foot).addScaledVector(down, -30);
      this.to.copy(this.foot).addScaledVector(down, 200);
      const p = (this.contacts[i] ??= new Vector3());
      if (!this.debris.surfaceHit(c, this.from, this.to, 230, p, this.hitN)) return false;
      this.heights[i] = this.tmp.subVectors(this.foot, p).dot(this.normal);
    }
    if (!this.cyclic) {
      const ang = feet.map((f, i) => [Math.atan2(f.z, f.x), i] as const).sort((a, b) => a[0] - b[0]);
      this.cyclic = ang.map(([, i]) => i);
    }
    const [a, b, cc, d] = this.cyclic.map((i) => this.contacts[i]);
    const n = this.planeN.crossVectors(this.e1.subVectors(cc, a), this.e2.subVectors(d, b)).normalize();
    if (n.dot(this.normal) < 0) n.negate();
    // Heights measured along the plane's own normal from its centre.
    const mid = this.from.copy(a).add(b).add(cc).add(d).multiplyScalar(0.25);
    for (let i = 0; i < feet.length; i++) {
      this.foot.copy(feet[i]).applyQuaternion(craft.quaternion).add(craft.position);
      this.heights[i] = Math.min(this.heights[i], this.tmp.subVectors(this.foot, mid).dot(n));
    }
    this.point.copy(mid);
    return true;
  }
  private cooldown = 0;
  private g = 0.2;

  constructor(
    private debris: DebrisField,
    private craft: RcsFlight,
    private model: LanderModel,
    private events: StageEvents,
  ) {}

  /** The nearest big rock whose surface is within ROCK_RANGE of `pos`, and the gap to it (m). */
  nearest(pos: Vector3): { c: Collider; gap: number } | null {
    const local = this.debris.group.worldToLocal(this.tmp.copy(pos));
    let best: Collider | null = null;
    let gap = ROCK_RANGE;
    for (const c of this.debris.colliders) {
      if (!c.alive || c.radius < ROCK_LANDABLE || !this.debris.shardMesh(c) || this.debris.fresh(c)) continue;
      // The collision sphere sits inside the rock (0.78 of its extent): the surface is ~1.1 radii out.
      const centre = local.distanceTo(c.local);
      if (centre < c.radius * 0.5) continue; // deep inside it (a piece that broke off around us): no ground to judge
      const d = centre - c.radius * 1.1;
      if (d < gap) [gap, best] = [d, c];
    }
    return best ? { c: best, gap: Math.max(0, gap) } : null;
  }

  /** Fly relative to `c`: gravity, brake reference and "up" all come from it. */
  bind(c: Collider) {
    this.target = c;
    this.mesh = this.debris.shardMesh(c);
    this.hasPrev = false;
    this.landed = this.read.landed = false;
    this.lift = this.settle = 0;
    this.sinceBind = 0;
    this.g = Math.min(0.35, Math.max(0.1, 0.06 + c.radius * 0.0013));
    const craft = this.craft;
    craft.gravity = (pos, out) => out.subVectors(this.centre, pos).setLength(this.g);
    craft.reference = (out) => out.copy(this.refVel);
    craft.upAt = (_pos, out) => out.copy(this.normal);
    craft.altitude = () => this.read.alt;
    // The first frame's "up": straight away from the rock.
    this.mesh?.updateMatrixWorld();
    if (this.mesh) this.centre.setFromMatrixPosition(this.mesh.matrixWorld);
    this.normal.subVectors(craft.position, this.centre).normalize();
  }

  /** Let go of the rock (out of range, gear up, a new mission). */
  release() {
    this.target = this.mesh = null;
    if (this.landed) this.craft.locked = false;
    this.landed = this.read.landed = false;
    this.craft.upAt = null;
  }

  update(dt: number) {
    const c = this.target;
    const mesh = this.mesh;
    if (!c || !mesh) return;
    const craft = this.craft;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.sinceBind += dt;
    if (!c.alive) {
      // Shot out from under us (or it broke on something): thrown clear with the debris.
      if (this.landed) {
        craft.locked = false;
        craft.velocity.copy(this.refVel).addScaledVector(this.normal, 4);
        this.events.toast?.("The rock broke up under you", "Thrown clear · hover jets");
        this.events.shake?.(0.8);
      }
      this.release();
      return;
    }
    mesh.updateMatrixWorld();
    const M = mesh.matrixWorld;
    this.centre.setFromMatrixPosition(M);
    // The rock's motion where we are: where this point of its frame was a frame ago, and is now.
    if (this.hasPrev && dt > 0) {
      const here = this.tmp.copy(craft.position).applyMatrix4(this.inv.copy(this.prev).invert()).applyMatrix4(M);
      this.refVel.subVectors(here, craft.position).divideScalar(dt);
    }
    this.prev.copy(M);
    this.hasPrev = true;

    if (this.landed) {
      // Riding the rock.
      this.m.multiplyMatrices(M, this.ride).decompose(craft.position, craft.quaternion, this.tmp);
      craft.velocity.copy(this.refVel);
      craft.angular.set(0, 0, 0);
      this.settle += dt;
      this.normal.set(0, 1, 0).applyQuaternion(craft.quaternion);
      this.read.alt = 0;
      this.read.vs = this.read.hs = 0;
      this.lift = craft.liftInput > 0 ? this.lift + dt : 0;
      if (this.lift > 0.25) {
        this.landed = this.read.landed = false;
        this.settle = 0;
        craft.locked = false;
        craft.velocity.copy(this.refVel).addScaledVector(this.normal, 1.5);
        craft.position.addScaledVector(this.normal, 0.5);
        this.events.toast?.("Lift-off", "Off the rock", false);
      }
      return;
    }

    // The ground under us: along the line to the rock's centre, on the real mesh.
    const dist = craft.position.distanceTo(this.centre);
    if (!this.debris.surfaceHit(c, craft.position, this.centre, dist, this.point, this.faceN)) {
      // Inside the mesh's outer shell (or a sliver missed): treat the collision sphere as the ground.
      this.faceN.subVectors(craft.position, this.centre).normalize();
      this.point.copy(this.centre).addScaledVector(this.faceN, c.radius);
    }
    if (this.faceN.dot(this.tmp.subVectors(craft.position, this.centre)) < 0) this.faceN.negate();
    let n = this.faceN;
    const feet = this.model.gear > 0.5 ? this.model.feet : this.belly;
    let minH = Infinity;
    for (const f of feet) {
      this.foot.copy(f).applyQuaternion(craft.quaternion).add(craft.position);
      minH = Math.min(minH, this.tmp.subVectors(this.foot, this.point).dot(n));
    }
    // Near the ground, one facet under the centre says little (they're a few metres across and
    // cut at any angle): find the ground under each foot and stand on the plane through them.
    if (minH < 80 && feet.length >= 4 && this.footprint(c, feet, craft)) {
      n = this.planeN;
      minH = Infinity;
      for (let i = 0; i < feet.length; i++) minH = Math.min(minH, this.heights[i]);
    }
    // Smooth "up" for the holds so they don't twitch from face to face.
    this.normal.lerp(n, 1 - Math.exp(-5 * dt)).normalize();
    const rel = this.read.relVelocity.subVectors(craft.velocity, this.refVel);
    const read = this.read;
    read.alt = Math.max(0, minH);
    read.vs = -rel.dot(n);
    read.hs = this.tmp.copy(rel).addScaledVector(n, read.vs).length();
    const craftUp = this.tmp2.set(0, 1, 0).applyQuaternion(craft.quaternion);
    read.tilt = Math.acos(clamp(craftUp.dot(n), 1)) * DEG;
    read.gear = this.model.gearTarget > 0.5;
    read.dist = 0;
    read.checks.vs = read.vs <= TOUCHDOWN.vs;
    read.checks.hs = read.hs <= TOUCHDOWN.hs;
    read.checks.tilt = read.tilt <= TOUCHDOWN.tilt;
    read.checks.gear = this.model.gear > 0.95;
    read.landed = false;
    if (minH > 0) return;

    // ---- contact
    const vs = read.vs;
    craft.position.addScaledVector(n, -minH);
    if (this.sinceBind < 1) {
      // Just switched to this rock while touching it (thrown clear into a piece): ease off it.
      if (vs > 0) craft.velocity.addScaledVector(n, vs + 0.5);
      return;
    }
    if (this.model.gear < 0.5 && vs > 1.5) {
      this.events.crash?.("Hit the rock with the gear up.");
      return;
    }
    if (vs > CRASH.vs || read.tilt > CRASH.tilt) {
      this.events.crash?.(vs > CRASH.vs ? `Hit the rock at ${vs.toFixed(1)} m/s. The gear collapsed.` : `Touched down ${read.tilt.toFixed(0)}° off the surface and tipped over.`);
      return;
    }
    const ok = read.checks.vs && read.checks.hs && read.checks.tilt && read.checks.gear;
    if (ok) {
      // Stand on the legs: square up to the surface, keep the heading, and ride the rock from here.
      const fwd = craft.forward(this.tmp).addScaledVector(n, -this.tmp.dot(n)).normalize();
      craft.setOrientation(fwd, n);
      this.normal.copy(n);
      this.ride.copy(M).invert().multiply(this.m.compose(craft.position, craft.quaternion, this.one));
      this.landed = read.landed = true;
      this.settle = this.lift = 0;
      craft.locked = true;
      craft.velocity.copy(this.refVel);
      craft.angular.set(0, 0, 0);
      this.events.sound?.("touchdown");
      this.events.shake?.(0.3);
      this.events.toast?.("Down on the rock", `${vs.toFixed(2)} m/s · riding it now · hold Space to lift off`, true);
      return;
    }
    if (vs > 0.3) {
      // Bounce off it (restitution 0.25), relative to the rock.
      craft.velocity.addScaledVector(n, vs * 1.25);
      craft.angular.multiplyScalar(0.5);
      if (this.cooldown <= 0) {
        this.cooldown = 0.8;
        this.events.sound?.("contact");
        this.events.shake?.(Math.min(0.8, vs / 6));
        this.events.damage?.(4 + vs * 5);
        const why = !read.checks.gear ? "gear not locked" : !read.checks.vs ? "too fast" : !read.checks.hs ? "sliding across it" : "not square to the surface";
        this.events.toast?.("Bounced", why);
      }
    } else {
      // Scraping along it: stop sinking in, drag toward its motion.
      if (vs > 0) craft.velocity.addScaledVector(n, vs);
      this.tmp.subVectors(craft.velocity, this.refVel).multiplyScalar(Math.exp(-3 * dt));
      craft.velocity.copy(this.refVel).add(this.tmp);
    }
  }
}

/**
 * Asteroid autopilot: match the rock's drift and spin, square up to the
 * surface under the ship, and come straight down on a rate that shrinks with
 * height (the same law as the Moon's landing autopilot). Jets only, through
 * `RcsFlight.auto`; any input hands back control (see main.ts).
 */
export class RockAutopilot {
  engaged = false;
  private cmd = { lin: new Vector3(), rate: new Vector3() };
  private a = new Vector3();
  private rel = new Vector3();
  private relH = new Vector3();
  private g = new Vector3();
  private fwd = new Vector3();
  private back = new Vector3();
  private right = new Vector3();
  private m = new Matrix4();
  private qd = new Quaternion();
  private qe = new Quaternion();
  private qi = new Quaternion();

  set(on: boolean, craft: RcsFlight) {
    this.engaged = on;
    if (on) craft.precision = false;
    else if (craft.auto === this.cmd) craft.auto = null;
  }

  step(rock: RockLanding, craft: RcsFlight) {
    const cmd = this.cmd;
    craft.auto = cmd;
    const spec = craft.spec;
    const up = rock.normal;
    const rel = this.rel.subVectors(craft.velocity, rock.refVel);
    const vUp = rel.dot(up);
    const relH = this.relH.copy(rel).addScaledVector(up, -vUp);
    // Down only once square to the surface and not sliding; otherwise hold height.
    const ready = rock.read.tilt < 8 && relH.length() < 1;
    const vUpWant = ready ? -Math.max(0.6, Math.min(8, 0.12 * rock.read.alt + 0.4)) : 0;
    const a = this.a.copy(relH).multiplyScalar(-1.2);
    if (a.length() > 1.8) a.setLength(1.8);
    a.addScaledVector(up, (vUpWant - vUp) * 1.4);
    if (craft.gravity) a.sub(craft.gravity(craft.position, this.g)); // hold up the weight

    // Attitude: belly to the surface, keep the heading.
    const fwd = craft.forward(this.fwd).addScaledVector(up, -this.fwd.dot(up));
    if (fwd.lengthSq() < 1e-6) fwd.set(1, 0, 0).addScaledVector(up, -up.x);
    fwd.normalize();
    const back = this.back.copy(fwd).negate();
    const right = this.right.crossVectors(up, back).normalize();
    this.qd.setFromRotationMatrix(this.m.makeBasis(right, up, back));
    this.qe.copy(craft.quaternion).invert().multiply(this.qd);
    if (this.qe.w < 0) this.qe.set(-this.qe.x, -this.qe.y, -this.qe.z, -this.qe.w);
    const s = Math.sqrt(Math.max(0, 1 - this.qe.w * this.qe.w));
    const angle = 2 * Math.acos(Math.min(1, this.qe.w));
    if (s > 1e-6) cmd.rate.set(this.qe.x / s, this.qe.y / s, this.qe.z / s).multiplyScalar(angle * 0.9);
    else cmd.rate.set(0, 0, 0);
    cmd.rate.set(clamp(cmd.rate.x, 0.3), clamp(cmd.rate.y, 0.3), clamp(cmd.rate.z, 0.25));

    a.applyQuaternion(this.qi.copy(craft.quaternion).invert());
    cmd.lin.set(a.x / spec.rcsLateral, a.y / (a.y > 0 ? spec.rcsUp : spec.rcsDown), a.z / spec.rcsAxial);
  }
}
