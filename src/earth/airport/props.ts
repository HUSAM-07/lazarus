import { Mat, type RGB, type Smith, type V3 } from "./smith";

/** Small things, each built round its own spot: call `m.at(x, y, z, angle)` first. Metres. */
export const C = {
  white: [0.68, 0.67, 0.63], steel: [0.46, 0.47, 0.48], dark: [0.035, 0.036, 0.04], tyre: [0.018, 0.018, 0.019], yellow: [0.62, 0.36, 0.03], orange: [0.62, 0.17, 0.02], red: [0.42, 0.03, 0.022], navy: [0.02, 0.035, 0.09],
  green: [0.05, 0.13, 0.07], grey: [0.22, 0.225, 0.23], pale: [0.48, 0.47, 0.44], wood: [0.36, 0.23, 0.12], blue: [0.03, 0.1, 0.24], concrete: [0.4, 0.385, 0.35], olive: [0.11, 0.115, 0.07],
} as const satisfies Record<string, RGB>;

export function wheel(m: Smith, x: number, y: number, z: number, r: number, w: number, hub: RGB = C.steel) {
  m.lathe([x, y, z - w / 2], 2, [[0, r * 0.62], [w * 0.12, r * 0.96], [w * 0.5, r], [w * 0.88, r * 0.96], [w, r * 0.62]], C.tyre, Mat.Rubber, 16);
  for (const s of [-1, 1]) m.disc([x, y, z + (s * w * 0.96) / 2], 2, r * 0.63, hub, Mat.Gloss, 12, s);
}
export function chest(m: Smith, col: RGB = C.red, w = 1.1, h = 1.15) {
  m.box(0, 0, w / 2, 0.28, 0.14, h, col, Mat.Gloss, true);
  for (let i = 0; i < 6; i++) {
    const y = 0.22 + (i * (h - 0.3)) / 6;
    m.box(0, 0.285, w / 2 - 0.03, 0.012, y, y + (h - 0.36) / 6, [col[0] * 0.85, col[1] * 0.85, col[2] * 0.85], Mat.Gloss);
    m.beam([-w / 2 + 0.08, y + (h - 0.42) / 6, 0.31], [w / 2 - 0.08, y + (h - 0.42) / 6, 0.31], 0.02, 0.02, C.steel);
  }
  m.box(0, 0, w / 2 + 0.01, 0.29, h, h + 0.03, C.dark, Mat.Rubber);
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-0.2, 0.2]) wheel(m, x, 0.07, z, 0.07, 0.05);
  // Things left on top.
  m.box(-0.2, 0, 0.16, 0.08, h + 0.03, h + 0.15, C.yellow, Mat.Gloss);
  m.beam([0.1, h + 0.05, 0.1], [0.4, h + 0.05, -0.08], 0.03, 0.02, C.steel);
}
export function bench(m: Smith, w = 2.6, back = true) {
  m.box(0, 0, w / 2, 0.38, 0.86, 0.93, C.wood, Mat.Wood);
  for (const x of [-w / 2 + 0.06, w / 2 - 0.06]) for (const z of [-0.32, 0.32]) m.box(x, z, 0.035, 0.035, 0, 0.86, C.blue, Mat.Paint);
  m.box(0, 0, w / 2 - 0.05, 0.34, 0.2, 0.24, C.steel, Mat.Steel);
  m.solid(0, 0, w / 2, 0.38, 0, 0.93);
  m.box(-w * 0.2, 0.02, 0.3, 0.2, 0.24, 0.52, C.grey, Mat.Paint);
  m.box(w * 0.3, 0, 0.22, 0.24, 0.24, 0.6, C.orange, Mat.Paint);
  // Vice, grinder, boxes, a lit lamp.
  m.box(w * 0.36, 0.26, 0.08, 0.12, 0.93, 1.1, C.blue, Mat.Paint);
  m.lathe([-w * 0.36, 1.08, -0.18], 2, [[0, 0.02], [0, 0.1], [0.05, 0.1], [0.05, 0.02]], C.grey, Mat.Steel, 12);
  m.box(-w * 0.1, -0.1, 0.2, 0.13, 0.93, 1.08, C.red, Mat.Gloss);
  m.beam([w * 0.12, 0.93, -0.28], [w * 0.12, 1.42, -0.28], 0.025, 0.025, C.dark, Mat.Paint);
  m.beam([w * 0.12, 1.42, -0.28], [w * 0.12, 1.36, 0.04], 0.025, 0.025, C.dark, Mat.Paint);
  m.lathe([w * 0.12, 1.24, 0.06], 1, [[0, 0.1], [0.12, 0.04]], C.green, Mat.Gloss, 10);
  m.disc([w * 0.12, 1.243, 0.06], 1, 0.085, [9, 6.2, 3.4], Mat.Glow, 10, -1);
  if (!back) return;
  m.box(0, -0.4, w / 2, 0.02, 1.0, 1.95, [0.34, 0.31, 0.26], Mat.Wood);
  for (let i = 0; i < 11; i++) {
    const x = -w / 2 + 0.16 + (i * (w - 0.32)) / 10, l = 0.16 + ((i * 7) % 5) * 0.05;
    m.beam([x, 1.8, -0.36], [x, 1.8 - l, -0.36], 0.035, 0.02, i % 3 ? C.steel : C.red, Mat.Steel);
  }
}
export function crate(m: Smith, hx: number, hz: number, h: number, y = 0, col: RGB = C.wood) {
  m.box(0, 0, hx, hz, y + 0.1, y + h, col, Mat.Wood);
  m.solid(0, 0, hx, hz, y, y + h);
  const k: RGB = [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8];
  for (const x of [-1, 1]) for (const z of [-1, 1]) m.box(x * (hx - 0.03), z * (hz - 0.03), 0.06, 0.06, y, y + h + 0.02, k, Mat.Wood);
  for (const s of [-1, 1]) for (const e of [0.14, h - 0.06]) m.box(0, s * hz, hx, 0.025, y + e - 0.05, y + e + 0.05, k, Mat.Wood), m.box(s * hx, 0, 0.025, hz, y + e - 0.05, y + e + 0.05, k, Mat.Wood);
  for (const s of [-1, 1]) m.beam([-hx, y + 0.2, s * (hz + 0.012)], [hx, y + h - 0.1, s * (hz + 0.012)], 0.02, 0.1, k, Mat.Wood);
}
/** A hard transit case, moulded and strapped. */
export function hardcase(m: Smith, hx: number, hz: number, h: number, y = 0, col: RGB = C.grey) {
  m.box(0, 0, hx, hz, y, y + h, col, Mat.Paint, true);
  for (const x of [-0.6, 0.6]) m.box(x * hx, 0, 0.05, hz + 0.02, y, y + h + 0.015, C.dark, Mat.Rubber);
  m.box(0, 0, hx + 0.015, hz + 0.015, y + h * 0.66, y + h * 0.66 + 0.03, C.steel, Mat.Steel);
}
export function drumBarrel(m: Smith, x: number, z: number, col: RGB) {
  m.lathe([x, 0, z], 1, [[0, 0.29], [0.02, 0.295], [0.29, 0.285], [0.3, 0.3], [0.32, 0.285], [0.58, 0.285], [0.6, 0.3], [0.62, 0.285], [0.88, 0.295]], col, Mat.Gloss, 16);
  m.disc([x, 0.86, z], 1, 0.28, col, Mat.Gloss, 16);
  m.solid(x, z, 0.28, 0.28, 0, 0.88);
}
/** Rolling stairs with a platform at `h`. Climbs towards −x. */
export function platform(m: Smith, h = 2.4) {
  const run = h * 0.8, n = Math.round(h / 0.24);
  for (const z of [-0.5, 0.5]) {
    m.beam([run, 0.1, z], [0, h, z], 0.06, 0.12, C.yellow, Mat.Paint);
    m.beam([-1.2, 0.1, z], [-1.2, h, z], 0.06, 0.06, C.yellow, Mat.Paint);
    m.beam([0, 0.1, z], [0, h + 1.05, z], 0.06, 0.06, C.yellow, Mat.Paint);
    m.beam([-1.2, h, z], [-1.2, h + 1.05, z], 0.05, 0.05, C.yellow, Mat.Paint);
    m.beam([-1.2, h + 1.05, z], [0, h + 1.05, z], 0.05, 0.05, C.yellow, Mat.Paint);
    m.beam([0, h + 1.05, z], [run, 1.0, z], 0.05, 0.05, C.yellow, Mat.Paint);
    m.beam([run, 0.1, z], [run, 1.0, z], 0.05, 0.05, C.yellow, Mat.Paint);
    m.beam([-1.2, 0.2, z], [run, 0.2, z], 0.06, 0.08, C.yellow, Mat.Paint);
    m.beam([-1.2, 0.2, z], [0, h, z], 0.04, 0.04, C.yellow, Mat.Paint);
    for (const x of [-1.1, run - 0.1]) wheel(m, x, 0.12, z, 0.12, 0.06);
  }
  for (let i = 0; i < n; i++) m.box(run * (1 - (i + 0.5) / n), 0, 0.12, 0.47, (h * (i + 0.5)) / n, (h * (i + 0.5)) / n + 0.03, C.steel, Mat.Steel);
  m.box(-0.6, 0, 0.62, 0.5, h, h + 0.04, C.steel, Mat.Steel);
  m.solid((run - 1.2) / 2, 0, (run + 1.2) / 2, 0.55, 0, h);
}
export function reel(m: Smith, col: RGB) {
  for (const s of [-1, 1]) m.lathe([0, 0.55, s * 0.32], 2, [[-0.03, 0.04], [-0.03, 0.55], [0.03, 0.55], [0.03, 0.04]], C.wood, Mat.Wood, 18);
  m.lathe([0, 0.55, -0.3], 2, [[0, 0.4], [0.6, 0.4]], col, Mat.Rubber, 18);
  m.solid(0, 0, 0.55, 0.35, 0, 1.1);
}
export function extinguisher(m: Smith) {
  m.lathe([0, 0, 0], 1, [[0.02, 0.085], [0.48, 0.085], [0.56, 0.04], [0.62, 0.03]], [0.55, 0.02, 0.015], Mat.Gloss, 12);
  m.beam([0, 0.62, 0], [0.12, 0.66, 0], 0.03, 0.03, C.dark, Mat.Paint);
}
export function shelving(m: Smith, w: number, h: number, seed: number) {
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-0.45, 0.45]) m.box(x, z, 0.04, 0.04, 0, h, C.blue, Mat.Paint);
  const cols: RGB[] = [C.grey, C.wood, C.olive, C.navy, C.pale, C.orange];
  let r = seed;
  for (let y = 0.15; y < h - 0.3; y += 1.15) {
    m.box(0, 0, w / 2, 0.5, y - 0.05, y, C.orange, Mat.Paint);
    for (let x = -w / 2 + 0.5; x < w / 2 - 0.3; x += 0.95) {
      r = (r * 16807) % 2147483647;
      if (r % 7 === 0) continue;
      const hh = 0.35 + (r % 50) / 100;
      m.box(x, 0, 0.38, 0.38, y, y + hh, cols[r % 6], r % 6 === 1 ? Mat.Wood : Mat.Paint);
    }
  }
  m.solid(0, 0, w / 2, 0.5, 0, h);
}
/** A turbofan out of its cowling, on a yellow transport stand: 4.4 m long, along x. */
export function engine(m: Smith) {
  const y = 1.75, o: V3 = [2.1, y, 0], T: RGB = [0.3, 0.27, 0.22];
  m.lathe(o, 0, [[-0.35, 0.98], [0, 1.0], [0.1, 1.06], [0, 1.12], [-0.5, 1.13], [-0.9, 1.11], [-0.92, 0.9]], [0.62, 0.62, 0.6], Mat.Gloss, 30);
  m.disc([o[0] - 0.36, y, 0], 0, 1, C.dark, Mat.Rubber, 28);
  m.lathe(o, 0, [[-0.34, 0.3], [-0.1, 0.2], [0.12, 0.02]], [0.5, 0.5, 0.5], Mat.Gloss, 18);
  for (let b = 0; b < 22; b++) {
    const a = (b / 22) * Math.PI * 2, a1 = a + 0.22, p = (r: number, g: number, x: number): V3 => [o[0] + x, y + Math.cos(g) * r, Math.sin(g) * r];
    m.face([p(0.28, a, -0.3), p(0.98, a, -0.32), p(0.98, a1, -0.12), p(0.28, a1, -0.2)], [0.3, 0.3, 0.32], Mat.Steel, [1, 0, 0]);
  }
  m.lathe(o, 0, [[-0.92, 0.72], [-1.1, 0.62], [-1.5, 0.52], [-1.9, 0.5]], C.steel, Mat.Steel, 24);
  m.lathe(o, 0, [[-1.9, 0.56], [-1.95, 0.6], [-2.5, 0.6], [-2.55, 0.52]], T, Mat.Steel, 24);
  m.lathe(o, 0, [[-2.55, 0.52], [-3.1, 0.66], [-3.6, 0.68], [-3.62, 0.62]], [0.36, 0.28, 0.2], Mat.Steel, 24);
  m.lathe(o, 0, [[-3.6, 0.42], [-4.3, 0.04]], [0.24, 0.19, 0.15], Mat.Steel, 20);
  // Plumbing: loops round the core, pumps, harnesses.
  for (let i = 0; i < 7; i++) {
    const x = o[0] - 1.05 - i * 0.24, r = 0.6 + (i % 3) * 0.03;
    m.tube(Array.from({ length: 15 }, (_, k): V3 => [x + 0.06 * Math.sin(k * 1.7 + i), y + Math.cos(k * 0.36 + i) * r, Math.sin(k * 0.36 + i) * r]), 0.022, i % 2 ? C.steel : [0.42, 0.2, 0.05], Mat.Steel, 5);
  }
  for (const [x, a, s] of [[-1.3, 2.6, 0.17], [-1.6, 3.6, 0.2], [-2.1, 2.9, 0.15], [-2.6, 3.4, 0.13]]) m.box(o[0] + x, Math.sin(a) * 0.7, s, s * 0.8, y + Math.cos(a) * 0.72 - s, y + Math.cos(a) * 0.72 + s, C.grey, Mat.Steel);
  // Stand.
  for (const z of [-0.95, 0.95]) {
    m.beam([-2.2, 0.42, z], [2.2, 0.42, z], 0.12, 0.18, C.yellow, Mat.Paint);
    m.beam([1.3, 0.42, z], [1.35, y, z * 1.2], 0.12, 0.12, C.yellow, Mat.Paint);
    m.beam([-1.1, 0.42, z], [-0.9, y - 0.1, z * 0.68], 0.1, 0.1, C.yellow, Mat.Paint);
    m.beam([0.3, 0.42, z], [1.35, y - 0.2, z * 1.17], 0.08, 0.08, C.yellow, Mat.Paint);
    for (const x of [-1.9, 1.9]) wheel(m, x, 0.2, z, 0.2, 0.12, C.yellow);
  }
  for (const x of [-2.1, 0, 2.1]) m.beam([x, 0.42, -0.95], [x, 0.42, 0.95], 0.12, 0.14, C.yellow, Mat.Paint);
  m.solid(0, 0, 2.3, 1.15, 0, 2.9);
}
/** A-frame gantry crane, spanning z, `h` to the beam. */
export function gantry(m: Smith, half: number, h: number) {
  for (const z of [-half, half]) {
    for (const x of [-1.5, 1.5]) {
      m.beam([x, 0.35, z], [x * 0.24, h, z], 0.24, 0.24, C.yellow, Mat.Paint);
      wheel(m, x * 1.06, 0.18, z, 0.18, 0.14, C.dark);
      m.solid(x, z, 0.2, 0.2, 0, 2.4);
    }
    m.beam([-1.75, 0.38, z], [1.75, 0.38, z], 0.24, 0.26, C.yellow, Mat.Hazard);
    m.beam([-0.95, h * 0.45, z], [0.95, h * 0.45, z], 0.14, 0.14, C.yellow, Mat.Paint);
  }
  // I-beam, trolley, hoist, hook, chain, control pendant.
  m.box(0, 0, 0.2, half + 0.7, h, h + 0.06, C.yellow, Mat.Paint);
  m.box(0, 0, 0.03, half + 0.7, h + 0.06, h + 0.5, C.yellow, Mat.Paint);
  m.box(0, 0, 0.2, half + 0.7, h + 0.5, h + 0.56, C.yellow, Mat.Paint);
  const z = half * 0.12;
  m.box(0, z, 0.32, 0.36, h - 0.62, h - 0.12, C.grey, Mat.Paint);
  m.beam([-0.06, h - 0.6, z], [-0.06, 3.75, z], 0.02, 0.02, C.steel, Mat.Steel);
  m.beam([0.06, h - 0.6, z], [0.06, 3.75, z], 0.02, 0.02, C.steel, Mat.Steel);
  m.box(0, z, 0.12, 0.09, 3.45, 3.78, C.yellow, Mat.Hazard);
  m.tube(Array.from({ length: 9 }, (_, i): V3 => [0, 3.36 - Math.sin((i / 8) * 4.2) * 0.13, z + Math.cos((i / 8) * 4.2) * 0.11]), 0.028, C.steel, Mat.Steel, 6);
  m.tube([[0.28, h - 0.6, z + 0.3], [0.3, 3, z + 0.5], [0.28, 1.4, z + 0.46]], 0.014, C.dark);
  m.box(0.28, z + 0.46, 0.05, 0.05, 1.05, 1.4, C.yellow, Mat.Gloss);
}
/** Forklift, forks at +x. */
export function forklift(m: Smith) {
  m.box(-0.35, 0, 0.85, 0.52, 0.28, 0.95, C.orange, Mat.Gloss, true);
  m.box(-1.0, 0, 0.3, 0.52, 0.5, 1.15, C.dark, Mat.Paint);
  m.box(-0.35, 0, 0.26, 0.24, 0.95, 1.08, C.dark, Mat.Rubber);
  m.box(-0.62, 0, 0.05, 0.24, 1.05, 1.6, C.dark, Mat.Rubber);
  for (const z of [-0.48, 0.48]) {
    m.beam([0.35, 0.9, z], [0.1, 2.1, z], 0.06, 0.06, C.dark, Mat.Paint);
    m.beam([-1.05, 1.1, z], [-0.95, 2.1, z], 0.06, 0.06, C.dark, Mat.Paint);
    wheel(m, 0.3, 0.3, z * 1.1, 0.3, 0.2, C.orange);
    wheel(m, -0.95, 0.24, z * 1.02, 0.24, 0.17, C.orange);
  }
  m.box(-0.42, 0, 0.58, 0.52, 2.1, 2.15, C.dark, Mat.Paint);
  for (const z of [-0.3, 0.3]) m.box(0.62, z, 0.05, 0.05, 0.1, 2.25, C.steel, Mat.Steel), m.box(1.2, z, 0.55, 0.06, 0.1, 0.15, C.steel, Mat.Steel);
  m.box(0.7, 0, 0.03, 0.5, 0.15, 0.6, C.steel, Mat.Steel);
}
/** Fuel bowser: a small tanker truck, cab at +x, 8 m. */
export function bowser(m: Smith, words = "JET A-1") {
  m.box(0, 0, 3.9, 0.45, 0.62, 0.86, C.dark, Mat.Paint);
  const tank = (x: number) => Array.from({ length: 18 }, (_, k): V3 => {
    const a = (k / 18) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    return [x, 1.86 + Math.sign(c) * Math.abs(c) ** 0.75 * 0.86, Math.sign(s) * Math.abs(s) ** 0.75 * 1.18];
  });
  m.loft([-3.9, -3.8, 1.5, 1.6].map((x, i) => tank(x).map((v): V3 => (i % 3 ? v : [x, 1.86 + (v[1] - 1.86) * 0.86, v[2] * 0.88]))), C.white, Mat.Gloss);
  for (const x of [-3.9, 1.6]) m.face(tank(x).map((v): V3 => [x, 1.86 + (v[1] - 1.86) * 0.86, v[2] * 0.88]), C.white, Mat.Gloss, [x, 0, 0]);
  m.box(-1.2, 0, 1.6, 0.3, 2.7, 2.8, C.steel, Mat.Steel);
  m.hexa([[1.9, 0.7, -1.15], [3.9, 0.7, -1.15], [3.9, 0.7, 1.15], [1.9, 0.7, 1.15]], [[1.9, 2.5, -1.08], [3.45, 2.5, -1.08], [3.45, 2.5, 1.08], [1.9, 2.5, 1.08]], C.orange, Mat.Gloss);
  m.face([[3.76, 1.45, -1.0], [3.76, 1.45, 1.0], [3.51, 2.38, 0.95], [3.51, 2.38, -0.95]].map(([x, y, z]): V3 => [x + 0.02, y, z]), C.dark, Mat.Pane, [1, 0.2, 0]);
  for (const s of [-1, 1]) {
    m.face([[2.2, 1.5, s * 1.135], [3.4, 1.5, s * 1.135], [3.2, 2.35, s * 1.105], [2.2, 2.35, s * 1.105]], C.dark, Mat.Pane, [0, 0, s]);
    for (const x of [-3.1, -2.0, 2.8]) wheel(m, x, 0.5, s * 1.0, 0.5, 0.32, C.white);
    m.box(-0.3, s * 1.05, 0.9, 0.14, 0.55, 1.05, C.steel, Mat.Steel);
    m.disc([3.92, 0.95, s * 0.8], 0, 0.13, [2.4, 2.3, 2], Mat.Glow, 10);
  }
  m.box(3.95, 0, 0.08, 1.12, 0.45, 0.72, C.dark, Mat.Paint);
  m.box(2.6, 0, 0.12, 0.5, 2.5, 2.62, [4, 1.7, 0.15], Mat.Glow);
  m.solid(0, 0, 4, 1.2, 0, 2.75);
  return words;
}
/** Two-seat trainer jet, 13.6 m, nose at +x, canopy open a crack. White with the mission's red. */
export function trainer(m: Smith) {
  const st = [[6.8, 0.03, 0], [6.3, 0.16, 0.02], [5.4, 0.34, 0.05], [4.2, 0.5, 0.1], [2.8, 0.62, 0.16], [1, 0.68, 0.16], [-1.5, 0.7, 0.12], [-4, 0.62, 0.1], [-6, 0.5, 0.12], [-6.6, 0.45, 0.12]], N = 18;
  const y0 = 1.55;
  m.loft(st.map(([x, r, up]) => Array.from({ length: N }, (_, k): V3 => {
    const a = (k / N) * Math.PI * 2;
    return [x, y0 + up + Math.cos(a) * r * 1.02, Math.sin(a) * r * 0.92];
  })), (i) => (i < 3 ? C.red : C.white), Mat.Gloss);
  m.disc([-6.55, y0 + 0.12, 0], 0, 0.42, C.dark, Mat.Rubber, 16, -1);
  // Canopy, spine, seats behind glass.
  m.loft([[4.1, 0.05], [3.5, 0.34], [2.6, 0.5], [1.4, 0.52], [0.4, 0.4], [-1.2, 0.1]].map(([x, r]) => Array.from({ length: 9 }, (_, k): V3 => {
    const a = -1.57 + (k / 8) * 3.14;
    return [x, y0 + 0.62 + Math.cos(a) * r, Math.sin(a) * r * 0.82];
  })), C.dark, Mat.Pane, false);
  for (const s of [-1, 1]) {
    // Intakes, wings, tailplanes, twin gear.
    // Intake trunks: rounded boxes that fade into the hull behind the wing.
    m.loft([[1.62, 0.36, 0.25], [1.5, 0.4, 0.28], [-1.2, 0.4, 0.28], [-3, 0.32, 0.2], [-4.6, 0.16, 0.06]].map(([x, h, w]) => Array.from({ length: 16 }, (_, k): V3 => {
      const a = (k / 16) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), z = x < -1.2 ? 0.76 + (x + 1.2) * 0.07 : 0.76;
      return [x, y0 + 0.02 + Math.sign(c) * Math.abs(c) ** 0.45 * h, s * z + Math.sign(q) * Math.abs(q) ** 0.45 * w];
    })), C.white, Mat.Gloss);
    m.box(1.6, s * 0.76, 0.04, 0.19, y0 - 0.27, y0 + 0.31, C.dark, Mat.Rubber);
    const wing = (x0: number, z0: number, c0: number, x1: number, z1: number, c1: number, y: number, col: RGB) =>
      m.hexa([[x0, y, s * z0], [x0 - c0, y, s * z0], [x1 - c1, y, s * z1], [x1, y, s * z1]], [[x0 - 0.2, y + 0.13, s * z0], [x0 - c0, y + 0.03, s * z0], [x1 - c1, y + 0.02, s * z1], [x1 - 0.1, y + 0.06, s * z1]], col, Mat.Gloss);
    wing(1.1, 0.7, 3.8, -1.6, 3.4, 1.1, y0 - 0.3, C.white);
    wing(-1.62, 3.4, 1.1, -1.9, 3.8, 0.8, y0 - 0.3, C.red);
    wing(-5, 0.4, 1.7, -6.3, 2.0, 0.7, y0 - 0.1, C.white);
    m.beam([-1.5, 0.3, s * 1.1], [-1.2, y0 - 0.25, s * 0.95], 0.1, 0.1, C.white, Mat.Gloss);
    wheel(m, -1.5, 0.3, s * 1.15, 0.3, 0.16, C.white);
  }
  m.hexa([[-3.4, y0 + 0.6, -0.07], [-6.4, y0 + 0.5, -0.07], [-6.4, y0 + 0.5, 0.07], [-3.4, y0 + 0.6, 0.07]], [[-5.5, y0 + 2.3, -0.03], [-6.6, y0 + 2.3, -0.03], [-6.6, y0 + 2.3, 0.03], [-5.5, y0 + 2.3, 0.03]], C.red, Mat.Gloss);
  m.beam([4.2, 0.24, 0], [4.0, y0 - 0.2, 0], 0.08, 0.08, C.white, Mat.Gloss);
  wheel(m, 4.2, 0.24, 0, 0.24, 0.13, C.white);
  m.solid(0, 0, 6.7, 0.8, 0.8, 2.6);
  m.solid(-1.4, 0, 1.5, 3.6, 1.0, 1.6);
}
/** A folding A-ladder. */
export function ladder(m: Smith, h = 2.6) {
  for (const s of [-1, 1]) for (const z of [-0.26, 0.26]) m.beam([s * h * 0.24, 0, z * 1.15], [s * 0.04, h, z], 0.035, 0.07, [0.6, 0.25, 0.04], Mat.Paint);
  for (let y = 0.3; y < h; y += 0.3) m.box(h * 0.24 * (1 - y / h) + 0.03, 0, 0.04, 0.27, y, y + 0.025, C.steel, Mat.Steel);
  m.solid(0, 0, 0.5, 0.3, 0, h);
}
export function cone(m: Smith, x: number, z: number) {
  m.box(x, z, 0.19, 0.19, 0, 0.03, C.dark, Mat.Rubber);
  m.lathe([x, 0.03, z], 1, [[0, 0.14], [0.26, 0.085]], C.orange, Mat.Paint, 10);
  m.lathe([x, 0.29, z], 1, [[0, 0.085], [0.12, 0.062]], C.white, Mat.Paint, 10);
  m.lathe([x, 0.41, z], 1, [[0, 0.062], [0.26, 0.02]], C.orange, Mat.Paint, 10);
}
