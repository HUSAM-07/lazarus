import { mulberry32 } from "../../engine/noise";
import { fromGrid, inland, toGrid } from "../layout";
import { area, clamp, inside, polylineDist, rectsOverlap, segDist, smooth, type P2, type Rect } from "./geo";
import type { Corridors } from "./roads";
import { LOTS } from "./sites";
import { PROJECTS, Road, type Block, type Streets } from "./streets";

/** Facade families; the numbers are what the shader switches on. */
export const enum Skin {
  /** Curtain wall. */
  Glass = 0,
  /** Limestone and terracotta: piers running up between the windows (1900-1940). */
  Stone = 1,
  Brick = 2,
  Brownstone = 3,
  /** SoHo's cast iron: columns and big windows. */
  Iron = 4,
  /** No windows: plant rooms, cores, boxes on roofs. */
  Plain = 5,
  /** 1960s slabs: bronze or black mullions, or bands of white brick. */
  Slab = 6,
  Project = 7,
  Metal = 8,
}
export const enum Roof {
  /** Tar, patched. */
  Tar = 0,
  /** Silver paint. */
  Silver = 1,
  Green = 2,
  Pale = 3,
  Terrace = 4,
}
/** What runs round the top. */
export const enum Rim {
  None = 0,
  Parapet = 1,
  /** A projecting cornice, 0.55 m out. */
  Cornice = 2,
}
/** Part.flags */
export const enum Flag {
  Shop = 1,
  /** Its left (−x), right (+x) or back (−z) side stands on a street too; otherwise those are party walls and rears. */
  Left = 2,
  Right = 4,
  Back = 8,
  Escape = 16,
  /** Doors up a stoop, a floor above the street. */
  Stoop = 32,
}

/** Free-standing: a wall on every side. */
const ALL_ROUND = Flag.Left | Flag.Right | Flag.Back;

/** A turned box, skewed: its sides lean over by `shear` metres along x per metre of z. Its own +z faces the street. */
export interface Lot extends Rect {
  shear: number;
}
/** One box of a building. Heights are above the building's ground. */
export interface Part extends Lot {
  y0: number;
  y1: number;
  skin: Skin;
  roof: Roof;
  rim: Rim;
  /** Top half-size ÷ bottom half-size. */
  taper: number;
  /** Corner radius (m): > 0 goes to the rounded mesh. */
  round: number;
  /** Window bay and storey height (m). */
  bay: number;
  floor: number;
  /** Width of one house where the box is a whole row of them, or 0. */
  unit: number;
  flags: number;
  /** Storeys of limestone at the foot of a brick building. */
  base: number;
  tint: RGB;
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
/** Free-standing small things, drawn from their own meshes near the eye. */
export const enum Kit {
  /** A wooden water tank on its steel legs. */
  Tank = 0,
  /** A front's whole fire escape. */
  Escape = 1,
  Stoop = 2,
  Awning = 3,
  /** A pavement shed: scaffolding over the footway. */
  Shed = 4,
}
export interface KitItem {
  kind: Kit;
  building: number;
  x: number;
  z: number;
  /** Above the building's ground. */
  y: number;
  angle: number;
  /** Size along x, up, and along z. */
  sx: number;
  sy: number;
  sz: number;
  /** Fire escapes: how many landings. */
  storeys: number;
  tint: RGB;
}
/** Pitched-roof houses: none in New York's middle, but the plan's readers still ask. */
export type House = Rect;

export type Use = "core" | "condo" | "mid" | "house" | "industry" | "park" | "plaza" | "projects" | "centralpark" | "stadium";
export interface Plan extends Streets {
  use: Use[];
  buildings: Building[];
  houses: House[];
  kits: KitItem[];
  /** Free garden and courtyard spots for trees. */
  gardens: P2[];
  /** Tips of masts that need a red light: x, z, height above ground. */
  beacons: { building: number; x: number; z: number; h: number }[];
}

export type RGB = readonly [number, number, number];
const GLASS: RGB[] = [[0.1, 0.16, 0.2], [0.07, 0.12, 0.17], [0.13, 0.18, 0.19], [0.1, 0.1, 0.11], [0.09, 0.17, 0.17], [0.06, 0.09, 0.14], [0.14, 0.19, 0.23]];
const DARK: RGB[] = [[0.035, 0.033, 0.03], [0.06, 0.045, 0.032], [0.05, 0.05, 0.055], [0.09, 0.07, 0.05]];
const STONE: RGB[] = [[0.52, 0.47, 0.38], [0.46, 0.41, 0.33], [0.56, 0.53, 0.46], [0.42, 0.36, 0.29], [0.5, 0.42, 0.32], [0.38, 0.35, 0.31]];
const BRICK: RGB[] = [[0.25, 0.125, 0.095], [0.29, 0.165, 0.125], [0.2, 0.108, 0.088], [0.36, 0.275, 0.21], [0.29, 0.235, 0.195], [0.42, 0.355, 0.285], [0.215, 0.135, 0.115], [0.31, 0.175, 0.135]];
/** What the outer boroughs' small houses are faced with: brick, and siding, stucco and stone over it. */
const SIDING: RGB[] = [[0.46, 0.45, 0.42], [0.38, 0.39, 0.4], [0.4, 0.37, 0.32], [0.24, 0.16, 0.135], [0.2, 0.125, 0.105], [0.3, 0.265, 0.23], [0.36, 0.38, 0.36], [0.3, 0.2, 0.16], [0.5, 0.48, 0.44]];
/** Neighbourhoods across the rivers were each built by a few firms in a few years: red ones, grey ones, pale ones. */
const MOODS: RGB[][] = [
  [[0.25, 0.14, 0.11], [0.29, 0.175, 0.135], [0.21, 0.125, 0.105], [0.36, 0.29, 0.23]],
  [[0.38, 0.385, 0.385], [0.3, 0.31, 0.32], [0.46, 0.455, 0.44], [0.24, 0.235, 0.23], [0.33, 0.36, 0.34]],
  [[0.5, 0.47, 0.41], [0.42, 0.39, 0.34], [0.54, 0.52, 0.48], [0.36, 0.32, 0.27]],
  SIDING,
];
/** Parks out there: x, z, radius (m). The biggest stands for Prospect Park. */
const GREENS: readonly [number, number, number][] = [[1350, 5250, 460], [-250, 6350, 240], [3450, 1750, 230], [4650, 1950, 200], [2750, 3000, 210], [-2650, 700, 230], [3500, -4300, 260], [700, 4250, 130]];
const TAN: RGB[] = [[0.45, 0.35, 0.25], [0.4, 0.29, 0.21], [0.5, 0.42, 0.32], [0.33, 0.18, 0.13], [0.36, 0.24, 0.17]];
const BROWN: RGB[] = [[0.2, 0.115, 0.08], [0.235, 0.14, 0.1], [0.17, 0.1, 0.075], [0.27, 0.17, 0.12]];
const IRON: RGB[] = [[0.55, 0.52, 0.46], [0.6, 0.58, 0.54], [0.42, 0.4, 0.36], [0.3, 0.32, 0.31], [0.5, 0.42, 0.32], [0.2, 0.22, 0.24]];
const PAINTED: RGB[] = [[0.55, 0.53, 0.49], [0.42, 0.38, 0.32], [0.3, 0.31, 0.33], [0.5, 0.41, 0.3], [0.36, 0.13, 0.1]];
const SHED: RGB[] = [[0.42, 0.44, 0.45], [0.5, 0.48, 0.44], [0.2, 0.29, 0.36], [0.35, 0.17, 0.12], [0.26, 0.3, 0.28]];

/** What gets built on one side of a block. */
type Kind = "brownstone" | "tenement" | "loft" | "apartment" | "newlaw" | "cake" | "slab" | "glass" | "pencil" | "rowhouse" | "shop" | "shed" | "condo" | "times" | "whitebrick";
/** Kinds and their shares, storeys from/to, how deep they are, and the block's use for the ground behind. */
interface Zone {
  use: Use;
  /** On avenues, and on side streets. */
  wide: readonly (readonly [Kind, number])[];
  side: readonly (readonly [Kind, number])[];
  /** Tallest around here (m) for the kinds that reach. */
  h: number;
  /** Open ground behind the rows (m). */
  yard: number;
}

/** What a neighbourhood is made of, by where it is on Manhattan's grid. Heights in metres. */
function manhattan(s: number, e: number): Zone {
  const Z = (use: Use, h: number, yard: number, wide: Zone["wide"], side: Zone["side"] = wide): Zone => ({ use, h, yard, wide, side });
  if (s < 150) return Z("park", 0, 0, []);
  if (s < 880) {
    if (e > 330 && s > 560) return Z("projects", 60, 0, [["condo", 1]]);
    // The Financial District: a clump of towers with nothing between them, highest round Wall Street.
    const d = Math.hypot((s - 430) / 420, (e - 40) / 300), h = 105 + 190 * Math.exp(-d * d * 1.3);
    return Z("core", h, 0, [["cake", 5], ["glass", 2.4], ["slab", 1.7], ["loft", 0.6]], [["cake", 5], ["glass", 1.5], ["slab", 1], ["loft", 1.4]]);
  }
  if (s < 1550) {
    if (e < -250) return Z("mid", 60, 4, [["loft", 4], ["condo", 1], ["cake", 1]], [["loft", 5], ["tenement", 1]]);
    if (e < 205) return Z("mid", 46, 5, [["loft", 6], ["cake", 0.6]], [["loft", 7], ["tenement", 1]]);
    return Z("mid", 50, 9, [["tenement", 6], ["newlaw", 1.5], ["condo", 0.4]], [["tenement", 7], ["newlaw", 1]]);
  }
  if (s < 2238) {
    if (e < -320) return Z("mid", 40, 13, [["tenement", 4], ["apartment", 1.2], ["shop", 0.6]], [["brownstone", 6], ["tenement", 2.4]]);
    if (e < 330) return Z("mid", 60, 8, [["loft", 3], ["apartment", 3], ["tenement", 1]], [["loft", 2.5], ["brownstone", 2], ["apartment", 1.5], ["tenement", 1.5]]);
    return Z("mid", 40, 10, [["tenement", 6], ["newlaw", 1.4], ["condo", 0.4]], [["tenement", 7], ["brownstone", 1]]);
  }
  if (s < 2900) {
    if (e < -700) return Z("mid", 90, 6, [["loft", 2], ["glass", 1.4], ["condo", 2], ["shed", 0.6]], [["loft", 3], ["condo", 1.6], ["shed", 0.8]]);
    if (e < -330) return Z("mid", 60, 12, [["apartment", 2], ["tenement", 3], ["condo", 1]], [["brownstone", 4], ["tenement", 2], ["apartment", 1]]);
    if (e < 180) return Z("core", 100, 3, [["cake", 3], ["loft", 4], ["condo", 0.7], ["pencil", 0.12]], [["loft", 6], ["cake", 2]]);
    if (e < 510) return Z("mid", 70, 10, [["apartment", 3], ["whitebrick", 2], ["tenement", 2]], [["brownstone", 4], ["apartment", 2.5], ["tenement", 1.4]]);
    return Z("condo", 95, 6, [["whitebrick", 3], ["condo", 2], ["tenement", 1.5]], [["tenement", 3], ["whitebrick", 2]]);
  }
  if (s < 4302) {
    if (e < -720 && s < 3420) return Z("core", 240, 0, [["glass", 1]]);
    if (e < -560) return Z("mid", 130, 8, [["tenement", 4], ["glass", 0.9], ["condo", 1.4]], [["tenement", 6], ["condo", 0.8], ["loft", 1], ["shed", 0.5]]);
    if (e > 420) return Z("condo", 130, 6, [["whitebrick", 3], ["condo", 2.4], ["slab", 0.8], ["tenement", 1]], [["brownstone", 2], ["whitebrick", 2], ["apartment", 2], ["tenement", 1.6]]);
    // Midtown: a wall of towers from the garment lofts up to the park, highest between Sixth and Lexington.
    const d = Math.hypot((s - 3760) / 720, (e - 20) / 470), h = 105 + 165 * Math.exp(-d * d * 1.2), lofts = s < 3420 && e < -100;
    if (Math.hypot(s - 3690, e + 345) < 150) return Z("core", 200, 0, [["times", 1]], [["glass", 2], ["cake", 2]]);
    if (lofts) return Z("core", 95, 0, [["cake", 6], ["loft", 1], ["glass", 0.6]], [["cake", 6], ["loft", 2]]);
    // Fifth and Park between them: limestone, and the glass that replaced it.
    if (Math.abs(e) < 60) return Z("core", h * 0.85, 0, [["cake", 6], ["glass", 1.6], ["slab", 0.7]], [["cake", 5], ["glass", 1], ["loft", 0.8]]);
    return Z("core", h, 0, [["glass", 3], ["slab", 3.2], ["cake", 3.4], ["pencil", s > 4000 ? 0.35 : 0.05]], [["cake", 4.2], ["glass", 1.6], ["slab", 1.2], ["loft", 0.8], ["brownstone", s > 3850 ? 0.8 : 0.2], ["pencil", s > 4050 ? 0.3 : 0.03]]);
  }
  if (s < 6290) {
    if (e > 0) {
      if (e < 260) return Z("house", 60, 13, [["apartment", 9], ["tenement", 1]], [["brownstone", 6], ["apartment", 2]]);
      if (e < 510) return Z("mid", 95, 10, [["whitebrick", 3], ["apartment", 3], ["tenement", 3]], [["brownstone", 3], ["tenement", 3], ["apartment", 2]]);
      return Z("mid", 110, 9, [["whitebrick", 4], ["tenement", 3], ["condo", 1]], [["tenement", 5], ["whitebrick", 1.6], ["apartment", 1.4]]);
    }
    return Z("house", 62, 13, [["apartment", 8], ["tenement", 1.4], ["condo", 0.3]], [["brownstone", 7], ["apartment", 1.6], ["tenement", 0.8]]);
  }
  if (s < 8100) {
    if (Math.abs(s - 6880) < 60) return Z("mid", 45, 6, [["shop", 4], ["loft", 2], ["condo", 1]]);
    return Z("house", 45, 12, [["tenement", 5], ["newlaw", 3], ["apartment", 0.8]], [["brownstone", 5], ["tenement", 3], ["newlaw", 1.4]]);
  }
  return Z("mid", 40, 9, [["newlaw", 6], ["tenement", 2], ["shop", 0.6]], [["newlaw", 7], ["tenement", 1.5]]);
}

/** Across the rivers: a few clusters of new towers, the rest low. */
function borough(x: number, z: number, wet: number): Zone {
  const Z = (use: Use, h: number, yard: number, wide: Zone["wide"], side: Zone["side"] = wide): Zone => ({ use, h, yard, wide, side });
  const near = (cx: number, cz: number, r: number) => Math.exp(-((Math.hypot(x - cx, z - cz) / r) ** 2));
  const lic = near(2250, -330, 340), dumbo = near(-350, 3850, 400), jersey = near(-2650, 2450, 430);
  const c = Math.max(lic, dumbo, jersey);
  if (c > 0.42) return Z("core", 55 + 105 * c, 2, [["glass", 4], ["condo", 2], ["cake", dumbo > 0.4 ? 1.8 : 0.2]], [["glass", 2], ["condo", 2], ["loft", 1.5], ["cake", dumbo > 0.4 ? 1 : 0]]);
  if (c > 0.16) return Z("mid", 80, 6, [["condo", 2], ["loft", 2], ["tenement", 1.5], ["glass", 0.5]], [["loft", 2], ["tenement", 2], ["condo", 0.8], ["shed", 0.8]]);
  const { e } = toGrid(x, z);
  // Along the water: new condominiums, and what is left of the docks.
  if (wet < 260 && z > -1900) {
    // New towers in clumps where a yard was sold; between them lofts, sheds and old tenements.
    const k = Math.sin(x / 170 + 1.3) * Math.sin(z / 230) + 0.4 * Math.sin((x + z) / 97);
    if (k > 0.52) return Z("condo", 55 + 75 * Math.min(1, k), 5, [["condo", 3], ["glass", 1.6], ["loft", 0.8]], [["condo", 1], ["loft", 2], ["newlaw", 1]]);
    if (k > -0.25) return Z("mid", 45, 8, [["loft", 3], ["newlaw", 2], ["tenement", 2]], [["loft", 2], ["tenement", 3], ["rowhouse", 1.4]]);
    return Z("industry", 30, 5, [["shed", 4], ["loft", 1.6]]);
  }
  if (z < -1900 && e > 0) return Z("mid", 45, 9, [["newlaw", 6], ["shop", 1], ["tenement", 2]], [["newlaw", 4], ["rowhouse", 3], ["tenement", 1.5]]);
  // The industrial belt round Newtown Creek.
  if (Math.hypot(x - 2350, z - 1250) < 620) return Z("industry", 30, 3, [["shed", 5], ["loft", 1]]);
  if (x < -1000 && z < 4000) return Z("house", 40, 12, [["tenement", 4], ["shop", 1], ["newlaw", 1]], [["rowhouse", 5], ["tenement", 2]]);
  if (z > 3600 && x < 700) return Z("house", 45, 14, [["tenement", 4], ["newlaw", 1.4], ["shop", 0.8]], [["brownstone", 6], ["rowhouse", 1.4]]);
  // Along the subway lines the blocks are taller: six-storey courts, and now and then something newer.
  if (Math.abs(Math.sin(x / 640 + z / 1500)) < 0.16) return Z("mid", 58, 9, [["newlaw", 4], ["apartment", 2.4], ["condo", 0.8], ["shop", 1]], [["newlaw", 4], ["tenement", 2], ["rowhouse", 1.5]]);
  return Z("house", 40, 14, [["tenement", 3], ["newlaw", 2], ["shop", 1.6]], [["rowhouse", 7], ["newlaw", 0.8], ["tenement", 0.8]]);
}

/** A side of a block with room for a row of buildings: the street line, how deep, and which way the plots' sides run at each end. */
interface Side {
  p: P2;
  /** Unit vectors along it and into the block. */
  t: P2;
  n: P2;
  l: number;
  s0: number;
  s1: number;
  /** Clear depth to whatever is opposite. */
  deep: number;
  d: number;
  road: Road;
  /** Skew of the plots at the start and the end. */
  k0: number;
  k1: number;
}

export async function planBuildings(streets: Streets, roads: Corridors, breathe: () => Promise<void>): Promise<Plan> {
  let rand = mulberry32(90210);
  const between = (a: number, b: number) => a + (b - a) * rand();
  const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const chance = (k: number) => rand() < k;
  const vary = (c: RGB, k = 0.13): RGB => {
    const v = 1 + (rand() - 0.5) * 2 * k, w = (rand() - 0.5) * k * 0.5;
    return [c[0] * (v + w), c[1] * v, c[2] * (v - w)];
  };
  const weigh = (list: readonly (readonly [Kind, number])[]): Kind => {
    let r = rand() * list.reduce((s, q) => s + q[1], 0);
    for (const [k, w] of list) if ((r -= w) <= 0) return k;
    return list[0][0];
  };

  const use: Use[] = [], buildings: Building[] = [], kits: KitItem[] = [], gardens: P2[] = [], beacons: Plan["beacons"] = [];

  // --- Pieces.
  const part = (r: Lot, y0: number, y1: number, skin: Skin, tint: RGB, o: Partial<Part> = {}): Part => ({
    x: r.x, z: r.z, hx: r.hx, hz: r.hz, angle: r.angle, shear: r.shear, y0, y1, skin, tint, roof: Roof.Tar, rim: Rim.None, taper: 1, round: 0,
    bay: 1.5, floor: 3.9, unit: 0, flags: 0, base: 0, lit: 0.14, seed: rand(), detail: false, solid: true, ...o,
  });
  /** The same plot with its edges moved in: left, right, street side, back (m). */
  const inner = (r: Lot, l: number, rr: number, f: number, b: number): Lot => {
    const du = (l - rr) / 2, dv = (b - f) / 2, c = Math.cos(r.angle), s = Math.sin(r.angle), u = du + r.shear * dv;
    return { x: r.x + u * c + dv * s, z: r.z - u * s + dv * c, hx: Math.max(0.5, r.hx - (l + rr) / 2), hz: Math.max(0.5, r.hz - (f + b) / 2), angle: r.angle, shear: r.shear };
  };
  /** A point of the plot: u along the street, v towards it. */
  const at = (r: Lot, u: number, v: number): P2 => {
    const c = Math.cos(r.angle), s = Math.sin(r.angle), w = u + r.shear * v;
    return { x: r.x + w * c + v * s, z: r.z - w * s + v * c };
  };
  const boxAt = (r: Lot, u: number, v: number, hx: number, hz: number): Lot => ({ ...at(r, u, v), hx, hz, angle: r.angle, shear: 0 });
  const kit = (kind: Kit, r: Lot, u: number, v: number, y: number, sx: number, sy: number, sz: number, tint: RGB, storeys = 1) =>
    kits.push({ kind, building: buildings.length, ...at(r, u, v), y, angle: r.angle, sx, sy, sz, storeys, tint });
  const tank = (r: Lot, y: number) => {
    if (r.hx < 3.4 || r.hz < 3.4) return;
    const w = between(3.3, 4.3), h = between(3.6, 4.6), u = between(-1, 1) * (r.hx - 2.6), v = between(-1, 0.3) * (r.hz - 2.6);
    kit(Kit.Tank, r, u, v, y, w, h + between(2.4, 5.5), w, vary(pick([[0.13, 0.085, 0.055], [0.17, 0.115, 0.075], [0.1, 0.075, 0.055]] as RGB[]), 0.2));
  };
  /** Stair heads, lift houses, ducts, air conditioners. */
  const plant = (parts: Part[], r: Lot, y: number, amount: number) => {
    const n = Math.min(9, Math.round((r.hx * r.hz * amount) / 60 + rand()));
    for (let i = 0; i < n; i++) {
      const hx = between(0.7, 2.6), hz = between(0.7, 2.2), h = between(0.8, 2.3);
      if (r.hx < hx + 1.5 || r.hz < hz + 1.5) continue;
      parts.push(part(boxAt(r, (rand() * 2 - 1) * (r.hx - hx - 1.2), (rand() * 2 - 1) * (r.hz - hz - 1.2), hx, hz), y, y + h, Skin.Plain, vary(pick([[0.42, 0.42, 0.41], [0.3, 0.29, 0.28], [0.5, 0.5, 0.49]] as RGB[]), 0.25), { detail: true, solid: h > 1.4, roof: Roof.Silver }));
    }
  };
  const bulkhead = (parts: Part[], r: Lot, y: number, tint: RGB, big = false) => {
    const hx = Math.min(r.hx * 0.6, big ? between(3, 5) : between(1.4, 2)), hz = Math.min(r.hz * 0.5, big ? between(3, 6) : between(2, 3)), h = big ? between(4, 7) : 2.7;
    parts.push(part(boxAt(r, between(-0.6, 0.6) * (r.hx - hx), between(-0.6, 0.1) * (r.hz - hz), hx, hz), y, y + h, Skin.Plain, tint, { detail: !big, roof: chance(0.5) ? Roof.Silver : Roof.Tar }));
    return h;
  };
  const mast = (parts: Part[], r: Lot, y: number, h: number) => {
    for (const [k, w] of [[0.55, 0.9], [1, 0.4]] as const) parts.push(part(boxAt(r, 0, 0, w, w), y, y + h * k, Skin.Plain, [0.5, 0.5, 0.5], { solid: k < 1 }));
    beacons.push({ building: buildings.length, x: r.x, z: r.z, h: y + h });
  };
  /** Across the rivers: the neighbourhood's brick. Null on Manhattan. */
  let mood: readonly RGB[] | null = null;
  const flat = (): Roof => (chance(mood ? 0.4 : 0.55) ? Roof.Tar : chance(0.6) ? Roof.Silver : Roof.Pale);

  // --- Kinds. Each fills its plot from party wall to party wall. `f`: which sides are streets; returns the height.
  /** Rows of narrow houses: brownstones with stoops, tenements with fire escapes, the boroughs' small ones. */
  const row = (parts: Part[], r: Lot, f: number, kind: "brownstone" | "tenement" | "rowhouse" | "shop", wide: boolean): number => {
    const brown = kind === "brownstone", ten = kind === "tenement", low = kind === "shop";
    const n = Math.max(1, Math.round((r.hx * 2) / (brown ? 6.1 : ten ? 7.6 : low ? 9 : 6))), unit = (r.hx * 2) / n;
    const floors = brown ? (chance(0.6) ? 4 : chance(0.6) ? 3 : 5) : ten ? (chance(0.6) ? 5 : chance(0.6) ? 6 : 4) : low ? (chance(0.6) ? 1 : 2) : chance(0.55) ? 2 : 3;
    const fh = brown ? 3.45 : ten ? 3.25 : low ? 4.4 : 3.1, shop = low || (wide && !brown) || (ten && chance(0.3));
    const h = floors * fh + (brown ? 0.9 : 0.6) + (shop ? 1.1 : 0);
    const skin = brown ? (chance(0.72) ? Skin.Brownstone : Skin.Brick) : Skin.Brick;
    const tint = vary(skin === Skin.Brownstone ? pick(BROWN) : low ? pick(PAINTED) : ten && chance(0.2) ? pick(PAINTED) : mood ? pick(mood) : pick(BRICK));
    const escape = ten && chance(0.8), stoop = brown && !shop;
    const back = brown ? Math.max(0, r.hz * 2 - between(14, 17)) : 0, body = back > 0 ? inner(r, 0, 0, 0, back) : r;
    parts.push(part(body, 0, h, skin, tint, { bay: unit / (brown ? 3 : ten ? 4 : low ? 2 : 2), floor: fh, unit, rim: low ? Rim.Parapet : Rim.Cornice, roof: flat(), lit: 0.2, flags: f | (shop ? Flag.Shop : 0) | (escape ? Flag.Escape : 0) | (stoop ? Flag.Stoop : 0) }));
    for (let i = 0; i < n; i++) {
      const u = -r.hx + unit * (i + 0.5);
      if (stoop) kit(Kit.Stoop, body, u + unit * 0.27, body.hz, 0, 1.75, 1.55, wide ? 2.6 : 2.1, tint);
      if (escape && chance(0.85)) {
        const w = unit * 0.46, y0 = shop ? fh + 1.1 : fh;
        kit(Kit.Escape, body, u, body.hz, y0 + 0.35, w, fh * (floors - 1), 1.15, pick([[0.03, 0.028, 0.026], [0.09, 0.05, 0.03], [0.05, 0.06, 0.055]] as RGB[]), floors - 1);
      }
      // Up to the board with the shop's name (glsl.ts: 0.74 of the front), not over it.
      if (shop && chance(0.42)) kit(Kit.Awning, body, u, body.hz, 2.4, unit * between(0.55, 0.9), 0.73 * (fh + 1.1) - 2.4, 1.25, vary(pick([[0.05, 0.13, 0.08], [0.3, 0.04, 0.035], [0.04, 0.06, 0.16], [0.35, 0.28, 0.16], [0.03, 0.03, 0.03]] as RGB[])));
      if (chance(0.8)) parts.push(part(boxAt(body, u + between(-1, 1), between(-0.7, 0.4) * body.hz, 1.2, 1.9), h, h + 2.5, Skin.Plain, vary(tint, 0.2), { detail: true, roof: Roof.Tar }));
      // Chimney stacks on the party walls.
      if (i && chance(0.7)) parts.push(part(boxAt(body, u - unit / 2, between(-0.6, 0.6) * body.hz, 0.35, 0.8), h, h + between(1.2, 2), Skin.Plain, [0.22, 0.12, 0.09], { detail: true, solid: false }));
    }
    if (floors > 4 && chance(0.25)) tank(body, h);
    return h;
  };
  /** SoHo's cast iron and the garment trade's brick lofts: five to twelve tall storeys, all window. */
  const loft = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const iron = zoneH < 50 ? chance(0.62) : chance(0.12), floors = Math.round(iron ? between(4.6, 6.4) : zoneH < 50 ? between(5, 8) : between(7, 13)), fh = 4.1;
    const h = floors * fh + 1.8, tint = vary(iron ? pick(IRON) : chance(0.4) ? pick(STONE) : pick(TAN));
    const units = Math.max(1, Math.round((r.hx * 2) / 9));
    parts.push(part(r, 0, h, iron ? Skin.Iron : chance(0.5) ? Skin.Brick : Skin.Stone, tint, { bay: iron ? 1.55 : 2.3, floor: fh, unit: iron ? (r.hx * 2) / units : 0, rim: Rim.Cornice, roof: flat(), lit: 0.2, flags: f | Flag.Shop | (iron && chance(0.5) ? Flag.Escape : 0), base: iron ? 0 : 2 }));
    plant(parts, r, h, 0.7);
    bulkhead(parts, r, h, vary(pick(BRICK)), r.hx > 8);
    if (chance(0.8)) tank(r, h);
    if (r.hx > 14 && chance(0.5)) tank(r, h);
    return h;
  };
  /** Six storeys of brick with a courtyard notch: the Bronx, Washington Heights. */
  const newlaw = (parts: Part[], r: Lot, f: number, wide: boolean): number => {
    const h = 6 * 3.15 + 0.9, tint = vary(pick(mood && chance(0.7) ? mood : chance(0.6) ? BRICK : TAN)), shop = wide && chance(0.7);
    const o = { bay: 2.6, floor: 3.15, rim: Rim.Cornice, roof: flat(), lit: 0.22, base: 1, flags: f | (shop ? Flag.Shop : 0) | (chance(0.5) ? Flag.Escape : 0) };
    if (r.hx > 11 && !shop) {
      const w = r.hx * 0.62;
      parts.push(part(inner(r, 0, r.hx * 2 - w * 1.0, 0, 0), 0, h, Skin.Brick, tint, o), part(inner(r, r.hx * 2 - w * 1.0, 0, 0, 0), 0, h, Skin.Brick, tint, o), part(inner(r, w, w, 7, 0), 0, h, Skin.Brick, tint, o));
    } else parts.push(part(r, 0, h, Skin.Brick, tint, o));
    if (o.flags & Flag.Escape) for (const u of r.hx > 11 ? [-0.7, 0.7] : [0]) kit(Kit.Escape, r, u * r.hx, r.hz, 3.5, 3.4, 5 * 3.15, 1.15, [0.03, 0.028, 0.026], 5);
    bulkhead(parts, r, h, tint);
    plant(parts, r, h, 0.3);
    return h;
  };
  /** Pre-war apartment houses: a limestone foot, a dozen storeys of brick, a cornice, a tank. */
  const apartment = (parts: Part[], r: Lot, f: number, zoneH: number, wide: boolean): number => {
    const fh = 3.35, floors = Math.round(clamp(between(0.62, 1) * zoneH, 26, 62) / fh), h = floors * fh + 1.2, stone = chance(0.25);
    const tint = vary(stone ? pick(STONE) : chance(0.5) ? pick(TAN) : pick(BRICK));
    const o = { bay: 2.9, floor: fh, lit: 0.22, base: stone ? 0 : 3, flags: f | (wide && chance(0.25) ? Flag.Shop : 0) }, skin = stone ? Skin.Stone : Skin.Brick;
    if (floors > 14 && chance(0.55)) {
      // Terraced top.
      const h1 = (floors - 4) * fh, a = inner(r, 2.6, 2.6, 3, 2), b = inner(r, 6, 6, 6.5, 4);
      parts.push(part(r, 0, h1, skin, tint, { ...o, rim: Rim.Cornice, roof: Roof.Terrace }), part(a, h1, h1 + fh * 2, skin, tint, { ...o, base: 0, flags: ALL_ROUND, rim: Rim.Parapet, roof: Roof.Terrace }));
      if (b.hx > 4) parts.push(part(b, h1 + fh * 2, h, skin, tint, { ...o, base: 0, flags: ALL_ROUND, rim: Rim.Parapet }));
      if (chance(0.7)) tank(b.hx > 4 ? b : a, b.hx > 4 ? h : h1 + fh * 2);
      return h;
    }
    parts.push(part(r, 0, h, skin, tint, { ...o, rim: Rim.Cornice, roof: flat() }));
    const p = inner(r, r.hx * between(0.3, 0.7), r.hx * between(0.3, 0.7), 4, 3);
    if (p.hx > 2.5 && p.hz > 2.5) parts.push(part(p, h, h + 3.4, Skin.Brick, tint, { bay: 3, floor: 3.4, flags: ALL_ROUND, rim: Rim.Parapet }));
    bulkhead(parts, r, h, tint, true);
    plant(parts, r, h, 0.35);
    for (let i = chance(0.85) ? (chance(0.3) ? 2 : 1) : 0; i > 0; i--) tank(p.hx > 3.5 ? p : r, p.hx > 3.5 ? h + 3.4 : h);
    return h;
  };
  /** The 1916 envelope: a street wall, then steps back, then a tower on a quarter of the plot. */
  const cake = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const fh = 3.85, slim = Math.min(r.hx, r.hz) * 2, h0 = clamp(zoneH * between(0.42, 1.12), 34, slim * 7.5), wall = Math.min(h0, fh * Math.round(between(9, 15)));
    const tint = vary(chance(0.72) ? pick(STONE) : pick(TAN)), skin = chance(0.85) ? Skin.Stone : Skin.Brick;
    const o = { bay: pick([1.9, 2.2, 2.5]), floor: fh, lit: 0.16, seed: rand() };
    parts.push(part(r, 0, wall, skin, tint, { ...o, flags: f | Flag.Shop, base: 3, rim: chance(0.5) ? Rim.Cornice : Rim.Parapet, roof: Roof.Tar }));
    let y = wall, t = r;
    const side = (k: number) => (f & k ? 1 : 0.35);
    while (h0 - y > fh * 2) {
      const step = between(2.6, 4.6), n = inner(t, step * side(Flag.Left), step * side(Flag.Right), step, step * side(Flag.Back));
      const last = n.hx * n.hz < r.hx * r.hz * 0.3 || Math.min(n.hx, n.hz) < 6.5;
      if (Math.min(n.hx, n.hz) < 5) break;
      const y1 = last ? h0 : Math.min(h0, y + fh * Math.round(between(3, 7)));
      parts.push(part(n, y, y1, skin, tint, { ...o, flags: ALL_ROUND, rim: Rim.Parapet, roof: Roof.Tar }));
      t = n;
      y = y1;
    }
    // Crown: a lift house, a tank or a small temple.
    if (y > 105 && chance(0.4)) {
      const c = inner(t, t.hx * 0.35, t.hx * 0.35, t.hz * 0.35, t.hz * 0.35);
      parts.push(part(c, y, y + 9, Skin.Stone, tint, { ...o, flags: ALL_ROUND, rim: Rim.Cornice }), part(inner(c, 1, 1, 1, 1), y + 9, y + 9 + between(8, 18), Skin.Plain, chance(0.5) ? [0.16, 0.3, 0.24] : [0.3, 0.27, 0.22], { taper: 0.12 }));
      beacons.push({ building: buildings.length, x: c.x, z: c.z, h: y + 27 });
    } else {
      y += bulkhead(parts, t, y, tint, true) * 0;
      plant(parts, t, y, 0.4);
      for (let i = y < 130 ? (chance(0.8) ? 1 + Math.floor(rand() * 2) : 0) : 0; i > 0; i--) tank(t, y);
      if (y > 95) beacons.push({ building: buildings.length, x: t.x, z: t.z, h: y + 8 });
    }
    plant(parts, r, wall, 0.12);
    return y;
  };
  /** 1960s: one black or bronze slab, straight up, behind its plaza. */
  const slab = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const h = clamp(zoneH * between(0.6, 1.05), 60, Math.min(r.hx, r.hz) * 13), tint = chance(0.7) ? vary(pick(DARK)) : vary(pick([[0.42, 0.41, 0.38], [0.5, 0.48, 0.44]] as RGB[]));
    const set = r.hz > 17 ? between(5, 11) : 0, b = inner(r, f & Flag.Left ? 4 : 0.5, f & Flag.Right ? 4 : 0.5, set, f & Flag.Back ? 4 : 0.5);
    const top = h - 7, o = { bay: pick([1.45, 1.55, 2.9]), floor: 3.8, lit: 0.2 };
    parts.push(part(b, 0, 7.6, Skin.Glass, [0.09, 0.1, 0.1], { bay: 4.5, floor: 7.6, lit: 0.75, flags: ALL_ROUND }), part(b, 7.6, top, Skin.Slab, tint, { ...o, flags: ALL_ROUND }), part(inner(b, 0.4, 0.4, 0.4, 0.4), top, h, Skin.Plain, [tint[0] * 0.6 + 0.045, tint[1] * 0.6 + 0.045, tint[2] * 0.6 + 0.045], { roof: Roof.Pale }));
    plant(parts, b, h, 0.4);
    if (h > 90) beacons.push({ building: buildings.length, x: b.x, z: b.z, h: h + 1.5 });
    return h;
  };
  /** Glass of the last forty years: a podium on the street line, one or two shafts, a cut or stepped top. */
  const glass = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const slim = Math.min(r.hx, r.hz) * 2, h = clamp(zoneH * between(0.55, 1.2), 45, slim * 11), tint = vary(pick(GLASS));
    const pod = Math.min(h * 0.4, 4.2 * Math.round(between(2, 6))), o = { bay: pick([1.35, 1.5, 1.5, 3]), floor: between(3.8, 4.2), lit: 0.2, flags: ALL_ROUND };
    parts.push(part(r, 0, pod, chance(0.5) ? Skin.Glass : Skin.Slab, chance(0.5) ? tint : vary(pick(STONE)), { ...o, flags: f | Flag.Shop, roof: chance(0.4) ? Roof.Green : Roof.Pale, rim: Rim.Parapet, lit: 0.4 }));
    const keep = (k: number, big: number) => (f & k ? between(2, 5) : between(0.5, 3)) + Math.max(0, big);
    const s = inner(r, keep(Flag.Left, r.hx - 24), keep(Flag.Right, r.hx - 24), between(2, 6), keep(Flag.Back, r.hz * 2 - 46));
    const style = rand();
    if (style < 0.2 && h > 110) {
      parts.push(part(s, pod, h, Skin.Glass, tint, { ...o, taper: between(0.62, 0.85) }));
      beacons.push({ building: buildings.length, x: s.x, z: s.z, h: h + 1.5 });
      return h;
    }
    if (style < 0.32) {
      parts.push(part({ ...s, shear: 0 }, pod, h, Skin.Glass, tint, { ...o, round: Math.min(s.hx, s.hz) * between(0.25, 0.8), roof: Roof.Pale }));
      return h;
    }
    if (style < 0.6 && s.hx > 9) {
      // Two shafts side by side, one stopping short.
      const k = between(0.3, 0.7) * s.hx * 2, h1 = h * between(0.66, 0.88), flip = chance(0.5);
      parts.push(part(inner(s, flip ? k : 0, flip ? 0 : k, 0, 0), pod, h, Skin.Glass, tint, o), part(inner(s, flip ? 0 : s.hx * 2 - k, flip ? s.hx * 2 - k : 0, 1.2, 1.2), pod, h1, Skin.Glass, vary(tint, 0.3), { ...o, roof: Roof.Pale }));
    } else {
      const m = h * between(0.5, 0.75), u = inner(s, between(0, 5), between(0, 5), between(0, 4), between(0, 4));
      parts.push(part(s, pod, m, Skin.Glass, tint, { ...o, roof: Roof.Green }), part(u, m, h - 5, Skin.Glass, tint, o), part(inner(u, 1, 1, 1, 1), h - 5, h, Skin.Plain, [0.28, 0.29, 0.31], { roof: Roof.Pale }));
      if (h > 170 && chance(0.4)) mast(parts, u, h, h * 0.13);
    }
    plant(parts, r, pod, 0.15);
    if (h > 90) beacons.push({ building: buildings.length, x: s.x, z: s.z, h: h + 1.5 });
    return h;
  };
  /** The pencils of 57th Street. */
  const pencil = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const w = Math.min(r.hx, r.hz, between(8, 10)), h = clamp(zoneH * between(1.05, 1.45), 120, 330), tint = vary(chance(0.5) ? pick(GLASS) : [0.5, 0.48, 0.44]);
    parts.push(part(r, 0, 24, Skin.Stone, vary(pick(STONE)), { bay: 2.6, floor: 4, flags: f | Flag.Shop, rim: Rim.Parapet, lit: 0.3 }));
    const s = { ...inner(r, r.hx - w, r.hx - w, r.hz - w, r.hz - w), shear: 0 }, n = 5;
    for (let i = 0; i < n; i++) {
      const y0 = 24 + ((h - 24) * i) / n, y1 = 24 + ((h - 24) * (i + 1)) / n;
      parts.push(part(s, y0, y1 - 4.5, chance(0.5) ? Skin.Glass : Skin.Slab, tint, { bay: 3, floor: 4.2, flags: ALL_ROUND, lit: 0.12, seed: 0.37 }), part(inner(s, 0.6, 0.6, 0.6, 0.6), y1 - 4.5, y1, Skin.Plain, [0.07, 0.07, 0.075]));
    }
    beacons.push({ building: buildings.length, x: s.x, z: s.z, h: h + 1.5 });
    return h;
  };
  /** Post-war white (and tan, and red) brick: a slab of balconies over shops, set back in one or two steps. */
  const whitebrick = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const fh = 2.95, floors = Math.round((zoneH * between(0.4, 0.95)) / fh), h = floors * fh + 1.2, tint = vary(pick([[0.56, 0.55, 0.52], [0.5, 0.45, 0.38], [0.36, 0.2, 0.15], [0.44, 0.42, 0.4]] as RGB[]), 0.08);
    const o = { bay: 3.3, floor: fh, lit: 0.24, flags: f | Flag.Shop, rim: Rim.Parapet, roof: flat() }, cut = h > 48 ? h - fh * 6 : h;
    parts.push(part(r, 0, cut, Skin.Project, tint, o));
    if (cut < h) parts.push(part(inner(r, 2.4, 2.4, 3.2, 2), cut, h, Skin.Project, tint, { ...o, flags: ALL_ROUND }));
    bulkhead(parts, r, h, tint, true);
    if (chance(0.45)) tank(inner(r, 3, 3, 4, 3), h);
    plant(parts, r, h, 0.2);
    return h;
  };
  /** New condominiums: glass and pale panels, twenty-odd storeys on the waterfronts. */
  const condo = (parts: Part[], r: Lot, f: number, zoneH: number): number => {
    const fh = 3.1, h = fh * Math.round(clamp(zoneH * between(0.3, 1), 24, Math.min(r.hx, r.hz) * 12) / fh), pod = Math.min(h, fh * 4 + 1), tint = vary(pick([...STONE, ...GLASS]));
    parts.push(part(r, 0, pod, Skin.Brick, vary(pick([...TAN, ...BRICK])), { bay: 3.2, floor: fh, flags: f | Flag.Shop, rim: Rim.Parapet, roof: Roof.Green, lit: 0.25 }));
    if (h > pod + 6) {
      const s = inner(r, Math.max(1.5, r.hx - 15), Math.max(1.5, r.hx - 15), 2.5, Math.max(1.5, r.hz * 2 - 26));
      parts.push(part(s, pod, h, chance(0.6) ? Skin.Slab : Skin.Glass, tint, { bay: 3.2, floor: fh, flags: ALL_ROUND, lit: 0.24, roof: Roof.Pale }));
      bulkhead(parts, s, h, [0.4, 0.4, 0.4], true);
      if (h > 80) beacons.push({ building: buildings.length, x: s.x, z: s.z, h: h + 7 });
    }
    return h;
  };
  /** Times Square: broad podiums the street's screens hang on (it finds them by their solids), towers behind. */
  const times = (parts: Part[], r: Lot, f: number): number => {
    const pod = between(28, 62), h = between(90, 190), tint = vary(pick(GLASS));
    parts.push(part(r, 0, pod, chance(0.5) ? Skin.Slab : Skin.Glass, vary(pick([[0.13, 0.12, 0.115], [0.17, 0.14, 0.11], [0.12, 0.14, 0.16]] as RGB[])), { bay: 3, floor: 4.2, lit: 0.4, flags: f | ALL_ROUND | Flag.Shop, roof: Roof.Pale, rim: Rim.Parapet }));
    const s = inner(r, 3, 3, 7, 1);
    parts.push(part(s, pod, h, chance(0.6) ? Skin.Glass : Skin.Slab, tint, { bay: 1.5, floor: 4, flags: ALL_ROUND, lit: 0.3, roof: Roof.Pale }));
    beacons.push({ building: buildings.length, x: s.x, z: s.z, h: h + 1.5 });
    return h;
  };
  const shed = (parts: Part[], r: Lot, f: number): number => {
    const brick = chance(0.55), h = brick ? 4.2 * Math.round(between(1.4, 4.4)) : between(6, 11);
    parts.push(part(r, 0, h, brick ? Skin.Brick : Skin.Metal, vary(brick ? pick(BRICK) : pick(SHED)), { bay: brick ? 3.4 : 6, floor: brick ? 4.2 : h, flags: f, rim: Rim.Parapet, roof: flat(), lit: 0.1 }));
    plant(parts, r, h, 0.3);
    if (brick && chance(0.4)) tank(r, h);
    return h;
  };
  /** How wide a plot each kind likes along the street, and how deep (m). */
  const PLOT: Record<Kind, readonly [number, number, number]> = {
    brownstone: [18, 44, 17], tenement: [15, 38, 23], rowhouse: [18, 48, 13], shop: [16, 40, 20], loft: [8, 24, 28], apartment: [22, 48, 26], newlaw: [22, 38, 25], cake: [18, 52, 31], slab: [30, 56, 34],
    glass: [26, 52, 34], pencil: [20, 26, 28], whitebrick: [24, 52, 26], condo: [20, 44, 30], times: [30, 60, 34], shed: [22, 60, 34],
  };
  const build = (kind: Kind, r: Lot, f: number, z: Zone, wide: boolean) => {
    const parts: Part[] = [];
    const h =
      kind === "loft" ? loft(parts, r, f, z.h)
      : kind === "apartment" ? apartment(parts, r, f, z.h, wide)
      : kind === "newlaw" ? newlaw(parts, r, f, wide)
      : kind === "cake" ? cake(parts, r, f, z.h)
      : kind === "slab" ? slab(parts, r, f, z.h)
      : kind === "glass" ? glass(parts, r, f, z.h)
      : kind === "pencil" ? pencil(parts, r, f, z.h)
      : kind === "whitebrick" ? whitebrick(parts, r, f, z.h)
      : kind === "condo" ? condo(parts, r, f, z.h)
      : kind === "times" ? times(parts, r, f)
      : kind === "shed" ? shed(parts, r, f)
      : row(parts, r, f, kind, wide);
    // One front in twenty-five is under repair: a shed over the pavement.
    if (h > 18 && r.hx > 6 && kind !== "slab" && kind !== "times" && chance(0.04)) kit(Kit.Shed, r, 0, r.hz, 0, r.hx * 2 - 0.4, 3.1, 2.6, [0.04, 0.1, 0.07]);
    buildings.push({ parts, plan: r, height: h, canyon: 12 });
  };

  /** The sides of a block, corners sorted out: avenues take the corner plots. */
  const sidesOf = (b: Block, yard: number): Side[] => {
    // Straighten: tiny edges and bends under 6° don't make a new street front.
    let p = b.inner;
    for (let go = true; go && p.length > 3; ) {
      go = false;
      for (let i = 0; i < p.length && p.length > 3; i++) {
        const a = p[(i + p.length - 1) % p.length], q = p[i], c = p[(i + 1) % p.length], la = Math.hypot(q.x - a.x, q.z - a.z), lc = Math.hypot(c.x - q.x, c.z - q.z);
        const turn = ((q.x - a.x) * (c.z - q.z) - (q.z - a.z) * (c.x - q.x)) / (la * lc || 1);
        if (la < 5 || Math.abs(turn) < 0.1) (p = p.filter((_, j) => j !== i)), (go = true);
      }
    }
    const n = p.length;
    const roadOf = (m: P2): Road => {
      // The street in front of a point: the outline's edge nearest to it.
      let best = Infinity, r = Road.Street;
      for (let i = 0; i < b.outer.length; i++) {
        const a = b.outer[i], c = b.outer[(i + 1) % b.outer.length], dx = c.x - a.x, dz = c.z - a.z, t = clamp(((m.x - a.x) * dx + (m.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const d = Math.hypot(m.x - a.x - dx * t, m.z - a.z - dz * t);
        if (d < best) (best = d), (r = streets.chains[b.edges[i].chain].road);
      }
      return r;
    };
    const sides = p.map((a, i): Side => {
      const c = p[(i + 1) % n], l = Math.hypot(c.x - a.x, c.z - a.z), t = { x: (c.x - a.x) / l, z: (c.z - a.z) / l }, nn = { x: t.z, z: -t.x };
      return { p: a, t, n: nn, l, s0: 0, s1: l, deep: 0, d: 0, road: roadOf({ x: (a.x + c.x) / 2, z: (a.z + c.z) / 2 }), k0: 0, k1: 0 };
    });
    sides.forEach((s, i) => {
      const prev = sides[(i + n - 1) % n], next = sides[(i + 1) % n];
      // Skew: how far along the side line runs for each metre into the block.
      const skew = (x: number, z: number) => clamp(-(x * s.t.x + z * s.t.z) / Math.max(0.35, x * s.n.x + z * s.n.z), -0.8, 0.8);
      s.k0 = skew(-prev.t.x, -prev.t.z);
      s.k1 = skew(next.t.x, next.t.z);
      s.deep = 200;
      for (const f of [0.3, 0.5, 0.7]) {
        const x = s.p.x + s.t.x * s.l * f, z = s.p.z + s.t.z * s.l * f;
        sides.forEach((o, j) => {
          const den = s.n.x * o.t.z - s.n.z * o.t.x;
          if (j === i || Math.abs(den) < 1e-6) return;
          const t = ((o.p.x - x) * o.t.z - (o.p.z - z) * o.t.x) / den, u = ((o.p.x - x) * s.n.z - (o.p.z - z) * s.n.x) / den;
          if (t > 0.5 && u > -0.5 && u < o.l + 0.5) s.deep = Math.min(s.deep, t);
        });
      }
    });
    // Avenue fronts first, then short ends before long sides: whoever comes first has the corners.
    const order = sides.map((_, i) => i).sort((i, j) => sides[i].road - sides[j].road || sides[i].l - sides[j].l), done = new Set<number>();
    for (const i of order) {
      const s = sides[i], prev = sides[(i + n - 1) % n], next = sides[(i + 1) % n];
      if (done.has((i + n - 1) % n)) s.s0 = (prev.d + 0.05) / Math.max(0.3, Math.abs(s.t.x * prev.n.x + s.t.z * prev.n.z));
      if (done.has((i + 1) % n)) s.s1 = s.l - (next.d + 0.05) / Math.max(0.3, Math.abs(s.t.x * next.n.x + s.t.z * next.n.z));
      const ends = done.size === 0 || s.l < s.deep;
      s.d = Math.max(0, ends ? Math.min(31, s.deep * 0.4) : (s.deep - yard) / 2);
      // Too shallow for two rows: the first one goes right through.
      if (s.deep < 21) s.d = done.size && sides.some((o, j) => done.has(j) && o.d > 0 && Math.abs(o.t.x * s.t.x + o.t.z * s.t.z) > 0.7) ? 0 : s.deep;
      done.add(i);
    }
    return order.map((i) => sides[i]);
  };

  /** Is a plot inside its block (to a metre)? */
  const holds = (block: readonly P2[], r: Lot) => {
    for (const a of [-1, 1]) for (const e of [-1, 1]) {
      const p = at(r, a * (r.hx - 0.3), e * r.hz * 0.94);
      if (inside(block, p.x, p.z)) continue;
      if (polylineDist(p.x, p.z, block) > 1 && segDist(p.x, p.z, block[block.length - 1], block[0]) > 1) return false;
    }
    return true;
  };
  /** Buildings along one side, leaving out what the raised roads and the hand-made buildings need. */
  const line = (s: Side, z: Zone, through: boolean, near: readonly Rect[], low: boolean, block: readonly P2[]) => {
    const len = s.s1 - s.s0, wide = s.road === Road.Avenue;
    if (len < 5 || s.d < 6.5) return;
    const lot = (a: number, b: number, d: number): Lot => {
      const m = (a + b) / 2, k = s.k0 + (s.k1 - s.k0) * (m / s.l), off = -k * (d / 2);
      return { x: s.p.x + s.t.x * (m + off) + (s.n.x * d) / 2, z: s.p.z + s.t.z * (m + off) + (s.n.z * d) / 2, hx: (b - a) / 2, hz: d / 2, angle: Math.atan2(-s.t.z, s.t.x), shear: k };
    };
    const free = (a: number, b: number, d: number) => {
      const r = lot(a, b, d);
      if (near.some((o) => rectsOverlap(r, o, 0.4))) return false;
      return !low || roads.clear(r.x, r.z, Math.hypot(r.hx + Math.abs(r.shear * r.hz), r.hz));
    };
    const runs: [number, number, number][] = [];
    if (!near.length && !low) runs.push([s.s0, s.s1, s.d]);
    else {
      // As deep as there is room for: whole, or what fits in front of a landmark's lot.
      let from = -1, deep = 0;
      for (let u = s.s0; u <= s.s1 - 3; u += 3) {
        const d = [1, 0.7, 0.45].map((k) => k * s.d).find((q) => q > 8 && free(u, u + 3, q)) ?? 0;
        if (from >= 0 && d !== deep) runs.push([from, u, deep]), (from = -1);
        if (d && from < 0) (from = u), (deep = d);
      }
      if (from >= 0) runs.push([from, s.s1, deep]);
    }
    for (const [a, b, most] of runs) {
      let u = a;
      while (b - u > 4.5) {
        const kind = weigh(wide ? z.wide : z.side), [w0, w1, dp] = PLOT[kind];
        let w = between(w0, w1);
        // The last plot takes what is left rather than leave a gap.
        if (b - u - w < w0 * 0.6) w = b - u;
        const narrow = w < w0 * 0.7, d = through ? most : Math.min(most, dp + between(-1, 1.5));
        let r = lot(u, u + w, d);
        // On a wedge the back corners can reach past the far side: shallower, or not at all.
        for (let k = 0; k < 4 && !holds(block, r); k++) r = lot(u, u + w, (d * (3 - k)) / 4);
        if (r.hz < 3 || !holds(block, r)) {
          u += w;
          continue;
        }
        const f = (u < 0.6 ? Flag.Left : 0) | (s.l - u - w < 0.6 ? Flag.Right : 0) | (through && most === s.d ? Flag.Back : 0);
        build(narrow && w < 14 ? (z.h > 90 || kind === "loft" ? "loft" : "tenement") : kind, r, f, z, wide);
        u += w;
      }
    }
  };

  for (let bi = 0; bi < streets.blocks.length; bi++) {
    if (bi % 3 === 0) await breathe();
    const b = streets.blocks[bi], c = b.centre, { s, e } = toGrid(c.x, c.z);
    rand = mulberry32(90210 + bi * 7919);
    const island = s > -100 && s < 10600 && e > -1150 && e < 1400 && !(e > 700 && inland(c.x, c.z) > 0 && s > 6500 && e > 1160);
    if (!b.inner.length) {
      use.push("plaza");
      continue;
    }
    const wet = inland(c.x, c.z), A = area(b.inner);
    if (A > 6e5) {
      use.push("centralpark");
      continue;
    }
    // Inside Manhattan's outline rather than on the far bank: the grid frame alone can't tell north of Harlem.
    const own = island && (s < 6600 ? e < 1330 && e > -1100 : e < 480 + smooth(8000, 6600, s) * 640);
    const z = own ? manhattan(s, e) : borough(c.x, c.z, wet);
    // Moods change every half kilometre or so, with a stray street of another.
    const turn = Math.sin(c.x / 310 + 2 * Math.sin(c.z / 520)) + Math.sin(c.z / 270 + 1.7 * Math.sin(c.x / 430));
    mood = own ? null : MOODS[chance(0.15) ? Math.floor(rand() * 4) : turn > 0.75 ? 0 : turn > 0 ? 1 : turn > -0.8 ? 3 : 2];
    const green = !own && GREENS.some(([x, q, r]) => Math.hypot(c.x - x, c.z - q) < r);
    const estate = own && (PROJECTS.some(([a, q, l, r]) => s > a && s < q && e > l && e < r) || z.use === "projects");
    const shore = own && b.edges.some((q) => /Highway|Riverside/.test(streets.chains[q.chain].name ?? "")) && s > 4400 && s < 8400 && e < -700 + smooth(6300, 8400, s) * 450 && A > 9000 && !b.edges.some((q) => /Avenue|Broadway/.test(streets.chains[q.chain].name ?? ""));
    const arch = Math.hypot(s - 1765, e) < 60;
    if (z.use === "park" || shore || arch || green || (chance(0.012) && !estate && A > 2500 && z.use !== "core")) {
      use.push("park");
      const r = Math.sqrt(A) / 2;
      for (let i = 0; i < A / 260; i++) gardens.push({ x: c.x + between(-r, r) * 1.3, z: c.z + between(-r, r) * 1.3 });
      continue;
    }
    if (estate) {
      use.push("projects");
      projects(b);
      continue;
    }
    if (z.use === "core" && chance(0.02) && A < 5000) {
      use.push("plaza");
      continue;
    }
    use.push(z.use);
    const reach = Math.sqrt(b.area) + 60, near = own ? LOTS.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < reach + Math.hypot(o.hx, o.hz)) : [], low = !roads.clear(c.x, c.z, reach);
    const sides = sidesOf(b, z.yard);
    // Midtown's big sites run right through the block.
    const long = sides[sides.length - 1], through = z.use === "core" && sides.length === 4 && long.deep < 75 && chance(0.42);
    if (through) {
      const other = sides.find((o) => o !== long && o.t.x * long.t.x + o.t.z * long.t.z < -0.9);
      if (other) (other.d = 0), (long.d = long.deep);
    }
    const first = buildings.length;
    for (const q of sides) line(q, z, through && q === long, near, low, b.inner);
    // What a bridge or its approach keeps clear is let as a car park, with a few trees along the fence.
    if (low && !near.length && z.use !== "house" && buildings.slice(first).reduce((n, o) => n + 4 * o.plan.hx * o.plan.hz, 0) < 0.4 * A) {
      use[bi] = "industry";
      for (const q of sides) for (let u = q.s0 + 6; u < q.s1 - 6; u += between(9, 16)) {
        const x = q.p.x + q.t.x * u + q.n.x * 1.6, y = q.p.z + q.t.z * u + q.n.z * 1.6;
        if (roads.clear(x, y, 5) && !buildings.slice(first).some((o) => Math.hypot(o.plan.x - x, o.plan.z - y) < Math.hypot(o.plan.hx, o.plan.hz) + 3)) gardens.push({ x, z: y });
      }
    }
    if (z.yard > 7) for (const q of sides) if (q.l > 50 && q.d > 0) for (let u = q.s0 + 8; u < q.s1; u += between(11, 24)) gardens.push({ x: q.p.x + q.t.x * u + q.n.x * (q.deep / 2 - 1.5), z: q.p.z + q.t.z * u + q.n.z * (q.deep / 2 - 1.5) });
  }

  /** Towers in the park: brick crosses and slabs, 14 to 20 storeys, turned to the grid and not to the street. */
  function projects(b: Block) {
    const tint = vary(pick([[0.33, 0.155, 0.11], [0.37, 0.2, 0.14], [0.42, 0.28, 0.2]] as RGB[]), 0.08), fh = 2.75, step = 62, floors = Math.round(between(12, 20));
    const p = b.inner, cx = b.centre.x, cz = b.centre.z, ang = (-29 * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang), R = 420;
    const inside = (x: number, z: number, r: number) => p.every((a, i) => {
      const c = p[(i + 1) % p.length], l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
      return ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / l > r;
    });
    for (let u = -R; u <= R; u += step)
      for (let v = -R; v <= R; v += step) {
        const x = cx + u * ca + v * sa, z = cz - u * sa + v * ca;
        if (!inside(x, z, 8) || !roads.clear(x, z, 26)) continue;
        if (!inside(x, z, 20)) {
          gardens.push({ x, z });
          continue;
        }
        const h = floors * fh + 1, parts: Part[] = [], r: Lot = { x, z, hx: 17, hz: 6.2, angle: ang + (Math.round((u + v) / step) % 2 ? Math.PI / 2 : 0), shear: 0 }, o = { bay: 3.4, floor: fh, flags: ALL_ROUND, lit: 0.26, rim: Rim.Parapet, seed: 0.3 };
        parts.push(part(r, 0, h, Skin.Project, tint, o), part({ ...r, hx: 6.2, hz: 14 }, 0, h, Skin.Project, tint, o));
        parts.push(part({ ...r, hx: 4, hz: 4 }, h, h + 5, Skin.Plain, tint));
        buildings.push({ parts, plan: { ...r, hz: 14 }, height: h, canyon: 8 });
        for (const [a, c] of [[27, 20], [-26, 22], [24, -23], [-28, -19]]) gardens.push({ x: x + a + between(-4, 4), z: z + c + between(-4, 4) });
      }
  }

  // Governors Island and Roosevelt Island: a few brick rows and slabs, no streets.
  rand = mulberry32(77);
  for (let i = 0; i < 26; i++) {
    const roosevelt = i < 15, g = roosevelt ? fromGrid(4160 + i * 72, 1048) : fromGrid(-640 + ((i - 15) % 6) * 74, 440 + Math.floor((i - 15) / 6) * 90);
    if (!roads.clear(g.x, g.z, 22) || inland(g.x, g.z) < 24) continue;
    const parts: Part[] = [], h = roosevelt ? between(26, 58) : between(9, 14);
    parts.push(part({ ...g, hx: roosevelt ? 9 : 26, hz: roosevelt ? 24 : 7, angle: (-29 * Math.PI) / 180, shear: 0 }, 0, h, roosevelt ? Skin.Project : Skin.Brick, vary(pick(TAN)), { bay: 3.3, floor: 3, flags: ALL_ROUND, rim: Rim.Parapet }));
    buildings.push({ parts, plan: { ...g, hx: 20, hz: 20, angle: 0 }, height: h, canyon: 6 });
  }
  await breathe();

  // Street canyons: what a wall sees of the sky depends on its neighbours.
  const cell = 90, g = new Map<number, { h: number; w: number }>(), key = (x: number, z: number) => (Math.floor(x / cell) + 1024) * 2048 + Math.floor(z / cell) + 1024;
  for (const b of buildings) {
    const k = key(b.plan.x, b.plan.z), a = b.plan.hx * b.plan.hz, q = g.get(k) ?? { h: 0, w: 0 };
    (q.h += b.height * a), (q.w += a);
    g.set(k, q);
  }
  for (let i = 0; i < buildings.length; i++) {
    if (i % 1500 === 0) await breathe();
    const b = buildings[i];
    let h = 0, w = 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const q = g.get(key(b.plan.x + j * cell, b.plan.z + k * cell));
      if (q) (h += q.h), (w += q.w);
    }
    b.canyon = w ? clamp((h / w) * 0.9, 6, 90) : 8;
  }
  return { ...streets, use, buildings, houses: [], kits, gardens, beacons };
}
