import { AVENUES, BRIDGES, BROADWAY, bridgeDeck, cityEdge, FIELD, fromGrid, gradedHeight, HIGHWAY, HOUSTON, inland, LAND, LANDMARKS, PARK, STREET_PITCH, streetNumber, toGrid } from "../layout";
import { isWide, lanesOf, STOP_LINE } from "../street/lanes";
import { area, centroid, clip, dedupe, inset, inside, isSimple, segDist, smooth, type P2 } from "./geo";

/**
 * The street plan: Manhattan's grid as `layout.ts` gives it, the older bent grids below 14th Street and Houston,
 * the crooked lanes of the first town below Chambers Street, and across the rivers one grid per neighbourhood,
 * each at its own angle, meeting along the big avenues. All of that is just lines; `cut` makes a planar graph of
 * them and cuts it into blocks. Every block keeps its own half of the streets around it, so road, kerb, pavement
 * and lots tile the ground with no overlaps by construction.
 */
export const enum Road {
  /** Half-width 11 m: four lanes, parking both sides. The avenues and the wide cross streets. */
  Avenue = 0,
  /** 7 m: two lanes and parking. Cross streets. */
  Street = 1,
  /** 4.6 m: the old town, and the quiet parts of the boroughs. */
  Lane = 2,
}
export const HALF = [11, 7, 4.6] as const;
export const PAVEMENT = [4.6, 3.4, 2.2] as const;

export interface Chain {
  /** From junction to junction. */
  pts: P2[];
  a: number;
  b: number;
  road: Road;
  length: number;
  /** Where the crossings go: distance from each end to the edge of the widest street there. */
  setA: number;
  setB: number;
  /** What the signs call it, if it has a name. */
  name?: string;
}

export interface BlockEdge {
  chain: number;
  /** Distance along the chain at the start and end of this edge. */
  s0: number;
  s1: number;
}
export interface Block {
  /** Centre line of the streets around, and the kerb line (same count, one point per centre point). */
  outer: P2[];
  kerb: P2[];
  /** The kerb with its corners cut, the back of the pavement (same count), and that again without repeated points: the land. */
  round: P2[];
  walk: P2[];
  inner: P2[];
  edges: BlockEdge[];
  centre: P2;
  area: number;
}

/** Where a bridge or the expressway comes down through the kerb of a block (roads.ts, openMouths). */
export interface Mouth {
  /** Which of `planRibbons`, and which end of it. */
  ribbon: number;
  end: 0 | 1;
  block: number;
  /** The pieces of the block's `round` that go round it: from `first`, a point on the kerb, `count` points. */
  first: number;
  count: number;
  /** The street it opens on, and how far along that street its edges are. */
  chain: number;
  s0: number;
  s1: number;
  /** Its middle on the kerb line, the way along the kerb with the block on the left, and how far the road's edges are from the middle. */
  x: number;
  z: number;
  tx: number;
  tz: number;
  wide: number;
  /** Points of the rounded corner on either side, at the start and the end of those `count` (1: the road takes the block's corner away). */
  turns: [number, number];
  /** The junction it is part of, whose lights it obeys, or −1. */
  node: number;
}

export interface Streets {
  chains: Chain[];
  /** Chains meeting at each junction. */
  nodes: { x: number; z: number; chains: number[] }[];
  blocks: Block[];
  /** The outside of town: the far half of the outermost streets. Not a real block (area < 0). */
  rims: Block[];
  mouths?: Mouth[];
}


// ---------------------------------------------------------------- what others ask

/** How far inside the town's streets a point is (m, roughly): > 0 where streets may run. */
export const buildable = (x: number, z: number): number => Math.min(inland(x, z) - 21, cityEdge(x, z) - 30);
/** 0 in the thick of Midtown or the Financial District, 1 where the towers stop, more further out. */
export function downtown(x: number, z: number): number {
  const { s, e } = toGrid(x, z);
  return Math.min(Math.hypot((s - 3500) / 900, (e + 60) / 720), Math.hypot((s - 420) / 520, (e - 40) / 430));
}

/** The expressway's surface runs this high above the ground, so streets pass under it. */
export const VIADUCT = 7.6;
/** It comes down to the ground at both ends: level for 25 m, then 6.5 % at the steepest. */
export const highwayLift = (d: number, length: number) => 0.12 + VIADUCT * smooth(25, 200, Math.min(d, length - d));

// ---------------------------------------------------------------- the lines

interface Street {
  pts: P2[];
  road: Road;
  name?: string;
  /** Never cleared away for a landmark's lot. */
  keep?: boolean;
}
type SE = readonly [number, number];
const g = ([s, e]: SE): P2 => fromGrid(s, e);
/** How far back from the water the riverside roads run (centre line): behind the quay's 21 m esplanade. */
const QUAY = 36;

/** e at s along a line given as [s, e] points (held at the ends). */
function eAt(line: readonly SE[], s: number): number {
  const up = line[0][0] < line[line.length - 1][0] ? line : [...line].reverse();
  if (s <= up[0][0]) return up[0][1];
  for (let i = 0; i + 1 < up.length; i++) if (s <= up[i + 1][0]) return up[i][1] + ((up[i + 1][1] - up[i][1]) * (s - up[i][0])) / (up[i + 1][0] - up[i][0] || 1);
  return up[up.length - 1][1];
}
const shift = (line: readonly SE[], d: number): SE[] => line.map(([s, e]) => [s, e + d]);

/** Both ends a little longer: a street that should end on another must cross it, and what sticks out is pruned. */
function longer(p: P2[], by = 13): P2[] {
  const n = p.length, out = [...p];
  const push = (a: P2, b: P2): P2 => {
    const l = Math.hypot(a.x - b.x, a.z - b.z) || 1;
    return { x: a.x + ((a.x - b.x) / l) * by, z: a.z + ((a.z - b.z) / l) * by };
  };
  out[0] = push(p[0], p[1]);
  out[n - 1] = push(p[n - 1], p[n - 2]);
  return out;
}
/** The stretches of a straight line where `ok` holds. */
function trim(a: P2, b: P2, ok: (x: number, z: number) => boolean, least = 40): P2[][] {
  const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 14)), out: P2[][] = [];
  const at = (t: number): P2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  const good = (t: number) => {
    const p = at(t);
    return ok(p.x, p.z);
  };
  const edge = (yes: number, no: number) => {
    for (let i = 0; i < 5; i++) {
      const m = (yes + no) / 2;
      if (good(m)) yes = m;
      else no = m;
    }
    return yes;
  };
  let from = good(0) ? 0 : -1;
  for (let i = 1; i <= n; i++) {
    const t = i / n, now = good(t);
    if (now && from < 0) from = edge(t, (i - 1) / n);
    if (from >= 0 && (!now || i === n)) {
      const to = now ? t : edge((i - 1) / n, t);
      if ((to - from) * L > least) out.push([at(from), at(to)]);
      from = -1;
    }
  }
  return out;
}
/** Rounded corners: each vertex becomes a short curve. */
function fillet(p: P2[], r: number): P2[] {
  const out = [p[0]];
  for (let i = 1; i + 1 < p.length; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1], la = Math.hypot(a.x - b.x, a.z - b.z), lc = Math.hypot(c.x - b.x, c.z - b.z);
    const turn = Math.acos(Math.max(-1, Math.min(1, -((a.x - b.x) * (c.x - b.x) + (a.z - b.z) * (c.z - b.z)) / (la * lc))));
    if (turn < 0.1) {
      out.push(b);
      continue;
    }
    const k = Math.min(r * Math.tan(turn / 2) + 6, la * 0.42, lc * 0.42), n = Math.max(2, Math.round(turn / 0.22));
    const u = { x: b.x + ((a.x - b.x) / la) * k, z: b.z + ((a.z - b.z) / la) * k }, v = { x: b.x + ((c.x - b.x) / lc) * k, z: b.z + ((c.z - b.z) / lc) * k };
    for (let j = 0; j <= n; j++) {
      const t = j / n, w = 1 - t;
      out.push({ x: u.x * w * w + 2 * b.x * w * t + v.x * t * t, z: u.z * w * w + 2 * b.z * w * t + v.z * t * t });
    }
  }
  out.push(p[p.length - 1]);
  return out;
}

const inPark = (s: number, e: number, pad: number) => s > PARK.s0 + pad && s < PARK.s1 - pad && e > PARK.e0 + pad && e < PARK.e1 - pad;
/** s of the cross street nearest to a number. */
const crossing = (n: number) => {
  let best = 0;
  for (let k = 1; k < 100; k++) if (Math.abs(streetNumber(HOUSTON + k * STREET_PITCH) - n) < Math.abs(streetNumber(HOUSTON + best * STREET_PITCH) - n)) best = k;
  return HOUSTON + best * STREET_PITCH;
};
const S14 = crossing(14), S23 = crossing(23), S110 = PARK.s1;
/** Riverside Park lies between these two, and Riverside Drive this far behind the shoreline. */
const RIVER0 = crossing(66), RIVER1 = crossing(158), RIVERSIDE = 112;
const riverside = (s: number) => s > RIVER0 + 30 && s < RIVER1 - 30;

/** Tower-in-the-park housing: no streets inside, lawns and slabs. (s0, s1, e0, e1) between streets. */
export const PROJECTS: readonly (readonly [number, number, number, number])[] = [
  [S14, S23, 660, 1200],
  [HOUSTON, S14, 1050, 1400],
  [S110 + 3 * STREET_PITCH, S110 + 7 * STREET_PITCH, 340, 500],
  [S110 + 7 * STREET_PITCH, S110 + 12 * STREET_PITCH, 660, 1100],
  [S110 + 12 * STREET_PITCH, S110 + 16 * STREET_PITCH, -160, 0],
  [4302 + STREET_PITCH, 4302 + 5 * STREET_PITCH, -960, -800],
];

/** Lines of the lower town, [s, e]. */
const BOWERY: SE[] = [[1550, 340], [1250, 285], [1000, 225], [880, 205], [690, 345]];
const SIXTH: SE[] = [[1550, -160], [1080, -265], [950, -250]];
const CHURCH: SE[] = [[1550, 64], [1080, -55], [850, -122], [480, -124], [250, -95], [120, -60]];
const EAST_BROADWAY: SE[] = [[150, 100], [250, 170], [420, 205], [600, 262], [760, 385], [900, 540], [1080, 740], [1180, 900], [1250, 1240]];
const BWAY: SE[] = BROADWAY.map((p) => [p.s, p.e]);
const LES_STREETS = ["Chrystie", "Forsyth", "Allen", "Orchard", "Ludlow", "Essex", "Norfolk", "Suffolk", "Clinton", "Attorney", "Ridge", "Pitt", "Columbia"];
const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

type Put = (pts: P2[], road: Road, name?: string, keep?: boolean) => void;

async function manhattan(put: Put, breathe: () => Promise<void>) {
  // The riverside drives: the shoreline, one quay back.
  const land = LAND[0].map(([x, z]) => ({ x, z })), ring = inset(area(land) > 0 ? land : land.reverse(), () => QUAY, true)!;
  const s = (p: P2) => toGrid(p.x, p.z).s, tip = ring.reduce((b, p, i) => (s(p) < s(ring[b]) ? i : b), 0);
  const round = [...ring.slice(tip), ...ring.slice(0, tip + 1)], top = round.reduce((b, p, i) => (s(p) > s(round[b]) ? i : b), 0);
  for (const half of [round.slice(0, top + 1), round.slice(top)]) {
    const mid = toGrid(half[half.length >> 1].x, half[half.length >> 1].z);
    put(longer(fillet(half, 60)), Road.Avenue, mid.e < 0 ? "West Side Highway" : "FDR Drive", true);
  }
  put(longer([[10480, 45] as SE, ...BWAY, [10, -40] as SE].map(g)), Road.Avenue, "Broadway", true);

  const line = (a: SE, b: SE, road: Road, name: string | undefined, ok: (s: number, e: number) => boolean, back = 21) => {
    const good = (x: number, z: number) => {
      const q = toGrid(x, z);
      return ok(q.s, q.e) && inland(x, z) > back && inside(land, x, z);
    };
    for (const p of trim(g(a), g(b), good)) put(longer(p), road, name);
  };

  await breathe();
  // --- The grid of 1811.
  const from = [S14, S14, S14, S14, HOUSTON, HOUSTON, HOUSTON, S23, S14, S14, HOUSTON, HOUSTON, HOUSTON];
  AVENUES.forEach(({ name, e }, i) => line([from[i], e], [10500, e], Road.Avenue, name, (s) => !inPark(s, e, 5) && !(i === 2 && s > 5000 && s < 6300), QUAY + 56));
  for (const [e, name] of [[790, "Avenue A"], [920, "Avenue B"], [1050, "Avenue C"]] as const) line([HOUSTON, e], [S14, e], Road.Street, name, () => true, QUAY + 56);
  put(longer([[HOUSTON, 235] as SE, [2060, 235] as SE, [S14, 170] as SE].map(g)), Road.Street, "Fourth Avenue");
  for (let k = 0; k <= 102; k++) {
    if (k % 8 === 0) await breathe();
    const s = HOUSTON + k * STREET_PITCH, west = k > 0 && s < S14 ? -320 : -1150;
    // Riverside Park: only some streets go down through it to the water.
    line([s, west], [s, 1400], isWide(k) || k === 0 ? Road.Avenue : Road.Street, k === 0 ? "Houston Street" : `${ordinal(streetNumber(s))} Street`, (_, e) => {
      if (inPark(s, e, 5)) return false;
      if (e > -300 || !riverside(s) || k % 6 === 0) return true;
      const p = g([s, e]);
      return inland(p.x, p.z) > RIVERSIDE;
    });
  }
  // Riverside Drive, up on its terrace behind the park.
  const west = LAND[0].slice(1, 14).map(([x, z]) => toGrid(x, z)).map((p): SE => [p.s, p.e + RIVERSIDE + 6]);
  put(longer([[RIVER0, eAt(west, RIVER0)] as SE, ...west.filter(([q]) => q > RIVER0 + 60 && q < RIVER1 - 60), [RIVER1, eAt(west, RIVER1)] as SE].map(g)), Road.Street, "Riverside Drive");

  await breathe();

  // --- Greenwich Village, the West Village, Tribeca: square to the Hudson, not to the grid.
  const along: SE = [0.93, -0.367], across: SE = [0.367, 0.93], o: SE = [1550, -760 + QUAY];
  const westOk = (s: number, e: number) => s < S14 && s > 950 && e < (s > HOUSTON ? -320 : eAt(SIXTH, s));
  ["Washington Street", "Hudson Street", "Bleecker Street", "West Fourth Street", "Waverly Place"].forEach((name, i) => {
    const d = 84 + i * 80, a: SE = [o[0] + across[0] * d, o[1] + across[1] * d];
    line([a[0] - along[0] * 900, a[1] - along[1] * 900], [a[0] + along[0] * 900, a[1] + along[1] * 900], i === 1 ? Road.Street : Road.Lane, name, westOk);
  });
  for (let i = -6; i < 7; i++) {
    const d = 48 + i * 112, a: SE = [o[0] + along[0] * d, o[1] + along[1] * d];
    line([a[0] - across[0] * 40, a[1] - across[1] * 40], [a[0] + across[0] * 700, a[1] + across[1] * 700], i % 3 ? Road.Lane : Road.Street, undefined, westOk);
  }

  // --- SoHo, Little Italy, Chinatown: long narrow blocks that lean with Broadway and the Bowery.
  put(longer(SIXTH.map(g)), Road.Avenue, "Sixth Avenue");
  put(longer(CHURCH.map(g)), Road.Street, "Church Street");
  put(longer(BOWERY.map(g)), Road.Avenue, "Bowery");
  const bowery = BOWERY.slice(0, 4), soho: SE[] = [[1550, 130], [1080, eAt(BWAY, 1080)]];
  for (const [d, name] of [[-134, "Greene Street"], [-202, "Thompson Street"]] as const) put(longer(shift(soho, d).map(g)), Road.Lane, name);
  put(longer([[1080, -145] as SE, [950, -170] as SE].map(g)), Road.Lane, "West Broadway");
  for (const [f, name] of [[0.27, "Lafayette Street"], [0.52, "Mulberry Street"], [0.76, "Mott Street"]] as const)
    put(longer([1550, 1250, 1080, 950].map((q) => g([q, eAt(BWAY, q) * (1 - f) + eAt(bowery, q) * f]))), Road.Lane, name);
  for (const [q, name, road] of [[1464, "Prince Street", 2], [1378, "Spring Street", 1], [1292, "Broome Street", 2], [1190, "Grand Street", 1], [1012, "Leonard Street", 2]] as const)
    line([q, -330], [q, 345], road, name, (_, e) => e > eAt(SIXTH, q) - 4 && e < eAt(bowery, q) + 4);
  line([1080, -700], [1080, 250], Road.Avenue, "Canal Street", (_, e) => e < eAt(bowery, 1080) + 4);
  line([950, -700], [950, 230], Road.Street, "Chambers Street", (_, e) => e < 218);

  await breathe();
  // --- The Lower East Side: tenement blocks, 68 m by 100, leaning towards the river.
  const above = EAST_BROADWAY.map(([q, e]): SE => [e, q]);
  const les = (q: number, e: number) => q < HOUSTON && e > eAt(bowery, q) - 4 && q > eAt(above, e) - 4;
  LES_STREETS.forEach((name, i) => {
    const l = shift(BOWERY.slice(0, 4), (i + 1) * 68);
    for (let j = 0; j < 3; j++) line(l[j], l[j + 1], i % 5 === 2 ? Road.Street : Road.Lane, `${name} Street`, les, QUAY + 50);
  });
  for (const [q, name, road] of [[1470, "Stanton Street", 2], [1385, "Rivington Street", 2], [1295, "Delancey Street", 0], [1195, "Broome Street", 2], [1095, "Grand Street", 1], [1000, "Hester Street", 2]] as const)
    line([q + 8, 260], [q - 230, 1400], road, name, les);

  // --- Two Bridges and the Financial District: the first town, and the shore pushed out from it street by street.
  const old = (road: Road, name: string, ...p: SE[]) => put(longer(p.map(g)), road, name);
  old(Road.Street, "Pearl Street", ...EAST_BROADWAY);
  old(Road.Street, "Water Street", [95, 85], [200, 185], [360, 275], [560, 365], [800, 580], [950, 740], [1120, 985], [1190, 1200]);
  old(Road.Lane, "Front Street", [430, 378], [640, 520], [800, 676]);
  old(Road.Lane, "Nassau Street", [950, 48], [850, 42], [470, 8], [400, 8], [130, 62]);
  old(Road.Lane, "William Street", [745, 88], [600, 92], [430, 106], [220, 118]);
  old(Road.Lane, "Gold Street", [830, 178], [640, 180], [430, 206]);
  old(Road.Lane, "Greenwich Street", [545, -212], [330, -185], [130, -118]);
  for (const [q, name, road] of [[790, "Fulton Street", 1], [715, "John Street", 2], [640, "Maiden Lane", 2], [560, "Liberty Street", 1], [490, "Pine Street", 2], [410, "Wall Street", 2], [335, "Exchange Place", 2], [262, "Beaver Street", 2], [185, "Bridge Street", 2]] as const)
    line([q + 165, -500], [q - 297, 900], road, name, () => true);
  line([972, -400], [846.6, -20], Road.Lane, "Barclay Street", (q) => q < 945);
  for (const [q, e, name] of [[735, 365, "Catherine Street"], [835, 470, "Market Street"], [930, 575, "Pike Street"], [1025, 680, "Rutgers Street"], [1115, 795, "Jefferson Street"]] as const)
    line([q, e], [q - 322, e + 382], Road.Lane, name, () => true);
}

/** Neighbourhoods across the water: a middle, which way the blocks lie (degrees east of north), block pitch across and along (m). */
interface Hood { x: number; z: number; turn: number; w: number; l: number; dense?: boolean }
const HOODS: readonly (readonly Hood[])[] = [
  // Queens and Brooklyn
  [
    { x: 2050, z: -250, turn: 29, w: 84, l: 190, dense: true }, // Long Island City
    { x: 2650, z: -1450, turn: 40, w: 88, l: 210 }, // Astoria
    { x: 3250, z: 250, turn: 12, w: 88, l: 210 }, // Sunnyside
    { x: 4500, z: 500, turn: 2, w: 92, l: 220 }, // Jackson Heights
    { x: 5300, z: 1900, turn: -14, w: 92, l: 220 }, // Woodhaven
    { x: 1250, z: 1350, turn: 8, w: 84, l: 200 }, // Greenpoint
    { x: 2700, z: 1750, turn: 33, w: 92, l: 230 }, // Maspeth
    { x: 700, z: 2700, turn: -31, w: 84, l: 190 }, // Williamsburg
    { x: 2350, z: 3450, turn: 47, w: 92, l: 220 }, // Bushwick
    { x: -450, z: 3950, turn: 20, w: 84, l: 180, dense: true }, // Downtown Brooklyn
    { x: 1050, z: 4500, turn: -7, w: 88, l: 230 }, // Bedford-Stuyvesant
    { x: -500, z: 5500, turn: 31, w: 88, l: 220 }, // Park Slope
    { x: 1100, z: 6300, turn: 3, w: 92, l: 230 }, // Crown Heights
    { x: -1500, z: 6700, turn: 38, w: 88, l: 220 }, // Sunset Park
  ],
  // The Bronx
  [
    { x: 2850, z: -3350, turn: 26, w: 88, l: 200 },
    { x: 3900, z: -3800, turn: 6, w: 92, l: 220 },
    { x: 3700, z: -5000, turn: 21, w: 92, l: 210 },
    { x: 4400, z: -6500, turn: 34, w: 96, l: 230 },
  ],
  // New Jersey
  [
    { x: -3000, z: 2500, turn: 13, w: 84, l: 180, dense: true }, // Jersey City
    { x: -2350, z: 1000, turn: 9, w: 84, l: 190 }, // Hoboken
    { x: -3900, z: 1200, turn: 24, w: 92, l: 220 }, // The Heights
    { x: -4300, z: 3000, turn: 36, w: 92, l: 220 },
    { x: -2100, z: -700, turn: 27, w: 88, l: 200 }, // Weehawken, Union City
    { x: -2600, z: -2600, turn: 33, w: 96, l: 240 },
  ],
];
/** Their river fronts, as (s, e). */
const FRONTS: SE[][] = (() => {
  const main = LAND[2], find = (p: SE) => main.findIndex(([x, z]) => Math.hypot(x - g(p).x, z - g(p).z) < 1);
  const grid = (p: readonly (readonly [number, number])[]) => p.map(([x, z]): SE => ((q) => [q.s, q.e] as SE)(toGrid(x, z)));
  const bronx = find([6750, 1420]);
  return [grid(LAND[1].slice(0, 16)), grid(main.slice(bronx, bronx + 8)), [...grid(main.slice(find([10500, -1000]))), ...grid(main.slice(0, 6))]];
})();

async function boroughs(put: Put, breathe: () => Promise<void>) {
  for (const [b, hoods] of HOODS.entries()) {
    const front = FRONTS[b], side = b === 2 ? -1 : 1;
    const ok = (x: number, z: number) => {
      const p = toGrid(x, z);
      // The East River's mouth on the Sound lies between Queens and the Bronx.
      if (b === 0 ? z < -1800 : b === 1 && z > -1900) return false;
      if (Math.abs(x - FIELD.center.x) < FIELD.half.x + 260 && Math.abs(z - FIELD.center.z) < FIELD.half.z + 260) return false;
      return (p.e - eAt(front, p.s)) * side > -20 && buildable(x, z) > 0;
    };
    // The road along the water.
    for (let i = 0; i + 1 < front.length; i++) {
      const p = g(front[i]), q = g(front[i + 1]), l = Math.hypot(q.x - p.x, q.z - p.z), o = QUAY;
      let nx = (q.z - p.z) / l, nz = -(q.x - p.x) / l;
      if (inland((p.x + q.x) / 2 + nx * 20, (p.z + q.z) / 2 + nz * 20) < 0) (nx = -nx), (nz = -nz);
      for (const t of trim({ x: p.x + nx * o, z: p.z + nz * o }, { x: q.x + nx * o, z: q.z + nz * o }, (x, z) => ok(x, z) && inland(x, z) > o - 3)) put(longer(t, 26), Road.Street, undefined, true);
    }
    for (const [i, h] of hoods.entries()) {
      await breathe();
      // Everything nearer to this middle than to any other.
      const R = 4000;
      let cell: P2[] = [{ x: h.x - R, z: h.z - R }, { x: h.x - R, z: h.z + R }, { x: h.x + R, z: h.z + R }, { x: h.x + R, z: h.z - R }];
      if (area(cell) < 0) cell.reverse();
      hoods.forEach((o, j) => {
        if (i === j) return;
        const l = Math.hypot(o.x - h.x, o.z - h.z);
        cell = clip(cell, (h.x + o.x) / 2, (h.z + o.z) / 2, (o.z - h.z) / l, -(o.x - h.x) / l);
      });
      // The avenues between neighbourhoods, once each.
      cell.forEach((p, k) => {
        const q = cell[(k + 1) % cell.length], mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2, own = Math.hypot(h.x - mx, h.z - mz);
        const j = hoods.findIndex((o, m) => m !== i && Math.abs(Math.hypot(o.x - mx, o.z - mz) - own) < 0.5 && Math.abs((o.x - h.x) * (q.x - p.x) + (o.z - h.z) * (q.z - p.z)) < 100);
        if (j > i) for (const t of trim(p, q, ok)) put(longer(t), Road.Avenue);
      });
      const a = (h.turn * Math.PI) / 180, u = { x: Math.sin(a), z: -Math.cos(a) }, v = { x: Math.cos(a), z: Math.sin(a) };
      const sweep = async (d: P2, n: P2, pitch: number, road: (k: number) => Road) => {
        // Edges of the neighbourhood this street would run along: it stops 40 m short of them.
        const beside = cell.map((p, m) => ({ p, q: cell[(m + 1) % cell.length] })).filter(({ p, q }) => Math.abs((q.x - p.x) * d.z - (q.z - p.z) * d.x) < 0.36 * Math.hypot(q.x - p.x, q.z - p.z));
        const free = (x: number, z: number) => ok(x, z) && !beside.some(({ p, q }) => segDist(x, z, p, q) < 40);
        const at = cell.map((p) => (p.x - h.x) * n.x + (p.z - h.z) * n.z), k1 = Math.floor(Math.max(...at) / pitch);
        for (let k = Math.ceil(Math.min(...at) / pitch); k <= k1; k++) {
          if (k % 4 === 0) await breathe();
          const ox = h.x + n.x * k * pitch, oz = h.z + n.z * k * pitch;
          let t0 = -1e5, t1 = 1e5;
          cell.forEach((p, m) => {
            const q = cell[(m + 1) % cell.length], ex = q.x - p.x, ez = q.z - p.z;
            const f = (ox - p.x) * ez - (oz - p.z) * ex, fd = d.x * ez - d.z * ex, t = -f / (fd || 1e-9);
            if (fd > 0) t0 = Math.max(t0, t);
            else t1 = Math.min(t1, t);
          });
          if (t1 - t0 > 40) for (const p of trim({ x: ox + d.x * t0, z: oz + d.z * t0 }, { x: ox + d.x * t1, z: oz + d.z * t1 }, free)) put(longer(p), road(k));
        }
      };
      await sweep(u, v, h.w, () => (h.dense ? Road.Street : Road.Lane));
      await sweep(v, u, h.l, (k) => (k % 3 === 0 ? Road.Avenue : Road.Street));
    }
  }
  // The square at the foot of the Queensboro Bridge, where the expressway comes down.
  const q = BRIDGES[0].b, c = toGrid(q.x, q.z);
  put([g([c.s - 330, c.e]), g([c.s + 330, c.e])], Road.Avenue, "Queens Plaza", true);
}

/** Raised roads and how near the ground they are: streets can't cross where there's less than 5 m to pass under. */
function ramps(): { a: P2; b: P2; half: number; lift(t: number): number }[] {
  const ground = (a: P2, b: P2, t: number) => gradedHeight(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
  const out: ReturnType<typeof ramps> = BRIDGES.map((b) => {
    const ga = ground(b.a, b.b, 0), gb = ground(b.a, b.b, 1);
    return { a: b.a, b: b.b, half: b.half + 2, lift: (t) => bridgeDeck(b, t, ga, gb) - ground(b.a, b.b, t) };
  });
  const len = (i: number) => Math.hypot(HIGHWAY[i].x - HIGHWAY[i - 1].x, HIGHWAY[i].z - HIGHWAY[i - 1].z);
  let L = 0, at = 0;
  for (let i = 1; i < HIGHWAY.length; i++) L += len(i);
  for (let i = 1; i < HIGHWAY.length; i++) {
    const from = at, l = len(i);
    out.push({ a: HIGHWAY[i - 1], b: HIGHWAY[i], half: 13, lift: (t) => highwayLift(from + t * l, L) });
    at += l;
  }
  return out;
}

export async function planStreets(breathe: () => Promise<void>): Promise<Streets> {
  const streets: Street[] = [];
  const put: Put = (pts, road, name, keep) => void (pts.length > 1 && streets.push({ pts, road, name, keep }));
  await manhattan(put, breathe);
  await breathe();
  await boroughs(put, breathe);
  await breathe();

  // What must stay clear of streets: big lots, the housing superblocks, low ramps.
  const zones = [
    ...LANDMARKS.filter((l) => l.id !== "times-square" && l.id !== "flatiron").map((l) => [l.s - l.hs + 3, l.s + l.hs - 3, l.e - l.he + 3, l.e + l.he - 3]),
    ...PROJECTS.map(([a, b, c, d]) => [a + 12, b - 12, c + 12, d - 12]),
  ];
  const low = ramps(), plaza = BRIDGES[0].b;
  const blocked = (a: P2, b: P2, keep: boolean) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 12));
    for (let i = 0; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n;
      if (!keep) {
        const p = toGrid(x, z);
        if (p.s > 300 && p.s < 8000 && Math.abs(p.e) < 1400) for (const q of zones) if (p.s > q[0] && p.s < q[1] && p.e > q[2] && p.e < q[3]) return true;
      }
      if (keep && Math.hypot(x - plaza.x, z - plaza.z) < 340) continue;
      for (const r of low) {
        const dx = r.b.x - r.a.x, dz = r.b.z - r.a.z, L2 = dx * dx + dz * dz, t = ((x - r.a.x) * dx + (z - r.a.z) * dz) / L2;
        if (t < 0.002 || t > 0.998) continue;
        if (Math.abs((x - r.a.x) * dz - (z - r.a.z) * dx) / Math.sqrt(L2) < r.half && r.lift(t) < 5) return true;
      }
    }
    return false;
  };
  return cut(streets, blocked, breathe);
}

/** Streets → junctions and chains → blocks. */
async function cut(streets: Street[], blocked: (a: P2, b: P2, keep: boolean) => boolean, breathe: () => Promise<void>): Promise<Streets> {
  // 1. Where segments cross.
  const segs: { a: P2; b: P2; street: number; i: number; cuts: { t: number; node: number }[] }[] = [];
  const cell = 60, grid = new Map<number, number[]>();
  const V: P2[] = [];
  streets.forEach((st, street) => {
    for (let i = 0; i + 1 < st.pts.length; i++) segs.push({ a: st.pts[i], b: st.pts[i + 1], street, i, cuts: [] });
  });
  for (let k = 0; k < segs.length; k++) {
    if (k % 400 === 0) await breathe();
    const { a, b } = segs[k];
    const seen = new Set<number>();
    // Only the cells the line passes through: some lines are 8 km long.
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), steep = x1 - x0 < 1e-6, slope = steep ? 0 : (b.z - a.z) / (b.x - a.x);
    for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
      const za = steep ? a.z : a.z + (Math.max(x0, cx * cell) - a.x) * slope, zb = steep ? b.z : a.z + (Math.min(x1, (cx + 1) * cell) - a.x) * slope;
      for (let cz = Math.floor(Math.min(za, zb) / cell); cz <= Math.floor(Math.max(za, zb) / cell); cz++) {
        const key = (cx + 2048) * 4096 + cz + 2048, list = grid.get(key);
        if (!list) {
          grid.set(key, [k]);
          continue;
        }
        for (const o of list) {
          if (seen.has(o)) continue;
          seen.add(o);
          const s = segs[o];
          if (s.street === segs[k].street && Math.abs(s.i - segs[k].i) < 2) continue;
          const dx = b.x - a.x, dz = b.z - a.z, ex = s.b.x - s.a.x, ez = s.b.z - s.a.z, den = dx * ez - dz * ex;
          if (Math.abs(den) < 1e-6) continue;
          const t = ((s.a.x - a.x) * ez - (s.a.z - a.z) * ex) / den, u = ((s.a.x - a.x) * dz - (s.a.z - a.z) * dx) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const node = V.push({ x: a.x + dx * t, z: a.z + dz * t }) - 1;
          segs[k].cuts.push({ t, node });
          s.cuts.push({ t: u, node });
        }
        list.push(k);
      }
    }
  }
  // 2. Edges between consecutive points; junctions absorb street points closer than 4 m.
  type E = { a: number; b: number; road: Road; st: number };
  let E: E[] = [];
  let at = 0;
  for (const [si, st] of streets.entries()) {
    if (si % 8 === 0) await breathe();
    const list: number[] = [];
    const isX: boolean[] = [];
    const n = st.pts.length - 1;
    for (let i = 0; i <= n; i++) {
      list.push(V.push(st.pts[i]) - 1);
      isX.push(false);
      if (i < n) for (const c of segs[at + i].cuts.sort((p, q) => p.t - q.t)) list.push(c.node), isX.push(true);
    }
    at += n;
    let prev = -1, prevX = false;
    for (let i = 0; i < list.length; i++) {
      if (prev >= 0 && !isX[i]) {
        const v = V[list[i]];
        const next = isX[i + 1] ? V[list[i + 1]] : null;
        if ((prevX && Math.hypot(v.x - V[prev].x, v.z - V[prev].z) < 4) || (next && Math.hypot(v.x - next.x, v.z - next.z) < 4)) continue;
      }
      if (prev >= 0 && prev !== list[i]) E.push({ a: prev, b: list[i], road: st.road, st: si });
      prev = list[i];
      prevX = isX[i];
    }
  }
  // 3. Clear what must stay clear.
  const open: E[] = [];
  for (const [i, e] of E.entries()) {
    if (i % 100 === 0) await breathe();
    if (!blocked(V[e.a], V[e.b], !!streets[e.st].keep)) open.push(e);
  }
  E = open;

  // 4. Prune dead ends, merge junctions closer than a street is wide, repeat until quiet.
  const parent = V.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  interface C {
    ids: number[];
    edges: E[];
    road: Road;
    st: number;
  }
  let chains: C[] = [];
  const avenue = new Uint8Array(V.length);
  for (const e of E) if (e.road === Road.Avenue) avenue[e.a] = avenue[e.b] = 2;
  // Where Broadway nearly meets a crossing of the grid the two become one junction, and it is Broadway that bends.
  for (const e of E) if (streets[e.st].name === "Broadway") avenue[e.a] = avenue[e.b] = 1;
  const tidy = async () => {
    for (let round = 0; round < 12; round++) {
      await breathe();
      const adj = new Map<number, number[]>();
      const seen = new Set<number>();
      const keep: E[] = [];
      let n = 0;
      for (const e of E) {
        if (++n % 1500 === 0) await breathe();
        const a = find(e.a), b = find(e.b);
        if (a === b) continue;
        const key = Math.min(a, b) * 1048576 + Math.max(a, b);
        if (seen.has(key)) continue;
        seen.add(key);
        const i = keep.push({ a, b, road: e.road, st: e.st }) - 1;
        for (const v of [a, b]) adj.get(v)?.push(i) ?? adj.set(v, [i]);
      }
      E = keep;
      await breathe();
      const dead = new Set<number>();
      const stack = [...adj].filter(([, l]) => l.length === 1).map(([v]) => v);
      while (stack.length) {
        const v = stack.pop()!, l = adj.get(v)!.filter((i) => !dead.has(i));
        if (l.length !== 1) continue;
        dead.add(l[0]);
        stack.push(E[l[0]].a === v ? E[l[0]].b : E[l[0]].a);
      }
      const live = (v: number) => adj.get(v)!.filter((i) => !dead.has(i));
      chains = [];
      const used = new Set<number>();
      await breathe();
      for (const [v] of adj) {
        if (++n % 1000 === 0) await breathe();
        const l = live(v);
        if (l.length < 3) continue;
        for (const first of l) {
          if (used.has(first)) continue;
          const ids = [v], edges: E[] = [];
          let cur = v, e = first, road = Road.Lane as Road;
          for (;;) {
            used.add(e);
            edges.push(E[e]);
            road = Math.min(road, E[e].road) as Road;
            cur = E[e].a === cur ? E[e].b : E[e].a;
            ids.push(cur);
            const m = live(cur);
            if (m.length !== 2) break;
            e = m[0] === e ? m[1] : m[0];
          }
          chains.push({ ids, edges, road, st: E[first].st });
        }
      }
      await breathe();
      E = E.filter((_, i) => !dead.has(i));
      let merged = 0;
      for (const c of chains) {
        let len = 0;
        for (let i = 1; i < c.ids.length; i++) len += Math.hypot(V[c.ids[i]].x - V[c.ids[i - 1]].x, V[c.ids[i]].z - V[c.ids[i - 1]].z);
        const a = c.ids[0], b = c.ids[c.ids.length - 1];
        if (len > (c.road === Road.Lane ? 26 : 36) || a === b || find(a) !== a || find(b) !== b) continue;
        merged++;
        const [into, from] = avenue[a] >= avenue[b] ? [a, b] : [b, a];
        if (!avenue[into]) V[into] = { x: (V[a].x + V[b].x) / 2, z: (V[a].z + V[b].z) / 2 };
        for (const i of c.ids) if (i !== into) parent[find(i)] = into;
        parent[from] = into;
      }
      if (!merged && !dead.size) break;
    }
  };

  // 5. Straighten: fewer points, kinks at merged junctions gone.
  const thin = (p: P2[], tol: number): P2[] => {
    if (p.length < 3) return p;
    let best = 0, k = 0;
    const a = p[0], b = p[p.length - 1];
    for (let i = 1; i < p.length - 1; i++) {
      const d = segDist(p[i].x, p[i].z, a, b);
      if (d > best) (best = d), (k = i);
    }
    return best < tol ? [a, b] : [...thin(p.slice(0, k + 1), tol).slice(0, -1), ...thin(p.slice(k), tol)];
  };
  // 6. Faces. One too thin to hold a pavement loses its longest side street and the rest is cut again.
  for (let pass = 0; ; pass++) {
    await tidy();
    const plan = await faces(chains, V, streets, thin, breathe), drop = new Set<E>(plan.twins.flatMap((c) => c.edges));
    const gone = new Set<number>();
    for (const b of plan.blocks) {
      if (b.kerb.length || pass > 7 || b.edges.some((e) => gone.has(e.chain))) continue;
      // The long side is the one shared with a real block; side streets and lanes go before avenues.
      const rank = (i: number) => (streets[plan.of[i].st].keep ? 1e-3 : 1) * plan.chains[i].length * (1 + plan.chains[i].road * 0.7);
      let worst = b.edges[0].chain;
      for (const e of b.edges) if (rank(e.chain) > rank(worst)) worst = e.chain;
      gone.add(worst);
      for (const e of plan.of[worst].edges) drop.add(e);
    }
    if (!drop.size) return { chains: plan.chains, nodes: plan.nodes, blocks: plan.blocks, rims: plan.rims };
    E = E.filter((e) => !drop.has(e));
  }
}

/**
 * Where the expressway comes down (Queens Plaza, Second Avenue at 59th Street) it sweeps wide over the mouth of the arm that
 * runs uptown: that arm's crossing and stop line lie `back` metres further off, where street/network.ts makes cars wait.
 */
const SWEPT = [{ x: 2176, z: 254, back: 14.5 }, { x: 1123, z: -320, back: 18.5 }];

interface Raw {
  ids: number[];
  road: Road;
  st: number;
}
/** Streets between junctions made into chains, nodes and the blocks between them. */
async function faces<C extends Raw>(chains: C[], V: P2[], streets: Street[], thin: (p: P2[], tol: number) => P2[], breathe: () => Promise<void>): Promise<Streets & { of: C[]; twins: C[] }> {
  const of: C[] = [], twins: C[] = [], pairs = new Set<number>();
  const nodeOf = new Map<number, number>();
  const nodes: Streets["nodes"] = [];
  const nid = (v: number) => {
    let n = nodeOf.get(v);
    if (n === undefined) nodeOf.set(v, (n = nodes.push({ x: V[v].x, z: V[v].z, chains: [] }) - 1));
    return n;
  };
  const out: Chain[] = [];
  await breathe();
  for (const c of chains) {
    if (out.length % 200 === 0) await breathe();
    let p = c.ids.map((i) => V[i]);
    // A point right next to a junction bends the street sharply after a merge.
    p = p.filter((q, i) => i === 0 || i === p.length - 1 || (Math.hypot(q.x - p[0].x, q.z - p[0].z) > 14 && Math.hypot(q.x - p[p.length - 1].x, q.z - p[p.length - 1].z) > 14));
    p = thin(p, 0.7);
    let length = 0;
    for (let i = 1; i < p.length; i++) length += Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z);
    const id = out.length, a = nid(c.ids[0]), b = nid(c.ids[c.ids.length - 1]);
    if (a === b && p.length < 4) continue;
    // Two straight streets between the same junctions are one street.
    const pair = Math.min(a, b) * 65536 + Math.max(a, b);
    if (p.length === 2 && pairs.has(pair)) {
      twins.push(c);
      continue;
    }
    if (p.length === 2) pairs.add(pair);
    out.push({ pts: p, a, b, road: c.road, length, setA: 0, setB: 0, name: streets[c.st].name });
    of.push(c);
    nodes[a].chains.push(id);
    nodes[b].chains.push(id);
  }
  for (const c of out) {
    const set = (n: number) => Math.max(...nodes[n].chains.map((i) => HALF[out[i].road])) + 1.5;
    c.setA = set(c.a);
    c.setB = set(c.b);
  }
  // That is right where streets cross square. At a slant the lanes across reach further along the kerb: there crossing and stop line lie
  // back until whoever waits is clear of them. street/network.ts stops cars by the same rule.
  await breathe();
  const reach = out.map((c) => lanesOf(c.road, c.pts[0], c.pts[c.pts.length - 1])).map((l) => Math.max(Math.abs(l.bike), ...l.lanes.map((v) => Math.abs(v.at))) + 1.3);
  const arm = (i: number, n: number) => {
    const p = out[i].pts, [a, b] = out[i].a === n ? [p[0], p[1]] : [p[p.length - 1], p[p.length - 2]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
  };
  out.forEach((c, i) => {
    const clear = (n: number) => {
      const me = arm(i, n);
      let far = 0;
      for (const o of nodes[n].chains) {
        if (o === i) continue;
        const v = arm(o, n), cos = Math.abs(me.x * v.x + me.z * v.z), sin = Math.sqrt(1 - Math.min(1, cos * cos));
        if (sin > 0.35) far = Math.max(far, (reach[o] + reach[i] * cos) / sin);
      }
      return Math.min(c.length * 0.4, Math.min(far, 30) + 1.5) - STOP_LINE - 0.4;
    };
    c.setA = Math.max(c.setA, clear(c.a));
    c.setB = Math.max(c.setB, clear(c.b));
  });
  for (const w of SWEPT) {
    const n = nodes.findIndex((p) => Math.hypot(p.x - w.x, p.z - w.z) < 5);
    for (const i of nodes[n]?.chains ?? []) {
      const c = out[i], from = c.a === n, p = nodes[n], q = c.pts[from ? 1 : c.pts.length - 2];
      if (q.z - p.z > -0.8 * Math.hypot(q.x - p.x, q.z - p.z)) continue;
      if (from) c.setA += w.back;
      else c.setB += w.back;
    }
  }
  await breathe();

  // At each junction leave by the next chain clockwise. Half-chain h = 2·id (a→b) or 2·id + 1.
  const leave = (h: number) => {
    const c = out[h >> 1], p = c.pts;
    const [a, b] = h & 1 ? [p[p.length - 1], p[p.length - 2]] : [p[0], p[1]];
    return Math.atan2(b.z - a.z, b.x - a.x);
  };
  const next = new Int32Array(out.length * 2).fill(-1);
  nodes.forEach((_, n) => {
    const outs: { h: number; a: number }[] = [];
    for (const i of new Set(nodes[n].chains)) {
      if (out[i].a === n) outs.push({ h: i * 2, a: 0 });
      if (out[i].b === n) outs.push({ h: i * 2 + 1, a: 0 });
    }
    for (const o of outs) o.a = leave(o.h);
    outs.sort((p, q) => p.a - q.a);
    // Arriving by the twin of outs[i], keep the face on the left: take the next one round.
    outs.forEach((o, i) => (next[o.h ^ 1] = outs[(i + 1) % outs.length].h));
  });
  const done = new Uint8Array(next.length);
  const blocks: Block[] = [];
  const rims: Block[] = [];
  for (let h0 = 0; h0 < next.length; h0++) {
    if (done[h0] || next[h0] < 0) continue;
    await breathe();
    const outer: P2[] = [], edges: BlockEdge[] = [];
    for (let h = h0, k = 0; !done[h] && k < 400; h = next[h], k++) {
      done[h] = 1;
      const c = out[h >> 1], p = h & 1 ? [...c.pts].reverse() : c.pts;
      let s = 0;
      for (let i = 0; i + 1 < p.length; i++) {
        const l = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].z - p[i].z);
        outer.push(p[i]);
        edges.push(h & 1 ? { chain: h >> 1, s0: c.length - s, s1: c.length - s - l } : { chain: h >> 1, s0: s, s1: s + l });
        s += l;
      }
    }
    const A = area(outer);
    if (outer.length < 3) continue;
    const width = (i: number) => HALF[out[edges[i].chain].road];
    const base = { outer, edges, centre: centroid(outer), area: A };
    if (A <= 0 || A > 1.5e6) {
      const kerb = inset(outer, width, true);
      const walk = kerb && inset(kerb, () => 4.2, true); // up to the esplanade, 21 m from the water
      if (kerb && walk) rims.push({ ...base, kerb, round: kerb, walk, inner: [] });
      continue;
    }
    const kerb = inset(outer, width) ?? [];
    const round = kerb.length ? corners(dedupe(kerb, 0.5)) : [];
    const pave = PAVEMENT[Math.max(1, Math.min(...edges.map((e) => out[e.chain].road)))];
    const walk = (round.length > 2 && inset(round, () => pave)) || [];
    const inner = walk.length && area(walk) > 260 ? dedupe(walk, 0.5) : [];
    blocks.push({ ...base, kerb, round, walk, inner });
  }
  return { chains: out, nodes, blocks, rims, of, twins };
}

/** Cut the corners of a kerb line (4 m along each side), as kerbs are. */
export function corners(p: P2[]): P2[] {
  const o: P2[] = [];
  const n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const la = Math.hypot(a.x - b.x, a.z - b.z), lc = Math.hypot(c.x - b.x, c.z - b.z);
    const cos = ((a.x - b.x) * (c.x - b.x) + (a.z - b.z) * (c.z - b.z)) / (la * lc);
    const cut = Math.min(4, la * 0.3, lc * 0.3);
    if (cos < -0.86 || cut < 1) o.push(b);
    else {
      o.push({ x: b.x + ((a.x - b.x) / la) * cut, z: b.z + ((a.z - b.z) / la) * cut });
      o.push({ x: b.x + ((c.x - b.x) / lc) * cut, z: b.z + ((c.z - b.z) / lc) * cut });
    }
  }
  return isSimple(o) ? o : p;
}
