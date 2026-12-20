import { Matrix4, Quaternion, Vector3 } from "three";
import type { Input } from "../engine/input";
import type { Craft } from "../ship/craft";
import { DOCK_TIP } from "../ship/dockCollar";
import type { RcsFlight } from "../ship/rcsFlight";
import { HARBOR, type Harbor } from "../world/harbor";
import type { Stage, StageEvents } from "./objectives";
import type { DockReadout } from "./readouts";

/**
 * Docking the Lazarus with Harbor, the ISS-class station, the way crews and
 * cargo ships actually do it (numbers in tasks/research-v08.md):
 *
 *   1. Inside the approach ellipsoid, call Harbor for clearance (K). Harbor
 *      clears you to Hold A, 250 m out on the docking axis. The collar runs
 *      out of the nose and the ship drops to RCS ("docking mode").
 *   2. Stop at Hold A. Hold still on the axis and Harbor calls GO for approach.
 *   3. Inside the keep-out sphere you must stay in the 10° approach corridor
 *      and under the range-rate limit (4 % of range per second, ≥ 0.6 m/s).
 *      Break either for two seconds and Harbor waves you off: back to Hold A.
 *   4. Stop at Hold B, 30 m out, lined up. Harbor calls GO for capture.
 *   5. Close and touch inside the IDSS-style contact limits (CONTACT below).
 *      Soft capture, the ring retracts and pulls you in, the hooks close:
 *      hard dock. K undocks.
 *
 * The station holds attitude and does not drift, so the procedure, not the
 * station, is the challenge. An opt-in autopilot (P) flies the same
 * procedure with the same jets; any stick or key input hands control back.
 */

/** Contact limits for capture (IDSS-like, loosened a little for a mouse and keyboard). */
export const CONTACT = { closingMin: 0.02, closingMax: 0.35, lateral: 0.5, angle: 4, roll: 5, rates: 0.6 };
/** Contact faster than this (m/s) shears the collar: mission over. */
const SHEAR = 1.5;
/** Hitting the station's hull faster than this (m/s) is fatal. */
const HULL_CRASH = 8;
/** Harbor won't clear a ship coming in faster than this (m/s): RCS couldn't stop it in time. */
export const MAX_CLEARANCE_SPEED = 20;
/** Seconds still at a hold point before Harbor calls GO. */
const HOLD_TIME = 1.5;
/** Seconds a corridor or range-rate violation may last before a wave-off. */
const GRACE = 2;

/**
 * Range-rate rule inside the keep-out sphere: closing ≤ 4 % of range per second, never below 0.6 m/s.
 * Real crews fly ~0.1–1 %/s (tasks/research-v08.md); 4 % keeps the same shape — slow down as you
 * close, stop at each hold — at twice the game's earlier pace, still within what the jets can stop.
 */
export const rateLimit = (range: number) => Math.max(0.6, 0.04 * Math.max(0, range));

export type HarborPhase = "off" | "requesting" | "toA" | "approach" | "final" | "capture" | "docked" | "waveoff" | "departing";

/**
 * The Lazarus's hull for station collisions (ship-root metres; x, y, z, r):
 * three spheres along the keel and one on each wing, reaching the 25 m
 * half-span, so a wing can't slice through a solar array or radiator unnoticed.
 */
const HULL: [number, number, number, number][] = [
  [0, 0.5, -32, 9],
  [0, 0, -8, 14],
  [0, 0, 20, 15],
  [-17, 0, 6, 8],
  [17, 0, 6, 8],
];

const DEG = 180 / Math.PI;
const clamp = (v: number, a: number) => Math.max(-a, Math.min(a, v));

export class HarborDock {
  phase: HarborPhase = "off";
  /** Inside the approach ellipsoid (where clearance can be requested). */
  inEllipsoid = false;
  /** Ship centre inside the keep-out sphere. */
  inKeepOut = false;
  /** Ship centre to station centre (m). */
  distance = Infinity;
  /** Progress flags for the mission stages. */
  goApproach = false;
  goCapture = false;
  waveOffs = 0;
  /** The docking autopilot is flying. */
  autopilot = false;
  /** The autopilot flew at some point since the last reset (an assisted dock scores one star at most). */
  assisted = false;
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
    harbor: { status: "", tone: "hold", limit: 0, autopilot: false },
  };
  /** Port frame (world): face centre, outward axis, 12 o'clock, and right = up × axis. */
  readonly P = new Vector3();
  readonly N = new Vector3();
  readonly U = new Vector3();
  readonly R = new Vector3();
  /** Collar tip (world). */
  readonly tip = new Vector3();

  private timer = 0;
  private violation = 0;
  private why = "";
  private cooldown = 0;
  private pullIn = 0;
  private attachPos = new Vector3();
  private attachQ = new Quaternion();
  private idealPos = new Vector3(0, -DOCK_TIP.y, HARBOR.portZ - DOCK_TIP.z);
  private local = new Vector3();
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  private qInv = new Quaternion();
  private q = new Quaternion();
  private sphere = new Vector3();

  constructor(
    readonly harbor: Harbor,
    readonly craft: RcsFlight,
    readonly events: StageEvents,
    private comms: () => void,
  ) {
    harbor.portPose(this.P, this.N, this.U);
    this.R.crossVectors(this.U, this.N);
  }

  /** Docking mode: collar out, ship on RCS. */
  get engaged() {
    return this.phase !== "off";
  }
  get docked() {
    return this.phase === "docked";
  }
  /** The range from the port the procedure wants you at now (null: none). */
  targetRange(): number | null {
    switch (this.phase) {
      case "toA":
      case "waveoff":
        return HARBOR.holdA;
      case "approach":
        return HARBOR.holdB;
      case "final":
        return 0;
      default:
        return null;
    }
  }

  reset() {
    this.phase = "off";
    this.goApproach = this.goCapture = false;
    this.waveOffs = 0;
    this.autopilot = this.assisted = false;
    this.craft.auto = null;
    this.craft.locked = false;
    this.harbor.ring = this.harbor.ringTarget = 0;
    this.latch(0);
    this.read.docked = false;
    this.timer = this.violation = this.cooldown = 0;
  }

  /** K: request clearance, abort, or undock, depending on where you are in the procedure. */
  request() {
    const ev = this.events;
    switch (this.phase) {
      case "off":
        if (!this.harbor.powered) {
          ev.toast?.("Harbor", "No answer · the station has lost power");
          return;
        }
        if (!this.inEllipsoid) {
          ev.toast?.("Harbor", `Outside the approach ellipsoid · ${(this.distance / 1000).toFixed(1)} km out`);
          return;
        }
        if (this.inKeepOut) {
          ev.toast?.("Harbor", `Inside the keep-out sphere · back out past ${HARBOR.keepOut} m first`);
          return;
        }
        if (this.read.relVelocity.length() > MAX_CLEARANCE_SPEED) {
          ev.toast?.("Harbor", `Too fast for clearance · slow below ${MAX_CLEARANCE_SPEED} m/s`);
          return;
        }
        this.phase = "requesting";
        this.timer = 0;
        this.comms();
        ev.toast?.("Lazarus to Harbor", "Requesting docking clearance…");
        return;
      case "docked":
        this.undock();
        return;
      case "capture":
      case "departing":
        return;
      default:
        this.abort("Docking aborted");
    }
  }

  abort(title: string) {
    this.phase = "off";
    this.setAutopilot(false);
    this.events.toast?.(title, "Collar stowed · flight assist");
  }

  setAutopilot(on: boolean) {
    const can = this.phase === "toA" || this.phase === "approach" || this.phase === "final" || this.phase === "waveoff";
    this.autopilot = on && can;
    if (this.autopilot) this.assisted = true;
    if (!this.autopilot) this.craft.auto = null;
  }

  private undock() {
    this.phase = "departing";
    this.craft.locked = false;
    this.craft.velocity.copy(this.N).multiplyScalar(0.3);
    this.harbor.ringTarget = 0;
    this.latch(0);
    this.comms();
    this.events.sound?.("latch");
    this.events.toast?.("Undocking", "Hooks open · backing out at 0.3 m/s");
  }

  private waveOff(why: string) {
    this.phase = "waveoff";
    this.waveOffs++;
    this.violation = 0;
    this.timer = 0;
    this.comms();
    this.events.sound?.("warn");
    this.events.toast?.("Harbor: wave off", `${why} · back out to Hold A`, true);
  }

  /** Once per frame with whatever the player is flying. */
  update(dt: number, craft: Craft) {
    this.measure(craft);
    this.cooldown = Math.max(0, this.cooldown - dt);
    const r = this.read;
    const lat = Math.hypot(r.lateralX, r.lateralY);
    const speed = r.relVelocity.length();
    const ev = this.events;

    switch (this.phase) {
      case "requesting":
        if ((this.timer += dt) > 1.2) {
          this.phase = "toA";
          this.timer = 0;
          this.comms();
          ev.toast?.("Harbor: cleared to Hold A", `Stop ${HARBOR.holdA} m out on the axis · P: autopilot`);
        }
        break;
      case "toA": {
        if (this.inKeepOut) {
          this.waveOff("Entered the keep-out sphere without a GO");
          break;
        }
        const at = Math.abs(r.range - HARBOR.holdA) < 15 && lat < 8 && speed < 0.3 && r.angle < 8;
        this.timer = at ? this.timer + dt : 0;
        if (this.timer > HOLD_TIME) {
          this.phase = "approach";
          this.goApproach = true;
          this.timer = 0;
          this.comms();
          ev.toast?.("Harbor: GO for approach", `Corridor ${HARBOR.corridor}° · range rate ≤ 4 %/s · hold at ${HARBOR.holdB} m`);
        }
        break;
      }
      case "approach":
      case "final": {
        if (this.rules(dt, lat)) break;
        if (this.phase === "approach") {
          const at = Math.abs(r.range - HARBOR.holdB) < 4 && lat < 1 && speed < 0.12 && r.angle < 3;
          this.timer = at ? this.timer + dt : 0;
          if (this.timer > HOLD_TIME) {
            this.phase = "final";
            this.goCapture = true;
            this.timer = 0;
            this.comms();
            ev.toast?.("Harbor: GO for capture", `Under ${CONTACT.closingMax} m/s · ${CONTACT.lateral} m · ${CONTACT.angle}°`);
          }
        }
        break;
      }
      case "waveoff":
        if (!this.inKeepOut && r.range > HARBOR.holdA - 40 && speed < 0.6) {
          this.phase = "toA";
          this.timer = 0;
          this.comms();
          ev.toast?.("Harbor: cleared to Hold A", "Try again");
        }
        break;
      case "capture":
        this.holdPose(dt);
        if (this.pullIn >= 1) {
          this.phase = "docked";
          this.latch(1);
          ev.sound?.("latch");
          ev.shake?.(0.2);
          ev.toast?.("Hard dock", "Hooks closed · K to undock", true);
        }
        break;
      case "docked":
        this.holdPose(dt);
        break;
      case "departing":
        if (r.range > 40) {
          this.phase = "off";
          ev.toast?.("Clear of Harbor", "Collar stowed · flight assist");
        }
        break;
    }

    // Contact with the port face.
    const live = this.phase !== "capture" && this.phase !== "docked" && this.phase !== "departing";
    if (live && this.engaged && r.range <= 0 && r.range > -5 && lat < 3 && this.cooldown <= 0) this.contact(craft, lat);
    if (live) this.collide(craft);
    this.lights(lat);
    this.status(lat);
  }

  /** Corridor and range-rate rules inside the keep-out sphere. True if this frame waved you off. */
  private rules(dt: number, lat: number) {
    const r = this.read;
    let why = "";
    if (this.inKeepOut && lat > Math.tan(HARBOR.corridor / DEG) * Math.max(0, r.range) + 1.5) why = "Left the approach corridor";
    else if (this.inKeepOut && r.closing > rateLimit(r.range) * 1.5) why = "Closing too fast";
    this.why = why;
    this.violation = why ? this.violation + dt : 0;
    if (this.violation > GRACE) {
      this.waveOff(why);
      return true;
    }
    return false;
  }

  private measure(craft: Craft) {
    const r = this.read;
    const h = this.harbor;
    this.tip.copy(DOCK_TIP).applyQuaternion(craft.quaternion).add(craft.position);
    const d = this.tmp.subVectors(this.tip, this.P);
    if (this.phase === "docked" || this.phase === "capture") r.range = 0;
    else r.range = d.dot(this.N);
    r.lateralX = d.dot(this.R);
    r.lateralY = d.dot(this.U);
    r.relVelocity.copy(craft.velocity); // the station holds still
    r.closing = -r.relVelocity.dot(this.N);
    const fwd = craft.forward(this.tmp);
    r.angle = Math.acos(Math.max(-1, Math.min(1, -fwd.dot(this.N)))) * DEG;
    // Roll: the ship's up, seen down the axis, against the port's 12 o'clock (the target cross).
    const cu = this.tmp.set(0, 1, 0).applyQuaternion(craft.quaternion);
    cu.addScaledVector(this.N, -cu.dot(this.N));
    r.clock = Math.atan2(this.tmp2.crossVectors(this.U, cu).dot(this.N), this.U.dot(cu)) * DEG;
    r.spinDelta = craft.angular.length() * DEG;
    r.stationSpin = 0;
    r.docked = this.phase === "docked";

    const lat = Math.hypot(r.lateralX, r.lateralY);
    const near = r.range < 3;
    r.checks.lateral = lat <= CONTACT.lateral;
    r.checks.angle = r.angle <= CONTACT.angle;
    // Close in: the capture window. Further out: the range-rate rule.
    r.checks.closing = near ? r.closing >= CONTACT.closingMin && r.closing <= CONTACT.closingMax : r.closing <= rateLimit(r.range) && r.closing > -0.05;
    r.checks.spin = r.spinDelta <= CONTACT.rates;
    r.checks.clock = Math.abs(r.clock) <= CONTACT.roll;

    // Where the ship is in the station's frame: ellipsoid and keep-out sphere.
    this.local.copy(craft.position).applyMatrix4(h.inverse);
    const e = HARBOR.ellipsoid;
    this.inEllipsoid = (this.local.x / e.x) ** 2 + (this.local.y / e.y) ** 2 + (this.local.z / e.z) ** 2 <= 1;
    this.distance = this.local.length();
    this.inKeepOut = this.distance < HARBOR.keepOut;
  }

  private contact(craft: Craft, lat: number) {
    const r = this.read;
    const c = r.checks;
    const ev = this.events;
    if (r.closing > SHEAR) {
      ev.crash?.(`Hit Harbor's port at ${r.closing.toFixed(1)} m/s. The collar sheared off.`);
      return;
    }
    const ok = this.phase === "final" && lat <= CONTACT.lateral && c.angle && c.spin && c.clock && r.closing >= CONTACT.closingMin && r.closing <= CONTACT.closingMax;
    if (ok) {
      this.capture(craft);
      return;
    }
    // Bounce off the ring and say why.
    const why =
      this.phase !== "final" ? "no GO for capture" : !c.lateral ? "off the axis" : !c.angle ? "nose not aligned" : !c.clock ? "roll not aligned" : !c.spin ? "still turning" : r.closing > CONTACT.closingMax ? "too fast" : "too slow";
    const vn = craft.velocity.dot(this.N);
    craft.velocity.addScaledVector(this.N, -vn * 1.4);
    craft.position.addScaledVector(this.N, -r.range + 0.3);
    craft.angular.multiplyScalar(0.6);
    this.cooldown = 1;
    ev.sound?.("contact");
    ev.shake?.(0.2);
    ev.damage?.(4 + r.closing * 6);
    ev.toast?.("No capture", `Bounced: ${why} · back to ${HARBOR.holdB} m`);
    if (this.phase === "final") {
      this.phase = "approach";
      this.timer = 0;
    }
  }

  private capture(craft: Craft) {
    this.phase = "capture";
    this.setAutopilot(false);
    this.craft.locked = true;
    // Where we touched, in station space; the ring then pulls us onto the ideal pose.
    this.attachPos.copy(craft.position).applyMatrix4(this.harbor.inverse);
    this.attachQ.copy(this.harbor.root.quaternion).invert().multiply(craft.quaternion);
    this.pullIn = 0;
    this.harbor.ringTarget = 1;
    this.events.sound?.("capture");
    this.events.shake?.(0.35);
    this.events.toast?.("Soft capture", "Ring retracting…", true);
  }

  /** Start already hard-docked (a mission that begins aboard, or coming back from inside). */
  forceDocked() {
    this.phase = "docked";
    this.autopilot = false;
    this.craft.auto = null;
    this.craft.locked = true;
    this.attachPos.copy(this.idealPos);
    this.attachQ.identity();
    this.pullIn = 1;
    this.harbor.ring = this.harbor.ringTarget = 1;
    this.latch(1);
    this.read.docked = true;
    this.holdPose(0);
  }

  /** The station's twelve IDSS hooks: drive them shut (1) or open (0). */
  private latch(t: number) {
    this.harbor.latchTarget = t;
  }

  /** Captured or docked: the station owns the pose (the ideal local pose is the identity, nose in). */
  private holdPose(dt: number) {
    const c = this.craft;
    this.pullIn = Math.min(1, this.pullIn + dt / 2);
    const e = 1 - Math.pow(1 - this.pullIn, 3);
    this.q.copy(this.attachQ).slerp(this.qInv.identity(), e);
    c.quaternion.copy(this.harbor.root.quaternion).multiply(this.q);
    c.position.copy(this.attachPos).lerp(this.idealPos, e).applyMatrix4(this.harbor.root.matrixWorld);
    c.velocity.set(0, 0, 0);
    c.angular.set(0, 0, 0);
  }

  /** The hull against the station's capsules (any flight mode: ramming the station hurts). */
  private collide(craft: Craft) {
    if (this.distance > 420 || this.harbor.wrecked) return;
    const h = this.harbor;
    let worst = 0;
    for (const [x, y, z, rs] of HULL) {
      const c = this.sphere.set(x, y, z).applyQuaternion(craft.quaternion).add(craft.position).applyMatrix4(h.inverse);
      for (const cap of h.colliders) {
        const ab = this.tmp2.subVectors(cap.b, cap.a);
        const t = Math.max(0, Math.min(1, this.tmp.subVectors(c, cap.a).dot(ab) / ab.lengthSq()));
        const n = this.tmp.copy(cap.a).addScaledVector(ab, t).negate().add(c); // closest point → sphere centre (station space)
        const dist = n.length();
        const min = rs + cap.r;
        if (dist >= min || dist === 0) continue;
        n.divideScalar(dist);
        c.addScaledVector(n, min - dist);
        const nw = n.applyQuaternion(h.root.quaternion);
        craft.position.addScaledVector(nw, min - dist);
        const vn = craft.velocity.dot(nw);
        if (vn < 0) {
          craft.velocity.addScaledVector(nw, -vn * 1.4);
          worst = Math.max(worst, -vn);
        }
      }
    }
    if (worst > HULL_CRASH) this.events.crash?.(`Struck Harbor at ${worst.toFixed(0)} m/s.`);
    else if (worst > 0.4) {
      this.events.sound?.("contact");
      this.events.shake?.(Math.min(1, worst / 6));
      this.events.damage?.(worst * 2);
    }
  }

  private lights(lat: number) {
    const h = this.harbor;
    const r = this.read;
    if (this.phase === "capture" || this.phase === "docked") h.guide = 3;
    else if (this.phase === "off" || this.phase === "departing") h.guide = this.distance < 2500 ? 1 : 0;
    else if (this.phase === "waveoff" || this.why) h.guide = 1;
    else if (this.phase === "final" && r.range < 30 && lat <= CONTACT.lateral && r.checks.angle && r.checks.clock) h.guide = 3;
    else h.guide = 2;
  }

  private status(lat: number) {
    const s = this.read.harbor!;
    const r = this.read;
    s.limit = rateLimit(r.range);
    s.autopilot = this.autopilot;
    s.tone = "hold";
    const held = this.timer > 0 ? ` · ${Math.max(0, HOLD_TIME - this.timer).toFixed(1)} s` : "";
    switch (this.phase) {
      case "off":
        s.status = !this.inEllipsoid ? "Not cleared" : this.read.relVelocity.length() > MAX_CLEARANCE_SPEED ? `Slow below ${MAX_CLEARANCE_SPEED} m/s` : "K: request clearance";
        break;
      case "requesting":
        s.status = "Requesting clearance…";
        break;
      case "toA":
        s.status = `Hold A · ${HARBOR.holdA} m${held}`;
        break;
      case "approach":
        s.tone = this.why ? "wave" : "go";
        s.status = this.why || `GO · hold B ${HARBOR.holdB} m${held}`;
        break;
      case "final":
        s.tone = this.why ? "wave" : "go";
        s.status = this.why || (lat > CONTACT.lateral ? "GO capture · centre up" : "GO for capture");
        break;
      case "waveoff":
        s.tone = "wave";
        s.status = "Wave off · back to Hold A";
        break;
      case "capture":
        s.tone = "go";
        s.status = "Soft capture";
        break;
      case "docked":
        s.tone = "go";
        s.status = "Hard dock · K undock";
        break;
      case "departing":
        s.status = "Departing";
        break;
    }
  }

  /** The point the procedure is steering you to (world). */
  waypoint(out: Vector3) {
    const t = this.targetRange();
    if (this.phase === "off") return out.copy(this.P).addScaledVector(this.N, HARBOR.holdA);
    return out.copy(this.P).addScaledVector(this.N, t ?? 0);
  }
}

// ------------------------------------------------------------------ autopilot

/**
 * The docking autopilot: the same jets, flown by a computer.
 *
 *  - Attitude: a proportional law on the quaternion error between the ship
 *    and the docking attitude (nose down the axis, up at 12 o'clock), fed to
 *    the SAS rate loop. The ship holds that attitude the whole way, so the
 *    approach is flown entirely on translation jets, like a real docking.
 *  - Far out: fly to Hold A at up to 30 m/s, braking on a √(2ad) profile,
 *    detouring round the keep-out sphere if the straight line crosses it.
 *  - On the axis: a velocity loop per port axis. Lateral error commands a
 *    sideways speed (k = 0.12 s⁻¹); range error commands a closing speed on a
 *    √(2ad) profile, capped at 80 % of the range-rate rule; it only closes
 *    while it is lined up (inside a 6 % cone), and creeps the last metres at
 *    0.08–0.3 m/s so contact lands inside the capture window.
 *  - Jets are analog fractions of each axis's authority: no chatter.
 */
export class DockAutopilot {
  private cmd = { lin: new Vector3(), rate: new Vector3() };
  private m = new Matrix4();
  private qd = new Quaternion();
  private qe = new Quaternion();
  private qi = new Quaternion();
  private a = new Vector3();
  private v = new Vector3();
  private goal = new Vector3();
  private tmp = new Vector3();

  /** Pilot input that takes control back. */
  static override(input: Input) {
    return (
      input.down("KeyW", "KeyA", "KeyS", "KeyD", "Space", "KeyC", "KeyQ", "KeyE", "KeyB", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight") ||
      Math.hypot(input.look.x, input.look.y) > 0.015
    );
  }

  /** Fly one frame. Call before RcsFlight.update. */
  step(dock: HarborDock, craft: RcsFlight) {
    const { cmd } = this;
    craft.auto = cmd;
    craft.precision = false;
    const { P, N, U, R } = dock;
    const r = dock.read;
    const spec = craft.spec;

    // ---------------------------------------------------------- attitude
    this.qd.setFromRotationMatrix(this.m.makeBasis(R, U, N));
    this.qe.copy(craft.quaternion).invert().multiply(this.qd);
    if (this.qe.w < 0) this.qe.set(-this.qe.x, -this.qe.y, -this.qe.z, -this.qe.w);
    const s = Math.sqrt(Math.max(0, 1 - this.qe.w * this.qe.w));
    const angle = 2 * Math.acos(Math.min(1, this.qe.w));
    if (s > 1e-6) cmd.rate.set(this.qe.x / s, this.qe.y / s, this.qe.z / s).multiplyScalar(angle * 0.7);
    else cmd.rate.set(0, 0, 0);
    cmd.rate.set(clamp(cmd.rate.x, 0.3), clamp(cmd.rate.y, 0.3), clamp(cmd.rate.z, 0.25));

    // ---------------------------------------------------------- translation
    const target = dock.targetRange();
    const v = r.relVelocity;
    const a = this.a;
    if (target === null) {
      a.copy(v).multiplyScalar(-0.8); // nothing to fly to: hold still
    } else {
      const hold = this.goal.copy(P).addScaledVector(N, target);
      const far = (dock.phase === "toA" || dock.phase === "waveoff") && dock.tip.distanceTo(hold) > 60;
      if (far) {
        // Detour: if the straight line to the hold point passes inside the keep-out sphere (+margin), aim beside it.
        const C = dock.harbor.root.position;
        const T = dock.tip;
        const seg = this.tmp.subVectors(hold, T);
        const t = Math.max(0, Math.min(1, this.v.subVectors(C, T).dot(seg) / seg.lengthSq()));
        const closest = this.v.copy(T).addScaledVector(seg, t);
        const margin = HARBOR.keepOut + 80;
        if (t > 0 && t < 1 && closest.distanceTo(C) < margin && T.distanceTo(C) > margin) {
          const out = closest.sub(C);
          if (out.lengthSq() < 1) out.copy(U);
          hold.copy(C).addScaledVector(out.normalize(), margin + 120);
        }
        const dir = this.tmp.subVectors(hold, T);
        const d = dir.length();
        const want = d > 0.5 ? dir.multiplyScalar(Math.min(45, Math.sqrt(2 * 1.0 * d)) / d) : dir.set(0, 0, 0);
        a.subVectors(want, v).multiplyScalar(0.8);
      } else {
        const latLimit = r.range > 60 ? 5 : 1;
        const vR = -clamp(0.22 * r.lateralX, latLimit);
        const vU = -clamp(0.22 * r.lateralY, latLimit);
        const lat = Math.hypot(r.lateralX, r.lateralY);
        const aligned = r.angle < 5 && lat < Math.max(1.2, 0.06 * r.range);
        let closing: number;
        if (target === 0) {
          closing = aligned && lat < 0.6 ? Math.max(0.14, Math.min(0.04 * r.range + 0.1, 0.8 * rateLimit(r.range))) : 0;
        } else {
          const err = r.range - target;
          const cap = dock.inKeepOut || r.range < HARBOR.keepOut ? 0.8 * rateLimit(r.range) : 12;
          closing = Math.abs(err) < 0.3 ? 0 : Math.sign(err) * Math.min(Math.sqrt(2 * 0.5 * Math.abs(err)), cap);
          if (!aligned && closing > 0) closing = 0;
        }
        a.copy(R).multiplyScalar(vR - v.dot(R));
        a.addScaledVector(U, vU - v.dot(U));
        a.addScaledVector(N, -closing - v.dot(N));
        a.multiplyScalar(0.8);
      }
    }
    // World acceleration → body-axis jet fractions.
    a.applyQuaternion(this.qi.copy(craft.quaternion).invert());
    cmd.lin.set(a.x / spec.rcsLateral, a.y / (a.y > 0 ? spec.rcsUp : spec.rcsDown), a.z / spec.rcsAxial);
  }
}

// ------------------------------------------------------------------ M-08 stages

abstract class HarborStage implements Stage {
  done = false;
  failure?: string;
  constructor(
    readonly objective: string,
    protected dock: HarborDock,
    private step: number,
    private total: number,
  ) {}
  protected abstract doneMessage: string;
  protected abstract status(): string;
  protected abstract finished(): boolean;
  progress() {
    return { value: this.step, total: this.total, text: this.status() };
  }
  start() {}
  update() {
    if (!this.done && this.finished()) {
      this.done = true;
      this.dock.events.step(this.doneMessage, this.step + 1);
    }
  }
  waypoint(out: Vector3) {
    this.dock.waypoint(out);
    return true;
  }
  dispose() {}
}

/** 1 — Close to the approach ellipsoid. */
export class ReachHarbor extends HarborStage {
  protected doneMessage = "Inside the approach ellipsoid";
  protected status() {
    return `${(this.dock.distance / 1000).toFixed(2)} km to Harbor`;
  }
  protected finished() {
    return this.dock.inEllipsoid;
  }
}

/** 2 — Call for clearance and hold at 250 m until GO. */
export class ClearanceHold extends HarborStage {
  protected doneMessage = "Hold A complete";
  protected status() {
    return this.dock.phase === "off" ? "Press K to call Harbor" : this.dock.read.harbor!.status;
  }
  protected finished() {
    return this.dock.goApproach;
  }
}

/** 3 — Fly the corridor to the 30 m hold until GO. */
export class CorridorHold extends HarborStage {
  protected doneMessage = "Hold B complete";
  protected status() {
    const r = this.dock.read;
    return `${Math.max(0, r.range).toFixed(0)} m · ${r.closing.toFixed(2)} of ${r.harbor!.limit.toFixed(1)} m/s`;
  }
  protected finished() {
    return this.dock.goCapture;
  }
}

/** 4 — Touch inside the limits; soft capture, then hard dock. */
export class HardDock extends HarborStage {
  protected doneMessage = "Docked with Harbor";
  protected status() {
    const r = this.dock.read;
    return this.dock.phase === "capture" ? "Soft capture…" : `${Math.max(0, r.range).toFixed(1)} m · ${r.closing.toFixed(2)} m/s`;
  }
  protected finished() {
    return this.dock.docked;
  }
}
