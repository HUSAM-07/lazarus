import { Matrix4, Quaternion, Vector3 } from "three";
import type { RangerModel } from "../ship/rangerModel";
import type { RcsFlight } from "../ship/rcsFlight";
import { PORT_Z, type Station } from "../world/station";
import type { Stage, StageContext, StageEvents } from "./objectives";
import type { DockReadout } from "./readouts";

/**
 * Docking with a spinning station — the "No time for caution" manoeuvre.
 *
 * Geometry. The port sits ON the spin axis, so it doesn't swing around; it
 * only rotates in place. To dock you must:
 *   1. kill your velocity relative to the station (it's drifting),
 *   2. put your nose on the axis and point straight down it,
 *   3. roll at the SAME rate as the station — then, in your own camera, the
 *      station stops turning (that's the trick the HUD's SPIN Δ measures),
 *   4. clock your roll so the collar lines up with the four latches,
 *   5. close at a walking pace and touch.
 * Then the latches close and the two craft are one rigid body. Your roll
 * jets now push on the whole stack: hold the opposite roll (or press Z to
 * dial the held rate to zero) until the spin dies away.
 *
 * Capture tolerances (all must hold at the moment of contact):
 */
export const CAPTURE = {
  lateral: 1.2, // m off-axis
  angle: 3, // ° nose vs axis
  closing: 0.9, // m/s max
  spin: 3, // °/s roll-rate mismatch
  clock: 8, // ° latch clocking
};
/** Contact above this closing speed (m/s) wrecks the probe — mission over. */
const CRASH_SPEED = 3;
/** The hub fails when its centre drops this close to the Moon's surface (m). */
export const DECAY_ALTITUDE = 520;
/** Stack de-spin: angular acceleration the Ranger's roll jets give the whole stack (rad/s²). */
const STACK_ROLL_ACCEL = 0.03;

const DEG = 180 / Math.PI;

/**
 * Shared state for every stage of a docking mission: advances the station
 * once per frame, measures the approach, resolves collisions and owns the
 * latch-up. Stages are thin views over this.
 */
export class DockingSim {
  docked = false;
  /** Stack spin below this for `stableFor` seconds = stabilised. */
  stableFor = 0;
  failure = "";
  readonly read: DockReadout = {
    kind: "dock",
    range: 0,
    closing: 0,
    lateralX: 0,
    lateralY: 0,
    angle: 0,
    spinDelta: 0,
    stationSpin: 0,
    clock: 0,
    relVelocity: new Vector3(),
    checks: { lateral: false, angle: false, closing: false, spin: false, clock: false },
    docked: false,
    decay: Infinity,
  };

  private lastTime = -1;
  private contactCooldown = 0;
  private attachPos = new Vector3();
  private attachQ = new Quaternion();
  private pullIn = 0;
  private P = new Vector3();
  private N = new Vector3();
  private U = new Vector3();
  private Rt = new Vector3();
  private probe = new Vector3();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private inv = new Matrix4();
  private qTmp = new Quaternion();
  private moonR: number;

  constructor(
    readonly station: Station,
    readonly craft: RcsFlight,
    readonly model: RangerModel,
    readonly events: StageEvents,
    moonRadius: number,
  ) {
    this.moonR = moonRadius;
    // The B brake matches the station's drift.
    craft.reference = (out) => out.copy(station.portVelocity);
  }

  update(ctx: StageContext) {
    if (ctx.time === this.lastTime) return; // several stages may call us in one frame
    this.lastTime = ctx.time;
    const { station } = this;
    const dt = ctx.dt;
    station.update(dt);
    this.contactCooldown = Math.max(0, this.contactCooldown - dt);

    // Orbital decay: the hub is falling toward the Moon.
    const alt = station.root.position.length() - this.moonR;
    const sink = -station.velocity.dot(this.tmp.copy(station.root.position).normalize());
    this.read.decay = sink > 0 ? Math.max(0, (alt - DECAY_ALTITUDE) / sink) : Infinity;
    if (alt < DECAY_ALTITUDE && !this.failure) this.failure = "The hub's orbit decayed into the debris field.";

    if (this.docked) this.updateDocked(dt);
    else this.measure();
    if (!this.docked) this.collide();
    this.guideLights();
  }

  /** Port-frame measurements of the approach. */
  private measure() {
    const { station, craft, read } = this;
    station.portPose(this.P, this.N, this.U);
    this.Rt.crossVectors(this.U, this.N);
    this.probe.copy(this.model.probe).applyQuaternion(craft.quaternion).add(craft.position);
    const d = this.tmp.subVectors(this.probe, this.P);
    read.range = d.dot(this.N);
    read.lateralX = d.dot(this.Rt);
    read.lateralY = d.dot(this.U);
    // Relative to the port face. It sits on the spin axis, so spin doesn't move
    // it — only the drift and the wobble do. (Measuring against a point
    // co-rotating at the probe's position would invent ω·r of sideways speed
    // whenever you're off-axis.)
    read.relVelocity.subVectors(craft.velocity, station.portVelocity);
    read.closing = -read.relVelocity.dot(this.N);
    const fwd = craft.forward(this.tmp);
    read.angle = Math.acos(Math.max(-1, Math.min(1, -fwd.dot(this.N)))) * DEG;
    // Roll-rate match: the ship's world angular velocity about the port axis vs the station's spin.
    const wCraft = this.tmp2.copy(craft.angular).applyQuaternion(craft.quaternion);
    read.stationSpin = station.spin * DEG;
    read.spinDelta = (wCraft.dot(this.N) - station.spin) * DEG;
    // Clocking: the ship's "up" projected onto the port plane, vs the port's 12 o'clock.
    const cu = this.tmp.set(0, 1, 0).applyQuaternion(craft.quaternion);
    cu.addScaledVector(this.N, -cu.dot(this.N));
    const ang = Math.atan2(this.tmp2.crossVectors(this.U, cu).dot(this.N), this.U.dot(cu)) * DEG;
    read.clock = ((((ang + 45) % 90) + 90) % 90) - 45;

    const lat = Math.hypot(read.lateralX, read.lateralY);
    read.checks.lateral = lat <= CAPTURE.lateral;
    read.checks.angle = read.angle <= CAPTURE.angle;
    read.checks.closing = read.closing > 0 && read.closing <= CAPTURE.closing;
    read.checks.spin = Math.abs(read.spinDelta) <= CAPTURE.spin;
    read.checks.clock = Math.abs(read.clock) <= CAPTURE.clock;

    // Contact with the port face.
    if (read.range <= 0 && read.range > -6 && lat < 17 && this.contactCooldown <= 0) this.contact(lat);
  }

  private contact(lat: number) {
    const { read, craft, events } = this;
    const c = read.checks;
    if (read.closing > CRASH_SPEED) {
      events.crash?.(`Hit the port at ${read.closing.toFixed(1)} m/s. The probe sheared off.`);
      return;
    }
    if (lat <= 3 && c.lateral && c.angle && c.closing && c.spin && c.clock) {
      this.capture();
      return;
    }
    // Soft fail: bounce off the collar and tell the pilot why.
    const why = !c.lateral || lat > 3 ? "off the axis" : !c.angle ? "nose not aligned" : !c.spin ? "spin not matched" : !c.clock ? "latches not clocked" : "too fast";
    const vn = read.relVelocity.dot(this.N);
    craft.velocity.addScaledVector(this.N, -vn * 1.4);
    craft.position.addScaledVector(this.N, -read.range + 0.4);
    craft.angular.multiplyScalar(0.6);
    this.contactCooldown = 1;
    events.sound?.("contact");
    events.shake?.(0.25);
    events.damage?.(4 + read.closing * 6);
    events.toast?.("No capture", `Bounced: ${why}`);
  }

  private capture() {
    const { station, craft, events } = this;
    this.docked = true;
    this.read.docked = true;
    this.read.range = this.read.closing = 0;
    craft.locked = true;
    // Remember where we are relative to the station; the latches then pull us onto the ideal pose.
    this.inv.copy(station.root.matrixWorld).invert();
    this.attachPos.copy(craft.position).applyMatrix4(this.inv);
    this.attachQ.copy(station.root.quaternion).invert().multiply(craft.quaternion);
    this.pullIn = 0;
    station.latchTarget = 1;
    events.sound?.("capture");
    events.shake?.(0.5);
    events.toast?.("Capture", "Latches engaged", true);
    // Hold the current roll rate so the SAS doesn't fight the latches.
    craft.rollHold = station.spin;
  }

  /** Riding the station: pose locked to the port, roll jets de-spin the stack. */
  private updateDocked(dt: number) {
    const { station, craft } = this;
    this.pullIn = Math.min(1, this.pullIn + dt * 0.8);
    const e = 1 - Math.pow(1 - this.pullIn, 3);

    // Ideal pose (station-local): the ship's axes coincide with the station's
    // (nose -Z points into the port), rolled to the nearest of the 4 latch positions,
    // with the probe tip seated on the port face.
    const localQ = this.attachQ.clone().slerp(this.closestRoll(this.attachQ, new Quaternion()), e);
    const idealPos = this.tmp2.set(0, 0, PORT_Z + 0.2).sub(this.model.probe.clone().applyQuaternion(localQ));
    const localPos = this.attachPos.clone().lerp(idealPos, e);

    craft.quaternion.copy(station.root.quaternion).multiply(localQ);
    craft.position.copy(localPos).applyMatrix4(station.root.matrixWorld);
    station.pointVelocity(craft.position, craft.velocity);
    // Body rates = the station's spin expressed in the ship's frame (≈ pure roll).
    craft.angular.copy(station.axis(this.tmp).multiplyScalar(station.spin)).applyQuaternion(this.qTmp.copy(craft.quaternion).invert());

    // The pilot's roll command torques the whole stack.
    station.spin += craft.rcsAngular.z * STACK_ROLL_ACCEL * dt;
    const stable = Math.abs(station.spin) * DEG < 0.5;
    this.stableFor = stable ? this.stableFor + dt : 0;
    this.read.stationSpin = station.spin * DEG;
    this.read.spinDelta = 0;
  }

  /** Of the ideal pose and the ideal pose rolled by 90°/180°/270°, pick the nearest to `from`. */
  private closestRoll(from: Quaternion, ideal: Quaternion) {
    let best = ideal.clone();
    let bestDot = -1;
    for (let k = 0; k < 4; k++) {
      const q = ideal.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (k * Math.PI) / 2));
      const d = Math.abs(q.dot(from));
      if (d > bestDot) {
        bestDot = d;
        best = q;
      }
    }
    return best;
  }

  /** Hull spheres: the ring and the spine are moving surfaces — hitting the rim at 60 m/s is fatal. */
  private collide() {
    const { craft, station, events } = this;
    for (const c of station.colliders()) {
      const n = this.tmp.subVectors(craft.position, c.center);
      const dist = n.length();
      const min = c.radius + craft.radius;
      if (dist >= min || dist === 0) continue;
      n.divideScalar(dist);
      craft.position.addScaledVector(n, min - dist);
      const rel = this.tmp2.subVectors(craft.velocity, station.pointVelocity(c.center, new Vector3()));
      const vn = rel.dot(n);
      if (vn >= 0) continue;
      craft.velocity.addScaledVector(n, -vn * 1.4);
      const impact = -vn;
      if (impact > 9) {
        events.crash?.(`Struck the Endurance at ${impact.toFixed(0)} m/s.`);
        return;
      }
      events.sound?.("contact");
      events.shake?.(Math.min(1, impact / 8));
      events.damage?.(impact * 3);
    }
  }

  private guideLights() {
    const r = this.read;
    if (this.docked) this.station.guide = 3;
    else if (r.range > 600) this.station.guide = 0;
    else if (r.angle > 8 || Math.hypot(r.lateralX, r.lateralY) > 6) this.station.guide = 1;
    else if (r.checks.lateral && r.checks.angle && r.checks.spin && r.checks.clock) this.station.guide = 3;
    else this.station.guide = 2;
  }

  /** The approach corridor's entry point, 300 m out along the axis. */
  approachPoint(out: Vector3) {
    this.station.portPose(this.P, this.N, this.U);
    return out.copy(this.P).addScaledVector(this.N, 300);
  }

  portPoint(out: Vector3) {
    this.station.portPose(this.P, this.N, this.U);
    return out.copy(this.P);
  }

  dispose() {
    this.craft.reference = null;
    this.station.dispose();
  }
}

// ------------------------------------------------------------------ stages

abstract class DockStage implements Stage {
  done = false;
  failure?: string;
  constructor(
    readonly objective: string,
    protected sim: DockingSim,
  ) {}
  abstract progress(): { value: number; total: number; text: string };
  start() {}
  update(ctx: StageContext) {
    this.sim.update(ctx);
    if (this.sim.failure) this.failure = this.sim.failure;
    this.check(ctx);
  }
  protected abstract check(ctx: StageContext): void;
  waypoint(out: Vector3, _from: Vector3) {
    this.sim.portPoint(out);
    return true;
  }
  readout() {
    return this.sim.read;
  }
  dispose() {}
}

/** 1 — Get to the approach corridor and stop relative to the station. */
export class Rendezvous extends DockStage {
  private dist = Infinity;
  progress() {
    const d = Math.round(this.dist);
    return { value: 0, total: 4, text: Number.isFinite(d) ? `${d} m to the corridor` : "" };
  }
  protected check() {
    const p = this.sim.approachPoint(new Vector3());
    this.dist = p.distanceTo(this.sim.craft.position);
    if (this.dist < 140 && this.sim.read.relVelocity.length() < 10) {
      this.done = true;
      this.sim.events.step("In the corridor", 1);
    }
  }
  waypoint(out: Vector3) {
    this.sim.approachPoint(out);
    return true;
  }
}

/** 2 — On the axis, nose aligned, spin and clocking matched. */
export class AlignSpin extends DockStage {
  private held = 0;
  progress() {
    return { value: 1, total: 4, text: `Spin Δ ${this.sim.read.spinDelta.toFixed(1)}°/s` };
  }
  protected check(ctx: StageContext) {
    const r = this.sim.read;
    const ok = r.range < 220 && Math.hypot(r.lateralX, r.lateralY) < 3 && r.angle < 4 && Math.abs(r.spinDelta) < 2.5 && Math.abs(r.clock) < 10;
    this.held = ok ? this.held + ctx.dt : 0;
    if (this.held > 1.2) {
      this.done = true;
      this.sim.events.step("Spin matched", 2);
    }
    if (this.sim.docked) this.done = true; // a perfect first pass skips ahead
  }
}

/** 3 — Close in and touch within tolerance. */
export class Capture extends DockStage {
  progress() {
    return { value: 2, total: 4, text: `${Math.max(0, this.sim.read.range).toFixed(1)} m · ${this.sim.read.closing.toFixed(2)} m/s` };
  }
  protected check() {
    if (this.sim.docked) this.done = true;
  }
}

/** 4 — De-spin the stack before the orbit decays. */
export class Despin extends DockStage {
  progress() {
    return { value: 3, total: 4, text: `Stack spin ${Math.abs(this.sim.read.stationSpin).toFixed(1)}°/s` };
  }
  protected check() {
    if (this.sim.stableFor > 1.5) {
      this.done = true;
      this.sim.events.step("Stack stabilised", 4);
    }
  }
  waypoint() {
    return false;
  }
  /** The last stage owns the shared sim: the runner disposes every stage, so this runs once. */
  dispose() {
    this.sim.dispose();
  }
}

