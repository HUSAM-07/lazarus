import type { Use } from "../city/buildings";
import { area, inside } from "../city/geo";
import { planRibbons } from "../city/roads";
import type { Light } from "../city/lights";
import { downtown, HALF, Road, type Streets } from "../city/streets";
import { AVENUES, inland, streetNumber, toGrid } from "../layout";
import type { HeightField, SolidBox, Solids } from "../types";
import { mulberry32 } from "../../engine/noise";
import { F } from "./furniture";
import { isWide, lanesOf, ROAD_Y, STOP_LINE, streetId, WALK_Y } from "./lanes";
import type { Pavement, Side } from "./pavement";
import type { Scatter } from "./scatter";
import type { Signals } from "./signals";
import { Model } from "./traffic";
import { SHORE, WALK } from "./walks";

export interface Tree {
  x: number;
  y: number;
  z: number;
  /** Full height and crown radius (m). */
  h: number;
  r: number;
  /** 0 honey locust, 1 plane, 2 ginkgo, 3 whatever grows in parks and back yards. */
  kind: number;
  tone: number;
}
export interface Placed {
  trees: Tree[];
  lights: Light[];
  /** Where steam comes out: height above the ground, and how strongly. */
  steam: { x: number; y: number; z: number; force: number }[];
}
type Plan = Streets & { use?: Use[]; gardens?: { x: number; z: number }[] };

const SHORT: Record<string, string> = Object.fromEntries(AVENUES.map((a, i) => [a.name, i < 7 ? `${11 - i} Av` : i < 10 ? a.name.replace(" Avenue", " Av") : `${13 - i} Av`]));
/** As on the green signs: "W 42 St", "5 Av", "Park Av". */
export function signName(name: string, e: number): string {
  const n = /^(\d+)(st|nd|rd|th) Street$/.exec(name);
  if (n) return `${e < 0 ? "W" : "E"} ${n[1]} St`;
  return SHORT[name] ?? name.replace(" Street", " St").replace(" Avenue", " Av").replace(" Place", " Pl").replace(" Drive", " Dr").replace(" Highway", " Hwy");
}
/** Every name on a sign, and which two each chain gets (west and east of Fifth differ). */
export function signNames(plan: Streets): { list: string[]; of: Int16Array } {
  const list: string[] = [], at = new Map<string, number>(), of = new Int16Array(plan.chains.length).fill(511);
  plan.chains.forEach((c, i) => {
    const p = c.pts[0], q = c.pts[c.pts.length - 1], g = toGrid((p.x + q.x) / 2, (p.z + q.z) / 2), id = streetId(p, q);
    const name = c.name ?? (id?.kind === "avenue" ? AVENUES[id.i].name : id?.kind === "street" ? `${streetNumber(g.s)}th Street` : id ? "Broadway" : "");
    if (!name) return;
    const s = signName(name, g.e);
    let k = at.get(s);
    if (k === undefined && list.length < 280) at.set(s, (k = list.push(s) - 1));
    of[i] = k ?? 511;
  });
  return { list, of };
}

/** How tall things are (m, 3 unless listed), and how far they reach from their middle (0.5). */
const TOP: Partial<Record<F, number>> = { [F.Signal]: 6.5, [F.Post]: 4.2, [F.Sign]: 3.6, [F.Cobra]: 9.8, [F.Crook]: 6, [F.Shed]: 4.3, [F.Flag]: 7.8, [F.Parked]: 1.8 };
const REACH: Partial<Record<F, number>> = { [F.Cobra]: 2.6, [F.Signal]: 1.5, [F.Parked]: 2.5, [F.Subway]: 3, [F.Shelter]: 2, [F.Newsstand]: 2, [F.Shed]: 1.6, [F.Cart]: 1, [F.Bench]: 1, [F.Flag]: 2 };

/**
 * Where nothing may stand: in the lanes of any street but its own, on a raised road or its landing, and under one where
 * it is so low that the thing would reach into it.
 */
async function keepClear(plan: Plan, h: HeightField, breathe: () => Promise<void>) {
  interface Piece { ax: number; az: number; bx: number; bz: number; half: number; chain: number; y0: number; y1: number }
  const cells = new Map<number, Piece[]>(), C = 64, key = (i: number, j: number) => (i + 4096) * 8192 + j + 4096;
  const lay = (p: Piece, far: number) => {
    for (let i = Math.floor((Math.min(p.ax, p.bx) - far) / C); i <= Math.floor((Math.max(p.ax, p.bx) + far) / C); i++) for (let j = Math.floor((Math.min(p.az, p.bz) - far) / C); j <= Math.floor((Math.max(p.az, p.bz) + far) / C); j++) {
      const l = cells.get(key(i, j));
      if (l) l.push(p);
      else cells.set(key(i, j), [p]);
    }
  };
  for (const [chain, c] of plan.chains.entries()) {
    if (chain % 1500 === 1499) await breathe();
    if (lanesOf(c.road, c.pts[0], c.pts[c.pts.length - 1]).closed) continue;
    for (let i = 0; i + 1 < c.pts.length; i++) lay({ ax: c.pts[i].x, az: c.pts[i].z, bx: c.pts[i + 1].x, bz: c.pts[i + 1].z, half: HALF[c.road] - 0.25, chain, y0: NaN, y1: NaN }, 14);
  }
  await breathe();
  for (const r of planRibbons(plan, h)) for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    lay({ ax: a.x, az: a.z, bx: b.x, bz: b.z, half: r.half + 1, chain: -1, y0: a.y, y1: b.y }, 22);
  }
  /** Something `top` metres tall that reaches `r` from its middle, on the ground at `y`; `own`: the street it belongs in. */
  return (x: number, y: number, z: number, top: number, r: number, own: number): boolean => {
    for (const p of cells.get(key(Math.floor(x / C), Math.floor(z / C))) ?? []) {
      const dx = p.bx - p.ax, dz = p.bz - p.az, t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - p.ax - dx * t, z - p.az - dz * t);
      if (p.chain >= 0) {
        if (p.chain !== own && d < p.half) return false;
      } else if (d < p.half + r) {
        // A metre of girders under the road, and air under those.
        const deck = p.y0 + (p.y1 - p.y0) * t - y;
        if (deck < 3.5 || top + 1.5 > deck) return false;
      }
    }
    return true;
  };
}

/** Everything that stands still on the pavements and at the kerbs. */
export async function place(plan: Plan, pave: Pavement, signals: Signals, names: Int16Array, h: HeightField, solids: Solids, out: Pick<Scatter, "add">, breathe: () => Promise<void>): Promise<Placed> {
  const rand = mulberry32(1898), trees: Tree[] = [], lights: Light[] = [], steam: Placed["steam"] = [], found: SolidBox[] = [];
  const { chains, nodes } = plan, clear = await keepClear(plan, h, breathe);
  await breathe();
  /** False: no room there. `own`: the street whose roadway it may stand in. */
  const add = (k: F, x: number, y: number, z: number, angle: number, a = 0, b = 0, c = 0, d = 0, own = -1): boolean => {
    if (!clear(x, y, z, TOP[k] ?? 3, REACH[k] ?? 0.5, own)) return false;
    out.add(k, x, y, z, angle, a, b, c, d);
    return true;
  };
  const plant = (t: Tree) => {
    if (clear(t.x, t.y, t.z, t.h, t.r * 0.7, -1)) trees.push(t);
  };

  const furnish = (side: Side) => {
    const c = chains[side.chain], r = c.road, ends = [c.pts[0], c.pts[c.pts.length - 1]] as const, lanes = lanesOf(r, ...ends);
    const dir = Math.sign(side.s1 - side.s0), t0 = (s: number) => (s - side.s0) * dir, A = c.setA + 4.5, B = c.length - c.setB - 4.5;
    const lo = Math.max(1, dir > 0 ? t0(A) : t0(B)), hi = Math.min(side.len - 1, dir > 0 ? t0(B) : t0(A));
    if (hi - lo < 4 || side.block === -2) return;
    const mx = side.ax + side.ux * side.len * 0.5, mz = side.az + side.uz * side.len * 0.5, g = toGrid(mx, mz), id = streetId(...ends);
    const island = g.e > -1150 && g.e < 1400 && g.s > -100 && g.s < 10500, use: Use = side.block < 0 ? "house" : (plan.use?.[side.block] ?? "mid"), busy = island ? Math.max(0, 1.5 - downtown(mx, mz)) : 0;
    const avenue = r === Road.Avenue, turn = Math.atan2(side.nx, side.nz), river = inland(mx - side.nx * 8, mz - side.nz * 8) < 26;
    const at = (t: number, off: number) => ({ x: side.ax + side.ux * t + side.nx * off, z: side.az + side.uz * t + side.nz * off });
    const put = (k: F, t: number, off: number, a = rand(), b = 0, d = 0, w = 0, spin = turn) => {
      const p = at(t, off);
      return add(k, p.x, h.heightAt(p.x, p.z) + (off > 0 ? WALK_Y : ROAD_Y), p.z, spin, a, b, d, w, side.chain);
    };
    // Stretches of kerb already spoken for, and stretches where nobody may park.
    const taken: [number, number][] = [], open: [number, number][] = [];
    const free = (t: number, w: number) => t - w > lo && t + w < hi && taken.every(([a, b]) => t + w < a || t - w > b);
    const take = (t: number, w: number, room = 0) => {
      taken.push([t - w, t + w]);
      if (room) open.push([t - room, t + room]);
    };
    /** Somewhere free for something 2w long, near `from` if given. */
    const find = (w: number, from?: number): number => {
      for (let i = 0; i < 6; i++) {
        const t = from === undefined ? lo + w + rand() * (hi - lo - 2 * w) : Math.min(hi - w - 0.05, Math.max(lo + w + 0.05, from + (rand() - 0.5) * 3 * i));
        if (free(t, w)) return t;
      }
      return NaN;
    };
    // Is this kerb on the right for somebody driving a → b? `goes`: which way the lane next to it runs. Buses stop on the right.
    const ofAB = (side.nz * side.ux - side.nx * side.uz) * dir > 0, goes = lanes.way || (ofAB ? 1 : -1), right = goes > 0 === ofAB;

    // Lamps first: they keep their beat.
    if (r < Road.Lane || dir > 0) {
      const gap = island ? 34 : 46, old = id?.kind === "broadway" || (id?.kind === "avenue" && (id.i === 6 || id.i === 7)) || (island && g.s < 1500 && r === Road.Lane), kind = old ? F.Crook : F.Cobra;
      for (let t = lo + 3 + (dir > 0 ? 0 : gap / 2); t < hi - 1; t += gap) {
        if (!put(kind, t, 0.55)) continue;
        take(t, 1.2);
        const p = at(t, old ? -0.57 : -1.85), y = h.heightAt(p.x, p.z) + (old ? 5.0 : 9.1);
        lights.push({ x: p.x, y, z: p.z, r: old ? 3.6 : 4.0, g: old ? 2.5 : 3.1, b: old ? 1.3 : 2.1, size: old ? 1.6 : 2, type: 0, phase: 0, dx: 0, dz: 0 });
      }
    }
    if (island && avenue && right && busy > 0 && rand() < 0.3) {
      const t = find(3, lo + 9);
      if (t > 0) put(F.Shelter, t, 1.35), take(t, 3.2, 11);
    }
    if (rand() < (island ? 0.6 : 0.35)) {
      const t = find(0.6);
      if (t > 0) put(F.Hydrant, t, 0.5), take(t, 0.8, 3.6);
    }
    if (island && r < Road.Lane) {
      for (const e of [lo + 1.2, hi - 1.2]) {
        const near = e < (lo + hi) / 2 ? 1 : -1;
        if (rand() < 0.35 + 0.5 * busy) {
          const t = find(0.4, e);
          if (t > 0) put(F.Bin, t, 0.6), take(t, 0.5);
        }
        if (avenue && rand() < 0.3 * busy + 0.06) {
          const t = find(1.05, e + near * 3);
          if (t > 0) put(F.Newsboxes, t, 0.55), take(t, 1.2);
        }
        if (avenue && rand() < 0.16) {
          const t = find(0.4, e + near * 5);
          if (t > 0) put(F.Mailbox, t, 0.6), take(t, 0.5);
        }
      }
      if (avenue && busy > 0) {
        if (rand() < 0.16 * busy) {
          const t = find(2.1);
          if (t > 0) put(F.Newsstand, t, 1.2), take(t, 2.4);
        }
        if (rand() < 0.3 * busy) {
          const t = find(1.4);
          if (t > 0) put(F.Cart, t, 0.85), take(t, 1.6);
        }
        if (rand() < 0.4 * busy) {
          const t = find(0.5);
          if (t > 0) put(F.Kiosk, t, 0.75, rand(), 0, 0, 0, turn + Math.PI / 2), take(t, 0.7);
        }
      }
      if (rand() < 0.35 * busy + 0.1) {
        const t = find(1);
        if (t > 0) put(F.Rack, t, 0.7), take(t, 1.1);
      }
      // Under the street the air is hot and wet.
      if (busy > 0.35 && lanes.park && rand() < 0.045) {
        const t = find(1.5);
        if (t > 0) {
          const p = at(t, -(HALF[r] - lanes.park)), y = h.heightAt(p.x, p.z);
          if (add(F.Stack, p.x, y + ROAD_Y, p.z, 0, rand(), 0, 0, 0, side.chain)) {
            steam.push({ x: p.x, y: y + 2.95, z: p.z, force: 1 });
            open.push([t - 4, t + 4]);
          }
        }
      }
    }
    // Subway: by the wide streets of the avenues that have a line under them.
    if (island && avenue && dir > 0 && id && (id.kind === "broadway" || (id.kind === "avenue" && [3, 4, 5, 8, 9].includes(id.i)))) {
      const wide = [c.a, c.b].map((n) => nodes[n].chains.some((k) => {
        const q = streetId(chains[k].pts[0], chains[k].pts[chains[k].pts.length - 1]);
        return q?.kind === "street" && isWide(q.k);
      }));
      // As near the corner as the posts and bins there leave room.
      let t = NaN;
      for (let d = 4; d < 26 && !(t > 0) && (wide[0] || wide[1]); d++) {
        const q = wide[0] ? lo + d : hi - d;
        if (q > lo + 3.6 && q < hi - 3.6 && free(q, 3.6)) t = q;
      }
      if (t > 0) {
        // The way in faces the corner.
        put(F.Subway, t, 1.35, rand(), 0, 0, 0, wide[0] ? turn + (side.ux * side.nz - side.uz * side.nx > 0 ? 0 : Math.PI) : turn + (side.ux * side.nz - side.uz * side.nx > 0 ? Math.PI : 0));
        take(t, 3.7);
      }
    }
    // Sheds and flags belong to buildings: only where there is a wall behind the pavement.
    if (busy > 0 && r < Road.Lane && side.wide > 3) {
      const wall = (t: number) => {
        const p = at(t, side.wide + 1.5), n = solids.query(p.x, p.z, 0.5, found);
        for (let i = 0; i < n; i++) if (found[i].y1 > h.heightAt(p.x, p.z) + 12) return true;
        return false;
      };
      if (rand() < 0.09) {
        const n = 3 + Math.floor(rand() * 8), a = lo + 1.5 + rand() * Math.max(0, hi - lo - n * 3);
        for (let i = 0; i < n && a + i * 3 < hi; i++) if (wall(a + i * 3)) put(F.Shed, a + i * 3, side.wide, 0, 0, 0, Math.min(15, side.wide - 1.15));
        taken.push([a - 2, a + n * 3]);
      } else if (rand() < 0.13 * busy) {
        const n = 1 + Math.floor(rand() * 4), a = lo + 4 + rand() * (hi - lo) * 0.6, seed = rand();
        for (let i = 0; i < n && a + i * 5 < hi; i++) if (wall(a + i * 5)) put(F.Flag, a + i * 5, side.wide, (seed + i * 0.31) % 1);
      }
    }
    // Trees in their pits: honey locusts most, then planes and ginkgos, a street usually keeping to one.
    const leafy = (use === "core" ? 0.42 : use === "industry" ? 0.1 : use === "house" ? 0.6 : 0.62) * (island ? 1 : 0.5), pick = rand(), kind = pick < 0.46 ? 0 : pick < 0.76 ? 1 : 2;
    for (let t = lo + 2 + rand() * 4; t < hi - 1; t += 8.4 + rand() * 2) {
      if (rand() > leafy || !free(t, 0.9)) continue;
      const p = at(t, 0.95), k = rand() < 0.8 ? kind : Math.floor(rand() * 3), big = (k === 1 ? 13 : k === 0 ? 10 : 9.5) * (0.62 + 0.55 * rand());
      take(t, 0.9);
      plant({ x: p.x, y: h.heightAt(p.x, p.z) + WALK_Y - 0.02, z: p.z, h: big, r: Math.min(big * (k === 2 ? 0.27 : 0.36), side.wide * 0.55 + 2.2), kind: k, tone: rand() });
    }
    // The parked row, nose to tail.
    if (lanes.park && !river && !lanes.closed) {
      const off = -(HALF[r] - lanes.park), front = goes * dir, yaw = Math.atan2(-side.uz * front, side.ux * front), stop = STOP_LINE - 3;
      const full = island ? (busy > 0 ? 0.92 : 0.96) : 0.7;
      for (let t = lo + stop + 2.4; t < hi - stop - 2.4; t += 5.5 + rand() * 0.7) {
        const k = rand(), van = k < 0.07, need = van ? 3.3 : 2.6;
        if (rand() > full || open.some(([a, b]) => t + need > a && t - need < b)) continue;
        put(F.Parked, t, off + (rand() - 0.5) * 0.16, rand(), van ? Model.Van : k < 0.55 ? Model.Suv : Model.Sedan, 0, 0, yaw + (rand() - 0.5) * 0.025);
        if (van) t += 0.8;
      }
    }
  };
  for (const [i, s] of pave.sides.entries()) {
    if (i % 60 === 0) await breathe();
    if (s.chain >= 0) furnish(s);
  }

  // Corners: signals for whoever comes across from the other side, or just the names.
  const outward = (n: number, k: number) => {
    const c = chains[k], p = c.pts, m = p.length, [a, b] = c.a === n ? [p[0], p[1]] : [p[m - 1], p[m - 2]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
  };
  /** Does traffic on this chain drive towards the junction? */
  const arrives = (n: number, k: number) => {
    const c = chains[k], w = lanesOf(c.road, c.pts[0], c.pts[c.pts.length - 1]);
    return !w.closed && (w.way === 0 || (w.way > 0) === (c.b === n));
  };
  const signed = new Set<number>();
  for (const [i, k] of pave.corners.entries()) {
    if (i % 200 === 0) await breathe();
    const pair = names[k.chain] + 512 * names[k.cross], angle = Math.atan2(-k.dz, k.dx), y = h.heightAt(k.x, k.z) + WALK_Y;
    if (signals.has(k.node)) {
      const facing = nodes[k.node].chains.some((q) => {
        const o = outward(k.node, q);
        return o.x * k.dx + o.z * k.dz < -0.8 && arrives(k.node, q);
      });
      add(facing ? F.Signal : F.Post, k.x, y, k.z, angle, signals.offset[k.node], signals.phaseOf(k.chain, k.node) + 2 * signals.shutAt(k.chain, k.node) + 4 * signals.shutAt(k.cross, k.node), pair);
    } else if (names[k.chain] < 511 && !signed.has(k.node)) {
      signed.add(k.node);
      add(F.Sign, k.x, y, k.z, angle, 0, 0, pair);
    }
  }
  // Where a street ends against another, its drivers look at a post across the junction.
  for (const [n, N] of nodes.entries()) {
    if (n % 200 === 0) await breathe();
    if (!signals.has(n)) continue;
    const legs = N.chains.map((k) => ({ k, d: outward(n, k) }));
    for (const { k, d } of legs) {
      if (!arrives(n, k) || legs.some((o) => o.d.x * d.x + o.d.z * d.z < -0.8)) continue;
      const cross = legs.find((o) => o.k !== k)!, far = HALF[chains[cross.k].road] + 0.9, w = HALF[chains[k].road] - 0.6, x = N.x - d.x * far + d.z * w, z = N.z - d.z * far - d.x * w;
      add(F.Signal, x, h.heightAt(x, z) + WALK_Y, z, Math.atan2(d.z, -d.x), signals.offset[n], signals.phaseOf(k, n), names[k] + 512 * names[cross.k]);
    }
  }

  // Whoever comes down off a bridge looks at a light on the far pavement of the street he runs into.
  for (const r of planRibbons(plan, h).entries()) for (const [end, f] of r[1].feet.entries()) {
    const m = plan.mouths?.find((o) => o.ribbon === r[0] && o.end === end);
    if (!f || !m) continue;
    if (!signals.has(m.node)) {
      // No junction near enough for a light: he gives way, and a sign on his right says so.
      for (const [up, w] of [[3, 1.8], [6, 1.8], [3, 2.8], [6, 2.8], [10, 2.8], [3, 4.5], [10, 4.5], [16, 3]]) {
        const x = f.x + f.dx * up + f.dz * (r[1].half + w), z = f.z + f.dz * up - f.dx * (r[1].half + w);
        if (add(F.Yield, x, h.heightAt(x, z) + WALK_Y, z, Math.atan2(f.dz, -f.dx))) break;
      }
      continue;
    }
    const far = 2 * HALF[chains[f.chain].road] + 0.9;
    for (const w of [r[1].half - 0.6, 5, -5, 0.6 - r[1].half]) {
      const x = f.x - f.dx * far + f.dz * w, z = f.z - f.dz * far - f.dx * w;
      if (add(F.Signal, x, h.heightAt(x, z) + WALK_Y, z, Math.atan2(f.dz, -f.dx), signals.offset[m.node], 0, names[f.chain] + 512 * names[f.chain])) break;
    }
  }

  // Streets closed to cars: tables, planters at the ends, trees in tubs.
  for (const s of pave.sides) {
    if (s.block !== -2) continue;
    await breathe();
    const turn = Math.atan2(s.nx, s.nz);
    const put = (k: F, t: number, off: number, spin: number) => {
      const x = s.ax + s.ux * t + s.nx * off, z = s.az + s.uz * t + s.nz * off;
      add(k, x, h.heightAt(x, z) + ROAD_Y, z, spin, rand());
    };
    for (let o = 1; o < 16; o += 1.9) put(F.Planter, 0.5, o, 0);
    for (let t = 6; t < s.len * 0.5; t += 3.2) for (const o of [2.2, 5.2]) if (rand() < 0.6) put(F.Tables, t + rand(), o + rand(), rand() * 6);
    for (let t = 8; t < s.len - 4; t += 11) put(F.Bench, t, 0.8, turn + Math.PI);
  }
  // The esplanade, on the paving `terrain/quay.ts` lays: benches that look at the water, lamps, and trees in the planted strip, which opens every 36 m.
  for (const [i, s] of pave.sides.entries()) {
    if (s.block !== WALK || s.wide < 4) continue;
    if (i % 30 === 0) await breathe();
    const turn = Math.atan2(s.nx, s.nz), at = (u: number, d: number) => ({ x: s.ax + s.ux * (u - s.s0) + s.nx * (d - SHORE), z: s.az + s.uz * (u - s.s0) + s.nz * (d - SHORE) });
    const put = (k: F, u: number, d: number, spin: number, a = rand()) => {
      const p = at(u, d);
      return add(k, p.x, h.heightAt(p.x, p.z) + 0.02, p.z, spin, a);
    };
    for (let q = Math.ceil(s.s0 / 4.5); q * 4.5 < s.s1; q++) {
      const u = q * 4.5, w = q % 8;
      if (w === 0) {
        const l = at(u, 5.9);
        if (put(F.Crook, u, 7.0, turn)) lights.push({ x: l.x, y: h.heightAt(l.x, l.z) + 4.85, z: l.z, r: 3.6, g: 2.5, b: 1.3, size: 1.6, type: 0, phase: 0, dx: 0, dz: 0 });
      } else if (w === 1 || w === 3 || w === 5) put(F.Bench, u, 6.7, turn);
      else if (w === 7 && rand() < 0.6) put(F.Bin, u, 6.9, turn);
      if ((w === 2 || w === 4 || w === 0) && rand() < 0.85) {
        const p = at(u, 9.2), y = h.heightAt(p.x, p.z), big = 9 * (0.65 + 0.5 * rand());
        if (!solids.query(p.x, p.z, 3.5, found)) plant({ x: p.x, y, z: p.z, h: big, r: big * 0.36, kind: rand() < 0.7 ? 0 : 1, tone: rand() });
      }
    }
  }
  // Manholes.
  for (const [i, c] of chains.entries()) {
    if (i % 500 === 0) await breathe();
    const a = c.pts[0], b = c.pts[c.pts.length - 1], x = a.x + (b.x - a.x) * 0.37, z = a.z + (b.z - a.z) * 0.37;
    if (c.road < Road.Lane && downtown(x, z) < 1.2 && toGrid(x, z).e < 1000 && rand() < 0.075) steam.push({ x, y: h.heightAt(x, z) + 0.06, z, force: 0.45 });
  }

  // Parks and back yards.
  for (const [i, b] of plan.blocks.entries()) {
    if (plan.use?.[i] !== "park" || !b.inner.length) continue;
    await breathe();
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of b.inner) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
    const n = Math.min(500, area(b.inner) / 170);
    for (let k = 0; k < n; k++) {
      const x = x0 + (x1 - x0) * rand(), z = z0 + (z1 - z0) * rand(), big = 9 + 8 * rand();
      if (inside(b.inner, x, z) && !solids.query(x, z, 3, found)) plant({ x, y: h.heightAt(x, z), z, h: big, r: big * 0.37, kind: 3, tone: rand() });
    }
  }
  for (const [i, g] of (plan.gardens ?? []).entries()) {
    if (i % 500 === 0) await breathe();
    const big = 6 + 5 * rand();
    if (rand() < 0.5 && !solids.query(g.x, g.z, 1.2, found)) plant({ x: g.x, y: h.heightAt(g.x, g.z), z: g.z, h: big, r: big * 0.36, kind: 3, tone: rand() });
  }
  return { trees, lights, steam };
}
