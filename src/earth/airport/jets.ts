import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry } from "three";
import { JETS, Y, type Kind } from "./plan";
import { Mat, Smith, type RGB, type V3 } from "./smith";
import type { Lamp } from "./lamps";
import type { AirlineJet } from "./operations";
import { Detail } from "./lod";

/** Main numbers of a jet (m). Nose tip at x = 0, everything else aft of it at −x; ground at y = 0. */
export interface JetSpec {
  length: number;
  /** Fuselage radius, and how much taller than wide it is. */
  r: number;
  tall: number;
  /** Height of its axis. */
  axis: number;
  span: number;
  /** Wing: leading edge at the root (from the nose), chord at root, kink and tip, sweep of the leading edge (tan), dihedral (tan). */
  wing: { x: number; root: number; kink: number; tip: number; sweep: number; rise: number; y: number };
  /** Engines: distance out, radius, length; how far their face is ahead of the wing's edge. */
  engines: readonly { z: number; r: number; l: number; ahead: number }[];
  fin: { h: number; root: number; tip: number; sweep: number };
  tail: { span: number; root: number; tip: number };
  gear: { nose: number; main: number; track: number; wheels: number; wheel: number };
  /** An upper deck: how far aft it runs. */
  hump?: number;
  winglet: number;
}
/** After Boeing's airport-planning tables: a 63 m twin, a 39 m twin, a 70 m four-engined freighter. */
export const SPECS: Record<Kind, JetSpec> = {
  wide: {
    length: 62.8, r: 2.88, tall: 1.03, axis: 4.75, span: 60, wing: { x: 20.5, root: 12.4, kink: 7.2, tip: 1.6, sweep: 0.66, rise: 0.115, y: -1.75 },
    engines: [{ z: 9.9, r: 1.85, l: 6.2, ahead: 3.9 }], fin: { h: 9.6, root: 8.6, tip: 3.1, sweep: 0.82 }, tail: { span: 19.8, root: 5.6, tip: 1.7 }, gear: { nose: 6.2, main: 30.6, track: 4.9, wheels: 2, wheel: 0.68 }, winglet: 1.5,
  },
  narrow: {
    length: 39.5, r: 1.95, tall: 1.06, axis: 3.55, span: 35.8, wing: { x: 13.2, root: 7.6, kink: 4.6, tip: 1.5, sweep: 0.53, rise: 0.1, y: -1.15 },
    engines: [{ z: 5.2, r: 1.12, l: 4.1, ahead: 2.7 }], fin: { h: 6.9, root: 6.2, tip: 1.9, sweep: 0.78 }, tail: { span: 14.3, root: 3.7, tip: 1.2 }, gear: { nose: 4.2, main: 19.6, track: 2.9, wheels: 1, wheel: 0.56 }, winglet: 2.5,
  },
  freighter: {
    length: 70.6, r: 3.25, tall: 1.06, axis: 5.2, span: 64.4, wing: { x: 19.5, root: 15.2, kink: 9.2, tip: 3.8, sweep: 0.86, rise: 0.12, y: -1.9 },
    engines: [{ z: 11.7, r: 1.4, l: 5.6, ahead: 4.6 }, { z: 21, r: 1.4, l: 5.6, ahead: 4.6 }], fin: { h: 10.2, root: 10.8, tip: 3.9, sweep: 0.95 }, tail: { span: 22.2, root: 7, tip: 2 }, gear: { nose: 7.8, main: 33, track: 5.4, wheels: 2, wheel: 0.62 }, hump: 27, winglet: 1.8,
  },
};
/** Airlines (all invented): tail, second colour, name. 3 flies cargo. */
export const AIRLINES: readonly { tail: RGB; second: RGB; name: string }[] = [
  { tail: [0.012, 0.04, 0.17], second: [0.75, 0.3, 0.03], name: "Great Circle" },
  { tail: [0.36, 0.02, 0.03], second: [0.42, 0.4, 0.36], name: "Kittiwake" },
  { tail: [0.0, 0.17, 0.16], second: [0.5, 0.52, 0.5], name: "Meridian & Bay" },
  { tail: [0.05, 0.045, 0.07], second: [0.62, 0.5, 0.06], name: "NIGHTJAR CARGO" },
];
const METAL: RGB = [0.5, 0.51, 0.52], WING: RGB = [0.5, 0.51, 0.52], DARK: RGB = [0.02, 0.02, 0.022], TYRE: RGB = [0.018, 0.018, 0.018], STRUT: RGB = [0.55, 0.55, 0.54];

/** An aerofoil section, trailing edge to nose to trailing edge: [aft fraction, height fraction]. */
const FOIL = [[1, 0], [0.75, 0.045], [0.45, 0.078], [0.2, 0.072], [0.06, 0.042], [0, 0], [0.06, -0.026], [0.2, -0.04], [0.45, -0.036], [0.75, -0.012]] as const;

function build(s: JetSpec): Smith {
  const m = new Smith(), { r, length: L, axis } = s, sides = 28;
  // Fuselage: nose, barrel, a tail cone that sweeps up. x measured aft.
  const nose = r * 2.5, cone = L * 0.33, stations: number[] = [];
  for (let i = 0; i <= 10; i++) stations.push(nose * (i / 10) ** 1.9);
  for (let x = nose + 4; x < L - cone; x += 5) stations.push(x);
  for (let i = 0; i <= 9; i++) stations.push(L - cone + cone * (i / 9));
  const belly = -r * s.tall * 0.42;
  const rings = stations.map((x) => {
    const n = Math.min(1, x / nose), t = Math.max(0, (x - (L - cone)) / cone);
    const k = Math.min(1, (1 - (1 - n) ** 2.1) ** 0.62) * (1 - t ** 1.7 * 0.93);
    // The nose droops, the tail rises.
    const y = axis - r * 0.34 * (1 - n) ** 2 + r * 0.72 * t ** 1.8;
    // The upper deck.
    const hump = s.hump ? r * 0.52 * Math.min(1, Math.max(0, (x - 1.5) / 6)) * (1 - Math.max(0, Math.min(1, (x - s.hump + 7) / 9)) ** 2 * (3 - 2 * Math.max(0, Math.min(1, (x - s.hump + 7) / 9)))) : 0;
    return Array.from({ length: sides }, (_, j): V3 => {
      const a = (j / sides) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
      return [-x, y + c * r * s.tall * k + (c > 0 ? hump * c ** 0.7 : 0), q * r * k * (c > 0 && hump ? 1 - 0.25 * (hump / r) * c : 1)];
    });
  });
  m.loft(rings, [L, belly, r], Mat.Hull, true, (i, j) => [stations[i], rings[i][j % rings[i].length][1] - axis]);
  // Where wing meets belly.
  const w = s.wing;
  m.loft([-0.5, 0, 2, w.root * 0.5, w.root + 1, w.root + 4, w.root + 5].map((d, i) => {
    const k = [0.02, 0.35, 0.8, 1, 0.9, 0.4, 0.02][i];
    return Array.from({ length: 12 }, (_, j): V3 => {
      const a = (j / 12) * Math.PI * 2;
      return [-(w.x + d), axis + w.y * 0.82 + Math.cos(a) * r * 0.52 * k, Math.sin(a) * r * 1.02 * (0.5 + 0.5 * k) * (k < 0.05 ? 0.1 : 1)];
    });
  }), WING, Mat.Gloss);
  /** A lifting surface from sections: leading edge x (aft), y, z, chord, thickness, upright (fins). */
  const surface = (secs: readonly { x: number; y: number; z: number; c: number; t: number; up?: number }[], mat: Mat, col: RGB) => {
    m.loft(secs.map((q) => FOIL.map(([a, h]): V3 => {
      const th = h * q.t * q.c, u = q.up ?? 0;
      return [-(q.x + a * q.c), q.y + th * (1 - u), q.z + th * u];
    })), col, mat, true, (i, j) => [i / (secs.length - 1), FOIL[j % FOIL.length][0]]);
    const e = secs[secs.length - 1];
    m.face(FOIL.map(([a, h]): V3 => [-(e.x + a * e.c), e.y + h * e.t * e.c * (1 - (e.up ?? 0)), e.z + h * e.t * e.c * (e.up ?? 0)]), col, mat);
  };
  const half = s.span / 2, kinkZ = half * 0.34, y0 = axis + w.y, edge = (z: number) => w.x + (z - r * 0.6) * w.sweep, high = (z: number) => y0 + Math.max(0, z - r * 0.6) * w.rise + (z / half) ** 2 * half * 0.02;
  for (const side of [-1, 1]) {
    const cuts = [r * 0.6, kinkZ * 0.6, kinkZ, half * 0.55, half * 0.78, half * 0.96];
    const chord = (z: number) => (z < kinkZ ? w.root + (w.kink - w.root) * ((z - r * 0.6) / (kinkZ - r * 0.6)) : w.kink + (w.tip - w.kink) * ((z - kinkZ) / (half - kinkZ)));
    const secs = cuts.map((z, i) => ({ x: edge(z), y: high(z), z: z * side, c: chord(z), t: 1.35 - 0.09 * i }));
    // Winglet: the tip turns up and back.
    const tip = secs[secs.length - 1];
    secs.push({ x: tip.x + 0.9, y: tip.y + s.winglet * 0.18, z: half * side, c: tip.c * 0.86, t: 0.9 }, { x: tip.x + 0.9 + s.winglet * 0.95, y: tip.y + s.winglet, z: (half + s.winglet * 0.22) * side, c: tip.c * 0.42, t: 0.9 });
    surface(secs, Mat.Gloss, WING);
    // Flap track fairings.
    for (const f of [0.24, 0.42, 0.6, 0.76]) {
      const z = half * f, c = chord(z), x = edge(z) + c * 0.72;
      m.lathe([-(x + c * 0.45), high(z) - 0.14, z * side], 0, [[0, 0.02], [c * 0.2, 0.17], [c * 0.42, 0.2], [c * 0.6, 0.03]], WING, Mat.Gloss, 6);
    }
    for (const e of s.engines) {
      const x = edge(e.z) - e.ahead, y = high(e.z) - e.r * 1.12 - 0.25, z = e.z * side, R = e.r;
      // Cowling: lip, barrel, taper to the fan nozzle; then core and plug. The fan sits back inside.
      m.lathe([-x, y, z], 0, [[-0.55, R * 0.86], [0.02, R * 0.9], [0.1, R * 0.96], [0, R * 1.02], [-0.35, R * 1.07], [-e.l * 0.35, R * 1.12], [-e.l * 0.62, R * 1.04], [-e.l * 0.78, R * 0.9]], [1, 1, 1], Mat.Nacelle, 22);
      m.lathe([-x, y, z], 0, [[-e.l * 0.72, R * 0.66], [-e.l * 0.95, R * 0.5], [-e.l * 1.02, R * 0.44]], METAL, Mat.Steel, 18);
      m.lathe([-x, y, z], 0, [[-e.l * 0.95, R * 0.34], [-e.l * 1.2, 0.03]], METAL, Mat.Steel, 14);
      m.disc([-x - e.l * 0.74, y, z], 0, R * 0.95, DARK, Mat.Rubber, 18, -1);
      m.disc([-x - 0.6, y, z], 0, R * 0.87, DARK, Mat.Rubber, 22, 1);
      m.lathe([-x, y, z], 0, [[-0.56, R * 0.3], [-0.3, R * 0.2], [-0.05, 0.02]], [0.3, 0.3, 0.31], Mat.Gloss, 14);
      for (let b = 0; b < 18; b++) {
        const a = (b / 18) * Math.PI * 2, a1 = a + 0.2;
        m.face([[-x - 0.58, y + Math.cos(a) * R * 0.28, z + Math.sin(a) * R * 0.28], [-x - 0.58, y + Math.cos(a) * R * 0.86, z + Math.sin(a) * R * 0.86], [-x - 0.42, y + Math.cos(a1) * R * 0.86, z + Math.sin(a1) * R * 0.86], [-x - 0.48, y + Math.cos(a1) * R * 0.28, z + Math.sin(a1) * R * 0.28]], [0.16, 0.16, 0.17], Mat.Steel, [1, 0, 0]);
      }
      // Pylon.
      m.hexa([[-(x + 1.1), y + R, z - 0.16], [-(x + 1.1), y + R, z + 0.16], [-(x + e.l + 1.4), y + R * 0.75, z + 0.16], [-(x + e.l + 1.4), y + R * 0.75, z - 0.16]], [[-(x + e.ahead * 0.9), high(e.z) + 0.1, z - 0.16], [-(x + e.ahead * 0.9), high(e.z) + 0.1, z + 0.16], [-(x + e.ahead + 3.6), high(e.z), z + 0.16], [-(x + e.ahead + 3.6), high(e.z), z - 0.16]], WING, Mat.Gloss);
    }
    // Tailplane.
    const T = s.tail, tx = L - T.root - s.length * 0.035, ty = axis + r * 0.62;
    surface([0, 0.5, 1].map((t) => ({ x: tx + t * (T.span / 2) * 0.72, y: ty + t * T.span * 0.045, z: (r * 0.25 + t * (T.span / 2 - r * 0.25)) * side, c: T.root + (T.tip - T.root) * t, t: 1 })), Mat.Gloss, WING);
    // aFat.x tags retractable parts for the jet vertex shader.
    m.turning = true;
    // Main gear.
    const G = s.gear;
    for (let i = 0; i < G.wheels; i++) for (const o of [-0.45, 0.45]) {
      const x = -(G.main + (i - (G.wheels - 1) / 2) * G.wheel * 2.2);
      m.lathe([x, G.wheel, G.track * side + o - 0.19], 2, [[0, G.wheel * 0.7], [0.06, G.wheel], [0.32, G.wheel], [0.38, G.wheel * 0.7]], TYRE, Mat.Rubber, 14);
      m.disc([x, G.wheel, G.track * side + o + Math.sign(o) * 0.2], 2, G.wheel * 0.55, STRUT, Mat.Gloss, 12, Math.sign(o));
    }
    m.beam([-G.main, G.wheel, G.track * side], [-G.main + 0.3, axis - r * 0.4, G.track * side * 0.92], 0.34, 0.34, STRUT, Mat.Gloss);
    m.beam([-G.main, G.wheel * 2.2, G.track * side], [-G.main, axis - r * 0.55, r * 0.6 * side], 0.16, 0.16, STRUT, Mat.Gloss);
    m.box(-G.main, G.track * side + 0.62 * side, 1.1, 0.04, G.wheel * 1.9, axis - r * 0.6, [0.6, 0.6, 0.59], Mat.Gloss);
    m.turning = false;
    m.disc([-(w.x + 1.5), y0 + 0.2, side * (r * 1.05)], 2, 0.16, [3, 2.8, 2.4], Mat.Glow, 8, side);
  }
  const F = s.fin, fx = L - F.root - s.length * 0.05, fy = axis + r * 0.86;
  surface([0, 0.12, 0.5, 1].map((t) => ({ x: fx + t * F.h * F.sweep - (t === 0 ? F.root * 0.3 : 0), y: fy + t * F.h, z: 0, c: F.root + (F.tip - F.root) * t + (t === 0 ? F.root * 0.3 : 0), t: 1.05, up: 1 })), Mat.Fin, [1, 1, 1]);
  m.turning = true;
  // Nose gear.
  const G = s.gear;
  for (const o of [-0.26, 0.26]) m.lathe([-G.nose, G.wheel * 0.72, o - 0.11], 2, [[0, G.wheel * 0.5], [0.04, G.wheel * 0.72], [0.18, G.wheel * 0.72], [0.22, G.wheel * 0.5]], TYRE, Mat.Rubber, 12);
  m.beam([-G.nose, G.wheel * 0.7, 0], [-G.nose - 0.25, axis - r * 0.7, 0], 0.2, 0.2, STRUT, Mat.Gloss);
  for (const o of [-1, 1]) m.box(-G.nose - 0.1, o * 0.5, 0.95, 0.03, axis - r * 1.45, axis - r * 0.85, [0.6, 0.6, 0.59], Mat.Gloss);
  return m;
}

export interface Fleet {
  kind: Kind;
  geometry: InstancedBufferGeometry;
  detail: Detail;
  moving: AirlineJet[];
  update(): void;
}

/** One instanced geometry per type; `solid` and `words` go to the shared meshes. */
export async function buildJets(m: Smith, decals: Smith, lamps: Lamp[], services: readonly AirlineJet[], breathe: () => Promise<void>): Promise<Fleet[]> {
  const out: Fleet[] = [];
  for (const kind of Object.keys(SPECS) as Kind[]) {
    const list = JETS.filter((j) => j.kind === kind), s = SPECS[kind], shape = build(s), base = shape.geometry(), g = new InstancedBufferGeometry();
    await breathe();
    for (const [n, a] of Object.entries(base.attributes)) g.setAttribute(n, a);
    const moving = services.filter(j => j.kind === kind), count = list.length + moving.length;
    const at = new Float32Array(count * 4), tone = new Float32Array(count * 4), tone2 = new Float32Array(count * 4), flight = new Float32Array(count * 4);
    const place = new InstancedBufferAttribute(at, 4).setUsage(DynamicDrawUsage);
    const pose = new InstancedBufferAttribute(flight, 4).setUsage(DynamicDrawUsage);
    const update = () => {
      for (const [i, j] of moving.entries()) {
        const row = i + list.length;
        place.setXYZW(row, j.x, j.z, Math.cos(j.angle), Math.sin(j.angle));
        pose.setXYZW(row, j.y - Y, j.pitch, j.bank, j.gear);
      }
      place.needsUpdate = pose.needsUpdate = true;
    };
    for (const [i, j] of moving.entries()) {
      const row = list.length + i, a = AIRLINES[j.service.airline];
      tone.set([...a.tail, j.service.airline], row*4);
      tone2.set([...a.second, s.gear.main], row*4);
    }
    update();
    list.forEach((j, i) => {
      const a = AIRLINES[j.airline];
      at.set([j.x, j.z, Math.cos(j.angle), Math.sin(j.angle)], i * 4);
      tone.set([...a.tail, j.airline], i * 4);
      tone2.set([...a.second,s.gear.main], i * 4);
      flight[i*4+3] = 1;
      // Solid: the body in three lengths, and the wings as strips.
      m.at(j.x, Y, j.z, j.angle);
      const L = s.length, r = s.r;
      m.solid(-L * 0.42, 0, L * 0.38, r * 0.95, s.axis - r, s.axis + r * 0.95);
      m.solid(-L * 0.9, 0, L * 0.1, r * 0.4, s.axis, s.axis + r);
      m.solid(-L + s.fin.root * 0.6, 0, s.fin.root * 0.5, 0.35, s.axis + r * 0.8, s.axis + r * 0.86 + s.fin.h);
      m.solid(-L + s.tail.root * 0.7, 0, s.tail.root * 0.5, s.tail.span * 0.42, s.axis + r * 0.45, s.axis + r * 0.9);
      for (const side of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const z = r + ((k + 0.5) / 4) * (s.span / 2 - r), c = s.wing.root + (s.wing.tip - s.wing.root) * ((k + 0.4) / 4) ** 0.7;
          m.solid(-(s.wing.x + (z - r * 0.6) * s.wing.sweep + c * 0.5), z * side, c * 0.5, (s.span / 2 - r) / 8, s.axis + s.wing.y - 0.3 + z * s.wing.rise * 0.8, s.axis + s.wing.y + 0.4 + z * s.wing.rise);
        }
        for (const e of s.engines) m.solid(-(s.wing.x + (e.z - r * 0.6) * s.wing.sweep - e.ahead + e.l * 0.45), e.z * side, e.l * 0.5, e.r, 0.4, s.axis + s.wing.y);
        m.solid(-s.gear.main, s.gear.track * side, 1.3, 0.7, 0, s.axis - r);
        // Names on both flanks, a little proud of the curve.
        // Laid against the hull where it leans `lean` up, out by the sagitta of its curve.
        const cargo = j.airline === 3, size = cargo ? 2.1 : kind === "wide" ? 1.75 : 1.2, lean = cargo ? 0.5 : 0.62, out1 = Math.sqrt(1 - lean * lean), R = r + (size * size) / (5 * r) + 0.03;
        decals.at(j.x, Y, j.z, j.angle);
        decals.text(a.name, [-L * (cargo ? 0.36 : 0.24), s.axis + R * lean, side * R * out1], [side > 0 ? 1 : -1, 0, 0], [0, out1, -lean * side], size, a.tail, 0, cargo ? 1 : 2);
      }
      const world = (x: number, z: number) => ({ x: j.x + x * Math.cos(j.angle) + z * Math.sin(j.angle), z: j.z - x * Math.sin(j.angle) + z * Math.cos(j.angle) });
      const beacon = world(-L * 0.45, 0);
      lamps.push({ ...beacon, y: Y + s.axis + r + 0.2, c: [9, 0.5, 0.25], size: 1.6, type: 1, phase: i * 0.37 });
      for (const side of [-1, 1]) {
        const t = world(-(s.wing.x + (s.span / 2) * s.wing.sweep), (side * s.span) / 2);
        lamps.push({ ...t, y: Y + s.axis + s.wing.y + (s.span / 2) * s.wing.rise + 0.5, c: side > 0 ? [0.3, 6, 1.6] : [7, 0.4, 0.2], size: 0.9 });
      }
    });
    g.setAttribute("aAt", place);
    g.setAttribute("aFlight", pose);
    g.setAttribute("aTone", new InstancedBufferAttribute(tone, 4));
    g.setAttribute("aTone2", new InstancedBufferAttribute(tone2, 4));
    g.instanceCount = count;
    out.push({ kind, geometry: g, moving, update, detail: new Detail(g, shape.pieces, shape.indices, Uint16Array) });
    await breathe();
  }
  return out;
}
