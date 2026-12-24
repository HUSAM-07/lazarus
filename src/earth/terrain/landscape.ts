import { EARTH, gradedHeight, inland, mountain, RIVER, riverDistance } from "../layout";
import { type Numbers, pack, type Shape, type unpack } from "../pack";
import { bakePark, PARK_W, type ParkBake } from "./park";
import { beach, levelled, marsh, NARROWS_LANDING, quay, suburb, town } from "./place";
import { riverLevel } from "./river";

/**
 * The bones of the land: uplift against rivers (the stream power law), solved on the CPU in a worker.
 *
 * Noise makes lumps; mountains are what's left when water has cut everything else away. Each cell rises at
 * `uplift` and is worn down at K·A^m·slope, A being the area that drains through it (Cordonnier 2016, after
 * Braun & Willett 2013). The steady state is a real drainage network: every valley leads to the sea, tributaries
 * meet at grade, ridges are sharp because nothing drains over them. Slopes are capped at the angle rock can
 * hold, which gives the straight mountainsides of the high range.
 *
 * Coarse to fine: the big valleys settle on a coarse grid (cheap, and water crosses it in few steps), each finer
 * grid only adds its own tributaries. `outer` covers 262 km, `inner` 41 km (4 km of margin round the detailed square).
 */
export const OUTER_N = 1024;
export const INNER_N = 1280;
export const INNER_SPAN = 40960;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (x: number, y: number) => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ (EARTH.seed * 7919);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Value noise, −1..1. */
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
  const p = hash(i, j), q = hash(i + 1, j), r = hash(i, j + 1), s = hash(i + 1, j + 1);
  return 2 * (p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b) - 1;
}
function fbm(x: number, y: number, octaves: number) {
  let sum = 0, amp = 0.5;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y);
    [x, y] = [1.62 * x + 1.18 * y + 17.3, -1.18 * x + 1.62 * y - 9.1];
    amp *= 0.5;
  }
  return sum;
}

/** How fast the ground rises (m per time unit, 1 = the heart of the range). */
function uplift(x: number, z: number, d: number): number {
  const m = mountain(x, z);
  // Lowland: Long Island hardly rises, New Jersey rolls, Staten Island stands up as one long hill.
  const long = smooth(-2000, 4000, x - 0.4 * z) * (1 - smooth(-4000, -9000, z));
  const plain = (0.012 + 0.05 * smooth(-0.25, 0.4, fbm(x / 5200 + 9.3, z / 5200 + 2.2, 3))) * (1 - 0.6 * long);
  const staten = 0.2 * smooth(1.1, 0.4, Math.hypot((x + 5600) / 2300, (z - 8300) / 3000));
  // It keeps back from the bridge, whose road comes down at its foot (it stood 80 m over the deck).
  const under = staten > 0 ? smooth(150, 1500, Math.min(...NARROWS_LANDING.map((p) => Math.hypot(x - p.x, z - p.z)))) : 0;
  // The Watchungs: two long even ridges across the plain, 13 and 17 km west of the harbour.
  const w = x + 0.42 * z + 900 * fbm(z / 9000 + 1.3, x / 14000, 2), ridge2 = Math.max(smooth(700, 0, Math.abs(w + 13500)), smooth(800, 0, Math.abs(w + 16800))) * 0.22 * smooth(-0.5, 0.1, fbm(z / 4200 + 8.1, 3.3, 2));
  // The Highlands: massifs about 9 km apart with lower ground between, higher towards the axis.
  const ridge = 1 - Math.abs(fbm(x / 10500 - 4.4, z / 8200 + 6.6, 3)) * 2.1;
  const massif = 0.3 + 0.95 * smooth(-0.1, 1, ridge);
  const wide = 0.4 + 0.5 * smooth(-0.35, 0.35, fbm(x / 41000 + 1.2, z / 41000 + 8.8, 2));
  const r = Math.max(Math.abs(x), Math.abs(z)) / 16384;
  const u = Math.max(plain, staten * under, ridge2) * (1 - m) + PEAK * Math.pow(m, 1.35) * massif * (r > 1 ? 1 + (wide - 1) * smooth(1, 2.2, r) : 1);
  // Beaches where the land comes down slowly; the Highlands stand straight up out of the Hudson.
  return u * smooth(0, 250 + 500 * smooth(-0.2, 0.2, fbm(x / 3100 + 7.7, z / 3100, 2)) * (1 - m), d);
}
/** Rise of the Highlands against the first world's 2,600 m range. */
const PEAK = 0.6;

interface Grid {
  n: number;
  dx: number;
  h: Float32Array;
  area: Float32Array;
}

/** Cell centres of an n×n grid over `span` metres centred on the origin. */
const at = (i: number, n: number, dx: number) => (i + 0.5 - n / 2) * dx;

function solve(prev: Grid | null, n: number, span: number, steps: number, dt: number): Grid {
  const dx = span / n, size = n * n, h = new Float32Array(size), up = new Float32Array(size), k = new Float32Array(size);
  const base = new Uint8Array(size), talus = new Float32Array(size);
  // The plan is smooth: on fine grids read it at every fourth cell and fill in between (it is most of the arithmetic).
  const every = n >= 512 ? 4 : 1, m = n / every + 3, traits = new Float32Array(m * m * 4);
  for (let j = 0, p = 0; j < m; j++)
    for (let i = 0; i < m; i++, p += 4) {
      const x = at((i - 1) * every, n, dx), z = at((j - 1) * every, n, dx), rock = fbm(x / 2600 + z / 7000, z / 2600, 3), d = inland(x, z), u = uplift(x, z, d);
      traits[p] = d;
      traits[p + 1] = u;
      // Harder and softer rock, in bands: ridges that jut and passes that sag.
      traits[p + 2] = rock;
      traits[p + 3] = 0.95 + 0.7 * smooth(-0.35, 0.45, rock) * Math.min(1, u * 1.4);
    }
  const trait = new Float32Array(4);
  for (let j = 0, c = 0; j < n; j++) {
    const z = at(j, n, dx), tj = ((j / every) | 0) + 1, v = (j % every) / every;
    for (let i = 0; i < n; i++, c++) {
      const x = at(i, n, dx), ti = ((i / every) | 0) + 1, u = (i % every) / every, t = (tj * m + ti) * 4;
      for (let q = 0; q < 4; q++) trait[q] = (traits[t + q] * (1 - u) + traits[t + 4 + q] * u) * (1 - v) + (traits[t + m * 4 + q] * (1 - u) + traits[t + m * 4 + 4 + q] * u) * v;
      const d = trait[0];
      up[c] = trait[1];
      k[c] = 1 + 0.75 * trait[2];
      talus[c] = trait[3];
      const near = x > BEND.x0 && x < BEND.x1 && z > BEND.z0 && z < BEND.z1, g = Math.abs(x) < 13000 && Math.abs(z) < 11000 ? levelled(x, z) : 0;
      if (d <= 0) (base[c] = 1), (h[c] = 0);
      else if (near && riverDistance(x, z) < dx * 0.5) (base[c] = 1), (h[c] = riverLevel(x, z) + 1);
      else if (g > 0.98) (base[c] = 1), (h[c] = gradedHeight(x, z));
      else {
        const edge = i === 0 || j === 0 || i === n - 1 || j === n - 1;
        if (edge) base[c] = 1;
        h[c] = prev ? sample(prev, x, z) + dx * 0.06 * noise(x / dx / 1.7, z / dx / 1.7) : edge ? 700 * up[c] : 1 + 40 * up[c] + 12 * (1 + fbm(x / 9000, z / 9000, 3));
      }
    }
  }
  const area = new Float32Array(size), recv = new Int32Array(size), order = new Int32Array(size), len = new Float32Array(size);
  const off = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1];
  const dist = [dx, dx, dx, dx, dx * Math.SQRT2, dx * Math.SQRT2, dx * Math.SQRT2, dx * Math.SQRT2];
  const first = new Int32Array(size + 1), donors = new Int32Array(size), fill = new Int32Array(size);
  for (let s = 0; s < steps; s++) {
    if (s === 0 && size < 500000) flood(h, base, n, off);
    // Each cell drains to its steepest neighbour. A little fixed luck per edge keeps valleys off the grid's eight directions.
    for (let c = 0; c < size; c++) {
      recv[c] = c;
      if (base[c]) continue;
      let steep = 0;
      for (let q = 0; q < 8; q++) {
        const o = c + off[q], drop = h[c] - h[o];
        if (drop <= 0) continue;
        const v = (drop / dist[q]) * (0.8 + 0.4 * hash(c * 8 + q, n));
        if (v > steep) (steep = v), (recv[c] = o), (len[c] = dist[q]);
      }
    }
    // Donors first → last by walking the drainage trees from their outlets (Braun & Willett).
    first.fill(0);
    for (let c = 0; c < size; c++) if (recv[c] !== c) first[recv[c] + 1]++;
    for (let c = 0; c < size; c++) first[c + 1] += first[c];
    fill.set(first.subarray(0, size));
    for (let c = 0; c < size; c++) if (recv[c] !== c) donors[fill[recv[c]]++] = c;
    let top = 0;
    for (let c = 0; c < size; c++) if (recv[c] === c) order[top++] = c;
    for (let p = 0; p < top; p++) for (let q = first[order[p]]; q < first[order[p] + 1]; q++) order[top++] = donors[q];
    area.fill(dx * dx);
    for (let p = top - 1; p >= 0; p--) if (recv[order[p]] !== order[p]) area[recv[order[p]]] += area[order[p]];
    for (let p = 0; p < top; p++) {
      const c = order[p], r = recv[c];
      if (base[c]) continue;
      if (r === c) {
        h[c] += dt * up[c] * 0.2;
        continue;
      }
      const f = (dt * k[c] * K * Math.pow(area[c], M)) / len[c];
      h[c] = Math.min((h[c] + dt * up[c] * RISE + f * h[r]) / (1 + f), h[r] + len[c] * talus[c]);
    }
  }
  return { n, dx, h, area };
}
/** The mountain river's surroundings: only there is it looked for. */
const BEND = { x0: Math.min(...RIVER.map((p) => p.x)) - 300, x1: Math.max(...RIVER.map((p) => p.x)) + 300, z0: Math.min(...RIVER.map((p) => p.z)) - 300, z1: Math.max(...RIVER.map((p) => p.z)) + 300 };
/** Erosion against uplift: K·A^M·slope; RISE scales uplift to metres. Tuned for peaks of ~2,600 m. */
const M = 0.33, K = 4.3, RISE = 150;

/** Raise closed hollows until they spill (Barnes' priority flood), so every drop has a way to the sea. */
function flood(h: Float32Array, base: Uint8Array, n: number, off: number[]) {
  const size = n * n, heap = new Int32Array(size), seen = new Uint8Array(size);
  let count = 0;
  const push = (c: number) => {
    let i = count++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[heap[p]] <= h[c]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = c;
  };
  const pop = () => {
    const out = heap[0], last = heap[--count];
    let i = 0;
    for (;;) {
      let q = 2 * i + 1;
      if (q >= count) break;
      if (q + 1 < count && h[heap[q + 1]] < h[heap[q]]) q++;
      if (h[heap[q]] >= h[last]) break;
      heap[i] = heap[q];
      i = q;
    }
    heap[i] = last;
    return out;
  };
  for (let c = 0; c < size; c++) if (base[c]) (seen[c] = 1), push(c);
  while (count > 0) {
    const c = pop();
    const i = c % n, j = (c / n) | 0;
    if (i === 0 || j === 0 || i === n - 1 || j === n - 1) {
      // At the rim only look inwards.
      for (const o of [i > 0 ? c - 1 : -1, i < n - 1 ? c + 1 : -1, j > 0 ? c - n : -1, j < n - 1 ? c + n : -1])
        if (o >= 0 && !seen[o]) (seen[o] = 1), (h[o] = Math.max(h[o], h[c] + 0.05)), push(o);
      continue;
    }
    for (let q = 0; q < 8; q++) {
      const o = c + off[q];
      if (seen[o]) continue;
      seen[o] = 1;
      h[o] = Math.max(h[o], h[c] + 0.05);
      push(o);
    }
  }
}

function sample(g: Grid, x: number, z: number) {
  const u = Math.max(0, Math.min(g.n - 1.001, x / g.dx + g.n / 2 - 0.5)), v = Math.max(0, Math.min(g.n - 1.001, z / g.dx + g.n / 2 - 0.5));
  const i = u | 0, j = v | 0, a = u - i, b = v - j, c = j * g.n + i, h = g.h;
  return (h[c] * (1 - a) + h[c + 1] * a) * (1 - b) + (h[c + g.n] * (1 - a) + h[c + g.n + 1] * a) * b;
}

/** What the shaders need to know about the plan of the place, on cell centres: (inland, levelled, its height, mountain). */
export const PLAN_INNER_N = 1024;
export const PLAN_OUTER_N = 512;
function plan(n: number, span: number) {
  const out = new Float32Array(n * n * 4), kind = new Uint8Array(n * n * 4), dx = span / n;
  for (let j = 0, p = 0; j < n; j++)
    for (let i = 0; i < n; i++, p += 4) {
      const x = at(i, n, dx), z = at(j, n, dx), m = mountain(x, z);
      out[p] = inland(x, z);
      out[p + 1] = levelled(x, z);
      out[p + 2] = gradedHeight(x, z);
      out[p + 3] = m;
      // Town and suburb share a byte: 0–0.5 how suburban, 0.5–1 how built up.
      const t = town(x, z);
      kind[p] = 255 * (t > 0 ? Math.max(0.5 + 0.5 * t, 0) : 0.5 * suburb(x, z, m));
      kind[p + 1] = 255 * quay(x, z);
      kind[p + 2] = 255 * marsh(x, z);
      kind[p + 3] = 255 * beach(x, z);
    }
  return { out, kind };
}

/** Distance to the shore again at 16 m, exact near the water (quays have corners), filled in from the plan elsewhere. */
export const SHORE_N = 2048;
function shoreline(plan: Float32Array, exact: (d: number, c: number, i: number, j: number) => number) {
  const n = SHORE_N, m = PLAN_INNER_N, out = new Float32Array(n * n);
  for (let j = 0, c = 0; j < n; j++) {
    const v = Math.max(0, Math.min(m - 1.001, (j + 0.5) / 2 - 0.5)), b = v | 0, fv = v - b;
    for (let i = 0; i < n; i++, c++) {
      const u = Math.max(0, Math.min(m - 1.001, (i + 0.5) / 2 - 0.5)), a = u | 0, fu = u - a, o = (b * m + a) * 4;
      const d = (plan[o] * (1 - fu) + plan[o + 4] * fu) * (1 - fv) + (plan[o + m * 4] * (1 - fu) + plan[o + m * 4 + 4] * fu) * fv;
      out[c] = Math.abs(d) < 60 ? exact(d, c, i, j) : d;
    }
  }
  return out;
}
const SHORE_DX = EARTH.innerSize / SHORE_N, exactly = (_: number, __: number, i: number, j: number) => inland(at(i, SHORE_N, SHORE_DX), at(j, SHORE_N, SHORE_DX));

export interface Landscape {
  planOuter: Float32Array;
  planInner: Float32Array;
  /** (town over suburb, quay, marsh, beach) on the same cells. */
  kindOuter: Uint8Array;
  kindInner: Uint8Array;
  shore: Float32Array;
  park: ParkBake;
  /** Heights (m) on cell centres; sea = 0. */
  outer: Float32Array;
  inner: Float32Array;
  /** log2 of the area (m²) draining through each cell. */
  outerFlow: Float32Array;
  innerFlow: Float32Array;
}

export function solveLandscape(quick = false, innerN = 4096, log?: (s: string) => void): Landscape {
  let t = performance.now();
  const lap = (s: string) => {
    log?.(`${s} ${Math.round(performance.now() - t)} ms`);
    t = performance.now();
  };
  let outer = solve(null, 128, EARTH.outerSize, 90, 0.5);
  lap("128");
  outer = solve(outer, 256, EARTH.outerSize, 30, 0.5);
  lap("256");
  outer = solve(outer, 512, EARTH.outerSize, quick ? 5 : 10, 0.4);
  const wide = outer;
  outer = solve(outer, OUTER_N, EARTH.outerSize, quick ? 3 : 5, 0.2);
  lap("outer");
  let inner = solve(wide, 160, INNER_SPAN, 60, 0.4);
  inner = solve(inner, 320, INNER_SPAN, 40, 0.3);
  lap("in 320");
  inner = solve(inner, 640, INNER_SPAN, quick ? 8 : 16, 0.2);
  lap("in 640");
  inner = solve(inner, INNER_N, INNER_SPAN, quick ? 3 : 6, 0.1);
  lap("in 1280");
  const flow = (g: Grid) => g.area.map((a) => Math.log2(a));
  const far = plan(PLAN_OUTER_N, EARTH.outerSize), near = plan(PLAN_INNER_N, EARTH.innerSize);
  const edge = shoreline(near.out, exactly), park = bakePark(EARTH.innerSize / innerN, innerN);
  lap("plan");
  return { park, shore: edge, planOuter: far.out, planInner: near.out, kindOuter: far.kind, kindInner: near.kind, outer: outer.h, inner: inner.h, outerFlow: flow(outer), innerFlow: flow(inner) };
}

/**
 * The land as a file (public/earth/land.bin, by scripts/build-earth.mjs): 17 s of arithmetic that comes out the same every time.
 * Heights to 8 mm, distances to 2 cm. Of the shore only what the plan doesn't tell is kept.
 */
export function packLand(l: Landscape, made: string) {
  const grid = (a: Numbers, stride: number, row: number, step: number | number[]): [Numbers, Shape] => [a, { stride, row, step }], PLAN = [1 / 32, 1 / 4096, 1 / 256, 1 / 4096];
  const rounded = l.planInner.map((v, i) => Math.round(v / PLAN[i % 4]) * PLAN[i % 4]), off = new Float32Array(SHORE_N ** 2);
  shoreline(rounded, (d, c) => (off[c] = l.shore[c] - d));
  const { ground, map, ...park } = l.park;
  return pack({ made, park }, {
    outer: grid(l.outer, 1, OUTER_N, 1 / 64), inner: grid(l.inner, 1, INNER_N, 1 / 64), outerFlow: grid(l.outerFlow, 1, OUTER_N, 1 / 32), innerFlow: grid(l.innerFlow, 1, INNER_N, 1 / 32),
    planOuter: grid(l.planOuter, 4, PLAN_OUTER_N, PLAN), planInner: grid(l.planInner, 4, PLAN_INNER_N, PLAN), kindOuter: grid(l.kindOuter, 4, PLAN_OUTER_N, 0), kindInner: grid(l.kindInner, 4, PLAN_INNER_N, 0),
    shoreOff: grid(off, 1, SHORE_N, 1 / 32), ground: grid(ground, 2, l.park.w, 1 / 256), map: grid(map, 4, PARK_W, 0),
  });
}
export function unpackLand({ meta, arrays }: ReturnType<typeof unpack>, innerN: number): Landscape {
  const { shoreOff, ground, map, ...rest } = arrays as Record<string, Float32Array> & { map: Uint8Array }, land = rest as unknown as Landscape;
  land.shore = shoreline(land.planInner, (d, c) => d + shoreOff[c]);
  // The park's ground is on the finest grid's own cells: that of another size is worked out here.
  land.park = innerN === 4096 ? { ...(meta as { park: Omit<ParkBake, "ground" | "map"> }).park, ground, map } : bakePark(EARTH.innerSize / innerN, innerN);
  return land;
}
