import { planRibbons } from "../city/roads";
import { HALF, type Streets } from "../city/streets";
import { toGrid, type P2 } from "../layout";
import type { HeightField } from "../types";
import { JOIN, lanesOf, STOP_LINE, streetId, UPTOWN } from "./lanes";

/**
 * Traffic lights as a pure function of time: phase 0 is the wider road, phase 1 whatever crosses it. The greens run
 * along the one-way avenues at 25 mph like Manhattan's, so a car that catches one catches the next.
 */
export const CYCLE = 60;
const GREEN = [[0, 30], [35, 55]] as const, AMBER = 3;
/** Seconds from the start of a green in which people may step off the kerb: whoever starts last still gets across. */
const WALK = [15, 6] as const;
const WAVE = 11.2;

export const enum Lamp {
  Green = 0,
  Amber = 1,
  Red = 2,
}

export class Signals {
  /** Seconds to add to the clock at each junction; NaN where there are no lights. */
  readonly offset: Float32Array;
  /** Phase of each chain at its a end and its b end. */
  readonly phase: Uint8Array;
  /** Per chain end: nobody walks across here, because all of a bridge turns into it during the only time they could. */
  readonly shut: Uint8Array;

  constructor(readonly plan: Streets) {
    const { chains, nodes } = plan, ramps = new Map<number, { x: number; z: number }>(), loose: P2[] = [];
    // Where the expressway or a bridge comes down it is the main road, and gets the long green.
    for (const { kind, pts } of planRibbons(plan, { heightAt: () => 0 } as unknown as HeightField)) if (kind !== "gate")
      for (const [p, q] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
        let best = -1, d = JOIN;
        nodes.forEach((n, i) => {
          const o = Math.hypot(n.x - p.x, n.z - p.z);
          if (o < d) (d = o), (best = i);
        });
        const l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        if (best >= 0) ramps.set(best, { x: (q.x - p.x) / l, z: (q.z - p.z) / l });
        else loose.push(p);
      }
    this.offset = new Float32Array(nodes.length).fill(NaN);
    this.phase = new Uint8Array(chains.length * 2);
    this.shut = new Uint8Array(chains.length * 2);
    const idOf = (c: number) => streetId(chains[c].pts[0], chains[c].pts[chains[c].pts.length - 1]);
    nodes.forEach((n, i) => {
      if (n.chains.length < 3) return;
      // Which way each road leaves.
      const legs = n.chains.map((c) => {
        const k = chains[c], p = k.pts, m = p.length, [a, b] = k.a === i ? [p[0], p[1]] : [p[m - 1], p[m - 2]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        return { c, x: (b.x - a.x) / l, z: (b.z - a.z) / l, road: k.road, end: k.a === i ? 0 : 1 };
      });
      // A bridge that comes down in the middle of a street sends everybody to the light at its end: that arm is the main road too.
      const fed = (c: number) => loose.some((p) => Math.hypot(p.x - n.x, p.z - n.z) < 110 && chains[c].pts.some((b, k, all) => k > 0 && beside(p, all[k - 1], b) < 12));
      const through = (g: (typeof legs)[0]) => (legs.some((o) => o !== g && o.x * g.x + o.z * g.z < -0.9) ? 1 : 0);
      // Of two equally wide roads the avenue comes first: its lights are 80 m apart, those of the street 250 m, so it fills up sooner.
      const rank = (g: (typeof legs)[0]) => (fed(g.c) ? -20 : 0) + g.road * 4 - (idOf(g.c)?.kind === "avenue" ? 2 : 0) - through(g);
      const main = legs.reduce((p, q) => (rank(q) < rank(p) ? q : p));
      const ramp = ramps.get(i), along = ramp ?? main;
      for (const g of legs) {
        const across = Math.abs(g.x * along.x + g.z * along.z) <= 0.75, { pts, road } = chains[g.c], way = lanesOf(road, pts[0], pts[pts.length - 1]).way;
        this.phase[g.c * 2 + g.end] = across ? 1 : 0;
        if (ramp && across && (way === 0 || way > 0 === (g.end === 0))) this.shut[g.c * 2 + g.end] = 1;
      }
      if (!ramp && main.road > 0 && !legs.some((q) => idOf(q.c))) return;
      const id = idOf(main.c), up = id?.kind === "avenue" ? UPTOWN[id.i] : -1, g = toGrid(n.x, n.z);
      const lag = (-(g.s * (up || 0.5)) / WAVE + ((g.e * 0.031) % 7)) % CYCLE;
      this.offset[i] = (lag + CYCLE) % CYCLE;
    });
    // Where Broadway passes close to another avenue the street between holds four cars a lane: out of step, one light lets them
    // in when the other is red, and the street behind never empties. Broadway's light keeps the other's time there.
    const own = this.offset.slice(), broadway = (i: number) => nodes[i].chains.some((c) => chains[c].name === "Broadway");
    chains.forEach((k, c) => {
      if (k.length > 75 || this.phase[c * 2] !== 1 || this.phase[c * 2 + 1] !== 1 || !this.has(k.a) || !this.has(k.b) || broadway(k.a) === broadway(k.b)) return;
      const [mine, other] = broadway(k.a) ? [k.a, k.b] : [k.b, k.a];
      this.offset[mine] = own[other];
    });
    // The block before a bridge's foot is as short. Out of step, cars from the side street filled it, and the avenue got nobody
    // through in its whole green: 109 s at the Queensboro Bridge. The light before it ends its green 4 s
    // before the one at the foot: the block empties, and the side street finds room in its own green.
    chains.forEach((k, c) => {
      if (k.length > 100 || idOf(c)?.kind !== "avenue" || ramps.has(k.a) === ramps.has(k.b) || !this.has(k.a) || !this.has(k.b)) return;
      const way = lanesOf(k.road, k.pts[0], k.pts[k.pts.length - 1]).way, [mine, foot] = ramps.has(k.b) ? [k.a, k.b] : [k.b, k.a];
      if (way !== 0 && way > 0 !== (foot === k.b)) return;
      this.offset[mine] = (this.offset[foot] + GREEN[this.phaseOf(c, mine)][1] - GREEN[this.phaseOf(c, foot)][1] + 4 + CYCLE) % CYCLE;
    });
  }

  has(node: number) {
    return this.offset[node] >= 0; // NaN: no light there; undefined: no junction
  }
  phaseOf(chain: number, node: number) {
    return this.phase[chain * 2 + (this.plan.chains[chain].a === node ? 0 : 1)];
  }
  /** 1 if nobody may walk across this chain at this junction. */
  shutAt(chain: number, node: number) {
    return this.shut[chain * 2 + (this.plan.chains[chain].a === node ? 0 : 1)];
  }
  lamp(node: number, phase: number, t: number): Lamp {
    const u = ((t + this.offset[node]) % CYCLE) - GREEN[phase][0], g = GREEN[phase][1] - GREEN[phase][0];
    return u < 0 || u >= g + AMBER ? Lamp.Red : u < g ? Lamp.Green : Lamp.Amber;
  }
  /** May somebody start across a road of this phase? */
  walk(node: number, phase: number, t: number): boolean {
    const other = 1 - phase, u = ((t + this.offset[node]) % CYCLE) - GREEN[other][0];
    return u >= 0 && u < WALK[other];
  }
  /** The light that somebody at (x, z) driving along (dx, dz) comes to next: metres to its stop line and what it shows. Null: none on this street. */
  ahead(x: number, z: number, dx: number, dz: number, t: number): { left: number; lamp: Lamp } | null {
    const { chains, mouths = [] } = this.plan;
    for (const m of mouths) {
      // Down a bridge's ramp: (tz, -tx) points up it.
      const px = x - m.x, pz = z - m.z, up = px * m.tz - pz * m.tx, left = up - STOP_LINE;
      if (this.has(m.node) && left > -2 && left < 40 && Math.abs(px * m.tx + pz * m.tz) < m.wide && dx * m.tz - dz * m.tx < -0.8) return { left, lamp: this.lamp(m.node, 0, t) };
    }
    for (const [i, c] of chains.entries()) {
      let s = 0;
      for (let k = 0; k + 1 < c.pts.length; k++) {
        const a = c.pts[k], b = c.pts[k + 1], l = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / l, uz = (b.z - a.z) / l, u = (x - a.x) * ux + (z - a.z) * uz, way = ux * dx + uz * dz;
        if (u >= 0 && u <= l && Math.abs(way) > 0.8 && Math.abs((x - a.x) * uz - (z - a.z) * ux) < HALF[c.road]) {
          const node = way > 0 ? c.b : c.a, left = (way > 0 ? c.length - s - u - c.setB : s + u - c.setA) - STOP_LINE;
          return this.has(node) && left > -2 ? { left, lamp: this.lamp(node, this.phaseOf(i, node), t) } : null;
        }
        s += l;
      }
    }
    return null;
  }
}

/** Distance from p to the line from a to b. */
function beside(p: P2, a: P2, b: P2): number {
  const x = b.x - a.x, z = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1)));
  return Math.hypot(a.x + x * t - p.x, a.z + z * t - p.z);
}

const v2 = (p: readonly number[]) => `vec2(${p.map((q) => q.toFixed(1)).join(", ")})`;
/** x: lamp of a phase (0 green, 1 amber, 2 red); y: the walking man (1 walk, 2 flashing hand, 0 hand). u: clock + offset. */
export const SIGNAL_GLSL = /* glsl */ `
vec2 signalAt(float u, float phase) {
  u = mod(u, ${CYCLE.toFixed(1)});
  bool second = phase > 0.5;
  vec2 A = second ? ${v2(GREEN[1])} : ${v2(GREEN[0])}, B = second ? ${v2(GREEN[0])} : ${v2(GREEN[1])};
  float lamp = u < A.x || u >= A.y + ${AMBER.toFixed(1)} ? 2.0 : u < A.y ? 0.0 : 1.0;
  float w = u - B.x, start = second ? ${WALK[0].toFixed(1)} : ${WALK[1].toFixed(1)};
  return vec2(lamp, w < 0.0 || w > B.y - B.x ? 0.0 : w < start ? 1.0 : 2.0);
}
`;
