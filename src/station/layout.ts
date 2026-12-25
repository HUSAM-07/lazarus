import { Vector3 } from "three";
import type { RackName } from "./atlas";

/**
 * Harbor's pressurised interior, at real ISS scale (the exterior is three
 * times the size; the interior is what a person needs). Station-local metres:
 * +Z toward the docking port, +X along the truss to starboard, +Y zenith.
 *
 *   Lazarus ║ IDA/PMA-2 ─ Harmony ─ Destiny ─ Unity ─ PMA-1 ─ Zarya ─ Zvezda ║ Progress
 *                        │ (Columbus ← → Kibo)   │ (Tranquility ← → Quest)
 *                                                └ Cupola under Tranquility
 *
 * Straight modules are described as a run of segments along their axis; each
 * segment says what fills each of its four walls (a rack, a hatch, a window).
 */

export type CellId = "pma2" | "nod2" | "col" | "jpm" | "lab" | "nod1" | "nod3" | "cup" | "airlk" | "pma1" | "fgb" | "sm";
/** Wall of a straight run: D deck, O overhead, L / R the −s / +s sides. */
export type WallKey = "D" | "O" | "L" | "R";
export type Fill = RackName | "panel" | "window" | { hatch: string };

export interface Seg {
  len: number;
  walls: Partial<Record<WallKey, Fill>>;
}

/** A straight run: axis, extent along it, cross-section centre and half sizes. */
export interface Run {
  axis: "x" | "z";
  a0: number;
  a1: number;
  /** Cross-section centre: (x, y) for a z run, (z, y) for an x run. */
  s0: number;
  t0: number;
  w: number;
  h: number;
  style: "usos" | "rs" | "tunnel";
  segs: Seg[];
  /** What closes each end: a hatch id (a passage or a closed door), or a plain bulkhead. */
  end0?: string;
  end1?: string;
}

export interface CellDef {
  id: CellId;
  name: string;
  /** ISS location code prefix (rack labels read e.g. LAB1S3). */
  code: string;
  /** Free volume (m³), for the atmosphere model. */
  volume: number;
  runs: Run[];
  /** Neighbours whose detail stays loaded while you're here (besides hatch neighbours). */
  see?: CellId[];
}

export interface HatchDef {
  id: string;
  /** The two volumes it joins (null: a closed port to something not modelled). */
  a: CellId;
  b: CellId | "ship" | null;
  label: string;
  /** Centre of the hatch opening, and the axis it faces along. */
  at: [number, number, number];
  axis: "x" | "y" | "z";
  /** +1: the door swings toward + axis (into that side's module). */
  swing: 1 | -1;
  /** Half size of the opening. */
  half: number;
  style: "us" | "rs";
  /** Can it be operated (closed ports to visiting vehicles can't). */
  closable: boolean;
  /** Passage box to the neighbour (open hatches only), station-local min/max. */
  passage?: [[number, number, number], [number, number, number]];
}

const S = (len: number, D?: Fill, O?: Fill, L?: Fill, R?: Fill): Seg => ({ len, walls: { D, O, L, R } });
const H = (hatch: string) => ({ hatch });

export const CELLS: CellDef[] = [
  {
    id: "pma2",
    name: "PMA-2 / IDA",
    code: "PMA2",
    volume: 9,
    runs: [{ axis: "z", a0: 20.65, a1: 22.86, s0: 0, t0: 0, w: 0.62, h: 0.62, style: "tunnel", segs: [S(2.35)], end1: "ida" }],
  },
  {
    id: "nod2",
    name: "Harmony",
    code: "NOD2",
    volume: 70,
    runs: [
      {
        axis: "z", a0: 13.45, a1: 19.55, s0: 0, t0: 0, w: 1.05, h: 1.05, style: "usos", end0: "lab-fwd", end1: "n2-fwd",
        segs: [
          S(1.175, "sys-a", "sys-b", "sys-c", "eps"),
          S(1.175, "stow-b", "stow-a", "stow-c", "stow-d"),
          S(1.4, H("n2-nadir"), H("n2-zenith"), H("n2-col"), H("n2-jpm")),
          S(1.175, "cq", "cq", "cq", "cq"),
          S(1.175, "stow-c", "sys-b", "stow-a", "express-a"),
        ],
      },
    ],
  },
  {
    id: "col",
    name: "Columbus",
    code: "COL",
    volume: 75,
    runs: [
      {
        axis: "x", a0: -9.4, a1: -2.95, s0: 16.5, t0: 0, w: 1.05, h: 1.05, style: "usos",
        segs: [
          S(1.29, "stow-a", "sys-a", "biolab", "fsl"),
          S(1.29, "stow-c", "stow-b", "express-b", "express-a"),
          S(1.29, "sys-b", "stow-d", "fsl", "biolab"),
          S(1.29, "stow-a", "sys-c", "express-c", "stow-b"),
          S(1.29, "stow-b", "eps", "stow-c", "express-b"),
        ],
      },
    ],
  },
  {
    id: "jpm",
    name: "Kibo",
    code: "JPM",
    volume: 150,
    runs: [
      {
        axis: "x", a0: 2.95, a1: 13.6, s0: 16.5, t0: 0, w: 1.05, h: 1.05, style: "usos", end1: "jem-airlock",
        segs: [
          S(1.52, "stow-b", "sys-a", "jem-a", "express-a"),
          S(1.52, "stow-a", "melfi", "express-b", "jem-b"),
          S(1.52, "sys-c", H("jpm-elm"), "jem-b", "express-c"),
          S(1.52, "stow-d", "stow-c", "msg", "jem-a"),
          S(1.52, "stow-a", "sys-b", "express-a", "stow-b"),
          S(1.52, "sys-a", "stow-a", "jem-a", "eps"),
          S(1.53, "stow-c", "sys-c", "stow-b", "express-b"),
        ],
      },
    ],
  },
  {
    id: "lab",
    name: "Destiny",
    code: "LAB",
    volume: 106,
    runs: [
      {
        axis: "z", a0: 4.15, a1: 11.55, s0: 0, t0: 0, w: 1.05, h: 1.05, style: "usos", end0: "lab-aft", end1: "lab-fwd",
        segs: [
          // From aft (Unity) to forward (Harmony). Bay numbers count from the forward end, as on the ISS.
          S(1.2333, "cdra", "sys-b", "stow-b", "express-b"),
          S(1.2333, "stow-a", "stow-d", "sys-c", "express-a"),
          S(1.2333, "sys-a", "eps", "melfi", "stow-c"),
          S(1.2333, "worf", "stow-b", "express-c", "sys-c"),
          S(1.2333, "stow-c", "sys-a", "msg", "express-b"),
          S(1.2335, "stow-a", "sys-b", "express-a", "sys-a"),
        ],
      },
    ],
  },
  {
    id: "nod1",
    name: "Unity",
    code: "NOD1",
    volume: 55,
    runs: [
      {
        axis: "z", a0: -2.25, a1: 2.25, s0: 0, t0: 0, w: 1.05, h: 1.05, style: "usos", end0: "n1-aft", end1: "lab-aft",
        segs: [
          S(1.55, "galley", "stow-c", "stow-a", "sys-a"),
          S(1.4, H("n1-nadir"), H("n1-zenith"), H("n1-n3"), H("n1-al")),
          S(1.55, "stow-a", "stow-b", "stow-c", "stow-d"),
        ],
      },
    ],
  },
  {
    id: "nod3",
    name: "Tranquility",
    code: "NOD3",
    volume: 75,
    see: ["cup"],
    runs: [
      {
        axis: "x", a0: -9.2, a1: -2.95, s0: 0, t0: 0, w: 1.05, h: 1.05, style: "usos", end0: "n3-port",
        segs: [
          S(1.2, "sys-a", "ogs", "wrs", "wrs"),
          S(1.2, "ared", "stow-a", "whc", "sys-b"),
          S(1.4, H("n3-cup"), "panel", H("n3-beam"), "panel"),
          S(1.2, "stow-b", "sys-c", "stow-c", "stow-d"),
          S(1.25, "stow-a", "sys-a", "eps", "stow-c"),
        ],
      },
    ],
  },
  {
    id: "cup",
    name: "Cupola",
    code: "CUP",
    volume: 10,
    see: ["nod3"],
    runs: [],
  },
  {
    id: "airlk",
    name: "Quest",
    code: "A/L",
    volume: 34,
    runs: [
      { axis: "x", a0: 2.95, a1: 6.3, s0: 0, t0: 0, w: 1.05, h: 1.05, style: "usos", end1: "al-cl", segs: [S(1.6, "stow-a", "sys-a", "emu", "emu"), S(1.75, "stow-c", "sys-c", "sys-b", "stow-b")] },
      { axis: "x", a0: 6.3, a1: 7.9, s0: 0, t0: 0, w: 0.7, h: 0.7, style: "tunnel", end1: "al-ev", segs: [S(1.6)] },
    ],
  },
  {
    id: "pma1",
    name: "PMA-1",
    code: "PMA1",
    volume: 7,
    runs: [{ axis: "z", a0: -4.6, a1: -3.0, s0: 0, t0: 0, w: 0.5, h: 0.5, style: "tunnel", segs: [S(1.6)] }],
  },
  {
    id: "fgb",
    name: "Zarya",
    code: "FGB",
    volume: 72,
    runs: [
      {
        axis: "z", a0: -17.2, a1: -5.4, s0: 0, t0: 0, w: 0.95, h: 0.95, style: "rs", end0: "sm-fwd", end1: "fgb-fwd",
        segs: [
          S(1.475, "rs-store", "rs-panel-a", "rs-store", "rs-panel-b"),
          S(1.475, H("fgb-nadir"), "rs-panel-b", "rs-store", "rs-store"),
          S(1.475, "rs-store", "rs-panel-a", "rs-panel-a", "rs-store"),
          S(1.475, "rs-store", "rs-panel-b", "rs-store", "rs-panel-b"),
          S(1.475, "rs-store", "rs-panel-a", "rs-panel-b", "rs-store"),
          S(1.475, "rs-store", "rs-panel-b", "rs-store", "rs-panel-a"),
          S(1.475, "rs-store", "rs-panel-a", "rs-panel-a", "rs-store"),
          S(1.475, "rs-store", "rs-panel-b", "rs-control", "rs-store"),
        ],
      },
    ],
  },
  {
    id: "sm",
    name: "Zvezda",
    code: "SM",
    volume: 89,
    runs: [
      // Aft transfer chamber, to the docked Progress.
      { axis: "z", a0: -31.8, a1: -30.4, s0: 0, t0: 0, w: 0.55, h: 0.55, style: "tunnel", end0: "sm-aft", segs: [S(1.4)] },
      // Large-diameter working compartment: cabins, the table, the toilet, the floor windows.
      {
        axis: "z", a0: -30.4, a1: -26, s0: 0, t0: -0.1, w: 1.35, h: 1.2, style: "rs",
        segs: [S(1.4, "window", "rs-panel-a", "rs-asu", "rs-store"), S(1.5, "rs-panel-b", "rs-panel-b", "rs-cabin", "rs-cabin"), S(1.5, "window", "rs-panel-a", "rs-panel-a", "rs-control")],
      },
      // Small-diameter working compartment: the main control post.
      {
        axis: "z", a0: -26, a1: -19.8, s0: 0, t0: 0, w: 1.0, h: 1.0, style: "rs",
        segs: [
          S(1.55, "rs-store", "rs-panel-b", "rs-panel-a", "rs-store"),
          S(1.55, "rs-panel-a", "rs-panel-a", "rs-control", "rs-panel-b"),
          S(1.55, "rs-store", "rs-panel-b", "rs-store", "rs-control"),
          S(1.55, "rs-store", "rs-panel-a", "rs-panel-b", "rs-store"),
        ],
      },
      // Transfer compartment (PrK): docking ports up and down.
      { axis: "z", a0: -19.8, a1: -18.0, s0: 0, t0: 0, w: 1.0, h: 1.0, style: "rs", end1: "sm-fwd", segs: [S(1.8, H("sm-nauka"), H("sm-poisk"), "rs-panel-b", "rs-panel-a")] },
    ],
  },
];

export const HATCHES: HatchDef[] = [
  { id: "ida", a: "pma2", b: "ship", label: "IDA · to the Lazarus", at: [0, 0, 23.0], axis: "z", swing: -1, half: 0.42, style: "us", closable: true },
  { id: "n2-fwd", a: "nod2", b: "pma2", label: "Harmony forward", at: [0, 0, 19.55], axis: "z", swing: -1, half: 0.55, style: "us", closable: true, passage: [[-0.55, -0.55, 18.95], [0.55, 0.55, 21.25]] },
  { id: "lab-fwd", a: "lab", b: "nod2", label: "Destiny forward", at: [0, 0, 11.55], axis: "z", swing: -1, half: 0.55, style: "us", closable: true, passage: [[-0.55, -0.55, 10.95], [0.55, 0.55, 14.05]] },
  { id: "lab-aft", a: "nod1", b: "lab", label: "Destiny aft", at: [0, 0, 4.15], axis: "z", swing: 1, half: 0.55, style: "us", closable: true, passage: [[-0.55, -0.55, 1.65], [0.55, 0.55, 4.75]] },
  { id: "n1-aft", a: "nod1", b: "pma1", label: "Unity aft", at: [0, 0, -2.25], axis: "z", swing: 1, half: 0.55, style: "us", closable: true, passage: [[-0.5, -0.5, -3.6], [0.5, 0.5, -1.65]] },
  { id: "fgb-fwd", a: "fgb", b: "pma1", label: "Zarya forward", at: [0, 0, -5.4], axis: "z", swing: -1, half: 0.45, style: "rs", closable: true, passage: [[-0.45, -0.45, -6.0], [0.45, 0.45, -4.0]] },
  { id: "sm-fwd", a: "sm", b: "fgb", label: "Zvezda forward", at: [0, 0, -18.0], axis: "z", swing: -1, half: 0.45, style: "rs", closable: true, passage: [[-0.45, -0.45, -18.6], [0.45, 0.45, -16.6]] },
  { id: "n1-n3", a: "nod1", b: "nod3", label: "Unity port", at: [-2.95, 0, 0], axis: "x", swing: -1, half: 0.55, style: "us", closable: true, passage: [[-3.55, -0.55, -0.55], [-0.45, 0.55, 0.55]] },
  { id: "n1-al", a: "nod1", b: "airlk", label: "Unity starboard", at: [2.95, 0, 0], axis: "x", swing: 1, half: 0.55, style: "us", closable: true, passage: [[0.45, -0.55, -0.55], [3.55, 0.55, 0.55]] },
  { id: "n2-col", a: "nod2", b: "col", label: "Harmony port", at: [-2.95, 0, 16.5], axis: "x", swing: -1, half: 0.55, style: "us", closable: true, passage: [[-3.55, -0.55, 15.95], [-0.45, 0.55, 17.05]] },
  { id: "n2-jpm", a: "nod2", b: "jpm", label: "Harmony starboard", at: [2.95, 0, 16.5], axis: "x", swing: 1, half: 0.55, style: "us", closable: true, passage: [[0.45, -0.55, 15.95], [3.55, 0.55, 17.05]] },
  { id: "n3-cup", a: "nod3", b: "cup", label: "Tranquility nadir", at: [-6.1, -1.05, 0], axis: "y", swing: -1, half: 0.55, style: "us", closable: true, passage: [[-6.65, -2.5, -0.55], [-5.55, -0.45, 0.55]] },
  { id: "al-cl", a: "airlk", b: "airlk", label: "Crew lock", at: [6.3, 0, 0], axis: "x", swing: 1, half: 0.45, style: "us", closable: false, passage: [[5.7, -0.45, -0.45], [6.9, 0.45, 0.45]] },
  // Closed ports: visiting vehicles and modules this interior doesn't model.
  { id: "n2-zenith", a: "nod2", b: null, label: "PMA-3 · Crew Dragon", at: [0, 1.05, 16.5], axis: "y", swing: 1, half: 0.55, style: "us", closable: false },
  { id: "n2-nadir", a: "nod2", b: null, label: "Cygnus · berthed", at: [0, -1.05, 16.5], axis: "y", swing: -1, half: 0.55, style: "us", closable: false },
  { id: "n1-zenith", a: "nod1", b: null, label: "Z1 truss", at: [0, 1.05, 0], axis: "y", swing: 1, half: 0.55, style: "us", closable: false },
  { id: "n1-nadir", a: "nod1", b: null, label: "Leonardo PMM", at: [0, -1.05, 0], axis: "y", swing: -1, half: 0.55, style: "us", closable: false },
  { id: "n3-beam", a: "nod3", b: null, label: "BEAM", at: [-6.1, 0, -1.05], axis: "z", swing: -1, half: 0.55, style: "us", closable: false },
  { id: "n3-port", a: "nod3", b: null, label: "Port CBM · empty", at: [-9.2, 0, 0], axis: "x", swing: -1, half: 0.55, style: "us", closable: false },
  { id: "jpm-elm", a: "jpm", b: null, label: "ELM-PS", at: [5.99, 1.05, 16.5], axis: "y", swing: 1, half: 0.55, style: "us", closable: false },
  { id: "jem-airlock", a: "jpm", b: null, label: "JEM airlock", at: [13.6, -0.36, 16.5], axis: "x", swing: 1, half: 0.38, style: "us", closable: false },
  { id: "al-ev", a: "airlk", b: null, label: "EV hatch · no EVA today", at: [7.9, 0, 0], axis: "x", swing: 1, half: 0.4, style: "us", closable: false },
  { id: "fgb-nadir", a: "fgb", b: null, label: "Rassvet MRM-1", at: [0, -0.95, -7.61], axis: "y", swing: -1, half: 0.42, style: "rs", closable: false },
  { id: "sm-poisk", a: "sm", b: null, label: "Poisk MRM-2", at: [0, 1.0, -18.9], axis: "y", swing: 1, half: 0.42, style: "rs", closable: false },
  { id: "sm-nauka", a: "sm", b: null, label: "Nauka MLM", at: [0, -1.0, -18.9], axis: "y", swing: -1, half: 0.42, style: "rs", closable: false },
  { id: "sm-aft", a: "sm", b: null, label: "Progress MS · docked", at: [0, 0, -31.8], axis: "z", swing: 1, half: 0.42, style: "rs", closable: false },
];

/** The Cupola: under Tranquility's nadir port. */
export const CUPOLA = { x: -6.1, z: 0, top: -1.9, bottom: -3.05, rTop: 0.85, rBottom: 1.38, window: 0.42 };

export const cellById = (id: CellId) => CELLS.find((c) => c.id === id)!;
export const hatchById = (id: string) => HATCHES.find((h) => h.id === id)!;

/** Map a run's local (u along, s across, t up) to station-local xyz. */
export function runPoint(r: Run, u: number, s: number, t: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  if (r.axis === "z") {
    out[0] = r.s0 + s;
    out[1] = r.t0 + t;
    out[2] = u;
  } else {
    out[0] = u;
    out[1] = r.t0 + t;
    out[2] = r.s0 + s;
  }
  return out;
}

/** Wall letter for labels: z runs have port/starboard sides, x runs aft/forward. */
export function wallLetter(r: Run, w: WallKey) {
  if (w === "D" || w === "O") return w;
  if (r.axis === "z") return w === "L" ? "P" : "S";
  return w === "L" ? "A" : "F";
}

// ------------------------------------------------------------- free space

export interface AirBox {
  min: Vector3;
  max: Vector3;
  cell: CellId;
  /** Passage through a hatch: only open while the hatch is. */
  hatch?: string;
  /** A cabin: open while neither of these doors is shut. */
  leaves?: readonly string[];
}

/** Every box of free air, cells, cabins and hatch passages (station-local). */
export function airBoxes(): AirBox[] {
  const out: AirBox[] = [];
  for (const c of CELLS)
    for (const r of c.runs) {
      const a = runPoint(r, r.a0, -r.w, -r.h), b = runPoint(r, r.a1, r.w, r.h);
      out.push({ min: new Vector3(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])), max: new Vector3(Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])), cell: c.id });
    }
  // Where two runs of a module meet end to end, a body needs a box across the joint: every box keeps it a radius from its ends.
  for (const c of CELLS)
    for (const r of c.runs)
      for (const q of c.runs) {
        if (q.axis !== r.axis || q.a0 !== r.a1) continue;
        const lo = (k: "s0" | "t0", w: "w" | "h") => Math.max(r[k] - r[w], q[k] - q[w]), hi = (k: "s0" | "t0", w: "w" | "h") => Math.min(r[k] + r[w], q[k] + q[w]);
        const at = (u: number, x: number, y: number) => (r.axis === "z" ? new Vector3(x, y, u) : new Vector3(u, y, x));
        out.push({ min: at(r.a1 - 0.6, lo("s0", "w"), lo("t0", "h")), max: at(r.a1 + 0.6, hi("s0", "w"), hi("t0", "h")), cell: c.id });
      }
  // (Far enough into the module that a body of 26 cm all round is in both at once on its way through.)
  // Harmony's two cabins in the side walls: through the doorway (scripts/station/kit/node.py, quarters) and up to the sleeping bag.
  for (const [side, s] of [["L", -1], ["R", 1]] as const) {
    const x = [0.4 * s, 1.5 * s].sort((a, b) => a - b);
    out.push({ min: new Vector3(x[0], -0.65, 14.9325), max: new Vector3(x[1], 0.45, 15.4925), cell: "nod2", leaves: [`nod2:cq${side}:doorL`, `nod2:cq${side}:doorR`] });
  }
  const cu = CUPOLA;
  // Two steps, because the walls slope in towards the round window at the bottom.
  for (const [half, y0, y1] of [[0.78, -2.35, -1.75], [0.5, -2.8, -1.75]])
    out.push({ min: new Vector3(cu.x - half, y0, cu.z - half), max: new Vector3(cu.x + half, y1, cu.z + half), cell: "cup" });
  for (const h of HATCHES)
    if (h.passage) out.push({ min: new Vector3(...h.passage[0]), max: new Vector3(...h.passage[1]), cell: h.a, hatch: h.id });
  return out;
}
