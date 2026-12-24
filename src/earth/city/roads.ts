import { BRIDGES, bridgeDeck, FIELD, GATE_ROAD, HIGHWAY, inland } from "../layout";
import type { HeightField } from "../types";
import { curve, dedupe, inset, type P2 } from "./geo";
import { JOIN } from "../street/lanes";
import { type Block, type Chain, HALF, highwayLift, type Mouth, PAVEMENT, Road, type Streets } from "./streets";

/** A road outside the street grid: the expressway, the bridges, the airport's gate road. */
export interface Ribbon {
  kind: "bridge" | "highway" | "gate";
  pts: { x: number; y: number; z: number }[];
  half: number;
  road: Road;
  /** Where each end crosses a street's kerb, if it does. */
  feet: [Foot | null, Foot | null];
  /** Its own surface in the air, rather than paint on the ground. */
  deck: boolean;
}

/** Where a raised road comes down to a street: its axis crosses the kerb line at (x, z), `s` metres in from its end. */
export interface Foot {
  s: number;
  x: number;
  z: number;
  chain: number;
  /** Back up the ramp, and along the kerb with the block on its left. */
  dx: number;
  dz: number;
  tx: number;
  tz: number;
  /** Metres from the kerb, along the axis, to where the ramp stands higher than the pavement: so far the street's own ground carries it. */
  depth: number;
  /** How much further up the ramp the kerb lies for each metre to the right of (dx, dz). */
  skew: number;
}
/** The ramp keeps level with the street over its crossing, then climbs on to its own height over so many metres. */
export const RISE = 12;
/** The last metres to a kerb are straight, and square to it if there is room to turn. */
const SQUARE = 16;

/** Where a straight road running on from `p` along (dx, dz) meets the kerb of the first street: metres, and its angle to the square way in. */
function toStreet(streets: Streets, p: P2, dx: number, dz: number, far: number): { far: number; nx: number; nz: number } | null {
  let best: ReturnType<typeof toStreet> = null;
  for (const c of streets.chains) {
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const a = c.pts[i], b = c.pts[i + 1], ex = b.x - a.x, ez = b.z - a.z, den = dx * ez - dz * ex;
      if (Math.abs(den) < 0.25 * Math.hypot(ex, ez)) continue; // nearly alongside
      const t = ((a.x - p.x) * ez - (a.z - p.z) * ex) / den, u = ((a.x - p.x) * dz - (a.z - p.z) * dx) / den;
      if (u < 0 || u > 1 || t < 0 || t > far) continue;
      const d = Math.max(0.1, t - (HALF[c.road] * Math.hypot(ex, ez)) / Math.abs(den));
      if (best && d >= best.far) continue;
      const l = Math.hypot(ex, ez), side = Math.sign(-ez * dx + ex * dz);
      best = { far: d, nx: (-ez / l) * side, nz: (ex / l) * side };
    }
  }
  return best;
}

/** The kerb that the axis `pts` crosses nearest to its first point, which lies on a street or at its edge. */
function footOf(streets: Streets, pts: readonly P2[], half: number): Foot | null {
  const p = pts[0];
  let foot: Foot | null = null, best = 1.5;
  streets.chains.forEach((c, chain) => {
    for (let i = 0; i + 1 < c.pts.length; i++) {
      const a = c.pts[i], b = c.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z), ex = (b.x - a.x) / l, ez = (b.z - a.z) / l, H = HALF[c.road];
      const u = (p.x - a.x) * ex + (p.z - a.z) * ez, off = (p.x - a.x) * -ez + (p.z - a.z) * ex;
      if (u < 0 || u > l || Math.abs(off) - H >= best) continue;
      let s = 0;
      for (let k = 0; k + 1 < pts.length && s < 60; k++) {
        const q = pts[k], r = pts[k + 1], m = Math.hypot(r.x - q.x, r.z - q.z), dx = (r.x - q.x) / m, dz = (r.z - q.z) / m;
        const o = (q.x - a.x) * -ez + (q.z - a.z) * ex, d = dx * -ez + dz * ex, side = Math.sign(d), t = (side * H - o) / d;
        if (Math.abs(d) > 0.4 && t > -2 && t <= m) {
          best = Math.abs(off) - H;
          // The block is on the left of the way round it, and (−ez, ex)·side points into it.
          const tx = -ex * side, tz = -ez * side;
          foot = { s: s + t, x: q.x + dx * t, z: q.z + dz * t, chain, dx, dz, tx, tz, depth: 0, skew: 0 };
          // Right of the ramp's way up is (−dz, dx). A kerb point at `v` along t lies v·(t·d) up the ramp and v·(t·right) to its right.
          foot.skew = (tx * dx + tz * dz) / (tx * -dz + tz * dx);
          foot.depth = Math.abs(foot.skew) * half + 1 + RISE;
          return;
        }
        s += m;
      }
    }
  });
  return foot;
}

/** Lays the first stretch of `pts` level with the street it runs into. */
function land(pts: Ribbon["pts"], foot: Foot, half: number, h: HeightField): Ribbon["pts"] {
  const out: Ribbon["pts"] = [], flat = foot.s + foot.depth - RISE;
  let s = 0;
  const put = (p: Ribbon["pts"][0], q: number) => {
    // A centimetre under the street's own asphalt, at its lowest side: wheels stand on the street there, and meet no step.
    const w = Math.max(0, Math.min(1, (q - flat) / RISE));
    let low = Infinity;
    for (const u of [-1, 0, 1]) low = Math.min(low, h.heightAt(p.x - foot.dz * u * half, p.z + foot.dx * u * half) + 0.04);
    out.push({ x: p.x, z: p.z, y: low + (p.y - low) * w });
  };
  pts.forEach((p, i) => {
    put(p, s);
    const n = pts[i + 1];
    if (!n) return;
    const l = Math.hypot(n.x - p.x, n.z - p.z);
    for (const q of [flat, flat + RISE]) if (q > s + 0.3 && q < s + l - 0.3) {
      const t = (q - s) / l;
      put({ x: p.x + (n.x - p.x) * t, y: p.y + (n.y - p.y) * t, z: p.z + (n.z - p.z) * t }, q);
    }
    s += l;
  });
  return out;
}

const KERB = 3;
/** Pieces of kerb that turn less than this are one side of a block (cosine). */
const STRAIGHT = 0.97;
/** The piece of a block's outline `R` that a point on the kerb lies on, and how far along it. */
function kerbAt(b: Block, R: readonly P2[], f: Pick<Foot, "x" | "z" | "tx" | "tz">): { e: number; u: number; l: number } | null {
  const n = R.length;
  if (n < 3 || Math.hypot(b.centre.x - f.x, b.centre.z - f.z) > 900) return null;
  for (let e = 0; e < n; e++) {
    const a = R[e], q = R[(e + 1) % n], l = Math.hypot(q.x - a.x, q.z - a.z), tx = (q.x - a.x) / l, tz = (q.z - a.z) / l, u = (f.x - a.x) * tx + (f.z - a.z) * tz;
    if (tx * f.tx + tz * f.tz > 0.999 && u >= 0 && u <= l && Math.abs((f.x - a.x) * tz - (f.z - a.z) * tx) < 0.5) return { e, u, l };
  }
  return null;
}

/**
 * Opens the kerb where a raised road comes down to a street: the block's outline goes round the road's mouth with rounded corners.
 * What is drawn, what wheels stand on and where people walk all follow that outline. After the buildings, which stand clear anyway.
 */
export function openMouths(plan: Streets, ribbons: readonly Ribbon[]): Mouth[] {
  if (plan.mouths) return plan.mouths;
  const mouths: Mouth[] = (plan.mouths = []);
  ribbons.forEach((r, ribbon) => r.feet.forEach((f, end) => {
    if (!f) return;
    const wide = r.half / Math.abs(f.dx * f.tz - f.dz * f.tx);
    for (const [block, b] of plan.blocks.entries()) {
      const k = kerbAt(b, b.round, f);
      if (!k) continue;
      const R = b.round, n = R.length, right = { x: -f.dz, z: f.dx }, way = Math.sign(f.tx * right.x + f.tz * right.z);
      /** On the road's edge, behind (−1) or before (1) its middle on the way round the block, `d` metres up the ramp. */
      const edge = (w: number, d: number): P2 => ({ x: f.x + right.x * w * way * r.half + f.dx * d, z: f.z + right.z * w * way * r.half + f.dz * d });
      /** From the middle along the kerb one way or the other: the last point left standing, its place in the outline, and the round corner in between. */
      const open = (w: -1 | 1) => {
        const lift = f.skew * r.half * way * w, next = (i: number) => (i + w + n) % n;
        let i = w > 0 ? (k.e + 1) % n : k.e, left = w > 0 ? k.l - k.u : k.u, gone = 0, from: P2 = f, tx = f.tx * w, tz = f.tz * w;
        for (let round = 0; round < n; round++) {
          if (left > wide + 0.5) {
            // As round as there is kerb left to the next corner.
            const c = Math.min(KERB, left - wide - 0.3), s = wide + c - gone;
            const p = { x: from.x + tx * s, z: from.z + tz * s }, q = edge(w, lift + c), m = edge(w, lift);
            return { i, arc: [p, ...[0.25, 0.5, 0.75].map((t) => ({ x: p.x * (1 - t) ** 2 + 2 * m.x * t * (1 - t) + q.x * t * t, z: p.z * (1 - t) ** 2 + 2 * m.z * t * (1 - t) + q.z * t * t })), q] };
          }
          const a = R[i], j = next(i), l = Math.hypot(R[j].x - a.x, R[j].z - a.z), vx = (R[j].x - a.x) / l, vz = (R[j].z - a.z) / l;
          if (vx * tx + vz * tz < STRAIGHT) {
            // The road takes the block's corner away: its edge runs out into the street round it.
            const o = edge(w, 0), d = vx * right.x + vz * right.z, s = ((o.x - a.x) * right.x + (o.z - a.z) * right.z) / d;
            if (s >= 0 && s <= l) return { i: j, arc: [{ x: a.x + vx * s, z: a.z + vz * s }] };
          }
          (from = a), (tx = vx), (tz = vz), (gone = left);
          left += l;
          i = j;
        }
        return null;
      };
      const A = open(-1), B = open(1);
      if (!A || !B) return;
      const gap = [...A.arc, edge(-1, f.depth), edge(1, f.depth), ...B.arc.reverse()], rest: P2[] = [];
      for (let i = B.i; ; i = (i + 1) % n) {
        rest.push(R[i]);
        if (i === A.i) break;
      }
      // Where the road takes a corner, what is left between it and the next street is narrow for the length of its mouth.
      const slim = new Set<P2>(), cut = (from: P2, to: P2) => {
        const l = Math.hypot(to.x - from.x, to.z - from.z);
        return [f.depth + 5, f.depth + 9].filter((d) => d < l * 0.9).map((d) => ({ x: from.x + ((to.x - from.x) * d) / l, z: from.z + ((to.z - from.z) * d) / l }));
      };
      if (A.arc.length === 1) {
        const last = rest.length - 1, p = cut(rest[last], rest[last - 1]).reverse();
        for (const q of [...p, rest[last], gap[0]]) slim.add(q);
        rest.splice(last, 0, ...p);
      }
      if (B.arc.length === 1) {
        const p = cut(rest[0], rest[1]);
        for (const q of [gap[gap.length - 2], gap[gap.length - 1], rest[0], ...p.slice(0, -1)]) slim.add(q);
        rest.splice(1, 0, ...p);
      }
      const round = [...gap, ...rest], pave = PAVEMENT[Math.max(1, Math.min(...b.edges.map((o) => plan.chains[o.chain].road)))];
      const walk = [0.9, 0.5].reduce<P2[] | null>((w, v) => w ?? inset(round, (i) => (slim.has(round[i]) ? v : pave)), null);
      if (!walk) return;
      // The way round the block starts here now: earlier mouths in it move along.
      for (const m of mouths) if (m.block === block) m.first = round.indexOf(R[m.first]);
      b.round = round;
      b.walk = walk;
      if (b.inner.length) b.inner = dedupe(walk, 0.5);
      const c = plan.chains[f.chain], s = [edge(-1, -f.skew * r.half * way), edge(1, f.skew * r.half * way)].map((p) => along(c, p).s);
      mouths.push({ ribbon, end: end as 0 | 1, block, first: 0, count: gap.length, chain: f.chain, s0: Math.min(...s), s1: Math.max(...s), x: f.x, z: f.z, tx: f.tx, tz: f.tz, wide, turns: [A.arc.length, B.arc.length], node: -1 });
      // A crossing over the street itself has to land on a pavement. Where the road joins a junction both are one: its lights stand back behind the mouth.
      const tip = r.pts[end ? r.pts.length - 1 : 0], near = plan.nodes.reduce((p, q, i) => (Math.hypot(q.x - tip.x, q.z - tip.z) < Math.hypot(plan.nodes[p].x - tip.x, plan.nodes[p].z - tip.z) ? i : p), 0);
      const node = (mouths[mouths.length - 1].node = Math.hypot(plan.nodes[near].x - tip.x, plan.nodes[near].z - tip.z) < JOIN ? near : -1);
      for (const v of node < 0 ? [c] : plan.nodes[node].chains.map((i) => plan.chains[i])) for (const p of [edge(-1, -f.skew * r.half * way), edge(1, f.skew * r.half * way)]) {
        const q = along(v, p), back = KERB - 0.6;
        if (q.off > HALF[v.road] + 1.5) continue;
        if (node < 0 ? q.s < v.setA + 4 : v.a === node) v.setA = Math.max(v.setA, q.s + back);
        if (node < 0 ? v.length - q.s < v.setB + 4 : v.b === node) v.setB = Math.max(v.setB, v.length - q.s + back);
      }
      return;
    }
  }));
  return mouths;
}

/** How far along a street a point is, and how far from its middle. */
function along(c: Chain, p: P2): { s: number; off: number } {
  let best = { s: 0, off: Infinity }, s = 0;
  for (let i = 0; i + 1 < c.pts.length; i++) {
    const a = c.pts[i], b = c.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z), t = Math.max(0, Math.min(l, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / l));
    const off = Math.hypot(a.x + ((b.x - a.x) * t) / l - p.x, a.z + ((b.z - a.z) * t) / l - p.z);
    if (off < best.off) best = { s: s + t, off };
    s += l;
  }
  return best;
}

export function planRibbons(streets: Streets, h: HeightField): Ribbon[] {
  const out: Ribbon[] = [];
  /** Both ends of a raised road, brought down to the streets they run into. */
  const down = (r: Ribbon) => {
    // Where it lies on the ground, on the highest ground across it: on a slope the pavement beside it would cover its upper half.
    r.pts = r.pts.map((p, i, all) => {
      if (p.y - h.heightAt(p.x, p.z) > 3) return p;
      const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      let y = p.y;
      for (const u of [-1, -0.5, 0.5, 1]) y = Math.max(y, h.heightAt(p.x - ((b.z - a.z) / l) * u * (r.half + 1), p.z + ((b.x - a.x) / l) * u * (r.half + 1)) + 0.24);
      return { ...p, y };
    });
    for (const end of [0, 1] as const) {
      r.feet[end] = footOf(streets, end ? [...r.pts].reverse() : r.pts, r.half);
      const f = r.feet[end];
      if (f) r.pts = end ? land([...r.pts].reverse(), f, r.half, h).reverse() : land(r.pts, f, r.half, h);
    }
    out.push(r);
  };
  for (const b of BRIDGES) {
    const dx = b.b.x - b.a.x, dz = b.b.z - b.a.z, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const ground = (p: P2) => (inland(p.x, p.z) > 0 ? h.heightAt(p.x, p.z) : 4);
    const ga = ground(b.a), gb = ground(b.b), pts: Ribbon["pts"] = [], n = Math.round(L / 10);
    // The ramp's foot runs on over the ground to the first street, and turns to meet it squarely if it can.
    const lead = (p: P2, sx: number, sz: number): Ribbon["pts"] => {
      const hit = toStreet(streets, p, sx, sz, 190), o: Ribbon["pts"] = [];
      if (!hit || hit.far < 1) return o;
      const put = (x: number, z: number) => o.push({ x, z, y: h.heightAt(x, z) + 0.2 });
      const cos = hit.nx * sx + hit.nz * sz, turn = Math.acos(Math.min(1, cos));
      const straight = () => {
        for (let i = 1, m = Math.max(1, Math.ceil(hit.far / 14)); i <= m; i++) put(p.x + (sx * hit.far * i) / m, p.z + (sz * hit.far * i) / m);
        return o.reverse();
      };
      if (turn < 0.17 || hit.far < 34) return straight();
      // Straight on, round an arc, straight in: turned as far as a radius a lorry can drive allows, and clear of the street's next corner.
      const side = Math.sign(sx * hit.nz - sz * hit.nx), way = (w: number) => ({ x: sx * Math.cos(w) - sz * Math.sin(w) * side, z: sz * Math.cos(w) + sx * Math.sin(w) * side });
      for (let w = turn; w > 0.1; w -= 0.05) {
        const left = Math.cos(turn - w), last = SQUARE + b.half * Math.tan(turn - w), v = way(w);
        for (let on = 0; on < 28; on += 4) {
          const T = (hit.far * cos - on * cos - last * left) / (cos + left), R = T / Math.tan(w / 2);
          if (R < b.half + 10) break;
          const f = { x: p.x + sx * (on + T) + v.x * (T + last), z: p.z + sz * (on + T) + v.z * (T + last), tx: hit.nz, tz: -hit.nx }, room = b.half / left + 5;
          if (!streets.blocks.some((o) => {
            const k = kerbAt(o, o.kerb, f); // not `round`: openMouths changes that
            return k && k.u > room && k.l - k.u > room;
          })) continue;
          if (on) put(p.x + sx * on, p.z + sz * on);
          for (let i = 1, m = Math.ceil((R * w) / 5); i <= m; i++) {
            const u = (w * i) / m, go = on + R * Math.sin(u), q = R * (1 - Math.cos(u)) * side;
            put(p.x + sx * go - sz * q, p.z + sz * go + sx * q);
          }
          put(f.x, f.z);
          return o.reverse();
        }
      }
      return straight();
    };
    pts.push(...lead(b.a, -ux, -uz));
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = b.a.x + dx * t, z = b.a.z + dz * t, y = bridgeDeck(b, t, ga, gb);
      // Near its ends the deck lies on the ground: never let a bump come through it.
      pts.push({ x, z, y: Math.min(t, 1 - t) * L < 160 ? Math.max(y, h.heightAt(x, z) + 0.2) : y });
    }
    // At Queens the expressway carries on where the bridge ends.
    if (b !== BRIDGES[0]) pts.push(...lead(b.b, ux, uz).reverse());
    down({ kind: "bridge", pts, half: b.half, road: Road.Avenue, feet: [null, null], deck: true });
  }

  const line = curve(HIGHWAY, 10), at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
  const L = at[at.length - 1], g = line.map((p) => h.heightAt(p.x, p.z));
  // The ground under it, evened out over 100 m: a viaduct doesn't follow every bump.
  const even = (i: number) => {
    let s = 0, n = 0;
    for (let k = -5; k <= 5; k++) if (g[i + k] !== undefined) (s += g[i + k]), n++;
    return s / n;
  };
  const y = line.map((_, i) => {
    const low = Math.min(1, highwayLift(at[i], L) / 3);
    return Math.max(g[i] + 0.2, g[i] + (even(i) - g[i]) * low + highwayLift(at[i], L));
  });
  down({ kind: "highway", pts: line.map((p, i) => ({ ...p, y: y[i] })), half: HALF[0], road: Road.Avenue, feet: [null, null], deck: true });

  // The airport paves its own end of the gate road, up to the last point of this curve inside its fence
  // (airport/plan.ts, GATE_PAVED): ours carries on from that very point to the expressway.
  const gate = curve(GATE_ROAD, 12);
  while (gate.length > 2 && gate[1].z > FIELD.center.z - FIELD.half.z - 14) gate.shift();
  if (gate.length > 1) out.push({ kind: "gate", pts: gate.map((p) => ({ ...p, y: h.heightAt(p.x, p.z) + 0.1 })), half: HALF[1], road: Road.Street, feet: [null, null], deck: false });
  return out;
}

/** Room for the raised roads: is a circle clear of them? `half` metres either side of each piece. */
export class Corridors {
  private segs: { a: P2; b: P2; half: number }[] = [];
  constructor(ribbons: readonly Ribbon[], margin: number) {
    // The bridges' towers stand on bases 23 m to each side of the road and up to 13 m along it (landmarks/bridges.ts).
    if (ribbons.some((r) => r.kind === "bridge")) for (const { a, b, at } of BRIDGES) {
      const L = Math.hypot(b.x - a.x, b.z - a.z), nx = (-(b.z - a.z) / L) * 23, nz = ((b.x - a.x) / L) * 23;
      for (const t of at) {
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        this.segs.push({ a: { x: x - nx, z: z - nz }, b: { x: x + nx, z: z + nz }, half: 13 + margin });
      }
    }
    // A bridge's piers and anchorages stand up to 8 m wider than its road (landmarks/bridges.ts).
    // Every fourth point is plenty: they are 10 m apart on gentle curves.
    for (const r of ribbons) for (let i = 0; i + 1 < r.pts.length; i += 4) this.segs.push({ a: r.pts[i], b: r.pts[Math.min(r.pts.length - 1, i + 4)], half: r.half + margin + (r.kind === "bridge" ? 5 : 0) });
  }
  clear(x: number, z: number, r: number): boolean {
    for (const { a, b, half } of this.segs) {
      const dx = b.x - a.x, dz = b.z - a.z, px = x - a.x, pz = z - a.z, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / L2)), qx = px - dx * t, qz = pz - dz * t;
      if (qx * qx + qz * qz < (half + r) ** 2) return false;
    }
    return true;
  }
}
