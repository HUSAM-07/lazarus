import { fromGrid, gradedHeight, LANDMARKS, PARK, PARK_LAND, toGrid } from "../layout";

/**
 * Central Park, from Olmsted and Vaux's plan at our half scale: the Pond, Sheep Meadow, the Mall, the Lake and the Ramble,
 * Turtle Pond and Belvedere's rock, the Great Lawn, the Reservoir, North Meadow, the North Woods and the Meer.
 * Everything is drawn in the grid frame (s uptown, e across) and baked twice, in the worker: heights on the ground's own
 * 8 m texels, and a 1 m map of what is on the surface, which the ground's material, the grass and the trees all read.
 */
type P = readonly [number, number];
/** `PARK` runs to the middle of the streets round it; everything here stays inside the kerb line. */
const { s0, s1, e0, e1 } = PARK_LAND;
/** Keeps a path or drive off the wall: only its ends, at the gates, go through. */
const within = (p: P[], m: number): P[] => p.map((q, i) => (i === 0 || i === p.length - 1 ? q : ([Math.max(s0 + m, Math.min(s1 - m, q[0])), Math.max(e0 + m, Math.min(e1 - m, q[1]))] as const)));
/** The surface map's texels: across, along. */
export const PARK_W = 512, PARK_H = 2048;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A curve through the points, a point every few metres. */
function curve(p: readonly P[], closed: boolean): P[] {
  const n = p.length, out: P[] = [], at = (i: number) => (closed ? p[(i + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), k = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 7));
    for (let q = 0; q < k; q++) {
      const t = q / k, f = (u: number, v: number, w: number, x: number) => 0.5 * (2 * v + (w - u) * t + (2 * u - 5 * v + 4 * w - x) * t * t + (3 * v - u - 3 * w + x) * t * t * t);
      out.push([f(a[0], b[0], c[0], d[0]), f(a[1], b[1], c[1], d[1])]);
    }
  }
  if (!closed) out.push(p[n - 1]);
  return out;
}

const WATERS: readonly { name: string; deep: number; line: P[] }[] = [
  { name: "The Pond", deep: 1.6, line: curve([[4322, -128], [4328, -66], [4346, -34], [4388, -28], [4422, -46], [4404, -74], [4368, -84], [4350, -128], [4334, -146]], true) },
  { name: "The Lake", deep: 2.2, line: curve([[4778, -392], [4790, -334], [4832, -290], [4830, -238], [4842, -190], [4886, -178], [4908, -212], [4884, -262], [4902, -298], [4952, -306], [5002, -342], [5046, -358], [5050, -394], [5000, -404], [4944, -396], [4900, -418], [4840, -424], [4792, -418]], true) },
  { name: "Conservatory Water", deep: 1.2, line: curve([[4868, -44], [4892, -28], [4924, -30], [4938, -46], [4918, -60], [4886, -61]], true) },
  { name: "Turtle Pond", deep: 1.4, line: curve([[5074, -276], [5088, -226], [5102, -190], [5090, -176], [5068, -200], [5060, -252]], true) },
  { name: "The Reservoir", deep: 4, line: curve([[5452, -372], [5462, -250], [5458, -140], [5510, -100], [5620, -92], [5722, -104], [5752, -200], [5748, -330], [5704, -402], [5600, -416], [5494, -412]], true) },
  { name: "The Pool", deep: 1.2, line: curve([[6000, -412], [6026, -400], [6044, -376], [6030, -362], [6004, -384]], true) },
  { name: "Harlem Meer", deep: 1.8, line: curve([[6148, -112], [6160, -54], [6192, -32], [6234, -36], [6246, -74], [6238, -132], [6216, -170], [6176, -158]], true) },
];
/** Mown and open: no trees. */
const LAWNS: readonly { line: P[]; diamonds?: readonly P[] }[] = [
  { line: curve([[4572, -404], [4574, -272], [4640, -256], [4704, -270], [4722, -330], [4712, -396], [4640, -416]], true) }, // Sheep Meadow
  { line: curve([[5116, -236], [5140, -172], [5200, -156], [5262, -170], [5290, -236], [5262, -304], [5200, -320], [5140, -302]], true), diamonds: [[5136, -200], [5136, -274], [5266, -200], [5266, -276]] }, // Great Lawn
  { line: curve([[4424, -392], [4426, -284], [4500, -268], [4536, -300], [4536, -392], [4480, -410]], true), diamonds: [[4440, -376], [4440, -296], [4522, -340]] }, // Heckscher ballfields
  { line: curve([[5786, -320], [5784, -170], [5860, -128], [5936, -160], [5950, -260], [5930, -342], [5850, -362]], true), diamonds: [[5800, -190], [5800, -300], [5926, -180], [5930, -300], [5866, -346]] }, // North Meadow
  { line: curve([[5058, -96], [5064, -38], [5110, -30], [5140, -60], [5128, -104], [5090, -114]], true) }, // Cedar Hill
  { line: curve([[6058, -352], [6066, -292], [6110, -284], [6134, -318], [6116, -362], [6082, -372]], true) }, // Great Hill
  { line: curve([[5806, -44], [5806, -14], [5900, -14], [5904, -48], [5850, -58]], true) }, // East Meadow
  { line: curve([[6024, -52], [6024, -16], [6106, -16], [6108, -52]], true) }, // Conservatory Garden
  { line: curve([[4590, -58], [4600, -16], [4690, -14], [4700, -52], [4640, -66]], true) }, // the Dene
];
/** Drives (asphalt, 9 m), the Mall (12 m of paving between elms), and footpaths (3.4 m). */
const DRIVES: readonly P[][] = [
  curve([[4344, -236], [4348, -360], [4400, -430], [4560, -446], [4724, -440], [4800, -452], [4900, -456], [5040, -440], [5170, -410], [5300, -424], [5420, -452], [5600, -456], [5760, -444], [5900, -414], [6010, -442], [6110, -408], [6186, -342], [6204, -262], [6140, -204], [6080, -180], [6010, -112], [5900, -88], [5780, -66], [5700, -58], [5560, -52], [5452, -76], [5404, -138], [5290, -142], [5170, -136], [5060, -132], [4970, -96], [4860, -90], [4760, -88], [4640, -92], [4540, -76], [4440, -92], [4372, -160]], true),
  curve([[4800, -452], [4776, -410], [4772, -330], [4802, -262], [4808, -160], [4860, -90]], false),
  curve([[6006, -441], [5972, -360], [5984, -240], [5964, -150], [6010, -112]], false),
  curve([[4302, -456], [4326, -446], [4348, -360]], false),
  curve([[4302, -170], [4344, -236]], false),
  curve([[4640, -92], [4636, -40], [4622, 0]], false),
];
const MALL: P[] = [[4566, -214], [4792, -214]];
/** Terraces and plazas: discs of paving (s, e, r). */
const PLAZAS: readonly (readonly [number, number, number])[] = [[4808, -214, 17], [4326, -450, 12], [4325, -28, 11], [4903, -74, 7], [5046, -244, 11], [4562, -214, 12], [6064, -34, 9], [5452, -250, 6], [4748, -432, 9]];
const PATHS: readonly P[][] = (
  [
    // The south end.
    [[4302, -26], [4325, -28], [4400, -22], [4460, -34], [4560, -40], [4636, -40]],
    [[4304, -90], [4312, -150], [4360, -190], [4430, -210], [4500, -190], [4562, -214]],
    [[4402, -96], [4430, -150], [4430, -210], [4412, -260], [4402, -330], [4396, -430]],
    [[4302, -330], [4380, -300], [4412, -260]],
    [[4430, -40], [4470, -80], [4500, -130], [4500, -190]],
    [[4480, -480], [4486, -440], [4552, -420], [4556, -330], [4560, -250], [4562, -214]],
    [[4556, -440], [4566, -420], [4650, -430], [4730, -414], [4734, -330], [4722, -262], [4700, -250], [4620, -244], [4562, -214]],
    [[4636, -40], [4700, -66], [4756, -120], [4792, -200]],
    [[4600, -92], [4610, -150], [4640, -196]], [[4720, -92], [4712, -150], [4690, -196]],
    [[4700, 0], [4706, -40], [4760, -60], [4840, -50], [4858, -68], [4903, -74], [4950, -64], [4990, -30], [5000, 0]],
    [[4860, -20], [4900, -14], [4950, -24], [4990, -30]], [[4858, -68], [4852, -36], [4860, -20], [4858, 0]],
    // Round the Lake, Strawberry Fields, the Ramble's tangle.
    [[4748, -480], [4748, -432], [4760, -400], [4766, -340], [4790, -310], [4808, -270], [4808, -214]],
    [[4808, -214], [4824, -176], [4860, -160], [4910, -164], [4928, -206], [4910, -250], [4926, -284], [4970, -290], [5030, -326], [5066, -350], [5072, -400], [5040, -424], [4980, -420], [4920, -436], [4840, -440], [4776, -430]],
    [[4808, -252], [4826, -266], [4893, -252], [4912, -250]], // over Bow Bridge
    [[4910, -164], [4960, -150], [5010, -170], [5046, -160], [5060, -132]], [[4928, -206], [4964, -200], [4990, -230], [5046, -244]],
    [[4910, -250], [4950, -240], [4976, -262], [5010, -270], [5046, -244]], [[4926, -284], [4960, -262], [4976, -262], [4990, -230], [4984, -190], [5010, -170]],
    [[4970, -290], [5000, -300], [5030, -290], [5052, -300], [5066, -350]], [[4964, -200], [4950, -176], [4960, -150], [4970, -96]],
    // Belvedere, the Great Lawn, the Met.
    [[5046, -244], [5036, -200], [5046, -160]], [[5052, -300], [5064, -290], [5110, -300], [5140, -322], [5200, -338], [5262, -322], [5300, -290], [5308, -236], [5300, -180], [5262, -152], [5200, -138]],
    [[5110, -300], [5106, -236], [5110, -180], [5140, -156], [5200, -138]], [[5110, -480], [5112, -440], [5120, -400], [5090, -370], [5066, -350]],
    [[5140, -322], [5150, -380], [5200, -420], [5240, -480]], [[5060, -132], [5110, -120], [5146, -70], [5146, -20], [5150, 0]], [[5000, 0], [5050, -20], [5110, -24], [5146, -20]],
    [[5308, -236], [5360, -240], [5410, -230], [5452, -250]], [[5300, -290], [5360, -330], [5400, -400], [5420, -480]],
    [[5400, -138], [5420, -190], [5410, -230]], [[5430, 0], [5436, -40], [5452, -76]],
    // The running track round the Reservoir.
    [[5440, -376], [5450, -250], [5444, -136], [5504, -88], [5620, -80], [5728, -92], [5764, -200], [5760, -334], [5712, -412], [5600, -428], [5488, -424], [5440, -376]],
    [[5600, -480], [5606, -444], [5600, -428]], [[5640, 0], [5640, -50], [5620, -80]], [[5764, -200], [5774, -140], [5770, -66]],
    // The meadows and the North Woods.
    [[5760, -334], [5770, -380], [5850, -384], [5940, -364], [5968, -300], [5984, -240]], [[5774, -140], [5850, -112], [5940, -140], [5966, -210], [5984, -240]],
    [[5770, 0], [5796, -30], [5800, -64]], [[5900, 0], [5914, -30], [5930, -80]], [[5914, -30], [5980, -40], [6014, -34], [6064, -34], [6120, -34], [6150, -30], [6180, -8], [6280, -27]],
    [[6020, -60], [6064, -62], [6116, -60]], [[6010, -112], [6050, -90], [6116, -60]],
    [[5850, -480], [5862, -430], [5850, -384]], [[6040, -480], [6050, -440], [6054, -390], [6100, -380], [6136, -330], [6110, -272], [6070, -270], [6046, -330], [6054, -390]],
    [[5984, -240], [6020, -260], [6070, -270], [6100, -230], [6140, -204]], [[6020, -260], [6040, -210], [6080, -180]], [[6000, -350], [6020, -340], [6050, -350], [6054, -390]],
    [[6280, -300], [6240, -290], [6204, -262]], [[6204, -262], [6230, -200], [6264, -150], [6274, -72], [6262, -20], [6280, -27]], [[6140, -204], [6162, -180], [6140, -130], [6138, -60], [6150, -30]],
    [[6280, -448], [6230, -440], [6186, -342]], [[4980, -480], [4984, -440], [4980, -420]],
  ] as P[][]
).map((p) => curve(within(p, 6), false));

/** Hills: (s, e, radius, height). Vista Rock, Summit Rock, Great Hill, Umpire Rock, the Ramble, Cedar Hill, the North Woods. */
const KNOLLS: readonly (readonly [number, number, number, number])[] = [[5046, -246, 62, 8.5], [5110, -446, 70, 7], [6090, -330, 95, 9], [4420, -414, 50, 5], [4970, -230, 80, 4.5], [4930, -250, 40, 2.5], [5096, -70, 60, 5], [6060, -220, 60, 6], [6150, -270, 60, 5], [4480, -150, 55, 4], [4760, -400, 34, 3], [5350, -390, 60, 4], [5960, -60, 50, 3.5], [4690, -120, 45, 2.5]];

/** Whalebacks of bedrock breaking through the turf: (s, e, half-length m). nature/rocks.ts sets them. */
export const OUTCROPS: readonly (readonly [number, number, number])[] = [
  [4414, -412, 15], [4426, -396, 11], [4402, -428, 8], [4466, -146, 13], [4486, -160, 9], [4350, -164, 9], [4376, -120, 7], [4444, -240, 8], [4520, -120, 9], [4560, -430, 7], [4752, -420, 9], [4744, -110, 9], [4680, -126, 10],
  [4920, -262, 9], [4944, -224, 11], [4966, -246, 8], [4990, -212, 9], [5004, -256, 12], [5030, -232, 15], [5040, -264, 14], [5052, -214, 11], [5022, -284, 9], [5108, -452, 15], [5120, -436, 9], [5130, -128, 7], [5078, -82, 8], [5100, -56, 7],
  [5346, -400, 11], [5366, -372, 8], [5388, -290, 7], [5350, -190, 7], [5780, -396, 9], [5960, -394, 8], [5958, -70, 9], [5990, -190, 9], [6030, -226, 12], [6056, -240, 9], [6076, -206, 12], [6096, -246, 9], [6126, -250, 10], [6150, -286, 13], [6172, -300, 9], [6052, -306, 9], [6034, -300, 7], [6230, -240, 8], [6246, -310, 9], [6210, -420, 8],
];

/** Signed distance (m) to a closed line in the grid frame: negative inside. */
function edge(line: readonly P[], s: number, e: number): number {
  let best = Infinity, inside = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [as, ae] = line[j], [bs, be] = line[i], ds = bs - as, de = be - ae;
    const t = Math.max(0, Math.min(1, ((s - as) * ds + (e - ae) * de) / (ds * ds + de * de))), x = s - as - ds * t, y = e - ae - de * t;
    best = Math.min(best, x * x + y * y);
    if (ae > e !== be > e && s < ((bs - as) * (e - ae)) / (be - ae) + as) inside = !inside;
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best);
}
interface Area { line: P[]; s0: number; s1: number; e0: number; e1: number }
const boxed = (line: P[]): Area => ({ line, s0: Math.min(...line.map((p) => p[0])), s1: Math.max(...line.map((p) => p[0])), e0: Math.min(...line.map((p) => p[1])), e1: Math.max(...line.map((p) => p[1])) });
/** The same, but `far` straight away outside its box grown by that much. */
const reach = (a: Area, s: number, e: number, far: number) => (s < a.s0 - far || s > a.s1 + far || e < a.e0 - far || e > a.e1 + far ? far : Math.min(far, edge(a.line, s, e)));
const graded = (s: number, e: number) => {
  const p = fromGrid(s, e);
  return gradedHeight(p.x, p.z);
};

export interface Lake extends Area {
  name: string;
  deep: number;
  /** Height the water stands at (m). */
  y: number;
}
/** The park's waters. Each stands a little under the lowest ground on its edge. */
export const LAKES: readonly Lake[] = WATERS.map((w) => ({ ...boxed(w.line), name: w.name, deep: w.deep, y: Math.min(...w.line.map(([s, e]) => graded(s, e))) - 0.75 }));
const lawns = LAWNS.map((l) => ({ ...boxed(l.line), diamonds: l.diamonds ?? [] }));
const met = LANDMARKS.find((l) => l.id === "metropolitan-museum")!;

/** Height of standing water in the park at a point, or −Infinity where there is none (the ground may still be above it at the edge). */
export function lakeLevel(x: number, z: number): number {
  const { s, e } = toGrid(x, z);
  if (s < s0 || s > s1 || e < e0 || e > e1) return -Infinity;
  for (const l of LAKES) if (s > l.s0 - 6 && s < l.s1 + 6 && e > l.e0 - 6 && e < l.e1 + 6 && edge(l.line, s, e) < 5) return l.y;
  return -Infinity;
}

const wave = (s: number, e: number) =>
  Math.sin(s / 41 + 1.3 * Math.sin(e / 57)) * Math.sin(e / 37 + 0.9 * Math.sin(s / 63 + 1)) + 0.45 * Math.sin(s / 19 + e / 26 + 2) * Math.sin(e / 17 - s / 38);

/** Ground height in the park (m). */
function height(s: number, e: number): number {
  const base = graded(s, e), rim = Math.min(s - s0, s1 - s, e - e0, e1 - e);
  const lot = Math.max(Math.abs(s - met.s) - met.hs, Math.abs(e - met.e) - met.he);
  let up = 1.7 * wave(s, e) + 0.4;
  for (const [ks, ke, r, h] of KNOLLS) up += h * Math.exp(-(((s - ks) / r) ** 2 + ((e - ke) / r) ** 2) * 1.6);
  // Bedrock lifts the turf under each outcrop, so whoever climbs one climbs the ground.
  for (const [os, oe, r] of OUTCROPS) if (Math.abs(s - os) < 2 * r && Math.abs(e - oe) < 2 * r) up += 0.26 * r * Math.exp(-(((s - os) / r) ** 2 + ((e - oe) / r) ** 2) * 1.5);
  for (const l of lawns) up *= 1 - 0.88 * smooth(16, -14, reach(l, s, e, 30));
  let h = base + up * smooth(4, 34, rim) * smooth(6, 40, lot);
  for (const l of LAKES) {
    const d = reach(l, s, e, 60);
    if (d >= 60) continue;
    // Banks: a step at the water, then up to the lawn; never below the water, or it would spill.
    const bank = l.y + (d < 0 ? Math.max(-l.deep, 0.42 * d) : Math.min(0.30 * d, 1.1 + 0.12 * d));
    h = d < 0 ? bank : Math.max(Math.min(h, bank), l.y + Math.min(0.30 * d, 0.7));
  }
  return base + (h - base) * smooth(0, 5, rim);
}

export interface ParkBake {
  /** Texel of the 8 m ground grid where the patch starts, its size, and (height, 0..1 how much of it) for each. */
  x0: number;
  z0: number;
  w: number;
  h: number;
  ground: Float32Array;
  /**
   * What lies on it, `PARK_W` × `PARK_H`, row 0 = the south end, column 0 = the west side:
   * metres to the edge of the paving (÷16 + ½: under ½ = on it) · what paving (0 footpath, ½ stone, 1 drive) ·
   * turf (1 mown, ½ rough, 0.22 woodland floor; under 0.1: ball field's clay, 0 the bed of a lake) · chance of a tree.
   */
  map: Uint8Array;
}

export function bakePark(cell: number, n: number): ParkBake {
  const P = PARK, box = [fromGrid(P.s0, P.e0), fromGrid(P.s0, P.e1), fromGrid(P.s1, P.e0), fromGrid(P.s1, P.e1)];
  const tex = (v: number) => Math.floor(v / cell + n / 2);
  const x0 = tex(Math.min(...box.map((p) => p.x))) - 1, x1 = tex(Math.max(...box.map((p) => p.x))) + 2, z0 = tex(Math.min(...box.map((p) => p.z))) - 1, z1 = tex(Math.max(...box.map((p) => p.z))) + 2;
  const w = x1 - x0, h = z1 - z0, ground = new Float32Array(w * h * 2);
  for (let j = 0, o = 0; j < h; j++)
    for (let i = 0; i < w; i++, o += 2) {
      const { s, e } = toGrid((x0 + i + 0.5 - n / 2) * cell, (z0 + j + 0.5 - n / 2) * cell);
      if (s < P.s0 || s > P.s1 || e < P.e0 || e > P.e1) continue;
      // Between the park's land and the middle of the street it is the street's: exactly as graded.
      ground[o] = s < s0 || s > s1 || e < e0 || e > e1 ? graded(s, e) : height(s, e);
      ground[o + 1] = 1;
    }

  const W = PARK_W, H = PARK_H, de = (e1 - e0) / W, ds = (s1 - s0) / H, dist = new Float32Array(W * H).fill(8), kind = new Uint8Array(W * H);
  const lay = (as: number, ae: number, bs: number, be: number, half: number, what: number) => {
    const r = half + 8, i0 = Math.max(0, Math.floor((Math.min(ae, be) - r - e0) / de)), i1 = Math.min(W - 1, Math.ceil((Math.max(ae, be) + r - e0) / de));
    const j0 = Math.max(0, Math.floor((Math.min(as, bs) - r - s0) / ds)), j1 = Math.min(H - 1, Math.ceil((Math.max(as, bs) + r - s0) / ds)), us = bs - as, ue = be - ae, inv = 1 / Math.max(us * us + ue * ue, 1e-6);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const s = s0 + (j + 0.5) * ds, e = e0 + (i + 0.5) * de, t = Math.max(0, Math.min(1, ((s - as) * us + (e - ae) * ue) * inv));
        const d = Math.hypot(s - as - us * t, e - ae - ue * t) - half, c = j * W + i;
        if (d < dist[c]) (dist[c] = d), (kind[c] = what);
      }
  };
  const line = (p: readonly P[], half: number, what: number) => p.forEach((b, i) => i && lay(p[i - 1][0], p[i - 1][1], b[0], b[1], half, what));
  for (const p of PATHS) line(p, 1.7, 0);
  for (const [s, e, r] of PLAZAS) lay(s, e, s, e, r, 128);
  line(MALL, 6, 128);
  for (const p of DRIVES) line(p, 4.6, 255);

  const map = new Uint8Array(W * H * 4);
  for (let j = 0, c = 0; j < H; j++) {
    const s = s0 + (j + 0.5) * ds, water = LAKES.filter((l) => s > l.s0 - 12 && s < l.s1 + 12), open = lawns.filter((l) => s > l.s0 - 20 && s < l.s1 + 20);
    for (let i = 0; i < W; i++, c++) {
      const e = e0 + (i + 0.5) * de, d = dist[c], rim = Math.min(s - s0, s1 - s, e - e0, e1 - e);
      const wet = water.reduce((m, l) => Math.min(m, reach(l, s, e, 12)), 12);
      let lawn = 20, clay = 9;
      for (const l of open) {
        lawn = Math.min(lawn, reach(l, s, e, 20));
        for (const [a, b] of l.diamonds) clay = Math.min(clay, Math.hypot(s - a, e - b) - 13);
      }
      const lot = Math.max(Math.abs(s - met.s) - met.hs, Math.abs(e - met.e) - met.he);
      // Woods: the Ramble, the North Woods, the Hallett sanctuary; elsewhere groves with glades between.
      const woods = Math.max(smooth(95, 50, Math.hypot((s - 4975) * 0.9, e + 235)), smooth(6010, 6040, s) * smooth(-150, -190, e) * smooth(-400, -360, e), smooth(60, 30, Math.hypot(s - 4390, e + 100)));
      const grove = smooth(-0.45, 0.5, Math.sin(s / 29 + 1.7 * Math.sin(e / 44)) * Math.sin(e / 23 + 1.2 * Math.sin(s / 51)) + 0.35 * Math.sin(s / 11 + e / 13));
      let trees = Math.max(0.78 * woods, 0.10 + 0.52 * grove);
      // Trees stand thick along the edges, against the streets, and in rows by the Mall.
      trees = Math.max(trees, 0.55 * smooth(26, 14, rim));
      const mall = s > 4566 && s < 4794 ? Math.abs(e + 214) : 99;
      if (mall < 24) trees = mall > 8 && mall < 21 ? 0.9 : 0;
      trees *= smooth(0, 9, lawn) * smooth(2.5, 5, wet) * smooth(1.6, 3, kind[c] === 255 ? d - 1.4 : d) * smooth(1.5, 4, rim) * smooth(3, 7, lot);
      let turf = lawn < 0 ? 1 : Math.max(0.5 * smooth(0.62, 0.34, trees), 0.95 * smooth(7, 0, lawn));
      if (mall < 24) turf = 0.8;
      if (clay < 0) turf = 0.04;
      else turf = Math.max(turf, 0.22);
      if (wet < 0.4) turf = 0;
      const o = c * 4;
      map[o] = 255 * Math.max(0, Math.min(1, 0.5 + (lot < 0 ? -8 : d) / 16));
      map[o + 1] = lot < 0 ? 128 : kind[c];
      map[o + 2] = 255 * turf;
      map[o + 3] = 255 * Math.max(0, Math.min(1, trees));
    }
  }
  return { x0, z0, w, h, ground, map };
}

/** Where paths and drives go through the park's wall: (side: 0 south, 1 north, 2 west, 3 east; metres along it; half-width). */
export function gates(): { side: number; at: number; half: number }[] {
  const out: { side: number; at: number; half: number }[] = [];
  const look = (p: P, half: number) => {
    if (p[0] < s0 + 3) out.push({ side: 0, at: p[1], half });
    else if (p[0] > s1 - 3) out.push({ side: 1, at: p[1], half });
    else if (p[1] < e0 + 3) out.push({ side: 2, at: p[0], half });
    else if (p[1] > e1 - 3) out.push({ side: 3, at: p[0], half });
  };
  for (const p of PATHS) look(p[0], 3), look(p[p.length - 1], 3);
  for (const p of DRIVES.slice(3)) look(p[0], 7), look(p[p.length - 1], 7);
  return out;
}
export const PARK_PATHS = PATHS;
