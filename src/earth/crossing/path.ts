import { Quaternion, Vector3 } from "three";
import { FIELD } from "../layout";
import { DXB } from "../dubai/sites";
import { ARC, DUBAI, NEW_YORK, Under, type CityMap } from "./globe";

/** The top of the arc (m): black sky, stars, 300 km of horizon. The tables of the sky end at 34 km. */
export const PEAK = 33000;
/** Ground speed up there on a city's own map (m/s). Between the two the planet turns far faster than that beneath her. */
const FAST = 2600;
export const CLIMB = 40, CROSS = 76, DESCENT = 50;
const RADIUS = 1.4e6;
/** Nose a little down up there: from the pilot's seat the Earth is the view. */
const LEVEL = -0.12;

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const softer = (u: number) => u * u * u * (u * (6 * u - 15) + 10);
const softerRate = (u: number) => 30 * u * u * (1 - u) * (1 - u);

export interface Pose {
  readonly position: Vector3;
  readonly velocity: Vector3;
  readonly quaternion: Quaternion;
}
const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0), BACK = new Vector3(0, 0, 1);
const turn = new Quaternion();
/** Nose along `heading` (clockwise from −z), up by `pitch`, right wing down by `bank`. */
export function attitude(out: Quaternion, heading: number, pitch: number, bank: number) {
  return out.setFromAxisAngle(UP, -heading).multiply(turn.setFromAxisAngle(RIGHT, pitch)).multiply(turn.setFromAxisAngle(BACK, -bank));
}
/** Bank for a turn. Past 250 m/s a true one would stand her on a wingtip for the slightest bend, and snap her level after it. */
const lean = (speed: number, rate: number) => 0.85 * Math.tanh((Math.min(speed, 250) * rate) / 19);

/** Up from wherever she hovers, turning on to the great circle. Flown a frame at a time: nothing has to be met at the top. */
export class Climb {
  private y0: number;
  private v0 = new Vector3();
  private q0 = new Quaternion();
  private from: number;
  private heading: number;
  private under = new Under();

  constructor(private map: CityMap, private way: number, at: Pose) {
    this.y0 = at.position.y;
    this.v0.copy(at.velocity);
    this.q0.copy(at.quaternion);
    const nose = new Vector3(0, 0, -1).applyQuaternion(at.quaternion);
    this.heading = this.from = Math.hypot(at.velocity.x, at.velocity.z) > 40 ? Math.atan2(at.velocity.x, -at.velocity.z) : Math.atan2(nose.x, -nose.z);
  }

  step(t: number, dt: number, out: Pose) {
    const u = Math.min(1, t / CLIMB), keep = 1 - smooth(0, 9, t), p = out.position, v = out.velocity;
    const course = this.map.under(p.x, p.z, this.under).course(this.way);
    const heading = this.from + wrap(course - this.from) * smooth(3, 21, t), rate = dt > 0 ? wrap(heading - this.heading) / dt : 0;
    this.heading = heading;
    const level = FAST * u ** 1.45;
    v.set(this.v0.x * keep + Math.sin(heading) * level, Math.max(-20, this.v0.y) * keep + (softerRate(u) * (PEAK - this.y0)) / CLIMB, this.v0.z * keep - Math.cos(heading) * level);
    p.addScaledVector(v, dt);
    // The speed she came with puts her a little off the curve: close that on the way.
    p.y += (this.y0 + softer(u) * (PEAK - this.y0) - p.y) * smooth(0.3, 0.9, u) * (1 - Math.exp(-0.4 * dt));
    const speed = v.length();
    attitude(out.quaternion, heading, Math.asin(v.y / Math.max(speed, 1)) * smooth(0, 10, t) * 0.94 + LEVEL * smooth(14, 36, t), lean(speed, rate));
    if (t < 4) out.quaternion.slerp(this.q0, 1 - smooth(0, 4, t));
    return t >= CLIMB;
  }
}

/** The way down is worked out backwards from where the landing computer takes over, so it ends exactly there. */
export class Descent {
  readonly start = new Vector3();
  readonly heading: number;
  private x: Float32Array;
  private z: Float32Array;
  private turnBy: number;
  private last: { x: number; y: number; z: number; heading: number };
  private static readonly HZ = 60;

  constructor(dubai: boolean, way: number) {
    // Dubai: in from the Gulf, past the Burj Al Arab with Downtown ahead. New York: down the Hudson, then round the Battery and over the Upper Bay.
    const at = dubai ? { x: -1950, y: 1040, z: 2250 } : { x: -1380, y: 1250, z: 4800 }, pad = dubai ? DXB : FIELD.pad;
    this.last = { ...at, heading: Math.atan2(pad.x - at.x, at.z - pad.z) };
    const n = DESCENT * Descent.HZ + 2, map = dubai ? DUBAI : NEW_YORK, under = new Under();
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.turnBy = 0;
    let course = this.last.heading;
    // Where she starts depends a little on how she turns, and how she must turn on where she starts.
    for (let k = 0; k < 4; k++) {
      this.turnBy = wrap(course - this.last.heading);
      this.x[0] = at.x;
      this.z[0] = at.z;
      for (let i = 1; i < n; i++) {
        const s = (i - 0.5) / Descent.HZ, v = this.level(s), h = this.bearing(s);
        this.x[i] = this.x[i - 1] - (Math.sin(h) * v) / Descent.HZ;
        this.z[i] = this.z[i - 1] + (Math.cos(h) * v) / Descent.HZ;
      }
      course = map.under(this.x[n - 2], this.z[n - 2], under).course(way);
    }
    this.start.set(this.x[n - 2], PEAK, this.z[n - 2]);
    this.heading = this.bearing(DESCENT);
  }

  /** Level speed and heading `s` seconds before the end. */
  private level(s: number) { return 146 + (FAST - 146) * (s / DESCENT) ** 1.8; }
  private bearing(s: number) { return this.last.heading + this.turnBy * smooth(2, 23, s); }

  step(t: number, out: Pose) {
    const s = Math.max(0, DESCENT - t), u = s / DESCENT, i = Math.min(this.x.length - 2, Math.floor(s * Descent.HZ)), k = s * Descent.HZ - i;
    // (Sinking at 9 m/s at the end, as the landing computer takes her, and not at all at the top.)
    const drop = PEAK - this.last.y - 4.5 * DESCENT, v = this.level(s), h = this.bearing(s), rate = (this.bearing(s - 0.05) - this.bearing(s + 0.05)) / 0.1;
    out.position.set(this.x[i] + (this.x[i + 1] - this.x[i]) * k, this.last.y + 9 * s * (1 - u / 2) + softer(u) * drop, this.z[i] + (this.z[i + 1] - this.z[i]) * k);
    out.velocity.set(Math.sin(h) * v, -9 * (1 - u) - (softerRate(u) * drop) / DESCENT, -Math.cos(h) * v);
    const slope = Math.atan2(out.velocity.y, v);
    // Belly first through the fire, then nose down the hill, then level.
    const flare = 0.32 * smooth(17000, 27000, out.position.y) * smooth(DESCENT, DESCENT - 9, s);
    attitude(out.quaternion, h, slope * 0.8 * smooth(0, 9, s) * (1 - flare) + flare + LEVEL * smooth(DESCENT - 9, DESCENT, s), lean(v, rate));
    return s <= 0;
  }
}

/** High over the great circle, from where the climb ended to where the descent begins. */
export class Cruise {
  private a0: number;
  private b0: number;
  private h0: number;
  private a1: number;
  private b1: number;
  private turnBy: number;
  private slow: number;
  private quick: number;
  private static readonly RAMP = 15;
  /** 0..1 along the whole way between the cities. */
  progress = 0;

  constructor(private way: number, from: Under, to: Under, heading: number) {
    this.a0 = from.a;
    this.b0 = from.b;
    this.h0 = from.course(way);
    this.a1 = to.a;
    this.b1 = to.b;
    this.turnBy = wrap(heading - this.h0);
    // The planet starts and ends at the speed she really flies, and the middle makes up the distance.
    const span = Math.abs(this.a1 - this.a0);
    this.slow = FAST / RADIUS;
    this.quick = this.slow + (span - this.slow * CROSS) / (CROSS - Cruise.RAMP);
  }

  step(t: number, under: Under, out: Pose) {
    const r = Cruise.RAMP, T = CROSS, ramp = (x: number) => { const u = Math.max(0, Math.min(1, x / r)); return r * (u * u * u - (u * u * u * u) / 2) + Math.max(0, x - r); };
    const gone = this.slow * t + (this.quick - this.slow) * (ramp(t) - (t > T - r ? ramp(t - T + r) : 0));
    const k = Math.min(1, gone / Math.abs(this.a1 - this.a0)), a = this.a0 + (this.a1 - this.a0) * k, s = smooth(0, 1, t / T), h = this.h0 + this.turnBy * s;
    under.onRoute(a, this.b0 + (this.b1 - this.b0) * s, h, this.way);
    this.progress = this.way > 0 ? a / ARC : 1 - a / ARC;
    out.velocity.set(Math.sin(h) * FAST, 0, -Math.cos(h) * FAST);
    out.position.y = PEAK;
    attitude(out.quaternion, h, LEVEL, lean(FAST, ((this.turnBy * 6 * (t / T) * (1 - t / T)) / T) * 0.12));
    return t >= T;
  }
}
