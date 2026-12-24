import { mulberry32 } from "../../engine/noise";
import { SPECS } from "./jets";
import type { Lamp } from "./lamps";
import { approachTop, crossbar } from "./lamps";
import type { HeightField } from "../types";
import { BIRD, CAR_PARKS, DRIVE_Z, FIRE, FUEL, HANGAR2, HOLD, JETS, LINKS, PAD, PAD_SLAB, PIER, RADAR, RUNWAY, SHEDS, STANDS, STOP_Z, TAXI, TERMINAL, TOWER, Y } from "./plan";
import { bowser, C, cone } from "./props";
import { Mat, type RGB, type Smith, type V3 } from "./smith";
import { bus, carts, catering, dollies, loader, pickup, saloon, stairs, tender, tug } from "./vehicles";

const SHELL: RGB = [0.66, 0.65, 0.61], CONC: RGB = [0.42, 0.405, 0.37], GLASS: RGB = [0.1, 0.13, 0.14], STEEL: RGB = [0.44, 0.45, 0.46];
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lampAt = (L: Lamp[], x: number, y: number, z: number, k = 1, size = 2.2) => L.push({ x, y: Y + y, z, c: [5 * k, 3.4 * k, 1.9 * k], size });

/** The new terminal: a long glass hall under a roof that rises and falls like a slow wing beat, towards the jets. */
export function terminal(m: Smith, words: Smith, L: Lamp[]) {
  const t = TERMINAL, cx = (t.x0 + t.x1) / 2;
  m.at(0, Y, 0);
  words.at(0, Y, 0);
  const roof = (x: number, z: number) => 12.4 + 3.4 * Math.cos(((x - cx) / 106.7) * Math.PI) ** 2 + 2.6 * smooth(2300, 2350, z);
  // Hall: glass on all sides, a solid apron-level storey below.
  const n = 64, over = 7;
  for (let i = 0; i < n; i++) {
    const a = t.x0 + ((t.x1 - t.x0) * i) / n, b = t.x0 + ((t.x1 - t.x0) * (i + 1)) / n;
    for (const [z, s] of [[t.z0, -1], [t.z1, 1]] as const) {
      m.face([[a, s > 0 ? 4.6 : 0, z], [b, s > 0 ? 4.6 : 0, z], [b, roof(b, z) - 0.5, z], [a, roof(a, z) - 0.5, z]], GLASS, Mat.Glass, [0, 0, s]);
      if (s > 0) m.face([[a, 0, z], [b, 0, z], [b, 4.6, z], [a, 4.6, z]], i % 5 === 2 ? C.dark : CONC, i % 5 === 2 ? Mat.Paint : Mat.Concrete, [0, 0, 1]);
      // Raking fins carry the eaves.
      if (i % 2 === 0) m.beam([a, s > 0 ? 4.6 : 0, z + s * 0.4], [a, roof(a, z + s * 3) - 0.9, z + s * 3.4], 0.32, 0.5, SHELL, Mat.Paint);
    }
    // Roof in strips across, top and soffit, a deep white edge.
    const zs = [t.z0 - over, t.z0 + 8, t.z0 + 22, t.z1 - 8, t.z1 + over];
    for (let j = 0; j < 4; j++) {
      const q = (dy: number): V3[] => [[a, roof(a, zs[j]) + dy, zs[j]], [b, roof(b, zs[j]) + dy, zs[j]], [b, roof(b, zs[j + 1]) + dy, zs[j + 1]], [a, roof(a, zs[j + 1]) + dy, zs[j + 1]]];
      m.face(q(0.2), [0.56, 0.56, 0.54], Mat.Roof, [0, 1, 0]);
      m.face(q(-0.7), [0.5, 0.4, 0.28], Mat.Wood, [0, -1, 0]);
    }
    for (const z of [zs[0], zs[4]]) m.face([[a, roof(a, z) - 0.7, z], [b, roof(b, z) - 0.7, z], [b, roof(b, z) + 0.25, z], [a, roof(a, z) + 0.25, z]], SHELL, Mat.Paint, [0, 0, z > cx ? 1 : z > 2320 ? 1 : -1]);
    if (i % 4 === 1 && i > 3 && i < n - 4) m.box(a, 2322, 2.6, 3.4, roof(a, 2322), roof(a, 2322) + 1.1, C.dark, Mat.Pane, false, [0.3, 0.33, 0.35], Mat.Glass);
  }
  for (const x of [t.x0, t.x1]) {
    m.face([[x, 0, t.z0], [x, 0, t.z1], [x, roof(x, t.z1) - 0.5, t.z1], [x, roof(x, t.z0) - 0.5, t.z0]], GLASS, Mat.Glass, [x < cx ? -1 : 1, 0, 0]);
    m.face([[x, roof(x, t.z0 - over) - 0.7, t.z0 - over], [x, roof(x, t.z1 + over) - 0.7, t.z1 + over], [x, roof(x, t.z1 + over) + 0.25, t.z1 + over], [x, roof(x, t.z0 - over) + 0.25, t.z0 - over]], SHELL, Mat.Paint, [x < cx ? -1 : 1, 0, 0]);
  }
  for (let i = 0; i < 10; i++) m.solid(t.x0 + 32 + i * 64, (t.z0 + t.z1) / 2, 32, (t.z1 - t.z0) / 2 + 0.3, 0, roof(t.x0 + 32 + i * 64, 2330) + 0.2);
  for (const s of [-1, 1]) words.text("NEW YORK  IDLEWILD", [cx + s * 208, 10.4, t.z1 + 3.9], [1, 0, 0], [0, 1, 0], 2.3, C.white, 1.3);

  // Jet bridges: a rotunda at the wall, a telescoping tunnel to the door behind the flight deck.
  for (const [i, s] of STANDS.entries()) {
    const spec = SPECS[s.kind], jet = JETS.find((j) => j.x === s.x), door = spec.length * 0.105, sill = spec.axis - 0.35, rx = s.x - (s.kind === "wide" ? 19 : 14), rz = t.z1 + 6;
    m.drum(rx, rz, 2.2, 2.2, 3.6, 7.4, SHELL, Mat.Ribbed, 14);
    m.drum(rx, rz, 0.55, 0.55, 0, 3.6, STEEL, Mat.Steel, 10);
    m.box(rx, t.z1 + 2, 1.7, 2.4, 4.2, 7, SHELL, Mat.Ribbed);
    const ex = jet ? s.x - spec.r - 0.9 : s.x - 16, ez = jet ? STOP_Z + door : STOP_Z + 12, ey = jet ? sill : 4.6, dx = ex - rx, dz = ez - rz, l = Math.hypot(dx, dz);
    const at = (k: number, w: number, y: number): V3 => [rx + dx * k - (dz / l) * w, y, rz + dz * k + (dx / l) * w];
    for (const [a, b, w, h0, h1, mat] of [[0, 0.56, 1.5, 0, 2.7, Mat.Ribbed], [0.45, 0.97, 1.75, -0.2, 3, Mat.Glass]] as const) {
      const ya = 4.2 + (ey - 4.2) * a, yb = 4.2 + (ey - 4.2) * b;
      m.hexa([at(a, -w, ya + h0), at(b, -w, yb + h0), at(b, w, yb + h0), at(a, w, ya + h0)], [at(a, -w, ya + h1), at(b, -w, yb + h1), at(b, w, yb + h1), at(a, w, ya + h1)], mat === Mat.Glass ? GLASS : SHELL, mat, SHELL, Mat.Ribbed);
    }
    m.hexa([[ex - 2.4, ey - 0.25, ez - 1.9], [ex + 0.7, ey - 0.25, ez - 1.9], [ex + 0.7, ey - 0.25, ez + 1.9], [ex - 2.4, ey - 0.25, ez + 1.9]], [[ex - 2.4, ey + 3, ez - 1.9], [ex + 0.7, ey + 2.7, ez - 1.9], [ex + 0.7, ey + 2.7, ez + 1.9], [ex - 2.4, ey + 3, ez + 1.9]], C.navy, Mat.Paint);
    const leg = at(0.8, 0, 0);
    for (const w of [-1.4, 1.4]) m.beam([leg[0] - (dz / l) * w, 0.6, leg[2] + (dx / l) * w], [leg[0] - (dz / l) * w, ey - 0.1, leg[2] + (dx / l) * w], 0.3, 0.3, STEEL, Mat.Steel);
    m.lathe([leg[0] - 1.6, 0.55, leg[2]], 0, [[0, 0.55], [0.4, 0.55], [2.8, 0.55], [3.2, 0.55]], C.tyre, Mat.Rubber, 12);
    m.solid((rx + ex) / 2, (rz + ez) / 2, l / 2, 1.7, 3.8, 7.6, Math.atan2(-dz, dx));
    words.text(`${20 + i * 2}`, [rx, 5.9, rz + 2.24], [1, 0, 0], [0, 1, 0], 1.5, C.navy, 0.2);
    m.box(s.x + 9, t.z1 + 0.35, 1.1, 0.12, 5.4, 7.2, C.dark, Mat.Paint);
    words.text(`${20 + i * 2}`, [s.x + 9, 6.3, t.z1 + 0.5], [1, 0, 0], [0, 1, 0], 1.1, [1, 0.8, 0.12], 1.8);
  }
  // Kerbside: a canopy, and lamps.
  for (const [a, b] of [[7190, 7400], [7580, 7790]]) {
    m.box((a + b) / 2, 2296, (b - a) / 2, 3.4, 5.2, 5.5, SHELL, Mat.Paint);
    for (let x = a + 6; x < b; x += 14) m.beam([x, 0, 2294], [x, 5.2, 2294], 0.3, 0.3, STEEL, Mat.Paint), lampAt(L, x, 5, 2296, 0.7, 1.3);
  }
}

/**
 * The flight centre of 1962: four thin concrete shells on four Y-shaped piers, bands of skylight between them, two of
 * them lifted like wings, a beak over the door (Saarinen's was 96 m from tip to tip, with 24 m cantilevers).
 */
export function bird(m: Smith, words: Smith, L: Lamp[]) {
  m.at(BIRD.x, Y, BIRD.z);
  // Shells as heights over a fan of plan rays from the middle; angle 0 = east, −90° = north (the town side).
  const shell = (a0: number, a1: number, reach: (t: number) => number, high: (t: number, r: number) => number, squash: number) => {
    const NU = 22, NR = 12, up: V3[][] = [], down: V3[][] = [];
    for (let i = 0; i <= NU; i++) {
      const t = i / NU, a = a0 + (a1 - a0) * t, R = reach(t), row: V3[] = [], low: V3[] = [];
      for (let j = 0; j <= NR; j++) {
        const r = 0.02 + 0.98 * (j / NR), y = high(t, r);
        row.push([Math.cos(a) * R * r, y, Math.sin(a) * R * r * squash]);
        low.push([Math.cos(a) * R * r, y - 0.22 - 0.9 * (1 - r), Math.sin(a) * R * r * squash]);
      }
      up.push(row);
      down.push(low);
    }
    m.loft(up, SHELL, Mat.Concrete, false);
    m.loft(down, [0.55, 0.54, 0.5], Mat.Concrete, false);
    // The thickened, upturned edge.
    m.tube(up.map((r) => r[NR]), 0.42, SHELL, Mat.Concrete, 7);
    m.tube(up[0], 0.3, SHELL, Mat.Concrete, 6);
    m.tube(up[NU], 0.3, SHELL, Mat.Concrete, 6);
    // Glass hung below the rim, leaning out, set in from the edge.
    for (let i = 0; i < NU; i++) {
      const g = (k: number, r: number): V3 => {
        const p = up[k][NR];
        return [p[0] * r, 0, p[2] * r];
      };
      const a = g(i, 0.72), b = g(i + 1, 0.72), h = (k: number) => high(k / NU, 0.78) - 0.4, a1 = g(i, 0.78), b1 = g(i + 1, 0.78);
      if (h(i) > 0.8 && h(i + 1) > 0.8) m.face([a, b, [b1[0], h(i + 1), b1[2]], [a1[0], h(i), a1[2]]], GLASS, Mat.Glass, [a[0], 0, a[2]]);
    }
  };
  const D = Math.PI / 180, gap = 2.2 * D, bell = (t: number) => Math.sin(Math.PI * t);
  // Wings, east and west: low at the crown, sweeping up and out.
  const wing = (t: number, r: number) => 11.5 + 2 * bell(t) * (1 - r) + (8.2 * r ** 2.2 + 0.5) * bell(t) ** 1.3 - 7.6 * r ** 1.6 * (1 - bell(t)) ** 1.5;
  shell(-38 * D + gap, 40 * D - gap, (t) => 34 + 15 * bell(t) ** 0.8, wing, 0.86);
  shell(140 * D + gap, 218 * D - gap, (t) => 34 + 15 * bell(t) ** 0.8, wing, 0.86);
  // The beak over the entrance, and the lower shell towards the field.
  shell(-142 * D + gap, -38 * D - gap, (t) => 31 + 9 * Math.max(0, 1 - Math.abs(t - 0.5) * 5) ** 1.5, (t, r) => 12.5 - 5.6 * r ** 1.5 * bell(t) ** 0.7 - 7.4 * r ** 1.6 * (1 - bell(t)) ** 1.2 + 1.2 * r * bell(t) ** 6, 0.86);
  shell(40 * D + gap, 140 * D - gap, () => 34, (t, r) => 12.8 - 3.4 * r ** 1.6 * bell(t) - 7.6 * r ** 1.6 * (1 - bell(t)) ** 1.3, 0.86);
  // Skylight between the shells, on the way down to each pier.
  for (const a of [-38, 40, 140, 218]) {
    const c = Math.cos(a * D), s = Math.sin(a * D) * 0.86, side: V3 = [-s, 0, c], p = (r: number, w: number, y: number): V3 => [c * 34 * r + side[0] * w, y, s * 34 * r + side[2] * w];
    const h = (r: number) => 11.6 - 7.3 * r ** 1.6;
    for (let i = 0; i < 6; i++) m.face([p(i / 6, -1.4, h(i / 6)), p((i + 1) / 6, -1.4, h((i + 1) / 6)), p((i + 1) / 6, 1.4, h((i + 1) / 6)), p(i / 6, 1.4, h(i / 6))], GLASS, Mat.Glass, [0, 1, 0]);
    // The Y: two arms gathering into a splayed foot.
    for (const w of [-1, 1]) m.loft([[0.72, 3.2, 1.2, 6.9], [0.86, 2.2, 1.2, 4.6], [0.96, 1.1, 1.4, 2.2], [1.02, 0.6, 2.2, -0.3]].map(([r, o, size, y]) => Array.from({ length: 10 }, (_, k): V3 => {
      const g = (k / 10) * Math.PI * 2, b = p(r, o * w, y);
      return [b[0] + Math.cos(g) * size, y, b[2] + Math.sin(g) * size];
    })), SHELL, Mat.Concrete);
    const f = p(1, 0, 0);
    m.solid(f[0], f[2], 2.4, 2.4, 0, 4.5, 0);
  }
  m.solid(0, 0, 24, 19, 0, 12.6);
  m.solid(33, 0, 10, 13, 11, 18.5);
  m.solid(-33, 0, 10, 13, 11, 18.5);
  // Two tubes to the new hall.
  for (const x of [-13, 13]) m.loft([22, 34, 50].map((z) => Array.from({ length: 14 }, (_, k): V3 => [x * (1 + (z - 22) / 90) + Math.cos((k / 14) * Math.PI * 2) * 2.7, 4.2 + Math.sin((k / 14) * Math.PI * 2) * 2.4, z])), SHELL, Mat.Concrete), m.solid(x * 1.15, 36, 2.8, 14, 1.6, 6.8);
  words.at(BIRD.x, Y, BIRD.z);
  words.text("FLIGHT CENTER 1962", [0, 3.6, -25.6], [-1, 0, 0], [0, 1, 0], 1.2, C.white, 1.4, 2);
  for (const x of [-24, -8, 8, 24]) lampAt(L, BIRD.x + x, 3, BIRD.z - 30, 0.8, 1.6);
}

/** 96 m of pale concrete, waisted like a wine glass, a glass cab on top. */
export function tower(m: Smith, words: Smith, L: Lamp[]) {
  const T = TOWER;
  m.at(T.x, Y, T.z);
  m.box(0, 4, 22, 14, 0, 7.5, CONC, Mat.Concrete, true, [0.4, 0.4, 0.38], Mat.Roof);
  m.box(0, -10.1, 20, 0.1, 1.2, 4.2, GLASS, Mat.Glass);
  m.lathe([0, 0, 0], 1, [[0, 7.4], [8, 6.2], [22, 5], [44, 4.2], [62, 4.3], [72, 5.2], [79, 7.2], [83, 9.2]], [0.6, 0.59, 0.55], Mat.Concrete, 32);
  for (let k = 0; k < 8; k++) {
    // Slots of window up the shaft.
    const a = (k / 8) * Math.PI * 2 + 0.2, c = Math.cos(a), s = Math.sin(a);
    if (k % 2) for (let y = 12; y < 66; y += 6) {
      const r = 5.9 - Math.min(1, y / 40) * 1.55;
      m.face([[c * r - s * 0.6, y, s * r + c * 0.6], [c * r + s * 0.6, y, s * r - c * 0.6], [c * r + s * 0.6, y + 3.4, s * r - c * 0.6], [c * r - s * 0.6, y + 3.4, s * r + c * 0.6]], GLASS, Mat.Glass, [c, 0, s]);
    }
  }
  m.lathe([0, 0, 0], 1, [[83, 9.2], [83.6, 9.6], [84.4, 9.6], [84.4, 8.2]], SHELL, Mat.Paint, 32);
  m.lathe([0, 0, 0], 1, [[84.4, 7.4], [85.4, 7.5]], CONC, Mat.Paint, 16);
  m.lathe([0, 0, 0], 1, [[85.4, 7.5], [89, 8.7]], [0.05, 0.08, 0.08], Mat.Pane, 16);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    m.beam([Math.cos(a) * 7.55, 85.4, Math.sin(a) * 7.55], [Math.cos(a) * 8.75, 89, Math.sin(a) * 8.75], 0.14, 0.14, SHELL, Mat.Paint, true);
    m.beam([Math.cos(a) * 9.5, 84.4, Math.sin(a) * 9.5], [Math.cos(a) * 9.5, 85.5, Math.sin(a) * 9.5], 0.06, 0.06, STEEL, Mat.Steel, true);
  }
  m.lathe([0, 0, 0], 1, [[89, 9.4], [89.8, 9.6], [90.3, 8.6]], SHELL, Mat.Paint, 32);
  m.disc([0, 90.3, 0], 1, 8.6, [0.42, 0.42, 0.4], Mat.Roof, 32);
  m.lathe([0, 0, 0], 1, [[90.3, 2.4], [93.4, 2.2], [93.5, 0.1]], SHELL, Mat.Paint, 16);
  for (const [x, z, h] of [[4, 2, 6], [-3, 4, 4.4], [-4.5, -2.5, 7.5], [2, -5, 5]]) m.beam([x, 90.3, z], [x, 90.3 + h, z], 0.09, 0.09, STEEL, Mat.Steel, true);
  m.solid(0, 0, 4.6, 4.6, 0, 74);
  m.solid(0, 0, 7.4, 7.4, 74, 93.4);
  L.push({ x: T.x - 4.5, y: Y + 98, z: T.z - 2.5, c: [9, 0.5, 0.25], size: 2.8, type: 1 });
  L.push({ x: T.x, y: Y + 88, z: T.z, c: [0.5, 0.42, 0.3], size: 14 });
  words.at(T.x, Y, T.z);
  words.text("*", [0, 78.2, 7.35], [1, 0, 0], [0, 0.93, 0.36], 3.4, C.navy);
}

/** Sheds: the second hangar (its doors shut), freight, fire station, a row of workshops by the gate road. */
export function sheds(m: Smith, words: Smith, L: Lamp[]) {
  m.at(0, Y, 0);
  words.at(0, Y, 0);
  // Hangar 2: the same family as the first, a flatter arch, doors to the south.
  const h = HANGAR2, N = 18, rise = (x: number) => 11 + 7.5 * (1 - ((x - h.x) / h.hx) ** 2);
  // Roof and walls are one thing, however many strips they are laid in.
  m.piece(() => {
    for (let i = 0; i < N; i++) {
      const a = h.x - h.hx + (2 * h.hx * i) / N, b = h.x - h.hx + (2 * h.hx * (i + 1)) / N;
      m.face([[a, rise(a), h.z - h.hz - 1], [b, rise(b), h.z - h.hz - 1], [b, rise(b), h.z + h.hz + 1.6], [a, rise(a), h.z + h.hz + 1.6]], [0.46, 0.48, 0.48], Mat.Steel, [0, 1, 0]);
      for (const s of [-1, 1]) {
        const z = h.z + s * h.hz;
        for (const [lo, hi, col] of [[0, 1.4, C.navy], [1.4, 9.9, [0.5, 0.5, 0.47]], [9.9, 10.8, [0.5, 0.12, 0.02]], [10.8, 99, [0.52, 0.52, 0.49]]] as const) m.face([[a, lo, z], [b, lo, z], [b, Math.min(hi, rise(b)), z], [a, Math.min(hi, rise(a)), z]], col, Mat.Ribbed, [0, 0, s]);
      }
    }
  });
  for (let i = 0; i < N; i++) {
    const a = h.x - h.hx + (2 * h.hx * i) / N, b = h.x - h.hx + (2 * h.hx * (i + 1)) / N;
    for (const s of [-1, 1]) {
      const z = h.z + s * h.hz, mid = (a + b) / 2;
      // Door leaves with a line of windows.
      if (s > 0 && Math.abs(mid - h.x) < 46) m.box(mid, z + 0.25 + (i % 2) * 0.3, (b - a) / 2 - 0.05, 0.14, 0.1, 9.8, [0.44, 0.47, 0.48], Mat.Ribbed), m.box(mid, z + 0.42 + (i % 2) * 0.3, (b - a) / 2 - 0.5, 0.02, 5, 6.6, C.dark, Mat.Pane);
      m.beam([a, rise(a) - 0.2, z + s * 1.3], [b, rise(b) - 0.2, z + s * 1.3], 0.16, 0.6, C.navy, Mat.Paint);
    }
    m.solid((a + b) / 2, h.z, (b - a) / 2, h.hz, 0, rise((a + b) / 2));
  }
  for (const s of [-1, 1]) m.face([[h.x + s * h.hx, 0, h.z - h.hz], [h.x + s * h.hx, 0, h.z + h.hz], [h.x + s * h.hx, 11, h.z + h.hz], [h.x + s * h.hx, 11, h.z - h.hz]], [0.5, 0.5, 0.47], Mat.Ribbed, [s, 0, 0]);
  words.text("HANGAR 2", [h.x, 14.1, h.z + h.hz + 0.05], [1, 0, 0], [0, 1, 0], 2.4, C.navy, 0, 1);
  for (const x of [-36, -12, 12, 36]) m.box(h.x + x, h.z + h.hz + 1.7, 0.4, 0.2, 10.9, 11.15, [8, 6.6, 4.6], Mat.Glow), lampAt(L, h.x + x, 11, h.z + h.hz + 2, 1.2);

  // Freight: flat-roofed, dock doors on the field side, canopies.
  for (const [i, r] of SHEDS.entries()) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, hx = (r.x1 - r.x0) / 2, hz = (r.z1 - r.z0) / 2;
    m.box(cx, cz, hx, hz, 0, 15, i ? [0.4, 0.42, 0.44] : [0.5, 0.49, 0.45], Mat.Ribbed, true, C.navy, Mat.Paint);
    m.box(cx, cz, hx + 0.15, hz + 0.15, 13.6, 15.5, C.navy, Mat.Paint);
    m.box(cx, r.z1 + 3, hx, 3, 6.4, 6.8, STEEL, Mat.Steel);
    for (let x = r.x0 + 9; x < r.x1 - 5; x += 13) {
      const open = (x * 7) % 3 < 1;
      m.box(x, r.z1 + 0.06, 3.6, 0.05, 0, 5, open ? [0.75, 0.5, 0.27] : [0.55, 0.55, 0.53], open ? Mat.Glow : Mat.Ribbed);
      m.box(x + 5.3, r.z1 + 0.2, 0.3, 0.15, 5.4, 5.7, [6, 4.6, 2.8], Mat.Glow);
    }
    for (let x = r.x0 + 14; x < r.x1; x += 34) m.box(x, cz, 3, 2.4, 15, 17, STEEL, Mat.Steel);
    words.text(i ? "IDLEWILD FREIGHT" : "NIGHTJAR CARGO", [cx, 10.2, r.z1 + 0.05], [1, 0, 0], [0, 1, 0], 3, i ? C.white : C.navy, 0, 1);
  }
  // Fire station: three red doors towards the taxiway.
  const F = FIRE;
  m.box(F.x, F.z, 30, 13, 0, 7.5, [0.36, 0.16, 0.1], Mat.Brick, true, [0.45, 0.45, 0.42], Mat.Roof);
  m.box(F.x - 26, F.z - 4, 3.6, 3.6, 7.5, 17, [0.36, 0.16, 0.1], Mat.Brick, true);
  for (const y of [9.4, 13]) for (const s of [-1, 1]) m.box(F.x - 26, F.z - 4 + s * 3.62, 1.1, 0.05, y, y + 2.2, C.dark, Mat.Paint), m.box(F.x - 26 + s * 3.62, F.z - 4, 0.05, 1.1, y, y + 2.2, C.dark, Mat.Paint);
  m.box(F.x - 26, F.z - 4, 3.9, 3.9, 16.9, 17.6, CONC, Mat.Concrete);
  m.box(F.x, F.z, 30.3, 13.3, 7.5, 8.2, CONC, Mat.Concrete);
  for (const k of [-1, 0, 1]) m.box(F.x + 4 + k * 13, F.z + 13.08, 4.6, 0.08, 0, 5.4, [0.45, 0.03, 0.02], Mat.Ribbed);
  words.text("FIRE  RESCUE  4", [F.x + 4, 6.4, F.z + 13.05], [1, 0, 0], [0, 1, 0], 1.1, C.white);
  for (const [x, a] of [[4, -1.57], [17, -1.62]]) m.at(F.x + x, Y, F.z + 24, a), tender(m);
  m.at(0, Y, 0);
  // Workshops west of the hangar, brick, saw-tooth roofs with north light.
  for (const [x, z, n] of [[6590, 2300, 6], [6590, 2352, 4]] as const) {
    m.box(x, z, n * 7, 15, 0, 7, [0.34, 0.17, 0.11], Mat.Brick, true);
    for (let i = 0; i < n; i++) {
      const a = x - n * 7 + i * 14;
      m.face([[a + 14, 7, z - 15], [a + 14, 7, z + 15], [a, 11.5, z + 15], [a, 11.5, z - 15]], [0.38, 0.38, 0.37], Mat.Ribbed, [0.3, 1, 0]);
      m.face([[a, 7, z - 15], [a, 11.5, z - 15], [a, 11.5, z + 15], [a, 7, z + 15]], GLASS, Mat.Glass, [-1, 0, 0]);
      for (const s of [-1, 1]) m.face([[a, 7, z + s * 15], [a + 14, 7, z + s * 15], [a, 11.5, z + s * 15]], [0.34, 0.17, 0.11], Mat.Brick, [0, 0, s]);
      for (const s of [-1, 1]) m.box(a + 7, z + s * 15.03, 4.4, 0.04, 2, 5.4, C.dark, Mat.Pane);
    }
  }
  words.text("IDLEWILD ENGINE WORKS", [6590, 6.3, 2367.1], [1, 0, 0], [0, 1, 0], 0.95, C.white);
}

/** Fuel farm, radar, windsocks, floodlight masts, taxiway signs. */
export function fittings(m: Smith, words: Smith, L: Lamp[]) {
  m.at(0, Y, 0);
  words.at(0, Y, 0);
  for (let i = 0; i < 6; i++) {
    const x = FUEL.x + (i % 3) * 34, z = FUEL.z + (i < 3 ? -17 : 17);
    m.lathe([x, 0, z], 1, [[0, 12.4], [12.6, 12.4], [13, 12.1], [15, 0.4]], [0.62, 0.62, 0.59], Mat.Paint, 36);
    for (const y of [4.2, 8.4]) m.lathe([x, y, z], 1, [[0, 12.4], [0.1, 12.5], [0.2, 12.4]], STEEL, Mat.Steel, 36);
    // The stair that winds up its side.
    for (let k = 0; k < 14; k++) {
      const a = 0.6 + k * 0.1, b = a + 0.1;
      m.beam([x + Math.cos(a) * 12.9, k * 0.93, z + Math.sin(a) * 12.9], [x + Math.cos(b) * 12.9, (k + 1) * 0.93, z + Math.sin(b) * 12.9], 0.8, 0.12, STEEL, Mat.Steel);
      m.beam([x + Math.cos(a) * 13.3, k * 0.93 + 1, z + Math.sin(a) * 13.3], [x + Math.cos(b) * 13.3, (k + 1) * 0.93 + 1, z + Math.sin(b) * 13.3], 0.06, 0.06, C.yellow, Mat.Paint, true);
    }
    m.solid(x, z, 11, 11, 0, 13.6);
    if (i === 1) words.text("IDLEWILD", [x, 8.4, z - 12.6], [-1, 0, 0], [0, 1, 0], 2.4, C.navy, 0, 1);
  }
  for (const z of [-34, 34]) m.box(FUEL.x + 34, FUEL.z + z, 54, 0.25, 0, 1.4, CONC, Mat.Concrete, true);
  for (const x of [-20, 88]) m.box(FUEL.x + x, FUEL.z, 0.25, 34, 0, 1.4, CONC, Mat.Concrete, true);
  // Radar: a lattice tower; the dish goes round in the shader.
  const R = RADAR;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    m.beam([R.x + a * 4, 0, R.z + b * 4], [R.x + a * 2, 22, R.z + b * 2], 0.4, 0.4, STEEL, Mat.Steel, true);
    for (let k = 0; k < 4; k++) {
      const w = (y: number) => 4 - (2 * y) / 22, y0 = k * 5.5, y1 = y0 + 5.5, c = a === b ? [-a, b] : [a, -b];
      m.beam([R.x + a * w(y0), y0, R.z + b * w(y0)], [R.x + c[0] * w(y1), y1, R.z + c[1] * w(y1)], 0.16, 0.16, STEEL, Mat.Steel, true);
      m.beam([R.x + a * w(y1), y1, R.z + b * w(y1)], [R.x + c[0] * w(y1), y1, R.z + c[1] * w(y1)], 0.16, 0.16, STEEL, Mat.Steel, true);
    }
  }
  m.box(R.x, R.z, 3, 3, 22, 22.4, STEEL, Mat.Steel);
  m.drum(R.x, R.z, 0.7, 0.6, 22.4, 24.4, SHELL, Mat.Paint, 12);
  m.at(R.x, Y + 24.4, R.z);
  m.turning = true;
  m.loft(Array.from({ length: 9 }, (_, i) => Array.from({ length: 5 }, (_, j): V3 => {
    const x = (i / 8 - 0.5) * 12, y = (j / 4 - 0.5) * 3.4;
    return [x, 1.9 + y, 1.1 - (x * x) / 22 - (y * y) / 8];
  })), [0.5, 0.17, 0.03], Mat.Paint, false);
  m.beam([0, 0, 0], [0, 1.6, 0.4], 0.5, 0.5, SHELL, Mat.Steel);
  m.beam([0, 0.3, 0], [0, 1.2, -3.6], 0.32, 0.32, SHELL, Mat.Steel);
  m.box(0, -3.6, 0.7, 0.3, 1.1, 1.7, SHELL, Mat.Steel);
  m.turning = false;
  m.at(0, Y, 0);
  m.box(R.x + 12, R.z, 5, 3.4, 0, 3.6, SHELL, Mat.Ribbed, true);
  m.solid(R.x, R.z, 3.2, 3.2, 0, 26);
  m.beam([R.x + 2.8, 22.4, R.z + 2.8], [R.x + 2.8, 23.2, R.z + 2.8], 0.08, 0.08, STEEL);
  L.push({ x: R.x + 2.8, y: Y + 23.3, z: R.z + 2.8, c: [9, 0.5, 0.25], size: 2, type: 1, phase: 0.6 });

  // Windsocks: orange and white, standing out east of south-east in the evening breeze.
  for (const [x, z] of [[5760, 2742], [8240, 2742], [6968, 2520]]) {
    m.beam([x, 0, z], [x, 7, z], 0.14, 0.14, C.white, Mat.Paint, true);
    for (let k = 0; k < 5; k++) m.loft([0, 1].map((e) => Array.from({ length: 10 }, (_, j): V3 => {
      const s = k + e, r = 0.5 - s * 0.06, g = (j / 10) * Math.PI * 2, bx = x + s * 0.78, by = 6.7 - s * s * 0.045;
      return [bx, by + Math.cos(g) * r, z + s * 0.2 + Math.sin(g) * r];
    })), k % 2 ? C.white : [0.7, 0.2, 0.02], Mat.Paint);
  }
  // Floodlight masts round the aprons.
  for (const [x, z] of [[7084, 2352], [7243, 2350], [7354, 2350], [7490, 2350], [7625, 2350], [7737, 2350], [7846, 2352], [6812, 2368], [6970, 2368], [6974, 2512], [5664, 2408], [5906, 2408], [6236, 2410], [6440, 2592]]) {
    m.lathe([x, 0, z], 1, [[0, 0.42], [28, 0.2]], STEEL, Mat.Steel, 10);
    m.box(x, z, 1.9, 0.12, 27.4, 27.7, STEEL, Mat.Steel);
    for (const k of [-1.4, -0.5, 0.5, 1.4]) m.face([[x + k - 0.36, 27.7, z + 0.3], [x + k + 0.36, 27.7, z + 0.3], [x + k + 0.36, 28.3, z + 0.05], [x + k - 0.36, 28.3, z + 0.05]], [11, 9.4, 7], Mat.Glow, [0, -0.5, 1]);
    m.solid(x, z, 0.4, 0.4, 0, 28);
    lampAt(L, x, 28, z + 0.4, 2.4, 3);
  }
  // Taxiway signs: black on yellow says where to, yellow on black where you are, white on red is a runway.
  const sign = (x: number, z: number, parts: readonly [string, "to" | "at" | "runway"][], way: 1 | -1) => {
    // `way` 1: read looking north, −1: looking south.
    let w = 0;
    const size = parts.map(([t]) => 0.7 + t.length * 0.42);
    const all = size.reduce((a, b) => a + b, 0);
    // Frangible, like the real ones: a ship that lands wide takes no harm.
    m.box(x, z, all / 2 + 0.06, 0.13, 0.35, 1.45, C.dark, Mat.Paint);
    for (const e of [-0.35, 0.35]) m.box(x + all * e, z, 0.05, 0.05, 0, 0.35, STEEL, Mat.Steel);
    parts.forEach(([t, k], i) => {
      const cx = x + way * (-all / 2 + w + size[i] / 2), bg: RGB = k === "to" ? [1.1, 0.62, 0.03] : k === "at" ? [0.02, 0.02, 0.02] : [0.85, 0.03, 0.02];
      m.face([[-1, 0.4], [1, 0.4], [1, 1.4], [-1, 1.4]].map(([a, y]): V3 => [cx + (a * size[i]) / 2, y, z + way * 0.135]), bg, Mat.Glow, [0, 0, way]);
      words.text(t, [cx, 0.86, z + way * 0.15], [way, 0, 0], [0, 1, 0], 0.62, k === "to" ? [0.01, 0.01, 0.01] : k === "at" ? [0.9, 0.55, 0.04] : [0.9, 0.9, 0.86], k === "to" ? 0 : 1.2);
      w += size[i];
    });
  };
  for (const [i, x] of LINKS.entries()) {
    sign(x - 19, RUNWAY.z - HOLD - 1, [["9L-27R", "runway"]], -1);
    sign(x + 18, RUNWAY.z - 44, [[`A${i + 1}`, "at"], ["A >", "to"]], 1);
    sign(x + 19, TAXI.z + 20, [["A", "at"], [`A${i + 1} ^`, "to"]], -1);
  }
  sign(PAD.x - 19, TAXI.z - 20, [["A", "at"], ["PAD ^", "to"]], 1);
  sign(PAD.x + 20, PAD_SLAB.z1 + 6, [["PAD", "at"], ["< HANGAR 1", "to"]], 1);
  sign(7178, TAXI.z - 22, [["GATES 20-34 ^", "to"]], 1);
  sign(5776, TAXI.z - 22, [["CARGO ^", "to"]], 1);
}

/** The bay pier with the pad's approach lights, and the frangible masts on the way to it. */
export function approach(m: Smith, h: HeightField) {
  m.at(0, 0, 0);
  const x = PIER.x, top = PIER.top, TIMBER: RGB = [0.25, 0.21, 0.17];
  for (let z = PIER.z0; z < PIER.z1; z += 60) m.box(x, Math.min(z + 30, (z + PIER.z1) / 2), 1.3, Math.min(30, (PIER.z1 - z) / 2), top - 0.35, top, TIMBER, Mat.Wood);
  m.solid(x, (PIER.z0 + PIER.z1) / 2, 1.3, (PIER.z1 - PIER.z0) / 2, top - 0.6, top);
  for (const s of [-1.2, 1.2]) for (const y of [0.55, 1.05]) m.beam([x + s, top + y, PIER.z0], [x + s, top + y, PIER.z1], 0.05, 0.05, STEEL, Mat.Steel, true);
  for (let z = PIER.z0 + 5; z <= PIER.z1; z += 15) for (const s of [-1.1, 1.1]) {
    m.beam([x + s * 1.35, -7, z], [x + s, top - 0.2, z], 0.42, 0.42, TIMBER, Mat.Wood);
    m.beam([x + s, top, z], [x + s, top + 1.05, z], 0.05, 0.05, STEEL, Mat.Steel, true);
    if (s > 0) m.beam([x - 1.2, 0.6, z], [x + 1.2, top - 0.5, z], 0.14, 0.24, TIMBER, Mat.Wood);
  }
  for (let z = RUNWAY.z + 60; z <= PIER.z1; z += 30) {
    const y = approachTop(z, h) - 0.12, w = z === crossbar() ? 14 : 2.4, foot = z > PIER.z0 ? top : h.heightAt(x, z);
    m.beam([x - w, y, z], [x + w, y, z], 0.14, 0.14, C.orange, Mat.Paint, true);
    for (const e of w > 5 ? [-12, -6, -1.6, 1.6, 6, 12] : [-1.6, 1.6]) m.beam([x + e, z > PIER.z0 && Math.abs(e) > 2 ? -6 : foot, z], [x + e, y, z], 0.12, 0.12, C.orange, Mat.Paint, true);
  }
  // A boat landing at the seaward end.
  m.box(x, PIER.z1 + 3, 5, 4, top - 0.5, top, TIMBER, Mat.Wood, true);
  for (const a of [-4.4, 4.4]) for (const b of [0, 6]) m.beam([x + a, -7, PIER.z1 + b], [x + a, top + 0.9, PIER.z1 + b], 0.5, 0.5, TIMBER, Mat.Wood);
}

/** Ground crew's vehicles at the stands, freight at the sheds, cars in the car parks, buses at the kerb. */
export async function traffic(m: Smith, parked: Smith, tyres: Smith, L: Lamp[], breathe: () => Promise<void>) {
  const rand = mulberry32(31), put = (x: number, z: number, a: number) => m.at(x, Y, z, a), N = Math.PI / 2;
  for (const [i, s] of STANDS.entries()) {
    const spec = SPECS[s.kind], wide = s.kind === "wide", side = s.x + spec.r;
    if (s.airline < 0) {
      put(s.x + 8, 2380, N * 0.96), carts(m, 3, 50 + i);
      put(s.x - 9, 2384, -N), tug(m);
      continue;
    }
    // Everything that serves a jet stands on its right (east): the bridge is on the left.
    put(side + 5.6, STOP_Z + spec.length * 0.17, Math.PI), catering(m, [C.red, C.navy, C.green][i % 3]);
    put(side + 4.4, STOP_Z + spec.length * 0.3, Math.PI), loader(m);
    put(side + 9.4, STOP_Z + spec.length * 0.27, N), carts(m, wide ? 4 : 2, 9 + i * 7);
    put(s.x, STOP_Z - 9, -N), tug(m);
    put(s.x + (wide ? 25 : 16), STOP_Z + spec.length * 0.62, -N * 0.9), bowser(m);
    m.at(0, Y, 0);
    for (const k of [-1, 1]) cone(m, s.x + (k * spec.span) / 2 - k, STOP_Z + spec.wing.x + (spec.span / 2) * spec.wing.sweep), cone(m, s.x + k * 3, STOP_Z - 2);
  }
  for (const [x, z, a] of [[5744, 2412, 0.2], [5852, 2412, 0], [5960, 2414, 0.1]] as const) put(x, z, a), dollies(m, 6);
  put(5925, 2452, -N), bowser(m);
  put(5815, 2447, Math.PI), loader(m);
  put(5752, 2438, 2.6), pickup(m, C.yellow);
  put(6990, 2596.5, 0), pickup(m, C.yellow);
  put(7420, 2593, Math.PI), pickup(m, C.white);
  put(7690, 2597, 0), carts(m, 4, 3);
  put(8215, 2645, 0.1), pickup(m, C.yellow);
  // By the pad: the crew's follow-me car, stairs that no longer fit anything.
  put(6826, 2386, -0.4), pickup(m, C.yellow);
  put(6839, 2383, 0.15), tug(m);
  put(6955, 2387, 2.4), stairs(m, 3.4);
  put(6936, 2376, 0.05), carts(m, 2, 77);
  // Behind the hangar.
  for (const [i, z] of [2449.4, 2452.1, 2460.1].entries()) put(6722.8, z, Math.PI * (i % 2)), saloon(m, [C.navy, C.red, C.white][i], i === 1 ? 0.25 : 0);
  // The kerb.
  put(7440, DRIVE_Z + 4.6, Math.PI), bus(m, C.blue);
  put(7560, DRIVE_Z + 4.6, Math.PI), bus(m, C.green);
  const paint: RGB[] = [[0.5, 0.5, 0.49], [0.03, 0.03, 0.034], [0.18, 0.19, 0.2], [0.33, 0.34, 0.35], [0.25, 0.02, 0.02], [0.02, 0.05, 0.13], [0.42, 0.4, 0.33], [0.03, 0.08, 0.06]];
  m.at(0, Y, 0);
  await breathe();
  for (const p of CAR_PARKS) for (const z of [2219, 2241, 2263]) {
    for (let i = 0; i < 80; i++) for (const row of [0, 1]) {
      // Full near the terminal, thinner away from it.
      if (rand() > 0.42 + (z - 2219) * 0.009) continue;
      const x = p.x0 + 4.35 + i * 2.7 + (rand() - 0.5) * 0.3, at = z + 2.8 + row * 5.5 + (rand() - 0.5) * 0.4, turn = (row ? -N : N) + (rand() - 0.5) * 0.04;
      parked.at(x, Y, at, turn);
      tyres.at(x, Y, at, turn);
      saloon(parked, paint[Math.floor(rand() * rand() * 8)], rand() > 0.55 ? 0.28 : 0, tyres);
    }
    await breathe();
  }
  for (const p of CAR_PARKS) for (const z of [2235.5, 2257.5]) for (let x = p.x0 + 14; x < p.x1; x += 28) {
    m.lathe([x, 0, z], 1, [[0, 0.13], [9, 0.07]], STEEL, Mat.Steel, 8);
    m.beam([x, 9, z - 0.9], [x, 9, z + 0.9], 0.2, 0.1, C.dark, Mat.Paint);
    lampAt(L, x, 8.8, z, 0.9, 1.7);
  }
  for (let x = 6330; x < 7850; x += 44) {
    m.lathe([x, 0, DRIVE_Z - 8.4], 1, [[0, 0.14], [9, 0.07]], STEEL, Mat.Steel, 8);
    m.beam([x, 9, DRIVE_Z - 8.4], [x, 9.3, DRIVE_Z - 6], 0.08, 0.08, STEEL, Mat.Steel);
    lampAt(L, x, 9.2, DRIVE_Z - 6, 0.9, 1.9);
  }
}
