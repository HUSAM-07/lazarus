import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  type Object3D,
} from "three";
import type { Input } from "../engine/input";
import { strideAt } from "../person/gait";
import type { Person, PersonPose } from "../person";
import type { Suit } from "./suit";

/**
 * Walking on the Moon.
 *
 * Numbers from the Apollo record and the biomechanics literature
 * (tasks/research-v08.md):
 *  - g = 1.62 m/s². A jump at 1.27 m/s rises 0.5 m and hangs for 1.57 s.
 *  - Suited astronauts walk below ~0.75 m/s; faster, they switch to the
 *    "lope", a skipping bound at 1.2–2.2 m/s with a flight phase each stride.
 *  - Traction is weight-limited: friction × 1/6 g gives only ~0.8–1.4 m/s² to
 *    speed up, turn or stop — you plan your stops. (We use the upper end.)
 *  - Bodies lean well forward to put the push behind the centre of mass;
 *    the pressurised suit keeps the knees stiff.
 *  - Kicked dust flies on clean parabolas: no air to slow it or hold it up.
 */
export const EVA = {
  g: 1.62,
  // Brisker than Apollo's 0.7–2.2 m/s: the suits are lighter and players have places to be.
  walk: 1.25,
  lope: 3.0,
  accel: 1.9,
  airAccel: 0.15,
  jump: 1.27,
  hop: 0.62, // lope flight phase: ~0.75 s
  stepUp: 0.45,
  radius: 0.45,
} as const;

export type Gait = { readonly [K in keyof typeof EVA]: number };

/**
 * The same person at home: 9.81 m/s². Boots grip (traction scales with weight),
 * so starts and stops are quick; Shift is a run, not a lope (a flight phase of
 * a tenth of a second is part of the stride, not a bound); a jump clears 35 cm
 * and is over in half a second.
 */
export const EARTH_GAIT: Gait = { ...EVA, g: 9.81, walk: 1.6, lope: 4.4, accel: 7, airAccel: 0.6, jump: 2.62, hop: 0 };

/** What the astronaut can stand on and bump into. */
export interface EvaWorld {
  /**
   * Radius (distance from the Moon's centre) of the highest walkable surface
   * under `p` that is no more than `stepUp` above `p` — terrain, pad deck or ramp.
   */
  groundRadius(p: Vector3, stepUp: number): number;
  /** Earth surface radius at the player's feet, or -Infinity on dry land. */
  waterRadius?(p: Vector3, time: number): number;
  /** Vertical cylinders (world centre on the ground, radius). */
  obstacles(): Iterable<{ at: Vector3; r: number }>;
}

export interface EvaEvents {
  footstep(strength: number, at: Vector3): void;
  land(speed: number): void;
  flagThud(n: number): void;
  waterStroke?(strength: number, entry: boolean): void;
}


/**
 * The astronaut: a kinematic character controller on a sphere (gravity
 * points at the Moon's centre, "up" changes as you walk), a procedural gait
 * driven by distance travelled, and the camera that orbits them.
 */
export class Astronaut {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  /** Unit tangent the body faces; the camera's heading. */
  readonly facing = new Vector3(0, 0, -1);
  readonly camHeading = new Vector3(0, 0, -1);
  camPitch = 0.32;
  camDistance = 5.2;
  /** First person: the camera is the helmet; the body turns with the view. */
  firstPerson = false;
  onGround = true;
  swimming = false;
  gait: "idle" | "walk" | "lope" | "air" = "idle";
  /** Distance walked this EVA (m). */
  walked = 0;
  /** Set while a scripted move (down or up the ramp) drives the body. */
  scripted = false;

  private up = new Vector3();
  private phase = 0;
  private lastStep = 0;
  private airTime = 0;
  private lean = 0;
  /**
   * Secondary motion. The suit and PLSS are ~120 kg on a 75 kg person: the
   * torso answers acceleration late and overshoots (a damped spring in pitch
   * and roll), and a landing sinks the body into the knees before it rises.
   */
  private sway = { pitch: 0, pitchV: 0, roll: 0, rollV: 0 };
  private crouch = 0;
  private crouchV = 0;
  private lastVH = new Vector3();
  private horizontal = new Vector3();
  private beforeMove = new Vector3();
  private accel = new Vector3();
  private plantT = -1;
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private m = new Matrix4();
  /** Out of the space suit: he moves himself (src/person); we only say how fast and which way. */
  private person: Person | null = null;
  private asked: PersonPose = { mode: "idle", speed: 0, phase: 0, turn: 0, steer: 0, look: { yaw: 0, pitch: 0 } };
  private wasFacing = new Vector3();

  constructor(
    readonly suit: Suit,
    private world: EvaWorld,
    private events: EvaEvents,
    /** Gravity, speeds and grip: the Moon's unless told otherwise. */
    private k: Gait = EVA,
  ) {
    if (!("pose" in suit)) return;
    this.person = suit as Person;
    const p = new Vector3();
    this.person.setGround((x, z) => this.world.groundRadius(p.set(x, 0.3, z).applyMatrix4(suit.root.matrix), this.k.stepUp) - this.position.length());
  }

  /** Stand at a world point facing `toward` (projected flat). */
  place(at: Vector3, toward: Vector3) {
    this.position.copy(at);
    this.velocity.set(0, 0, 0);
    this.up.copy(at).normalize();
    this.facing.copy(toward).sub(at).projectOnPlane(this.up).normalize();
    this.camHeading.copy(this.facing);
    this.onGround = true;
    this.swimming = false;
    this.gait = "idle";
    this.walked = 0;
    this.plantT = -1;
    this.suit.rest();
    // A first-person cut reads the neck before the next physics update.
    // Put it at the spawn point now, including the local Earth offset.
    this.orient(this.up);
    this.pose(0, 0);
  }

  /** Start the flag-planting animation (1.6 s of arm work). */
  startPlant() {
    this.plantT = 0;
  }

  get planting() {
    return this.plantT >= 0;
  }

  update(dt: number, input: Input | null, time: number) {
    const up = this.up.copy(this.position).normalize();
    // Keep the tangent frame tangent as the ground curves under us.
    this.facing.projectOnPlane(up).normalize();
    this.camHeading.projectOnPlane(up).normalize();

    // ---------------------------------------------------------------- look
    if (input) {
      this.camHeading.applyAxisAngle(up, -input.look.x);
      // Third person: camPitch lifts the camera over the shoulder. First person: it is the
      // head's downward tilt, so the range runs from looking at your boots to the sky.
      this.camPitch = this.firstPerson
        ? Math.min(1.35, Math.max(-1.2, this.camPitch + input.look.y))
        : Math.min(1.25, Math.max(-0.35, this.camPitch + input.look.y));
    }

    // ---------------------------------------------------------------- intent
    const right = this.tmp2.crossVectors(this.camHeading, up).normalize();
    let fwd = 0;
    let strafe = 0;
    let lope = false;
    if (input && !this.scripted && this.plantT < 0) {
      fwd = (input.down("KeyW") ? 1 : 0) - (input.down("KeyS") ? 1 : 0);
      strafe = (input.down("KeyD") ? 1 : 0) - (input.down("KeyA") ? 1 : 0);
      lope = input.down("ShiftLeft", "ShiftRight");
    }
    const want = this.tmp.copy(this.camHeading).multiplyScalar(fwd).addScaledVector(right, strafe);
    const moving = want.lengthSq() > 0;
    const water = !this.scripted && this.world.waterRadius ? this.world.waterRadius(this.position, time) : -Infinity;
    const immersion = water - this.position.length();
    const entered = !this.swimming && immersion >= 1.24;
    this.swimming = this.swimming ? immersion >= 0.92 : entered;
    if (moving) want.normalize().multiplyScalar(this.swimming ? (lope ? 1.65 : 1.05) : lope ? this.k.lope : this.k.walk);

    // Split velocity into vertical and horizontal parts.
    let vUp = this.velocity.dot(up);
    const vH = this.horizontal.copy(this.velocity).addScaledVector(up, -vUp);

    if (this.swimming) {
      this.onGround = false;
      if (entered) this.events.waterStroke?.(Math.min(1, 0.45 + Math.abs(vUp) * 0.09), true);
      vH.lerp(want, 1 - Math.exp(-1.75 * dt));
      // Damped heave around shoulder depth. An entry carries downward momentum;
      // the water arrests it, then lifts the swimmer back toward the surface.
      const draft = 1.39 - Math.min(1, vH.length()) * 0.16;
      const drag = Math.exp(-5.8 * dt);
      vUp = vUp * drag + 21 * (immersion - draft) * (1 - drag) / 5.8;
    } else if (this.onGround && !this.scripted) {
      // Traction-limited: you can't change speed faster than friction allows.
      const dv = want.sub(vH);
      const max = this.k.accel * dt;
      if (dv.length() > max) dv.setLength(max);
      vH.add(dv);
      if (input?.justPressed("Space") && this.plantT < 0) {
        vUp = this.k.jump;
        this.onGround = false;
      } else if (this.k.hop > 0 && lope && moving && vH.length() > 1.2 && this.lastStep > 0.25) {
        // The lope's push-off: a low bound each stride.
        vUp = this.k.hop * Math.min(1, vH.length() / this.k.lope);
        this.onGround = false;
        this.lastStep = 0;
        this.events.footstep(0.9, this.position);
      }
    } else if (!this.onGround && moving) {
      // Almost no control in the air: a bit of body English.
      vH.addScaledVector(want.sub(vH).normalize(), this.k.airAccel * dt);
    }
    if (!this.onGround && !this.swimming) vUp -= this.k.g * dt;
    this.velocity.copy(vH).addScaledVector(up, vUp);

    // ---------------------------------------------------------------- move
    if (this.swimming) this.beforeMove.copy(this.position);
    this.position.addScaledVector(this.velocity, dt);
    this.collide(up);

    const r = this.position.length();
    const ground = this.world.groundRadius(this.position, this.k.stepUp);
    if (this.swimming) {
      this.airTime = 0;
      if (ground > r + this.k.stepUp) {
        // A sheer quay cannot be climbed by swimming into it.
        this.position.copy(this.beforeMove);
        this.velocity.copy(up).multiplyScalar(vUp);
      } else if (ground >= r) {
        this.position.multiplyScalar(ground / r);
        if (vUp < 0) this.velocity.addScaledVector(up, -vUp);
        if (water - ground < 0.92) {
          this.swimming = false;
          this.onGround = true;
        }
      }
    } else if (r <= ground + 0.002 || (this.onGround && r - ground < 0.25)) {
      // Touchdown (or stepping down a small ledge while walking).
      if (!this.onGround && this.airTime > 0.25) {
        this.events.land(Math.max(0, -vUp));
        this.crouchV += Math.min(4, Math.max(0, -vUp) * 1.6);
      }
      if (!this.onGround) this.lastStep = 0;
      this.position.multiplyScalar(ground / r);
      if (vUp < 0) this.velocity.addScaledVector(up, -this.velocity.dot(up));
      this.onGround = true;
      this.airTime = 0;
    } else {
      this.onGround = false;
      this.airTime += dt;
    }

    // ---------------------------------------------------------------- body
    const speed = vH.copy(this.velocity).projectOnPlane(up).length();
    if (this.firstPerson && !this.scripted && this.plantT < 0) {
      // First person: the body turns with the head (a quick pivot, so walking backwards stays possible).
      const ang = Math.atan2(this.tmp2.crossVectors(this.facing, this.camHeading).dot(up), this.facing.dot(this.camHeading));
      this.facing.applyAxisAngle(up, Math.sign(ang) * Math.min(Math.abs(ang), 6 * dt));
    } else if (speed > 0.15 && (moving || this.scripted)) {
      // Turn the body toward travel — slowly, like a 90 kg suit does.
      const dir = this.tmp.copy(vH).normalize();
      const ang = Math.atan2(this.tmp2.crossVectors(this.facing, dir).dot(up), this.facing.dot(dir));
      this.facing.applyAxisAngle(up, Math.sign(ang) * Math.min(Math.abs(ang), 3.2 * dt));
    }
    this.gait = !this.onGround ? "air" : speed < 0.08 ? "idle" : speed > 1.7 && this.k.hop > 0 ? "lope" : "walk";
    this.walked += speed * dt;
    this.lastStep += dt;

    // Footfalls: one each half gait cycle on the ground.
    const stride = this.gait === "lope" ? 1.7 : 0.95 + Math.max(0, speed - 1.7) * 0.42; // a run lengthens the step
    const before = Math.floor(this.phase / Math.PI);
    if (this.swimming) {
      this.phase += (0.32 + Math.min(speed, 1.65) * 0.28) * Math.PI * 2 * dt;
      if (Math.floor(this.phase / Math.PI) !== before) this.events.waterStroke?.(0.16 + Math.min(speed, 1.65) * 0.2, false);
    }
    else if (this.person) this.phase += ((vH.dot(this.facing) < -0.3 * speed ? -speed : speed) / strideAt(speed)) * Math.PI * 2 * (this.onGround ? dt : 0);
    else if (this.onGround) this.phase += (speed / stride) * Math.PI * 2 * dt;
    if (this.gait === "walk" && Math.floor(this.phase / Math.PI) !== before) {
      this.events.footstep(0.45 + speed * 0.3, this.position);
      this.lastStep = 0;
    }

    if (this.plantT >= 0) {
      const before = Math.floor(this.plantT / 0.38);
      this.plantT += dt;
      const n = Math.floor(this.plantT / 0.38);
      if (n !== before && n >= 1 && n <= 3) this.events.flagThud(n);
      if (this.plantT > 1.6) this.plantT = -1;
    }

    // Horizontal acceleration (smoothed), for the torso's lag.
    if (dt > 0) this.accel.lerp(this.tmp.copy(vH).sub(this.lastVH).divideScalar(dt), Math.min(1, dt * 12));
    this.lastVH.copy(vH);
    this.orient(up);
    this.secondary(dt, up);
    if (this.person) this.poseLive(this.person, speed, dt);
    else this.pose(speed, time);
  }

  private poseLive(person: Person, speed: number, dt: number) {
    const a = this.asked, up = this.up, angle = (from: Vector3, to: Vector3) => Math.atan2(this.tmp.crossVectors(from, to).dot(up), from.dot(to));
    a.mode = this.swimming ? "swim" : !this.onGround ? "air" : speed < 0.08 ? "idle" : speed > 2.2 ? "run" : "walk";
    a.speed = speed;
    a.phase = this.phase;
    a.turn = dt > 0 ? angle(this.wasFacing, this.facing) / dt : 0;
    this.wasFacing.copy(this.facing);
    a.look.yaw = this.firstPerson ? 0 : angle(this.facing, this.camHeading);
    a.look.pitch = this.firstPerson ? -this.camPitch : 0;
    // Looking back at the camera would mean an owl's neck: past a right angle he looks ahead.
    if (Math.abs(a.look.yaw) > 1.9) a.look.yaw = 0;
    person.pose(a, dt);
  }

  /** Push out of vertical cylinders (ship legs, props). */
  private collide(up: Vector3) {
    for (const o of this.world.obstacles()) {
      const d = this.tmp.copy(this.position).sub(o.at).projectOnPlane(up);
      const min = o.r + this.k.radius;
      const len = d.length();
      if (len >= min || len < 1e-6) continue;
      d.multiplyScalar((min - len) / len);
      this.position.add(d);
      const n = d.normalize();
      const vn = this.velocity.dot(n);
      if (vn < 0) this.velocity.addScaledVector(n, -vn);
    }
  }

  private orient(up: Vector3) {
    // Suit faces −Z: z axis = −facing, y = up.
    const z = this.tmp.copy(this.facing).negate();
    const x = this.tmp2.crossVectors(up, z).normalize();
    this.m.makeBasis(x, up, z);
    this.suit.root.quaternion.setFromRotationMatrix(this.m);
    this.suit.root.position.copy(this.position);
  }

  /** Springs: torso sway from acceleration, knee compression from landings. */
  private secondary(dt: number, up: Vector3) {
    if (dt <= 0) return;
    const h = Math.min(dt, 1 / 30);
    const right = this.tmp2.crossVectors(this.facing, up);
    const aF = this.accel.dot(this.facing);
    const aR = this.accel.dot(right);
    // Lean into acceleration (forward when speeding up, back when braking, into turns), sluggishly.
    const w = 7, z = 0.42;
    const sw = this.sway;
    const tP = Math.max(-0.28, Math.min(0.28, -0.07 * aF));
    const tR = Math.max(-0.22, Math.min(0.22, -0.06 * aR));
    sw.pitchV += (w * w * (tP - sw.pitch) - 2 * z * w * sw.pitchV) * h;
    sw.rollV += (w * w * (tR - sw.roll) - 2 * z * w * sw.rollV) * h;
    sw.pitch += sw.pitchV * h;
    sw.roll += sw.rollV * h;
    // Landing: knees take the hit, then the legs press back up (stiffer, well damped).
    const wc = 11, zc = 0.6;
    this.crouchV += (-wc * wc * this.crouch - 2 * zc * wc * this.crouchV) * h;
    this.crouch = Math.max(-0.05, Math.min(0.9, this.crouch + this.crouchV * h));
  }

  /** Procedural gait: joint angles from the gait phase. */
  private pose(speed: number, time: number) {
    const b = this.suit.bones;
    const s = Math.min(this.k.hop > 0 ? 1 : 1.75, speed / 1.2); // a run swings wider
    const φ = this.phase;
    const targetLean = this.gait === "lope" ? -0.32 : this.gait === "walk" ? -0.12 - 0.08 * s : this.gait === "air" ? -0.22 : 0;
    this.lean += (targetLean - this.lean) * Math.min(1, 4 * (1 / 60));
    const sw = this.sway;
    b.spine.rotation.x = this.lean * 0.6 + sw.pitch * 0.6;
    b.spine.rotation.z = sw.roll * 0.7;
    b.chest.rotation.x = this.lean * 0.4 + sw.pitch * 0.4 + Math.sin(time * 1.7) * 0.015; // breathing
    b.chest.rotation.z = sw.roll * 0.3;
    b.neck.rotation.x = -(this.lean + sw.pitch) * 0.7; // keep the visor on the horizon
    // The head turns toward where you're looking (third person: the camera's heading).
    const look = Math.atan2(this.tmp.crossVectors(this.facing, this.camHeading).dot(this.up), this.facing.dot(this.camHeading));
    b.neck.rotation.y += (Math.max(-0.6, Math.min(0.6, this.firstPerson ? 0 : look)) - b.neck.rotation.y) * 0.12;

    let hipL = 0, hipR = 0, kneeL = -0.05, kneeR = -0.05, shL = 0, shR = 0;
    if (this.gait === "walk") {
      hipL = 0.36 * s * Math.sin(φ);
      hipR = 0.36 * s * Math.sin(φ + Math.PI);
      kneeL = -0.08 - 0.5 * s * Math.max(0, Math.cos(φ));
      kneeR = -0.08 - 0.5 * s * Math.max(0, Math.cos(φ + Math.PI));
      shL = -0.22 * s * Math.sin(φ);
      shR = -0.22 * s * Math.sin(φ + Math.PI);
    } else if (this.gait === "lope") {
      // Skipping bound: the legs move nearly together, one leading.
      hipL = 0.5 * Math.sin(φ) + 0.15;
      hipR = 0.5 * Math.sin(φ - 0.7) + 0.15;
      kneeL = -0.18 - 0.35 * Math.max(0, Math.cos(φ));
      kneeR = -0.18 - 0.35 * Math.max(0, Math.cos(φ - 0.7));
      shL = 0.25 - 0.2 * Math.sin(φ);
      shR = 0.25 - 0.2 * Math.sin(φ - 0.7);
    } else if (this.gait === "air") {
      hipL = 0.35;
      hipR = 0.1;
      kneeL = -0.45;
      kneeR = -0.25;
      shL = shR = 0.35;
    }
    const c = Math.max(0, this.crouch);
    hipL += c * 0.55;
    hipR += c * 0.55;
    kneeL -= c * 1.05;
    kneeR -= c * 1.05;
    b.hipL.rotation.x = hipL - this.lean * 0.4;
    b.hipR.rotation.x = hipR - this.lean * 0.4;
    b.kneeL.rotation.x = kneeL;
    b.kneeR.rotation.x = kneeR;
    b.ankleL.rotation.x = -(hipL + kneeL) * 0.5 + this.lean * 0.3;
    b.ankleR.rotation.x = -(hipR + kneeR) * 0.5 + this.lean * 0.3;
    b.shoulderL.rotation.set(shL, 0, -0.18);
    b.shoulderR.rotation.set(shR, 0, 0.18);
    b.elbowL.rotation.x = b.elbowR.rotation.x = 0.35 + 0.25 * s;
    // Pelvis bob: lowest mid-stance.
    const bob = this.gait === "walk" ? -0.025 * s * Math.abs(Math.cos(φ)) : this.gait === "lope" ? -0.05 : 0;
    b.pelvis.position.y = this.suit.dims.pelvis + bob - (this.gait === "lope" ? 0.04 : 0) - c * 0.2;
    // Arms hang from the shoulders, so they swing behind the torso's sway.
    b.shoulderL.rotation.x -= sw.pitch * 0.8;
    b.shoulderR.rotation.x -= sw.pitch * 0.8;
    b.shoulderL.rotation.z -= Math.max(0, sw.roll) * 0.6 + c * 0.15;
    b.shoulderR.rotation.z += Math.max(0, -sw.roll) * 0.6 + c * 0.15;

    if (this.plantT >= 0) {
      // Both hands on the staff, driving it down in three shoves.
      const t = this.plantT;
      const shove = t < 0.3 ? t / 0.3 : 1 - 0.25 * Math.abs(Math.sin(((t - 0.3) / 0.38) * Math.PI));
      b.shoulderL.rotation.set(1.25 * shove, 0, 0.15);
      b.shoulderR.rotation.set(1.35 * shove, 0, -0.15);
      b.elbowL.rotation.x = b.elbowR.rotation.x = 0.9 - 0.4 * shove;
      b.spine.rotation.x = -0.2 * shove;
    }
  }

  /** Third-person camera: behind and above, never under the ground; `keepOut` may move it clear of solid things. */
  cameraPose(cam: Object3D, groundRadius: (p: Vector3) => number, keepOut?: (p: Vector3) => void) {
    const up = this.up;
    if (this.firstPerson) {
      // The eye: inside the helmet bubble, a little ahead of the neck bone (it follows the gait's lean).
      this.suit.bones.neck.getWorldPosition(cam.position);
      cam.position.addScaledVector(up, 0.17).addScaledVector(this.facing, 0.06);
      const look = this.tmp2.copy(this.camHeading).multiplyScalar(Math.cos(this.camPitch)).addScaledVector(up, -Math.sin(this.camPitch));
      cam.up.copy(up);
      cam.lookAt(this.tmp.copy(cam.position).add(look));
      return;
    }
    const head = this.tmp.copy(this.position).addScaledVector(up, 1.55);
    const back = this.tmp2.copy(this.camHeading).negate();
    const dir = back.multiplyScalar(Math.cos(this.camPitch)).addScaledVector(up, Math.sin(this.camPitch));
    cam.position.copy(head).addScaledVector(dir, this.camDistance).addScaledVector(up, 0.4);
    keepOut?.(cam.position);
    const r = cam.position.length();
    const floor = groundRadius(cam.position) + 0.35;
    if (r < floor) cam.position.multiplyScalar(floor / r);
    cam.up.copy(up);
    cam.lookAt(head.addScaledVector(up, 0.1).addScaledVector(this.camHeading, 1.2));
  }
}

// ------------------------------------------------------------------ the flag

function flagTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 320;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 512, 320);
  grad.addColorStop(0, "#0e1830");
  grad.addColorStop(1, "#1d2c52");
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 320);
  // The broken moon: a disc with a bite out of it, and a glowing crack.
  g.save();
  g.translate(150, 160);
  g.fillStyle = "#d8d6d0";
  g.beginPath();
  g.arc(0, 0, 88, 0.55, Math.PI * 2 - 0.15);
  g.arc(70, -10, 46, Math.PI * 1.15, Math.PI * 0.55, true);
  g.closePath();
  g.fill();
  g.strokeStyle = "#ff8a3a";
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(40, -18);
  g.lineTo(-8, 6);
  g.lineTo(-30, -14);
  g.lineTo(-62, 20);
  g.stroke();
  g.restore();
  g.fillStyle = "#f3f1ea";
  g.font = "600 64px 'PP Frama', 'Helvetica Neue', sans-serif";
  g.textBaseline = "middle";
  g.fillText("LAZARUS", 262, 140);
  g.font = "500 22px 'PP Frama', 'Helvetica Neue', sans-serif";
  g.fillStyle = "#9fb4dd";
  g.fillText("TRANQUILITY BASE", 266, 196);
  g.fillStyle = "#ff8a3a";
  g.fillRect(266, 222, 210, 4);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * The flag, Apollo-style: a 2.3 m staff driven ~0.46 m into the regolith (it
 * only goes in so far — compacted soil under a loose top layer), a
 * telescoping crossbar along the top edge because there's no air to fly it,
 * and a ripple frozen into the cloth from being unfurled.
 */
export class Flag {
  readonly root = new Group();
  private staff: Group;
  private depth = 0;
  private target = 0;

  constructor() {
    const pole = new MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.85, roughness: 0.3 });
    this.staff = new Group();
    const shaft = new Mesh(new CylinderGeometry(0.018, 0.022, 2.3, 10), pole);
    shaft.position.y = 1.15;
    this.staff.add(shaft);
    const bar = new Mesh(new CylinderGeometry(0.012, 0.012, 1.25, 8), pole);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0.625, 2.22, 0);
    this.staff.add(bar);
    // Cloth: a plane with a frozen ripple (and the bottom corner curling).
    const geo = new PlaneGeometry(1.2, 0.78, 24, 8);
    const pos = geo.getAttribute("position") as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + 0.6;
      const y = pos.getY(i);
      pos.setZ(i, 0.05 * Math.sin(x * 7.5) * (x / 1.2) + 0.06 * Math.max(0, -y - 0.1) * x);
      pos.setX(i, x);
    }
    geo.computeVertexNormals();
    const cloth = new Mesh(geo, new MeshStandardMaterial({ map: flagTexture(), side: DoubleSide, roughness: 0.85 }));
    cloth.position.set(0.02, 2.22 - 0.39, 0);
    this.staff.add(cloth);
    this.root.add(this.staff);
    this.root.visible = false;
  }

  /** Stand it at a ground point, cloth toward `facing`, ready to be driven in. */
  plant(at: Vector3, facing: Vector3) {
    const up = at.clone().normalize();
    const x = facing.clone().projectOnPlane(up).normalize();
    const z = new Vector3().crossVectors(x, up);
    this.root.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, up, z));
    this.root.position.copy(at);
    this.root.visible = true;
    this.depth = 0;
    this.target = 0;
    this.staff.position.y = 0;
  }

  /** One shove: 0.15 m deeper, to a 0.46 m maximum. */
  drive() {
    this.target = Math.min(0.46, this.target + 0.155);
  }

  update(dt: number) {
    this.depth += (this.target - this.depth) * Math.min(1, dt * 14);
    this.staff.position.y = -this.depth;
    // A slight lean that settles as it goes in.
    this.staff.rotation.z = 0.08 * (1 - this.depth / 0.46);
  }

  hide() {
    this.root.visible = false;
  }
}

// ------------------------------------------------------------- footprints & dust

function bootTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.beginPath();
  g.ellipse(32, 40, 22, 34, 0, 0, Math.PI * 2);
  g.ellipse(32, 98, 17, 24, 0, 0, Math.PI * 2);
  g.fill();
  // The tread: ribs across the sole.
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = "rgba(0,0,0,0.45)";
  for (let y = 12; y < 124; y += 9) g.fillRect(8, y, 48, 3);
  return new CanvasTexture(c);
}

/** Boot prints that stay where you walked (they'd last millions of years). */
export class Footprints {
  readonly mesh: InstancedMesh;
  private n = 0;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3(1, 1, 1);
  private left = false;

  constructor(private max = 600) {
    const geo = new PlaneGeometry(0.16, 0.32);
    geo.rotateX(-Math.PI / 2);
    const mat = new MeshBasicMaterial({ map: bootTexture(), transparent: true, depthWrite: false, color: new Color(0.25, 0.25, 0.25) });
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    this.mesh = new InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  add(at: Vector3, facing: Vector3) {
    const up = at.clone().normalize();
    const side = new Vector3().crossVectors(facing, up).normalize().multiplyScalar(this.left ? -0.13 : 0.13);
    this.left = !this.left;
    const p = at.clone().add(side).addScaledVector(up, 0.012);
    const z = facing.clone().negate();
    const x = new Vector3().crossVectors(up, z).normalize();
    this.q.setFromRotationMatrix(this.m.makeBasis(x, up, z));
    this.m.compose(p, this.q, this.s);
    this.mesh.setMatrixAt(this.n % this.max, this.m);
    this.n++;
    this.mesh.count = Math.min(this.n, this.max);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.n = 0;
    this.mesh.count = 0;
  }
}

/** Kicked-up regolith: ballistic grains, no drag, gone when they land. */
export class RegolithDust {
  readonly points: Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;
  private ground: (p: Vector3) => number;
  private p = new Vector3();

  constructor(ground: (p: Vector3) => number, private max = 400) {
    this.ground = ground;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(this.pos, 3));
    this.points = new Points(
      geo,
      new PointsMaterial({ color: new Color(0.3, 0.29, 0.27), size: 0.03, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false }),
    );
    this.points.frustumCulled = false;
  }

  /** A spray from a footfall: grains thrown forward-and-out at 0.5–2 m/s. */
  kick(at: Vector3, dir: Vector3, n: number, speed = 1) {
    const up = this.p.copy(at).normalize();
    for (let k = 0; k < n; k++) {
      const i = this.next++ % this.max;
      const a = Math.random() * Math.PI * 2;
      const out = 0.3 + Math.random() * 0.9;
      const vx = Math.cos(a) * out + dir.x * speed * 0.8;
      const vy = Math.sin(a) * out + dir.y * speed * 0.8;
      const vz = (Math.random() - 0.5) * out + dir.z * speed * 0.8;
      const lift = (0.4 + Math.random() * 1.2) * speed;
      this.pos[i * 3] = at.x + up.x * 0.03;
      this.pos[i * 3 + 1] = at.y + up.y * 0.03;
      this.pos[i * 3 + 2] = at.z + up.z * 0.03;
      // Remove the radial part of the random spread, then add a clean upward throw.
      const radial = vx * up.x + vy * up.y + vz * up.z;
      this.vel[i * 3] = vx - radial * up.x + up.x * lift;
      this.vel[i * 3 + 1] = vy - radial * up.y + up.y * lift;
      this.vel[i * 3 + 2] = vz - radial * up.z + up.z * lift;
      this.life[i] = 3;
    }
  }

  update(dt: number) {
    const p = this.p;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      const r = p.length();
      const g = 1.62 / r;
      this.vel[i * 3] -= p.x * g * dt;
      this.vel[i * 3 + 1] -= p.y * g * dt;
      this.vel[i * 3 + 2] -= p.z * g * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.life[i] -= dt;
      p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
      if (p.length() < this.ground(p)) {
        this.life[i] = 0;
        this.pos[i * 3] = this.pos[i * 3 + 1] = this.pos[i * 3 + 2] = 0;
      }
    }
    (this.points.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.pos.fill(0);
  }
}
