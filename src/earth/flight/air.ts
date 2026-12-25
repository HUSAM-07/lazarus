/**
 * The air, and what it does to the Lazarus. Pure functions: no state, no allocation.
 */
import { SHIP } from "../../config";

export const R_AIR = 287.053;

export interface Air {
  /** kg/m³ */
  density: number;
  /** K */
  temperature: number;
  /** m/s */
  sound: number;
}

/**
 * International Standard Atmosphere to 47 km (the game leaves at 32), then
 * thinning exponentially, so a very high test really is in vacuum.
 */
export function atmosphere(z: number, out: Air): Air {
  const h = (z * 6356766) / (6356766 + z); // geopotential height: what the ISA's layers are measured in
  let T: number, p: number;
  if (h < 11000) {
    T = 288.15 - 0.0065 * Math.max(-500, h);
    p = 101325 * Math.pow(T / 288.15, 5.25588);
  } else if (h < 20000) {
    T = 216.65;
    p = 22632.06 * Math.exp(-(h - 11000) / 6341.62);
  } else if (h < 32000) {
    T = 216.65 + 0.001 * (h - 20000);
    p = 5474.889 * Math.pow(T / 216.65, -34.1632);
  } else if (h < 47000) {
    T = 228.65 + 0.0028 * (h - 32000);
    p = 868.0187 * Math.pow(T / 228.65, -12.2011);
  } else {
    T = 270.65;
    p = 110.906 * Math.exp(-(h - 47000) / 7922);
  }
  out.temperature = T;
  out.density = p / (R_AIR * T);
  out.sound = Math.sqrt(1.4 * R_AIR * T);
  return out;
}

/**
 * The airframe: 120 t on 600 m² of lifting body and wing, so 1,960 Pa of wing
 * loading (a third of an airliner's). It stalls at
 * 52 m/s and its best glide is 10:1: real lifting bodies manage 3 to 6
 * (HL-20: 3.6 trimmed), but they have no wings to unfold.
 */
export const HULL = {
  mass: SHIP.mass,
  area: 600,
  span: 55,
  chord: 35,
  /** Angle where the flow starts to let go, and over how much more it is gone (rad). */
  stall: 0.31,
  stallWidth: 0.16,
  /** Peak force of the hull as a flat plate, broadside to the flow. */
  plate: 1.9,
  /** Side force per radian of slip. */
  side: 0.9,
  gearDrag: 0.03,
  /** Airbrake, fully out: 2 g at 200 m/s at sea level. */
  brakeDrag: 0.16,
} as const;

/** By Mach number: lift slope (per rad), zero-lift drag, induced factor (CDi = k·CL²), zero-lift angle (rad). */
const MACH = [0, 0.6, 0.85, 0.95, 1.05, 1.2, 1.5, 2, 3, 5, 8];
const SLOPE = [3.4, 3.6, 4.0, 4.1, 4.0, 3.6, 2.9, 2.2, 1.5, 1.0, 0.8];
/** The hump at Mach 1 is wave drag: low down, dry thrust stops at Mach 0.86; the afterburner only just gets over it there, and easily at 9 km. */
const DRAG0 = [0.024, 0.024, 0.027, 0.042, 0.075, 0.078, 0.068, 0.056, 0.046, 0.04, 0.038];
const INDUCED = [0.1, 0.1, 0.11, 0.15, 0.22, 0.28, 0.35, 0.45, 0.67, 1.0, 1.2];
/** Hypersonic, the elevons ride up to trim and unload the wing: she flies belly-forward, nose about 15° above her path. */
const ZERO = [-0.026, -0.026, -0.026, -0.026, -0.015, 0.02, 0.07, 0.13, 0.19, 0.22, 0.22];

function lookup(table: readonly number[], mach: number) {
  let i = 1;
  while (i < MACH.length - 1 && mach > MACH[i]) i++;
  const t = Math.max(0, Math.min(1, (mach - MACH[i - 1]) / (MACH[i] - MACH[i - 1])));
  return table[i - 1] + (table[i] - table[i - 1]) * t;
}

export interface AeroCoeffs {
  lift: number;
  drag: number;
  /** Per radian of slip, along the wings. */
  side: number;
  /** Lift slope and zero-lift angle in force right now: the flight computer inverts them. */
  slope: number;
  zero: number;
  /** 0 attached .. 1 fully stalled. */
  stalled: number;
}

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Coefficients at any attitude, tumbling included. Attached flow is the usual
 * straight line and drag parabola; past the stall it fades into a flat plate
 * (force square to the hull, ∝ sin α), which is why she mushes, not drops.
 * `height`: wing above the ground, in spans.
 */
export function aeroCoeffs(mach: number, alpha: number, beta: number, gear: number, brake: number, height: number, out: AeroCoeffs): AeroCoeffs {
  // Ground effect: the surface blocks the tip vortices (McCormick's image-vortex fit).
  const h16 = 16 * Math.max(0.02, height);
  const free = (h16 * h16) / (1 + h16 * h16);
  const slope = lookup(SLOPE, mach) * (1 + 0.12 * (1 - free));
  const zero = lookup(ZERO, mach);
  const cd0 = lookup(DRAG0, mach);
  // Supersonic flow doesn't stall: the belly shock just gets stronger.
  const edge = HULL.stall + 0.4 * smooth(0.9, 2.5, mach);
  const s = smooth(edge, edge + HULL.stallWidth, Math.abs(alpha));
  const sin = Math.sin(alpha), cos = Math.cos(alpha);
  const line = clamp(slope * (alpha - zero), -1.4, 1.4);
  out.lift = line * (1 - s) + HULL.plate * sin * cos * s;
  const attached = cd0 + lookup(INDUCED, mach) * free * line * line;
  const plate = cd0 + HULL.plate * sin * sin;
  out.drag = attached * (1 - s) + plate * s + gear * HULL.gearDrag + brake * HULL.brakeDrag * Math.max(0, cos) + 0.9 * Math.sin(beta) ** 2;
  out.side = -HULL.side;
  out.slope = slope;
  out.zero = zero;
  out.stalled = s;
  return out;
}

/**
 * Sutton–Graves stagnation heating (W/m²): 1.7415e-4·√(ρ/r)·v³, r = 0.06 m,
 * the radius of the leading edges. At 30 km and 1,700 m/s: 475 kW/m², which
 * a skin radiating at emissivity 0.85 balances at about 1,770 K: bright orange.
 */
export const heatFlux = (density: number, v: number) => 1.7415e-4 * Math.sqrt(density / 0.06) * v * v * v;
