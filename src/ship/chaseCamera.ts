import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";
import type { Craft } from "./craft";

/**
 * Ship camera: first person from the pilot's seat, or third person on a
 * chase spring. The chase camera doesn't snap to the ship; it *springs*
 * towards a point behind it. That lag is what makes speed and turns feel
 * physical — at full boost the ship pulls away from the camera a little.
 *
 * V flips between first and third person; N cycles the third-person shots.
 */
interface View {
  offset: Vector3;
  look: Vector3;
  /** Rigidly attached (no spring, no roll lag): for the docking camera. */
  rigid?: boolean;
  label: string;
}

const RIGS: Record<"lazarus" | "ranger" | "lander", View[]> = {
  // Looking at a point well above the ship's nose puts the ship in the lower
  // third of the screen, leaving the view ahead clear.
  lazarus: [
    { offset: new Vector3(0, 24, 106), look: new Vector3(0, 25, -170), label: "Chase" },
    { offset: new Vector3(-70, 38, 184), look: new Vector3(0, 16, -70), label: "Wide" },
    { offset: new Vector3(0, 11.5, 64), look: new Vector3(0, 12.5, -180), label: "Close" },
    // Under the hull: watch the ventral turret and the gear work.
    { offset: new Vector3(26, -17, 62), look: new Vector3(0, -6, -40), label: "Belly" },
  ],
  // The Ranger is a third the size. Its third view is the docking camera:
  // bolted to the collar, looking straight down the probe — the view you
  // line the port's cross up in, like the cockpit shots in the film.
  ranger: [
    { offset: new Vector3(0, 9, 44), look: new Vector3(0, 7, -90), label: "Chase" },
    { offset: new Vector3(-36, 16, 74), look: new Vector3(0, 2, -30), label: "Wide" },
    { offset: new Vector3(0, 0.2, -27.5), look: new Vector3(0, 0.2, -400), rigid: true, label: "Docking camera" },
  ],
  // Landing: you need to see the ground under you, so the default view sits
  // high and looks down past the ship; the third is a belly camera.
  lander: [
    { offset: new Vector3(0, 34, 46), look: new Vector3(0, -22, -34), label: "Descent" },
    { offset: new Vector3(-44, 20, 58), look: new Vector3(0, -8, -6), label: "Wide" },
    { offset: new Vector3(0, -1.2, -10), look: new Vector3(0, -60, -34), rigid: true, label: "Belly camera" },
  ],
};

/**
 * First person: the pilot's eye in the ship's own frame (metres), where it
 * looks, the field of view and the near plane (the canopy and consoles are
 * an arm's length away, so the usual 1 m near plane would clip them).
 */
interface Cockpit {
  eye: Vector3;
  look: Vector3;
  fov: number;
  near: number;
  label: string;
}

const COCKPITS: Record<"lazarus" | "ranger" | "lander", Cockpit> = {
  // The Lazarus seat is at (0, 4.62, −22.4) × 1.2; the eye sits a seated head-height above it.
  lazarus: { eye: new Vector3(0, 6.6, -26.7), look: new Vector3(0, 2, -200), fov: 74, near: 0.08, label: "Cockpit" },
  // Landing: the view tipped ~10° down, so the ground ahead and the whole panel are in it.
  lander: { eye: new Vector3(0, 6.6, -26.7), look: new Vector3(0, -24, -200), fov: 74, near: 0.08, label: "Cockpit" },
  // The Ranger's cabin windows run along its spine, ahead of the docking collar.
  ranger: { eye: new Vector3(0, 2.05, -17.2), look: new Vector3(0, 1.4, -200), fov: 74, near: 0.08, label: "Cockpit" },
};
/**
 * A craft flown by pointing (the Lazarus in air): the camera looks along the aim, not along the ship.
 * `yaw` clockwise from north, `pitch` up (rad); `cuts` counts the times it jumped. `sight`: how much of the way is free of buildings, 0..1.
 */
interface Pointed {
  readonly aim: { readonly yaw: number; readonly pitch: number; readonly cuts: number };
  sight(from: Vector3, to: Vector3, margin?: number): number;
}
const pointed = (c: Craft): c is Craft & Pointed => "aim" in c && "sight" in c;
/** Shots from over the ship to look at when a building stands behind her: how much steeper (rad). Any steeper and she and the ring don't both fit the picture. */
const OVER = [0.25, 0.48, 0.72];
/** Never closer to her middle than this (m): her tail is 34 m back. */
const NEAREST = 44;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** Near plane for the third-person shots (the 450 km far plane needs it this far out). */
const NEAR = 1;
/** How far the camera stays above the ground (the near plane is 1 m, and the coarse Moon mesh can sit ~1 m proud). */
const CLEAR = 3;
/** The eyes, seen from the joint the head turns on (the top of the neck): a little up and forward. */
const PIVOT_TO_EYES = new Vector3(0, 0.07, -0.08);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Z = new Vector3(0, 0, 1);

export class ChaseCamera {
  /** First person (cockpit) instead of a chase shot. */
  firstPerson = false;
  private view = 0;
  private rig: keyof typeof RIGS = "lazarus";
  private views = RIGS.lazarus;
  private shake = 0;
  private desired = new Vector3();
  private lookAt = new Vector3();
  private m = new Matrix4();
  private q = new Quaternion();
  private up = new Vector3();
  private orbitAngle = 0;
  private sway = new Vector3();
  private swayV = new Vector3();
  private lastVel = new Vector3();
  private accel = new Vector3();
  /**
   * Ground under a point: the surface's distance from the Moon's centre (the origin) along it,
   * or null where there is no ground to worry about. The chase shots never go below it.
   */
  ground: ((p: Vector3) => number | null) | null = null;
  /** The same for a flat world (the Earth): the height (y) of whatever is under a point. Takes over from `ground`. */
  flatGround: ((p: Vector3) => number) | null = null;
  /** 0..1: how much of the ship's own motion the chase camera copies before springing. In air at 1,700 m/s the spring alone would trail 70 m behind. */
  follow = 0;
  /** Near plane for the third-person shots, and for the landscape seen from the cockpit when `flatGround` is set. */
  farNear = NEAR;
  /** Third person: the shot swung around the ship (Alt + mouse), kept until the shot changes. */
  private orbitYaw = 0;
  private orbitPitch = 0;
  /** First person: the head turned (Alt + mouse); it eases back to the front on release. */
  private headYaw = 0;
  private headPitch = 0;
  private looking = false;
  private qa = new Quaternion();
  private qb = new Quaternion();
  private probe = new Vector3();
  // Flying by pointing: where the camera looks (as the aim: clockwise, up), and how it stands behind the ship.
  private yaw = 0;
  private pitch = 0;
  private cuts = -1;
  private tilt = 0;
  private over = 0;
  private boom = 1;
  private lean = 0;
  private drag = new Vector3();
  private nodYaw = 0;
  private nodPitch = 0;
  private calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(readonly camera: PerspectiveCamera) {}

  /** Next third-person shot (from first person: back to the current shot). */
  cycleView() {
    if (this.firstPerson) this.firstPerson = false;
    else this.view = (this.view + 1) % this.views.length;
    this.orbitYaw = this.orbitPitch = 0;
    return this.views[this.view].label;
  }

  /**
   * Look around (Alt + mouse): in first person the head turns, within what a seated, belted
   * pilot can see; in third person the shot swings around the ship. dx/dy are radians.
   */
  lookAround(dx: number, dy: number) {
    this.looking = true;
    if (this.firstPerson) {
      this.headYaw = Math.max(-2.3, Math.min(2.3, this.headYaw - dx));
      this.headPitch = Math.max(-0.75, Math.min(1.0, this.headPitch - dy));
    } else if (!this.views[this.view].rigid) {
      this.orbitYaw -= dx;
      this.orbitPitch = Math.max(-1.2, Math.min(1.2, this.orbitPitch - dy));
    }
  }

  /** True while the first-person head is turned away from the front (the HUD aids hide). */
  /** How far the pilot's head is turned left (+) or right (−), radians. */
  get headTurn() {
    return this.headYaw;
  }

  get headTurned() {
    return this.firstPerson && Math.hypot(this.headYaw, this.headPitch) > 0.3;
  }

  /**
   * Keep `p` out of the ground: compress the boom from `anchor` (a point known to be above it)
   * toward `p` until `p` clears it by CLEAR. Returns true if it had to.
   */
  private keepAboveGround(p: Vector3, anchor: Vector3) {
    if (!this.ground && !this.flatGround) return false;
    const h = (q: Vector3) => this.clearance(q);
    if (h(p) >= CLEAR) return false;
    // Bisect along anchor → p for the furthest point that is still clear.
    let lo = 0, hi = 1;
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      if (h(this.probe.lerpVectors(anchor, p, mid)) >= CLEAR) lo = mid;
      else hi = mid;
    }
    p.lerpVectors(anchor, p, lo);
    // Last resort (the anchor itself is low): straight up to CLEAR.
    this.raise(p);
    return true;
  }

  /** Height of a point above the ground, whichever kind of world it is. */
  private clearance(q: Vector3) {
    if (this.flatGround) return q.y - this.flatGround(q);
    const g = this.ground?.(q) ?? null;
    return g === null ? Infinity : q.length() - g;
  }

  /** Lift a point straight up until it clears the ground. */
  private raise(p: Vector3) {
    const up = CLEAR - this.clearance(p);
    if (up <= 0) return;
    if (this.flatGround) p.y += up;
    else p.multiplyScalar(1 + up / p.length());
  }

  /** First ↔ third person. */
  togglePerson() {
    this.firstPerson = !this.firstPerson;
    this.headYaw = this.headPitch = 0;
    return this.firstPerson ? COCKPITS[this.rig].label : this.views[this.view].label;
  }

  /** Swap the set of views for another vehicle (keeps the view index if it exists). */
  setRig(rig: keyof typeof RIGS) {
    this.rig = rig;
    this.views = RIGS[rig];
    this.view = Math.min(this.view, this.views.length - 1);
  }

  /** True when the camera is in the rigid docking view. */
  get docking() {
    return !this.firstPerson && !!this.views[this.view].rigid;
  }

  /** Ship-frame eye of the pilot (first person). */
  get cockpitEye() {
    return COCKPITS[this.rig].eye;
  }

  addShake(amount: number) {
    this.shake = Math.min(1.5, this.shake + amount);
  }

  /**
   * Title-screen camera: the concept art's view — looking almost straight
   * down on the ship, its nose pointing up and to the right across the frame.
   * We frame it a little right of centre so the menu text has room.
   */
  updateAttract(dt: number, ship: Craft) {
    this.orbitAngle += dt;
    const drift = Math.sin(this.orbitAngle * 0.12);
    const q = ship.quaternion;
    const up = this.up.set(0, 1, 0).applyQuaternion(q);
    const fwd = this.lookAt.set(0, 0, -1).applyQuaternion(q);
    const right = this.desired.crossVectors(fwd, up); // reuse temp
    // Above, slightly behind and to starboard; drifts gently so the scene breathes.
    const pos = ship.position.clone()
      .addScaledVector(up, 135)
      .addScaledVector(fwd, -28 + drift * 10)
      .addScaledVector(right, 22 + drift * 14);
    this.camera.position.lerp(pos, 1 - Math.exp(-2 * dt));
    // Screen-up = between the nose and the LEFT wing, so the nose points up
    // and to the right of the frame, like the concept art.
    this.camera.up.copy(fwd).addScaledVector(right, -0.62).normalize();
    // Aim left of the ship (in screen terms) so it sits in the right half.
    const screenLeft = this.desired.copy(right).multiplyScalar(-1).addScaledVector(fwd, -0.62).normalize();
    const target = ship.position.clone().addScaledVector(screenLeft, 30);
    this.camera.lookAt(target);
    if (Math.abs(this.camera.fov - 50) > 0.01 || this.camera.near !== NEAR) {
      this.camera.fov = 50;
      this.camera.near = NEAR;
      this.camera.updateProjectionMatrix();
    }
  }

  update(dt: number, ship: Craft) {
    if (this.firstPerson) return this.updateCockpit(dt, ship);
    if (this.flatGround && pointed(ship) && !this.views[this.view].rigid) return this.updateAir(dt, ship);
    if (this.camera.near !== this.farNear) {
      this.camera.near = this.farNear;
      this.camera.updateProjectionMatrix();
    }
    const v = this.views[this.view];
    // The shot, swung around the ship's own up and right axes by the orbit (Alt + mouse).
    this.qa.setFromAxisAngle(AXIS_Y, v.rigid ? 0 : this.orbitYaw);
    this.qb.setFromAxisAngle(AXIS_X, v.rigid ? 0 : this.orbitPitch);
    this.qa.multiply(this.qb).premultiply(ship.quaternion);
    this.desired.copy(v.offset).applyQuaternion(this.qa).add(ship.position);
    this.lookAt.copy(v.look).applyQuaternion(this.qa).add(ship.position);
    // Near the ground the boom shortens instead of passing through it.
    if (!v.rigid) this.keepAboveGround(this.desired, ship.position);
    this.looking = false;

    // Position spring. Stiffer at speed so the ship never leaves the frame.
    const stiffness = 7 + ship.speed * 0.01;
    if (this.follow && dt < 0.1) this.camera.position.addScaledVector(ship.velocity, dt * this.follow);
    if (v.rigid) this.camera.position.copy(this.desired);
    else this.camera.position.lerp(this.desired, 1 - Math.exp(-stiffness * dt));
    // The spring can still cut through a hill on its way: never below the ground.
    if (!v.rigid) this.raise(this.camera.position);

    // Orientation: look at the target with the ship's "up", smoothed with slerp
    // so rolls feel weighty instead of glued on.
    this.up.set(0, 1, 0).applyQuaternion(ship.quaternion);
    this.m.lookAt(this.camera.position, this.lookAt, this.up);
    this.q.setFromRotationMatrix(this.m);
    if (v.rigid) this.camera.quaternion.copy(this.q);
    else this.camera.quaternion.slerp(this.q, 1 - Math.exp(-9 * dt));

    // Impact shake decays quickly.
    if (this.shake > 0.001) {
      const s = this.shake * 3;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-5 * dt);
    }

    // FOV kick when boosting = cheap, powerful sense of speed.
    const fovTarget = v.rigid ? 46 : 62 + Math.min(1, ship.speed / 900) * 18;
    this.camera.fov += (fovTarget - this.camera.fov) * (1 - Math.exp(-3 * dt));
    this.camera.updateProjectionMatrix();
  }

  /**
   * In air: the camera looks where the pilot points, with the horizon level, and the ship banks and
   * climbs in front of it to get there. It stands rigidly behind her (a spring at 1,700 m/s trails by
   * tens of metres and shows every uneven frame); what she does is felt in a few metres of lag, the
   * width of the lens, and a hint of tilt. Slow and low it comes closer and looks down, to land by.
   */
  private updateAir(dt: number, ship: Craft & Pointed) {
    const cam = this.camera, v = this.views[this.view], aim = ship.aim, V = ship.speed;
    const cut = dt > 0.1 || aim.cuts !== this.cuts;
    this.cuts = aim.cuts;
    const ease = (rate: number) => (cut ? 1 : 1 - Math.exp(-rate * dt));
    if (!this.looking) {
      const k = 1 - ease(4);
      this.orbitYaw = wrap(this.orbitYaw) * k;
      this.orbitPitch *= k;
    }
    this.looking = false;

    // ---- where to look. Never faster than a head turns, for when the aim itself jumps.
    const most = cut ? Infinity : 7 * dt;
    this.yaw = wrap(this.yaw + Math.max(-most, Math.min(most, wrap(aim.yaw - this.yaw) * ease(14))));
    this.pitch += Math.max(-most, Math.min(most, (aim.pitch - this.pitch) * ease(14)));
    const slow = 1 - smooth(15, 45, V), height = Math.max(0, this.clearance(ship.position));
    this.tilt += (slow * (0.07 + 0.13 * (1 - smooth(90, 220, height))) * smooth(-0.5, -0.1, aim.pitch) * (1 - smooth(0, 0.4, this.over)) - this.tilt) * ease(1.6);

    // ---- how she stands in the picture: the shot's own place, closer when slow
    const size = 0.88 + 0.12 * smooth(20, 140, V);
    const place = (out: Vector3, yaw: number, pitch: number, over: number) => {
      this.qa.setFromAxisAngle(AXIS_Y, this.orbitYaw - yaw);
      this.qb.setFromAxisAngle(AXIS_X, Math.max(-1.45, Math.min(1.45, pitch + this.orbitPitch - this.tilt - over)));
      return out.copy(v.offset).multiplyScalar(size).applyQuaternion(this.qa.multiply(this.qb)).add(ship.position);
    };
    const reach = v.offset.length() * size, least = Math.min(1, NEAREST / reach);

    // ---- buildings: look at where the camera is, where it is turning to and where it will be shortly, so it moves before the corner arrives
    const free = (over: number) => {
      const turned = ship.sight(ship.position, place(this.desired, aim.yaw, aim.pitch, over), 4);
      const here = ship.sight(ship.position, place(this.desired, this.yaw, this.pitch, over), 4);
      this.probe.copy(ship.position).addScaledVector(ship.velocity, 0.45);
      return Math.min(turned, here, ship.sight(this.probe, this.desired.addScaledVector(ship.velocity, 0.45), 4));
    };
    let clear = free(0), over = 0;
    if (clear < 0.8)
      for (const o of OVER) {
        const c = free(o);
        if (c > clear + 0.08) (clear = c), (over = o);
        if (clear > 0.8) break;
      }
    this.over += (over - this.over) * ease(over > this.over ? 3 : 0.9);
    this.boom += (Math.max(least, clear) - this.boom) * ease(clear < this.boom ? 9 : 0.9);

    // ---- a few metres behind what she is doing
    this.lookAt.copy(ship.velocity).sub(this.lastVel);
    if (cut || this.lookAt.lengthSq() > 2500) this.lookAt.set(0, 0, 0), this.lastVel.copy(ship.velocity);
    else this.lastVel.addScaledVector(this.lookAt, ease(2.2));
    this.lookAt.multiplyScalar(this.calm ? 0 : -0.45).clampLength(0, 11);
    this.drag.lerp(this.lookAt, ease(8));

    const p = place(this.desired, this.yaw, this.pitch, this.over).sub(ship.position).multiplyScalar(this.boom).add(this.drag).add(ship.position);
    // The last word: never in a wall (looking back from inside one there is nothing in the way) nor under the ground.
    // One that only passes between the two is slipped past quickly: a jump would be worse than losing her for a blink.
    const seen = ship.sight(ship.position, p, 2.5);
    if (seen < 1) {
      const inside = ship.sight(p, ship.position, 2.5) === 1;
      const short = 1 - (1 - Math.min(1, Math.max(seen, (NEAREST * 0.8) / p.distanceTo(ship.position)))) * (inside ? 1 : ease(16));
      this.boom *= short;
      p.lerp(ship.position, 1 - short);
    }
    this.raise(p);
    cam.position.copy(p);

    // ---- the picture: along the aim; over a building dipped less than the boom is, so the ring stays in it, and slow and low more, so the ground under her does
    this.lookAt.copy(v.look).sub(v.offset);
    this.probe.set(1, 0, 0).applyQuaternion(ship.quaternion);
    this.lean += ((this.calm ? 0 : this.probe.y * 0.09) - this.lean) * ease(3);
    const side = Math.atan2(-this.lookAt.x, -this.lookAt.z), rise = Math.atan2(this.lookAt.y, Math.hypot(this.lookAt.x, this.lookAt.z));
    this.qa.setFromAxisAngle(AXIS_Y, this.orbitYaw - this.yaw + side);
    this.qb.setFromAxisAngle(AXIS_X, Math.max(-1.5, Math.min(1.5, this.pitch + rise + this.orbitPitch - this.tilt * 1.5 - this.over * 0.64)));
    cam.quaternion.copy(this.qa.multiply(this.qb)).multiply(this.q.setFromAxisAngle(AXIS_Z, this.lean));
    cam.up.set(0, 1, 0);

    if (this.shake > 0.001 && dt > 0) {
      const s = this.shake * 3;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-5 * dt);
    }
    // Narrow to land by, wide at speed.
    const fov = 58 + 8 * smooth(30, 260, V) + 13 * smooth(260, 1400, V) + (ship.boosting ? 3 : 0) + 8 * this.over;
    cam.fov += (fov - cam.fov) * ease(2.5);
    cam.updateProjectionMatrix();
  }

  /**
   * First person: bolted to the seat, with the head riding a stiff spring so
   * thrust and braking lean you back and forward a few centimetres (the
   * vestibular cue that sells acceleration), and impacts jolt it.
   */
  private updateCockpit(dt: number, ship: Craft) {
    const c = COCKPITS[this.rig];
    const cam = this.camera;
    if (dt > 0.1) this.sway.set(0, 0, 0), this.swayV.set(0, 0, 0); // a cut, not a frame: no lurch
    else if (dt > 0) {
      // Acceleration in the ship's frame; the head lags it (pushed back under thrust).
      this.accel.copy(ship.velocity).sub(this.lastVel).divideScalar(Math.max(dt, 1e-3));
      this.q.copy(ship.quaternion).invert();
      this.accel.applyQuaternion(this.q);
      const k = 140, damp = 2 * Math.sqrt(k) * 0.7;
      const target = this.desired.copy(this.accel).multiplyScalar(-0.0016).clampLength(0, 0.09);
      this.swayV.addScaledVector(target.sub(this.sway), k * dt).multiplyScalar(Math.exp(-damp * dt));
      this.sway.addScaledVector(this.swayV, dt).clampLength(0, 0.12);
    }
    this.lastVel.copy(ship.velocity);
    // Head-look eases back to the front when Alt is let go.
    if (!this.looking && dt > 0) {
      const k = Math.exp(-4 * dt);
      this.headYaw *= k;
      this.headPitch *= k;
    }
    // Flying by pointing, the pilot looks to where he points: up through the canopy in a steep turn.
    if (this.flatGround && pointed(ship)) {
      const a = ship.aim, ease = dt > 0.1 ? 1 : 1 - Math.exp(-5 * dt), c = Math.cos(a.pitch);
      this.probe.set(Math.sin(a.yaw) * c, Math.sin(a.pitch), -Math.cos(a.yaw) * c).applyQuaternion(this.qa.copy(ship.quaternion).invert());
      const side = Math.atan2(-this.probe.x, -this.probe.z), rise = Math.asin(Math.max(-1, Math.min(1, this.probe.y)));
      this.nodYaw += ((this.looking ? 0 : Math.max(-1.1, Math.min(1.1, side * 0.75))) - this.nodYaw) * ease;
      this.nodPitch += ((this.looking ? 0 : Math.max(-0.3, Math.min(0.7, rise * 0.75))) - this.nodPitch) * ease;
    } else this.nodYaw = this.nodPitch = 0;
    this.looking = false;
    const yaw = this.headYaw + this.nodYaw, pitch = this.headPitch + this.nodPitch;
    cam.position.copy(c.eye).add(this.sway).applyQuaternion(ship.quaternion).add(ship.position);
    this.up.set(0, 1, 0).applyQuaternion(ship.quaternion);
    this.lookAt.copy(c.look).applyQuaternion(ship.quaternion).add(ship.position);
    this.m.lookAt(cam.position, this.lookAt, this.up);
    cam.quaternion.setFromRotationMatrix(this.m);
    if (yaw !== 0 || pitch !== 0) {
      // The head turns on the top of the neck, just behind and below the eyes, so the eyes
      // swing a little as a real head's do (the torso takes the rest of a look back: Cockpit).
      this.probe.copy(PIVOT_TO_EYES).applyQuaternion(cam.quaternion);
      cam.position.sub(this.probe);
      this.qa.setFromAxisAngle(AXIS_Y, yaw);
      this.qb.setFromAxisAngle(AXIS_X, pitch);
      cam.quaternion.multiply(this.qa).multiply(this.qb);
      cam.position.add(this.probe.copy(PIVOT_TO_EYES).applyQuaternion(cam.quaternion));
    }
    cam.up.copy(this.up);
    if (this.shake > 0.001) {
      const s = this.shake * 0.12;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.rotateZ((Math.random() - 0.5) * this.shake * 0.01);
      this.shake *= Math.exp(-5 * dt);
    }
    const fov = c.fov + Math.min(1, ship.speed / 900) * 10;
    cam.fov += (fov - cam.fov) * (Math.abs(cam.fov - fov) > 8 ? 1 : 1 - Math.exp(-3 * dt));
    cam.near = this.flatGround ? this.farNear : c.near;
    cam.updateProjectionMatrix();
  }
}
