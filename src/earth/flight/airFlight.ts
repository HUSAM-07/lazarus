import { Quaternion, Vector3 } from "three";
import type { Input } from "../../engine/input";
import type { Craft } from "../../ship/craft";
import { Ground } from "../ground";
import { EARTH } from "../layout";
import type { GroundKind, Solids } from "../types";
import { aeroCoeffs, atmosphere, clamp, heatFlux, HULL, smooth, type AeroCoeffs, type Air } from "./air";
import { BELLY, Contacts, INERTIA, type WheelInput } from "./contacts";
import { bearing, blankCommand, clearCommand, CRUISE, entryBraking, entryPath, Pilot, wrap, type ShipState } from "./guidance";
import type { AirEvents, AirTelemetry } from "./types";

const DEG = 180 / Math.PI;
const G = EARTH.g;
const M = HULL.mass;
const WEIGHT = M * G; // 1.18 MN

/**
 * Engines (N). She burns stored propellant, not air, so thrust doesn't fade
 * with height. Dry thrust is 0.76 of her weight, like a fighter's: Mach 0.86
 * at sea level, just past Mach 1 at 9 km, and a steady climb at about 40°. The afterburner is
 * 2.4 weights: it stands her on her tail and still accelerates at 1.4 g.
 */
const DRY = 0.76 * WEIGHT;
const BURNER = 2.4 * WEIGHT;
/** Hover jets along the belly: 1.6 weights, so 0.6 g spare to stop a sink. Side jets: 4 m/s² any way across. */
const HOVER = 1.6 * WEIGHT;
const SIDE = 4 * M;
/** Attitude jets (rad/s²: pitch, yaw, roll): the same as in space. Good for the hover and for thin air. */
const JETS = new Vector3(0.55, 0.45, 0.8);
/** Control surfaces and natural stability (moment coefficients). Surface torque grows with q: at 100 m/s it is already twice the jets'. */
const SURFACE = new Vector3(0.14, 0.035, 0.04);
const STABLE = { pitch: 0.25, trim: 0.05, yaw: 0.09, roll: 0.03 };
const DAMP = { pitch: 3.2, yaw: 0.35, roll: 0.45 };

/** Load factor the computer allows, and the angle of attack it will not go past (rad): 1° short of the stall. */
const G_MAX = 6;
const G_MIN = -2;
const ALPHA_MAX = 0.29;
const ALPHA_MIN = -0.16;

/**
 * The throttle lever. Its last 70 % is thrust, and stays where you leave it.
 * The first 30 % is a speed: 0–90 m/s, held by the jets, brakes and engines
 * together, with 0 meaning stop. So one lever runs from hovering to
 * Mach 0.86, and pulling it right back always ends in a hover.
 */
const DETENT = 0.3;
const HOVER_TOP = 90;
/** Thrust just past the detent: what holds 90 m/s level. */
const IDLE_THRUST = 0.13;

/** Skin: J/m²K of the leading edge (sets how fast it follows the heating), and where it starts to come apart (K). */
const SKIN_HEAT = 2500;
const SKIN_LIMIT = 1900;
const SIGMA = 5.670374e-8 * 0.85;

/** Beyond this from the city she is turned back (m). */
const EDGE = 110000;
const STEP = 1 / 120;

/**
 * The Lazarus in air: a six-degree-of-freedom rigid body pushed about by
 * lift, drag, jets, engines, springs and water, with a fly-by-wire computer
 * between the stick and the controls.
 *
 * The computer never moves the ship: it works out which angle of attack,
 * thrust and jet force would do what was asked, and commands those. The air
 * does the rest. (This is "dynamic inversion", with the "Unified" STOVL law
 * the F-35B inherited: the stick asks for g and bank at speed, which fade
 * into vertical speed and turn rate as the hover jets take the weight.)
 */
export class AirFlight implements Craft {
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly angular = new Vector3();
  /** Engine glow and sound: 0..0.6 dry, 1 on the afterburner. */
  throttle = 0;
  boosting = false;
  fwdInput = 0;
  strafeInput = 0;
  liftInput = 0;
  speedScale = 1;
  readonly radius = 26;

  readonly tele: AirTelemetry = {
    airspeed: 0, mach: 0, asl: 0, agl: 0, vs: 0, aoa: 0, slip: 0, g: 1, q: 0, density: 1.225, heat: 0, skin: 288, stall: 0, hover: 0,
    pitch: 0, bank: 0, heading: 0, flightPath: 0, throttle: 0, thrust: 0, airbrake: 0, gear: 0, landed: false, afloat: false, surface: "ground", assist: "Flight",
  };
  gearDown = false;
  autopilot: "off" | "approach" | "hover" = "off";
  /** Fly-by-wire on (T toggles). Off: the stick moves the surfaces and jets, and that's all. */
  assist = true;
  /** The clock the sea is drawn with (EarthFrame.time), so she floats on the waves you see. Runs on its own if nobody sets it. */
  time = 0;
  /** How far below the model's sole each foot has to reach to stand on the ground (m): for the gear model's `reach`. */
  get legReach(): readonly number[] {
    return this.contacts.reach;
  }

  private lever = 0;
  private contacts: Contacts;
  private pilot: Pilot;
  private cmd = blankCommand();
  private state: ShipState;
  private wheels: WheelInput = { gear: 0, brake: 0, steer: 0 };
  private air: Air = { density: 1.225, temperature: 288, sound: 340 };
  private co: AeroCoeffs = { lift: 0, drag: 0, side: 0, slope: 3.4, zero: 0, stalled: 0 };
  private hit = Ground.hit();

  // Actuators: what the engines and surfaces are really doing now.
  private main = 0;
  private hover = 0;
  private airbrake = 0;

  // The computer's memory.
  private path = 0;
  private entry = false;
  private entryBrake = false;
  private hands = 0;
  private flying = "off";
  private turningBack = false;

  // On the ground.
  private down = false;
  private sinceDown = 9;
  private sinceWall = 9;
  private rest = 0;
  private asleep = false;
  private liftKey = 0;
  private lifting = false;
  private airTime = 0;
  private touchVs = 0;
  private touchT = -1;
  private crashed = false;

  private hurt = 0;
  private hurtShake = 0;
  private hurtT = 0;
  private wasFast = false;
  private felt = 1;
  private ahead = Infinity;
  private under: GroundKind = "ground";

  private accel = new Vector3();
  private a = new Vector3();
  private vb = new Vector3();
  private vh = new Vector3();
  private lift = new Vector3();
  private force = new Vector3();
  private aero = new Vector3();
  private torque = new Vector3();
  private moment = new Vector3();
  private rate = new Vector3();
  private rateH = new Vector3();
  private want = new Vector3();
  private up = new Vector3();
  private right = new Vector3();
  private fwd = new Vector3();
  private t1 = new Vector3();
  private t2 = new Vector3();
  private inv = new Quaternion();
  private dq = new Quaternion();
  private good = { p: new Vector3(), v: new Vector3(), q: new Quaternion() };

  constructor(
    private ground: Ground,
    solids: Solids,
    private feet: Vector3[],
    private events: AirEvents,
  ) {
    this.contacts = new Contacts(ground, solids, feet);
    this.pilot = new Pilot(ground);
    this.state = { position: this.position, velocity: this.velocity, heading: 0, mach: 0, agl: 0, below: BELLY };
  }

  get speed() {
    return this.velocity.length();
  }

  forward(out = new Vector3()) {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  /** Start flying from here. The gear is wherever `gearDown` says, already there. */
  enter(position: Vector3, quaternion: Quaternion, velocity: Vector3) {
    this.position.copy(position);
    this.quaternion.copy(quaternion).normalize();
    this.velocity.copy(velocity);
    this.angular.set(0, 0, 0);
    this.accel.set(0, 0, 0);
    this.contacts.reset();
    const v = velocity.length();
    this.path = v > 5 ? Math.asin(clamp(velocity.y / v, -1, 1)) : 0;
    atmosphere(position.y, this.air);
    this.entry = this.entryBrake = position.y > 12000 && v / this.air.sound > 1.8;
    this.hands = 9;
    this.wasFast = v > this.air.sound;
    this.assist = true;
    this.lever = this.main = this.hover = this.airbrake = 0;
    // Dropped into level flight: the lever where it holds this speed. Into a hover: right back.
    if (!this.entry && v > HOVER_TOP) this.lever = clamp(DETENT + (v - HOVER_TOP) * 0.0014, DETENT, 0.7);
    else if (!this.entry) this.lever = (v / HOVER_TOP) * DETENT;
    this.tele.gear = this.gearDown ? 1 : 0;
    this.tele.skin = this.entry ? 1000 : this.air.temperature;
    this.tele.landed = this.tele.afloat = false;
    this.down = this.asleep = this.lifting = this.crashed = this.turningBack = false;
    this.rest = this.liftKey = this.hurt = this.airTime = 0;
    this.sinceDown = 9;
    this.touchT = -1;
    this.flying = "off";
    this.throttle = 0;
    this.boosting = false;
    this.good.p.copy(this.position);
    this.good.q.copy(this.quaternion);
    this.good.v.copy(velocity);
    this.look();
    // The hover jets are already lit if that's what is holding her up.
    this.hover = this.tele.agl > 1 ? WEIGHT * (1 - smooth(45, 90, v * Math.sqrt(this.air.density / 1.225))) : 0;
  }

  reset(position: Vector3, lookAt: Vector3, velocity?: Vector3) {
    this.t1.set(0, 0, -1);
    this.dq.setFromUnitVectors(this.t1, this.t2.subVectors(lookAt, position).normalize());
    this.enter(position, this.dq, velocity ?? this.t1.set(0, 0, 0));
  }

  update(dt: number, input: Input) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    if (input.justPressed("KeyT")) {
      this.assist = !this.assist;
      this.path = this.tele.flightPath / DEG;
      this.events.toast(this.assist ? "Flight assist on" : "Flight assist off", this.assist ? "The computer holds your path" : "Raw controls: she can stall");
    }
    const gear = this.gearDown || (this.autopilot === "approach" && this.pilot.phase !== "transit") ? 1 : 0;
    this.tele.gear += clamp(gear - this.tele.gear, -dt / 3.2, dt / 3.2);
    this.look();
    this.hands_(dt, input);
    this.contacts.begin(this, dt, this.tele.agl);
    // Equal slices no longer than 1/120 s, rather than a fixed step with a remainder: nothing left over to
    // stutter against the camera, and every law here is written per second, so the slice length doesn't show.
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    for (let i = 0; i < n && !this.asleep; i++) this.step(dt / n);
    this.guard();
    this.look();
    this.report(dt);
  }

  // ------------------------------------------------------------------ what the pilot (or autopilot) asks for

  /** Instruments: attitude, height, air. */
  private look() {
    const t = this.tele, p = this.position, v = this.velocity;
    atmosphere(p.y, this.air);
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(this.quaternion);
    this.forward(this.fwd);
    const speed = v.length();
    t.airspeed = speed;
    t.mach = speed / this.air.sound;
    t.density = this.air.density;
    t.q = 0.5 * this.air.density * speed * speed;
    t.asl = p.y;
    t.vs = v.y;
    t.pitch = Math.asin(clamp(this.fwd.y, -1, 1)) * DEG;
    t.bank = Math.atan2(-this.right.y, this.up.y) * DEG;
    // Straight up or down the nose has no heading: use the belly's.
    const flat = Math.abs(this.fwd.y) < 0.995 ? this.fwd : this.t1.copy(this.up).multiplyScalar(this.fwd.y > 0 ? -1 : 1);
    this.state.heading = bearing(flat.x, flat.z);
    t.heading = ((this.state.heading * DEG) % 360 + 360) % 360;
    t.flightPath = speed > 1 ? Math.asin(clamp(v.y / speed, -1, 1)) * DEG : 0;
    const below = BELLY + (-this.feet[0].y - BELLY) * smooth(0.5, 1, t.gear);
    const y = this.ground.at(p.x, p.z, p.y - below, this.hit).y;
    this.under = this.hit.kind;
    t.agl = p.y - below - (Number.isFinite(y) ? y : 0);
    // The lowest she'd be over the terrain (not the towers) if she flew on level for up to 9 s.
    this.ahead = Infinity;
    if (speed > 90 && t.agl < 3500 && t.gear < 0.5)
      for (let s = 3; s <= 9; s += 2) {
        const top = this.ground.at(p.x + v.x * s, p.z + v.z * s, -1e7, this.hit).y;
        if (top === top) this.ahead = Math.min(this.ahead, p.y - below - top);
      }
    this.state.mach = t.mach;
    this.state.agl = t.agl;
    this.state.below = below;
  }

  private hands_(dt: number, input: Input) {
    const c = this.cmd, t = this.tele;
    clearCommand(c);
    const key = (...k: string[]) => (input.down(...k) ? 1 : 0);
    const dz = (v: number) => (Math.abs(v) < 0.05 ? 0 : (v - Math.sign(v) * 0.05) / 0.95);
    c.pull = clamp(-dz(input.stick.y) + key("ArrowUp") - key("ArrowDown"), -1, 1);
    c.turn = clamp(dz(input.stick.x) + key("ArrowRight") - key("ArrowLeft"), -1, 1);
    c.roll = key("KeyQ") - key("KeyE");
    c.rudder = key("KeyD") - key("KeyA");
    const w = key("KeyW"), s = key("KeyS"), up = key("Space", "KeyR"), dn = key("KeyC", "KeyF", "ControlLeft"), stop = key("KeyB");
    const shift = key("ShiftLeft", "ShiftRight");
    const hovering = t.airspeed < HOVER_TOP;

    // ---- the lever: a nudge is a few m/s in the hover, two seconds end to end in flight.
    const slow = this.lever < DETENT;
    if (w || shift) {
      this.lever += dt * (slow ? (hovering ? 0.055 : 0.4) : 0.35);
      this.entryBrake = false;
    }
    if (s || stop) this.lever -= dt * (stop ? 3 : slow ? 0.12 : 0.5);
    // Let go under 12 m/s and she stops: small moves over a pad are press-and-release.
    if (!w && !shift && this.lever < 0.04) this.lever = 0;
    this.lever = clamp(this.lever, 0, 1);
    c.brake = !!(s || stop);
    c.burner = !!shift;
    if (this.lever < DETENT) {
      c.speed = (this.lever / DETENT) * HOVER_TOP;
      // Idle eases off; S and B mean it.
      c.slow = stop ? 16 : s ? 12 : 3.5;
    }

    // ---- vertical
    if (up) c.climb = 10;
    if (dn) c.climb = -clamp(0.14 * t.agl + 0.5, 0.8, 14);
    if (stop && !up && !dn && !c.pull) c.climb = 0;

    this.fwdInput = w - Math.max(s, stop);
    this.strafeInput = c.rudder;
    this.liftInput = up - dn;

    // ---- entry: the computer flies the line and spends the energy until somebody takes the stick
    this.hands = Math.abs(c.pull) > 0.15 || up || dn || stop ? 0 : this.hands + dt;
    if (t.mach < 1.05) this.entryBrake = false;
    if (this.entryBrake) {
      c.speed = CRUISE;
      c.slow = entryBraking(this.state);
      // Diving on purpose closes the airbrake: that's how you come in too steep, and too hot.
      if (c.pull < -0.2) c.speed = 3000;
    }
    if (this.entry && this.hands > 5 && t.flightPath < 0) {
      c.pull = 0;
      const path = entryPath(this.state);
      c.climb = this.velocity.length() * Math.sin(path);
      if (this.lever < DETENT && !c.brake) {
        c.speed = CRUISE;
        c.slow = entryBraking(this.state);
      }
      if (path > -0.03 && t.flightPath > -5 && t.mach < 0.9) {
        // Down: hand her over level, with the lever where it holds this speed.
        this.entry = false;
        this.path = 0;
        this.lever = Math.max(this.lever, 0.38);
      }
    } else if (t.mach < 0.8 && this.hands === 0) this.entry = false;

    // ---- the edge of the world: a wide, gentle turn home
    const r = Math.hypot(this.position.x, this.position.z);
    const homeErr = wrap(bearing(-this.position.x, -this.position.z) - bearing(this.velocity.x, this.velocity.z));
    if (r > EDGE && Math.abs(homeErr) > 0.5 && !this.turningBack) {
      this.turningBack = true;
      this.events.toast("Turning back", "Nothing but ocean out here. Port Halden is behind you");
    }
    if (this.turningBack && (r < EDGE - 12000 || (r < EDGE + 40000 && Math.abs(homeErr) < 0.2))) this.turningBack = false;
    if (this.turningBack && this.autopilot === "off") {
      c.bank = clamp(homeErr * 1.2, -0.75, 0.75);
      c.yaw = clamp(homeErr, -0.3, 0.3);
      c.speed = 260;
      c.slow = 25;
      c.burner = false;
    }

    // ---- autopilots
    if (this.autopilot !== this.flying) {
      this.flying = this.autopilot;
      this.path = t.flightPath / DEG;
      this.pilot.begin();
      this.lever = clamp(t.airspeed > HOVER_TOP ? DETENT + (t.airspeed - HOVER_TOP) * 0.0014 : (t.airspeed / HOVER_TOP) * DETENT, 0, 0.7);
      if (t.airspeed < 4) this.lever = 0;
      this.entry = this.entryBrake = false;
    }
    if (this.autopilot !== "off" && !this.crashed) {
      clearCommand(c);
      if (this.autopilot === "approach") this.pilot.approach(this.state, c, dt);
      else this.pilot.hold(this.state, c);
      this.fwdInput = this.strafeInput = this.liftInput = 0;
      this.lever = clamp(((c.speed ?? 0) / HOVER_TOP) * DETENT, 0, 0.5);
      if (t.landed && this.pilot.phase === "descent") {
        this.autopilot = this.flying = "off";
        this.lever = 0;
      }
    }

    // ---- on the ground: what counts as wanting to leave it
    this.liftKey = up ? this.liftKey + dt : 0;
    const wantsUp = this.liftKey > (t.landed ? 0.35 : 0) || (c.pull > 0.15 && t.airspeed > 50) || (this.autopilot !== "off" && (c.climb ?? 0) > 1);
    if (wantsUp) this.lifting = true;
    else if (!this.down || dn) this.lifting = false;
    if (this.asleep && (this.lifting || this.lever > 0 || c.burner)) this.asleep = false;
    if (this.crashed) clearCommand(c);
  }

  // ------------------------------------------------------------------ one slice of physics

  private step(h: number) {
    const c = this.cmd, t = this.tele, v = this.velocity, q = this.quaternion;
    const air = atmosphere(this.position.y, this.air);
    this.inv.copy(q).invert();
    const vb = this.vb.copy(v).applyQuaternion(this.inv);
    const V = v.length();
    const mach = V / air.sound;
    const alpha = V > 0.5 ? Math.atan2(-vb.y, -vb.z) : 0;
    const beta = V > 0.5 ? Math.asin(clamp(vb.x / V, -1, 1)) : 0;
    const qS = 0.5 * air.density * V * V * HULL.area;
    this.up.set(0, 1, 0).applyQuaternion(q);
    this.right.set(1, 0, 0).applyQuaternion(q);
    this.forward(this.fwd);

    // ---- the air
    const height = (t.agl + this.state.below - 1) / HULL.span;
    const co = aeroCoeffs(mach, alpha, beta, t.gear, this.airbrake, height, this.co);
    const aero = this.aero.set(0, 0, 0);
    if (V > 0.5) {
      // Lift is square to the air and to the wings; drag is along the air; side force along the wings.
      this.lift.crossVectors(this.right, v).normalize();
      aero.addScaledVector(this.lift, co.lift * qS).addScaledVector(v, (-co.drag * qS) / V).addScaledVector(this.right, co.side * Math.sin(beta) * qS);
    } else this.lift.copy(this.up);
    const rateScale = V > 5 ? 1 / (2 * V) : 0;
    const w = this.angular;
    this.moment.set(
      qS * HULL.chord * (-STABLE.pitch * Math.sin(alpha - STABLE.trim) - DAMP.pitch * w.x * HULL.chord * rateScale),
      qS * HULL.span * (-STABLE.yaw * Math.sin(beta) - DAMP.yaw * w.y * HULL.span * rateScale),
      qS * HULL.span * (STABLE.roll * Math.sin(beta) * Math.cos(alpha) - DAMP.roll * w.z * HULL.span * rateScale),
    );
    // How much torque the surfaces and jets have between them right now.
    const authX = qS * HULL.chord * SURFACE.x + JETS.x * INERTIA.x;
    const authY = qS * HULL.span * SURFACE.y + JETS.y * INERTIA.y;
    const authZ = qS * HULL.span * SURFACE.z + JETS.z * INERTIA.z;

    // ---- the computer
    const force = this.force.copy(aero);
    force.y -= WEIGHT;
    const grounded = this.down && !this.lifting;
    const equivalent = V * Math.sqrt(air.density / 1.225);
    /** 1: hanging on the jets, 0: on the wings. By true speed for the control law, by air pressure for the weight. */
    const slow = 1 - smooth(45, 90, V);
    const share = 1 - smooth(45, 90, equivalent);
    const torque = this.torque;
    let mainWant = 0, brakeWant = 0, hoverWant = 0, sideX = 0, sideZ = 0;

    if (this.crashed) {
      torque.set(0, 0, 0);
    } else if (!this.assist && this.autopilot === "off") {
      torque.set(c.pull * authX, -c.rudder * authY, (c.roll - c.turn) * authZ).clampScalar(-1e9, 1e9);
      torque.z = clamp(torque.z, -authZ, authZ);
      mainWant = this.lever * DRY;
      brakeWant = c.brake && this.lever === 0 ? 1 : 0;
      hoverWant = this.liftInput > 0 ? HOVER : 0;
      if (this.liftInput < 0) force.addScaledVector(this.up, -SIDE);
      this.path = Math.asin(clamp(v.y / Math.max(V, 1), -1, 1));
    } else {
      // ---- along: speed wanted, or thrust from the lever
      const back = this.vh.set(v.x, 0, v.z);
      const wanted = this.want.set(0, 0, 0);
      if (c.drift) wanted.copy(c.velocity);
      else {
        this.t1.set(this.fwd.x, 0, this.fwd.z);
        if (this.t1.lengthSq() < 0.01) this.t1.copy(this.up).setY(0).multiplyScalar(-Math.sign(this.fwd.y));
        this.t1.normalize();
        wanted.copy(this.t1).multiplyScalar(c.speed ?? V);
        // Right of the nose, level: a sidestep of up to 9 m/s.
        wanted.x += -this.t1.z * c.rudder * 9;
        wanted.z += this.t1.x * c.rudder * 9;
      }
      const maxA = c.slow > 10 ? 6 : 4.5;
      const push = wanted.sub(back).multiplyScalar(0.9).clampLength(0, maxA);

      // ---- up: load factor on the wings, vertical speed on the jets
      const gamma = Math.asin(clamp(v.y / Math.max(V, 1), -1, 1));
      const cosG = Math.max(0.05, Math.cos(gamma));
      const phi = Math.atan2(-this.right.y, this.up.y);
      // How much of the lift points up, along the plane the path climbs in.
      const upright = V > 5 ? clamp((this.lift.y / cosG), -1, 1) : 1;
      let climb = c.climb;
      let n: number;
      const held = Math.max(0.35, upright);
      if (c.pull !== 0) {
        const pull = c.pull * Math.pow(Math.abs(c.pull), 0.4);
        // Up to +5 / −3 g on top of level, but turning the path no faster than 26°/s.
        const most = (V * 0.45) / G;
        n = (upright > 0 ? cosG / held : cosG) + clamp(pull * (pull > 0 ? 5 : 3), -most, most);
        // Where she'll be heading once the g has come off again: that's the path to hold when the stick is let go.
        this.path = clamp(gamma + clamp(((n * upright - cosG) * G) / Math.max(V, 40), -0.4, 0.4) * 0.7, -1.5, 1.5);
        if (slow > 0 && climb === null) climb = V * Math.sin(gamma) * (1 - slow) + pull * 9 * slow;
      } else {
        if (climb !== null) this.path = Math.asin(clamp(climb / Math.max(V, 20), -0.97, 0.97));
        else this.path *= Math.exp(-h * 1.5 * smooth(0.6, 1, slow));
        const bend = clamp((this.path - gamma) * 1.1 * V, (this.entry ? -1.6 : -1.2) * G, 1.6 * G);
        n = upright > 0.05 ? (cosG + bend / G) / held : 0.4;
      }
      // A stick that's nearly centred counts as centred here: a mouse never is, quite.
      if (c.pull > -0.15 && climb === null && upright > 0.05) {
        const floor = this.floor(V);
        if (gamma < floor + 0.1) n = Math.max(n, (cosG + clamp((floor - gamma) * 1.1 * V, -1.2 * G, 1.6 * G) / G) / held);
        this.path = Math.max(this.path, Math.min(floor, 0));
      }
      n = clamp(n, G_MIN, G_MAX);
      const climbWant = climb ?? V * Math.sin(this.path);
      const lift1 = n * G * (1 - slow) + slow * ((G + clamp(1.6 * (climbWant - v.y), -5, 5.2)) / Math.max(0.6, this.up.y));

      // Angle of attack that gives that lift (the inverse of aeroCoeffs' straight part, plus the engine's own lift).
      const perRad = qS * co.slope + this.main;
      const top = ALPHA_MAX + 0.14 * smooth(1, 2.5, mach);
      let aoa = perRad > 1 ? (lift1 * M * (1 - share) + qS * co.slope * co.zero) / perRad : 0;
      aoa = clamp(aoa, ALPHA_MIN, top);

      // The jets make up what the wings don't: nothing above ~110 m/s of air, all of it at a standstill.
      const carry = 1 - smooth(85, 115, equivalent);
      const wing = aero.dot(this.up);
      hoverWant = clamp((lift1 * M - wing) * carry, 0, HOVER);

      // ---- bank and yaw
      const most = Math.min(0.45 + 0.75 * smooth(50, 130, V), Math.atan((V * 0.36) / G));
      const bank = c.bank ?? c.turn * most;
      // No quicker round than the lean and the side jets can bend the path: she turns, she doesn't skid.
      const yawH = c.bank === null ? c.turn * Math.min(0.36, (G * Math.tan(most) + 2) / Math.max(V, 1)) : c.yaw;

      // Flight: turn with the path (v × a / v²), and close the error in angle of attack, slip and bank.
      const V2 = Math.max(V * V, 900);
      const turn = this.t1.crossVectors(v, this.accel).multiplyScalar(1 / V2).clampLength(0, 1).applyQuaternion(this.inv);
      const rate = this.rate;
      rate.x = turn.x + clamp((aoa - alpha) * 2.6, -0.8, 0.8);
      rate.y = turn.y + clamp((-0.11 * c.rudder - beta) * 2.2, -0.6, 0.6);
      let rollErr = wrap(bank - phi);
      // Over the top of a loop there is no "level": hold still until the pull is over. Near vertical, likewise.
      if (c.pull > 0.25 && Math.abs(phi) > 1.6 && c.turn === 0 && c.bank === null) rollErr = 0;
      rate.z = turn.z - clamp(rollErr * 2, -1.1, 1.1) * clamp(cosG * 2.5 - 0.25, 0, 1);
      if (c.roll) rate.z = c.roll * 1.6;

      // Hover: stand upright, leaning a little into every push so you can see it coming.
      if (slow > 0) {
        const lean = c.brake ? 0.6 : 0.4;
        const up = this.t2.set(push.x * lean, G, push.z * lean);
        const side = this.t1.set(-this.fwd.z, 0, this.fwd.x).normalize();
        up.addScaledVector(side, V * yawH * 0.8 + c.roll * -2.5);
        // Nose: up with a pull, and a few degrees high as she settles onto the jets.
        up.addScaledVector(this.t1.set(this.fwd.x, 0, this.fwd.z).normalize(), -G * (c.pull * 0.12));
        up.normalize().applyQuaternion(this.inv);
        this.rateH.set(clamp(up.z * 1.3, -0.35, 0.35), -yawH, clamp(-up.x * 1.4, -0.4, 0.4));
        rate.multiplyScalar(1 - slow).addScaledVector(this.rateH, slow);
      }

      if (grounded) {
        // Weight on the legs: they set the attitude. Lower the nose gently, damp the rest; the nose legs steer.
        rate.set(this.contacts.tail === this.contacts.nose ? 0 : this.contacts.tail ? -0.06 : 0.06, w.y * 0.6, w.z * 0.3);
        // The jets bow out over a second, handing the weight to the legs; on two legs they keep half of it until the
        // other two are down, or she would topple the rest of the way.
        if (this.legsAll() || this.contacts.legs === 0 || this.hover > 0.55 * WEIGHT) this.hover *= Math.exp(-h * 3);
        if (this.hover < 0.02 * WEIGHT) this.hover = 0;
        hoverWant = this.hover;
      }

      // Rates → torque, by inverting the rigid body and the air's own moments. She is heavy: gentle gains.
      const k = 4.2;
      torque.set(
        INERTIA.x * clamp((rate.x - w.x) * k, -1.8, 1.8) - this.moment.x,
        INERTIA.y * clamp((rate.y - w.y) * k, -1.0, 1.0) - this.moment.y,
        INERTIA.z * clamp((rate.z - w.z) * k, -2.8, 2.8) - this.moment.z,
      );
      // Standing on two legs, the hover jets at the other end hold it up and let it down slowly (the load is
      // measured, so they answer it before it turns her).
      if (grounded && !this.legsAll()) torque.x -= this.contacts.torque.x;
      const pitchMost = grounded && !this.legsAll() ? authX + 0.5 * HOVER * 15 : authX;
      torque.x = clamp(torque.x + (INERTIA.z - INERTIA.y) * w.y * w.z, -pitchMost, pitchMost);
      torque.y = clamp(torque.y + (INERTIA.x - INERTIA.z) * w.z * w.x, -authY, authY);
      torque.z = clamp(torque.z + (INERTIA.y - INERTIA.x) * w.x * w.y, -authZ, authZ);
      if (grounded && this.legsAll()) torque.multiplyScalar(0.3);

      // ---- along the hull: engines push, brakes and the forward jets hold back
      const along = force.dot(this.fwd) + (this.airbrake * HULL.brakeDrag * qS);
      if (c.speed !== null) {
        const fast = clamp((c.speed - V) * 0.55, -c.slow, 7);
        const level = push.dot(this.fwd);
        const need = M * (fast * (1 - slow) + level * slow) - along;
        mainWant = clamp(need, 0, DRY);
        if (need < 0) {
          brakeWant = clamp(-need / Math.max(1, HULL.brakeDrag * qS), 0, 1);
          sideZ = clamp(need + brakeWant * HULL.brakeDrag * qS, -SIDE, 0) * (1 - smooth(70, 120, V));
        }
      } else mainWant = DRY * (IDLE_THRUST + ((this.lever - DETENT) / (1 - DETENT)) * (1 - IDLE_THRUST));
      if (c.brake) brakeWant = Math.max(brakeWant, this.lever < DETENT ? 1 : 0.4);
      // Sideways in the hover: cancel drift. (Weight leaning over the wing is counted in `force`.)
      if (slow > 0) sideX = clamp(M * push.dot(this.right) - (force.dot(this.right)), -SIDE, SIDE) * slow;
      if (grounded) {
        sideX = 0;
        sideZ = 0;
        if (c.speed !== null) mainWant = clamp(M * (c.speed - V * Math.sign(-vb.z || 1)) * 0.6, 0, 0.5 * DRY);
        brakeWant = Math.max(brakeWant, V > 25 && this.lever === 0 ? 1 : 0);
      }
      if (this.contacts.wet > 1 && !this.lifting) hoverWant = Math.min(hoverWant, this.hover);
      // The jets work at speed too: Space and C are always there.
      if (this.liftInput !== 0 && this.autopilot === "off" && !grounded) {
        if (this.liftInput > 0) hoverWant = Math.max(hoverWant, 0.6 * WEIGHT * smooth(60, 110, V));
        else force.addScaledVector(this.up, -SIDE * smooth(60, 110, V));
      }
    }
    if (c.burner && !this.crashed) mainWant = BURNER;

    // ---- actuators: engines take a third of a second, jets a tenth, the airbrake one second to travel
    this.main += (mainWant - this.main) * (1 - Math.exp(-h / 0.35));
    this.hover += (hoverWant - this.hover) * (1 - Math.exp(-h / 0.1));
    this.airbrake += clamp(brakeWant - this.airbrake, -h / 0.8, h / 0.8);
    force.addScaledVector(this.fwd, this.main + sideZ).addScaledVector(this.up, this.hover).addScaledVector(this.right, sideX);

    // What bends the path, before the ground has its say.
    this.a.copy(force).multiplyScalar(1 / M);
    this.accel.lerp(this.a, 1 - Math.exp(-h / 0.05));

    // ---- ground, water, buildings
    const ct = this.contacts, wh = this.wheels;
    wh.gear = t.gear;
    // Idle on the ground is brakes: gently while rolling, hard with S or B, parked at walking pace.
    const idle = c.speed !== null && this.assist ? clamp((V - c.speed) * 0.12, 0, 0.45) : 0;
    wh.brake = this.lifting ? 0 : c.brake ? 1 : this.lever === 0 && V < 3 ? 1 : idle;
    wh.steer = (c.turn + c.rudder ? clamp(c.turn + c.rudder, -1, 1) : 0) * 0.6 * (1 - 0.9 * smooth(5, 60, V));
    ct.step(h, this, wh, this.time);
    force.add(ct.force);
    torque.add(ct.torque);
    this.judge(h, V);

    // ---- integrate: velocity first, then position (semi-implicit: springs don't gain energy)
    const felt = this.t1.copy(force);
    felt.y += WEIGHT;
    // Signed by the seat: negative only when she's really hanging in the straps.
    const feltG = ((felt.dot(this.up) < -0.3 * felt.length() ? -1 : 1) * felt.length()) / WEIGHT;
    this.felt += (feltG - this.felt) * (1 - Math.exp(-h / 0.12));
    v.addScaledVector(force, h / M);
    this.position.addScaledVector(v, h);
    torque.add(this.moment);
    // Euler's equation: ω̇ = I⁻¹(τ − ω × Iω).
    const gx = (INERTIA.z - INERTIA.y) * w.y * w.z, gy = (INERTIA.x - INERTIA.z) * w.z * w.x, gz = (INERTIA.y - INERTIA.x) * w.x * w.y;
    w.x += ((torque.x - gx) / INERTIA.x) * h;
    w.y += ((torque.y - gy) / INERTIA.y) * h;
    w.z += ((torque.z - gz) / INERTIA.z) * h;
    w.clampLength(0, 5);
    const angle = w.length() * h;
    if (angle > 1e-9) {
      this.dq.setFromAxisAngle(this.t1.copy(w).multiplyScalar(h / angle), angle);
      q.multiply(this.dq).normalize();
    }

    // ---- telemetry that belongs to the slice
    t.aoa = alpha * DEG;
    t.slip = beta * DEG;
    t.stall = V > 15 && V > 15 + 40 * slow ? smooth(ALPHA_MAX - 0.03, HULL.stall + 0.12, Math.abs(alpha)) * (1 - smooth(1, 1.6, mach)) * (1 - slow) : 0;
    this.heat(h, V, mach);
  }

  private legsAll() {
    return this.contacts.legs === (1 << this.feet.length) - 1;
  }

  /**
   * Hands off, she looks after herself: the steepest flight path (rad) the
   * computer lets her keep near the ground. Gear up, it levels 80 m over
   * whatever is ahead (a hill ahead counts as the ground, and she climbs over
   * it); gear down, it's a flare that meets the runway at about 1.5 m/s.
   * Push the stick, or hold C, to go lower.
   */
  private floor(V: number) {
    const t = this.tele;
    if (V < 30 || this.down || this.autopilot !== "off") return -9;
    const least = t.gear > 0.5 ? -(0.22 * Math.max(0, t.agl) + 1) : Math.min((80 - Math.min(t.agl, this.ahead)) / 6, V * 0.35);
    return Math.asin(clamp(least / V, -1, 0.35));
  }

  /** Heating, skin temperature, and what too much of it does. */
  private heat(h: number, V: number, mach: number) {
    const t = this.tele;
    const flux = heatFlux(this.air.density, V) * smooth(1.2, 2.5, mach);
    // The skin takes up heat, and radiates and blows it away again. (Recovery temperature sets the floor.)
    const floor = this.air.temperature * (1 + 0.17 * Math.min(mach, 2.5) ** 2);
    const cool = SIGMA * (t.skin ** 4 - floor ** 4) + (30 + 2.5 * this.air.density * Math.min(V, 300)) * (t.skin - floor) * (1 - smooth(1.2, 2.5, mach));
    t.skin = clamp(t.skin + ((flux - cool) / SKIN_HEAT) * h, 180, 3000);
    const glow = clamp(flux / 480000, 0, 1) * smooth(1.8, 3.6, mach);
    t.heat += (glow - t.heat) * (1 - Math.exp(-h / 0.5));
    if (t.skin > SKIN_LIMIT) this.wound((t.skin - SKIN_LIMIT) * 0.2 * h, 0.25);
  }

  // ------------------------------------------------------------------ hitting things

  private judge(h: number, V: number) {
    const ct = this.contacts;
    const touching = ct.legs !== 0 || ct.hullLoad > 0 || ct.wet > 0;
    if (touching) {
      if (this.sinceDown > 1 && this.touchT < 0) {
        this.touchT = 0;
        this.touchVs = 0;
      }
      this.sinceDown = 0;
      this.airTime = 0;
      if (ct.legLoad + ct.hullLoad > 0.1 * WEIGHT || ct.wet > 2) this.down = true;
    } else {
      this.sinceDown += h;
      this.airTime += h;
      if (this.sinceDown > 0.35) this.down = false;
      if (this.sinceDown > 0.5 && this.lifting && this.liftInput <= 0) this.lifting = false;
    }

    const blow = Math.max(ct.hitLeg, ct.hitHull, ct.hitWater);
    if (this.touchT >= 0) {
      this.touchVs = Math.max(this.touchVs, blow);
      this.touchT += h;
      if (this.touchT > 0.3) {
        this.touchT = -1;
        if (!this.crashed) {
          // Down is down: idle, unless W is held for a touch-and-go.
          if (!this.lifting && this.fwdInput <= 0) this.lever = 0;
          this.events.touchdown(this.touchVs, ct.kind);
        }
      }
    }
    if (this.crashed) return;

    // Legs: 4.5 m/s is their limit; at 7 they fold.
    if (ct.hitLeg > 7) return this.crash("The gear collapsed");
    if (ct.hitLeg > 4.5) this.wound(4 + (ct.hitLeg - 4.5) * 14, 0.5);
    if (ct.hitHull > 9) return this.crash(V > 120 ? "Hit the ground at speed" : "Hit the ground too hard");
    if (ct.hitHull > 2) this.wound((ct.hitHull - 2) * 7, 0.5);
    if (ct.hitWater > 11 || (ct.hitWater > 0 && V > 150)) return this.crash("Broke up on the water");
    if (ct.hitWater > 5) this.wound((ct.hitWater - 5) * 7, 0.5);
    else if (ct.hitWater > 0 && V > 100) this.wound((V - 100) * 0.4, 0.4);
    if (ct.hitWall > 22) return this.crash("Hit a building");
    this.sinceWall += h;
    if (ct.hitWall > 0.6 && this.sinceWall > 0.4) this.wound(1 + ct.hitWall * 1.8, clamp(ct.hitWall / 15, 0.1, 0.8));
    if (ct.hitWall > 0) this.sinceWall = 0;
    // Grinding along on the belly, or bouncing over fields with the gear down.
    if (ct.hullLoad > 0 && ct.scrape > 3) this.wound(Math.min(ct.scrape, 90) * 0.12 * h, 0.2);
    if (ct.legs && ct.kind === "ground" && V > 35) this.wound((V - 35) * 0.16 * h, 0.15);
    if (ct.hullLoad > 0 && this.up.y < 0.2) return this.crash("Rolled over");
  }

  private crash(reason: string) {
    if (this.crashed) return;
    this.crashed = true;
    this.autopilot = this.flying = "off";
    this.events.crash(reason);
  }

  /** Damage adds up here and goes out in lumps: one sound and one shake per lump. */
  private wound(points: number, shake: number) {
    this.hurt += points;
    this.hurtShake = Math.max(this.hurtShake, shake);
  }

  private report(dt: number) {
    const t = this.tele, ct = this.contacts, c = this.cmd;
    this.hurtT -= dt;
    if (this.hurt > 0.5 && this.hurtT <= 0 && !this.crashed) {
      this.events.damage(this.hurt, this.hurtShake);
      this.hurt = this.hurtShake = 0;
      this.hurtT = 0.5;
    }
    // Mach 1, with some slack so a cruise right on it doesn't rattle.
    if (this.wasFast ? t.mach < 0.98 : t.mach > 1.01) {
      this.wasFast = !this.wasFast;
      this.events.boom();
    }

    // ---- at rest?
    const v = this.velocity.length();
    const still = v < 0.12 && this.angular.length() < 0.012 && this.down && ct.wet === 0 && !this.lifting && !this.cmd.burner && this.lever === 0;
    this.rest = still ? this.rest + dt : 0;
    if (this.rest > 0.6 && !this.asleep && !this.crashed && this.hover < 0.02 * WEIGHT) {
      // Asleep: frozen exactly where the springs settled, so nothing can shiver.
      this.asleep = true;
      this.velocity.set(0, 0, 0);
      this.angular.set(0, 0, 0);
      this.accel.set(0, 0, 0);
      this.hover = this.main = 0;
      this.felt = 1;
    }
    if (this.asleep) {
      t.landed = true;
      this.airbrake = Math.max(0, this.airbrake - dt);
      t.skin += (this.air.temperature - t.skin) * (1 - Math.exp(-dt / 25));
      t.heat = 0;
      t.aoa = t.slip = t.stall = 0;
    } else if (t.landed && (v > 1 || !this.down)) t.landed = false;
    t.afloat = ct.wet > 2 && this.down && v < 6 && !this.lifting;

    t.surface = this.down || this.asleep ? ct.kind : this.under;
    t.g = this.felt;
    t.hover = clamp(this.hover / WEIGHT, 0, 1);
    t.throttle = this.lever;
    t.thrust = clamp(this.main / BURNER, 0, 1);
    t.airbrake = this.airbrake;
    this.boosting = c.burner && !this.crashed;
    this.throttle = this.main > DRY ? 0.6 + (0.4 * (this.main - DRY)) / (BURNER - DRY) : (0.6 * this.main) / DRY;
    t.assist =
      this.autopilot === "approach" ? "Approach"
      : this.autopilot === "hover" ? "Hold"
      : t.landed ? "Landed"
      : t.afloat ? "Afloat"
      : !this.assist ? "Raw"
      : this.turningBack ? "Turning back"
      : this.down ? "Taxi"
      : this.entry && t.mach > 0.9 ? "Entry"
      : t.airspeed < 68 ? "Hover"
      : "Flight";
  }

  /** Whatever happens, never hand NaN to the renderer: go back to the last good frame, at half the speed. */
  private guard() {
    const p = this.position, v = this.velocity, q = this.quaternion;
    const sum = p.x + p.y + p.z + v.x + v.y + v.z + q.x + q.y + q.z + q.w + this.angular.x + this.angular.y + this.angular.z;
    if (Number.isFinite(sum)) {
      this.good.p.copy(p);
      this.good.v.copy(v);
      this.good.q.copy(q);
      return;
    }
    p.copy(this.good.p);
    q.copy(this.good.q);
    v.copy(this.good.v).multiplyScalar(0.5);
    this.angular.set(0, 0, 0);
    this.accel.set(0, 0, 0);
    this.main = this.hover = this.airbrake = 0;
    if (!Number.isFinite(this.tele.skin)) this.tele.skin = 300;
    if (!Number.isFinite(this.tele.heat)) this.tele.heat = 0;
    if (!Number.isFinite(this.felt)) this.felt = 1;
  }

  /** Push out of a sphere and bounce; returns the impact speed (m/s). */
  resolveSphere(center: Vector3, radius: number): number {
    const n = this.t1.subVectors(this.position, center);
    const dist = n.length();
    const least = radius + this.radius;
    if (dist >= least || dist === 0) return 0;
    n.divideScalar(dist);
    this.position.addScaledVector(n, least - dist);
    const vn = this.velocity.dot(n);
    if (vn >= 0) return 0;
    this.velocity.addScaledVector(n, -vn * 1.35);
    return -vn;
  }
}
