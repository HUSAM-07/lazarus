import { boxFraction, crashDamage, type ShotPoint } from "../car/damage";
import { mulberry32 } from "../../engine/noise";
import { downtown } from "../city/streets";
import { toGrid } from "../layout";
import type { SolidBox } from "../types";
import { POINT, Turn, type Network } from "./network";
import { CYCLE, Lamp, type Signals } from "./signals";

/** Bodies: which mesh, and how big. */
export const enum Model {
  Sedan = 0,
  Suv = 1,
  Van = 2,
  Truck = 3,
  Bus = 4,
  Bike = 5,
}
/** Length, half-width, height, front axle to front bumper, wheelbase (m). */
export const SIZE: readonly { len: number; hw: number; h: number; nose: number; base: number }[] = [
  { len: 4.88, hw: 0.92, h: 1.46, nose: 0.96, base: 2.84 },
  { len: 4.76, hw: 0.94, h: 1.72, nose: 0.92, base: 2.75 },
  { len: 5.9, hw: 1.02, h: 2.55, nose: 1.0, base: 3.72 },
  { len: 7.9, hw: 1.2, h: 3.45, nose: 1.25, base: 4.6 },
  { len: 12.2, hw: 1.28, h: 3.1, nose: 2.65, base: 6.2 },
  { len: 1.8, hw: 0.3, h: 1.75, nose: 0.36, base: 1.05 },
];

/** One car, for whoever wants to bump into it: a box like `SolidBox` (hx along the car), its speed over the ground. */
export interface NearCar {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Turn about +y: the car faces (cos, −sin). */
  angle: number;
  hx: number;
  hz: number;
  height: number;
  /** m/s along its nose. */
  speed: number;
  /** What it looks like, for a mirror. */
  model: Model;
  cab: boolean;
  seed: number;
}
/** Something to brake for: the player's car, or the player. `hx`, `hz`, `angle` sharpen the circle to a box. */
export interface Obstacle {
  x: number;
  z: number;
  r: number;
  vx?: number;
  vz?: number;
  hx?: number;
  hz?: number;
  angle?: number;
}

const CLOSE = 120, NEAR = 450, HOLDS = 4, PLAN = 3;
/** Intelligent Driver Model (Treiber et al. 2000): how hard they pull away and brake, the time they keep, the gap when standing. */
const PULL = 2, BRAKE = 2.8, HEADWAY = 0.95, GAP = 1.7, ROOT = 2 * Math.sqrt(PULL * BRAKE);
/** A car going round something moves this far sideways for each metre ahead. */
const SWERVE = 0.75;
/** Front axle to back bumper. */
const TAIL = SIZE.map((g) => g.len - g.nose);

/** A crossing in strips of 2.75 m, for each way of walking: how many people are on each. */
const SLOTS = 16;
export const slotOf = (zebra: number, way: number, at: number) => zebra * SLOTS + (way > 0 ? SLOTS / 2 : 0) + Math.max(0, Math.min(SLOTS / 2 - 1, Math.floor((at + 11) / 2.75)));

/**
 * Every moving vehicle in the city, always. Those near the camera move every frame, those beyond 120 m some twenty times
 * a second, those beyond 450 m four times, and all are drawn where they will have got to. Nothing appears or vanishes in view and nothing is allocated.
 */
export class Traffic {
  count = 0;
  /** Middle of the car on the road, which way it faces, its slope and speed. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly yaw: Float32Array;
  readonly pitch: Float32Array;
  readonly v: Float32Array;
  /** 0 intact, 1 immobilized. The same value deforms every mesh LOD. */
  readonly damage: Float32Array;
  readonly model: Uint8Array;
  /** 1: a yellow cab. */
  readonly cab: Uint8Array;
  /** 0..1: colour and trim. */
  readonly seed: Float32Array;
  /** 1 braking · 2 left indicator · 4 right indicator. */
  readonly lamps: Uint8Array;
  /** Metres driven: turns the wheels. */
  readonly odo: Float32Array;
  /** When it was last moved (s). */
  readonly moved: Float32Array;
  /** People on each strip (`slotOf`) of each crossing (chain · 2 + end, then the mouths of the bridges): turning cars wait for them. */
  readonly crossing: Uint8Array;
  /** Per crossing: until when nobody new steps onto it, because a car has been kept waiting by those before. */
  readonly after: Float32Array;
  obstacle: Obstacle | null = null;
  parked: readonly SolidBox[] = [];
  /** Counters for tests. */
  readonly stats = { respawned: 0, moved: 0, shifted: 0 };

  /** Link each car is on, and how far along it its front axle is. */
  readonly link: Int32Array;
  readonly s: Float32Array;
  private seg: Int32Array;
  /** Neighbours in the queue on a link; the last car on each link; the last to leave each lane. */
  private ahead: Int32Array;
  private behind: Int32Array;
  private last: Int32Array;
  private lastOut: Int32Array;
  /** A car on its way out of a lane sideways: it still blocks it. */
  private leaving: Int32Array;
  /** The next paths, and how many of them are booked. */
  private plan: Int32Array;
  private booked: Uint8Array;
  /** Paths a car still covers, until it has driven so far. */
  private holdPath: Int32Array;
  private holdUntil: Float32Array;
  private busy: Uint8Array;
  /** Who goes next at each junction, for as long as they keep asking. */
  private claim: Int32Array;
  private claimEnd: Float32Array;
  /** How much each lane pulls in those who come back, 0..1: Midtown stays the fullest. */
  private draw = new Float32Array(0);
  /** Share of the usual traffic a lane gets: less where every way on is only a few car lengths long. */
  private ease = new Float32Array(0);
  /** Per lane: the car a place is kept for, and until when. */
  private kept: Int32Array;
  private keptEnd: Float32Array;
  /** Metres of cars on their way into each lane. */
  private inbound: Float32Array;
  private rx: Float32Array;
  private rz: Float32Array;
  private lat: Float32Array;
  private pace: Float32Array;
  private wait: Float32Array;
  private stun: Float32Array;
  private limbo: Uint8Array;
  /** Going round something: how far to the right of its path a car wants to be, how long it has stood there, how much of it has dissolved. */
  private aim: Float32Array;
  private stuck: Float32Array;
  private gone: Float32Array;
  /** Seconds it has stood, for whatever reason. */
  private still: Float32Array;
  /** Who is going round something: the others mind them. */
  private wide: number[] = [];
  private close: Int32Array;
  private closeCount = 0;
  /** The car being driven is out of sight. */
  private away = false;
  /** Lanes of the raised roads, and when each is next due a car. */
  private raised: number[] = [];
  private due: number[] = [];
  private pass: number[] = [];
  private foot: number[] = [];
  private frame = 0;
  /** The last update (s), and the usual time between two. */
  private now = 0;
  private beat = 1 / 60;
  private rand = mulberry32(2025);
  private eye = { x: 1e9, z: 1e9 };
  private primary = { x: 0, z: 0, hx: 0, hz: 0, c: 1, s: 0, vx: 0, vz: 0, on: false };
  private stationary = { ...this.primary, on: true };
  private box = this.primary;

  constructor(private net: Network, private signals: Signals, _chains: number, private max: number) {
    const n = max;
    const f = (size = n) => new Float32Array(size), i = (size = n) => new Int32Array(size).fill(-1), b = (size = n) => new Uint8Array(size);
    (this.damage = f()), (this.x = f()), (this.y = f()), (this.z = f()), (this.yaw = f()), (this.pitch = f()), (this.v = f()), (this.seed = f()), (this.odo = f()), (this.moved = f());
    (this.model = b()), (this.cab = b()), (this.lamps = b()), (this.booked = b()), (this.limbo = b());
    (this.s = f()), (this.rx = f()), (this.rz = f()), (this.lat = f()), (this.pace = f()), (this.wait = f()), (this.stun = f()), (this.aim = f()), (this.stuck = f()), (this.gone = f()), (this.still = f());
    (this.link = i()), (this.seg = i()), (this.ahead = i()), (this.behind = i()), (this.close = i());
    (this.last = i(net.count)), (this.lastOut = i(net.lanes)), (this.leaving = i(net.lanes)), (this.plan = i(n * PLAN)), (this.holdPath = i(n * HOLDS)), (this.holdUntil = f(n * HOLDS));
    (this.busy = b(net.count - net.lanes)), (this.claim = i(net.node.reduce((m, v) => Math.max(m, v), 0) + 1)), (this.claimEnd = f(this.claim.length)), (this.inbound = f(net.lanes)), (this.kept = i(net.lanes)), (this.keptEnd = f(net.lanes)), (this.crossing = b(net.crossings * SLOTS)), (this.after = f(net.crossings));
  }
  /** Put them on the road. */
  async fill(breathe: () => Promise<void>) {
    const { net } = this, spots = await this.spread(this.max, breathe);
    await breathe();
    this.count = spots.length;
    for (const [k, p] of spots.entries()) {
      if (k % 1500 === 1499) await breathe();
      this.model[k] = p.model;
      this.cab[k] = p.cab ? 1 : 0;
      this.seed[k] = this.rand();
      this.pace[k] = 0.88 + 0.22 * this.rand();
      this.put(k, p.link, p.s);
      this.v[k] = net.speed[p.link] * 0.6;
    }
  }

  /** Where everybody starts: thick in Manhattan, thin outside, and on the raised roads no more than the lights at their ends let through. */
  private async spread(max: number, breathe: () => Promise<void>) {
    const { net, rand } = this, out: { link: number; s: number; model: Model; cab: boolean }[] = [], spacing = new Float32Array(net.lanes);
    let total = 0, busiest = 1e9;
    for (let l = 0; l < net.lanes; l++) if (net.road[l] === 3 && !net.bike[l] && net.length[l] > 300) this.raised.push(l), this.due.push(rand() * 30);
    // How much a raised lane can pass on: lanes that begin where it ends, shared with the lanes beside it.
    const ends = new Map<number, Set<number>>(), foot = (l: number) => net.node[net.outs[net.outFrom[l]]] ?? -1;
    for (const l of this.raised) {
      const to = ends.get(foot(l)) ?? new Set<number>();
      ends.set(foot(l), to);
      for (let k = net.outFrom[l]; k < net.outFrom[l + 1]; k++) if (net.turn[net.outs[k]] !== Turn.Back) to.add(net.lane[net.outs[k]]);
    }
    const shared = new Set<number>(); // where cars from an ordinary street go straight on as well
    for (let p = net.lanes; p < net.count; p++) if (net.turn[p] === Turn.Ahead && net.road[net.into[p]] !== 3) shared.add(net.lane[p]);
    this.pass = this.raised.map((l) => {
      let free = 0;
      for (const o of ends.get(foot(l))!) free += shared.has(o) ? 0.5 : 1;
      return Math.max(0.2, Math.min(1, 0.4 * free - 0.2));
    });
    this.foot = this.raised.map(foot);
    // A lane is as good as the lanes after it: 35 m between two lights take four cars a minute.
    const after = (l: number, f: (o: number) => number) => {
      let sum = 0, n = 0;
      for (let k = net.outFrom[l]; k < net.outFrom[l + 1]; k++) (sum += f(net.lane[net.outs[k]])), n++;
      return n ? sum / n : 1;
    };
    const next = Float32Array.from({ length: net.lanes }, (_, l) => after(l, (o) => (!net.short[o] && net.length[o] < 35 ? 0.35 : 1)));
    // And as good as its share of them: four lanes of Broadway that all end in two of 37th Street get half the cars.
    const feeders = new Uint8Array(net.lanes);
    for (let p = net.lanes; p < net.count; p++) if (net.turn[p] !== Turn.Back) feeders[net.lane[p]]++;
    const share = (l: number) => {
      let sum = 0, on = 0.5; // where a street ends everybody has to turn, into an avenue that is full already
      for (let k = net.outFrom[l]; k < net.outFrom[l + 1]; k++) {
        const p = net.outs[k];
        if (net.turn[p] !== Turn.Back) sum += 1 / feeders[net.lane[p]];
        if (net.turn[p] === Turn.Ahead) on = 1;
      }
      return Math.min(1, sum) * on;
    };
    // Some streets only lead on across a second junction a few metres further, where the other road has its green whenever they have theirs
    // (Broadway before Herald Square, Essex Street). Whoever drives in stands for minutes, so nobody does, nor into what only leads there.
    const both = (p: number, q: number) => {
      let n = 0;
      for (let s = 0; s < CYCLE; s++) if (this.signals.lamp(net.node[p], net.phase[p], s) === Lamp.Green && this.signals.lamp(net.node[q], net.phase[q], s + 3) === Lamp.Green) n++;
      return n;
    };
    const blind = new Uint8Array(net.lanes);
    for (let l = 0, round = 0; round < 3; ++l === net.lanes && ((l = 0), round++)) {
      if (l % 6000 === 0) await breathe();
      if (blind[l] || net.short[l] || net.road[l] === 3) continue;
      let ways = 0;
      for (let k = net.outFrom[l]; k < net.outFrom[l + 1] && !ways; k++) {
        const p = net.outs[k], o = net.lane[p];
        if (net.turn[p] === Turn.Back || blind[o]) continue;
        if (!net.short[o] || net.phase[p] === 255) ways++;
        else for (let m = net.outFrom[o]; m < net.outFrom[o + 1] && !ways; m++) {
          const q = net.outs[m];
          if (!blind[net.lane[q]] && (net.phase[q] === 255 || both(p, q) >= 6)) ways++;
        }
      }
      if (!ways && net.outFrom[l] < net.outFrom[l + 1]) blind[l] = 1;
    }
    this.ease = next.map((v, l) => v * (0.4 + 0.6 * after(l, (o) => next[o])) * Math.max(0.2, share(l) * (net.short[l] ? 1 : after(l, (o) => (net.short[o] ? share(o) : 1)))) * (blind[l] ? 1e-4 : 1));
    // The middle lanes of an avenue only lead straight on. Where it ends (Sixth Avenue at the Park) thinning the last block is not
    // enough: everybody in the blocks before has to come through it. Block by block back from there: 0.2, 0.32, 0.42, 0.51 and so on.
    for (let round = 0; round < 8; round++) for (let l = 0; l < net.lanes; l++) {
      if (net.road[l] === 0 && net.outFrom[l + 1] - net.outFrom[l] === 1) this.ease[l] = Math.min(this.ease[l], 0.15 + 0.85 * this.ease[net.lane[net.outs[net.outFrom[l]]]]);
    }
    for (let l = 0; l < net.lanes; l++) {
      if (l % 5000 === 4999) await breathe();
      if (net.short[l]) continue;
      const g = toGrid(net.mid[l * 2], net.mid[l * 2 + 1]), island = g.e > -1100 && g.e < 1300 && g.s > 0 && g.s < 10500, r = net.road[l];
      spacing[l] = net.bike[l] ? 210 : r === 3 ? 140 / (this.pass[this.raised.indexOf(l)] ?? 1) : [46, 60, 150][r] * (!island ? 2.8 : 0.5 + Math.min(1.3, 0.55 * downtown(net.mid[l * 2], net.mid[l * 2 + 1]) ** 2));
      if (r < 3) spacing[l] /= this.ease[l];
      busiest = Math.min(busiest, spacing[l]);
      total += net.length[l] / spacing[l];
    }
    const thin = Math.max(1, total / max);
    // The raised roads start thin, so that no lump of cars arrives at their lights at once, but are fed like an avenue or they run empty.
    this.draw = spacing.map((v, l) => (v ? busiest / (net.road[l] === 3 && !net.bike[l] ? v * 0.4 : v) : 0));
    for (let l = 0; l < net.lanes; l++) {
      if (l % 4000 === 0) await breathe();
      const gap = spacing[l] * thin, r = net.road[l], g = toGrid(net.mid[l * 2], net.mid[l * 2 + 1]);
      const cabs = r === 3 ? 0.18 : g.e > -1100 && g.e < 1300 && g.s > 0 && g.s < 7000 ? 0.62 : 0.08;
      for (let s = net.length[l] - 1 - rand() * gap; gap && s > 5; ) {
        const k = rand(), model = net.bike[l] ? Model.Bike : r < 2 && net.right[l] < 0 && k < 0.055 ? Model.Bus : k < 0.12 ? Model.Truck : k < 0.21 ? Model.Van : k < 0.55 ? Model.Suv : Model.Sedan, z = SIZE[model];
        if (s - z.len < 1) break;
        out.push({ link: l, s: s - z.nose, model, cab: rand() < cabs && model < 2 });
        s -= z.len + GAP + 2 + gap * (0.15 + 1.65 * rand() * rand());
      }
    }
    // Over the limit: leave some out evenly.
    return out.length <= max ? out : out.filter((_, i) => Math.floor((i * max) / out.length) !== Math.floor(((i + 1) * max) / out.length));
  }

  // ---------------------------------------------------------------- queues

  private join(i: number, l: number) {
    const j = this.last[l];
    this.ahead[i] = j;
    this.behind[i] = -1;
    if (j >= 0) this.behind[j] = i;
    this.last[l] = i;
    this.link[i] = l;
    this.seg[i] = this.net.from[l];
  }
  private part(i: number) {
    const a = this.ahead[i], b = this.behind[i];
    if (a >= 0) this.behind[a] = b;
    if (b >= 0) this.ahead[b] = a;
    else this.last[this.link[i]] = a;
    this.ahead[i] = this.behind[i] = -1;
  }
  /** Set a car down at the back of a lane, its front axle `s` along. */
  private put(i: number, l: number, s: number) {
    this.join(i, l);
    this.damage[i] = 0;
    this.s[i] = s;
    this.booked[i] = 0;
    this.wait[i] = this.lat[i] = this.aim[i] = this.stuck[i] = this.gone[i] = this.still[i] = this.stun[i] = 0;
    this.plan[i * PLAN] = this.pick(i, l);
    this.locate(i, true);
  }
  /** How many lanes live off this one: itself and those beside it that no road leads into. */
  private fan(l: number): number {
    const { left, right, open } = this.net;
    let n = 1;
    for (let k = left[l]; k >= 0 && open[k] & 1; k = left[k]) n++;
    for (let k = right[l]; k >= 0 && open[k] & 1; k = right[k]) n++;
    return n;
  }
  /** Choose a way on from a lane, or −1 where there is none. */
  private pick(i: number, l: number): number {
    const { outs, outFrom, turn, road, lane } = this.net, side = road[l] === 0 ? 0.13 : 0.2, bus = this.model[i] === Model.Bus;
    let sum = 0, best = -1;
    for (let k = outFrom[l]; k < outFrom[l + 1]; k++) {
      // One lane is the way in to all two or three of a bridge, and with few turning into it the bridge would look shut.
      const o = lane[outs[k]], t = turn[outs[k]], up = road[l] !== 3 && road[o] === 3 ? 2 * this.fan(o) : this.ease[o];
      // Who can see a street full to its middle takes another.
      const j = this.last[o], full = j >= 0 && this.v[j] < 1 && this.s[j] < 0.5 * this.net.length[o] ? 0.12 : 1;
      const w = full * up * (t === Turn.Ahead ? 1 : bus || t === Turn.Back ? 0.01 : t === Turn.Right ? side : side * 0.7);
      sum += w;
      if (this.rand() * sum < w) best = outs[k];
    }
    return best;
  }

  // ---------------------------------------------------------------- junctions

  /** Book the way through the next junction, and through any lane beyond that is too short to stop in. */
  private book(i: number, l: number, t: number, standing: boolean): boolean {
    const { net, plan, busy } = this, base = i * PLAN, len = SIZE[this.model[i]].len;
    let n = 0, lane = l, lit = false;
    while (n < PLAN) {
      const p = plan[base + n];
      if (p < 0) break;
      const ph = net.phase[p], z = net.zebra[p], q = p - net.lanes;
      // Two junctions with no room to stop between them are one: the first light decides. Both green at once may never happen.
      if (ph !== 255 && !lit) {
        lit = true;
        const lamp = this.signals.lamp(net.node[p], ph, t);
        // Whoever has been waiting to turn goes on the amber, as they do.
        // A light behind another junction must still be green when we get there, or we stand in the way of those who go next.
        if (n > 0 && this.signals.lamp(net.node[p], ph, t + 5) !== Lamp.Green) return false;
        // And whoever has stood at the line for 40 s without getting through his green clears the junction in the 6 s after it, if the
        // way is free: the next one would come 40 s later.
        const late = standing && n === 0 && this.still[i] > 40 && this.signals.lamp(net.node[p], ph, t - 6) === Lamp.Green;
        if (!late && (lamp === Lamp.Red || (lamp === Lamp.Amber && !(standing && net.turn[p] !== Turn.Ahead)))) {
          if (standing && n === 0) {
            this.keep(i, net.lane[p], t);
            // The first at the line turns before the crowd steps off. After it he would stand there for the whole green of a street,
            // 20 s, and everybody behind him with him.
            if (z >= 0 && this.still[i] > 10) this.after[z] = t + 3;
          }
          return false;
        }
      }
      const over = net.over[p];
      if (over >= 0 && this.walked(over, net.overAt[p])) {
        if (standing && this.wait[i] > 5) this.after[over] = t + 3;
        return false;
      }
      if (z >= 0 && this.walked(z, net.zebraAt[p])) {
        // People come one by one and would never leave a gap; on an avenue those of one green take up all of it. Whoever stood at
        // the kerb when it began has gone after 5 s.
        if (standing && this.wait[i] > 5 && (ph === 255 || this.still[i] > 55 || this.signals.lamp(net.node[p], ph, t - 5) === Lamp.Green)) this.after[z] = t + 3;
        return false;
      }
      const claim = this.claim[net.node[p]], held = claim >= 0 && claim !== i && this.claimEnd[net.node[p]] > t ? plan[claim * PLAN] - net.lanes : -1;
      for (let k = net.hitFrom[q], e = net.hitFrom[q + 1]; k < e; k++) {
        const h = net.hits[k];
        if (h === held) return false;
        if (!busy[h]) continue;
        // A steady stream across its way would keep it here for ever: after six seconds it is next, before anybody who has stood for less long.
        if (standing && this.wait[i] > 6 && (claim < 0 || claim === i || this.claimEnd[net.node[p]] <= t || this.still[i] > this.still[claim] + 15)) (this.claim[net.node[p]] = i), (this.claimEnd[net.node[p]] = t + 0.5);
        return false;
      }
      lane = net.lane[p];
      n++;
      if (!net.short[lane]) break;
      if (n < PLAN) plan[base + n] = this.pick(i, lane);
    }
    if (!n) return false;
    // Never stop in the box: there must be room on the far side.
    const first = this.kept[lane], other = first >= 0 && first !== i && this.keptEnd[lane] > t;
    if (this.room(lane) - this.inbound[lane] < len + 1.5 + (other ? SIZE[this.model[first]].len + 2 : 0)) {
      if (standing) this.keep(i, lane, t);
      // Half a minute before a street that stays full: take another way out.
      if (standing && this.still[i] > 25 && this.rand() < 0.05) plan[base] = this.pick(i, l);
      return false;
    }
    if (first === i) this.kept[lane] = -1;
    // They wait until he is over their crossing.
    const turn = plan[base], over = net.zebra[turn];
    if (standing && over >= 0 && this.after[over] > t) this.after[over] = t + 4;
    for (let k = 0; k < n; k++) busy[plan[base + k] - net.lanes]++;
    this.inbound[lane] += len + 2;
    this.booked[i] = n;
    return true;
  }
  /**
   * An avenue fills its next block in every green and would leave the side street nothing. Who has stood 8 s has his own length kept
   * there, at a red light too: by the time it is green the block is full, and he would wait another minute.
   */
  private keep(i: number, lane: number, t: number) {
    const k = this.kept[lane];
    if (this.still[i] > 8 && (k < 0 || k === i || this.keptEnd[lane] <= t || this.still[i] > this.still[k])) (this.kept[lane] = i), (this.keptEnd[lane] = t + 5);
  }
  /** Is anybody on the crossing in this lane, or about to walk into it? Waiting until all 22 m of an avenue are empty would mean never. */
  private walked(z: number, at: number): boolean {
    const up = slotOf(z, 1, at), down = slotOf(z, -1, at), middle = z * SLOTS + SLOTS / 2;
    for (let k = 0; k <= 3; k++) if ((up - k >= middle && this.crossing[up - k]) || (down + k < middle && this.crossing[down + k])) return true;
    return false;
  }
  /** Metres free at the start of a lane once those driving in it have closed up behind the first who stands, or at its end. */
  private room(l: number): number {
    const { s, v, model } = this;
    let taken = 0, j = this.last[l];
    for (let k = 0; j >= 0; j = this.ahead[j], k++) {
      if (v[j] < 2.5 || k > 9) return s[j] - TAIL[model[j]] - taken;
      taken += SIZE[model[j]].len + 2;
    }
    return this.net.length[l] + (taken ? 0 : 8) - taken;
  }
  private hold(i: number, path: number, until: number) {
    for (let k = i * HOLDS; k < (i + 1) * HOLDS; k++)
      if (this.holdPath[k] < 0) {
        this.holdPath[k] = path;
        this.holdUntil[k] = until;
        return;
      }
  }
  private release(i: number, all: boolean) {
    for (let k = i * HOLDS; k < (i + 1) * HOLDS; k++)
      if (this.holdPath[k] >= 0 && (all || this.odo[i] > this.holdUntil[k])) {
        this.busy[this.holdPath[k] - this.net.lanes]--;
        this.holdPath[k] = -1;
      }
  }

  // ---------------------------------------------------------------- driving

  update(t: number, eye: { x: number; z: number }) {
    const { count, x, z, moved } = this;
    // Every how many frames, whatever the frame rate.
    this.beat += (Math.min(0.1, Math.max(0.004, t - this.now)) - this.beat) * 0.1;
    this.now = t;
    const some = Math.max(1, Math.min(4, Math.round(0.05 / this.beat))), few = Math.max(1, Math.min(24, Math.floor(0.26 / this.beat))), f = ++this.frame;
    this.eye.x = eye.x;
    this.eye.z = eye.z;
    this.sight();
    this.closeCount = this.stats.moved = 0;
    this.feed(t);
    for (let i = 0; i < count; i++) {
      const dx = x[i] - eye.x, dz = z[i] - eye.z, d = dx * dx + dz * dz;
      this.away = d > NEAR * NEAR;
      if (d < CLOSE * CLOSE) this.close[this.closeCount++] = i;
      else if ((i + f) % (this.away ? few : some) !== 0) continue;
      const dt = Math.min(0.3, Math.max(0, t - moved[i]));
      moved[i] = t;
      if (this.limbo[i]) this.respawn(i);
      else if (this.damage[i] >= 1) {
        // Keep its place in the queue. The usual off-screen tow releases every reservation.
        if (this.away && (this.still[i] += dt) > 25) this.vanish(i);
      } else if (dt > 0) this.drive(i, dt, t);
      this.stats.moved++;
    }
  }

  /** The obstacle as a box. */
  private sight() {
    const o = this.obstacle, b = this.primary;
    b.on = !!o;
    if (!o) return;
    (b.x = o.x), (b.z = o.z), (b.vx = o.vx ?? 0), (b.vz = o.vz ?? 0);
    const v = Math.hypot(b.vx, b.vz);
    if (o.angle !== undefined) (b.c = Math.cos(o.angle)), (b.s = -Math.sin(o.angle));
    else if (v > 0.8) (b.c = b.vx / v), (b.s = b.vz / v);
    b.hx = o.hx ?? o.r;
    b.hz = o.hz ?? Math.min(o.r, 1);
  }

  private parkedSight(b: SolidBox) {
    const p = this.stationary;
    p.x = b.x; p.z = b.z; p.hx = b.hx; p.hz = b.hz;
    p.c = Math.cos(b.angle); p.s = -Math.sin(b.angle);
    this.box = p;
  }

  /** Reuse the driver's path test for abandoned cars, including the existing braking and overtaking model. */
  private obstacleGap(i: number, far: number, halfWidth: number) {
    this.box = this.primary;
    let gap = this.box.on ? this.look(i, far, halfWidth, this.aim[i]) : 1e9;
    let closest: SolidBox | undefined;
    for (const car of this.parked) {
      const reach = far + car.hx + 9;
      if (Math.abs(this.y[i]-car.y0)>3 || (this.x[i]-car.x)**2 + (this.z[i]-car.z)**2 > reach*reach) continue;
      this.parkedSight(car);
      const other = this.look(i, far, halfWidth, this.aim[i]);
      if (other < gap) { gap = other; closest = car; }
    }
    if (closest) this.parkedSight(closest);
    else this.box = this.primary;
    return gap;
  }

  /** (gap wanted / gap there)²: the braking half of the driver model. */
  private press(gap: number, v: number, vl: number): number {
    const q = (GAP + Math.max(0, v * HEADWAY + (v * (v - vl)) / ROOT)) / Math.max(gap, 0.05);
    return q * q;
  }

  private drive(i: number, dt: number, t: number) {
    const { net, s, link, plan } = this, model = this.model[i], size = SIZE[model], nose = size.nose, speed = this.v[i], L = link[i];
    let v0 = net.speed[L] * this.pace[i] * (1 - 0.45 * this.damage[i]), slow = 0, signal = 0, blocked = 1e9;
    // Look down the road: along this link and the booked ones after it, to the first car or stop line. base: from my bumper to the start of the link.
    let base = -(s[i] + nose), j = this.ahead[i], k = 0;
    const lone = j < 0;
    for (let at = L, hop = 0; hop < 7; hop++) {
      if (j >= 0) {
        blocked = base + s[j] - TAIL[this.model[j]];
        slow = Math.max(slow, this.press(blocked, speed, this.v[j]));
        break;
      }
      base += net.length[at];
      if (base > 75) break;
      if (at >= net.lanes) at = net.lane[at];
      else {
        if (k >= this.booked[i]) {
          if (at !== L || plan[i * PLAN] < 0) break;
          if (base < 40) signal = net.turn[plan[i * PLAN]];
          if (base > (speed * speed) / 4.8 + speed * 0.35 + 2.5) {
            // Not yet: but coast up to a turn at its own pace.
            v0 = Math.min(v0, Math.sqrt(net.speed[plan[i * PLAN]] ** 2 + 3.4 * base));
            break;
          }
          // Turning round at the end of a raised road they cross each other's way, one at a time: with nobody near they just leave.
          if (this.away && net.road[L] === 3 && net.turn[plan[i * PLAN]] === Turn.Back && base < 20) return this.vanish(i);
          if (!this.book(i, L, t, speed < 0.6 && base < 4)) {
            slow = Math.max(slow, this.press(base + GAP * 0.85, speed, 0));
            // Tired of waiting: try another way.
            if (speed < 0.5 && (this.wait[i] += dt) > 45) {
              // Out of sight, a car stuck that long turns up somewhere quieter: jams never spread through the city.
              if (this.away) return this.vanish(i);
              plan[i * PLAN] = this.pick(i, L);
              this.wait[i] = 20;
            }
            break;
          }
          this.wait[i] = 0;
        }
        at = plan[i * PLAN + k++];
        v0 = Math.min(v0, Math.sqrt(net.speed[at] ** 2 + 3.4 * Math.max(0, base)));
        if (base < 40 && net.turn[at] !== Turn.Ahead) signal = net.turn[at];
      }
      j = this.last[at];
    }
    if (L >= net.lanes) signal = net.turn[L] || signal;
    else if (lone) {
      // Someone who left this lane by another path may still have their tail in it.
      const o = this.lastOut[L];
      if (o >= 0 && o !== i && link[o] >= net.lanes && net.into[link[o]] === L) slow = Math.max(slow, this.press(net.length[L] + s[o] - TAIL[this.model[o]] - s[i] - nose, speed, this.v[o]));
    }
    if (L < net.lanes && this.leaving[L] >= 0) {
      const o = this.leaving[L], gone = link[o] !== net.left[L] && link[o] !== net.right[L];
      if (gone || Math.abs(this.lat[o]) < 1.1) this.leaving[L] = -1;
      else if (o !== i && s[o] > s[i]) slow = Math.max(slow, this.press(s[o] - TAIL[this.model[o]] - s[i] - nose, speed, this.v[o]));
    }
    if (this.primary.on || this.parked.length || this.aim[i] !== 0) {
      const g = this.obstacleGap(i, 6 + speed * 3.2, size.hw), b = this.box;
      if (g < 1e8) {
        blocked = Math.min(blocked, g);
        slow = Math.max(slow, this.press(g, speed, Math.max(0, b.vx * Math.cos(this.yaw[i]) - b.vz * Math.sin(this.yaw[i]))));
      }
      if (g < 9 && speed < 0.5 && b.vx * b.vx + b.vz * b.vz < 0.25) {
        // At a red light everybody waits; anywhere else three seconds is enough.
        if (!this.red(i, L, t)) this.stuck[i] += dt;
        if (this.stuck[i] > 3 && this.rand() < dt * 5) this.dodge(i, size);
        // No way round for a quarter of a minute: give up, so that the street behind never locks.
        if (this.stuck[i] > 15 && (this.gone[i] += dt * 0.8) >= 1) return this.vanish(i);
      } else if (speed > 1.5) this.stuck[i] = 0;
      // Out of its lane and held up by somebody else: that must not last either.
      else if (this.aim[i] !== 0 && speed < 0.5 && (this.stuck[i] += dt) > 15 && (this.gone[i] += dt * 0.8) >= 1) return this.vanish(i);
      if (this.aim[i] !== 0 && this.past(i, size)) {
        this.aim[i] = 0;
        this.wide.splice(this.wide.indexOf(i), 1);
      }
    }
    // Nobody stands for over a minute, unless somebody is there to see it dissolve.
    if (speed > 0.3) this.still[i] = 0;
    else if ((this.still[i] += dt) > 60) {
      const dx = this.x[i] - this.eye.x, dz = this.z[i] - this.eye.z;
      if (dx * dx + dz * dz > 250 * 250 && (this.gone[i] += dt * 0.8) >= 1) return this.vanish(i);
    }
    if (this.gone[i] > 0 && this.stuck[i] <= 15 && this.still[i] <= 60) this.gone[i] = Math.max(0, this.gone[i] - dt);
    if (this.wide.length) slow = Math.max(slow, this.mind(i, size, speed));
    if (this.stun[i] !== 0) {
      if (this.stun[i] > 0) slow = 99;
      if ((this.stun[i] -= dt) < -5) this.stun[i] = 0;
    }

    const r = speed / Math.max(v0, 0.5), a = Math.max(-8.5, PULL * (model === Model.Bus || model === Model.Truck ? 0.65 : 1) * (1 - r * r * r * r - slow));
    let nv = speed + a * dt, step = (speed + nv) * 0.5 * dt;
    if (nv < 0) (nv = 0), (step = (speed * speed) / (-2 * a));
    this.v[i] = nv;
    this.lamps[i] = (a < -0.7 || nv < 0.2 ? 1 : 0) | (signal === Turn.Left ? 2 : signal === Turn.Right ? 4 : 0);
    s[i] += step;
    this.odo[i] += step;
    const off = this.lat[i] - this.aim[i];
    if (off !== 0) this.lat[i] -= Math.sign(off) * Math.min(Math.abs(off), (this.aim[i] !== 0 ? SWERVE : Math.min(0.45, 2.2 / nv)) * nv * dt);
    else if (this.aim[i] !== 0) blocked = 1e9;
    else if (L < net.lanes && blocked > 3.2 && blocked < 16 && !this.booked[i] && nv < v0 * 0.4) this.shift(i, L);
    // Where the road widens the new lane has nobody driving into it: two in three move over, one of them further still.
    else if (L < net.lanes && s[i] < 170 && !this.booked[i] && speed > 3) {
      const l = net.left[L], r = net.right[L], u = (this.seed[i] * 7.31) % 1;
      if ((l >= 0 && net.open[l] & 1) || (r >= 0 && net.open[r] & 1)) if (u > (net.open[L] & 1 ? 0.67 : 0.33)) this.shift(i, L, l >= 0 && net.open[l] & 1 ? l : r);
    }

    while (s[i] > net.length[link[i]]) {
      const l = link[i], o = i * PLAN;
      if (l < net.lanes && !this.booked[i]) {
        if (plan[o] < 0) return this.vanish(i);
        s[i] = net.length[l];
        this.v[i] = 0;
        break;
      }
      s[i] -= net.length[l];
      this.part(i);
      if (l < net.lanes) {
        const p = plan[o];
        this.lastOut[l] = i;
        (plan[o] = plan[o + 1]), (plan[o + 1] = plan[o + 2]);
        this.booked[i]--;
        this.join(i, p);
        this.hold(i, p, this.odo[i] - s[i] + net.length[p] + TAIL[model]);
      } else {
        const to = net.lane[l];
        this.join(i, to);
        if (!this.booked[i]) (this.inbound[to] -= size.len + 2), (plan[o] = this.pick(i, to));
      }
    }
    this.release(i, false);
    this.locate(i, false);
  }

  /** Is the light at the end of its lane against it? */
  private red(i: number, l: number, t: number): boolean {
    const p = this.plan[i * PLAN];
    if (l >= this.net.lanes || p < 0 || this.booked[i] || this.net.length[l] - this.s[i] > 45) return false;
    const ph = this.net.phase[p];
    return ph !== 255 && this.signals.lamp(this.net.node[p], ph, t) !== Lamp.Green;
  }
  /** Find a way round: the smallest step aside that is clear of the obstacle and of everybody else. */
  private dodge(i: number, size: (typeof SIZE)[number]) {
    const was = this.aim[i];
    for (const d of [1.4, 2.1, 2.8, 3.5, 4.3, 5.2, 6.2]) for (const side of [-1, 1]) {
      const a = d * side;
      if (a === was || Math.abs(a - this.lat[i]) < 0.3 || this.look(i, 15 + size.len * 0.5, size.hw, a) < 1e8 || !this.free(i, size, a)) continue;
      this.aim[i] = a;
      if (was === 0) this.wide.push(i);
      return;
    }
  }
  /** Nobody in the strip between where it is and `a` to its right, for a car's length and a half ahead. */
  private free(i: number, size: (typeof SIZE)[number], a: number): boolean {
    const c = Math.cos(this.yaw[i]), e = -Math.sin(this.yaw[i]), lo = Math.min(0, a - this.lat[i]) - size.hw - 0.25, hi = Math.max(0, a - this.lat[i]) + size.hw + 0.25;
    for (let k = 0; k < this.closeCount; k++) {
      const j = this.close[k];
      if (j === i || this.limbo[j]) continue;
      const o = SIZE[this.model[j]], dx = this.x[j] - this.x[i], dz = this.z[j] - this.z[i], u = dx * c + dz * e, w = dz * c - dx * e;
      const turn = Math.abs(Math.sin(this.yaw[j] - this.yaw[i])), hu = (o.len / 2) * Math.sqrt(1 - turn * turn) + o.hw * turn, hw = o.hw + (o.len / 2 - o.hw) * turn;
      // A car that comes up fast from behind, or towards this one, needs more room.
      const away = this.v[j] * Math.cos(this.yaw[j] - this.yaw[i]);
      if (u + hu > -size.len / 2 - Math.max(0, away) * 2.2 && u - hu < size.len / 2 + 9 + Math.max(0, -away) * 2.5 && w + hw > lo && w - hw < hi) return false;
    }
    return true;
  }
  /** Has it left the obstacle behind? */
  private past(i: number, size: (typeof SIZE)[number]): boolean {
    const b = this.box, dx = b.x - this.x[i], dz = b.z - this.z[i];
    return !b.on || dx * dx + dz * dz > 30 * 30 || dx * Math.cos(this.yaw[i]) - dz * Math.sin(this.yaw[i]) < -size.len / 2 - Math.min(b.hx, 3) * 0.6;
  }
  /** Brake for whoever is out of their lane, and, out of its own, for everybody. */
  private mind(i: number, size: (typeof SIZE)[number], speed: number): number {
    const own = this.aim[i] !== 0, n = own ? this.closeCount : this.wide.length, c = Math.cos(this.yaw[i]), e = -Math.sin(this.yaw[i]);
    let slow = 0;
    for (let k = 0; k < n; k++) {
      const j = own ? this.close[k] : this.wide[k], dx = this.x[j] - this.x[i], dz = this.z[j] - this.z[i], u = dx * c + dz * e;
      if (j === i || u < 0 || u > 40 || this.limbo[j] || Math.abs(this.y[j] - this.y[i]) > 3) continue;
      const o = SIZE[this.model[j]], turn = Math.abs(Math.sin(this.yaw[j] - this.yaw[i])), hu = (o.len / 2) * Math.sqrt(1 - turn * turn) + o.hw * turn, hw = o.hw + (o.len / 2 - o.hw) * turn;
      // From where it is to where it is heading: brake as soon as it pulls out.
      const w = dz * c - dx * e, to = w + (this.aim[j] - this.lat[j]) * Math.cos(this.yaw[j] - this.yaw[i]) * (this.aim[j] !== 0 ? 1 : 0), wide = size.hw + hw + 0.1;
      if (Math.min(w, to) > wide || Math.max(w, to) < -wide) continue;
      // Face to face, the one with the lower number goes first.
      const back = -(this.x[i] - this.x[j]) * Math.cos(this.yaw[j]) + (this.z[i] - this.z[j]) * Math.sin(this.yaw[j]);
      if (back < 0 && i < j && speed < 1 && this.v[j] < 1) continue;
      slow = Math.max(slow, this.press(u - hu - size.len / 2 + 0.6, speed, Math.max(0, this.v[j] * Math.cos(this.yaw[j] - this.yaw[i]))));
    }
    return slow;
  }
  /** 0..1: less than all of it while it comes from nowhere, goes there, or gives up. */
  seen(i: number): number {
    const { net } = this, l = this.link[i];
    let k = 1 - this.gone[i];
    if (l >= 0 && l < net.lanes && net.open[l] & 2) {
      const d = Math.min(70, net.length[l] * 0.4), s = this.s[i];
      k = Math.min(k, (net.length[l] - s) / d);
    }
    return Math.max(0, k);
  }

  /** How far ahead along this car's own path the obstacle is (from its nose), or 1e9, if it moves over to `aim`. */
  private look(i: number, far: number, hw: number, aim: number): number {
    const b = this.box, x = this.x[i] - b.x, z = this.z[i] - b.z, reach = far + b.hx + 9;
    if (x * x + z * z > reach * reach) return 1e9;
    const { net } = this, P = net.points, nose = SIZE[this.model[i]].nose, r = hw + 0.35;
    let lat = this.lat[i];
    let l = this.link[i], p = this.seg[i], k = 0, s = this.s[i];
    for (let run = 0; run < far; run += 1.2, s += 1.2) {
      lat += Math.max(-1.2 * SWERVE, Math.min(1.2 * SWERVE, aim - lat));
      while (s > net.length[l]) {
        s -= net.length[l];
        if (l >= net.lanes) l = net.lane[l];
        else {
          l = k === 0 || k < this.booked[i] ? this.plan[i * PLAN + k++] : -1;
          if (l < 0) return 1e9;
        }
        p = net.from[l];
      }
      while (p < net.from[l + 1] - 2 && P[(p + 1) * POINT + 3] < s) p++;
      const o = p * POINT, q = o + POINT, f = (s - P[o + 3]) / (P[q + 3] - P[o + 3] || 1);
      const px = P[o] + (P[q] - P[o]) * f - P[o + 5] * lat - b.x, pz = P[o + 2] + (P[q + 2] - P[o + 2]) * f + P[o + 4] * lat - b.z;
      const u = Math.max(0, Math.abs(px * b.c + pz * b.s) - b.hx), w = Math.max(0, Math.abs(pz * b.c - px * b.s) - b.hz);
      if (u * u + w * w < r * r) return Math.max(0.05, run - nose - hw * 0.5 - 2.4);
    }
    return 1e9;
  }

  /** Stuck behind something: pull into the lane beside if there is a hole. */
  private shift(i: number, l: number, to = -1) {
    const { net, s } = this, at = s[i], model = this.model[i];
    if (at < 9 || at > net.length[l] - 24 || this.rand() > 0.03) return;
    const side = to >= 0 ? to : this.rand() < 0.5 ? net.left[l] : net.right[l];
    // Nor into the place kept for somebody at the light behind.
    if (side < 0 || this.inbound[side] > 0 || (this.kept[side] >= 0 && this.keptEnd[side] > this.now) || this.leaving[l] >= 0 || this.leaving[side] >= 0) return;
    let j = this.last[side], b = -1;
    while (j >= 0 && s[j] < at) (b = j), (j = this.ahead[j]);
    if (j >= 0 && s[j] - TAIL[this.model[j]] - at - SIZE[model].nose < 11) return;
    if (b >= 0 && at - TAIL[model] - s[b] - SIZE[this.model[b]].nose < 3 + this.v[b] * 1.4) return;
    this.part(i);
    this.leaving[l] = i;
    this.link[i] = side;
    this.seg[i] = net.from[side];
    this.ahead[i] = j;
    this.behind[i] = b;
    if (j >= 0) this.behind[j] = i;
    if (b >= 0) this.ahead[b] = i;
    else this.last[side] = i;
    this.lat[i] = side === net.left[l] ? 3.4 : -3.4;
    this.plan[i * PLAN] = this.pick(i, side);
    this.wait[i] = 0;
    this.stats.shifted++;
  }

  /**
   * Cars leave the raised roads for the streets more readily than they find a way back on, so within a quarter of an hour the
   * roads would be bare. Each lane gets a car every 10 to 26 s, taken from a street out of sight: as many as the lights at its end let through.
   */
  private feed(t: number) {
    const { net, rand, eye } = this, k = this.frame % Math.max(1, this.raised.length), l = this.raised[k];
    if (l === undefined || t < this.due[k]) return;
    const pass = this.pass[k];
    this.due[k] = t + (10 + 16 * rand()) / pass;
    const o = net.from[l] * POINT, j = this.last[l];
    if (this.inbound[l] > 0 || (j >= 0 && this.s[j] < 90) || Math.hypot(net.points[o] - eye.x, net.points[o + 2] - eye.z) < 420) return;
    // Five to the kilometre is enough: where the lights let fewer through, the lane is fed less.
    let on = 0;
    for (let c = j; c >= 0; c = this.ahead[c]) on++;
    if (on > net.length[l] * 0.005 * pass) return;
    // Nor does it get anybody while a queue stands at its foot, in this lane or one beside it.
    let queue = 0;
    for (let q = 0; q < this.raised.length; q++) if (this.foot[q] === this.foot[k]) for (let c = this.last[this.raised[q]]; c >= 0; c = this.ahead[c]) if (this.v[c] < 1) queue++;
    if (queue > 1 + 4 * pass) return;
    for (let n = 0; n < 8; n++) {
      const i = Math.floor(rand() * this.count), a = this.link[i];
      if (this.model[i] === Model.Bike || (!this.limbo[i] && (a >= net.lanes || net.road[a] === 3 || Math.hypot(this.x[i] - eye.x, this.z[i] - eye.z) < 700))) continue;
      if (!this.limbo[i]) this.drop(i);
      this.enter(i, l);
      return;
    }
  }

  private vanish(i: number) {
    this.drop(i);
    this.respawn(i);
  }
  /** Take a car off the road. */
  private drop(i: number) {
    if (this.aim[i] !== 0) this.wide.splice(this.wide.indexOf(i), 1);
    this.aim[i] = this.stuck[i] = this.gone[i] = this.still[i] = 0;
    // Give back what it had booked, or the junction stays shut for good.
    const { net } = this, l = this.link[i], o = i * PLAN, n = this.booked[i];
    for (let k = 0; k < n; k++) this.busy[this.plan[o + k] - net.lanes]--;
    if (n || l >= net.lanes) this.inbound[net.lane[n ? this.plan[o + n - 1] : l]] -= SIZE[this.model[i]].len + 2;
    this.booked[i] = 0;
    this.release(i, true);
    this.part(i);
    this.link[i] = -1;
    this.limbo[i] = 1;
    this.y[i] = -1e4;
    this.v[i] = 0;
  }
  private enter(i: number, l: number) {
    this.limbo[i] = 0;
    this.put(i, l, TAIL[this.model[i]] + 0.5);
    this.v[i] = this.net.speed[l] * 0.5;
    this.stats.respawned++;
  }
  /** Come back at the edge of town, or anywhere out of sight. */
  private respawn(i: number) {
    const { net, rand } = this, model = this.model[i], len = SIZE[model].len;
    for (let k = 0; k < 9; k++) {
      const l = net.sources.length && rand() < 0.4 ? net.sources[Math.floor(rand() * net.sources.length)] : Math.floor(rand() * net.lanes), j = this.last[l];
      if (rand() > this.draw[l] * 1.6 || net.short[l] || net.bike[l] !== (model === Model.Bike ? 1 : 0) || net.length[l] < len + 4 || this.inbound[l] > 0) continue;
      // Where cars dissolve in it may be watched; anywhere else not.
      const o = net.from[l] * POINT, far = net.open[l] & 1 && net.length[l] > 150 ? 60 : 420;
      if (Math.hypot(net.points[o] - this.eye.x, net.points[o + 2] - this.eye.z) < far) continue;
      if (j >= 0 && this.s[j] - TAIL[this.model[j]] < Math.min(net.length[l] * 0.6, 45)) continue;
      return this.enter(i, l);
    }
  }

  /** From where it is on its link to where it is in the world. The front axle follows the lane, the rear one is towed. */
  private locate(i: number, fresh: boolean) {
    const { net } = this, P = net.points, l = this.link[i], s = this.s[i], end = net.from[l + 1] - 2, size = SIZE[this.model[i]], lat = this.lat[i];
    let p = this.seg[i];
    while (p < end && P[(p + 1) * POINT + 3] < s) p++;
    this.seg[i] = p;
    const o = p * POINT, q = o + POINT, ds = P[q + 3] - P[o + 3] || 1, f = Math.min(1, Math.max(0, (s - P[o + 3]) / ds));
    const dx = P[o + 4] + (P[q + 4] - P[o + 4]) * f, dz = P[o + 5] + (P[q + 5] - P[o + 5]) * f;
    const fx = P[o] + (P[q] - P[o]) * f - dz * lat, fz = P[o + 2] + (P[q + 2] - P[o + 2]) * f + dx * lat, slope = (P[q + 1] - P[o + 1]) / ds;
    if (fresh) (this.rx[i] = fx - dx * size.base), (this.rz[i] = fz - dz * size.base);
    const ax = fx - this.rx[i], az = fz - this.rz[i], d = Math.hypot(ax, az) || 1, ux = ax / d, uz = az / d, k = size.len / 2 - size.nose;
    this.rx[i] = fx - ux * size.base;
    this.rz[i] = fz - uz * size.base;
    this.x[i] = fx - ux * k;
    this.z[i] = fz - uz * k;
    this.y[i] = P[o + 1] + (P[q + 1] - P[o + 1]) * f - slope * k;
    this.yaw[i] = Math.atan2(-uz, ux);
    this.pitch[i] = slope;
  }

  // ---------------------------------------------------------------- for others

  /** Moving cars whose middle is within r + half their length; fills `out` (reusing its objects) and returns how many. */
  near(x: number, z: number, r: number, out: NearCar[]): number {
    const local = Math.hypot(x - this.eye.x, z - this.eye.z) + r < 110, n = local ? this.closeCount : this.count;
    let m = 0;
    for (let k = 0; k < n; k++) {
      const i = local ? this.close[k] : k, dx = this.x[i] - x, dz = this.z[i] - z, g = SIZE[this.model[i]], d = r + g.len / 2;
      if (dx * dx + dz * dz > d * d || this.limbo[i] || this.seen(i) < 0.5) continue;
      const o = (out[m++] ??= { id: 0, x: 0, y: 0, z: 0, angle: 0, hx: 0, hz: 0, height: 0, speed: 0, model: Model.Sedan, cab: false, seed: 0 });
      (o.id = i), (o.x = this.x[i]), (o.y = this.y[i]), (o.z = this.z[i]), (o.angle = this.yaw[i]), (o.hx = g.len / 2), (o.hz = g.hw), (o.height = g.h), (o.speed = this.v[i]), (o.model = this.model[i]), (o.cab = this.cab[i] > 0), (o.seed = this.seed[i]);
    }
    return m;
  }
  /** Nearest visible traffic body along this finite segment. Short local shots reuse
   * the near list. Bounding intervals reject distant blocks before the oriented test. */
  traceShot(from: ShotPoint, to: ShotPoint): { id: number; t: number } | null {
    const local = this.frame > 0 && Math.max(Math.hypot(from.x - this.eye.x, from.z - this.eye.z), Math.hypot(to.x - this.eye.x, to.z - this.eye.z)) < CLOSE - 24;
    const n = local ? this.closeCount : this.count, dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const loX = Math.min(from.x, to.x) - 23, hiX = Math.max(from.x, to.x) + 23, loY = Math.min(from.y, to.y) - 4, hiY = Math.max(from.y, to.y);
    const loZ = Math.min(from.z, to.z) - 23, hiZ = Math.max(from.z, to.z) + 23;
    let hit = -1, fraction = Infinity;
    for (let k = 0; k < n; k++) {
      const i = local ? this.close[k] : k, x = this.x[i], y = this.y[i], z = this.z[i];
      if (x < loX || x > hiX || y < loY - 2 || y > hiY + 2 || z < loZ || z > hiZ || this.limbo[i] || this.seen(i) < 0.5) continue;
      const g = SIZE[this.model[i]], c = Math.cos(this.yaw[i]), s = Math.sin(this.yaw[i]), px = from.x - x, pz = from.z - z;
      // Far traffic is extrapolated between simulation ticks by the renderer.
      const go = this.v[i] * Math.min(0.4, this.now - this.moved[i]);
      const u = px * c - pz * s - go, du = dx * c - dz * s;
      const cp = 1 / Math.hypot(1, this.pitch[i]), sp = cp * this.pitch[i], py = from.y - y;
      const t = boxFraction(cp * u + sp * py, cp * py - sp * u - g.h / 2, px * s + pz * c,
        cp * du + sp * dy, cp * dy - sp * du, dx * s + dz * c, g.len / 2, g.h / 2, g.hw);
      if (t < fraction) { hit = i; fraction = t; }
    }
    return hit >= 0 ? { id: hit, t: fraction } : null;
  }

  resetDamage() {
    for (let i = 0; i < this.count; i++) {
      if (this.damage[i] > 0) {
        this.still[i] = this.stun[i] = this.damage[i] = this.lamps[i] = 0;
      }
    }
  }

  damageBy(id: number, power: number) {
    if (id < 0 || id >= this.count || this.limbo[id] || !(power > 0) || !Number.isFinite(power)) return false;
    if (this.damage[id] >= 1) return false;
    this.damage[id] = Math.min(1, this.damage[id] + power);
    if (this.damage[id] >= 1) {
      // Pin the wreck at the drawn location, including the unstepped part of its lane tick.
      const go = this.v[id] * Math.min(0.4, Math.max(0, this.now - this.moved[id]));
      this.x[id] += Math.cos(this.yaw[id]) * go;
      this.z[id] -= Math.sin(this.yaw[id]) * go;
      this.moved[id] = this.now;
      this.still[id] = this.v[id] = 0;
      this.lamps[id] = 6;
      return true;
    }
    return false;
  }

  /** Road impacts brake the driver and deform the body in proportion to closing speed. */
  hit(id: number, seconds = 5, speed = 0) {
    this.damageBy(id, crashDamage(speed));
    // Whoever is pushed again and again must still get away: not twice in ten seconds.
    if (this.stun[id] !== 0) return;
    this.stun[id] = seconds;
    this.v[id] *= 0.3;
  }
}
