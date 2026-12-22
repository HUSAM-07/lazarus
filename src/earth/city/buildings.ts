import { mulberry32 } from "../../engine/noise";
import { inland } from "../layout";
import { area, centroid, clip, fitRect, minRect, segDist, type P2, type Rect } from "./geo";
import { BRIDGE, COMMON, PORT, STADIUM } from "./sites";
import { downtown, Road, type Block, type Streets } from "./streets";

/** Facade families; the numbers are what the shader switches on. */
export const enum Skin {
  Glass = 0,
  Concrete = 1,
  Brick = 2,
  Condo = 3,
  Metal = 4,
  /** No windows: plant rooms, cores, boxes on roofs. */
  Plain = 5,
  Container = 6,
  House = 7,
}
export const enum Roof {
  Gravel = 0,
  Pale = 1,
  Green = 2,
  Helipad = 3,
  Terrace = 4,
}

/** One box of a building. Heights are above the building's ground. */
export interface Part extends Rect {
  y0: number;
  y1: number;
  skin: Skin;
  roof: Roof;
  /** Top half-size ÷ bottom half-size. */
  taper: number;
  /** Corner radius (m): > 0 goes to the rounded mesh. */
  round: number;
  /** Window bay and storey height (m). */
  bay: number;
  floor: number;
  tint: readonly [number, number, number];
  /** Share of windows lit. */
  lit: number;
  seed: number;
  /** Small roof plant and the like: skipped at a distance. */
  detail: boolean;
  /** Something to stand on or hit. */
  solid: boolean;
}

export interface Building {
  parts: Part[];
  /** Ground plan of the whole thing, for tests, trees and shade. */
  plan: Rect;
  height: number;
  /** Local canyon height: how much sky the street in front of it has lost. */
  canyon: number;
}
export interface House extends Rect {
  wall: readonly [number, number, number];
  roof: readonly [number, number, number];
  /** Eaves height and ridge height. */
  eaves: number;
  ridge: number;
  seed: number;
}

export type Use = "core" | "condo" | "mid" | "house" | "industry" | "park" | "plaza" | "stadium";
export interface Plan extends Streets {
  use: Use[];
  buildings: Building[];
  houses: House[];
  /** Free garden and courtyard spots for trees. */
  gardens: P2[];
  /** Tips of masts that need a red light: x, z, height above ground, building index. */
  beacons: { x: number; z: number; h: number }[];
}

type RGB = readonly [number, number, number];
const GLASS: RGB[] = [[0.1, 0.16, 0.2], [0.07, 0.12, 0.17], [0.13, 0.18, 0.19], [0.1, 0.1, 0.11], [0.09, 0.17, 0.17], [0.16, 0.14, 0.11], [0.06, 0.09, 0.14]];
const CONCRETE: RGB[] = [[0.56, 0.52, 0.46], [0.62, 0.6, 0.56], [0.44, 0.42, 0.39], [0.66, 0.6, 0.5], [0.5, 0.47, 0.45], [0.7, 0.68, 0.64]];
const BRICK: RGB[] = [[0.33, 0.15, 0.1], [0.4, 0.22, 0.14], [0.27, 0.13, 0.1], [0.5, 0.36, 0.24], [0.38, 0.29, 0.23], [0.56, 0.46, 0.35], [0.24, 0.17, 0.15]];
const WALL: RGB[] = [[0.7, 0.67, 0.6], [0.66, 0.58, 0.45], [0.5, 0.52, 0.52], [0.6, 0.45, 0.33], [0.36, 0.42, 0.45], [0.72, 0.7, 0.67], [0.43, 0.22, 0.15], [0.62, 0.55, 0.42]];
const TILE: RGB[] = [[0.1, 0.1, 0.11], [0.14, 0.13, 0.13], [0.3, 0.12, 0.07], [0.24, 0.1, 0.07], [0.17, 0.11, 0.08], [0.09, 0.1, 0.12], [0.2, 0.18, 0.16]];

/** The towers people know the city by: where, how tall, and which design. */
const LANDMARKS = [
  { x: 560, z: -760, h: 322, style: "taper" },
  { x: 330, z: -930, h: 268, style: "steps" },
  { x: 820, z: -640, h: 287, style: "round" },
  { x: 700, z: -1050, h: 236, style: "twin" },
  { x: 480, z: -430, h: 214, style: "fin" },
  { x: 1010, z: -980, h: 198, style: "round" },
  { x: 120, z: -640, h: 184, style: "taper" },
] as const;

export async function planBuildings(streets: Streets, breathe: () => Promise<void>): Promise<Plan> {
  const rand = mulberry32(90210);
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const between = (a: number, b: number) => a + (b - a) * rand();
  const vary = (c: RGB, k = 0.14): RGB => {
    const v = 1 + (rand() - 0.5) * 2 * k, w = (rand() - 0.5) * k * 0.5;
    return [c[0] * (v + w), c[1] * v, c[2] * (v - w)];
  };

  const use: Use[] = [];
  const buildings: Building[] = [];
  const houses: House[] = [];
  const gardens: P2[] = [];
  const beacons: Plan["beacons"] = [];
  const taken = new Map<number, (typeof LANDMARKS)[number]>();
  for (const l of LANDMARKS) {
    let best = -1, bestD = 1e9;
    streets.blocks.forEach((b, i) => {
      const d = Math.hypot(b.centre.x - l.x, b.centre.z - l.z);
      if (d < bestD && !taken.has(i) && b.inner.length && area(b.inner) > 4200) (bestD = d), (best = i);
    });
    taken.set(best, l);
  }

  const axisDist = (x: number, z: number) => {
    const s = (x - BRIDGE.x) * BRIDGE.dx + (z - BRIDGE.z) * BRIDGE.dz;
    return s < streets.bridge.west - 12 || s > streets.bridge.east + 12 ? 1e9 : Math.abs((x - BRIDGE.x) * BRIDGE.dz - (z - BRIDGE.z) * BRIDGE.dx);
  };
  /** Room for the bridge's ramps and viaducts over the blocks. */
  const clear = (r: Rect) => axisDist(r.x, r.z) > BRIDGE.width / 2 + 7 + Math.hypot(r.hx, r.hz);

  const classify = (b: Block): Use => {
    const { x, z } = b.centre;
    if (Math.hypot(x - STADIUM.x, z - STADIUM.z) < 90 && b.area > 30000) return "stadium";
    if (!b.inner.length) return "plaza";
    if (Math.hypot((x - COMMON.x) / COMMON.rx, (z - COMMON.z) / COMMON.rz) < 0.6) return "park";
    const d = downtown(x, z), shore = inland(x, z);
    if (x < -860 && x > -2100 && z > PORT.z - 720 && shore < 640) return "industry";
    if (d < 1) return rand() < 0.045 ? "plaza" : "core";
    if (rand() < 0.035) return "park";
    if (x > -250 && x < 2150 && z > 60 && shore < 420) return rand() < 0.6 ? "condo" : "mid";
    if (d < 1.75 || (shore < 520 && x > -1100 && x < 2300)) return "mid";
    // Shops and flats along the avenues, houses behind them.
    if (b.edges.some((e) => streets.chains[e.chain].road === Road.Avenue) && d < 3 && rand() < 0.75) return "mid";
    if (x > 2500 && Math.hypot(x - 2850, z + 1000) < 520) return "mid";
    return "house";
  };

  const part = (r: Rect, y0: number, y1: number, skin: Skin, tint: RGB, o: Partial<Part> = {}): Part => ({
    x: r.x, z: r.z, hx: r.hx, hz: r.hz, angle: r.angle, y0, y1, skin, tint, roof: Roof.Gravel, taper: 1, round: 0,
    bay: 1.5, floor: 3.9, lit: 0.16, seed: rand(), detail: false, solid: true, ...o,
  });
  const scaled = (r: Rect, kx: number, kz = kx, du = 0, dv = 0): Rect => {
    const c = Math.cos(r.angle), s = Math.sin(r.angle);
    return { x: r.x + du * c + dv * s, z: r.z - du * s + dv * c, hx: r.hx * kx, hz: r.hz * kz, angle: r.angle };
  };

  /** Plant, stair heads, ducts and tanks on a flat roof. */
  const plant = (parts: Part[], r: Rect, y: number, amount: number) => {
    const n = Math.min(12, Math.round((r.hx * r.hz * amount) / 90));
    for (let i = 0; i < n; i++) {
      const hx = between(0.9, 3.4), hz = between(0.8, 2.4), h = between(0.9, 2.6);
      if (r.hx < hx + 2 || r.hz < hz + 2) continue;
      const c = scaled(r, 1, 1, (rand() * 2 - 1) * (r.hx - hx - 1.6), (rand() * 2 - 1) * (r.hz - hz - 1.6));
      parts.push(part({ ...c, hx, hz }, y, y + h, Skin.Plain, vary([0.45, 0.45, 0.44], 0.3), { detail: true, solid: h > 1.6, roof: Roof.Pale }));
    }
  };
  const penthouse = (parts: Part[], r: Rect, y: number, h: number, tint: RGB) => {
    const p = scaled(r, between(0.35, 0.62), between(0.35, 0.62), between(-0.12, 0.12) * r.hx, between(-0.12, 0.12) * r.hz);
    parts.push(part(p, y, y + h, Skin.Plain, tint));
    return p;
  };
  const mast = (parts: Part[], r: Rect, y: number, h: number) => {
    for (const [k, w] of [[0.55, 0.9], [1, 0.4]] as const) parts.push(part({ ...r, hx: w, hz: w }, y, y + h * k, Skin.Plain, [0.6, 0.6, 0.6], { solid: k < 1 }));
    beacons.push({ x: r.x, z: r.z, h: y + h });
  };

  const tower = (r: Rect, h: number, style: string, landmark = false): Building => {
    const parts: Part[] = [];
    const glass = vary(pick(GLASS)), stone = vary(pick(CONCRETE));
    const lit = between(0.08, 0.26);
    const f = between(3.7, 4.2), bay = pick([1.35, 1.5, 1.5, 1.8, 3]);
    const podium = Math.min(h * 0.3, f * Math.round(between(2, 5)));
    // Podium: fills the lot, shopfronts at the foot.
    const stonePodium = rand() < 0.6;
    parts.push(part(r, 0, podium, stonePodium ? Skin.Concrete : Skin.Glass, stonePodium ? stone : glass, { floor: 4.6, bay: stonePodium ? 3.6 : 2.4, lit: 0.4, roof: pick([Roof.Terrace, Roof.Green, Roof.Pale, Roof.Gravel]) }));
    // A shaft no fatter than real floor plates (~45 m), off-centre on its podium.
    const mx = Math.min(1, between(20, 25) / r.hx) * between(0.78, 0.92), mz = Math.min(1, between(17, 24) / r.hz) * between(0.78, 0.92);
    const s = landmark ? scaled(r, Math.min(0.82, 29 / r.hx), Math.min(0.82, 27 / r.hz)) : scaled(r, mx, mz, between(-1, 1) * (1 - mx) * r.hx * 0.6, between(-1, 1) * (1 - mz) * r.hz * 0.6);
    plant(parts, r, podium, 0.35);
    const g = { floor: f, bay, lit };
    const skin = style === "slab" ? Skin.Concrete : Skin.Glass, tint = style === "slab" ? stone : glass;
    let top = s, y = h;
    if (style === "taper") {
      parts.push(part(s, podium, h * 0.93, skin, tint, { ...g, taper: 0.62 }));
      top = scaled(s, 0.62);
      parts.push(part(scaled(s, 0.5), h * 0.93, h * 0.965, Skin.Plain, [0.3, 0.3, 0.32]));
      parts.push(part(scaled(s, 0.36), h * 0.965, h, skin, tint, { ...g, lit: 0.7 }));
      top = scaled(s, 0.36);
      if (h > 150) mast(parts, top, h, h * 0.14);
    } else if (style === "steps") {
      const k = [1, 0.8, 0.6, 0.4], at = [podium, h * 0.52, h * 0.76, h * 0.92, h];
      for (let i = 0; i < 4; i++) {
        const t = scaled(s, k[i], i === 3 ? 0.46 : k[i]);
        parts.push(part(t, at[i], at[i + 1], landmark || skin === Skin.Concrete ? Skin.Concrete : skin, landmark ? [0.62, 0.55, 0.44] : tint, { ...g, bay: landmark ? 2.4 : bay, roof: Roof.Terrace }));
        top = t;
      }
      if (h > 150) mast(parts, top, h, h * 0.12);
    } else if (style === "twin") {
      // Two blades of different height either side of a glazed core.
      const w = s.hx * 0.42;
      const a = { ...scaled(s, 1, 1, -s.hx * 0.56), hx: w }, b = { ...scaled(s, 1, 0.92, s.hx * 0.56), hx: w }, c = { ...scaled(s, 1, 0.6), hx: s.hx * 0.15 };
      parts.push(part(a, podium, h, skin, tint, g), part(b, podium, h * 0.86, skin, tint, g), part(c, podium, h * 0.8, Skin.Glass, [0.2, 0.22, 0.22], { ...g, lit: 0.6 }));
      plant(parts, b, h * 0.86, 0.5);
      top = a;
    } else if (style === "round") {
      const rr = Math.min(s.hx, s.hz) * (landmark ? 0.95 : between(0.3, 0.9));
      parts.push(part(s, podium, h * 0.94, Skin.Glass, glass, { ...g, round: rr, taper: landmark ? 0.86 : 1 }));
      const t = scaled(s, landmark ? 0.76 : 0.88);
      parts.push(part(t, h * 0.94, h, Skin.Plain, [0.5, 0.52, 0.54], { round: rr * 0.8, roof: h > 90 ? Roof.Helipad : Roof.Pale }));
      top = t;
    } else if (style === "fin") {
      parts.push(part(s, podium, h * 0.9, skin, tint, g));
      const c = { ...scaled(s, 1, 1.04, s.hx * 0.72), hx: s.hx * 0.22 };
      parts.push(part({ ...c, hx: s.hx * 0.2 }, h * 0.9, h, Skin.Concrete, stone, { ...g, lit: 0.1 }));
      plant(parts, scaled(s, 0.7, 0.9, -s.hx * 0.25), h * 0.9, 0.6);
      y = h;
      top = c;
      if (h > 150) mast(parts, scaled(c, 0.3), h, 24);
    } else {
      // Plain shaft: a louvred plant floor two thirds up, a recessed crown.
      const m = f * Math.round((h * between(0.55, 0.7)) / f);
      if (h > 90) {
        parts.push(part(s, podium, m, skin, tint, g), part(scaled(s, 0.97), m, m + f * 1.4, Skin.Plain, [0.22, 0.22, 0.23]), part(s, m + f * 1.4, h - 6, skin, tint, g));
      } else parts.push(part(s, podium, h - 6, skin, tint, g));
      const t = scaled(s, 0.9);
      parts.push(part(t, h - 6, h, rand() < 0.5 ? Skin.Plain : skin, rand() < 0.5 ? [0.32, 0.33, 0.35] : tint, { ...g, lit: 0.5, roof: h > 100 && rand() < 0.4 ? Roof.Helipad : Roof.Gravel }));
      top = t;
    }
    if (style !== "taper" && style !== "steps" && top.hx > 6 && top.hz > 6 && parts[parts.length - 1].roof !== Roof.Helipad) plant(parts, top, y, 0.6);
    if (h > 95 && !beacons.some((b) => b.x === top.x && b.z === top.z)) beacons.push({ x: top.x, z: top.z, h: h + 1.5 });
    return { parts, plan: r, height: h, canyon: 20 };
  };

  const condo = (r: Rect, h: number): Building => {
    const parts: Part[] = [];
    const wall = vary(pick(CONCRETE)), pod = vary(pick(rand() < 0.5 ? BRICK : CONCRETE));
    const py = 3.4 * Math.round(between(2, 4));
    parts.push(part(r, 0, py, Skin.Brick, pod, { bay: 3.2, floor: 3.4, lit: 0.3, roof: pick([Roof.Green, Roof.Terrace, Roof.Green]) }));
    const kx = Math.min(0.85, between(11, 15) / r.hx), kz = Math.min(0.85, between(11, 14) / r.hz);
    const s = scaled(r, kx, kz, between(-1, 1) * (1 - kx) * r.hx * 0.7, between(-1, 1) * (1 - kz) * r.hz * 0.7);
    parts.push(part(s, py, h - 3, Skin.Condo, wall, { bay: 3.3, floor: 3.05, lit: between(0.15, 0.35), round: rand() < 0.2 ? 5 : 0 }));
    const p = penthouse(parts, s, h - 3, 6, wall);
    plant(parts, p, h + 3, 0.6);
    if (h > 80) beacons.push({ x: p.x, z: p.z, h: h + 4.5 });
    return { parts, plan: r, height: h, canyon: 14 };
  };

  const midrise = (r: Rect, d: number): Building => {
    const parts: Part[] = [];
    const brick = rand() < 0.58;
    const f = brick ? 3.3 : 3.5, n = Math.round(between(3, 7.4) + Math.max(0, 1.6 - d) * 3);
    const tint = vary(pick(brick ? BRICK : CONCRETE)), skin = brick ? Skin.Brick : rand() < 0.22 ? Skin.Glass : Skin.Concrete;
    const h = f * n + 1;
    parts.push(part(r, 0, h, skin, skin === Skin.Glass ? vary(pick(GLASS)) : tint, { floor: f, bay: brick ? 2.7 : 3.2, lit: between(0.12, 0.32), roof: rand() < 0.4 ? Roof.Pale : rand() < 0.2 ? Roof.Green : Roof.Gravel }));
    if (rand() < 0.35 && r.hx > 9 && r.hz > 7) {
      const t = scaled(r, 0.82, 0.74);
      parts.push(part(t, h, h + f, Skin.Glass, vary(pick(GLASS)), { floor: f, bay: 2.4, lit: 0.4 }));
      plant(parts, t, h + f, 0.6);
    } else {
      plant(parts, r, h, 0.9);
      if (r.hx > 6) parts.push(part({ ...scaled(r, 1, 1, between(-0.5, 0.5) * r.hx, 0), hx: 2.2, hz: 2.6 }, h, h + 2.8, skin, tint, { bay: 9, floor: 3 }));
    }
    return { parts, plan: r, height: h, canyon: 12 };
  };

  const shed = (r: Rect): Building => {
    const parts: Part[] = [];
    const h = between(7, 14);
    parts.push(part(r, 0, h, Skin.Metal, vary(pick([[0.5, 0.52, 0.54], [0.62, 0.6, 0.56], [0.22, 0.33, 0.42], [0.42, 0.2, 0.14], [0.3, 0.36, 0.33]] as RGB[])), { bay: 6, floor: h, lit: 0.12, roof: Roof.Pale }));
    plant(parts, r, h, 0.5);
    return { parts, plan: r, height: h, canyon: 10 };
  };

  /** Halve a plot across its long side until every piece is small enough. */
  const split = (p: P2[], maxArea: number, maxLong: number, out: P2[][], depth = 0) => {
    const r = minRect(p), a = area(p);
    const long = Math.max(r.hx, r.hz) * 2, short = Math.min(r.hx, r.hz) * 2;
    if (depth > 9 || a < 60 || (a <= maxArea && long <= maxLong) || (a <= maxArea * 1.3 && long < short * 1.35)) {
      out.push(p);
      return;
    }
    const c = Math.cos(r.angle), s = Math.sin(r.angle);
    const [ax, az] = r.hx >= r.hz ? [c, -s] : [s, c];
    const k = between(-0.07, 0.07) * long;
    const x = r.x + ax * k, z = r.z + az * k;
    split(clip(p, x, z, -az, ax), maxArea, maxLong, out, depth + 1);
    split(clip(p, x, z, az, -ax), maxArea, maxLong, out, depth + 1);
  };
  /** The side of a plot that faces the street: its angle, middle and inward direction. */
  const front = (lot: P2[], inner: P2[]) => {
    let best = null as null | { x: number; z: number; angle: number; nx: number; nz: number; l: number };
    for (let i = 0; i < lot.length; i++) {
      const a = lot[i], b = lot[(i + 1) % lot.length], l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 5 || (best && l < best.l)) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      if (!inner.some((q, k) => segDist(mx, mz, q, inner[(k + 1) % inner.length]) < 0.25)) continue;
      best = { x: mx, z: mz, l, angle: Math.atan2(-(b.z - a.z), b.x - a.x), nx: (b.z - a.z) / l, nz: -(b.x - a.x) / l };
    }
    return best;
  };

  for (let bi = 0; bi < streets.blocks.length; bi++) {
    if (bi % 3 === 0) await breathe();
    const b = streets.blocks[bi];
    const u = taken.has(bi) ? "core" : classify(b);
    use.push(u);
    if (!b.inner.length || u === "park" || u === "plaza" || u === "stadium") continue;
    const A = area(b.inner), d = downtown(b.centre.x, b.centre.z);
    const mark = taken.get(bi);
    if (mark) {
      const r0 = minRect(b.inner), c = centroid(b.inner);
      const r = fitRect(b.inner, c.x, c.z, r0.angle, 84, 74);
      if (r) buildings.push(tower(scaled(r, 0.92), mark.h, mark.style, true));
      continue;
    }
    const lots: P2[][] = [];
    if (u === "core") split(b.inner, between(2300, 4200), 80, lots);
    else if (u === "condo") split(b.inner, between(2000, 3200), 74, lots);
    else if (u === "mid") split(b.inner, between(900, 1900), 62, lots);
    else if (u === "industry") split(b.inner, between(3000, 8000), 130, lots);
    else split(b.inner, between(430, 640), 34, lots);
    for (const lot of lots) {
      const la = area(lot), fr = front(lot, b.inner), c = centroid(lot);
      if (la < 90) continue;
      if (!fr) {
        gardens.push(c);
        continue;
      }
      if (u === "house") {
        if (rand() < 0.05) {
          gardens.push(c);
          continue;
        }
        const set = between(6.5, 9.5), w = between(9, 14.5), dp = between(7.5, 10.5);
        const r = fitRect(lot, fr.x + fr.nx * set, fr.z + fr.nz * set, fr.angle, w, dp, 0.5);
        if (!r || r.hx < 3.2 || r.hz < 3.2 || !clear(r)) {
          gardens.push(c);
          continue;
        }
        r.hx -= 0.6;
        r.hz -= 0.6;
        const two = rand() < 0.62;
        // The ridge runs along the longer side.
        if (r.hz > r.hx) [r.hx, r.hz, r.angle] = [r.hz, r.hx, r.angle + Math.PI / 2];
        const eaves = two ? between(5.2, 6.2) : between(2.9, 3.6);
        houses.push({ ...r, eaves, ridge: eaves + r.hz * between(0.55, 0.95), wall: vary(pick(WALL)), roof: vary(pick(TILE), 0.2), seed: rand() });
        gardens.push({ x: fr.x + fr.nx * (set + dp + 5) + between(-5, 5), z: fr.z + fr.nz * (set + dp + 5) + between(-5, 5) });
        if (rand() < 0.4) gardens.push({ x: r.x - fr.nx * 7 + fr.nz * between(-9, 9), z: r.z - fr.nz * 7 - fr.nx * between(-9, 9) });
        continue;
      }
      if (u === "mid") {
        // Street walls: long, 16–20 m deep, back to back round a courtyard.
        const r = fitRect(lot, fr.x + fr.nx * 6, fr.z + fr.nz * 6, fr.angle, 66, between(15, 21), 1);
        if (r && r.hx > 4.5 && r.hz > 4.5 && clear(r)) {
          r.hx -= 0.3;
          r.hz -= 0.3;
          buildings.push(midrise(r, d));
          if (la > r.hx * r.hz * 4 * 1.7) gardens.push({ x: fr.x + fr.nx * (r.hz * 2 + 9), z: fr.z + fr.nz * (r.hz * 2 + 9) });
        } else gardens.push(c);
        continue;
      }
      const ang = fr.angle;
      const r = fitRect(lot, c.x, c.z, ang, u === "industry" ? 110 : 70, u === "industry" ? 60 : 66);
      if (!r || r.hx < 7 || r.hz < 7 || !clear(r)) {
        gardens.push(c);
        continue;
      }
      if (u === "industry") {
        r.hx -= 4;
        r.hz -= 4;
        buildings.push(shed(r));
      } else if (u === "condo") {
        r.hx -= 1.5;
        r.hz -= 1.5;
        buildings.push(rand() < 0.8 ? condo(r, 3.05 * Math.round(between(12, 34) * (0.75 + 0.35 * rand()))) : midrise(r, 1.2));
      } else {
        r.hx -= 1;
        r.hz -= 1;
        // A peak, not a plateau: heights fall off fast from the centre and scatter widely.
        const peak = 34 + 176 * Math.exp(-((d / 0.5) ** 2));
        const h = peak * (0.38 + 0.72 * rand() ** 1.5) + between(0, 14);
        if (h < 34 || Math.min(r.hx, r.hz) < 9) buildings.push(midrise(r, d));
        else {
          const slim = Math.min(r.hx, r.hz) * 13;
          buildings.push(tower(r, Math.min(h, slim), pick(["plain", "plain", "plain", "slab", "slab", "steps", "round", "twin", "fin", "taper"])));
        }
      }
    }
    if (A > 9000 && u !== "core") gardens.push(b.centre);
  }

  // Street canyons: what a wall sees of the sky depends on its neighbours.
  const cell = 90, g = new Map<number, Building[]>();
  const key = (x: number, z: number) => (Math.floor(x / cell) + 1024) * 2048 + Math.floor(z / cell) + 1024;
  for (const b of buildings) g.get(key(b.plan.x, b.plan.z))?.push(b) ?? g.set(key(b.plan.x, b.plan.z), [b]);
  for (const b of buildings) {
    let s = 0, w = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const o of g.get(key(b.plan.x + i * cell, b.plan.z + j * cell)) ?? []) {
          if (o === b) continue;
          const k = 1 / (400 + (o.plan.x - b.plan.x) ** 2 + (o.plan.z - b.plan.z) ** 2);
          s += o.height * k;
          w += k;
        }
    b.canyon = w ? Math.min(150, s / w) : 6;
  }
  await breathe();
  const inBlock = gardens.filter((p) => axisDist(p.x, p.z) > BRIDGE.width / 2 + 5);
  return { ...streets, use, buildings, houses, gardens: inBlock, beacons };
}

