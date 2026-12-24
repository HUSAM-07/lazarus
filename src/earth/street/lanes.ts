import { AVENUES, BROADWAY, HOUSTON, STREET_PITCH, streetNumber, toGrid, type P2 } from "../layout";

/** Heights of the pavement and the road over the ground (m). */
export const WALK_Y = 0.17;
export const ROAD_Y = 0.05;

/** A raised road's end joins the nearest junction this close (m); if there is none it makes one, without lights. */
export const JOIN = 34;

/**
 * Which way each street runs and where its lanes are: shared by the traffic, the parked cars, the signs and the
 * paint on the road. Offsets are metres from the centre line, positive to the RIGHT of travel a → b (New York drives
 * on the right). Pure functions of the street's own geometry, so nobody has to store anything.
 */
export interface Lanes {
  /** 1: one-way a → b, −1: one-way b → a, 0: two-way. */
  way: -1 | 0 | 1;
  /** A plaza: people only. Broadway where it lies across an avenue, as at Times, Herald and Madison Squares. */
  closed: boolean;
  /** Centre of every running lane; `dir` 1 runs a → b. */
  lanes: readonly { at: number; dir: 1 | -1 }[];
  /** Broken white lines between lanes, as distances from the centre line (both sides). */
  dashes: readonly number[];
  /** Double yellow line down the middle. */
  middle: boolean;
  /** Centre of the parked cars' row on both sides (0: no parking), and the line that marks it off. */
  park: number;
  parkLine: number;
  /** Bicycle lane between the lanes and the parked cars on the left of a one-way avenue (its centre), or 0. */
  bike: number;
}
/** From a crossing's set-back (Chain.setA / setB): the zebra runs from +0.6 to +3.8, the stop line is at +5.6. */
export const ZEBRA = [0.6, 3.8] as const;
export const STOP_LINE = 5.6;

/** Real directions: 1 uptown, −1 downtown, 0 both. Same order as AVENUES. */
export const UPTOWN: readonly (-1 | 0 | 1)[] = [0, 1, -1, 1, -1, 1, -1, 1, 0, -1, 1, -1, 1];
/** The wide crosstown streets (14th, 23rd, 34th, 42nd…), two-way like the real ones: the nearest of ours to each number. */
const WIDE = new Set([14, 23, 34, 42, 57, 72, 86, 96, 110, 125, 145].map((n) => {
  let best = 0;
  const off = (k: number) => Math.abs(streetNumber(HOUSTON + k * STREET_PITCH) - n);
  for (let k = 1; k < 100; k++) if (off(k) < off(best)) best = k;
  return best;
}));
/** Is the k-th cross street above Houston one of them? */
export const isWide = (k: number) => WIDE.has(k);

/** Broadway's e at s (NaN off its ends). */
export function broadwayAt(s: number): number {
  for (let i = 0; i + 1 < BROADWAY.length; i++) {
    const a = BROADWAY[i], b = BROADWAY[i + 1];
    if (s <= a.s && s >= b.s) return a.e + ((b.e - a.e) * (s - a.s)) / (b.s - a.s);
  }
  return NaN;
}

export type StreetId = { kind: "avenue"; i: number } | { kind: "broadway" } | { kind: "street"; k: number } | null;
/** Which of Manhattan's streets runs from a to b, if it is one with a name. */
export function streetId(a: P2, b: P2): StreetId {
  const p = toGrid(a.x, a.z), q = toGrid(b.x, b.z), ds = q.s - p.s, de = q.e - p.e, l = Math.hypot(ds, de) || 1, s = (p.s + q.s) / 2, e = (p.e + q.e) / 2;
  if (e < -1150 || e > 1250 || s < 0 || s > 10500) return null;
  if (Math.abs(ds) / l > 0.65) {
    const i = AVENUES.findIndex((v) => Math.abs(v.e - e) < 12);
    if (s > HOUSTON - 60 && i >= 0 && Math.abs(ds) / l > 0.995) return { kind: "avenue", i };
    if (Math.abs(broadwayAt(s) - e) < 20) return { kind: "broadway" };
    return i >= 0 && s > HOUSTON - 60 ? { kind: "avenue", i } : null;
  }
  const k = Math.round((s - HOUSTON) / STREET_PITCH);
  return Math.abs(de) / l > 0.97 && k >= 0 && Math.abs(HOUSTON + k * STREET_PITCH - s) < 12 ? { kind: "street", k } : null;
}

/** Broadway is closed to cars for the blocks where it shares its ground with an avenue it crosses at a shallow angle. */
export function isPlaza(a: P2, b: P2): boolean {
  if (streetId(a, b)?.kind !== "broadway") return false;
  const p = toGrid(a.x, a.z), q = toGrid(b.x, b.z);
  // Below 26th Street nothing it meets runs alongside it.
  if (Math.max(p.s, q.s) < 2640) return false;
  return AVENUES.some((v) => (p.e - v.e) * (q.e - v.e) < 0 || Math.min(Math.abs(p.e - v.e), Math.abs(q.e - v.e)) < 13);
}

function way(a: P2, b: P2): -1 | 0 | 1 {
  const id = streetId(a, b);
  if (!id) return 0;
  const p = toGrid(a.x, a.z), q = toGrid(b.x, b.z), s = (p.s + q.s) / 2;
  const turn = (v: number, d: number) => (v === 0 ? 0 : v * d > 0 ? 1 : -1) as -1 | 0 | 1;
  // Uptown of the park everything on the West Side is two-way in life too; Fifth and Madison are not.
  if (id.kind === "avenue") return turn(s > 6320 && id.i < 6 ? 0 : UPTOWN[id.i], q.s - p.s);
  if (id.kind === "broadway") return turn(s < 4302 ? -1 : 0, q.s - p.s);
  return turn(isWide(id.k) ? 0 : id.k % 2 ? -1 : 1, q.e - p.e);
}

const avenue = [-6.6, -3.3, 0, 3.3, 6.6];
/** `road`: 0 avenue (22 m between kerbs), 1 street (14 m), 2 lane (9.2 m). a, b: the ends of the stretch. */
export function lanesOf(road: number, a: P2, b: P2): Lanes {
  const w = way(a, b);
  if (isPlaza(a, b)) return { way: 0, closed: true, lanes: [], dashes: [], middle: false, park: 0, parkLine: 0, bike: 0 };
  if (road === 0) {
    if (w) return { way: w, closed: false, lanes: avenue.slice(1).map((at) => ({ at: at * w, dir: w })), dashes: [1.65, 4.95], middle: false, park: 9.75, parkLine: 8.4, bike: -6.6 * w };
    return { way: 0, closed: false, lanes: [2.2, 5.6].flatMap((at) => [{ at, dir: 1 as const }, { at: -at, dir: -1 as const }]), dashes: [3.9], middle: true, park: 9.75, parkLine: 8.4, bike: 0 };
  }
  if (road === 1) {
    if (w) return { way: w, closed: false, lanes: [-1.9, 1.9].map((at) => ({ at, dir: w })), dashes: [0], middle: false, park: 5.85, parkLine: 4.7, bike: 0 };
    return { way: 0, closed: false, lanes: [{ at: 2.3, dir: 1 }, { at: -2.3, dir: -1 }], dashes: [], middle: true, park: 5.85, parkLine: 4.7, bike: 0 };
  }
  return { way: 0, closed: false, lanes: [{ at: 1.35, dir: 1 }, { at: -1.35, dir: -1 }], dashes: [], middle: false, park: 3.6, parkLine: 0, bike: 0 };
}
/** Expressways and big bridges (22 m, no parking): three lanes each way. */
export const HIGHWAY_LANES: readonly { at: number; dir: 1 | -1 }[] = [1.95, 5.35, 8.75].flatMap((at) => [{ at, dir: 1 as const }, { at: -at, dir: -1 as const }]);
