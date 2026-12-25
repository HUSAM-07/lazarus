import { Vector3 } from "three";

/**
 * The place you come down to: New York. Everything about WHERE things are
 * lives here, as plain functions of (x, z), so terrain, city, landmarks,
 * airport, water, trees, the car and the flight computer all agree.
 *
 * World frame: metres, y up, +x east, +z south (so −z is north). Sea level is y = 0.
 *
 * Scale: the ground plan is half size (Manhattan 10.5 km long instead of 21.6,
 * 0.6 across), but buildings, streets, pavements and cars are true size. There are
 * simply fewer blocks. The skyline reads right and the airport is a 4-minute drive from Midtown.
 *
 *            N (−z)   the Highlands, to ~1,500 m, the Hudson running through them as a fjord
 *      New Jersey │ Hudson │ MANHATTAN │ East River │ Queens ─ Idlewild Field (7000, 2600)
 *                 Upper Bay, Liberty, the Narrows   │ Brooklyn
 *            S (+z)   open sea → you arrive from here
 *
 * Grid frame: (s, e) in metres along and across Manhattan's avenues. s: from the Battery
 * uptown (29° east of north), e: east of Fifth Avenue. `fromGrid` / `toGrid` convert.
 */
export const EARTH = {
  g: 9.81,
  seaLevel: 0,
  /** Entering: you appear this high, far out to sea, heading for the city. */
  entryAltitude: 30000,
  /** Climb through this and you are back in space. */
  exitAltitude: 32000,
  /** The detailed terrain square (centred on the origin) and the coarse one around it. */
  innerSize: 32768,
  outerSize: 262144,
  /** Art-scaled planet radius for the visible curve of the horizon (see EARTH_CURVE_GLSL). */
  curveRadius: 1.4e6,
  /** Direction TOWARDS the sun: low in the west, the last good hour of the day; about 45° off both avenues and streets. */
  sun: new Vector3(-0.906, 0.34, 0.243).normalize(),
  seed: 4207,
} as const;

export interface P2 {
  x: number;
  z: number;
}

/** Manhattan's grid: the Battery, and which way the avenues run. */
export const GRID = { x: -1400, z: 3200, sin: Math.sin((29 * Math.PI) / 180), cos: Math.cos((29 * Math.PI) / 180) } as const;
export const fromGrid = (s: number, e: number): P2 => ({ x: GRID.x + s * GRID.sin + e * GRID.cos, z: GRID.z - s * GRID.cos + e * GRID.sin });
export const toGrid = (x: number, z: number): { s: number; e: number } => {
  const dx = x - GRID.x, dz = z - GRID.z;
  return { s: dx * GRID.sin - dz * GRID.cos, e: dx * GRID.cos + dz * GRID.sin };
};
/** Rotation about +y (rad) that lines a box's x axis up with e (across town) and its z axis with −s (downtown). */
export const GRID_ANGLE = (-29 * Math.PI) / 180;

/** Centre lines of the avenues (e, m). Broadway is its own line. */
export const AVENUES: readonly { name: string; e: number }[] = [
  { name: "Eleventh Avenue", e: -960 }, { name: "Tenth Avenue", e: -800 }, { name: "Ninth Avenue", e: -640 }, { name: "Eighth Avenue", e: -480 },
  { name: "Seventh Avenue", e: -320 }, { name: "Sixth Avenue", e: -160 }, { name: "Fifth Avenue", e: 0 }, { name: "Madison Avenue", e: 85 },
  { name: "Park Avenue", e: 170 }, { name: "Lexington Avenue", e: 255 }, { name: "Third Avenue", e: 340 }, { name: "Second Avenue", e: 500 }, { name: "First Avenue", e: 660 },
];
/** Cross streets above Houston Street: s = HOUSTON + k·STREET_PITCH. Fewer than the real ones: `streetNumber` gives the sign. */
export const HOUSTON = 1550;
export const STREET_PITCH = 86;
/** The street number a sign would show at s (59th at 4302, 110th at 6280, about 220th at the tip). */
export const streetNumber = (s: number) => Math.round(s < 4302 ? ((s - HOUSTON) / 2752) * 59 : 59 + ((s - 4302) / 1978) * 51);
/** Broadway: down the whole island, cutting across the grid (Columbus Circle, Times, Herald, Madison and Union Squares, City Hall, Bowling Green). */
export const BROADWAY: readonly { s: number; e: number }[] = [
  { s: 10200, e: 20 }, { s: 8000, e: -180 }, { s: 6300, e: -640 }, { s: 5000, e: -640 }, { s: 4302, e: -480 }, { s: 3680, e: -318 }, { s: 3140, e: -160 },
  { s: 2720, e: 0 }, { s: 2582, e: 58 }, { s: 2200, e: 130 }, { s: 1550, e: 130 }, { s: 850, e: -40 }, { s: 120, e: -20 },
];
/** Central Park, 59th to 110th, Fifth to Eighth: the CENTRE LINES of the streets round it. */
export const PARK = { s0: 4302, s1: 6280, e0: -480, e1: 0 } as const;
/** The park itself, behind the pavements: its wall stands on this line, park inside, the city's paving outside. */
export const PARK_LAND = { s0: 4312.4, s1: 6265.6, e0: -465.6, e1: -14.4 } as const;

/** Idlewild Field, on the south shore of Queens: a 3 km runway (along x) by the water, the pad and buildings north of it. */
export const FIELD = {
  center: { x: 7000, z: 2600 },
  /** Half-size of the levelled ground. */
  half: { x: 1750, z: 420 },
  elevation: 8,
  runway: { x0: 5500, x1: 8500, z: 2820, width: 60 },
  pad: { x: 6900, z: 2440, radius: 46 },
} as const;

/**
 * The Lazarus hangar, 45 m west of the pad. Its big doors face the pad (east side, x = 6808), a car door faces the
 * road (west side, x = 6732). Your car stands inside, nose to the west.
 */
export const HANGAR = { x: 6770, z: 2440, hx: 38, hz: 45, height: 22 } as const;
export const CAR_BAY = { x: 6764, z: 2428 } as const;
/** From the hangar's car door to the airport gate, where the HIGHWAY starts. */
export const GATE_ROAD: readonly P2[] = [{ x: 6732, z: 2428 }, { x: 6480, z: 2428 }, { x: 6330, z: 2370 }, { x: 6190, z: 2170 }, { x: 6100, z: 2010 }];

/** Midtown: centre, and rough radii for "over the city" and "among the towers". */
export const CITY = { ...fromGrid(3400, -100), radius: 2600, core: 900 };

/** From the airport's gate (first point) to the foot of the Queensboro Bridge (last): six lanes, a viaduct ~7.5 m up through Queens (`deckAt` has its height). */
export const HIGHWAY: readonly P2[] = [{ x: 6100, z: 2010 }, { x: 5900, z: 1760 }, { x: 5300, z: 1500 }, { x: 4300, z: 950 }, { x: 3300, z: 520 }, { x: 2700, z: 340 }, fromGrid(4330, 1700)];

export interface Bridge {
  name: string;
  kind: "suspension" | "cantilever";
  /** Where its road meets the streets at each end. */
  a: P2;
  b: P2;
  /** Road surface over the water (m above the sea), and half the deck's width. */
  deck: number;
  half: number;
  /** Tower tops (m) and where they stand: fractions of the way from a to b. */
  tower: number;
  at: readonly [number, number];
  /** Ends of the level road deck, when the road grade breaks away from the towers. */
  crown?: readonly [number, number];
}
/** Road surfaces you can drive over: `bridgeDeck` gives their height. */
export const BRIDGES: readonly Bridge[] = [
  { name: "Queensboro Bridge", kind: "cantilever", a: fromGrid(4330, 530), b: fromGrid(4330, 1700), deck: 25, half: 11, tower: 84, at: [0.257, 0.628] },
  { name: "Brooklyn Bridge", kind: "suspension", a: fromGrid(900, 180), b: fromGrid(380, 1680), deck: 28, half: 11, tower: 84, at: [0.42, 0.64] },
  // The Manhattan-side caissons stand in the East River. FDR Drive runs beneath the level side span at 0.342.
  { name: "Manhattan Bridge", kind: "suspension", a: fromGrid(1250, 560), b: fromGrid(760, 1960), deck: 28, half: 14, tower: 98, at: [0.39, 0.63], crown: [0.34, 0.63] },
  { name: "Williamsburg Bridge", kind: "suspension", a: fromGrid(1650, 800), b: fromGrid(1700, 2260), deck: 28, half: 14, tower: 102, at: [0.36, 0.7] },
  { name: "George Washington Bridge", kind: "suspension", a: fromGrid(9000, -135), b: fromGrid(9000, -1750), deck: 48, half: 15, tower: 184, at: [0.191, 0.667] },
  { name: "Narrows Bridge", kind: "suspension", a: { x: -1500, z: 6790 }, b: { x: -4700, z: 7190 }, deck: 60, half: 15, tower: 211, at: [0.4, 0.62] },
];
/** Height of a bridge's road at `t` (0..1 from a to b); ga, gb: ground at its ends. A level crown and two even ramps, 8 % at most. */
export function bridgeDeck(b: Bridge, t: number, ga: number, gb: number): number {
  const len = Math.hypot(b.b.x - b.a.x, b.b.z - b.a.z), m = Math.min(t, 1 - t) * len, g = t < 0.5 ? ga : gb;
  // To the level crown, or further if the approach would be steeper than 8 %.
  const crown = b.crown ?? b.at;
  const shore = Math.max((t < 0.5 ? crown[0] : 1 - crown[1]) * len, ((b.deck - g) * 1.175) / 0.08);
  const u = Math.min(1, m / shore);
  return g + 0.12 + (b.deck - g) * u * u * (3 - 2 * u) * 0.35 + (b.deck - g) * u * 0.65;
}

export interface Landmark {
  id: string;
  /** Centre in the grid frame, half the lot (along s, across e), height to the tip (m). */
  s: number;
  e: number;
  hs: number;
  he: number;
  h: number;
}
/**
 * Buildings made by hand (`landmarks/`). The street plan leaves these lots empty: pavement only.
 * Midtown ones sit inside a block between two streets: s = HOUSTON + (k + ½)·STREET_PITCH.
 */
export const LANDMARKS: readonly Landmark[] = [
  { id: "empire-state", s: 3141, e: -72, hs: 30, he: 60, h: 443 },
  { id: "chrysler", s: 3485, e: 298, hs: 30, he: 29, h: 319 },
  { id: "grand-central", s: 3571, e: 170, hs: 34, he: 60, h: 40 },
  { id: "metlife", s: 3657, e: 170, hs: 30, he: 60, h: 246 },
  { id: "one-vanderbilt", s: 3571, e: 42, hs: 30, he: 29, h: 427 },
  { id: "rockefeller", s: 3829, e: -90, hs: 30, he: 58, h: 260 },
  { id: "park-432", s: 4173, e: 128, hs: 22, he: 22, h: 426 },
  { id: "steinway", s: 4173, e: -230, hs: 22, he: 16, h: 435 },
  { id: "central-park-tower", s: 4259, e: -400, hs: 27, he: 30, h: 472 },
  { id: "hudson-yards", s: 3055, e: -880, hs: 74, he: 64, h: 387 },
  { id: "garden", s: 3055, e: -400, hs: 32, he: 62, h: 46 },
  { id: "bank-tower", s: 3485, e: -205, hs: 30, he: 28, h: 366 },
  { id: "times-tower", s: 3399, e: -520, hs: 28, he: 26, h: 319 },
  { id: "times-square", s: 3672, e: -345, hs: 136, he: 62, h: 110 },
  { id: "citigroup", s: 4001, e: 298, hs: 28, he: 28, h: 279 },
  { id: "united-nations", s: 3571, e: 735, hs: 90, he: 42, h: 154 },
  { id: "flatiron", s: 2624, e: 26, hs: 30, he: 13, h: 87 },
  { id: "washington-arch", s: 1765, e: 0, hs: 62, he: 105, h: 23 },
  { id: "metropolitan-museum", s: 5290, e: -62, hs: 125, he: 48, h: 26 },
  { id: "guggenheim", s: 5635, e: 40, hs: 28, he: 26, h: 28 },
  { id: "world-trade", s: 690, e: -250, hs: 130, he: 105, h: 541 },
  { id: "woolworth", s: 905, e: -75, hs: 24, he: 24, h: 241 },
  { id: "spruce-8", s: 800, e: 130, hs: 26, he: 26, h: 265 },
  { id: "wall-40", s: 430, e: 60, hs: 22, he: 24, h: 283 },
  { id: "pine-70", s: 400, e: 150, hs: 22, he: 22, h: 290 },
];
/** Liberty stands here (the pedestal's centre), facing the sea to the south-east. */
export const LIBERTY = fromGrid(-1250, -1050);

// ---------------------------------------------------------------- the coast

const g = (s: number, e: number): [number, number] => {
  const p = fromGrid(s, e);
  return [p.x, p.z];
};
/** Rocks and islets: an ellipse as a polygon, turned with the grid. */
const isle = (s: number, e: number, rs: number, re: number, n = 14): [number, number][] =>
  Array.from({ length: n }, (_, i) => g(s + rs * Math.cos((i / n) * 2 * Math.PI), e + re * Math.sin((i / n) * 2 * Math.PI)));

/** Every piece of land, as closed outlines. Order of the points doesn't matter: `inland` works out which side is land. */
export const LAND: readonly (readonly [number, number])[][] = [
  // Manhattan: from the Battery up the Hudson side, down the Harlem and East River side.
  [g(0, -60), g(130, -220), g(350, -340), g(800, -470), g(1550, -760), g(2200, -1020), g(3200, -1060), g(4300, -1060), g(5750, -950), g(6300, -880), g(6900, -820), g(7500, -700),
    g(8000, -600), g(9200, -380), g(10100, -250), g(10480, -90), g(10500, 90), g(10100, 300), g(9200, 330), g(8000, 380), g(7500, 800), g(6900, 1130), g(6300, 950), g(5750, 830), g(4300, 800),
    g(3200, 830), g(2700, 920), g(2200, 1150), g(1800, 1290), g(1450, 1340), g(1200, 1210), g(800, 800), g(350, 420), g(60, 170)],
  // Long Island: Queens' river front, down Brooklyn's, round Coney Island, along the south shore, back along the Sound.
  [g(6300, 1480), g(5750, 1400), g(5200, 1330), g(4300, 1290), g(3700, 1290), g(3200, 1330), g(2200, 1640), g(1550, 1830), g(950, 1500), g(600, 1180), g(150, 900), g(-350, 1010), g(-900, 1000),
    [-1700, 5600], [-2700, 6900], [-1900, 7900], [1500, 7600], [3000, 6500], [4300, 5200], [4600, 4100], [5100, 3560], [8900, 3560], [9600, 4000], [12000, 4300], [30000, 4200], [60000, 2500], [95000, -4000],
    [60000, -9000], [30000, -6000], [14000, -3400], [9000, -2500], [6000, -1500]],
  // The mainland: Jersey's river front, the bay, the coast south, all the way round, the Sound, the Bronx, up the Hudson's east bank to its head and down the west one.
  [g(0, -950), [-3580, 3420], [-4100, 4300], [-4300, 5200], [-4700, 5600], [-5700, 5350], [-7900, 6200], [-9300, 8800], [-9000, 11500], [-7500, 12800], [-6000, 13800], [-4400, 14700], [-4900, 20000], [-9000, 30000],
    [-17000, 60000], [-30000, 90000], [-60000, 200000], [-200000, 200000], [-200000, -200000], [200000, -200000], [200000, -30000], [70000, -17000], [30000, -12000], [14000, -6500], [9500, -4800], [8000, -4200],
    [6500, -3000], [4500, -2500], g(6750, 1420), g(7000, 1290), g(7600, 950), g(8050, 540), g(9200, 490), g(10100, 460), g(10650, 300), g(10750, -50), g(11500, -150), g(13500, -200), g(16500, -300),
    [5600, -14000], [5950, -17000], [4700, -24000], [5200, -40000], [4000, -62000],
    [4700, -40000], [4200, -24000], [5350, -17000], [4900, -14000], g(16500, -1000), g(13500, -1250), g(11500, -1000), g(10500, -1000), g(9200, -1180), g(8000, -1400), g(7000, -1570), g(5750, -1730), g(4300, -1850),
    g(3200, -1850), g(2200, -1810), g(1550, -1560), g(800, -1300)],
  // Staten Island.
  [[-4600, 6150], [-3750, 6450], [-3500, 7150], [-4200, 8600], [-6000, 10500], [-8000, 11000], [-8300, 9000], [-7300, 6900], [-6000, 6050]],
  isle(-1250, -1050, 120, 85), // Liberty
  isle(-650, -1050, 95, 75), // Ellis
  isle(-550, 500, 330, 170), // Governors
  [g(3950, 1035), g(4100, 1005), g(5200, 1010), g(5330, 1050), g(5200, 1095), g(4100, 1085)], // Roosevelt
  [g(6050, 1130), g(6350, 1130), g(6600, 1215), g(6640, 1300), g(6350, 1330), g(6050, 1290)], // Wards and Randalls
];

interface Seg {
  ax: number;
  az: number;
  dx: number;
  dz: number;
  inv: number;
  /** Unit normal towards the land, and at each end the average with the neighbour's (decides the side when a corner is nearest). */
  nx: number;
  nz: number;
  pax: number;
  paz: number;
  pbx: number;
  pbz: number;
}
const COAST: Seg[] = LAND.flatMap((ring) => {
  const n = ring.length;
  let twice = 0;
  ring.forEach(([x, z], i) => (twice += x * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * z));
  const side = Math.sign(twice);
  const segs = ring.map(([x, z], i): Seg => {
    const [bx, bz] = ring[(i + 1) % n], dx = bx - x, dz = bz - z, l = Math.hypot(dx, dz);
    return { ax: x, az: z, dx, dz, inv: 1 / (l * l), nx: (-dz / l) * side, nz: (dx / l) * side, pax: 0, paz: 0, pbx: 0, pbz: 0 };
  });
  segs.forEach((s, i) => {
    const p = segs[(i + n - 1) % n], q = segs[(i + 1) % n];
    (s.pax = s.nx + p.nx), (s.paz = s.nz + p.nz), (s.pbx = s.nx + q.nx), (s.pbz = s.nz + q.nz);
  });
  return segs;
});
const segDist = (s: Seg, x: number, z: number) => {
  const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) * s.inv));
  return Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t);
};
/** Which stretches of coast can be nearest to anywhere in a square: filled in as squares are asked about. Fine near home, coarse beyond. */
const CELLS = [{ size: 256, reach: 20480 }, { size: 4096, reach: 1 << 18 }].map((c) => ({ ...c, n: (2 * c.reach) / c.size, lists: [] as (Seg[] | undefined)[] }));
function nearby(x: number, z: number): Seg[] {
  const c = Math.max(Math.abs(x), Math.abs(z)) < CELLS[0].reach ? CELLS[0] : CELLS[1];
  const i = Math.floor((x + c.reach) / c.size), j = Math.floor((z + c.reach) / c.size);
  if (i < 0 || j < 0 || i >= c.n || j >= c.n) return COAST;
  const k = j * c.n + i, had = c.lists[k];
  if (had) return had;
  const mx = (i + 0.5) * c.size - c.reach, mz = (j + 0.5) * c.size - c.reach, d = COAST.map((s) => segDist(s, mx, mz));
  const limit = Math.min(...d) + c.size * 1.4143;
  return (c.lists[k] = COAST.filter((_, q) => d[q] <= limit));
}
/** Signed distance to the outlines above: positive on land. */
function shore(x: number, z: number): number {
  let best = Infinity, sign = 1;
  for (const s of nearby(x, z)) {
    const px = x - s.ax, pz = z - s.az, u = (px * s.dx + pz * s.dz) * s.inv, t = u < 0 ? 0 : u > 1 ? 1 : u;
    const qx = px - s.dx * t, qz = pz - s.dz * t, d = qx * qx + qz * qz;
    if (d >= best) continue;
    best = d;
    sign = (t === 0 ? qx * s.pax + qz * s.paz : t === 1 ? qx * s.pbx + qz * s.pbz : qx * s.nx + qz * s.nz) >= 0 ? 1 : -1;
  }
  return Math.sqrt(best) * sign;
}

/** A mountain river's course as drawn: out of the Highlands into the Hudson. `w`: half-width; `y`: height the water stands at (m). */
const COURSE = [
  { x: -3500, z: -15600, w: 10, y: 300 },
  { x: -2900, z: -13500, w: 14, y: 178 },
  { x: -3600, z: -11700, w: 18, y: 104 },
  { x: -1800, z: -10200, w: 22, y: 52 },
  { x: 100, z: -9500, w: 26, y: 20 },
  { x: 1800, z: -8900, w: 32, y: 4 },
  { x: 2900, z: -8500, w: 40, y: 0 },
  { x: 3900, z: -8250, w: 60, y: 0 },
];

/** The river (centre line, half-width, water level), wandering in ~150 m bends. */
export const RIVER: readonly { x: number; z: number; w: number; y: number }[] = COURSE.flatMap((a, i) => {
  const b = COURSE[i + 1];
  if (!b) return [a];
  // The last two reaches, at the mouth, are left straight.
  if (i >= COURSE.length - 3) return [a];
  const o = COURSE[i - 1] ?? a, c = COURSE[i + 2] ?? b, n = 6;
  return Array.from({ length: n }, (_, k) => {
    const t = k / n, cr = (p: number, q: number, r: number, u: number) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - u) * t * t + (3 * q - p - 3 * r + u) * t * t * t);
    const len = Math.hypot(b.x - a.x, b.z - a.z), side = 150 * Math.sin(Math.PI * t) * Math.sin(t * Math.PI * 3 + i * 1.7);
    const lin = (p: number, q: number) => p + (q - p) * t;
    return { x: cr(o.x, a.x, b.x, c.x) - ((b.z - a.z) / len) * side, z: cr(o.z, a.z, b.z, c.z) + ((b.x - a.x) / len) * side, w: lin(a.w, b.w), y: lin(a.y, b.y) };
  });
});

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance to the river's centre line minus its half-width: negative in the water (m). */
export function riverDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const a = RIVER[i], b = RIVER[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - (a.w + (b.w - a.w) * t));
  }
  return best;
}

/** Built-up country round Manhattan: capsules (from, to, radius). Brooklyn and Queens, the way to the field, Jersey's river front, the Bronx. */
const TOWNS: readonly [number, number, number, number, number][] = [
  [-300, 5200, 2600, 500, 2300],
  [2600, 1000, 5200, 1500, 1100],
  [-3300, 2500, -1300, -2500, 1500],
  [3200, -3600, 4300, -6000, 1300],
];
/** Metres inside the built-up area (negative: out in the country). All of Manhattan is in. Ignores the water. */
export function cityEdge(x: number, z: number): number {
  let best = -Infinity;
  for (const [ax, az, bx, bz, r] of TOWNS) {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.max(best, r - Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  const { s, e } = toGrid(x, z);
  const along = Math.min(s + 600, 10650 - s), across = 1400 - Math.abs(e - 100) - Math.max(0, s - 7300) * 0.3;
  return Math.max(best, Math.min(along, across));
}

/**
 * How far inland (x, z) is, in metres: positive on land, negative at sea, zero on the shoreline.
 * True distance to the outlines in and near the city (quays are straight); out in the country the coast wanders.
 */
export function inland(x: number, z: number): number {
  const wild = smooth(300, 2600, -cityEdge(x, z)) * smooth(300, 1500, Math.max(Math.abs(x - FIELD.center.x) - FIELD.half.x, Math.abs(z - FIELD.center.z) - FIELD.half.z));
  if (wild === 0) return shore(x, z);
  const a = 130 * wild;
  return shore(
    x + a * (Math.sin(z / 730 + 0.6) + 0.5 * Math.sin(z / 270 + x / 410 + 1.9) + 0.22 * Math.sin(x / 97 - z / 121)),
    z + a * (Math.sin(x / 690 + 2.2) + 0.5 * Math.sin(x / 310 - z / 380 + 0.4) + 0.22 * Math.sin(x / 113 + z / 89)),
  );
}

/** 0 in the wild, 1 where the ground is graded for building (city and airport). */
export function graded(x: number, z: number): number {
  const c = smooth(-700, 0, cityEdge(x, z));
  const fx = Math.abs(x - FIELD.center.x) - FIELD.half.x;
  const fz = Math.abs(z - FIELD.center.z) - FIELD.half.z;
  return Math.max(c, 1 - smooth(0, 420, Math.max(fx, fz)));
}

/** The height graded ground sits at: a quay at the water, a gentle rise inland, Washington Heights up at the north end; dead flat at the field. */
export function gradedHeight(x: number, z: number): number {
  const fx = Math.abs(x - FIELD.center.x) - FIELD.half.x;
  const fz = Math.abs(z - FIELD.center.z) - FIELD.half.z;
  const f = 1 - smooth(0, 420, Math.max(fx, fz));
  const d = Math.max(0, inland(x, z)), { s, e } = toGrid(x, z);
  const heights = smooth(7000, 8700, s) * smooth(1300, 700, Math.abs(e)) * smooth(0, 260, d) * 34;
  const jersey = smooth(-1500, -2100, e) * smooth(2400, 4200, s) * smooth(60, 330, d) * 42;
  const town = 4 + 0.011 * Math.min(d, 900) + heights + jersey;
  return town + (FIELD.elevation - town) * f;
}

/** 0 on the plain → 1 in the Highlands: how mountainous it is (the terrain's own noise shapes the peaks). */
export function mountain(x: number, z: number): number {
  const north = -z - 7600 + 900 * Math.sin(x / 5200 + 0.4) - 0.06 * Math.max(0, x);
  return smooth(0, 8200, north) * (1 - graded(x, z));
}
