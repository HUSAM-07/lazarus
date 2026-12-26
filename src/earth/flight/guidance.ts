import { Vector3 } from "three";
import { Ground } from "../ground";
import { FIELD } from "../layout";
import { clamp, smooth } from "./air";
import { bridgeAt, type Span } from "./bridges";

/**
 * What the flight computer is asked to do, by the pilot's hands or by an
 * autopilot: both go through the same laws, engines and air (airFlight.ts).
 */
export interface Command {
  /** Bearing to bring the flight path (in the hover, the nose) onto (rad), or null: hold this heading. */
  course: number | null;
  /** Vertical speed wanted (m/s). */
  climb: number;
  /** Steepest bank for it (rad). */
  bank: number;
  /** Rolling keys, left +. */
  roll: number;
  /** Sidestep, right +. */
  rudder: number;
  /** Speed wanted (m/s), and how hard it may slow down to it (m/s²). */
  speed: number;
  slow: number;
  /** Ground velocity wanted in the hover (world), when `drift` is set; else along the nose at `speed`. */
  drift: boolean;
  velocity: Vector3;
  burner: boolean;
  /** Wheel brakes and airbrake asked for by hand. */
  brake: boolean;
  /** Raw mode only: the stick, −1..1 pull (+) or push, and bank (right +). */
  pull: number;
  turn: number;
}

export const STEEP_BANK = 1.36;
export const blankCommand = (): Command => ({
  course: null, climb: 0, bank: STEEP_BANK, roll: 0, rudder: 0, speed: 0, slow: 9, drift: false, velocity: new Vector3(), burner: false, brake: false, pull: 0, turn: 0,
});

export function clearCommand(c: Command) {
  c.course = null;
  c.climb = c.roll = c.rudder = c.speed = c.pull = c.turn = 0;
  c.bank = STEEP_BANK;
  c.slow = 9;
  c.drift = c.burner = c.brake = false;
}

/** What guidance needs to know about the ship. */
export interface ShipState {
  position: Vector3;
  velocity: Vector3;
  /** Heading of the nose (rad, 0 = north, + = east). */
  heading: number;
  mach: number;
  /** Height of the lowest part over what is under it (m), and that part below the origin (m). */
  agl: number;
  below: number;
}

const PI = Math.PI;
export const wrap = (a: number) => a - 2 * PI * Math.round(a / (2 * PI));
/** Compass bearing of a horizontal vector (rad). */
export const bearing = (x: number, z: number) => Math.atan2(x, -z);

/** Cruise of the autopilot and of the arrival (m/s). */
export const CRUISE = 230;

/**
 * Where you come in, with nobody touching anything: from far out over the
 * Atlantic, straight up the line of the Narrows. `heading`: rad, 0 = north.
 */
export const ENTRY = { x: -7100, z: 88000, speed: 1700, heading: 0.0492 } as const;
/** Over the Narrows Bridge between its towers, Liberty off to the left, the skyline dead ahead; then the autopilot turns right for Idlewild. */
const ARRIVAL = [
  { x: -3110, z: 6990, y: 480, speed: 230, near: 700 },
  { x: -2250, z: 4650, y: 340, speed: 150, near: 450 },
] as const;
/** Subsonic this far short of the bridge (m). On the way down to it that is 7.5 to 10 km up; braking later would mean going through Mach 1 lower. */
const OUT = 19000;

/**
 * Entry guidance, for hands that leave the ring alone: one straight line in
 * the sky from wherever you are down to the Narrows, about 20° steep. On that
 * line the air thickens just as fast as drag takes the speed off, so the
 * deceleration stays level at 2–3.5 g and she is subsonic at 8 to 10 km,
 * about 18 km out.
 */
export class Arrival {
  course = 0;
  path = 0;
  speed = CRUISE;
  /** How hard to slow down on the way (m/s²): whatever makes her subsonic at OUT, within what's bearable. */
  slow = 14;
  private leg = 0;

  begin() {
    this.leg = 0;
  }

  /** Returns true when the last point is behind her. */
  update(s: ShipState): boolean {
    let w = ARRIVAL[this.leg], dx = w.x - s.position.x, dz = w.z - s.position.z, range = Math.hypot(dx, dz);
    if (range < w.near || (this.leg > 0 && dx * s.velocity.x + dz * s.velocity.z < 0)) {
      if (this.leg === ARRIVAL.length - 1) return true;
      w = ARRIVAL[++this.leg];
      (dx = w.x - s.position.x), (dz = w.z - s.position.z), (range = Math.hypot(dx, dz));
    }
    this.course = bearing(dx, dz);
    const y = s.position.y, v = s.velocity.length();
    // Down to 700 m three kilometres short, then a shallow slope over the bridge.
    const line = clamp(-Math.atan2(y - 700, Math.max(1, range - 3500)), -0.6, 0), last = clamp(Math.atan2(w.y - y, Math.max(900, range)), -0.25, 0.1);
    const high = smooth(800, 1700, y);
    this.path = line * high + last * (1 - high);
    this.speed = range < 5500 || this.leg > 0 ? 150 : CRUISE;
    const left = range - OUT;
    this.slow = v < 330 ? 6 : clamp((v * v - 290 * 290) / (2 * Math.max(2000, left * 1.08)), 14, 29);
    return false;
  }
}

/** Look-ahead times (s) for the terrain check. */
const AHEAD = [1.5, 4, 7, 11, 16, 23, 32];

/** A place to set down: x, z and the height of its surface. */
export interface Site {
  x: number;
  z: number;
  y: number;
}
export const PAD: Site = { x: FIELD.pad.x, z: FIELD.pad.z, y: FIELD.elevation };

/** The approach autopilot: any place in the air → over the site (the pad, unless told otherwise) → down. Also holds a hover. */
export class Pilot {
  home: Site = PAD;
  phase: "transit" | "hover" | "descent" = "transit";
  site: Site = PAD;
  private hit = Ground.hit();
  private anchor = new Vector3();
  private anchored = false;
  private timer = 0;
  private floor = -1e9;
  private circling = false;
  private waited = 0;

  constructor(private ground: Ground) {}

  private span: Span = { y0: 0, y1: 0 };

  begin(site: Site = this.home) {
    this.site = site;
    this.phase = "transit";
    this.anchored = this.circling = false;
    this.timer = this.waited = 0;
  }

  /** Highest thing (terrain, towers, bridge cables) at a point. */
  private top(x: number, z: number) {
    const y = this.ground.at(x, z, 1e7, this.hit).y, b = bridgeAt(this.ground.height, x, z, 60, this.span);
    return Math.max(Number.isFinite(y) ? y : 0, b ? b.y1 : -1e9);
  }

  /** Lowest height (m, for the ship's origin) that clears what lies ahead, given how steeply she can climb. */
  private clearance(s: ShipState, dirX: number, dirZ: number, dist: number, v: number) {
    const p = s.position;
    let need = this.top(p.x, p.z);
    const vh = Math.max(1, Math.hypot(s.velocity.x, s.velocity.z));
    const ux = s.velocity.x / vh, uz = s.velocity.z / vh;
    for (const t of AHEAD) {
      const d = 60 + v * t;
      // Along where she's going, and along where she should be going. Things far ahead leave time to climb 12°.
      const ease = Math.max(0, d - 2500) * 0.2;
      need = Math.max(need, this.top(p.x + ux * d, p.z + uz * d) - ease);
      if (d < dist) need = Math.max(need, this.top(p.x + dirX * d, p.z + dirZ * d) - ease);
    }
    return need;
  }

  /** Stop here and stay. */
  hold(s: ShipState, c: Command) {
    const vh = Math.hypot(s.velocity.x, s.velocity.z);
    c.speed = 0;
    c.slow = 12;
    c.climb = 0;
    c.drift = true;
    c.velocity.set(0, 0, 0);
    if (vh > 90 && s.agl < 900) c.climb = clamp((260 - s.agl) * 0.1, 0, 12);
    if (vh < 1.5 && !this.anchored) {
      this.anchor.copy(s.position);
      this.anchored = true;
    }
    if (this.anchored) {
      c.velocity.subVectors(this.anchor, s.position).multiplyScalar(0.5).clampLength(0, 3);
      c.climb = clamp(c.velocity.y, -2, 2);
      c.velocity.y = 0;
      if (vh > 6) this.anchored = false;
    }
  }

  approach(s: ShipState, c: Command, dt: number) {
    const p = s.position, v = s.velocity;
    const dx = this.site.x - p.x, dz = this.site.z - p.z;
    const dist = Math.hypot(dx, dz);
    const ux = dist > 0.01 ? dx / dist : 0, uz = dist > 0.01 ? dz / dist : 0;
    const vh = Math.hypot(v.x, v.z);
    const deck = this.site.y + s.below;
    const high = p.y - deck;
    c.drift = true;
    c.slow = 18;
    c.bank = s.mach > 1.2 ? 0.9 : 0.7;

    // Setting down right here: no trip, just slide over the spot and sink.
    if (this.phase === "transit" && this.site !== this.home && dist < 150) {
      // Something is in the way and won't move: home instead.
      if ((this.waited += dt) > 25) this.begin();
      c.velocity.set(dx, 0, dz).multiplyScalar(0.4).clampLength(0, 7);
      if (dist < 4 && vh < 1.5) this.phase = "descent";
      return;
    }
    if (this.phase === "transit" && dist < 5 && vh < 1) this.phase = "descent";
    if (this.phase === "descent" && dist > 14) this.phase = "transit";
    if (this.phase === "descent") {
      c.speed = 0;
      c.velocity.set(dx, 0, dz).multiplyScalar(0.5).clampLength(0, 3);
      // Like the Moon's: the lower, the slower; 0.8 m/s at the deck.
      c.climb = -clamp(0.13 * s.agl + 0.5, 0.8, 22);
      return;
    }

    // ---- speed: brake at 1.6 m/s² to stop over the pad (jets and airbrake have twice that).
    let speed = Math.min(CRUISE, Math.sqrt(2 * 1.6 * Math.max(0, dist - 8)), 0.3 * dist + 0.2);
    // ---- height: a 7° slope down to 45 m over the pad, never below what's ahead.
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.15;
      this.floor = this.clearance(s, ux, uz, dist, Math.max(vh, 20));
    }
    const margin = 45 + 105 * smooth(900, 3500, dist);
    const want = Math.max(deck + 45 + 0.12 * Math.max(0, dist - 700), this.floor + s.below + margin);
    const excess = p.y - want;

    // ---- heading: straight there; too high to come down in time, spiral round the pad while she sinks.
    let course = bearing(dx, dz);
    if (!this.circling && excess > 900 && excess > dist * 0.42 && dist > 1500) this.circling = true;
    if (this.circling && (excess < 350 || excess < dist * 0.2)) this.circling = false;
    if (this.circling) {
      speed = 190;
      // Tangent, easing in or out to stay about 5 km off: over the bay and the sea.
      const out = clamp((5000 - dist) / 3000, -0.9, 0.9);
      const track = bearing(v.x, v.z);
      const sideways = wrap(track - course) >= 0 ? 1 : -1;
      course += sideways * (PI / 2 + out * 0.8);
    }
    const err = wrap(course - (vh > 25 ? bearing(v.x, v.z) : s.heading));
    // Far off course, slow turns are tight turns.
    if (Math.abs(err) > 0.8 && !this.circling && dist < 15000) speed = Math.min(speed, 150);
    // Down among the towers: straight up first, then away.
    if (vh < 60 && excess < -30) speed = 0;
    c.speed = speed;
    c.course = dist > 25 ? course : null;
    c.velocity.set(Math.sin(course), 0, -Math.cos(course)).multiplyScalar(speed);

    // ---- vertical speed: close the height error in ~8 s, down no steeper than 24°.
    const down = Math.max(6 + 0.1 * Math.max(0, high) * (1 - smooth(0, 120, vh)), vh * (this.circling ? 0.55 : 0.42));
    c.climb = clamp(-excess * 0.13, -Math.min(down, 130), Math.max(18, vh * 0.35));
    if (s.mach > 1) c.climb = Math.max(c.climb, -vh * 0.3);
    c.burner = -excess > 400 && vh < 200 && dist > 3000;
  }
}
