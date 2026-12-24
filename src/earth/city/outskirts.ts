import { cityEdge, inland } from "../layout";
import { suburb } from "../terrain/place";
import type { HeightField } from "../types";
import { Flag, Rim, Roof, Skin, type Building, type Part, type RGB } from "./buildings";
import { inside, smooth, type P2 } from "./geo";
import type { Corridors } from "./roads";
import type { Block, Streets } from "./streets";

/**
 * Where the planned streets end, terrain paints suburbs: streets, gardens and a roof on every lot (`tHomes` in
 * terrain/glsl.ts). These are the houses under those roofs, for the first 800 m out, fewer and fewer. The pattern is
 * worked out again here from the same hash, so each house stands on its own painted lot.
 */
const REACH = 800, HOOD = 1700, BLOCK_X = 236, BLOCK_Y = 74, LOT = 17;

/** terrain's `tHash`. */
function hash(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 8) / 16777216;
}

const WALLS: RGB[] = [[0.46, 0.45, 0.42], [0.36, 0.38, 0.4], [0.42, 0.38, 0.3], [0.25, 0.16, 0.13], [0.5, 0.49, 0.46], [0.3, 0.34, 0.34], [0.38, 0.28, 0.21], [0.2, 0.125, 0.105]];
const SHEDS: RGB[] = [[0.4, 0.42, 0.43], [0.47, 0.45, 0.41], [0.22, 0.28, 0.33], [0.3, 0.19, 0.15], [0.28, 0.3, 0.28]];
/** Trailers are mostly white; containers rust, blue and green. */
const TRAILERS: RGB[] = [[0.55, 0.55, 0.53], [0.3, 0.12, 0.08], [0.5, 0.5, 0.5], [0.08, 0.16, 0.27], [0.12, 0.22, 0.17], [0.36, 0.2, 0.08]];
/** The four roof colours terrain paints, by the house's number. */
const roofOf = (u: number): RGB => (u < 0.3 ? [0.115, 0.108, 0.104] : u < 0.55 ? [0.165, 0.122, 0.096] : u < 0.8 ? [0.21, 0.205, 0.2] : [0.3, 0.29, 0.275]);

export async function outskirts({ blocks, rims, chains }: Streets, roads: Corridors, h: HeightField, breathe: () => Promise<void>): Promise<Building[]> {
  const out: Building[] = [];
  // Blocks by 400 m square: a house must stand clear of every planned street.
  const cell = 400, near = new Map<string, Block[]>();
  let count = 0;
  for (const b of [...blocks, ...rims]) {
    if (count++ % 300 === 0) await breathe();
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of b.outer) (x0 = Math.min(x0, p.x)), (x1 = Math.max(x1, p.x)), (z0 = Math.min(z0, p.z)), (z1 = Math.max(z1, p.z));
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
      const k = `${i},${j}`, l = near.get(k);
      if (l) l.push(b);
      else near.set(k, [b]);
    }
  }
  const planned = (x: number, z: number) => near.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`)?.some((b) => inside(b.outer, x, z)) ?? false;

  // And the streets' own lines, a point every 10 m, by 100 m square: warehouses are wide enough to straddle one.
  await breathe();
  const lines = new Map<string, P2[]>();
  for (let j = 0; j < chains.length; j++) for (let i = 0, c = chains[j]; i + 1 < c.pts.length; i++) {
    if (i === 0 && j % 200 === 0) await breathe();
    const a = c.pts[i], b = c.pts[i + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 10);
    for (let k = 0; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }, key = `${Math.floor(p.x / 100)},${Math.floor(p.z / 100)}`, l = lines.get(key);
      if (l) l.push(p);
      else lines.set(key, [p]);
    }
  }
  await breathe();
  const street = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      if (lines.get(`${Math.floor(x / 100) + i},${Math.floor(z / 100) + j}`)?.some((p) => Math.hypot(p.x - x, p.z - z) < r)) return true;
    return false;
  };

  // Neighbourhoods: cells round scattered centres, each with its own grid.
  const centre = (i: number, j: number): P2 => ({ x: (i + 0.2 + 0.6 * hash(i + 900, j + 900)) * HOOD, z: (j + 0.2 + 0.6 * hash(i + 1900, j + 1900)) * HOOD });
  const hoodOf = (x: number, z: number): string => {
    const ci = Math.floor(x / HOOD - 0.5), cj = Math.floor(z / HOOD - 0.5);
    let best = Infinity, id = "";
    for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const c = centre(ci + a, cj + b), d = Math.hypot(x - c.x, z - c.z);
      if (d < best) (best = d), (id = `${ci + a},${cj + b}`);
    }
    return id;
  };
  for (let i = -6; i <= 6; i++) for (let j = -7; j <= 6; j++) {
    const c = centre(i, j), id = `${i},${j}`;
    if (Math.abs(cityEdge(c.x, c.z)) > REACH + 2400) continue;
    const a = hash(i + 411, j + 411) * 1.571, ca = Math.cos(a), sa = Math.sin(a), u0 = ca * c.x + sa * c.z, v0 = -sa * c.x + ca * c.z;
    for (let kx = Math.floor((u0 - 1900) / BLOCK_X); kx <= (u0 + 1900) / BLOCK_X; kx++) {
      await breathe();
      for (let ky = Math.floor((v0 - 1900) / BLOCK_Y); ky <= (v0 + 1900) / BLOCK_Y; ky++) {
        const mu = (kx + 0.5) * BLOCK_X, mv = (ky + 0.5) * BLOCK_Y, edge = cityEdge(ca * mu - sa * mv, sa * mu + ca * mv);
        if (edge > 420 || edge < -REACH - 120) continue;
        if (edge > 20) {
          // Between the last street and the first garden the ground is bare concrete: depots and warehouses.
          for (let n = 0; n < 3; n++) {
            const u = hash(n + kx * 31, ky + 5000), w = hash(n + kx * 31, ky + 6000), q = kx * BLOCK_X + 46 + n * 72, r = mv, x = ca * q - sa * r, z = sa * q + ca * r;
            const lot = { x, z, hx: 16 + 14 * u, hz: 11 + 12 * w, angle: -a, shear: 0 }, m = Math.hypot(lot.hx, lot.hz) + 6;
            if (u < 0.12 || cityEdge(x, z) < 10 || inland(x, z) < 60 || suburb(x, z, 0) < 0.6 || hoodOf(x, z) !== id || !roads.clear(x, z, m)) continue;
            if (street(x, z, m + 16) || [0, 1, 2, 3, 4, 5, 6, 7].some((i) => planned(x + m * Math.cos(i * 0.785), z + m * Math.sin(i * 0.785)))) continue;
            const metal = w > 0.4, tall = 6 + 5 * ((u * 9) % 1), k = SHEDS[Math.floor(((u * 7) % 1) * SHEDS.length)];
            const p: Part = { ...lot, y0: 0, y1: tall, skin: metal ? Skin.Metal : Skin.Brick, tint: k, roof: [Roof.Tar, Roof.Silver, Roof.Pale][Math.floor(w * 3)], rim: Rim.Parapet, taper: 1, round: 0, bay: metal ? 6 : 3.4, floor: metal ? tall : 4.2, unit: 0, flags: Flag.Left | Flag.Right | Flag.Back, base: 0, lit: 0.1, seed: u, detail: false, solid: true };
            // Trailers and containers backed up in a rank beside it, a few places empty.
            const rank: Part[] = [], side = u > 0.5 ? 1 : -1;
            for (let t = 0; t < 7; t++) {
              const e = hash(n + kx * 31 + t * 57, ky + 7000), du = -lot.hx + 3 + t * 3.6, dv = side * (lot.hz + 9);
              if (e < 0.3 || du > lot.hx - 1.5) continue;
              const tx = x + ca * du - sa * dv, tz = z + sa * du + ca * dv;
              if (cityEdge(tx, tz) < 12 || !roads.clear(tx, tz, 9) || planned(tx, tz) || street(tx, tz, 24)) continue;
              rank.push({ ...p, x: tx, z: tz, hx: 1.25, hz: e > 0.6 ? 6.4 : 3.1, y1: e > 0.6 ? 3.9 : 2.6, skin: Skin.Plain, tint: TRAILERS[Math.floor(e * 97) % TRAILERS.length], roof: Roof.Pale, rim: Rim.None, flags: 0, lit: 0, seed: e });
            }
            out.push({ parts: [p], plan: lot, height: tall, canyon: 6 });
            for (const q of rank) out.push({ parts: [q], plan: { x: q.x, z: q.z, hx: q.hx, hz: q.hz, angle: q.angle }, height: q.y1, canyon: 4 });
          }
        }
        if (edge > 160) continue;
        for (let row = 0; row < 2; row++) for (let n = 0; n < 13; n++) {
          const fx = (n + 0.5) * LOT;
          if (fx < 14 || fx > BLOCK_X - 17) continue;
          const u = hash(n + kx * 31, ky * 2 + row), w = hash(n + kx * 31 + 7, ky * 2 + row + 91);
          if (w < 0.06) continue;
          const q = kx * BLOCK_X + fx, r = ky * BLOCK_Y + (row ? BLOCK_Y - LOT : LOT), x = ca * q - sa * r, z = sa * q + ca * r, out1 = -cityEdge(x, z);
          if (out1 < -10 || ((u * 7.3 + w * 3.1) % 1) > smooth(REACH, 150, out1) || inland(x, z) < 40 || suburb(x, z, 0) < 0.6 || hoodOf(x, z) !== id) continue;
          if (planned(x, z) || planned(x + 16, z) || planned(x - 16, z) || planned(x, z + 16) || planned(x, z - 16) || !roads.clear(x, z, 14)) continue;
          const y = h.heightAt(x, z);
          if (Math.abs(h.heightAt(x + 8, z) - y) + Math.abs(h.heightAt(x, z + 8) - y) > 1.6) continue;
          const lot = { x, z, hx: 4.2 + 1.8 * u, hz: 4.6 + 2.6 * w, angle: row ? -a : Math.PI - a, shear: 0 }, tall = 3.1 * (w > 0.3 ? 2 : 1) + 0.5, top = roofOf(u), k = 0.85 + 0.3 * ((u * 13) % 1), wall = WALLS[Math.floor(((u * 5.7 + w) % 1) * WALLS.length)];
          const base: Part = { ...lot, y0: 0, y1: tall, skin: Skin.Brick, tint: [wall[0] * k, wall[1] * k, wall[2] * k], roof: u < 0.55 ? Roof.Tar : Roof.Pale, rim: Rim.None, taper: 1, round: 0, bay: 2.9, floor: 3, unit: lot.hx * 2, flags: Flag.Left | Flag.Right | Flag.Back, base: 0, lit: 0.25, seed: w, detail: false, solid: true };
          // The hipped roof, 0.4 m of eaves all round.
          const hip: Part = { ...base, hx: lot.hx + 0.4, hz: lot.hz + 0.4, y0: tall, y1: tall + 2.7, skin: Skin.Plain, tint: top, taper: 0.16, unit: 0, detail: true, solid: false };
          out.push({ parts: [base, hip], plan: lot, height: tall, canyon: 6 });
        }
      }
    }
  }
  return out;
}
