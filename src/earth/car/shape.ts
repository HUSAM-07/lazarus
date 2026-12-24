import { SPEC } from "./spec";
import { bow, outline, smax, smin, smooth, spline, type Field } from "./solid";

/**
 * The lines of the car. Each surface is a sheet drawn by a few curves along its length; sheets meet in blends whose
 * width is a design decision, as on a real body: soft over the wheels, tight along the tail. All of it is for the
 * half x ≥ 0; the other half is its mirror.
 *
 * Long bonnet, cabin set back, one unbroken line from the front wing over the door into a wide rear haunch, and a
 * roof that falls straight into a ducked tail.
 */

// ---------------------------------------------------------------- lower body
/** Half-width at the widest height, and that height. */
const wide = spline([[-2.35, 0.79], [-1.95, 0.9], [-1.4, 0.96], [-0.85, 0.922], [-0.1, 0.888], [0.5, 0.9], [1.1, 0.962], [1.5, 0.975], [1.95, 0.93], [2.35, 0.83]]);
const wideAt = spline([[-2.3, 0.52], [-1.36, 0.62], [0, 0.67], [1.36, 0.73], [2.3, 0.74]]);
/** How deep the doors are hollowed between the wheels. */
const hollow = spline([[-1.35, 0], [-0.95, 0.008], [-0.45, 0.05], [0.2, 0.066], [0.65, 0.046], [0.98, 0.008], [1.35, 0]]);
/** Centre line of bonnet, belt and rear deck. */
const deck = spline([[-2.4, 0.525], [-2.1, 0.602], [-1.7, 0.683], [-1.3, 0.748], [-0.85, 0.812], [-0.4, 0.856], [0.2, 0.882], [0.9, 0.905], [1.5, 0.925], [1.95, 0.915], [2.15, 0.917], [2.3, 0.936], [2.45, 0.965]]);
/** The wings: a ridge over each wheel, and how far out it runs. */
const ridge = spline([[-2.4, 0], [-2.05, 0.034], [-1.65, 0.098], [-1.3, 0.112], [-0.9, 0.072], [-0.4, 0.034], [0.2, 0.014], [0.75, 0.02], [1.2, 0.05], [1.55, 0.05], [2.0, 0.012], [2.4, 0]]);
const ridgeAt = spline([[-2.3, 0.62], [-1.4, 0.71], [-0.4, 0.76], [0.6, 0.8], [1.4, 0.81], [2.3, 0.74]]);

const side = (x: number, y: number, z: number) => {
  const v = y - wideAt(z), lo = (y - 0.41) / 0.15, sill = (y - 0.16) / 0.07;
  return x - (wide(z) - (v > 0 ? 0.62 : 0.2) * v * v - hollow(z) * Math.exp(-lo * lo) + 0.012 * Math.exp(-sill * sill));
};
const top = (x: number, y: number, z: number) => {
  const r = (x - ridgeAt(z)) / 0.235;
  return y - (deck(z) - 0.035 * x * x + ridge(z) * Math.exp(-r * r));
};
const noseLine = spline([[0.1, 0.035], [0.18, 0.02], [0.3, 0.055], [0.42, 0.03], [0.52, 0], [0.6, 0.022], [0.7, 0.095], [0.85, 0.25]]);
const nose = (x: number, y: number, z: number) => {
  const q = (x * x) / 0.81;
  return SPEC.nose + 0.13 * q + 0.33 * q * q * q + noseLine(y) - z;
};
const tailLine = spline([[0.12, 0.3], [0.3, 0.16], [0.42, 0.115], [0.58, 0.105], [0.72, 0.07], [0.82, 0.025], [0.93, 0.0], [1, -0.01]]);
const tail = (x: number, y: number, z: number) => {
  const q = (x * x) / 0.81;
  return z - (SPEC.tail - 0.09 * q - 0.3 * q * q * q - tailLine(y));
};
const FLOOR = 0.135;
export const body: Field = (x, y, z) => {
  x = Math.abs(x);
  let f = smax(side(x, y, z), top(x, y, z), 0.19 - 0.105 * smooth(-0.5, 1.1, z));
  f = smax(f, nose(x, y, z), 0.105);
  f = smax(f, tail(x, y, z), 0.045);
  return smax(f, FLOOR - y, 0.05);
};

// ---------------------------------------------------------------- cabin
/** Centre line: up the windscreen, over the roof, down the back in one stroke to the tail. */
const roof = spline([[-1.05, 0.69], [-0.8, 0.84], [-0.5, 1.012], [-0.2, 1.168], [0.05, 1.27], [0.3, 1.314], [0.6, 1.306], [0.95, 1.248], [1.35, 1.138], [1.75, 1.01], [2.02, 0.928], [2.2, 0.83], [2.4, 0.66]]);
/** Half-width of the glass at the belt. */
const belt = spline([[-1.1, 0.62], [-0.7, 0.75], [-0.3, 0.802], [0.2, 0.815], [0.7, 0.8], [1.2, 0.735], [1.7, 0.62], [2.2, 0.48]]);
/** The screens are bent round the cabin: seen from above their middles run ahead of their edges. */
const wrapped = (x: number, z: number) => z - 0.34 * x * x * (1 - smooth(-0.35, 0.35, z)) + 0.2 * x * x * smooth(0.5, 1.2, z);
export const cabinTop = (x: number, y: number, z: number) => y - (roof(wrapped(x, z)) - 0.085 * x * x);
export const cabinSide = (x: number, y: number, z: number) => {
  const v = y - 0.88;
  return x - (belt(z) - 0.4 * v - 0.52 * v * v);
};
export const cabin: Field = (x, y, z) => {
  x = Math.abs(x);
  return smax(cabinSide(x, y, z), cabinTop(x, y, z), 0.13);
};

// ---------------------------------------------------------------- outlines (side view: z, y; front and rear: x, y)
export const ARCH = { front: SPEC.radiusF + 0.036, rear: SPEC.radiusR + 0.036 } as const;
export const arches: Field = (x, y, z) => {
  if (Math.abs(x) < 0.5) return 1;
  return Math.min(Math.hypot(z - SPEC.front, y - SPEC.radiusF) - ARCH.front, Math.hypot(z - SPEC.rear, y - SPEC.radiusR) - ARCH.rear);
};
/** Side glass: one long arc over a nearly straight belt, sharp at both ends. In front it stays 5 cm clear of the wrapped windscreen: the pillar. */
const glassLine = outline([[-0.385, 0.912], ...bow([[-0.385, 0.912], [0.1, 0.922], [0.8, 0.945], [1.24, 1.0]]), [1.24, 1.0], ...bow([[1.24, 1.0], [1.0, 1.098], [0.66, 1.172], [0.36, 1.198], [0.15, 1.172], [0, 1.118], [-0.15, 1.036], [-0.385, 0.912]])], 0.004);
export const sideGlass: Field = (_x, y, z) => glassLine(z, y);
/** Windscreen and rear window: inside the pillars, between cowl and roof. */
export const windscreen: Field = (x, y, z) => {
  x = Math.abs(x);
  const w = wrapped(x, z);
  return smax(cabinSide(x, y, z) + 0.062, smax(w + 0.055, -0.93 - w, 0.05), 0.05);
};
export const rearGlass: Field = (x, y, z) => {
  x = Math.abs(x);
  const w = wrapped(x, z);
  return smax(cabinSide(x, y, z) + 0.085, smax(w - 1.66, 0.8 - w, 0.07), 0.09);
};
/** The door: its shut line in side view. */
const doorLine = outline([[-0.665, 0.92], [-0.71, 0.62], [-0.69, 0.252], [0.56, 0.252], [0.72, 0.5], [0.72, 0.8], [0.655, 0.95], [0.655, 1.4], [-0.665, 1.4]], 0.06);
export const door: Field = (x, y, z) => (Math.abs(x) < 0.45 ? 1 : doorLine(z, y));
/** Bonnet: seen from above, between the wings. */
const bonnetLine = outline([[0, -1.98], [0.4, -1.955], [0.555, -1.88], [0.6, -1.5], [0.665, -0.95], [0.67, -0.8], [0.45, -0.74], [0, -0.7], [-0.45, -0.74], [-0.67, -0.8], [-0.665, -0.95], [-0.6, -1.5], [-0.555, -1.88], [-0.4, -1.955]], 0.03);
export const bonnet: Field = (x, y, z) => (y < 0.5 ? 1 : bonnetLine(x, z));
/** Head lamp: a blade that runs back along the wing. */
const lampLine = outline([[-1, -0.012], ...bow([[-1, -0.012], [-0.4, -0.027], [0.3, -0.022], [1.05, 0.012]]), [1.05, 0.012], ...bow([[1.05, 0.012], [0.4, 0.024], [-0.3, 0.022], [-1, -0.004]])], 0.001);
/** Along the lamp (half a metre long, turning the corner), and up it. */
export const headlamp: Field = (x, y, z) => {
  x = Math.abs(x);
  if (z > -1.4 || x < 0.3) return 1;
  const along = (x - 0.665) * 0.72 + (z + 2.0) * 0.72, up = y - (0.607 + 0.16 * along);
  return lampLine(along / 0.25, up);
};
/** Mouth: wide and low, with a slot each side for the air round the wheels. */
const mouthLine = outline([[-0.57, 0.228], [0.57, 0.228], [0.64, 0.31], [0.585, 0.385], [0.3, 0.412], [-0.3, 0.412], [-0.585, 0.385], [-0.64, 0.31]], 0.03);
const slotLine = outline([[0.735, 0.255], [0.795, 0.27], [0.812, 0.46], [0.785, 0.5], [0.745, 0.42]], 0.014);
export const mouth: Field = (x, y, z) => (z > -1.7 ? 1 : Math.min(mouthLine(x, y), slotLine(Math.abs(x), y)));
/** Tail lamp: one thin line across the car and round its corners. */
export const tailLamp: Field = (x, y, z) => {
  const a = Math.abs(x);
  return z < 1.85 ? 1 : Math.max(Math.abs(y - (0.838 + 0.01 * a * a)) - (0.013 + 0.011 * smooth(0.4, 0.8, a)), 1.93 - z);
};
const diffLine = outline([[-0.9, 0.05], [0.9, 0.05], [0.86, 0.3], [0.6, 0.41], [-0.6, 0.41], [-0.86, 0.3]], 0.03);
export const diffuser: Field = (x, y, z) => (z < 1.7 ? 1 : diffLine(x, y));
const plateLine = outline([[-0.24, 0.53], [0.24, 0.53], [0.225, 0.68], [-0.225, 0.68]], 0.02);
export const plateWell: Field = (x, y, z) => (z < 1.7 ? 1 : plateLine(x, y));
/** Tail gate, seen from above and behind: from the rear window down to the lamp. */
export const gate: Field = (x, y, z) => (z < 1.2 ? 1 : Math.max(Math.abs(x) - (0.63 - 0.05 * smooth(1.4, 2.3, z)), 0.842 - y));
/** Nose and tail covers: from the wheel arch up to the bonnet, or the tail gate. */
export const bumperFront: Field = (x, y, z) => Math.max(z + 1.7 - 0.25 * (y - 0.6), -bonnet(x, y, z));
export const bumperRear: Field = (x, y, z) => Math.max(1.8 + 0.3 * (y - 0.6) - z, -gate(x, y, z));
/** Vent behind the front wheel, sill blade. */
const ventLine = outline([[-0.905, 0.5], [-0.875, 0.495], [-0.79, 0.655], [-0.815, 0.665], [-0.865, 0.63]], 0.008);
export const vent: Field = (x, y, z) => (Math.abs(x) < 0.5 ? 1 : ventLine(z, y));
export const sill: Field = (x, y, z) => (Math.abs(x) < 0.5 || Math.abs(z) > 1.2 ? 1 : y - (0.232 + 0.014 * z));
/** Middles of the three lenses: 3.5 cm straight behind the glass. The opening is a slit 4.5 cm high, so any deeper and its upper edge hides them. */
export const LAMP_CENTRES = [[0.62, 0.591, -2.079], [0.7, 0.609, -2.015], [0.775, 0.626, -1.925]] as const;

/** Seams that aren't panel edges: a flush handle in each door, the charging flap on the left haunch. */
const slot = (u: number, v: number, hu: number, hv: number) => Math.hypot(Math.max(Math.abs(u) - hu + hv, 0), v) - hv;
export const handle: Field = (x, y, z) => (Math.abs(x) < 0.6 ? 1 : slot(z - 0.5, y - 0.785 - 0.05 * (z - 0.5), 0.1, 0.0155));
export const flap: Field = (x, y, z) => (x > -0.6 ? 1 : slot(z - 1.86, (y - 0.75) * 0.9, 0.075, 0.045));

/** The outer skin as one: the roof runs down into the rear haunches through a fillet, but stands crisply on the cowl. */
export const seat = (z: number) => 0.012 + 0.17 * smooth(0.45, 1.35, z);
export const shell: Field = (x, y, z) => smin(body(x, y, z), Math.max(cabin(x, y, z), 0.77 - y), seat(z));
