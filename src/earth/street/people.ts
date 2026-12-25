import type { Use } from "../city/buildings";
import { downtown, HALF, Road, type Streets } from "../city/streets";
import { mulberry32 } from "../../engine/noise";
import { PLAZAS } from "../square/plan";
import { fromGrid, GRID, GRID_ANGLE, LANDMARKS, toGrid } from "../layout";
import type { HeightField } from "../types";
import { body, peopleMaterial, PERSON, STRIDE } from "./body";
import { ZEBRA } from "./lanes";
import { Crowd } from "./mesh";
import type { Pavement } from "./pavement";
import { ROAD_Y, WALK_Y } from "./lanes";
import type { Signals } from "./signals";
import { type NearCar, type Obstacle, slotOf, type Traffic } from "./traffic";
import { WALK } from "./walks";

const enum Mode {
  Away = 0,
  Walk = 1,
  /** At the kerb, for the light. */
  Wait = 2,
  Cross = 3,
  Stand = 4,
}
const CELL = 100;
/** What is laid on top of the ground there. */
const lift = (block: number) => (block === WALK ? 0.02 : block === -2 ? ROAD_Y : WALK_Y);
/** Good bodies to here (m), plain ones, then a handful of triangles. */
const LOD = [13, 42, 420] as const;

/**
 * The people round the camera. They live on the straight pieces of kerb of `pavement.ts`: along one, round the corner
 * or over the road when the man lights up. Whoever is left behind comes back somewhere ahead, out of sight if possible.
 */
export class People {
  readonly crowds: Crowd[];
  private material;
  private n: number;
  private x: Float32Array;
  private z: Float32Array;
  private y: Float32Array;
  private yaw: Float32Array;
  private v: Float32Array;
  private pace: Float32Array;
  private phase: Float32Array;
  private seed: Float32Array;
  private hands: Float32Array;
  /** Metres from the kerb they like to keep; which way along the side. */
  private off: Float32Array;
  private way: Int8Array;
  private side: Int32Array;
  private mode: Uint8Array;
  /** Until when they stand; where a crossing leads. */
  private until: Float32Array;
  private zebra: Int32Array;
  /** The strip of the crossing they are on (Traffic.crossing). */
  private slot: Int32Array;
  private tx: Float32Array;
  private tz: Float32Array;
  private tside: Int32Array;
  /** How many people a metre of each side holds. */
  private want: Float32Array;
  private cells = new Map<number, Int32Array>();
  private rand = mulberry32(4711);
  private live = 0;
  private close: number[] = [];
  private cars: NearCar[] = [];
  private first = true;
  private frame = 0;
  crowdLevel = 0;
  stallOpen?: (index: number) => boolean;
  footfall?: (x: number, z: number, distance: number) => void;
  private lastX = 1e9;
  private lastZ = 1e9;
  private plazaTime = 0;
  private readonly stalls: { x: number; y: number; z: number }[];
  obstacle: Obstacle | null = null;

  constructor(private plan: Streets & { use?: Use[] }, private pave: Pavement, private signals: Signals, private traffic: Traffic, private h: HeightField, low: boolean, hasPlazas: boolean) {
    this.stalls = hasPlazas ? PLAZAS.map(p => {
      const centre = fromGrid(p.s, p.e + 0.7);
      return { ...centre, y: h.heightAt(centre.x, centre.z) + 0.20 };
    }) : [];
    const n = (this.n = low ? 480 : 1200), f = () => new Float32Array(n);
    (this.x = f()), (this.y = f()), (this.z = f()), (this.yaw = f()), (this.v = f()), (this.pace = f()), (this.phase = f()), (this.seed = f()), (this.hands = f()), (this.off = f()), (this.until = f()), (this.tx = f()), (this.tz = f());
    (this.way = new Int8Array(n)), (this.side = new Int32Array(n)), (this.mode = new Uint8Array(n)), (this.zebra = new Int32Array(n)), (this.slot = new Int32Array(n)), (this.tside = new Int32Array(n));
    for (let i = 0; i < n; i++) (this.seed[i] = this.rand()), (this.pace[i] = 1.05 + 0.65 * this.rand());
    this.want = new Float32Array(pave.sides.length);
    this.material = peopleMaterial(low);
    const most = low ? [24, 90, 480] : [60, 230, 1200];
    this.crowds = most.map((m, i) => new Crowd(body(i as 0 | 1 | 2).geometry(), this.material, m, PERSON, `people-${i}`));
  }
  /** How busy each piece of pavement is, and which lie where. */
  async settle(breathe: () => Promise<void>) {
    const { plan, pave } = this, lists = new Map<number, number[]>(), square = LANDMARKS.find((l) => l.id === "times-square")!;
    for (const [i, s] of pave.sides.entries()) {
      if (i % 6000 === 5999) await breathe();
      const x = s.ax + s.ux * s.len * 0.5, z = s.az + s.uz * s.len * 0.5, g = toGrid(x, z), d = downtown(x, z), use = s.block >= 0 ? this.plan.use?.[s.block] : undefined, road = s.chain >= 0 ? plan.chains[s.chain].road : Road.Street;
      const island = g.e > -1150 && g.e < 1400 && g.s > -100 && g.s < 10500;
      if (s.block === WALK) {
        this.want[i] = island ? 0.09 : 0.012;
        const k = this.key(x, z), l = lists.get(k);
        if (l) l.push(i);
        else lists.set(k, [i]);
        continue;
      }
      let w = !island ? 0.012 : Math.max(0.035, 0.24 * Math.exp(-0.5 * d * d)) * (road === Road.Avenue ? 1.5 : road === Road.Lane ? 0.7 : 0.8);
      if (use === "industry") w *= 0.25;
      if (s.block === -2) w *= 1.6;
      // Times Square is always full.
      if (Math.abs(g.s - square.s) < square.hs + 40 && Math.abs(g.e - square.e) < square.he + 60) w *= 2.4;
      this.want[i] = w;
      if (s.len < 3) continue;
      const k = this.key(x, z), l = lists.get(k);
      if (l) l.push(i);
      else lists.set(k, [i]);
    }
    for (const [k, l] of lists) this.cells.set(k, Int32Array.from(l));
  }
  private key(x: number, z: number) {
    return (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
  }

  /** Somebody new, `r0`–`r1` metres away, thicker near by, where they can be seen: true if a place was found. */
  private appear(i: number, eye: { x: number; z: number }, r0: number, r1: number, hidden: (x: number, z: number) => boolean): boolean {
    const { rand, pave } = this, a = rand() * 6.2832, r = r0 + (r1 - r0) * rand() ** 0.75, list = this.cells.get(this.key(eye.x + Math.cos(a) * r, eye.z + Math.sin(a) * r));
    if (!list) return false;
    const k = list[Math.floor(rand() * list.length)], s = pave.sides[k];
    // Long, busy pieces get more of them.
    if (rand() > (this.want[k] * s.len) / 22) return false;
    const t = rand() * s.len, off = this.lane(i, k, rand() < 0.5 ? 1 : -1), x = s.ax + s.ux * t + s.nx * off, z = s.az + s.uz * t + s.nz * off, d = Math.hypot(x - eye.x, z - eye.z);
    if (d > r1 + 40 || d < r0 * 0.6 || !hidden(x, z)) return false;
    (this.x[i] = x), (this.z[i] = z), (this.side[i] = k), (this.off[i] = off);
    this.v[i] = this.pace[i];
    this.phase[i] = rand() * 6.2832;
    this.yaw[i] = Math.atan2(-s.uz * this.way[i], s.ux * this.way[i]);
    const h = rand();
    this.hands[i] = h < 0.16 ? 1 : h < 0.3 ? 2 : 0;
    this.mode[i] = rand() < (s.block === -2 ? 0.45 : 0.05) ? Mode.Stand : Mode.Walk;
    this.until[i] = this.mode[i] === Mode.Stand ? 1e9 : 0;
    if (this.mode[i] === Mode.Stand) this.yaw[i] = rand() * 6.2832;
    // One in five on the esplanade leans on the railing and looks at the water.
    else if (s.block === WALK && s.wide > 4 && rand() < 0.2) {
      this.mode[i] = Mode.Stand;
      this.until[i] = 1e9;
      this.yaw[i] = Math.atan2(s.nz, -s.nx) + (rand() - 0.5) * 0.7;
      (this.x[i] -= s.nx * (off + 0.55)), (this.z[i] -= s.nz * (off + 0.55));
    }
    this.live++;
    return true;
  }
  /** Keep right, clear of what stands at the kerb. */
  private lane(i: number, k: number, way: number): number {
    const s = this.pave.sides[k], lo = Math.min(s.wide * 0.45, 1.75), hi = s.wide - 0.4, mid = (lo + hi) / 2;
    this.way[i] = way;
    if (s.block === -2) return 1 + this.rand() * (s.wide - 2);
    if (s.block === WALK) return 0.4 + this.rand() * (s.wide - 0.8);
    // Right of travel is towards the wall or towards the kerb.
    const wall = (s.nx * -s.uz + s.nz * s.ux) * way > 0;
    return wall ? mid + (hi - mid) * this.rand() : lo + (mid - lo) * this.rand();
  }
  /** From one piece of path to the next, through a gate, or back: on from the nearest point of it. */
  private onto(i: number, k: number) {
    const s = this.pave.sides[k], t = (this.x[i] - s.ax) * s.ux + (this.z[i] - s.az) * s.uz, back = k === this.side[i];
    this.side[i] = k;
    this.off[i] = this.lane(i, k, back ? -this.way[i] : t < 2 ? 1 : t > s.len - 2 ? -1 : this.rand() < 0.5 ? 1 : -1);
  }
  private leave(i: number) {
    if (this.mode[i] === Mode.Cross) this.traffic.crossing[this.slot[i]]--;
    if (this.mode[i] !== Mode.Away) this.live--;
    this.mode[i] = Mode.Away;
  }

  /** The crossing somebody waits at or is on: the way over it, and how wide the road is. The point he makes for lies `reach` beyond its far kerb. */
  private span = { x: 0, z: 0, width: 0, reach: 0.5 };
  private spanOf(i: number) {
    const { span, plan } = this, z = this.zebra[i] - plan.chains.length * 2, o = this.pave.sides[this.tside[i]];
    if (z < 0) (span.x = o.nx), (span.z = o.nz), (span.width = 2 * HALF[plan.chains[this.zebra[i] >> 1].road]), (span.reach = 0.5);
    else {
      // Along the kerb, over a bridge's mouth.
      const m = plan.mouths![z], w = (this.tx[i] - m.x) * m.tx + (this.tz[i] - m.z) * m.tz > 0 ? 1 : -1;
      (span.x = m.tx * w), (span.z = m.tz * w), (span.width = 2 * m.wide), (span.reach = 1.2);
    }
    return span;
  }
  /** Which strip of the crossing somebody is on, `past` metres beyond the kerb he walks to. */
  private strip(i: number, past: number): number {
    const mouth = this.zebra[i] - this.plan.chains.length * 2;
    if (mouth >= 0) {
      // Strips are counted to the right of the road's own direction, which at its far end comes down the ramp.
      const m = this.plan.mouths![mouth], r = this.spanOf(i), way = (r.x * m.tx + r.z * m.tz) * (m.end ? -1 : 1) > 0 ? 1 : -1;
      return slotOf(this.zebra[i], way, way * (m.wide + past));
    }
    const o = this.pave.sides[this.tside[i]], z = this.zebra[i], c = this.plan.chains[z >> 1], m = c.pts.length, a = c.pts[z & 1 ? m - 2 : 0], b = c.pts[z & 1 ? m - 1 : 1];
    const way = o.nz * (b.x - a.x) - o.nx * (b.z - a.z) > 0 ? 1 : -1;
    return slotOf(z, way, way * (HALF[c.road] + past));
  }
  /** The pavement stops at a bridge's mouth: over its crossing. */
  private mouth(i: number, id: number, way: 1 | -1, to: number) {
    const m = this.plan.mouths![id], d = way * (m.wide + 1.2), off = ZEBRA[0] + 0.5 + this.rand() * (ZEBRA[1] - ZEBRA[0] - 1);
    this.tside[i] = to;
    this.tx[i] = m.x + m.tx * d + m.tz * off;
    this.tz[i] = m.z + m.tz * d - m.tx * off;
    this.zebra[i] = this.plan.chains.length * 2 + id;
    this.mode[i] = Mode.Wait;
    this.until[i] = 0;
  }
  /** At a corner: which piece lies across this street, near this end of it. */
  private over(i: number, k: number, end: 0 | 1): boolean {
    const { sides, along } = this.pave, s = sides[k], c = this.plan.chains[s.chain];
    if (!c || s.block === -2 || this.signals.shut[s.chain * 2 + end]) return false;
    const at = end ? c.length - c.setB - (ZEBRA[0] + ZEBRA[1]) / 2 : c.setA + (ZEBRA[0] + ZEBRA[1]) / 2;
    // A bridge's mouth may lie between here and there.
    if (at < Math.min(s.s0, s.s1) - 6 || at > Math.max(s.s0, s.s1) + 6) return false;
    for (const q of along[s.chain]) {
      const o = sides[q];
      if (o.block === -2 || o.nx * s.nx + o.nz * s.nz > -0.5) continue;
      const lo = Math.min(o.s0, o.s1), hi = Math.max(o.s0, o.s1);
      if (at < lo - 6 || at > hi + 6) continue;
      const t = Math.min(o.len - 0.2, Math.max(0.2, (at - o.s0) * Math.sign(o.s1 - o.s0))), spread = (this.rand() - 0.5) * 2;
      this.tside[i] = q;
      this.tx[i] = o.ax + o.ux * (t + spread) + o.nx * 0.5;
      this.tz[i] = o.az + o.uz * (t + spread) + o.nz * 0.5;
      this.zebra[i] = s.chain * 2 + end;
      this.mode[i] = Mode.Wait;
      this.until[i] = 0;
      return true;
    }
    return false;
  }

  /** `sees`: would this spot be on screen? */
  update(t: number, dt: number, eye: { x: number; y: number; z: number }, agl: number, sees: (x: number, z: number) => boolean) {
    this.plazaTime = t;
    this.crowdLevel = 0;
    for (const stall of this.stalls) {
      const d = Math.hypot(eye.x - stall.x, eye.y - stall.y, eye.z - stall.z);
      this.crowdLevel += .6 * Math.max(0, 1 - d / 55);
    }
    if (agl >= 260 && this.live === 0) return;
    const R = 210, { rand, mode, x, z } = this;
    // Set down somewhere else: the streets there are already full.
    if ((eye.x - this.lastX) ** 2 + (eye.z - this.lastZ) ** 2 > 90 * 90) {
      this.first = true;
      for (let i = 0; i < this.n; i++) this.leave(i);
    }
    (this.lastX = eye.x), (this.lastZ = eye.z);
    // From high up nobody can be made out.
    const here = agl < 260 ? this.n : 0;
    this.close.length = 0;
    this.frame++;
    let tries = this.first ? 24000 : 160;
    const out = (px: number, pz: number) => this.first || !sees(px, pz) || (px - eye.x) ** 2 + (pz - eye.z) ** 2 > 110 * 110;
    for (let i = 0; i < this.n; i++) {
      if (mode[i] === Mode.Away) {
        while (tries > 0 && this.live < here) {
          tries--;
          if (this.appear(i, eye, this.first ? 0 : 25, R, out)) break;
          if (!this.first) break;
        }
        continue;
      }
      const dx = x[i] - eye.x, dz = z[i] - eye.z, d2 = dx * dx + dz * dz;
      if (d2 > (R + 60) ** 2 || !here) {
        this.leave(i);
        continue;
      }
      if (d2 < 40 * 40) {
        this.close.push(i);
        const ear2 = d2 + (eye.y - this.y[i] - 1.5) ** 2;
        this.crowdLevel += .12 * Math.max(0, 1 - ear2 / 1600);
      }
      // Beyond 25 m every other frame will do, beyond 60 every fourth.
      const every = d2 > 60 * 60 ? 4 : d2 > 25 * 25 ? 2 : 1;
      if ((i + this.frame) % every !== 0) continue;
      // The rig uses sin(phase) at the hip: heel strikes alternate at the two stride extremes.
      const canHear = d2 < 110 && this.footfall;
      const onLeft = canHear && Math.cos(this.phase[i]) >= 0;
      this.step(i, t, Math.min(0.15, dt * every), rand);
      if (canHear && (Math.cos(this.phase[i]) >= 0) !== onLeft) {
        const d = Math.hypot(dx, eye.y - this.y[i] - 1, dz);
        if (d < 10) canHear(x[i], z[i], d);
      }
    }
    if (tries < 24000 - 1 || agl < 260) this.first = false;
    this.mingle(dt);
  }

  private step(i: number, t: number, dt: number, rand: () => number) {
    const { x, z, mode, pave, plan, signals, traffic } = this;
    let aimX: number, aimZ: number, speed = this.pace[i], road = false;
    if (mode[i] === Mode.Stand) {
      if (t > this.until[i]) (mode[i] = Mode.Walk), (this.hands[i] = rand() < 0.2 ? 2 : 0);
      this.v[i] = Math.max(0, this.v[i] - 3 * dt);
      this.y[i] = this.h.heightAt(x[i], z[i]) + lift(pave.sides[this.side[i]].block);
      return;
    }
    const s = pave.sides[this.side[i]], way = this.way[i];
    if (mode[i] === Mode.Walk) {
      const along = (x[i] - s.ax) * s.ux + (z[i] - s.az) * s.uz, left = way > 0 ? s.len - along : along;
      if (left < 0.4) {
        const end = s.chain < 0 ? 0 : (way > 0 ? s.s1 > s.s0 : s.s0 > s.s1) ? 1 : 0;
        if (s.block === WALK) return this.onto(i, way > 0 ? s.next : s.prev);
        const gap = s.mouth?.find((m) => m.way === way);
        if (gap) {
          if (s.chain < 0 || rand() > 0.22 || !this.over(i, this.side[i], end as 0 | 1)) this.mouth(i, gap.id, gap.way, way > 0 ? s.next : s.prev);
          return;
        }
        // At the end of a street's side: over it, now and then. (Whoever goes straight on crosses the next one.)
        if (s.chain < 0 || s.len < 8 || rand() > 0.22 || !this.over(i, this.side[i], end as 0 | 1)) {
          const q = way > 0 ? s.next : s.prev, o = pave.sides[q], turned = s.block === -2 ? 1 : way;
          this.side[i] = q;
          this.off[i] = this.lane(i, q, turned);
          if (o.chain >= 0 && o.block !== -2 && o.len > 8 && rand() < 0.62) this.over(i, q, ((turned > 0 ? o.s0 < o.s1 : o.s1 < o.s0) ? 0 : 1) as 0 | 1);
        }
        return;
      }
      if (s.gates) for (const g of s.gates) if (Math.abs(along - g.at) < 1 && rand() < dt * 0.4) return this.onto(i, g.side);
      if (rand() < dt * 0.004) (mode[i] = Mode.Stand), (this.until[i] = t + 4 + rand() * 14), (this.hands[i] = 1);
      const ahead = along + way * 1.6;
      aimX = s.ax + s.ux * ahead + s.nx * this.off[i];
      aimZ = s.az + s.uz * ahead + s.nz * this.off[i];
    } else {
      const o = pave.sides[this.tside[i]], across = this.spanOf(i), width = across.width, bridge = this.zebra[i] - plan.chains.length * 2;
      // How far out from the kerb behind (−) or the kerb ahead.
      const past = (x[i] - this.tx[i]) * across.x + (z[i] - this.tz[i]) * across.z + across.reach;
      if (mode[i] === Mode.Wait) {
        // Up to the kerb, opposite where they are going.
        const gap = width + 0.75 + this.seed[i] * 1.1 + across.reach;
        aimX = this.tx[i] - across.x * gap;
        aimZ = this.tz[i] - across.z * gap;
        const near = Math.hypot(aimX - x[i], aimZ - z[i]);
        if (near < 0.5) {
          speed = 0;
          const chain = this.zebra[i] >> 1, node = bridge >= 0 ? plan.mouths![bridge].node : this.zebra[i] & 1 ? plan.chains[chain].b : plan.chains[chain].a, lit = node >= 0 && signals.has(node);
          // Whatever comes off a bridge has the first phase.
          let go = lit && signals.walk(node, bridge >= 0 ? 0 : signals.phaseOf(chain, node), t);
          if (!lit) {
            const mx = x[i] + (across.x * width) / 2, mz = z[i] + (across.z * width) / 2, m = traffic.near(mx, mz, 26, this.cars);
            go = true;
            for (let k = 0; k < m; k++) if (this.cars[k].speed > 1.5) go = false;
          }
          if (t < traffic.after[this.zebra[i]]) go = false;
          if (go && this.until[i] === 0) this.until[i] = t + rand() * 1.6;
          if (go && t > this.until[i]) {
            mode[i] = Mode.Cross;
            traffic.crossing[(this.slot[i] = this.strip(i, past))]++;
          }
          const want = Math.atan2(-across.z, across.x);
          this.yaw[i] += Math.atan2(Math.sin(want - this.yaw[i]), Math.cos(want - this.yaw[i])) * Math.min(1, dt * 5);
        }
      } else {
        aimX = this.tx[i];
        aimZ = this.tz[i];
        speed *= width > 22 ? 1.35 : 1.1;
        road = past < -0.1 && past > -width;
        const strip = this.strip(i, past);
        if (strip !== this.slot[i]) traffic.crossing[this.slot[i]]--, traffic.crossing[(this.slot[i] = strip)]++;
        if (past > across.reach - 0.2) {
          traffic.crossing[strip]--;
          mode[i] = Mode.Walk;
          this.side[i] = this.tside[i];
          if (bridge >= 0) {
            this.off[i] = this.lane(i, this.side[i], across.x * o.ux + across.z * o.uz > 0 ? 1 : -1);
            return;
          }
          // Mostly straight on: round the corner they have just reached.
          const near = (this.tx[i] - o.ax) * o.ux + (this.tz[i] - o.az) * o.uz < o.len / 2 ? -1 : 1;
          this.off[i] = this.lane(i, this.side[i], rand() < 0.78 ? near : -near);
          return;
        }
      }
    }
    // Round the player.
    const p = this.obstacle;
    let dx = aimX - x[i], dz = aimZ - z[i];
    const l = Math.hypot(dx, dz) || 1;
    (dx /= l), (dz /= l);
    if (p) {
      const ox = p.x - x[i], oz = p.z - z[i], d = Math.hypot(ox, oz) || 1, r = p.r + 0.35;
      if (d < r + 2.2) {
        const front = (ox * dx + oz * dz) / d;
        if (front > 0.2 && speed > 0) {
          // To whichever side is shorter.
          const side = ox * -dz + oz * dx > 0 ? -1 : 1, k = (1 - (d - r) / 2.2) * 1.4;
          (dx += -dz * side * k), (dz += dx * side * k);
          if (d < r + 0.25) speed *= 0.25;
        }
        if (d < r) (x[i] -= (ox / d) * (r - d)), (z[i] -= (oz / d) * (r - d));
      }
    }
    this.v[i] += Math.max(-4 * dt, Math.min(2.2 * dt, speed - this.v[i]));
    if (speed > 0) {
      const want = Math.atan2(-dz, dx), turn = Math.atan2(Math.sin(want - this.yaw[i]), Math.cos(want - this.yaw[i]));
      this.yaw[i] += turn * Math.min(1, dt * 5);
      // Slow for sharp turns.
      if (Math.abs(turn) > 0.9) this.v[i] = Math.min(this.v[i], 0.6);
    }
    const go = this.v[i] * dt;
    x[i] += Math.cos(this.yaw[i]) * go;
    z[i] -= Math.sin(this.yaw[i]) * go;
    this.phase[i] = (this.phase[i] + (go / STRIDE) * 6.2832) % 6.2832;
    this.y[i] = this.h.heightAt(x[i], z[i]) + (road ? ROAD_Y : lift(s.block));
  }

  /** Nobody walks through anybody, near enough to see it. */
  private mingle(dt: number) {
    const { close, x, z, mode } = this, m = Math.min(close.length, 140);
    for (let a = 0; a < m; a++)
      for (let b = a + 1; b < m; b++) {
        const i = close[a], j = close[b], dx = x[j] - x[i], dz = z[j] - z[i], d2 = dx * dx + dz * dz;
        if (d2 > 0.36 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = Math.min(0.02, (0.6 - d) * dt * 3), ux = dx / d, uz = dz / d;
        // Sideways more than back, so that they pass.
        if (mode[i] !== Mode.Stand) (x[i] -= (ux - uz * 0.8) * push), (z[i] -= (uz + ux * 0.8) * push);
        if (mode[j] !== Mode.Stand) (x[j] += (ux - uz * 0.8) * push), (z[j] += (uz + ux * 0.8) * push);
      }
  }

  gather(cam: { x: number; y: number; z: number }, fx: number, fy: number, fz: number, cos: number, k: number) {
    const { x, y, z, crowds } = this;
    // Reserve the few persistent people first so a busy crossing cannot evict them.
    for (let i = 0; i < this.stalls.length; i++) {
      const stall = this.stalls[i], dx = cam.x - stall.x, dz = cam.z - stall.z;
      if (dx * dx + dz * dz > 150 ** 2 || Math.abs(cam.y - stall.y) > 130) continue;
      const put = (x: number, z: number, yaw: number, phase: number, walk: number, seed: number, hands: number) => {
        const dx = x - cam.x, dz = z - cam.z, dy = stall.y + 1 - cam.y, d = Math.hypot(dx, dz, dy);
        if (d > 130 || dx * fx + dz * fz + dy * fy < d * cos - 2) return;
        const crowd = crowds[d * k < LOD[0] ? 0 : d * k < LOD[1] ? 1 : 2], o = crowd.next();
        if (o < 0) return;
        const a = crowd.data;
        a[o] = x; a[o + 1] = this.h.heightAt(x, z) + .20; a[o + 2] = z; a[o + 3] = yaw;
        a[o + 4] = phase; a[o + 5] = walk; a[o + 6] = seed; a[o + 7] = hands;
      };
      const forward = Math.PI + GRID_ANGLE, t = this.plazaTime;
      const facing = dx * dx + dz * dz < 12 ? Math.atan2(-dz, dx) : forward + .12 * Math.sin(t * .64 + i);
      const open = this.stallOpen?.(i) ?? true;
      if (open) put(stall.x, stall.z, facing, t, 0, .254 + i * .213, i === 1 ? 3 : 2);
      // A reader and a visitor waiting beside the window, leaving its centre open.
      for (let side = -1; open && side <= 1; side += 2) {
        const atX = -2.2 * GRID.cos + side * 2.2 * GRID.sin, atZ = -2.2 * GRID.sin - side * 2.2 * GRID.cos;
        put(stall.x + atX, stall.z + atZ, Math.atan2(atZ, -atX), 0, 0, .13 + i * .20 + side * .045, side > 0 ? 1 : 2);
      }
      // Walk the open edge of the plaza, pausing at each end to turn.
      const span = PLAZAS[i].length * .63, cycle = span + 2;
      const tick = (t * 1.18 + i * 9) % (cycle * 2), back = tick >= cycle, leg = tick % cycle;
      const along = (back ? -1 : 1) * (Math.min(leg, span) - span * .5), across = -PLAZAS[i].width / 2 + .1;
      const yaw = GRID_ANGLE + Math.PI / 2 + (back ? Math.PI : 0) + Math.PI * Math.min(1, Math.max(0, leg - span) / 2);
      put(stall.x + along * GRID.sin + across * GRID.cos, stall.z - along * GRID.cos + across * GRID.sin,
        yaw, Math.min(leg, span) * 2 * Math.PI / STRIDE, leg < span ? 1 : 0, .86 - i * .11, 0);
    }
    for (let i = 0; this.live > 0 && i < this.n; i++) {
      if (this.mode[i] === Mode.Away) continue;
      const dx = x[i] - cam.x, dy = y[i] + 0.9 - cam.y, dz = z[i] - cam.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), q = d * k;
      if (q > LOD[2] || (d > 3 && dx * fx + dy * fy + dz * fz < d * cos - 1.2)) continue;
      let l = q < LOD[0] ? 0 : q < LOD[1] ? 1 : 2, o = crowds[l].next();
      while (o < 0 && l < 2) o = crowds[++l].next();
      if (o < 0) continue;
      const a = crowds[l].data;
      (a[o] = x[i]), (a[o + 1] = y[i]), (a[o + 2] = z[i]), (a[o + 3] = this.yaw[i]);
      (a[o + 4] = this.phase[i]), (a[o + 5] = Math.min(1, this.v[i] / 1.1)), (a[o + 6] = this.seed[i]), (a[o + 7] = this.hands[i]);
    }
    for (const c of crowds) c.flush();
  }
  get count() {
    return this.live;
  }
  dispose() {
    for (const c of this.crowds) c.dispose();
    this.material.dispose();
  }
}
