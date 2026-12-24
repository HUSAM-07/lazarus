import { C, wheel } from "./props";
import { Mat, type RGB, type Smith, type V3 } from "./smith";

/** What drives about the field, each built round its own spot (`m.at` first), nose at +x. Good from 10 m. */
const LAMP: RGB = [2.2, 2.1, 1.8], TAIL: RGB = [1.6, 0.08, 0.04], BEACON: RGB = [5, 2, 0.15];

/** A parked car for the car parks. `tyres`: where its wheels go, nine tenths of its triangles and too small to see from afar. */
export function saloon(m: Smith, col: RGB, tall = 0, tyres = m) {
  const h = 1.42 + tall;
  const side = (y: number, z: number, xs: readonly number[]) => xs.map((x): V3 => [x, y, z]);
  // The body stays to 4 km, so that a full car park doesn't turn into an empty one; the cabin goes at 2.
  m.piece(() => m.hexa([...side(0.24, -0.88, [-2.25, 2.2]), ...side(0.24, 0.88, [2.2, -2.25])], [...side(0.82 + tall * 0.5, -0.86, [-2.2, 2.12]), ...side(0.82 + tall * 0.5, 0.86, [2.12, -2.2])], col, Mat.Gloss), 3.4, true);
  m.hexa([...side(0.82 + tall * 0.5, -0.8, [-1.75, 1.05]), ...side(0.82 + tall * 0.5, 0.8, [1.05, -1.75])], [...side(h, -0.62, [-1.15, 0.2]), ...side(h, 0.62, [0.2, -1.15])], C.dark, Mat.Pane, col, Mat.Gloss);
  for (const x of [-1.38, 1.38]) for (const z of [-0.82, 0.82]) tyres.lathe([x, 0.33, z - 0.1], 2, [[0, 0.02], [0, 0.33], [0.2, 0.33], [0.2, 0.02]], C.tyre, Mat.Rubber, 10);
}
/** Pushback tug: low, heavy. */
export function tug(m: Smith) {
  m.box(0, 0, 2.6, 1.25, 0.35, 1.15, C.white, Mat.Gloss, true);
  m.box(0, 0, 2.64, 1.28, 0.35, 0.55, C.yellow, Mat.Hazard);
  m.box(-1.3, 0, 0.7, 1.05, 1.15, 2.0, C.dark, Mat.Pane);
  m.box(-1.3, 0, 0.78, 1.12, 2.0, 2.1, C.white, Mat.Gloss);
  m.box(-1.3, 0, 0.12, 0.3, 2.1, 2.24, BEACON, Mat.Glow);
  for (const x of [-1.6, 1.5]) for (const z of [-1.1, 1.1]) wheel(m, x, 0.5, z, 0.5, 0.36, C.white);
  m.beam([2.6, 0.5, 0], [6.2, 0.6, 0], 0.14, 0.14, C.yellow, Mat.Paint);
}
export function pickup(m: Smith, col: RGB, beacon = true) {
  m.hexa([[-2.7, 0.4, -0.95], [2.6, 0.4, -0.95], [2.6, 0.4, 0.95], [-2.7, 0.4, 0.95]], [[-2.7, 1.05, -0.93], [2.5, 1.05, -0.93], [2.5, 1.05, 0.93], [-2.7, 1.05, 0.93]], col, Mat.Gloss);
  m.hexa([[-0.6, 1.05, -0.9], [1.35, 1.05, -0.9], [1.35, 1.05, 0.9], [-0.6, 1.05, 0.9]], [[-0.5, 1.78, -0.74], [0.6, 1.78, -0.74], [0.6, 1.78, 0.74], [-0.5, 1.78, 0.74]], C.dark, Mat.Pane, col, Mat.Gloss);
  m.box(-1.65, 0, 0.95, 0.78, 1.0, 1.06, C.dark, Mat.Rubber);
  for (const x of [-1.7, 1.65]) for (const z of [-0.85, 0.85]) wheel(m, x, 0.4, z, 0.4, 0.26);
  for (const z of [-0.7, 0.7]) m.box(2.56, z, 0.04, 0.16, 0.72, 0.9, LAMP, Mat.Glow), m.box(-2.71, z, 0.02, 0.1, 0.7, 0.95, TAIL, Mat.Glow);
  if (beacon) m.box(0.05, 0, 0.1, 0.45, 1.8, 1.92, BEACON, Mat.Glow);
  m.solid(0, 0, 2.7, 0.95, 0, 1.7);
}
/** Electric tractor with a string of baggage carts behind it. */
export function carts(m: Smith, n: number, seed: number) {
  m.box(0, 0, 1.4, 0.65, 0.3, 0.85, C.white, Mat.Gloss);
  m.box(-0.2, 0, 0.5, 0.6, 0.85, 1.0, C.dark, Mat.Rubber);
  for (const x of [-0.7, 0.55]) for (const z of [-0.55, 0.55]) m.beam([x, 0.85, z], [x, 1.85, z], 0.05, 0.05, C.dark, Mat.Paint);
  m.box(-0.08, 0, 0.75, 0.65, 1.85, 1.9, C.white, Mat.Paint);
  for (const x of [-0.95, 0.95]) for (const z of [-0.6, 0.6]) wheel(m, x, 0.28, z, 0.28, 0.18);
  const bags: RGB[] = [C.dark, C.navy, C.red, C.grey, C.olive, C.blue, C.wood];
  let r = seed;
  for (let i = 0; i < n; i++) {
    const x = -3.4 - i * 3.6;
    m.box(x, 0, 1.45, 0.75, 0.42, 0.52, C.steel, Mat.Steel);
    m.box(x, 0, 1.5, 0.8, 1.9, 1.95, C.blue, Mat.Paint);
    for (const e of [-1.42, 1.42]) m.box(x + e, 0, 0.03, 0.75, 0.52, 1.9, C.blue, Mat.Paint);
    for (const e of [-1, 1]) for (const z of [-0.6, 0.6]) wheel(m, x + e, 0.22, z, 0.22, 0.12);
    m.beam([x + 1.45, 0.4, 0], [x + 2.2, 0.4, 0], 0.07, 0.07, C.dark, Mat.Paint);
    for (let k = 0; k < 7; k++) {
      r = (r * 16807) % 2147483647;
      const w = 0.24 + (r % 20) / 100, y = k < 4 ? 0.52 : 0.95;
      m.box(x - 1.05 + (k % 4) * 0.7, (r % 3) * 0.15 - 0.15, w, 0.4, y, y + 0.36 + (r % 9) / 50, bags[r % 7], Mat.Paint);
    }
  }
  m.solid((-(n - 1) * 3.6 - 3.4) / 2, 0, (n * 3.6 + 2.4) / 2, 0.85, 0, 1.9);
}
/** Belt loader reaching up to a hold. */
export function loader(m: Smith) {
  m.box(0, 0, 2.6, 0.8, 0.35, 0.85, C.yellow, Mat.Gloss, true);
  m.beam([-3, 0.95, 0.2], [3.6, 2.7, 0.2], 1.0, 0.22, C.dark, Mat.Rubber);
  for (const z of [-0.34, 0.74]) m.beam([-3, 1.08, z], [3.6, 2.83, z], 0.07, 0.24, C.yellow, Mat.Paint);
  m.box(1.2, -0.62, 0.4, 0.3, 0.85, 1.35, C.dark, Mat.Rubber);
  for (const x of [-1.7, 1.7]) for (const z of [-0.75, 0.75]) wheel(m, x, 0.36, z, 0.36, 0.22);
}
/** Catering truck, its box up on scissors. */
export function catering(m: Smith, col: RGB) {
  m.box(0, 0, 4, 0.5, 0.6, 0.85, C.dark, Mat.Paint);
  m.box(-0.9, 0, 3, 1.2, 2.2, 4.4, C.white, Mat.Gloss);
  m.box(-0.9, 0, 3.02, 1.22, 2.2, 2.7, col, Mat.Gloss);
  for (const z of [-0.8, 0.8]) m.beam([-3.4, 0.85, z], [1.4, 2.2, z], 0.14, 0.14, C.steel, Mat.Paint), m.beam([1.4, 0.85, z], [-3.4, 2.2, z], 0.14, 0.14, C.steel, Mat.Paint);
  m.box(3.1, 0, 0.95, 1.1, 0.6, 1.6, C.white, Mat.Gloss);
  m.box(3, 0, 0.8, 1.0, 1.6, 2.35, C.dark, Mat.Pane, false, C.white, Mat.Gloss);
  for (const x of [-2.6, 2.9]) for (const z of [-1, 1]) wheel(m, x, 0.48, z, 0.48, 0.3);
  m.solid(0, 0, 4, 1.25, 0, 4.4);
}
export function bus(m: Smith, col: RGB) {
  m.box(0, 0, 6, 1.27, 0.35, 1.2, col, Mat.Gloss);
  m.box(0, 0, 5.98, 1.25, 1.2, 2.5, C.dark, Mat.Pane);
  m.box(0, 0, 6, 1.27, 2.5, 3.05, C.white, Mat.Gloss);
  for (let x = -5.9; x < 6; x += 1.68) for (const z of [-1.26, 1.26]) m.box(x, z, 0.06, 0.015, 1.2, 2.5, C.white, Mat.Gloss);
  for (const x of [-3.6, 3.7]) for (const z of [-1.1, 1.1]) wheel(m, x, 0.5, z, 0.5, 0.3);
  m.box(6.01, 0, 0.02, 0.8, 2.62, 2.9, [2.6, 1.3, 0.2], Mat.Glow);
  m.solid(0, 0, 6, 1.27, 0, 3.05);
}
/** Crash tender: lime yellow, eight wheels, a water cannon on the roof. */
export function tender(m: Smith) {
  const LIME: RGB = [0.5, 0.52, 0.02];
  m.box(-0.4, 0, 5.2, 1.5, 0.9, 3.2, LIME, Mat.Gloss, true);
  m.box(-0.4, 0, 5.22, 1.52, 1.5, 1.75, C.white, Mat.Gloss);
  m.hexa([[4.8, 0.9, -1.5], [6.1, 0.9, -1.4], [6.1, 0.9, 1.4], [4.8, 0.9, 1.5]], [[4.8, 3.2, -1.5], [5.6, 3.2, -1.35], [5.6, 3.2, 1.35], [4.8, 3.2, 1.5]], C.dark, Mat.Pane, LIME, Mat.Gloss);
  m.box(5.5, 0, 0.7, 1.5, 0.6, 1.5, LIME, Mat.Gloss);
  for (const x of [-4.2, -2.4, 2.2, 4]) for (const z of [-1.25, 1.25]) wheel(m, x, 0.7, z, 0.7, 0.5, C.white);
  m.drum(3.6, 0, 0.25, 0.2, 3.2, 3.6, C.red, Mat.Gloss, 10);
  m.beam([3.6, 3.7, 0], [5.6, 3.9, 0], 0.2, 0.2, C.red, Mat.Gloss);
  m.box(4.6, 0, 0.12, 1.1, 3.2, 3.38, [5, 0.2, 0.1], Mat.Glow);
}
/** Container dollies for freight: silver boxes with chamfered feet. */
export function dollies(m: Smith, n: number) {
  for (let i = 0; i < n; i++) {
    const x = i * 3.4;
    m.box(x, 0, 1.5, 0.95, 0.35, 0.5, C.dark, Mat.Steel);
    m.hexa([[x - 1.05, 0.52, -0.9], [x + 1.45, 0.52, -0.9], [x + 1.45, 0.52, 0.9], [x - 1.05, 0.52, 0.9]], [[x - 1.45, 2.1, -0.9], [x + 1.45, 2.1, -0.9], [x + 1.45, 2.1, 0.9], [x - 1.45, 2.1, 0.9]], [0.55, 0.56, 0.57], Mat.Steel);
    for (const e of [-1, 1]) for (const z of [-0.8, 0.8]) wheel(m, x + e, 0.2, z, 0.2, 0.1);
  }
  m.solid(((n - 1) * 3.4) / 2, 0, (n * 3.4) / 2, 0.95, 0, 2.1);
}
/** Airstairs on a truck, at a door `h` up; climbs towards +x. */
export function stairs(m: Smith, h: number) {
  m.box(-1.5, 0, 3.4, 0.9, 0.4, 0.8, C.white, Mat.Gloss);
  for (const z of [-0.85, 0.85]) {
    m.beam([-4.4, 0.7, z], [1.6, h, z], 0.08, 0.4, C.white, Mat.Paint);
    m.beam([-4.4, 1.7, z], [1.6, h + 1, z], 0.06, 0.06, C.steel, Mat.Paint);
    m.beam([1.6, h + 1, z], [2.8, h + 1, z], 0.06, 0.06, C.steel, Mat.Paint);
    for (const x of [-4, 1]) wheel(m, x, 0.4, z, 0.4, 0.24);
    m.beam([1.6, 0.6, z], [1.6, h, z], 0.12, 0.12, C.steel, Mat.Paint);
  }
  for (let i = 0; i < 18; i++) m.box(-4.4 + (6 * (i + 0.5)) / 18, 0, 0.18, 0.8, 0.7 + ((h - 0.7) * (i + 0.5)) / 18, 0.74 + ((h - 0.7) * (i + 0.5)) / 18, C.steel, Mat.Steel);
  m.box(2.2, 0, 0.62, 0.85, h - 0.08, h, C.steel, Mat.Steel);
  m.solid(-1.4, 0, 3, 0.9, 0, h * 0.6);
}
