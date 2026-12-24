import type { P2 } from "../layout";
import type { Block, Streets } from "../city/streets";
import { isPlaza } from "./lanes";

/** One straight piece of kerb with the pavement behind it. */
export interface Side {
  /** Kerb from (ax, az) along (ux, uz) for `len` metres; (nx, nz) points away from the road. */
  ax: number;
  az: number;
  ux: number;
  uz: number;
  len: number;
  nx: number;
  nz: number;
  /** Kerb to building line (m). */
  wide: number;
  /** The street it lies along (−1: a cut corner), and how far along that street its two ends are. */
  chain: number;
  s0: number;
  s1: number;
  /** Index of the block (−1: the outside of town, −2: a street closed to cars, walked from edge to edge, −3: see `walks.ts`). */
  block: number;
  /** The pieces before and after it. */
  prev: number;
  next: number;
  /** Ways off it to other pieces, and how far along. */
  gates?: { at: number; side: number }[];
  /** The mouth of a bridge road (`Streets.mouths`) that this piece stops at, at its end (1) or its start (−1): the walk goes on over the crossing there. */
  mouth?: { id: number; way: 1 | -1 }[];
}
/** Where a corner post goes: 1.8 m in from both kerbs. (dx, dz): the way out along the road that has this corner on its right. */
export interface Corner {
  x: number;
  z: number;
  node: number;
  /** The road this is the far right corner of, for a driver going (dx, dz), and the one that crosses it. */
  chain: number;
  cross: number;
  dx: number;
  dz: number;
}
export interface Pavement {
  sides: Side[];
  /** Pieces along each street. */
  along: number[][];
  corners: Corner[];
}

/** The pavements of the whole town as straight pieces: people walk them, and everything on them is placed by them. */
export async function layPavement(plan: Streets, breathe: () => Promise<void>): Promise<Pavement> {
  const sides: Side[] = [], along: number[][] = plan.chains.map(() => []), corners: Corner[] = [];
  const lay = (b: Block, id: number) => {
    const { kerb, round, walk, edges } = b, n = round.length, m = kerb.length, first = sides.length;
    if (n < 3 || walk.length !== n) return;
    const open = id < 0 ? [] : (plan.mouths ?? []).map((m, i) => ({ ...m, i })).filter((m) => m.block === id);
    let before: Side["mouth"];
    // Both run round the block from the same corner: the edge a piece lies on is this one or a later one.
    let e = 0;
    for (let i = 0; i < n; i++) {
      // Nobody walks round a bridge's mouth, up one side of the road and down the other.
      const gap = open.find((m) => i >= m.first && i < m.first + m.count - 1);
      if (gap) {
        if (i === gap.first) {
          if (sides.length > first) (sides[sides.length - 1].mouth ??= []).push({ id: gap.i, way: 1 });
          before = [{ id: gap.i, way: -1 }];
        }
        continue;
      }
      const a = round[i], c = round[(i + 1) % n], len = Math.hypot(c.x - a.x, c.z - a.z);
      if (len < 0.05) continue;
      const ux = (c.x - a.x) / len, uz = (c.z - a.z) / len, w = walk[i], mx = (a.x + c.x) / 2, mz = (a.z + c.z) / 2;
      // Which side the building line is on.
      const v = walk[(i + 1) % n], side = (w.x + v.x - 2 * mx) * -uz + (w.z + v.z - 2 * mz) * ux > 0 ? 1 : -1, nx = -uz * side, nz = ux * side;
      const wide = Math.max(1.4, ((w.x + v.x) / 2 - mx) * nx + ((w.z + v.z) / 2 - mz) * nz);
      let chain = -1, s0 = 0, s1 = 0;
      for (let k = 0; k < m && chain < 0; k++) {
        const j = (e + k) % m, p = kerb[j], q = kerb[(j + 1) % m], l = Math.hypot(q.x - p.x, q.z - p.z) || 1, dx = (q.x - p.x) / l, dz = (q.z - p.z) / l;
        const t = (mx - p.x) * dx + (mz - p.z) * dz;
        if (ux * dx + uz * dz < 0.999 || t < 0 || t > l || Math.abs((mx - p.x) * dz - (mz - p.z) * dx) > 0.3) continue;
        e = j;
        const g = edges[j], o = b.outer[j], dir = Math.sign(g.s1 - g.s0);
        chain = g.chain;
        s0 = g.s0 + dir * ((a.x - o.x) * dx + (a.z - o.z) * dz);
        s1 = g.s0 + dir * ((c.x - o.x) * dx + (c.z - o.z) * dz);
      }
      if (chain >= 0) along[chain].push(sides.length);
      sides.push({ ax: a.x, az: a.z, ux, uz, len, nx, nz, wide, chain, s0, s1, block: id, prev: sides.length - 1, next: sides.length + 1, mouth: before });
      before = undefined;
    }
    if (sides.length === first) return;
    sides[first].prev = sides.length - 1;
    sides[sides.length - 1].next = first;
    if (open.some((m) => m.first === 0)) (sides[sides.length - 1].mouth ??= []).push({ id: open.find((m) => m.first === 0)!.i, way: 1 });
    for (let i = 0; i < m; i++) {
      const p = edges[(i + m - 1) % m], q = edges[i];
      if (p.chain === q.chain) continue;
      const c = plan.chains[q.chain], node = q.s0 < q.s1 ? c.a : c.b, k = kerb[i], g = kerb[(i + 1) % m], f = kerb[(i + m - 1) % m];
      // Ways out of the junction along both kerbs.
      const lq = Math.hypot(g.x - k.x, g.z - k.z) || 1, lp = Math.hypot(f.x - k.x, f.z - k.z) || 1, qx = (g.x - k.x) / lq, qz = (g.z - k.z) / lq, px = (f.x - k.x) / lp, pz = (f.z - k.z) / lp;
      if (Math.abs(qx * pz - qz * px) < 0.35) continue;
      const x = k.x + (qx + px) * 1.8, z = k.z + (qz + pz) * 1.8;
      // Right of travel d is (−dz, dx): is the corner on the right of the way out along q, or along p?
      const N = plan.nodes[node], right = (x - N.x) * -qz + (z - N.z) * qx > 0;
      corners.push(right ? { x, z, node, chain: q.chain, cross: p.chain, dx: qx, dz: qz } : { x, z, node, chain: p.chain, cross: q.chain, dx: px, dz: pz });
    }
  };
  for (const [i, b] of plan.blocks.entries()) {
    if (i % 200 === 0) await breathe();
    lay(b, i);
  }
  for (const b of plan.rims) {
    await breathe();
    lay(b, -1);
  }
  // Closed streets: one strip down the middle, there and back.
  plan.chains.forEach((c, i) => {
    const a = c.pts[0], b = c.pts[c.pts.length - 1];
    if (!isPlaza(a, b)) return;
    const l = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / l, uz = (b.z - a.z) / l, len = l - c.setA - c.setB - 8, id = sides.length;
    if (len < 12) return;
    const from = (d: number, side: number): P2 => ({ x: a.x + ux * d + -uz * side, z: a.z + uz * d + ux * side });
    const p = from(c.setA + 4, -8), q = from(l - c.setB - 4, 8);
    sides.push({ ax: p.x, az: p.z, ux, uz, len, nx: -uz, nz: ux, wide: 16, chain: i, s0: c.setA + 4, s1: l - c.setB - 4, block: -2, prev: id + 1, next: id + 1 });
    sides.push({ ax: q.x, az: q.z, ux: -ux, uz: -uz, len, nx: uz, nz: -ux, wide: 16, chain: i, s0: l - c.setB - 4, s1: c.setA + 4, block: -2, prev: id, next: id });
  });
  return { sides, along, corners };
}
