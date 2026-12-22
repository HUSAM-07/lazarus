import { Vector3 } from "three";

/**
 * The place you come down to: Port Halden, a coastal city under the Kestrel
 * Range. Everything about WHERE things are lives here, as plain functions of
 * (x, z), so terrain, city, water, trees and the flight computer all agree.
 *
 * Frame: metres, y up, +x east, +z south (so −z is north). Origin: the city's
 * waterfront square at sea level. Sea level is y = 0.
 *
 *        N (−z)   Kestrel Range, to 2,600 m, snow above ~1,700 m
 *                 foothills, farmland, the Halden river
 *   Halden Field ─ CITY (0,−700) ─ east shore
 *        S (+z)   bay, headland (SW), islands, open sea → you arrive from here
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
  /** Direction TOWARDS the sun: low in the west-south-west, the last good hour of the day. */
  sun: new Vector3(-0.8, 0.31, 0.5).normalize(),
  seed: 4207,
} as const;

/** Halden Field, the spaceport: a 3 km runway (along x) and a landing pad beside it. */
export const FIELD = {
  center: { x: -4700, z: -900 },
  /** Half-size of the levelled ground. */
  half: { x: 1750, z: 420 },
  elevation: 14,
  runway: { x0: -6200, x1: -3200, z: -1060, width: 60 },
  pad: { x: -4300, z: -720, radius: 46 },
} as const;

/** Downtown: centre, and the radius the street grid may fill (the city agent shapes it). */
export const CITY = { x: 500, z: -900, radius: 2600, core: 800 } as const;

/** The river's course as drawn: from the mountains to the bay. `w`: half-width; `y`: height the water stands at (m). */
const COURSE = [
  { x: 5200, z: -15500, w: 10, y: 300 },
  { x: 4300, z: -12800, w: 14, y: 178 },
  { x: 4900, z: -10200, w: 20, y: 104 },
  { x: 3500, z: -7600, w: 28, y: 52 },
  { x: 3900, z: -5200, w: 38, y: 22 },
  { x: 2700, z: -3300, w: 52, y: 6 },
  { x: 2300, z: -1500, w: 70, y: 0 },
  { x: 2500, z: 300, w: 110, y: 0 },
];

/** The river (centre line, half-width, water level), wandering in ~150 m bends above the city. */
export const RIVER: readonly { x: number; z: number; w: number; y: number }[] = COURSE.flatMap((a, i) => {
  const b = COURSE[i + 1];
  if (!b) return [a];
  // The last two reaches run through the city between built quays: left straight.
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
/** Smooth minimum / maximum (k: blend width, m). */
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
/** Approximate signed distance to an ellipse: negative inside (m). */
const ellipse = (x: number, z: number, cx: number, cz: number, rx: number, rz: number) => {
  const d = Math.hypot((x - cx) / rx, (z - cz) / rz);
  return (d - 1) * Math.min(rx, rz);
};

/**
 * How far inland (x, z) is, in metres: positive on land, negative at sea,
 * zero on the shoreline. Approximate (not a true distance), smooth, cheap.
 */
export function inland(x: number, z: number): number {
  const wiggle =
    420 * Math.sin(x / 2700 + 0.6) + 210 * Math.sin(x / 1130 + 1.9) + 70 * Math.sin(x / 430 + z / 610) + 34 * Math.sin(x / 170 - z / 230);
  let d = 900 + wiggle - z + 0.045 * Math.abs(x);
  // The bay east of downtown, where the river comes out.
  d = smin(d, ellipse(x, z, 3900, 1500, 2300, 1750), 500);
  // The headland to the south-west: shelters the harbour.
  d = smax(d, -ellipse(x, z, -5600, 2500, 1350, 2500), 420);
  // Downtown's peninsula.
  d = smax(d, -ellipse(x, z, 700, 500, 1250, 1050), 300);
  // Islands.
  d = smax(d, -ellipse(x, z, 2300, 7200, 900, 620), 160);
  d = smax(d, -ellipse(x, z, -1500, 8800, 620, 1150), 160);
  d = smax(d, -ellipse(x, z, 6900, 5200, 420, 300), 120);
  return d;
}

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

/** 0 in the wild, 1 where the ground is graded for building (city and spaceport). */
export function graded(x: number, z: number): number {
  const c = 1 - smooth(CITY.radius * 0.85, CITY.radius * 1.35, Math.hypot(x - CITY.x, (z - CITY.z) * 1.1));
  const fx = Math.abs(x - FIELD.center.x) - FIELD.half.x;
  const fz = Math.abs(z - FIELD.center.z) - FIELD.half.z;
  const f = 1 - smooth(0, 420, Math.max(fx, fz));
  return Math.max(c, f);
}

/** The height graded ground sits at: gently rising from the waterfront; dead flat at the field. */
export function gradedHeight(x: number, z: number): number {
  const fx = Math.abs(x - FIELD.center.x) - FIELD.half.x;
  const fz = Math.abs(z - FIELD.center.z) - FIELD.half.z;
  const f = 1 - smooth(0, 420, Math.max(fx, fz));
  const city = 5 + 0.011 * Math.max(0, inland(x, z)) + 6 * smooth(400, 2400, inland(x, z));
  return city + (FIELD.elevation - city) * f;
}

/** 0 on the plain → 1 in the high range: how mountainous it is (the terrain's own noise shapes the peaks). */
export function mountain(x: number, z: number): number {
  const north = -z - 3600 + 900 * Math.sin(x / 5200 + 0.4) + 0.05 * x;
  const east = x - 7600 + 700 * Math.sin(z / 3800);
  const range = Math.max(smooth(0, 7800, north), 0.62 * smooth(0, 5200, east) * smooth(-3000, 2500, inland(x, z)));
  return range * (1 - graded(x, z));
}
