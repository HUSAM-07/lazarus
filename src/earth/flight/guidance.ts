import { Vector3 } from "three";
import { Ground } from "../ground";
import { CITY, EARTH, FIELD } from "../layout";
import { clamp, smooth } from "./air";

/**
 * What the flight computer is asked to do, by the pilot's hands or by an
 * autopilot: both go through the same laws, engines and air (airFlight.ts).
 */
export interface Command {
  /** Stick: −1..1 pull (+) or push, and bank (right +). */
  pull: number;
  turn: number;
  /** Held bank angle (rad, right +) and hover yaw rate (rad/s, right +) instead of `turn`, when an autopilot flies. */
  bank: number | null;
  yaw: number;
  /** Rolling keys, left +. */
  roll: number;
  /** Rudder / sidestep, right +. */
  rudder: number;
  /** Vertical speed wanted (m/s), or null: keep the flight path. */
  climb: number | null;
  /** Speed wanted (m/s) instead of the lever, or null. How hard it may slow down (m/s²). */
  speed: number | null;
  slow: number;
  /** Ground velocity wanted in the hover (world), when `drift` is set; else along the nose from the lever. */
  drift: boolean;
  velocity: Vector3;
  burner: boolean;
  /** Wheel brakes and airbrake asked for by hand. */
  brake: boolean;
}

export const blankCommand = (): Command => ({
  pull: 0, turn: 0, bank: null, yaw: 0, roll: 0, rudder: 0, climb: null, speed: null, slow: 9, drift: false, velocity: new Vector3(), burner: false, brake: false,
});

export function clearCommand(c: Command) {
  c.pull = c.turn = c.yaw = c.roll = c.rudder = 0;
  c.bank = c.climb = c.speed = null;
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

/** Bank that turns the flight path towards `err` rad away at up to `most`. */
const bankFor = (err: number, v: number, most: number) => clamp(Math.atan((v * clamp(err * 0.4, -0.35, 0.35)) / EARTH.g), -most, most);

/** Cruise of the autopilot and of the arrival (m/s). */
export const CRUISE = 230;

/**
 * Entry guidance, for hands that leave the stick alone: a straight line in
 * the sky from wherever you are to 1,500 m over the waterfront, about 20°
 * down. On that line the air thickens just as fast as drag takes the speed
 * off, so the deceleration stays level at 2–3.5 g and she is subsonic at
 * 10 km, about 15 km out. Sets the flight path only; steering stays the pilot's.
 */
export function entryPath(s: ShipState): number {
  // Anywhere along the waterfront between the field and downtown will do.
  const dx = clamp(s.position.x, FIELD.center.x, CITY.x) - s.position.x, dz = 900 - s.position.z;
  const range = Math.hypot(dx, dz);
  const vh = Math.hypot(s.velocity.x, s.velocity.z);
  // Pointed somewhere else: no line to follow, a plain 15° descent.
  const away = Math.abs(wrap(bearing(dx, dz) - bearing(s.velocity.x, s.velocity.z)));
  const line = -Math.atan2(s.position.y - 1500, Math.max(1, range - 1500));
  const free = -0.26 * smooth(2000, 4000, s.position.y);
  if (range < 3000 && s.position.y < 4500) return 0;
  const g = away < 1 && vh > 1 ? line : free;
  return clamp(g, -0.6, 0) * smooth(1450, 2300, s.position.y);
}

/** How hard to slow down on the way in (m/s²): whatever makes her subsonic 15 km off the coast, within what's bearable. */
export function entryBraking(s: ShipState): number {
  const left = Math.hypot(s.position.x - CITY.x, s.position.z - 900) - 15000;
  const v = s.velocity.length();
  return clamp((v * v - 290 * 290) / (2 * Math.max(2000, left * 1.06)), 14, 29);
}

/** Look-ahead times (s) for the terrain check. */
const AHEAD = [1.5, 4, 7, 11, 16, 23, 32];

/** The approach autopilot: any place in the air → over the pad → down. Also holds a hover. */
export class Pilot {
  phase: "transit" | "hover" | "descent" = "transit";
  private hit = Ground.hit();
  private anchor = new Vector3();
  private anchored = false;
  private timer = 0;
  private floor = -1e9;
  private circling = false;

  constructor(private ground: Ground) {}

  begin() {
    this.phase = "transit";
    this.anchored = this.circling = false;
    this.timer = 0;
  }

  /** Highest thing (terrain, towers) at a point. */
  private top(x: number, z: number) {
    const y = this.ground.at(x, z, 1e7, this.hit).y;
    return Number.isFinite(y) ? y : 0;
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
    const dx = FIELD.pad.x - p.x, dz = FIELD.pad.z - p.z;
    const dist = Math.hypot(dx, dz);
    const ux = dist > 0.01 ? dx / dist : 0, uz = dist > 0.01 ? dz / dist : 0;
    const vh = Math.hypot(v.x, v.z);
    const deck = FIELD.elevation + s.below;
    const high = p.y - deck;
    c.drift = true;
    c.slow = 18;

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
      // Tangent, easing in or out to stay about 5 km off: over the bay and the farmland, clear of the high range.
      const out = clamp((5000 - dist) / 3000, -0.9, 0.9);
      const track = bearing(v.x, v.z);
      const sideways = wrap(track - course) >= 0 ? 1 : -1;
      course += sideways * (PI / 2 + out * 0.8);
    }
    c.speed = speed;
    const err = wrap(course - (vh > 25 ? bearing(v.x, v.z) : s.heading));
    c.bank = bankFor(err, vh, s.mach > 1.2 ? 0.9 : 0.7);
    // Far off course, slow turns are tight turns.
    if (Math.abs(err) > 0.8 && !this.circling && dist < 15000) c.speed = Math.min(speed, 150);
    c.yaw = dist > 25 ? clamp(wrap(course - s.heading) * 0.8, -0.3, 0.3) : 0;
    c.velocity.set(Math.sin(course), 0, -Math.cos(course)).multiplyScalar(c.speed);

    // ---- vertical speed: close the height error in ~8 s, down no steeper than 24°.
    const down = Math.max(6 + 0.1 * Math.max(0, high) * (1 - smooth(0, 120, vh)), vh * (this.circling ? 0.55 : 0.42));
    c.climb = clamp(-excess * 0.13, -Math.min(down, 130), Math.max(9, vh * 0.35));
    if (s.mach > 1) c.climb = Math.max(c.climb, -vh * 0.3);
    c.burner = -excess > 400 && vh < 200 && dist > 3000;
  }
}
