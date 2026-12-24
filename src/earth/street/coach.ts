import { Shape, type V3 } from "./mesh";

/** What the shader paints on each surface. */
export const enum Skin {
  Paint = 0,
  Cabin = 1,
  Wheel = 2,
  Trim = 3,
  Cargo = 4,
  Bus = 5,
  RoofSign = 6,
  Rider = 7,
  Face = 8,
  Metal = 9,
  /** Painted like the body, without its marks. */
  Shell = 10,
  Glass = 11,
  // The rest only on the level next to the camera.
  /** Chrome on some cars, black on others. */
  Bright = 12,
  Seat = 13,
  Hair = 14,
  Lamp = 15,
  Plate = 16,
  /** From here on it turns with the wheel. */
  Tyre = 20,
  Rim = 21,
}

export type Line = readonly (readonly [number, number])[];
export const along = (l: Line, x: number) => {
  if (x <= l[0][0]) return l[0][1];
  for (let i = 1; i < l.length; i++) if (x <= l[i][0]) return l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * (x - l[i - 1][0])) / (l[i][0] - l[i - 1][0]);
  return l[l.length - 1][1];
};

/** An outline seen from above: corner radii front and back, and how far the front bulges forwards. */
export interface Outline {
  front: number;
  rear: number;
  hw: number;
  cf: number;
  cr: number;
  bow: number;
}
/** Half of it, from the middle of the front round the left side to the middle of the back. u: 0 front, 1 front corner, 2 back corner, 3 back. */
export function outline(p: Outline, sides: number, fine: boolean, dense = false): { x: number; z: number; u: number }[] {
  const o: { x: number; z: number; u: number }[] = [], n = dense ? 8 : fine ? 5 : 2, face = dense ? [0, 0.33, 0.67] : fine ? [0, 0.5] : [0];
  for (const f of face) o.push({ x: p.front - p.bow * f * f * 0.6, z: -(p.hw - p.cf) * f, u: f * 0.7 });
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    o.push({ x: p.front - p.bow * (0.6 + 0.4 * (i / n)) - p.cf * (1 - Math.cos(a)), z: -(p.hw - p.cf * (1 - Math.sin(a))), u: 0.85 + 0.25 * (i / n) });
  }
  const x0 = o[o.length - 1].x, x1 = p.rear + p.cr;
  for (let i = 1; i < sides; i++) o.push({ x: x0 + ((x1 - x0) * i) / sides, z: -p.hw, u: 1.1 + (0.8 * i) / sides });
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * (Math.PI / 2);
    o.push({ x: p.rear + p.cr * (1 - Math.sin(a)), z: -(p.hw - p.cr * (1 - Math.cos(a))), u: 1.9 + 0.2 * (i / n) });
  }
  for (const f of dense ? [0.67, 0.33, 0] : fine ? [0.5, 0] : [0]) o.push({ x: p.rear, z: -(p.hw - p.cr) * f, u: 3 - f * 0.7 });
  return o;
}
/** Close a half outline into a ring by its mirror image. */
export const ring = (h: readonly V3[]): V3[] => [...h, ...h.slice(1, -1).reverse().map((p): V3 => [p[0], p[1], -p[2]])];
/** A domed lid over a ring made of half outline `h`. */
export function lid(s: Shape, h: readonly V3[], crown: number) {
  const m = h.length - 1, o = s.size, tilt = 0.28;
  for (let i = 0; i <= m; i++) {
    const p = h[i], a = h[Math.max(0, i - 1)], b = h[Math.min(m, i + 1)], dx = b[0] - a[0], slope = Math.abs(dx) > 0.02 ? (b[1] - a[1]) / dx : 0, l = Math.hypot(slope, 1, tilt), q = Math.hypot(slope, 1), e = i === 0 || i === m ? 0 : crown;
    s.v(p, [-slope / l, 1 / l, -tilt / l], 0, 1);
    s.v([p[0], p[1] + e, 0], [-slope / q, 1 / q, 0], 0, 1);
    s.v([p[0], p[1], -p[2]], [-slope / l, 1 / l, tilt / l], 0, 1);
  }
  for (let i = 0; i < m; i++) {
    const a = o + i * 3, b = a + 3;
    s.idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
}
/** The lower body: rings from the sill to the shoulder, which follows `top` along the car. Levels: [height 0..1, set in by (m)]. */
export function hull(s: Shape, p: Outline, bottom: Line, top: Line, levels: Line, crown: number, sides: number, fine: boolean) {
  const half = outline(p, sides, fine), mid = (p.front + p.rear) / 2, len = (p.front - p.rear) / 2;
  const at = ([f, inset]: readonly [number, number]) => half.map((q): V3 => {
    const x = mid + (q.x - mid) * (1 - inset / len), y0 = along(bottom, x);
    return [x, y0 + (along(top, x) - y0) * f, q.z * (1 - inset / p.hw)];
  });
  s.skin(levels.map((l) => ring(at(l))), (j) => [0, levels[j][0]]);
  lid(s, at(levels[levels.length - 1]), crown);
}
/** The glasshouse: from its outline at the shoulder to the one round the roof. uv: round the car, up the glass. */
function cabin(s: Shape, base: Outline, roof: Outline, foot: Line, y: number, crown: number, sides: number, fine: boolean) {
  const a = outline(base, sides, fine), b = outline(roof, sides, fine), levels = fine ? [0, 0.3, 0.65, 0.93, 1.02] : [0, 1];
  const at = (f: number) => a.map((p, i): V3 => {
    // Curved glass: a little fuller than a straight line between the two.
    const q = b[i], k = f + 0.16 * f * (1 - f), y0 = along(foot, p.x) - 0.02;
    return [p.x + (q.x - p.x) * k, y0 + (y - y0) * Math.min(f, 1) + (f > 1 ? 0.03 : 0), (p.z + (q.z - p.z) * k) * (f > 1 ? 0.93 : 1)];
  });
  const m = a.length, u = (i: number) => a[i < m ? i : 2 * m - 2 - i].u;
  s.skin(levels.map((f) => ring(at(f))), (j, i) => [u(i), levels[j]]);
  lid(s, at(levels[levels.length - 1]), crown);
}
function wheels(s: Shape, xs: readonly number[], r: number, hw: number, w: number, fine: boolean) {
  s.as(Skin.Wheel);
  const n = fine ? 18 : 8;
  for (const x of xs) for (const side of [-1, 1]) {
    const o = s.size, z = side * (hw + 0.012), nz: V3 = [0, 0, side];
    s.v([x, r, z - side * 0.03], nz, 0, 0);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, c = Math.cos(a), e = Math.sin(a);
      s.v([x + c * r, r + e * r, z], nz, c, e);
      s.v([x + c * r, r + e * r, z], [c, e, 0], 1.2, 0);
      s.v([x + c * r, r + e * r, z - side * w], [c, e, 0], 1.2, 0);
    }
    for (let i = 0; i < n; i++) {
      const a = o + 1 + i * 3, b = a + 3;
      if (side > 0) s.idx.push(o, a, b, a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
      else s.idx.push(o, b, a, a + 1, b + 1, a + 2, b + 1, b + 2, a + 2);
    }
  }
}
/** A mirror, or anything else on both sides: x, y and |z| ranges. */
export function pair(s: Shape, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  s.box(x0, y0, z0, x1, y1, z1, "");
  s.box(x0, y0, -z1, x1, y1, -z0, "");
}

const BODY: Line = [[0, 0.1], [0.09, 0.03], [0.4, 0], [0.72, 0.012], [0.92, 0.05], [1, 0.13]], ROUGH: Line = [[0, 0.05], [0.5, 0], [1, 0.1]];
export const BLACK = [0.03, 0.03, 0.03] as const;

/** What a body is drawn from at every distance: the lower half from the sill to the shoulder, and the glasshouse on it. */
export interface Form {
  hull: Outline;
  bottom: Line;
  top: Line;
  base: Outline;
  roof: Outline;
  /** Height of the roof's edge, and how much hull and roof rise from edge to middle. */
  y: number;
  crown: readonly [number, number];
  axles: readonly [number, number];
  /** Wheel radius, half track, tyre width. */
  wheel: readonly [number, number, number];
}
export const SEDAN: Form = {
  hull: { front: 2.44, rear: -2.44, hw: 0.92, cf: 0.34, cr: 0.24, bow: 0.14 }, bottom: [[-2.44, 0.33], [-2, 0.2], [2, 0.18], [2.44, 0.24]],
  top: [[-2.44, 0.93], [-2.3, 1.01], [-1.75, 1.04], [-1.2, 0.98], [0.8, 0.945], [1.1, 0.95], [1.75, 0.86], [2.2, 0.76], [2.44, 0.6]],
  base: { front: 1.2, rear: -1.85, hw: 0.8, cf: 0.34, cr: 0.3, bow: 0.13 }, roof: { front: 0.3, rear: -1.05, hw: 0.6, cf: 0.2, cr: 0.2, bow: 0.07 },
  y: 1.4, crown: [0.035, 0.05], axles: [1.48, -1.36], wheel: [0.335, 0.905, 0.23],
};
export const SUV: Form = {
  hull: { front: 2.38, rear: -2.38, hw: 0.94, cf: 0.32, cr: 0.2, bow: 0.12 }, bottom: [[-2.38, 0.38], [-1.9, 0.25], [1.9, 0.23], [2.38, 0.32]],
  top: [[-2.38, 1.03], [-2.2, 1.06], [0.9, 1.03], [1.2, 1.04], [1.8, 0.97], [2.15, 0.88], [2.38, 0.68]],
  base: { front: 1.25, rear: -2.3, hw: 0.83, cf: 0.32, cr: 0.24, bow: 0.12 }, roof: { front: 0.42, rear: -1.95, hw: 0.67, cf: 0.2, cr: 0.18, bow: 0.06 },
  y: 1.66, crown: [0.04, 0.05], axles: [1.46, -1.29], wheel: [0.365, 0.925, 0.24],
};
export const VAN: Form = {
  hull: { front: 2.95, rear: -2.95, hw: 1.0, cf: 0.36, cr: 0.1, bow: 0.12 }, bottom: [[-2.95, 0.42], [-2.4, 0.3], [2.4, 0.28], [2.95, 0.34]],
  top: [[-2.95, 1.28], [1.9, 1.28], [2.2, 1.24], [2.65, 1.08], [2.95, 0.8]],
  base: { front: 2.3, rear: -2.93, hw: 0.94, cf: 0.3, cr: 0.1, bow: 0.12 }, roof: { front: 1.45, rear: -2.86, hw: 0.84, cf: 0.2, cr: 0.1, bow: 0.06 },
  y: 2.46, crown: [0.02, 0.06], axles: [1.95, -1.77], wheel: [0.365, 0.985, 0.24],
};
/** The cab only; its box is in `cargo`. */
export const CAB: Form = {
  hull: { front: 3.95, rear: 1.95, hw: 1.08, cf: 0.3, cr: 0.06, bow: 0.1 }, bottom: [[1.9, 0.5], [3.95, 0.42]],
  top: [[1.9, 1.5], [3.4, 1.5], [3.95, 1.3]],
  base: { front: 3.72, rear: 1.97, hw: 1.0, cf: 0.26, cr: 0.06, bow: 0.1 }, roof: { front: 3.2, rear: 2, hw: 0.9, cf: 0.2, cr: 0.06, bow: 0.05 },
  y: 2.42, crown: [0.02, 0.06], axles: [2.7, -1.9], wheel: [0.46, 1.07, 0.3],
};

function form(s: Shape, f: Form, fine: boolean, levels: Line, sides: readonly [number, number]) {
  hull(s.as(Skin.Paint), f.hull, f.bottom, f.top, fine ? levels : ROUGH, f.crown[0], sides[0], fine);
  cabin(s.as(Skin.Cabin), f.base, f.roof, f.top, f.y, f.crown[1], sides[1], fine);
  wheels(s, f.axles, f.wheel[0], f.wheel[1], f.wheel[2], fine);
}
function sedan(fine: boolean): Shape {
  const s = new Shape();
  form(s, SEDAN, fine, BODY, fine ? [12, 8] : [5, 4]);
  if (fine) mirrors(s, 0.7, 0.81, 0.8, 0.07);
  roofSign(s, 1.45, -0.15);
  return s;
}
function suv(fine: boolean): Shape {
  const s = new Shape();
  form(s, SUV, fine, BODY, fine ? [12, 8] : [5, 4]);
  if (fine) mirrors(s, 0.7, 0.95, 0.82, 0.07);
  roofSign(s, 1.71, -0.1);
  return s;
}
/** On a foot at the bottom of the front window: a rounded shell in the car's colour, its glass looking back. */
export function mirrors(s: Shape, x: number, y: number, z: number, r: number) {
  for (const d of [-1, 1]) {
    const c = y + r + 0.05, z0 = z + 0.09, z1 = z0 + r * 2.4;
    s.as(Skin.Trim, BLACK).bar([x, y - 0.04, d * z], [x, c - r * 0.4, d * (z0 + 0.03)], 0.026, 0.022, 5);
    s.as(Skin.Shell).skin([[-1, 0.03], [-0.99, 0.55], [-0.6, 0.95], [0.3, 1], [0.8, 0.8], [1, 0.45], [1.03, 0.03]].map(([h, k]) => Array.from({ length: 10 }, (_, i): V3 => {
      const a = (i / 10) * Math.PI * 2, e = Math.cos(a);
      return [x + (e > 0 ? e * 0.085 : e * 0.03) * k, c + h * r, d * (z0 + z1) / 2 - Math.sin(a) * ((z1 - z0) / 2) * (0.75 + 0.25 * k)];
    })));
    s.as(Skin.Glass).box(x - 0.036, c - r * 0.72, d > 0 ? z0 + 0.02 : -z1 + 0.02, x - 0.028, c + r * 0.72, d > 0 ? z1 - 0.02 : -z0 - 0.02, "XYyZz");
  }
}
/** The cab's roof light. */
export function roofSign(s: Shape, roof: number, x: number) {
  s.as(Skin.RoofSign);
  // Two long faces across the car carry the word.
  const a = x - 0.09, b = x + 0.09, y0 = roof - 0.03, y1 = roof + 0.17;
  s.quad([b, y0, 0.34], [b, y0, -0.34], [b - 0.03, y1, -0.3], [b - 0.03, y1, 0.3]);
  s.quad([a, y0, -0.34], [a, y0, 0.34], [a + 0.03, y1, 0.3], [a + 0.03, y1, -0.3]);
  s.quad([a, y0, 0.34], [b, y0, 0.34], [b - 0.03, y1, 0.3], [a + 0.03, y1, 0.3], [2, 0, 2, 0]);
  s.quad([b, y0, -0.34], [a, y0, -0.34], [a + 0.03, y1, -0.3], [b - 0.03, y1, -0.3], [2, 0, 2, 0]);
  s.quad([a + 0.03, y1, 0.3], [b - 0.03, y1, 0.3], [b - 0.03, y1, -0.3], [a + 0.03, y1, -0.3], [2, 0, 2, 0]);
}
function van(fine: boolean): Shape {
  const s = new Shape();
  form(s, VAN, fine, [[0, 0.1], [0.09, 0.03], [0.4, 0], [0.72, 0.012], [0.92, 0.05], [1, 0.07]], fine ? [12, 10] : [5, 5]);
  if (fine) mirrors(s, 1.8, 1.32, 0.88, 0.11);
  return s;
}
function truck(fine: boolean): Shape {
  const s = new Shape();
  form(s, CAB, fine, BODY, fine ? [5, 5] : [2, 2]);
  cargo(s, fine);
  if (fine) pair(s, 3.3, 1.5, 1.06, 3.42, 2.05, 1.32);
  return s;
}
export function cargo(s: Shape, fine: boolean) {
  s.as(Skin.Trim, BLACK).box(-3.8, 0.55, -0.5, 3, 0.98, 0.5, "Y");
  // The box: its sides carry a painted panel (uv 0..1 over it), then the roll-up door, front and roof.
  const [x0, x1, y0, y1, z] = [-3.95, 1.78, 0.98, 3.45, 1.2];
  s.as(Skin.Cargo);
  s.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
  s.quad([x1, y0, -z], [x0, y0, -z], [x0, y1, -z], [x1, y1, -z]);
  s.quad([x0, y0, -z], [x0, y0, z], [x0, y1, z], [x0, y1, -z], [2, 0, 3, 1]);
  s.quad([x1, y0, z], [x1, y0, -z], [x1, y1, -z], [x1, y1, z], [5, 5, 5, 5]);
  s.quad([x0, y1, z], [x1, y1, z], [x1, y1, -z], [x0, y1, -z], [5, 5, 5, 5]);
  if (fine) {
    s.as(Skin.Metal, [0.5, 0.5, 0.5]);
    for (const y of [y0, y1]) pair(s, x0 - 0.01, y - 0.05, z - 0.03, x1 + 0.01, y + 0.05, z + 0.03);
    s.as(Skin.Trim, BLACK).box(x0 - 0.12, 0.5, -1.1, x0, 0.62, 1.1, "");
  }
}
function bus(fine: boolean): Shape {
  const s = new Shape();
  hull(s.as(Skin.Bus), { front: 6.1, rear: -6.1, hw: 1.28, cf: 0.3, cr: 0.2, bow: 0.1 }, [[-6, 0.34], [6, 0.32]], [[-6.1, 3.0], [6.1, 3.0]], fine ? [[0, 0.05], [0.06, 0], [0.3, 0], [0.75, 0.02], [0.93, 0.07], [1, 0.2]] : [[0, 0.03], [0.4, 0], [1, 0.12]], 0.06, fine ? 10 : 4, fine);
  s.as(Skin.Trim, [0.55, 0.56, 0.58]).box(-5.2, 3.0, -0.75, -2.6, 3.26, 0.75);
  if (fine) pair(s.as(Skin.Trim, BLACK), 6.0, 1.7, 1.24, 6.14, 2.3, 1.52);
  wheels(s, [3.45, -2.75], 0.49, 1.27, 0.3, fine);
  return s;
}
/** A messenger with a square bag. */
function bike(fine: boolean): Shape {
  const s = new Shape(), r = 0.34, n = fine ? 6 : 4;
  s.as(Skin.Metal, [0.04, 0.04, 0.05]);
  const pedal: V3 = [0, 0.3, 0], seat: V3 = [-0.16, 0.92, 0], bar: V3 = [0.42, 0.98, 0], F: V3 = [0.525, r, 0], R: V3 = [-0.525, r, 0];
  for (const [a, b] of [[pedal, seat], [pedal, [0.4, 0.78, 0]], [seat, [0.38, 0.86, 0]], [R, pedal], [R, seat], [bar, F]] as [V3, V3][]) s.bar(a, b, 0.018, 0.018, 4);
  s.bar([0.44, 1.0, -0.27], [0.44, 1.0, 0.27], 0.015, 0.015, 4);
  wheels(s, [0.525, -0.525], r, 0.012, 0.03, fine);
  // The rider: hips on the saddle, hands on the bar.
  s.as(Skin.Rider, [1, 1, 1]).bar([-0.17, 0.95, 0], [0.13, 1.42, 0], 0.15, 0.17, n + 2, true);
  for (const d of [-1, 1]) {
    const knee: V3 = [0.24, d > 0 ? 0.82 : 0.62, d * 0.1], foot: V3 = [0.02, d > 0 ? 0.44 : 0.18, d * 0.12];
    s.as(Skin.Rider, [0.4, 0.4, 0.45]).bar([-0.14, 0.95, d * 0.08], knee, 0.085, 0.06, n);
    s.bar(knee, foot, 0.06, 0.04, n);
    s.as(Skin.Rider, [1, 1, 1]).bar([0.1, 1.38, d * 0.17], [0.27, 1.13, d * 0.23], 0.055, 0.045, n);
    s.bar([0.27, 1.13, d * 0.23], [0.45, 1.03, d * 0.23], 0.045, 0.035, n);
  }
  s.as(Skin.Face).lathe(0.24, 0, [[0.03, 1.44], [0.085, 1.5], [0.1, 1.58], [0.085, 1.66], [0.02, 1.7]], n + 2);
  s.as(Skin.Trim, BLACK).lathe(0.23, 0, [[0.115, 1.6], [0.115, 1.66], [0.07, 1.73], [0, 1.745]], n + 2);
  s.as(Skin.Trim, [0.02, 0.28, 0.26]).box(-0.46, 1.08, -0.22, -0.06, 1.52, 0.22, "");
  return s;
}

export const BUILD: readonly ((fine: boolean) => Shape)[] = [sedan, suv, van, truck, bus, bike];

/** Unit car: x ±1, y 0..1, z ±1: a body and a cabin, sized per vehicle. */
export function boxCar(): Shape {
  const s = new Shape();
  s.as(Skin.Paint).box(-1, 0.12, -1, 1, 0.62, 1);
  s.as(Skin.Cabin);
  s.quad([0.5, 0.6, 0.88], [0.5, 0.6, -0.88], [0.12, 1, -0.7], [0.12, 1, 0.7]);
  s.quad([-0.86, 0.6, -0.88], [-0.86, 0.6, 0.88], [-0.55, 1, 0.7], [-0.55, 1, -0.7]);
  s.quad([-0.86, 0.6, 0.88], [0.5, 0.6, 0.88], [0.12, 1, 0.7], [-0.55, 1, 0.7]);
  s.quad([0.5, 0.6, -0.88], [-0.86, 0.6, -0.88], [-0.55, 1, -0.7], [0.12, 1, -0.7]);
  s.as(Skin.Paint).quad([-0.55, 1, 0.7], [0.12, 1, 0.7], [0.12, 1, -0.7], [-0.55, 1, -0.7]);
  return s;
}

