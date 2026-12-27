import { Quaternion, Vector3 } from "three";
import { loadedInertia } from "../../ship/cargoInertia";
import type { Input } from "../../engine/input";
import type { Craft } from "../../ship/craft";
import { Ground } from "../ground";
import { EARTH } from "../layout";
import type { GroundKind, SolidBox, Solids } from "../types";
import { aeroCoeffs, atmosphere, clamp, heatFlux, HULL, smooth, type AeroCoeffs, type Air } from "./air";
import { BELLY, Contacts, INERTIA, type WheelInput } from "./contacts";
import { boxFraction } from "./segment";
import { Aim } from "./aim";
import { Guard, LEVEL_OFF } from "./guard";
import { Arrival, bearing, blankCommand, clearCommand, CRUISE, PAD, Pilot, STEEP_BANK, wrap, type ShipState, type Site } from "./guidance";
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
/** Attitude jets (rad/s²: pitch, yaw, roll), with the hover jets throttled left against right for the roll. Good for the hover and for thin air. */
const JETS = new Vector3(0.7, 0.6, 1.7);
/** Control surfaces and natural stability (moment coefficients). Surface torque grows with q: at 100 m/s it is already twice the jets'. */
const SURFACE = new Vector3(0.14, 0.035, 0.04);
const STABLE = { pitch: 0.25, trim: 0.05, yaw: 0.09, roll: 0.03 };
const DAMP = { pitch: 3.2, yaw: 0.35, roll: 0.45 };

/** Load factor the computer allows, and the angle of attack it will not go past (rad): 1° short of the stall. */
const G_MAX = 6;
const G_MIN = -0.8;
const ALPHA_MAX = 0.29;
const ALPHA_MIN = -0.16;

/**
 * How fast she closes on the aim: rad/s per rad of error, after taking off
 * what she will still turn while rolling level. That lead is what makes it
 * arrive without overshoot at any speed: the loop through the bank's lag is
 * then critically damped or better, whatever the gain.
 */
const CLOSE = 1.7;
/** Below this the aim counts as level (rad): she locks onto the height she has, instead of creeping up or down half a degree. */
const LEVEL = 0.014;
/** Under this speed (m/s) letting go of W stops her: small moves over a pad are press-and-release. */
const NUDGE = 5;
/** The stick's share of what she can pull (the rest is kept for holding her up), and the fastest it swings the nose in the hover (rad/s). */
const STICK_G = 0.95;
const SWING = 0.55;

/** Skin: J/m²K of the leading edge (sets how fast it follows the heating), and where it starts to come apart (K). */
const SKIN_HEAT = 2500;
const SKIN_LIMIT = 1900;
const SIGMA = 5.670374e-8 * 0.85;

/** Beyond this from the city she is turned back (m). */
const EDGE = 110000;
const STEP = 1 / 120;
/** The stick stops this far short of straight up and down (rad): past that the nose has no heading for the view to follow. */
const STEEP = 1.2;
/** How far ahead the ground is looked at (s). */
const AHEAD = [1, 2, 3.2, 4.8, 6.8, 9];

/**
 * The Lazarus in air: a six-degree-of-freedom rigid body pushed about by
 * lift, drag, jets, engines, springs and water, with a fly-by-wire computer
 * between the stick and the controls.
 *
 * The computer never moves the ship: it works out which angle of attack,
 * thrust and jet force would do what was asked, and commands those. The air
 * does the rest. (This is "dynamic inversion", with the "Unified" STOVL law
 * the F-35B inherited: the aim asks for a direction of flight, by bank and
 * g at speed, by turn rate and vertical speed once the hover jets have the weight.)
 */
export class AirFlight implements Craft {
  private cargoKg = 0;
  readonly momentOfInertia = INERTIA.clone();
  get payloadKg() { return this.cargoKg; }
  set payloadKg(kg: number) {
    if (kg === this.cargoKg) return;
    this.cargoKg = kg;
    loadedInertia(kg, this.momentOfInertia);
  }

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
    aim: null, set: 0, dodge: 0, touch: null,
  };
  /** Where she is asked to go: set by the stick, by the pilot's pointing, or by the autopilot. The ship flies onto it. */
  readonly aim = new Aim();
  /** What the chase camera looks along (rad, as the aim): her own nose, or the ring when pointing and flying. `cuts` counts jumps. */
  readonly view = { yaw: 0, pitch: 0, cuts: 0 };
  gearDown = false;
  autopilot: "off" | "approach" | "hover" = "off";
  departing = false;

  /** The two regions share a rigid body. Rebind terrain look-ahead when the local frame changes. */
  setField(site: Site = PAD) {
    this.pilot.home = site;
    this.lookout = new Guard(this.solids, this.ground.height);
  }
  /** Fly-by-wire on. Off: the mouse is a stick that moves the surfaces and jets, and that's all. T goes round: stick, point and fly, raw. */
  assist = true;
  /** Point and fly: the mouse moves a ring on the sky and she flies there. Off (the default): the mouse is the stick, as in space. */
  pointing = false;
  /** The clock the sea is drawn with (EarthFrame.time), so she floats on the waves you see. Runs on its own if nobody sets it. */
  time = 0;
  /** How far below the model's sole each foot has to reach to stand on the ground (m): for the gear model's `reach`. */
  get legReach(): readonly number[] {
    return this.contacts.reach;
  }

  /** Speed she keeps when no key asks for another (m/s), and whether it was reached on the afterburner. Raw mode: the thrust lever, 0..1. */
  private set = 0;
  private hot = false;
  private lever = 0;
  /** W or Shift was down last frame. */
  private pushing = false;
  private pulling = 0;
  private stopping = false;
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
  private lookout: Guard;
  private arrival = new Arrival();
  private level: number | null = null;
  private side = 0;
  /** Load factor she could pull right now (g). */
  private able = 1;
  /** Turning now, sideways and up (rad/s), and for how long that carries on after the stick is centred (s). */
  private bend = { across: 0, up: 0, lead: 0.3 };
  /** The stick was off centre last frame. */
  private steering = { x: false, y: false };
  /** The gear was put down by the computer, or she took off with it: it may come up by itself. */
  private gearOurs = false;
  private gearWas = false;
  private boxes: SolidBox[] = [];
  private spot = { x: 0, y: 0, z: 0, ok: true };
  private entry = false;
  private entryBrake = false;
  private carrying = false;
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
    private solids: Solids,
    private feet: Vector3[],
    private events: AirEvents,
  ) {
    this.contacts = new Contacts(ground, solids, feet);
    this.pilot = new Pilot(ground);
    this.lookout = new Guard(solids, ground.height);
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
    this.forward(this.fwd);
    if (Math.hypot(velocity.x, velocity.z) > 5) this.aim.set(bearing(velocity.x, velocity.z), Math.asin(clamp(velocity.y / v, -1, 1)));
    else this.aim.set(bearing(this.fwd.x, this.fwd.z), 0);
    this.aim.idle = 9;
    this.aim.cuts++;
    this.lookout.reset();
    this.arrival.begin();
    this.carrying = false;
    this.level = null;
    this.gearOurs = false;
    this.gearWas = this.gearDown;
    atmosphere(position.y, this.air);
    this.entry = this.entryBrake = position.y > 12000 && v / this.air.sound > 1.8;
    this.wasFast = v > this.air.sound;
    this.assist = true;
    this.lever = this.main = this.hover = this.airbrake = this.pulling = this.side = 0;
    this.pushing = this.stopping = this.hot = this.steering.x = this.steering.y = false;
    this.bend.across = this.bend.up = 0;
    this.set = this.entry ? CRUISE : v < NUDGE ? 0 : v;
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
    this.tele.surface = this.under;
    // The hover jets are already lit if that's what is holding her up.
    this.hover = this.tele.agl > 0.25 ? WEIGHT * (1 - smooth(45, 90, v * Math.sqrt(this.air.density / 1.225))) : 0;
  }

  /** Carried along a drawn path (the flight between the cities): the instruments, the sound and the fire follow, the physics rests. */
  carry(position: Vector3, quaternion: Quaternion, velocity: Vector3, dt: number, thrust: number, heat: number) {
    const t = this.tele;
    this.position.copy(position);
    this.quaternion.copy(quaternion);
    this.velocity.copy(velocity);
    this.angular.set(0, 0, 0);
    this.fwdInput = this.strafeInput = this.liftInput = 0;
    this.look();
    const ease = 1 - Math.exp(-3 * dt);
    t.gear = Math.max(0, t.gear - dt / 3.2);
    t.hover = Math.max(0, t.hover - dt * 0.8);
    t.heat += (heat - t.heat) * ease;
    t.skin += (Math.max(this.air.temperature, 1750 * heat) - t.skin) * (1 - Math.exp(-0.6 * dt));
    t.landed = t.afloat = false;
    t.g = 1;
    t.aoa = t.slip = t.stall = t.dodge = t.airbrake = 0;
    t.aim = t.touch = null;
    t.surface = this.under;
    this.throttle += (0.12 + 0.88 * thrust - this.throttle) * ease;
    t.throttle = t.thrust = this.throttle;
    this.boosting = thrust > 0.3;
    if (this.wasFast ? t.mach < 0.98 : t.mach > 1.01) {
      this.wasFast = !this.wasFast;
      this.events.boom();
    }
  }

  /** From being carried back to flying, with nothing to see: no jump of the camera. */
  handOver() {
    const cuts = this.aim.cuts, heat = this.tele.heat, skin = this.tele.skin, fast = this.wasFast, throttle = this.throttle;
    this.enter(this.t1.copy(this.position), this.dq.copy(this.quaternion), this.t2.copy(this.velocity));
    this.aim.cuts = this.view.cuts = cuts;
    this.tele.heat = heat;
    this.tele.skin = skin;
    this.wasFast = fast;
    this.throttle = throttle;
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
      const raw = this.assist && this.pointing;
      this.pointing = this.assist && !this.pointing;
      this.assist = !raw;
      this.steering.x = this.steering.y = false;
      if (this.assist) this.aim.set(this.course(), clamp(this.tele.flightPath, -30, 30) / DEG), (this.set = this.tele.airspeed), (this.level = null);
      else this.lever = clamp(this.main / DRY, 0, 1);
      if (raw) this.events.toast("Raw controls", "No computer, W and S are the throttle: she can stall · T for normal flying");
      else if (this.pointing) this.events.toast("Point and fly", "The view follows the mouse, she flies there · T for raw controls");
      else this.events.toast("Direct control", "The mouse is the stick, the view stays with the ship");
    }
    const gear = this.gearDown || (this.autopilot === "approach" && this.pilot.phase !== "transit") ? 1 : 0;
    this.tele.gear += clamp(gear - this.tele.gear, -dt / 3.2, dt / 3.2);
    this.look();
    this.hands_(dt, input);
    this.integrate(dt);
  }

  /** Start away from the ship with its suspension already at rest. Use
   * the usual contact solver, without sending walking keys to the jets. */
  settleOnPad() {
    clearCommand(this.cmd);
    this.fwdInput = this.strafeInput = this.liftInput = 0;
    for (let n = 0; n < 90 && !this.asleep && !this.crashed; n++) this.integrate(1 / 60);
  }

  private integrate(dt: number) {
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
    this.state.mach = t.mach;
    this.state.agl = t.agl;
    this.state.below = below;
    const ring = this.pointing && this.assist;
    this.view.yaw = ring ? this.aim.yaw : this.state.heading;
    this.view.pitch = ring ? this.aim.pitch : t.pitch / DEG;
    this.view.cuts = this.aim.cuts;
  }

  /** Bearing she is going, or pointing when that means nothing. */
  private course() {
    const v = this.velocity;
    return Math.hypot(v.x, v.z) > 12 ? bearing(v.x, v.z) : this.state.heading;
  }

  private hands_(dt: number, input: Input) {
    const c = this.cmd, t = this.tele, V = t.airspeed, aim = this.aim;
    clearCommand(c);
    // From here on a gamepad's buttons count as the keys they stand for.
    input.usePad();
    const key = (...k: string[]) => (input.down(...k) ? 1 : 0);
    const w = key("KeyW"), s = key("KeyS"), up = key("Space", "KeyR"), dn = key("KeyC", "KeyF", "ControlLeft"), stop = key("KeyB");
    const shift = key("ShiftLeft", "ShiftRight"), side = key("KeyD") - key("KeyA");
    c.roll = key("KeyQ") - key("KeyE");
    c.burner = !!shift;
    c.brake = !!(s || stop);
    this.fwdInput = w - Math.max(s, stop);
    this.strafeInput = side;
    this.liftInput = up - dn;
    if (this.assist || this.autopilot !== "off") this.fly(dt, input, side);
    else {
      // ---- raw: the mouse is a stick that springs back, W and S a thrust lever.
      const dz = (a: number) => (Math.abs(a) < 0.05 ? 0 : (a - Math.sign(a) * 0.05) / 0.95);
      c.pull = clamp(-dz(input.stick.y) + key("ArrowUp") - key("ArrowDown"), -1, 1);
      c.turn = clamp(dz(input.stick.x) + key("ArrowRight") - key("ArrowLeft"), -1, 1);
      c.rudder = side;
      this.lever = clamp(this.lever + dt * ((w || shift ? 0.35 : 0) - (s || stop ? 0.5 : 0)), 0, 1);
      aim.set(this.course(), t.flightPath / DEG);
      this.entry = this.entryBrake = false;
    }

    if (this.autopilot !== this.flying) {
      this.flying = this.autopilot;
      if (this.autopilot === "off") (this.set = V < NUDGE ? 0 : V), (this.level = null), aim.set(this.course(), clamp(t.flightPath, -20, 20) / DEG);
      else this.pilot.begin(this.autopilot === "approach" ? this.pickSite() : this.pilot.home);
      this.entry = this.entryBrake = this.stopping = false;
      this.lookout.reset();
    }
    if (this.autopilot !== "off" && !this.crashed) {
      clearCommand(c);
      if (this.autopilot === "approach") this.pilot.approach(this.state, c, dt);
      else this.pilot.hold(this.state, c);
      if (this.departing) c.climb = 24;
      this.fwdInput = this.strafeInput = this.liftInput = 0;
      aim.carry(c.course ?? this.state.heading, V > 20 ? Math.asin(clamp(c.climb / V, -0.6, 0.6)) : -0.12, dt);
      this.set = c.speed;
      if (t.landed && this.pilot.phase === "descent") {
        this.autopilot = this.flying = "off";
        this.set = 0;
        aim.set(this.state.heading, 0);
      }
    }
    this.gearCare(up, dt);

    // ---- on the ground: what counts as wanting to leave it
    this.liftKey = up ? this.liftKey + dt : 0;
    const pulled = this.assist ? (this.pointing ? aim.pitch > 0.06 : c.pull > 0.15) && V > 72 && !!(w || shift) : c.pull > 0.15 && V > 50;
    const wantsUp = this.liftKey > (t.landed ? 0.35 : 0) || pulled || (this.autopilot !== "off" && c.climb > 1);
    if (wantsUp) this.lifting = true;
    else if (!this.down || dn) this.lifting = false;
    if (this.asleep && (this.lifting || w || shift || this.lever > 0)) this.asleep = false;
    if (this.crashed) clearCommand(c);
  }

  /** The mouse moves the ring. A and D sweep it round just as fast as a steep turn follows it. */
  private point(dt: number, input: Input, turn: number) {
    const aim = this.aim, V = this.tele.airspeed, x0 = aim.yaw, y0 = aim.pitch;
    const moved = aim.hand(dt, input, !input.freeLook);
    if (moved && this.lookout.insist(wrap(aim.yaw - x0), aim.pitch - y0)) this.events.toast("Guard off", "Your aim, your way · back in 4 s");
    if (turn && !this.down) {
      const rate = Math.min(0.5, (G * 1.7) / Math.max(V, 20));
      if (wrap(aim.yaw - this.course()) * Math.sign(turn) < rate * 2.4 + 0.1) aim.set(aim.yaw + turn * rate * 1.25 * dt, aim.pitch);
      aim.idle = 0;
    }
  }

  /**
   * The mouse is the stick, as in space: how far it is over is how fast she
   * turns, centred she holds what she has. The laws in `step` follow a
   * direction, so she is given the one that far ahead of her that makes them
   * turn her at just that rate; stall limits, guard and flare stay as they are.
   * Returns the climb asked for on the jets (m/s), where there is no path to bend.
   */
  private stick(dt: number, input: Input, turn: number): number {
    const c = this.cmd, aim = this.aim, v = this.velocity, V = this.tele.airspeed, bend = this.bend, was = this.steering;
    // Finer near the middle, all of it at the rim.
    const shape = (a: number) => {
      const s = clamp(Math.abs(a) < 0.05 ? 0 : (a - Math.sign(a) * 0.05) / 0.95, -1, 1);
      return s * (0.8 + 0.2 * Math.abs(s));
    };
    const key = (k: string) => (input.down(k) ? 1 : 0);
    // A shorter mouse drag commands a useful turn. Keep the fine centre and full-stick authority.
    const mouse = (a: number) => a * (1 + 0.35 * smooth(0.10, 0.40, Math.abs(a)) * (1 - Math.min(1, Math.abs(a))));
    const x = clamp(shape(mouse(input.stick.x) + input.pad.x) + key("ArrowRight") - key("ArrowLeft") + turn, -1, 1);
    const y = clamp(-shape(mouse(input.stick.y) + input.pad.y) + key("ArrowUp") - key("ArrowDown"), -1, 1);
    const slow = 1 - smooth(18, 40, V), pull = STICK_G * this.able, close = CLOSE * Math.min(1, 330 / Math.max(V, 1));
    c.pull = y;
    aim.idle = x || y ? 0 : aim.idle + dt;
    // Only the stick right at the rim, for two or three seconds, overrules the guard: a hard turn near towers isn't a wish to hit one.
    if ((x || y) && this.lookout.insist(x * 0.68 * dt, y * 0.68 * dt)) this.events.toast("Guard off", "Your stick, your way · back in 4 s");

    // `ahead` of her is the lead that makes the rate the stick wants. While she is still rolling into it the turn she owes adds
    // up, as far ahead as a full stick would be (`most`): a flick then turns her as far as it says, however heavy she is.
    const owed = (was: number, ahead: number, most: number, step: number) => (step > 0 ? Math.max(ahead, Math.min(was + step, most)) : Math.min(ahead, Math.max(was + step, -most)));
    let yaw = aim.yaw, pitch = aim.pitch;
    if (x || was.x) {
      // On the wings from the way she goes, on the jets from the way she faces. Let go: where she'd come to rest by herself.
      const nose = this.state.heading, course = V > 12 ? bearing(v.x, v.z) : nose, spin = -this.angular.y;
      const full = Math.min(SWING, (G * Math.max(0.6, pull)) / Math.max(V, 20)), swing = x * SWING, lead = 1 / close + bend.lead;
      const far = course + (x ? owed(wrap(aim.yaw - course), x * full * lead, full * lead, x * full * dt) : bend.across * bend.lead);
      const near = nose + (x ? Math.sign(swing) * Math.max(Math.abs(swing) / 1.5, (swing * swing) / 0.6) : (Math.sign(spin) * spin * spin) / 0.6);
      yaw = far + wrap(near - far) * slow;
    }
    if (this.down) pitch = 0;
    else if (y || was.y) {
      const gamma = V > 1 ? Math.asin(clamp(v.y / V, -1, 1)) : 0;
      const full = (G * (y > 0 ? clamp(pull - 1, 0.6, 4) : 1.7)) / Math.max(V, 30), lead = 1 / close + 0.35;
      pitch = clamp(gamma + (y ? owed(aim.pitch - gamma, y * full * lead, full * lead, y * full * dt) : bend.up * 0.35), -STEEP, STEEP);
      // Let go within a few degrees of level is level.
      if (!y && Math.abs(pitch) < 0.045) pitch = 0;
    }
    // On the jets there is no path to keep: speeding up again starts out level.
    aim.set(yaw, pitch * Math.exp(-3 * slow * dt));
    was.x = x !== 0;
    was.y = y !== 0;
    return y * slow * 9;
  }

  /**
   * The hand (stick or ring) says which way, the keys the speed and the height,
   * and this turns them into a bearing, a vertical speed and a speed for the
   * laws in `step`, bent where that would end in the ground or a tower.
   */
  private fly(dt: number, input: Input, side: number) {
    const c = this.cmd, t = this.tele, v = this.velocity, V = t.airspeed, aim = this.aim;
    const up = this.liftInput > 0, dn = this.liftInput < 0;
    // ---- A and D: slide sideways in the hover, turn at speed.
    const wing = smooth(22, 42, V);
    c.rudder = side * (1 - wing);
    let rise = 0;
    if (this.pointing) this.point(dt, input, side * wing);
    else {
      // Assisted flight: hold Q/E to fly a coordinated 42° bank. The required yaw rate is g tan(bank)/V.
      // Actual turning comes from the tilted lift vector; thin air and low-speed hover retain roll jets.
      const wingborne = smooth(52,85,V * Math.sqrt(t.density/1.225));
      const bankTurn = -c.roll * wingborne * Math.tan(42/DEG) / Math.max(.6,STICK_G*this.able);
      if (wingborne > .01) c.roll = 0;
      rise = this.stick(dt, input, side * wing + bankTurn);
    }

    // ---- speed: hold a key to change it, let go to keep it.
    const push = this.fwdInput > 0 || c.burner, slowing = input.down("KeyS"), stop = input.down("KeyB");
    const ahead = V > 40 ? V : v.x * Math.sin(this.state.heading) - v.z * Math.cos(this.state.heading);
    this.pulling = slowing && !push ? this.pulling + (ahead < 0.6 ? dt : 0) : 0;
    if (push) {
      c.speed = 4000;
      this.set = Math.max(ahead, 0);
      this.hot = c.burner && V > 200;
      this.entryBrake = this.stopping = false;
    } else if (this.pushing) this.set = ahead < NUDGE ? 0 : ahead + Math.min(2, V * 0.02);
    this.pushing = push;
    if (stop) (this.stopping = true), (this.set = 0), (this.entryBrake = false);
    if (slowing && !push) {
      // Right back and still held, in the hover: she backs away at 4 m/s.
      this.set = ahead < NUDGE ? 0 : ahead;
      this.stopping = false;
      c.speed = this.pulling > 0.5 && !this.down && !t.afloat && V < 8 ? -4 : 0;
      c.slow = 12;
    } else if (!push) {
      c.speed = this.set;
      c.slow = this.stopping ? 16 : 5;
      if (this.stopping) c.brake = V > 1 || stop;
      if (this.stopping && V < 1) this.stopping = false;
    }

    // ---- entry: until a hand takes the ring, the computer carries it down the line to the city
    if (t.mach < 1.05 && this.entryBrake) this.entryBrake = false;
    let course = aim.yaw, path = this.stopping && aim.idle > 0.5 ? 0 : aim.pitch;
    if (this.entry) {
      const a = this.arrival, done = a.update(this.state);
      // Near the line is near enough to be given it back: generously while she is still too high and too fast, never out of a dive.
      const over = aim.pitch - a.path, near = Math.abs(wrap(a.course - aim.yaw)) < (this.entryBrake ? 0.36 : 0.2) && over > -0.25 && over < (this.entryBrake ? 0.6 : 0.25);
      // A hand takes the ring; let go near the line for 4 s and the computer has it again.
      const mine = aim.idle < 4 || !(near || this.carrying) || up || dn || stop;
      this.carrying = !mine;
      if (this.entryBrake) {
        c.speed = CRUISE;
        c.slow = a.slow;
        // Diving on purpose closes the airbrake: that's how you come in too steep, and too hot.
        if (path < a.path - 0.3) c.speed = 3000;
      }
      if (!mine) {
        aim.carry(a.course, a.path, dt, 0.9);
        (course = aim.yaw), (path = aim.pitch);
        if (!push && !slowing) this.set = a.speed;
        if (!push && !slowing && !this.entryBrake) c.speed = a.speed;
        if (done) {
          this.entry = false;
          this.autopilot = "approach";
          this.events.toast("Turning right for Idlewild", "The autopilot has it · move the mouse to take over");
        }
      } else if (t.mach < 0.8 || t.mach > 1 && this.position.y > 31000) this.entry = false;
    }

    // ---- the edge of the world: a wide, gentle turn home
    const r = Math.hypot(this.position.x, this.position.z), home = bearing(-this.position.x, -this.position.z);
    const homeErr = Math.abs(wrap(home - bearing(v.x, v.z)));
    if (r > EDGE && homeErr > 0.5 && !this.turningBack) {
      this.turningBack = true;
      this.events.toast("Turning back", "Nothing but ocean out here. New York is behind you");
    }
    if (this.turningBack && (r < EDGE - 12000 || (r < EDGE + 40000 && homeErr < 0.2))) this.turningBack = false;
    if (this.turningBack) {
      aim.carry(home, clamp(aim.pitch, -0.2, 0.2), dt, 2);
      course = home;
      c.bank = 0.75;
      c.speed = 260;
      c.slow = 25;
      c.burner = false;
    }

    // ---- too slow to climb that steeply on the wings: keep the speed she needs instead
    path = Math.min(path, 0.35 + 1.1 * smooth(60, 130, V * Math.sqrt(t.density / 1.225)));

    // ---- towers and bridges
    if (!this.down && !this.turningBack) {
      this.lookout.update(dt, this.position, v, course, path, t.bank / DEG, Math.acos(clamp(1.05 / Math.max(this.able, 1.1), 0, 1)), Math.min(0.4, (G / Math.max(V, 20)) * clamp(0.7 * (this.able - 1), 0.2, 2)), this.state.below);
      const moving = smooth(8, 20, V);
      course += this.lookout.yaw * moving;
      const over = this.lookout.pitch * moving;
      path += (Math.max(path, LEVEL_OFF) - path) * Math.min(1, over / 0.05) + over;
      if (this.lookout.limit < c.speed) (c.speed = Math.max(this.lookout.limit, 0)), (c.slow = 14), (c.brake = true);
      // In the hover nothing turns fast enough to matter: stop short of the wall. Holding W creeps on.
      if (V < 45) {
        const room = this.lookout.ahead(this.position, v, this.state.below, 160), most = room >= 160 ? Infinity : Math.sqrt(2 * 1.6 * Math.max(0, room - 5)) + (this.fwdInput > 0 ? 2 : 0);
        if (most < Math.abs(c.speed)) (c.speed = Math.sign(c.speed) * most), (c.slow = 10);
        if (room < 60 && most < 9) c.rudder *= Math.max(0.15, most / 9);
      }
    } else this.lookout.reset();

    // ---- height
    let climb = V * Math.sin(path);
    if (Math.abs(path) < LEVEL && !up && !dn && !rise) {
      if (this.level === null && Math.abs(v.y) < 3 + V * 0.01) this.level = this.position.y + v.y * 0.6;
      climb = this.level === null ? 0 : clamp((this.level - this.position.y) * 0.5, -4 - V * 0.02, 4 + V * 0.02);
    } else this.level = null;
    const brisk = smooth(40, 70, V);
    climb += rise;
    if (up) climb = Math.max(0, climb) + Math.min(40, 10 + 0.12 * V);
    // Down on the jets: the lower, the slower, 0.8 m/s at the ground, whatever is under her.
    if (dn) climb = -clamp(0.14 * t.agl + 0.5, 0.8, 14 + 0.1 * V) + brisk * Math.min(0, climb);
    if (!this.down) climb = Math.max(climb, dn ? (V > 60 && t.gear < 0.5 ? (7 - t.agl) * 0.8 : -99) : this.floor(V));
    if (this.entryBrake) climb = clamp(climb, v.y - 160, v.y + 160);
    c.course = course;
    c.climb = climb;
  }

  /**
   * She looks after herself near the ground: the fastest she may sink (m/s,
   * negative) from here. Gear up, she rounds out 15 to 40 m above whatever the
   * terrain does in the next nine seconds; gear down, it's a flare that meets
   * the runway at about 1.5 m/s. Holding C goes lower all the same.
   */
  private floor(V: number) {
    const t = this.tele, p = this.position, v = this.velocity;
    if (t.gear > 0.5) return -(0.2 * Math.max(0, t.agl) + 1 + 0.03 * Math.max(0, t.agl - 60));
    const least = 12 + 0.11 * V, a = 15;
    // Sink v needs v·τ + v²/2a to stop, with τ ≈ 1 s to get the g on.
    const stop = (h: number) => (h > 0 ? a - Math.sqrt(a * a + 2 * a * h) : Math.min(-h / 1.5, 3 + V * 0.4));
    let need = stop(t.agl - least);
    if (V > 40 && t.agl < 3500)
      for (const s of AHEAD) {
        const top = this.ground.at(p.x + v.x * s, p.z + v.z * s, -1e7, this.hit).y;
        if (top !== top) continue;
        // By then she could have pulled up this much harder: a hill ahead only counts once it takes a real climb.
        const late = Math.max(0, s - 1.5), gain = Math.min(4 * late * late, 0.3 * V * late);
        need = Math.max(need, (top + least - (p.y - this.state.below) - gain) / s);
      }
    return Math.min(need, V * 0.5 + 3);
  }

  /** The gear looks after itself when she is slow and low, and says so; it comes up again once she is on her way. */
  private gearCare(up: number, dt: number) {
    const t = this.tele;
    if (this.gearDown !== this.gearWas) {
      // Somebody pulled the handle: theirs until the next landing.
      this.gearWas = this.gearDown;
      this.gearOurs = false;
      this.gearRest = 20;
    }
    this.gearRest = Math.max(0, this.gearRest - dt);
    if (this.down) this.gearOurs = true;
    const landing = this.autopilot === "approach" && t.agl < 160 && t.airspeed < 80;
    if (!this.gearDown && !this.down && !up && t.surface !== "water" && (landing || (this.assist && t.agl < 60 && t.airspeed < 28 && this.set < 30 && !this.pushing && this.gearRest === 0))) this.setGear(true);
    else if (this.gearDown && this.gearOurs && this.autopilot === "off" && t.agl > 40 && t.airspeed > 95) this.setGear(false);
  }
  private gearRest = 0;

  private setGear(down: boolean) {
    if (!this.events.gear) return;
    this.gearDown = this.gearWas = down;
    this.gearOurs = true;
    this.events.gear(down);
    this.events.toast(down ? "Gear down" : "Gear up", down ? "Slow and low: ready to land" : "");
  }

  /** P: land. Hovering low over a clear spot she takes that; from anywhere else, the pad at Idlewild. Returns what to tell the pilot. */
  land(): string {
    const here = this.pickSite() !== this.pilot.home;
    this.autopilot = "approach";
    return here ? "Setting down right here" : this.pilot.home === PAD ? "Flying to Idlewild Field" : "Flying to Dubai International";
  }

  private pickSite(): Site {
    const p = this.position, t = this.tele;
    const home = this.pilot.home;
    if (t.airspeed > 30 || t.agl > 130 || Math.hypot(p.x - home.x, p.z - home.z) < 250) return home;
    // Under her, or the nearest clear spot within 60 m.
    for (let r = 0; r <= 60; r += 12)
      for (let i = 0; i < (r ? 10 : 1); i++) {
        const a = (i / 10) * 6.283, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        if (this.flat(x, z)) return { x, z, y: this.hit.y };
      }
    return home;
  }

  /** Is there room to stand at (x, z)? Leaves the height of the spot in `hit.y`. */
  private flat(x: number, z: number): boolean {
    const y = this.position.y - this.state.below, h = this.state.heading, sin = Math.sin(h), cos = Math.cos(h);
    let lo = Infinity, hi = -Infinity;
    for (const f of this.feet) {
      const g = this.ground.at(x + f.x * cos - f.z * sin, z + f.x * sin + f.z * cos, y, this.hit);
      if (g.kind === "water" || g.y !== g.y) return false;
      lo = Math.min(lo, g.y);
      hi = Math.max(hi, g.y);
    }
    if (hi - lo > 2.4) return false;
    const n = this.solids.query(x, z, 27, this.boxes) || 0;
    for (let i = 0; i < n; i++) {
      const b = this.boxes[i];
      if (b.y1 < hi + 3 || b.y0 > y + 12) continue;
      const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = x - b.x, dz = z - b.z;
      if (Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.hx), Math.max(0, Math.abs(dx * s + dz * c) - b.hz)) < 24) return false;
    }
    this.hit.y = (lo + hi) / 2;
    return true;
  }

  /** Camera: how much of the way from `from` to `to` is clear of buildings, 0..1. */
  sight(from: Vector3, to: Vector3, margin = 3): number {
    const half = Math.hypot(to.x - from.x, to.z - from.z) / 2;
    const n = this.solids.query((from.x + to.x) / 2, (from.z + to.z) / 2, half + margin, this.boxes) || 0;
    let clear = 1;
    for (let i = 0; i < n; i++) {
      const at = boxFraction(from, to, this.boxes[i], margin);
      // Starting inside (she is brushing the wall) doesn't count: only what stands between.
      if (at > 0 && at < clear) clear = at;
    }
    return clear;
  }

  // ------------------------------------------------------------------ one slice of physics

  private step(h: number) {
    const mass = HULL.mass + this.cargoKg, weight = mass * G, inertia = this.momentOfInertia;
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
    force.y -= weight;
    const grounded = this.down && !this.lifting;
    const equivalent = V * Math.sqrt(air.density / 1.225);
    /** 1: hanging on the jets, 0: on the wings. By true speed for the control law, by air pressure for the weight. */
    const slow = 1 - smooth(18, 40, V);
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
    } else {
      // ---- along: speed wanted, or thrust from the lever
      const back = this.vh.set(v.x, 0, v.z);
      const wanted = this.want.set(0, 0, 0);
      if (c.drift) wanted.copy(c.velocity);
      else {
        this.t1.set(this.fwd.x, 0, this.fwd.z);
        if (this.t1.lengthSq() < 0.01) this.t1.copy(this.up).setY(0).multiplyScalar(-Math.sign(this.fwd.y));
        this.t1.normalize();
        wanted.copy(this.t1).multiplyScalar(c.speed);
        // Right of the nose, level: a sidestep of up to 9 m/s.
        wanted.x += -this.t1.z * c.rudder * 9;
        wanted.z += this.t1.x * c.rudder * 9;
      }
      const maxA = c.slow > 10 ? 6 : 4.5;
      const push = wanted.sub(back).multiplyScalar(0.9).clampLength(0, maxA);

      // ---- the turn: how hard to bend the path sideways and up (m/s²) to bring it onto the aim
      const gamma = Math.asin(clamp(v.y / Math.max(V, 1), -1, 1));
      const cosG = Math.max(0.05, Math.cos(gamma));
      const phi = Math.atan2(-this.right.y, this.up.y);
      const vh = Math.max(Math.hypot(v.x, v.z), 8), chi = V > 12 ? bearing(v.x, v.z) : this.state.heading;
      const nose = Math.abs(this.fwd.y) < 0.995 ? bearing(this.fwd.x, this.fwd.z) : this.state.heading;
      const roll = authZ / inertia.z;
      // Fast, a degree is a lot of metres a second: close more slowly, or a hair's breadth would mean a 60° bank.
      const close = CLOSE * Math.min(1, 330 / V);
      let across = 0;
      if (c.course !== null) {
        let e = wrap(c.course - chi);
        // Dead astern either way round will do, but not both by turns.
        if (Math.abs(e) > 2.7 && this.side) e = this.side * (e * this.side > 0 ? Math.abs(e) : 2 * Math.PI - Math.abs(e));
        else this.side = Math.sign(e);
        // From the lift alone: side force comes and goes with every breath of slip, and following it makes her wag.
        const now = (((aero.dot(this.up) + this.hover) / mass) * (this.up.x * Math.cos(chi) + this.up.z * Math.sin(chi))) / vh;
        // Half of what the turn would still do while she rolls level, plus the lag of the controls.
        const lead = 0.3 + 0.5 * Math.max(Math.abs(phi) / 1.6, 2 * Math.sqrt(Math.abs(phi) / (roll * 0.6)));
        across = vh * close * (e - now * lead);
        this.bend.across = now;
        this.bend.lead = lead;
      }
      const gammaNow = (this.accel.y * cosG - (this.accel.x * Math.sin(chi) - this.accel.z * Math.cos(chi)) * Math.sin(gamma)) / Math.max(V, 20);
      this.bend.up = clamp(gammaNow, -0.5, 0.5);
      const rise = Math.max(V, 20) * close * (Math.asin(clamp(c.climb / Math.max(V, 1), -0.985, 0.985)) - gamma - clamp(gammaNow, -0.5, 0.5) * 0.35);

      // ---- what she can carry here: wings to the edge of the stall, plus the hover jets where they reach
      const top = ALPHA_MAX + 0.14 * smooth(1, 2.5, mach);
      const perRad = qS * co.slope + this.main;
      const carry = 1 - smooth(85, 115, equivalent);
      const able = Math.min(G_MAX, (0.93 * (qS * co.slope * (top - co.zero) + this.main * top + HOVER * carry)) / weight);
      // Both bends at once within that, with her weight taken first.
      let ay = clamp(rise / G, G_MIN - cosG, G_MAX), ax = across / G;
      ax = clamp(ax, -9, 9);
      const A = ax * ax + ay * ay, B = cosG * ay, C = cosG * cosG - able * able;
      if (A > 1e-9 && A + 2 * B + C > 0) {
        const k = clamp((-B + Math.sqrt(Math.max(0, B * B - A * C))) / A, 0, 1);
        (ax *= k), (ay *= k);
      }
      this.able = able;
      // Turning and diving at once: a push would turn a banked ship the wrong way. So, as long as there is a turn to
      // make, she rolls just past a right angle and pulls through both (or, on an autopilot's gentler bank, eases off
      // to 0.35 g and lets her weight take her down). Straight ahead she may push.
      const turning = smooth(0.1, 0.8, Math.abs(ax)), diving = c.bank < STEEP_BANK ? 0 : turning * smooth(0.3, 1, -ay);
      const least = G_MIN + (Math.min(0.35, cosG) * (1 - diving) + Math.max(-0.15 * Math.abs(ax), -0.6) * diving - G_MIN) * turning;
      const liftUp = Math.max(cosG + ay, least), most = c.bank + 0.35 * diving;
      const bank = clamp(Math.atan2(ax, Math.max(0.65, liftUp) * (1 - diving) + liftUp * diving), -most, most) * (diving + (1 - diving) * smooth(-0.2, 0.4, liftUp));

      // ---- load factor: whatever puts that much of it upwards at the bank she has right now
      // How much of the lift points up, along the plane the path climbs in.
      const upright = V > 5 ? clamp(this.lift.y / cosG, -1, 1) : 1;
      let n = upright > 0.05 ? liftUp / Math.max(0.17, upright) : 0.4;
      n += (ax * Math.sin(phi) + liftUp * Math.cos(phi) - n) * diving;
      if (c.roll && upright < 0.35) n = 1;
      n = clamp(n, G_MIN, Math.max(1, able));
      const lift1 = n * G * (1 - slow) + slow * ((G + clamp(1.6 * (c.climb - v.y), -5, 5.2)) / Math.max(0.6, this.up.y));

      // Angle of attack that gives that lift (the inverse of aeroCoeffs' straight part, plus the engine's own lift).
      let aoa = perRad > 1 ? (lift1 * mass * (1 - share) + qS * co.slope * co.zero) / perRad : 0;
      aoa = clamp(aoa, ALPHA_MIN, top);

      // The jets make up what the wings don't: nothing above ~110 m/s of air, all of it at a standstill.
      const wing = aero.dot(this.up);
      hoverWant = clamp((lift1 * mass - wing) * carry, 0, HOVER);

      // ---- bank and yaw. In the hover the nose goes to the aim, no faster than it can stop again.
      let yawH = 0;
      if (c.course !== null) {
        const e = wrap(c.course - nose), a = Math.abs(e);
        yawH = Math.sign(e) * Math.min(1.5 * a, Math.sqrt(2 * 0.3 * a), 0.55);
      }

      // Flight: turn with the path (v × a / v²), and close the error in angle of attack, slip and bank.
      const V2 = Math.max(V * V, 900);
      const turn = this.t1.crossVectors(v, this.accel).multiplyScalar(1 / V2).clampLength(0, 1).applyQuaternion(this.inv);
      const rate = this.rate;
      rate.x = turn.x + clamp((aoa - alpha) * 2.6, -0.8, 0.8);
      rate.y = turn.y + clamp(-beta * 2.2, -0.6, 0.6);
      // Roll no faster than she can stop in time. Near vertical there is no "level": hold still.
      const rollErr = wrap(bank - phi), ra = Math.abs(rollErr);
      rate.z = turn.z - Math.sign(rollErr) * Math.min(2.6 * ra, Math.sqrt(2 * 0.55 * roll * ra), 1.7) * clamp(cosG * 2.5 - 0.25, 0, 1);
      if (c.roll) rate.z = c.roll * 1.8;
      // Roll about the way she flies, not about her own spine: nose high, that would swing her into a sideslip.
      rate.y += (w.z - turn.z) * Math.tan(clamp(alpha, -0.3, 0.45));

      // Hover: stand upright, leaning a little into every push so you can see it coming.
      if (slow > 0) {
        const lean = c.brake ? 0.6 : 0.4;
        const up = this.t2.set(push.x * lean, G, push.z * lean);
        const side = this.t1.set(-this.fwd.z, 0, this.fwd.x).normalize();
        up.addScaledVector(side, V * yawH * 0.8 + c.roll * -2.5);
        up.normalize().applyQuaternion(this.inv);
        this.rateH.set(clamp(up.z * 1.3, -0.35, 0.35), -yawH, clamp(-up.x * 1.4, -0.4, 0.4));
        rate.multiplyScalar(1 - slow).addScaledVector(this.rateH, slow);
      }

      if (grounded) {
        // Weight on the legs: they set the attitude. Lower the nose gently, damp the rest; the nose legs steer.
        rate.set(this.contacts.tail === this.contacts.nose ? 0 : this.contacts.tail ? -0.06 : 0.06, w.y * 0.6, w.z * 0.3);
        // The jets bow out over a second, handing the weight to the legs; on two legs they keep half of it until the
        // other two are down, or she would topple the rest of the way.
        if (this.legsAll() || this.contacts.legs === 0 || this.hover > 0.55 * weight) this.hover *= Math.exp(-h * 3);
        if (this.hover < 0.02 * weight) this.hover = 0;
        hoverWant = this.hover;
      }

      // Rates → torque, by inverting the rigid body and the air's own moments. She is heavy: gentle gains.
      const k = 4.2;
      torque.set(
        inertia.x * clamp((rate.x - w.x) * k, -1.8, 1.8) - this.moment.x,
        inertia.y * clamp((rate.y - w.y) * k, -1.0, 1.0) - this.moment.y,
        inertia.z * clamp((rate.z - w.z) * 6, -4, 4) - this.moment.z,
      );
      // Standing on two legs, the hover jets at the other end hold it up and let it down slowly (the load is
      // measured, so they answer it before it turns her).
      if (grounded && !this.legsAll()) torque.x -= this.contacts.torque.x;
      const pitchMost = grounded && !this.legsAll() ? authX + 0.5 * HOVER * 15 : authX;
      torque.x = clamp(torque.x + (inertia.z - inertia.y) * w.y * w.z, -pitchMost, pitchMost);
      torque.y = clamp(torque.y + (inertia.x - inertia.z) * w.z * w.x, -authY, authY);
      torque.z = clamp(torque.z + (inertia.y - inertia.x) * w.x * w.y, -authZ, authZ);
      if (grounded && this.legsAll()) torque.multiplyScalar(0.3);

      // ---- along the hull: engines push, brakes and the forward jets hold back
      const along = force.dot(this.fwd) + (this.airbrake * HULL.brakeDrag * qS);
      const fast = clamp((c.speed - V) * 0.55, -c.slow, 7);
      const level = push.dot(this.fwd);
      const need = mass * (fast * (1 - slow) + level * slow) - along;
      // Past Mach 0.86 only the afterburner got her there, so only it can keep her there.
      mainWant = clamp(need, 0, this.hot ? BURNER : DRY);
      if (need < 0) {
        brakeWant = clamp(-need / Math.max(1, HULL.brakeDrag * qS), 0, 1);
        sideZ = clamp(need + brakeWant * HULL.brakeDrag * qS, -SIDE, 0) * (1 - smooth(70, 120, V));
      }
      if (c.brake && c.speed < V) brakeWant = 1;
      // Sideways in the hover: cancel drift. (Weight leaning over the wing is counted in `force`.)
      if (slow > 0) sideX = clamp(mass * push.dot(this.right) - (force.dot(this.right)), -SIDE, SIDE) * slow;
      if (grounded) {
        sideX = 0;
        sideZ = 0;
        mainWant = clamp(mass * (c.speed - V * Math.sign(-vb.z || 1)) * 0.6, 0, 0.9 * DRY);
        brakeWant = Math.max(brakeWant, V > 25 && c.speed === 0 ? 1 : 0);
      }
      if (this.contacts.wet > 1 && !this.lifting) hoverWant = Math.min(hoverWant, this.hover);
    }
    if (c.burner && !this.crashed) mainWant = BURNER;

    // ---- actuators: engines take a third of a second, jets a tenth, the airbrake one second to travel
    this.main += (mainWant - this.main) * (1 - Math.exp(-h / 0.35));
    this.hover += (hoverWant - this.hover) * (1 - Math.exp(-h / 0.1));
    this.airbrake += clamp(brakeWant - this.airbrake, -h / 0.8, h / 0.8);
    force.addScaledVector(this.fwd, this.main + sideZ).addScaledVector(this.up, this.hover).addScaledVector(this.right, sideX);

    // What bends the path, before the ground has its say.
    this.a.copy(force).multiplyScalar(1 / mass);
    this.accel.lerp(this.a, 1 - Math.exp(-h / 0.05));

    // ---- ground, water, buildings
    const ct = this.contacts, wh = this.wheels;
    wh.gear = t.gear;
    // Idle on the ground is brakes: gently while rolling, hard with S or B, parked at walking pace.
    const raw = !this.assist && this.autopilot === "off", parked = raw ? this.lever === 0 : c.speed === 0;
    const idle = raw ? 0 : clamp((V - c.speed) * 0.12, 0, 0.45);
    wh.brake = this.lifting ? 0 : c.brake ? 1 : parked && V < 3 ? 1 : idle;
    // Taxiing, the nose legs follow the ring too; A and D turn them all the way.
    const steer = raw ? c.turn + c.rudder : c.rudder + (c.course === null ? 0 : wrap(c.course - this.state.heading) * 1.5);
    wh.steer = clamp(steer, -1, 1) * 0.6 * (1 - 0.9 * smooth(5, 60, V));
    ct.step(h, this, wh, this.time);
    force.add(ct.force);
    torque.add(ct.torque);
    this.judge(h, V);

    // ---- integrate: velocity first, then position (semi-implicit: springs don't gain energy)
    const felt = this.t1.copy(force);
    felt.y += weight;
    // Signed by the seat: negative only when she's really hanging in the straps.
    const feltG = ((felt.dot(this.up) < -0.3 * felt.length() ? -1 : 1) * felt.length()) / weight;
    this.felt += (feltG - this.felt) * (1 - Math.exp(-h / 0.12));
    v.addScaledVector(force, h / mass);
    this.position.addScaledVector(v, h);
    torque.add(this.moment);
    // Euler's equation: ω̇ = I⁻¹(τ − ω × Iω).
    const gx = (inertia.z - inertia.y) * w.y * w.z, gy = (inertia.x - inertia.z) * w.z * w.x, gz = (inertia.y - inertia.x) * w.x * w.y;
    w.x += ((torque.x - gx) / inertia.x) * h;
    w.y += ((torque.y - gy) / inertia.y) * h;
    w.z += ((torque.z - gz) / inertia.z) * h;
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
          if (!this.lifting && this.fwdInput <= 0) this.lever = this.set = 0;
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
    const still = v < 0.12 && this.angular.length() < 0.012 && this.down && ct.wet === 0 && !this.lifting && !this.cmd.burner && this.lever === 0 && this.set === 0 && this.fwdInput <= 0;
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
    t.hover = clamp(this.hover / ((HULL.mass + this.cargoKg)*G), 0, 1);
    t.throttle = clamp(this.main / DRY, 0, 1);
    t.set = this.assist || this.autopilot !== "off" ? this.set : -1;
    t.aim = this.pointing && t.set >= 0 ? this.aim : null;
    t.dodge = this.lookout.active && this.autopilot === "off" ? Math.sign(this.lookout.yaw) || 1 : 0;
    this.touchSpot();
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
      : this.entry ? (t.mach > 0.9 ? "Entry" : "Arrival")
      : this.lookout.active ? "Avoiding"
      : t.airspeed < 40 ? "Hover"
      : "Flight";
  }

  /** Slow and low: where the feet would meet the ground if she sank from here, and whether they could stand there. */
  private touchSpot() {
    const t = this.tele, p = this.position, v = this.velocity, s = this.spot;
    if (t.landed || t.afloat || this.down || t.agl > 220 || t.airspeed > 45) return void (t.touch = null);
    const k = Math.min(1.5, t.agl / 12);
    const x = p.x + v.x * k, z = p.z + v.z * k;
    s.ok = this.flat(x, z);
    if (!s.ok) this.ground.at(x, z, p.y - this.state.below, this.hit);
    (s.x = x), (s.z = z), (s.y = Number.isFinite(this.hit.y) ? this.hit.y : 0);
    t.touch = s;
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
