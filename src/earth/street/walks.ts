import { fromGrid, inland, LAND, type P2, PARK_LAND } from "../layout";
import { lakeLevel, PARK_PATHS } from "../terrain/park";
import { quay } from "../terrain/place";
import type { HeightField, SolidBox, Solids } from "../types";
import type { Pavement, Side } from "./pavement";

/** Walked ground that is no pavement: `Side.block` of the esplanade and the park's paths. */
export const WALK = -3;
/** Where the esplanade's strollers keep to: metres from the water's edge, and how wide (see terrain/quay.ts for the paving). */
export const SHORE = 1.4;
const SHORE_WIDE = 5, PATH_WIDE = 2.6, STEP = 24;

/**
 * Two more kinds of ground for people, as sides like any pavement's. The esplanade: `s0`–`s1` are the metres along that
 * the quay's own paving is laid out by. And Central Park's paths, joined to the pavements outside at the gates.
 */
export async function layWalks(pave: Pavement, h: HeightField, solids: Solids, breathe: () => Promise<void>) {
  const { sides } = pave, found: SolidBox[] = [];
  const built = (x: number, z: number, r: number) => {
    const g = h.heightAt(x, z), n = solids.query(x, z, r, found);
    for (let i = 0; i < n; i++) if (found[i].y1 > g + 1.3 && found[i].y0 < g + 2.5) return true;
    return false;
  };
  /** One straight piece from a to b; a dead end until something is joined to it. */
  const lay = (a: P2, b: P2, nx: number, nz: number, wide: number, s0: number, s1: number): number => {
    const len = Math.hypot(b.x - a.x, b.z - a.z), id = sides.length;
    sides.push({ ax: a.x, az: a.z, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len, len, nx, nz, wide, chain: -1, s0, s1, block: WALK, prev: id, next: id });
    return id;
  };
  const join = (a: number, b: number) => {
    sides[a].next = b;
    sides[b].prev = a;
  };

  let n = 0;
  for (const ring of LAND) {
    const m = ring.length;
    let turn = 0;
    ring.forEach(([x, z], i) => (turn += x * ring[(i + 1) % m][1] - ring[(i + 1) % m][0] * z));
    turn = Math.sign(turn);
    let last: P2 | null = null, along = 0, before = -1;
    for (let i = 0; i < m; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % m], len = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(len / STEP)), nx = (-(bz - az) / len) * turn, nz = ((bx - ax) / len) * turn;
      if (len > 6000) {
        last = null;
        continue;
      }
      for (let k = 0; k <= steps; k++) {
        if (n++ % 60 === 0) await breathe();
        const x = ax + ((bx - ax) * k) / steps, z = az + ((bz - az) * k) / steps;
        if (quay(x, z) <= 0.5) {
          last = null;
          before = -1;
          continue;
        }
        const d = SHORE - inland(x, z), p = { x: x + nx * d, z: z + nz * d };
        if (!last) along = 0;
        else if (k > 0) {
          const from = along;
          along += len / steps;
          if (Math.hypot(p.x - last.x, p.z - last.z) > 4 && !built((p.x + last.x) / 2 + nx * 2.5, (p.z + last.z) / 2 + nz * 2.5, 5)) {
            const id = lay(last, p, nx, nz, SHORE_WIDE, from, along);
            if (before >= 0) join(before, id);
            before = id;
          } else before = -1;
        }
        last = p;
      }
    }
  }

  const first = sides.length, ends: { side: number; x: number; z: number; front: boolean }[] = [];
  for (const path of PARK_PATHS) {
    await breathe();
    const p = path.map(([s, e]) => fromGrid(s, e)), out = (q: readonly [number, number]) => q[0] < PARK_LAND.s0 + 3 || q[0] > PARK_LAND.s1 - 3 || q[1] < PARK_LAND.e0 + 3 || q[1] > PARK_LAND.e1 - 3;
    // Both ends that go through the wall stop on the pavement outside.
    const doors = [0, p.length - 1].map((i) => (out(path[i]) ? door(sides, first, p[i], p[i === 0 ? 1 : i - 1]) : null));
    if (doors[0]) p[0] = doors[0].at;
    if (doors[1]) p[p.length - 1] = doors[1].at;
    let from = 0, before = -1;
    for (let i = 1; i < p.length; i++) {
      const a = p[from], b = p[i], c = p[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z);
      // On while it is straight.
      if (c && l < 24) {
        const q = Math.hypot(c.x - b.x, c.z - b.z);
        if (((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (l * q || 1) > 0.993) continue;
      }
      from = i;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l, wet = [a, { x: mx, z: mz }, b].some((q) => lakeLevel(q.x, q.z) > h.heightAt(q.x, q.z) - 0.1);
      if (l < 1 || wet) {
        before = -1;
        continue;
      }
      const w = PATH_WIDE / 2, id = lay({ x: a.x - nx * w, z: a.z - nz * w }, { x: b.x - nx * w, z: b.z - nz * w }, nx, nz, PATH_WIDE, 0, 0);
      if (before >= 0) join(before, id);
      else if (doors[0] && a === p[0]) (sides[id].prev = doors[0].side), (sides[doors[0].side].gates ??= []).push({ at: doors[0].t, side: id });
      else ends.push({ side: id, x: a.x, z: a.z, front: true });
      if (i === p.length - 1) {
        if (doors[1]) (sides[id].next = doors[1].side), (sides[doors[1].side].gates ??= []).push({ at: doors[1].t, side: id });
        else ends.push({ side: id, x: b.x, z: b.z, front: false });
      }
      before = id;
    }
  }
  // A path that ends on another goes on along it.
  for (const e of ends) {
    let best = 6, to = -1;
    for (let q = first; q < sides.length; q++) {
      if (Math.abs(q - e.side) < 2) continue;
      const s = sides[q], t = Math.max(0, Math.min(s.len, (e.x - s.ax) * s.ux + (e.z - s.az) * s.uz)), w = PATH_WIDE / 2, d = Math.hypot(e.x - s.ax - s.ux * t - s.nx * w, e.z - s.az - s.uz * t - s.nz * w);
      if (d < best) (best = d), (to = q);
    }
    if (to >= 0) sides[e.side][e.front ? "prev" : "next"] = to;
  }
}

/** The pavement outside a gate at `p`, whose path goes on to `to`: which piece, how far along it, and a spot on it. */
function door(sides: readonly Side[], n: number, p: P2, to: P2): { side: number; t: number; at: P2 } | null {
  let best = 14, out: { side: number; t: number; at: P2 } | null = null;
  const l = Math.hypot(to.x - p.x, to.z - p.z) || 1, dx = (to.x - p.x) / l, dz = (to.z - p.z) / l;
  for (let i = 0; i < n; i++) {
    const s = sides[i];
    if (s.chain < 0 || s.block === -2 || s.nx * dx + s.nz * dz < 0.3) continue;
    const t = (p.x - s.ax) * s.ux + (p.z - s.az) * s.uz, off = Math.abs((p.x - s.ax) * s.nx + (p.z - s.az) * s.nz);
    if (t < 1 || t > s.len - 1 || off >= best) continue;
    const o = Math.min(1.9, s.wide * 0.5);
    best = off;
    out = { side: i, t, at: { x: s.ax + s.ux * t + s.nx * o, z: s.az + s.uz * t + s.nz * o } };
  }
  return out;
}
