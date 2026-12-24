import type { Vector3 } from "three";
import type { HeightField, SolidBox, Solids } from "../types";
import { clamp } from "./air";
import { bridgeAt, bridgeNear, type Span } from "./bridges";
import { wrap } from "./guidance";

/** Cells across the look-ahead grid. */
const N = 72;
/** Room she keeps to a wall (m from her middle), and the least that will do on the way she is already going: her solid hull is 22 m to a side. */
const WIDE = 30;
const TOUCH = 24;
/** How fast she really rolls from one bank to another (rad/s), the start and the stop included. */
const ROLL = 1;
const HIGH = 9;
/** More room over a roof than under a deck: in a steep turn a wingtip hangs 20 m down. */
const OVER = 23;
/** Other ways to go, as offsets from where the pilot points (rad): smallest first. */
const deg = Math.PI / 180;
const TURNS = [0, 5, -5, 10, -10, 16, -16, 24, -24, 34, -34, 46, -46, 62, -62, 85, -85, 125, -125, 170, -170].map((d) => d * deg);
/** Going over something starts from about level, however steeply the pilot points down. */
export const LEVEL_OFF = -0.05;
const RISES = [0, 3, 6, 11, 18, 28].map((d) => d * deg);

/**
 * Keeps her out of towers and bridges. Ten times a second it lays the solids
 * ahead out on a height grid, flies the next five seconds of the pilot's own
 * aim through it, and if that hits something looks for the smallest change of
 * direction that doesn't. The pilot's ring never moves: she just goes round and
 * comes back onto it. (F-16s' Auto GCAS works by the same rules: act late, do no
 * harm, and let the pilot override it.)
 */
export class Guard {
  /** Offset it is flying now (rad), eased. */
  yaw = 0;
  pitch = 0;
  /** Something is in the way of the pilot's aim. */
  active = false;
  /** Fastest she should go (m/s): only below Infinity when there is no way round. */
  limit = Infinity;
  private wantYaw = 0;
  private wantPitch = 0;
  private timer = 0;
  private push = 0;
  private off = 0;
  private top = new Float32Array(N * N);
  /** The same without the margin: where she would really touch. */
  private core = new Float32Array(N * N);
  private lo = new Float32Array(N * N);
  private hi = new Float32Array(N * N);
  private boxes: SolidBox[] = [];
  private span: Span = { y0: 0, y1: 0 };
  private x0 = 0;
  private z0 = 0;
  private cell = 10;
  private empty = false;
  private through = 0;

  constructor(private solids: Solids, private land: HeightField) {}

  reset() {
    this.yaw = this.pitch = this.wantYaw = this.wantPitch = this.push = this.off = this.timer = 0;
    this.active = false;
    this.limit = Infinity;
  }

  /** The pilot shoves the ring back at the obstacle (rad): 30° of that within a second or so, and she lets go for 4 s. */
  insist(dx: number, dy: number): boolean {
    if (!this.active) return false;
    this.push += Math.max(0, -dx * Math.sign(this.wantYaw)) + (this.wantPitch > 0 ? Math.max(0, -dy) : 0);
    if (this.push < 0.52) return false;
    this.reset();
    this.off = 4;
    return true;
  }

  /**
   * `course`, `path`: where the pilot points. `lean`: her bank (rad, right +); `most`: the steepest she can hold her height in; `pull`: how fast (rad/s) she can bend her path sideways and up at this speed.
   * `below`: from the origin down to her lowest part.
   */
  update(dt: number, p: Vector3, v: Vector3, course: number, path: number, lean: number, most: number, pull: number, below: number) {
    this.off = Math.max(0, this.off - dt);
    // A slow hand drifting that way isn't a shove.
    this.push *= Math.exp(-dt / 0.8);
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer += 0.1;
      if (this.timer < 0) this.timer = 0.1;
      this.think(p, v, course, path, lean, most, pull, below);
    }
    const k = 1 - Math.exp(-dt * 5);
    this.yaw += (this.wantYaw - this.yaw) * k;
    this.pitch += (this.wantPitch - this.pitch) * k;
  }

  private think(p: Vector3, v: Vector3, course: number, path: number, lean: number, most: number, pull: number, below: number) {
    const V = v.length(), D = clamp(V * 6.5, 110, 1300);
    this.limit = Infinity;
    if (this.off > 0 || p.y - D * 0.5 > 620 || !this.lay(p, v, V, D)) {
      this.wantYaw = this.wantPitch = this.push = 0;
      this.active = false;
      return;
    }
    const h = Math.hypot(v.x, v.z);
    const chi = h > 2 ? Math.atan2(v.x, -v.z) : course, gamma = V > 2 ? Math.asin(clamp(v.y / V, -1, 1)) : 0;
    const fly = (c: number, g: number, chosen = false) => this.free(p, chi, gamma, c, g, V, lean, most, pull, below, D, chosen);
    if (fly(course, path) >= D) {
      this.wantYaw = this.wantPitch = this.push = 0;
      this.active = false;
      return;
    }
    let best = Infinity, by = 0, bp = 0, least = Infinity, fy = 0, fp = 0, far = 0, deep = 0;
    for (const dp of RISES)
      for (const dy of TURNS) {
        // Climbing over costs more than going round, and changing her mind costs too, or she would dither between two gaps.
        const cost = Math.abs(dy) + dp * 1.4 + 0.3 * (Math.abs(dy - this.wantYaw) + Math.abs(dp - this.wantPitch)) + (dy * this.wantYaw < 0 ? 0.35 : 0);
        if (cost >= best) continue;
        const free = fly(course + dy, dp ? Math.min(1.2, Math.max(path, LEVEL_OFF) + dp) : path, this.active && Math.abs(dy - this.wantYaw) < 0.2 && Math.abs(dp - this.wantPitch) < 0.15);
        if (free >= D) (best = cost), (by = dy), (bp = dp);
        else if (best === Infinity) {
          const bad = this.through + cost * 15 - free * 0.4;
          if (bad < least) (least = bad), (fy = dy), (fp = dp), (far = free), (deep = this.through);
        }
      }
    this.active = true;
    if (best < Infinity) (this.wantYaw = by), (this.wantPitch = bp);
    else {
      // No clean way: the one that spends the least of it too close to a wall. Really boxed in, she slows down as well.
      (this.wantYaw = fy), (this.wantPitch = fp);
      if (deep > 60) this.limit = Math.sqrt(2 * 2.5 * Math.max(0, far - 60));
    }
  }

  /** Metres she can fly towards (c, g) from here before touching something; at most `D`. Then `through` holds how much of the way (m) is too close to something. */
  private free(p: Vector3, chi: number, gamma: number, c: number, g: number, V: number, lean: number, most: number, pull: number, below: number, D: number, chosen: boolean) {
    const ds = Math.max(9, this.cell * 0.8), dt = ds / Math.max(V, 12);
    // The same manners as the real law: bank in step with the error, and time to roll there. That is what decides
    // between two towers: from a steep turn one way to a steep turn the other takes her more than two seconds.
    const roll = ROLL * dt, gain = (1.7 * Math.max(V, 12)) / 9.81, turn = 9.81 / Math.max(V, 20);
    const lag = Math.min(1, dt / 0.7);
    let x = p.x, y = p.y, z = p.z, b = lean, q = 0, near = true;
    let free = D;
    this.through = 0;
    for (let s = ds; s < D; s += ds) {
      b += clamp(clamp(Math.atan(gain * wrap(c - chi)), -most, most) - b, -roll, roll);
      q += (clamp(1.7 * (g - gamma), -pull, pull) - q) * lag;
      chi += turn * Math.tan(clamp(b, -1.4, 1.4)) * dt;
      gamma += q * dt;
      const cg = Math.cos(gamma) * ds;
      x += Math.sin(chi) * cg;
      z -= Math.cos(chi) * cg;
      y += Math.sin(gamma) * ds;
      const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
      if (i < 0 || j < 0 || i >= N || j >= N) break;
      const k = j * N + i, feet = y - below - (near ? HIGH : OVER), head = y + 8 + HIGH;
      // The way she has already chosen only has to be free of walls, not of the margin around them: a tower that
      // comes a metre too close must not make her throw herself to the other side of it.
      if (feet < (chosen ? this.core : this.top)[k] || (feet < this.hi[k] && head > this.lo[k])) {
        // Brushing past one already: what counts is the next, unless this would take her right into it.
        this.through += ds;
        if (free === D && (!near || s > 60 || (s > 12 && feet + HIGH < this.core[k]))) free = s;
      } else if (s > 30) near = false;
    }
    return free;
  }

  /** Straight ahead along her own motion, for the hover: metres to the first wall. */
  ahead(p: Vector3, v: Vector3, below: number, reach: number): number {
    const h = Math.hypot(v.x, v.z);
    if (h < 0.5) return reach;
    const n = this.solids.query(p.x, p.z, reach + 30, this.boxes) || 0;
    let near = reach;
    const ux = v.x / h, uz = v.z / h;
    for (let i = 0; i < n; i++) {
      const b = this.boxes[i];
      if (b.y1 < p.y - below + 1 || b.y0 > p.y + 9) continue;
      const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = p.x - b.x, dz = p.z - b.z;
      const ox = dx * c - dz * s, oz = dx * s + dz * c, rx = ux * c - uz * s, rz = ux * s + uz * c;
      const hx = b.hx + 32, hz = b.hz + 32;
      // Slabs: where the line enters the box grown by her own size.
      const ax = Math.abs(rx) < 1e-6 ? (Math.abs(ox) < hx ? -1e9 : 1e9) : (-Math.sign(rx) * hx - ox) / rx, bx = Math.abs(rx) < 1e-6 ? 1e9 : (Math.sign(rx) * hx - ox) / rx;
      const az = Math.abs(rz) < 1e-6 ? (Math.abs(oz) < hz ? -1e9 : 1e9) : (-Math.sign(rz) * hz - oz) / rz, bz = Math.abs(rz) < 1e-6 ? 1e9 : (Math.sign(rz) * hz - oz) / rz;
      const enter = Math.max(ax, az), leave = Math.min(bx, bz);
      if (enter < leave && leave > 0 && enter > -12) near = Math.min(near, Math.max(0, enter));
    }
    return near;
  }

  /** Lay out what stands ahead on the grid. False: nothing there. */
  private lay(p: Vector3, v: Vector3, V: number, D: number): boolean {
    const f = V > 1 ? (D * 0.42) / V : 0, cx = p.x + v.x * f, cz = p.z + v.z * f, half = D * 0.62 + 40;
    this.cell = (2 * half) / N;
    this.x0 = cx - half;
    this.z0 = cz - half;
    // Nothing whose roof is lower than she could possibly be in that time.
    const low = p.y - 30 - Math.max(D * 0.22, -v.y * 4);
    if (!this.empty) {
      this.top.fill(-1e9);
      this.core.fill(-1e9);
      this.lo.fill(1e9);
      this.hi.fill(-1e9);
    }
    this.empty = true;
    const n = this.solids.query(cx, cz, half * 1.2, this.boxes) || 0, C = this.cell, grow = WIDE + C * 0.35;
    for (let q = 0; q < n; q++) {
      const b = this.boxes[q];
      if (b.y1 < low) continue;
      const c = Math.cos(b.angle), s = Math.sin(b.angle), hx = b.hx + grow, hz = b.hz + grow;
      const ex = hx * Math.abs(c) + hz * Math.abs(s), ez = hx * Math.abs(s) + hz * Math.abs(c);
      const i0 = Math.max(0, Math.floor((b.x - ex - this.x0) / C)), i1 = Math.min(N - 1, Math.floor((b.x + ex - this.x0) / C));
      const j0 = Math.max(0, Math.floor((b.z - ez - this.z0) / C)), j1 = Math.min(N - 1, Math.floor((b.z + ez - this.z0) / C));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const dx = this.x0 + (i + 0.5) * C - b.x, dz = this.z0 + (j + 0.5) * C - b.z;
          const over = Math.max(Math.abs(dx * c - dz * s) - hx, Math.abs(dx * s + dz * c) - hz);
          if (over > 0) continue;
          this.mark(j * N + i, b.y0, b.y1);
          if (over < TOUCH - WIDE && b.y0 < 25) this.core[j * N + i] = Math.max(this.core[j * N + i], b.y1);
        }
    }
    if (bridgeNear(cx, cz, half * 1.42))
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const k = j * N + i, bx = this.x0 + (i + 0.5) * C, bz = this.z0 + (j + 0.5) * C, b = bridgeAt(this.land, bx, bz, grow, this.span);
          if (!b || b.y1 <= low) continue;
          this.mark(k, b.y0, b.y1);
          if (b.y0 < 25 && (bridgeAt(this.land, bx, bz, TOUCH, b)?.y0 ?? 99) < 25) this.core[k] = Math.max(this.core[k], b.y1);
        }
    return !this.empty;
  }

  /** Anything that starts well above the ground leaves room underneath. */
  private mark(k: number, y0: number, y1: number) {
    this.empty = false;
    if (y0 < 25) this.top[k] = Math.max(this.top[k], y1);
    else {
      this.lo[k] = Math.min(this.lo[k], y0);
      this.hi[k] = Math.max(this.hi[k], y1);
    }
  }
}
