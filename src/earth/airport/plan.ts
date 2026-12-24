import { FIELD, HANGAR, GATE_ROAD } from "../layout";

/** Idlewild Field: where everything stands (world metres; x east, z south). */
/** The level of all paving and floors: just proud of the terrain, which is flat here to ± 6 cm. */
export const Y = FIELD.elevation + 0.08;
export const RUNWAY = FIELD.runway;
export const PAD = FIELD.pad;
/** Taxiway A, 160 m north of the runway's centre line, and its links down to the runway. */
export const TAXI = { z: 2660, half: 12.5, x0: 5455, x1: 8545 } as const;
export const LINKS: readonly number[] = [5470, 6100, 6560, 7340, 7940, 8530];
/** The runway's holding position, from its centre line. */
export const HOLD = 90;

export interface Rect { x0: number; x1: number; z0: number; z1: number }
export const PAD_SLAB: Rect = { x0: 6809, x1: 6966, z0: 2374, z1: 2506 };
export const TERMINAL_APRON: Rect = { x0: 7080, x1: 7900, z0: 2348, z1: 2590 };
export const CARGO_APRON: Rect = { x0: 5660, x1: 6240, z0: 2404, z1: 2590 };

export const TERMINAL = { x0: 7170, x1: 7810, z0: 2302, z1: 2346, height: 17 } as const;
/** The flight centre of 1962, on the town side of the new hall. */
export const BIRD = { x: 7490, z: 2252 } as const;
export const TOWER = { x: 7062, z: 2246, height: 96 } as const;
export const HANGAR2 = { x: 6880, z: 2296, hx: 56, hz: 36 } as const;
export const FIRE = { x: 6470, z: 2545 } as const;
export const SHEDS: readonly Rect[] = [{ x0: 5680, x1: 5890, z0: 2346, z1: 2402 }, { x0: 5930, x1: 6130, z0: 2346, z1: 2402 }];
export const FUEL = { x: 8060, z: 2262 } as const;
export const RADAR = { x: 8280, z: 2262 } as const;
export const CAR_PARKS: readonly Rect[] = [{ x0: 7180, x1: 7404, z0: 2216, z1: 2286 }, { x0: 7576, x1: 7800, z0: 2216, z1: 2286 }];
/** Terminal Drive: from the gate road to the terminal's door. */
export const DRIVE_Z = 2200;
/** The lights you come in over: a pier into Jamaica Bay, in line with the pad. */
export const PIER = { x: PAD.x, z0: 3545, z1: 4180, top: 5.2 } as const;

export type Kind = "wide" | "narrow" | "freighter";
export interface Parked { kind: Kind; x: number; z: number; /** three.js angle about +y; the nose is local +x. */ angle: number; airline: number }
/** Stands along the terminal, west to east: a lead-in line each, some with a jet on. */
export const STANDS: readonly { x: number; kind: Kind; airline: number }[] = [
  { x: 7212, kind: "wide", airline: 0 }, { x: 7275, kind: "narrow", airline: 1 }, { x: 7323, kind: "narrow", airline: -1 }, { x: 7386, kind: "wide", airline: 2 },
  { x: 7594, kind: "wide", airline: 0 }, { x: 7657, kind: "narrow", airline: 2 }, { x: 7705, kind: "narrow", airline: 1 }, { x: 7768, kind: "wide", airline: -1 },
];
/** Nose-wheel stop line. */
export const STOP_Z = 2370;
export const JETS: readonly Parked[] = [
  ...STANDS.filter((s) => s.airline >= 0).map((s): Parked => ({ kind: s.kind, x: s.x, z: STOP_Z, angle: Math.PI / 2, airline: s.airline })),
  { kind: "freighter", x: 5790, z: 2420, angle: Math.PI / 2, airline: 3 },
  { kind: "freighter", x: 5900, z: 2420, angle: Math.PI / 2, airline: 3 },
  // Waiting its turn on the taxiway, well east of the pad.
  { kind: "wide", x: 8240, z: TAXI.z, angle: 0, airline: 1 },
];

// ---------------------------------------------------------------- the Lazarus hangar

/** Inside faces of its walls, and heights above the floor. The roof is an arch across z. */
export const ROOM = { x0: HANGAR.x - HANGAR.hx, x1: HANGAR.x + HANGAR.hx, z0: HANGAR.z - HANGAR.hz, z1: HANGAR.z + HANGAR.hz, z: HANGAR.z, eave: 13, crown: HANGAR.height } as const;
/** Top of the roof above the floor at z. */
export const arch = (z: number) => ROOM.eave + (ROOM.crown - ROOM.eave) * (1 - ((z - ROOM.z) / HANGAR.hz) ** 2);

/** A hole in a wall that light comes through: `u` runs along z (east and west walls) or x (north and south). `pass`: share of light let through. */
export interface Opening { wall: "e" | "w" | "n" | "s"; u0: number; u1: number; y0: number; y1: number; pass: number }
export const EAST_DOOR: Opening = { wall: "e", u0: ROOM.z - 30, u1: ROOM.z + 30, y0: 0, y1: 15, pass: 1 };
/** The car's door, on the line of GATE_ROAD. */
export const WEST_DOOR: Opening = { wall: "w", u0: 2424.2, u1: 2431.8, y0: 0, y1: 5.4, pass: 1 };
export const BAY_PITCH = 13, BAY_HALF = 4.7;
export const GABLE: readonly Opening[] = [-2, -1, 0, 1, 2].map((k): Opening => ({ wall: "w", u0: ROOM.z + k * BAY_PITCH - BAY_HALF, u1: ROOM.z + k * BAY_PITCH + BAY_HALF, y0: 9.6, y1: [18.2, 17.4, 14.6][Math.abs(k)], pass: 0.72 }));
export const TRUSSES: readonly number[] = Array.from({ length: 9 }, (_, i) => ROOM.x0 + 0.6 + (i * (2 * HANGAR.hx - 1.2)) / 8);
export const CLERESTORY: readonly Opening[] = (["n", "s"] as const).flatMap((wall) => TRUSSES.slice(0, 8).map((x, i): Opening => ({ wall, u0: x + 0.9, u1: TRUSSES[i + 1] - 0.9, y0: 8.8, y1: 11.6, pass: 0.7 })));
export const OPENINGS: readonly Opening[] = [EAST_DOOR, WEST_DOOR, ...GABLE, ...CLERESTORY];
/** High-bay lamps: a grid hung from the trusses. */
export const LAMPS = { x0: ROOM.x0 + 7.6, dx: 15.2, nx: 5, z0: ROOM.z0 + 7.5, dz: 15, nz: 6, y: 12.2, r: 0.42 } as const;
/** Mezzanine office in the north-west corner: floor height, extent, gallery edge; the stair climbs east to west along its front. */
export const MEZZ = { x0: ROOM.x0, x1: ROOM.x0 + 24, z0: ROOM.z0, office: ROOM.z0 + 7, z1: ROOM.z0 + 9.4, y: 4, stairX0: ROOM.x0 + 24, stairX1: ROOM.x0 + 31.4, stairZ0: ROOM.z0 + 7.2, stairZ1: ROOM.z0 + 9.2 } as const;

/**
 * The gate road's middle, every 12 m: the same curve through GATE_ROAD as the city's (geo.ts `curve`), which draws it from the
 * field's edge on. Inside the field the paving is ours, 7 m either side.
 */
export const GATE_HALF = 7;
export const GATE_LINE: readonly (readonly [number, number])[] = (() => {
  const P = GATE_ROAD, out: [number, number][] = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)], n = Math.max(1, Math.round(Math.hypot(c.x - b.x, c.z - b.z) / 12));
    for (let k = 0; k < n; k++) {
      const t = k / n, f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
      out.push([f(a.x, b.x, c.x, d.x), f(a.z, b.z, c.z, d.z)]);
    }
  }
  out.push([P[P.length - 1].x, P[P.length - 1].z]);
  return out;
})();
/** The part of it that is ours: from the yard behind the hangar to a little past the field's edge. */
export const GATE_PAVED = GATE_LINE.filter(([x, z]) => x < 6708 && z > FIELD.center.z - FIELD.half.z - 14);
