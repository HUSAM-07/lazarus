import { mulberry32 } from "../../engine/noise";
import { FIELD } from "../layout";
import type { HeightField, SolidBox } from "../types";
import { Roof, Skin, type Part } from "./buildings";
import type { Light } from "./lights";
import { Mat, Mason, type RGB } from "./mason";
import { FIELD_ROAD_Z, type Ribbon } from "./roads";
import { AIRFIELD, BRIDGE, MARINA, PIER, PORT, STADIUM } from "./sites";

/** The one-off things: bridges, stadium, port, marina, pier, spaceport. */
export interface Structures {
  meshes: Mason[];
  /** Pieces drawn with the building shader, in world heights. */
  parts: (Part & { ground: number })[];
  solids: SolidBox[];
  lights: Light[];
  /** Moored and parked boats: x, z, heading, kind, scale. */
  moored: { x: number; z: number; angle: number; kind: Boat; scale: number }[];
}
export const enum Boat {
  Sail = 0,
  Yacht = 1,
  Cargo = 2,
  Ferry = 3,
  Cruise = 4,
}

const PALE: RGB = [0.62, 0.6, 0.55], CONCRETE: RGB = [0.42, 0.4, 0.36], STEEL: RGB = [0.5, 0.52, 0.55], DARK: RGB = [0.09, 0.09, 0.1], RED: RGB = [0.5, 0.07, 0.04], WHITE: RGB = [0.74, 0.73, 0.7];
const BOXES: RGB[] = [[0.42, 0.09, 0.05], [0.05, 0.16, 0.34], [0.5, 0.24, 0.05], [0.09, 0.26, 0.17], [0.5, 0.49, 0.46], [0.36, 0.05, 0.07], [0.12, 0.13, 0.16], [0.08, 0.3, 0.4]];

export function buildStructures(ribbons: Ribbon[], h: HeightField): Structures {
  const rand = mulberry32(515);
  const between = (a: number, b: number) => a + (b - a) * rand();
  const out: Structures = { meshes: [], parts: [], solids: [], lights: [], moored: [] };
  const red = (x: number, y: number, z: number) => out.lights.push({ x, y, z, r: 9, g: 0.5, b: 0.25, size: 2.6, type: 1, phase: rand(), dx: 0, dz: 0 });
  const lamp = (x: number, y: number, z: number, k = 1) => out.lights.push({ x, y, z, r: 5 * k, g: 3.4 * k, b: 1.9 * k, size: 2.4, type: 0, phase: 0, dx: 0, dz: 0 });
  const part = (o: Partial<Part> & Pick<Part, "x" | "z" | "hx" | "hz" | "y0" | "y1" | "skin" | "tint">, ground: number) =>
    out.parts.push({ angle: 0, roof: Roof.Pale, taper: 1, round: 0, bay: 3, floor: 4, lit: 0.3, seed: rand(), detail: false, solid: true, ground, ...o });

  // --- The Mouth Bridge: two needles, fans of stays, a slim deck.
  {
    const m = new Mason(), road = ribbons[3], n = road.pts.length, W = BRIDGE.width / 2;
    const angle = Math.atan2(-BRIDGE.dz, BRIDGE.dx);
    m.at(BRIDGE.x, 0, BRIDGE.z, angle);
    const local = road.pts.map((p) => ({ s: (p.x - BRIDGE.x) * BRIDGE.dx + (p.z - BRIDGE.z) * BRIDGE.dz, y: p.y }));
    const deckAt = (s: number) => {
      const i = Math.max(0, Math.min(n - 2, Math.floor(((s - local[0].s) / (local[n - 1].s - local[0].s)) * (n - 1))));
      const a = local[i], b = local[i + 1];
      return a.y + ((b.y - a.y) * (s - a.s)) / (b.s - a.s);
    };
    const ground = (s: number) => h.heightAt(BRIDGE.x + BRIDGE.dx * s, BRIDGE.z + BRIDGE.dz * s);
    for (let i = 0; i + 1 < n; i++) {
      const a = local[i], b = local[i + 1], s = (a.s + b.s) / 2;
      const low = deckAt(s) - ground(s) < 1.2;
      if (low) continue;
      const t = 2.3, k = W - 3.4;
      // Trapezoid girder: full width on top, narrow below.
      m.hexa([[a.s, a.y - t, -k], [b.s, b.y - t, -k], [b.s, b.y - t, k], [a.s, a.y - t, k]], [[a.s, a.y - 0.1, -W], [b.s, b.y - 0.1, -W], [b.s, b.y - 0.1, W], [a.s, a.y - 0.1, W]], PALE, Mat.Concrete);
      for (const z of [-W + 0.15, W - 0.15]) m.beam([a.s, a.y + 0.5, z], [b.s, b.y + 0.5, z], 0.3, 1.2, STEEL, Mat.Metal);
      m.solid(s, 0, (b.s - a.s) / 2 + 0.05, W, Math.min(a.y, b.y) - t, (a.y + b.y) / 2);
      if (i % 3 === 0) for (const z of [-W + 0.4, W - 0.4]) {
        m.beam([a.s, a.y, z], [a.s, a.y + 9, z], 0.22, 0.22, STEEL, Mat.Metal, true);
        const x = BRIDGE.x + BRIDGE.dx * a.s - BRIDGE.dz * z, zz = BRIDGE.z + BRIDGE.dz * a.s + BRIDGE.dx * z;
        lamp(x, a.y + 9, zz, 0.8);
      }
    }
    for (const side of [-1, 1]) {
      const s = side * BRIDGE.span, dy = deckAt(s), H = BRIDGE.pylon, waist = dy + 58;
      // Footing in the water, two legs that lean out to the deck and together above it, one needle.
      m.box(s, 0, 13, 27, -26, 4.5, CONCRETE, Mat.Concrete, true);
      for (const z of [-1, 1]) {
        const leg = (y0: number, z0: number, w0: number, y1: number, z1: number, w1: number) => {
          const r = (y: number, c: number, w: number) => [[s - w, y, c * z - w * 0.7], [s + w, y, c * z - w * 0.7], [s + w, y, c * z + w * 0.7], [s - w, y, c * z + w * 0.7]] as const;
          m.hexa(r(y0, z0, w0), r(y1, z1, w1), WHITE, Mat.Concrete);
          const cut = 4;
          for (let i = 0; i < cut; i++) {
            const t = (i + 0.5) / cut, c = z0 + (z1 - z0) * t, w = w0 + (w1 - w0) * t;
            m.solid(s, c * z, w, w * 0.7 + Math.abs(z1 - z0) / cut / 2, y0 + ((y1 - y0) * i) / cut, y0 + ((y1 - y0) * (i + 1)) / cut);
          }
        };
        leg(4.5, 14, 4.2, dy - 2, 17, 3.6);
        leg(dy - 2, 17, 3.6, waist, 3.2, 3);
      }
      m.beam([s, dy - 4.4, -17], [s, dy - 4.4, 17], 5, 4, WHITE, Mat.Concrete);
      const r = (y: number, w: number) => [[s - w, y, -w * 1.5], [s + w, y, -w * 1.5], [s + w, y, w * 1.5], [s - w, y, w * 1.5]] as const;
      m.hexa(r(waist - 5, 3.1), r(H, 1.6), WHITE, Mat.Concrete);
      m.solid(s, 0, 2.8, 4.2, waist - 5, H);
      m.beam([s, H, 0], [s, H + 9, 0], 0.4, 0.4, STEEL, Mat.Metal, true);
      const px = BRIDGE.x + BRIDGE.dx * s, pz = BRIDGE.z + BRIDGE.dz * s;
      red(px, H + 9.5, pz);
      for (const z of [-1, 1]) red(px - BRIDGE.dz * 19 * z, dy + 3, pz + BRIDGE.dx * 19 * z);
      for (let c = 0; c < 14; c++) {
        const y = waist + 6 + ((H - waist - 10) * (c + 1)) / 14, reach = 26 + c * 17.6;
        for (const d of [-1, 1]) for (const z of [-1, 1]) m.beam([s, y, z * 1.6], [s + d * reach, deckAt(s + d * reach) + 0.4, z * (W - 1)], 0.34, 0.34, WHITE, Mat.Metal, true);
      }
      m.box(side * BRIDGE.side, 0, 3, 9, -26, deckAt(side * BRIDGE.side) - 2.2, PALE, Mat.Concrete, true);
    }
    for (let s = -BRIDGE.half + 40; s < BRIDGE.half; s += 46) {
      if (Math.abs(s) < BRIDGE.side + 20 || deckAt(s) - ground(s) < 5) continue;
      const y = deckAt(s) - 2.2;
      m.box(s, 0, 1.5, 4.2, Math.max(-26, ground(s) - 3), y - 2, PALE, Mat.Concrete, true);
      m.hexa([[s - 1.5, y - 2.4, -4.2], [s + 1.5, y - 2.4, -4.2], [s + 1.5, y - 2.4, 4.2], [s - 1.5, y - 2.4, 4.2]], [[s - 1.5, y, -8.5], [s + 1.5, y, -8.5], [s + 1.5, y, 8.5], [s - 1.5, y, 8.5]], PALE, Mat.Concrete);
    }
    out.meshes.push(m);
  }

  // --- The ford bridge: girders on three piers.
  {
    const m = new Mason(), r = ribbons[4].pts, W = 12.2;
    for (let i = 0; i + 1 < r.length; i++) {
      const a = r[i], b = r[i + 1];
      if (h.heightAt((a.x + b.x) / 2, a.z) > a.y - 1) continue;
      m.at(0, 0, a.z);
      m.hexa([[a.x, a.y - 2, -W + 1], [b.x, b.y - 2, -W + 1], [b.x, b.y - 2, W - 1], [a.x, a.y - 2, W - 1]], [[a.x, a.y - 0.08, -W], [b.x, b.y - 0.08, -W], [b.x, b.y - 0.08, W], [a.x, a.y - 0.08, W]], PALE, Mat.Concrete);
      for (const z of [-W, W]) m.beam([a.x, a.y + 0.5, z], [b.x, b.y + 0.5, z], 0.35, 1.1, STEEL, Mat.Concrete);
      m.solid((a.x + b.x) / 2, 0, (b.x - a.x) / 2 + 0.05, W, a.y - 2, (a.y + b.y) / 2);
      if (i % 2 === 0) for (const z of [-W + 0.6, W - 0.6]) lamp(a.x, a.y + 7, a.z + z, 0.7), m.beam([a.x, a.y, z], [a.x, a.y + 7, z], 0.2, 0.2, STEEL, Mat.Metal, true);
      if (i % 4 === 2) m.box(a.x, 0, 1.7, 10, -9, a.y - 1.9, PALE, Mat.Concrete, true);
    }
    out.meshes.push(m);
  }

  // --- The stadium: a leaning bowl with a floating roof ring.
  {
    const m = new Mason(), g = h.heightAt(STADIUM.x, STADIUM.z), N = 72, { rx, rz } = STADIUM;
    m.at(STADIUM.x, g, STADIUM.z, 0.09);
    const ring = (k: number, r: number, y: number) => {
      const a = (k / N) * Math.PI * 2;
      return [Math.cos(a) * rx * r, y, Math.sin(a) * rz * r] as const;
    };
    const wave = (k: number) => 5 * Math.cos((k / N) * Math.PI * 4);
    for (let k = 0; k < N; k++) {
      const c = Math.cos(((k + 0.5) / N) * Math.PI * 2), s = Math.sin(((k + 0.5) / N) * Math.PI * 2), away = [c, 0.2, s] as const, inn = [-c, 1, -s] as const;
      const top0 = 34 + wave(k), top1 = 34 + wave(k + 1);
      m.face([ring(k, 0.96, 0), ring(k + 1, 0.96, 0), ring(k + 1, 1.0, 9), ring(k, 1.0, 9)], DARK, Mat.Glass, away);
      m.face([ring(k, 1.0, 9), ring(k + 1, 1.0, 9), ring(k + 1, 1.06, top1), ring(k, 1.06, top0)], k % 2 ? [0.58, 0.58, 0.57] : [0.68, 0.67, 0.65], Mat.Metal, away);
      // Two tiers of seats.
      m.face([ring(k, 0.5, 1.5), ring(k + 1, 0.5, 1.5), ring(k + 1, 0.74, 12), ring(k, 0.74, 12)], [0.12, 0.2, 0.34], Mat.Seats, inn);
      m.face([ring(k, 0.72, 16), ring(k + 1, 0.72, 16), ring(k + 1, 0.98, 31), ring(k, 0.98, 31)], [0.14, 0.24, 0.4], Mat.Seats, inn);
      m.face([ring(k, 0.72, 12.5), ring(k + 1, 0.72, 12.5), ring(k + 1, 0.72, 16), ring(k, 0.72, 16)], [0.5, 0.5, 0.5], Mat.Matte, inn);
      // Roof: outer edge high, inner edge thin.
      m.face([ring(k, 1.06, top0), ring(k + 1, 1.06, top1), ring(k + 1, 0.62, top1 + 7), ring(k, 0.62, top0 + 7)], [0.7, 0.69, 0.66], Mat.Ribbed, [0, 1, 0]);
      m.face([ring(k, 1.06, top0 - 1.2), ring(k + 1, 1.06, top1 - 1.2), ring(k + 1, 0.62, top1 + 5.8), ring(k, 0.62, top0 + 5.8)], [0.3, 0.3, 0.3], Mat.Matte, [0, -1, 0]);
      m.face([ring(k, 0.62, top0 + 5.8), ring(k + 1, 0.62, top1 + 5.8), ring(k + 1, 0.62, top1 + 7), ring(k, 0.62, top0 + 7)], [3.2, 2.9, 2.5], Mat.Glow, inn);
      if (k % 3 === 0) {
        const a = ((k + 1.5) / N) * Math.PI * 2, x = Math.cos(a) * rx * 0.84, z = Math.sin(a) * rz * 0.84, wide = (Math.PI * 2 * 3) / N;
        m.solid(x, z, 0.22 * rx + 2, (wide * Math.max(rx, rz)) / 2 + 1, -2, 38 + wave(k + 1.5), -Math.atan2(Math.sin(a) * rz, Math.cos(a) * rx));
      }
    }
    m.face([[-54, 0.4, -36], [-54, 0.4, 36], [54, 0.4, 36], [54, 0.4, -36]], [0.06, 0.15, 0.03], Mat.Pitch, [0, 1, 0]);
    m.face(Array.from({ length: 36 }, (_, k) => ring(k * 2, 0.52, 0.3)), [0.28, 0.1, 0.06], Mat.Matte, [0, 1, 0]);
    out.meshes.push(m);
  }

  // --- The container port.
  {
    const m = new Mason(), P = PORT;
    m.at(P.x, 0, P.z, P.angle);
    const r = (y: number) => [[-P.hx, y, -P.hz], [P.hx, y, -P.hz], [P.hx, y, P.hz], [-P.hx, y, P.hz]] as const;
    m.hexa(r(-16), r(P.top), CONCRETE, Mat.Concrete);
    m.solid(0, 0, P.hx, P.hz, -16, P.top + 0.05);
    for (let x = -P.hx + 6; x < P.hx; x += 14) m.box(x, P.hz + 0.5, 0.7, 0.6, -2, P.top - 0.6, DARK);
    const world = (x: number, z: number) => ({ x: P.x + x * Math.cos(P.angle) + z * Math.sin(P.angle), z: P.z - x * Math.sin(P.angle) + z * Math.cos(P.angle) });
    // Ship-to-shore cranes at the quay's edge, booms out over the water.
    for (const [i, x] of [-310, -205, -60, 60, 250].entries()) {
      const col: RGB = i < 2 ? [0.1, 0.24, 0.42] : [0.55, 0.13, 0.05], y = P.top, up = i === 2 || i === 4;
      for (const dx of [-9, 9]) {
        for (const z of [P.hz - 6, P.hz - 34]) m.beam([x + dx, y, z], [x + dx, y + 48, z], 1.6, 1.6, col);
        m.beam([x + dx, y + 47, P.hz - 36], [x + dx, y + 47, P.hz - 4], 1.4, 2, col);
        m.beam([x + dx, y + 14, P.hz - 34], [x + dx, y + 14, P.hz - 6], 1.1, 1.4, col);
        m.beam([x + dx, y + 14, P.hz - 34], [x + dx, y + 46, P.hz - 6], 0.8, 0.8, col);
        m.beam([x + dx, y + 47, P.hz - 6], [x + dx * 0.3, y + 74, P.hz - 10], 1.2, 1.2, col);
      }
      for (const z of [P.hz - 6, P.hz - 34]) m.beam([x - 9, y + 14, z], [x + 9, y + 14, z], 1.2, 1.6, col), m.beam([x - 9, y + 47, z], [x + 9, y + 47, z], 1.2, 1.8, col);
      const tip: [number, number, number] = up ? [x, y + 108, P.hz + 22] : [x, y + 48, P.hz + 56];
      for (const dx of [-2.4, 2.4]) {
        m.beam([x + dx, y + 48, P.hz - 52], [x + dx, y + 48, P.hz - 4], 1.1, 2.2, col);
        m.beam([x + dx, y + 48, P.hz - 4], [tip[0] + dx, tip[1], tip[2]], 1.1, 2.2, col);
        m.beam([x + dx, y + 74, P.hz - 10], [tip[0] + dx, tip[1] - (up ? 24 : 0), tip[2] - (up ? 6 : 16)], 0.3, 0.3, col, Mat.Metal, true);
        m.beam([x + dx, y + 74, P.hz - 10], [x + dx, y + 49, P.hz - 50], 0.3, 0.3, col, Mat.Metal, true);
      }
      m.box(x, P.hz - 42, 5, 6, y + 49, y + 54, [0.5, 0.5, 0.48]);
      m.solid(x, P.hz - 20, 10.5, 16, y, y + 50);
      if (!up) m.solid(x, P.hz + 26, 3.5, 30, y + 46.5, y + 49.5);
      const t = world(x, P.hz - 10);
      red(t.x, y + 75, t.z);
      const e = world(tip[0], tip[2]);
      red(e.x, tip[1] + 1, e.z);
    }
    // Stacks: 40 ft boxes, five across, up to five high, in lanes between the yard cranes.
    for (let bx = -7; bx <= 7; bx++)
      for (let bz = 0; bz < 5; bz++) {
        const cx = bx * 53.75 + (rand() < 0.5 ? 0 : 0), cz = -98 + bz * 37;
        if (rand() < 0.1 || cz > P.hz - 68) continue;
        let highest = 0;
        const base = Math.ceil(between(1, 4.6));
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 8; j++) {
            const lift = Math.max(0, Math.min(5, base + Math.round(between(-1.4, 1.2))));
            highest = Math.max(highest, lift);
            for (let k = 0; k < lift; k++) {
              const w = world(cx + (i - 1) * 12.6, cz + (j - 3.5) * 2.75);
              const c = BOXES[Math.floor(rand() ** 1.3 * BOXES.length)], v = between(0.75, 1.15);
              part({ ...w, hx: 6.1, hz: 1.22, angle: P.angle, y0: k * 2.62, y1: (k + 1) * 2.62 - 0.03, skin: Skin.Container, tint: [c[0] * v, c[1] * v, c[2] * v], solid: false }, P.top + 0.05);
            }
          }
        if (highest) {
          m.solid(cx, cz, 18.8, 11, P.top, P.top + highest * 2.62);
        }
        if (bx % 2 === 0 && bz === 2) {
          // Yard gantry straddling the stack.
          const y = P.top, c: RGB = [0.62, 0.42, 0.05];
          for (const dx of [-7, 7]) {
            for (const dz of [-14.5, 14.5]) m.beam([cx + dx, y, cz + dz], [cx + dx, y + 21, cz + dz], 0.9, 0.9, c);
            m.beam([cx + dx, y + 21, cz - 15], [cx + dx, y + 21, cz + 15], 1, 1.6, c);
          }
          m.box(cx, cz + 4, 7, 2, y + 21.5, y + 23, c);
          m.solid(cx, cz, 8, 15.5, y + 19.5, y + 23);
        }
      }
    for (const x of [-380, -190, 0, 190, 380]) {
      m.beam([x, P.top, 74], [x, P.top + 32, 74], 0.7, 0.7, STEEL);
      m.box(x, 74, 2.2, 1.2, P.top + 32, P.top + 33.2, [6, 4.6, 3], Mat.Glow);
      m.solid(x, 74, 0.6, 0.6, P.top, P.top + 33);
      const w = world(x, 74);
      lamp(w.x, P.top + 32.5, w.z, 2.4);
    }
    const ship = world(-90, P.hz + 19);
    out.moored.push({ x: ship.x, z: ship.z, angle: P.angle, kind: Boat.Cargo, scale: 1 });
    m.solid(-90, P.hz + 19, 118, 16, -9, 14);
    m.solid(-175, P.hz + 19, 12, 15, 14, 42);
    out.meshes.push(m);
  }

  // --- The marina: a quay, six pontoons, a rubble breakwater.
  {
    const m = new Mason(), A = MARINA;
    m.at(A.x, 0, A.z, A.angle);
    m.box(0, -4, 235, 15, -10, 5.1, CONCRETE, Mat.Concrete, true);
    const world = (x: number, z: number) => ({ x: A.x + x * Math.cos(A.angle) + z * Math.sin(A.angle), z: A.z - x * Math.sin(A.angle) + z * Math.cos(A.angle) });
    for (let i = 0; i < 6; i++) {
      const x = -190 + i * 76, L = 150 - Math.abs(i - 2.5) * 14;
      m.box(x, 11 + L / 2, 1.5, L / 2, -0.4, 0.75, [0.4, 0.31, 0.21]);
      m.solid(x, 11 + L / 2, 1.5, L / 2, -0.6, 0.75);
      for (let z = 22; z < L + 6; z += 5.6)
        for (const s of [-1, 1]) {
          if (rand() < 0.13) continue;
          const big = z > L * 0.65, sail = rand() < 0.62, w = world(x + s * (big ? 10.4 : 8.6), z + between(-0.3, 0.3));
          out.moored.push({ ...w, angle: A.angle + (s > 0 ? 0 : Math.PI) + between(-0.02, 0.02), kind: sail ? Boat.Sail : Boat.Yacht, scale: (big ? 1.18 : 0.86) * between(0.85, 1.1) });
          m.box(x + s * 4, z + 2.8, 2.6, 0.35, -0.2, 0.6, [0.4, 0.31, 0.21]);
        }
      const e = world(x, L + 11);
      lamp(e.x, 3.4, e.z, 0.5);
    }
    // Breakwater: an arc of rock with a light on each head.
    const arc = Array.from({ length: 23 }, (_, k) => {
      const a = -1.12 + (k / 22) * 2.0;
      return { x: Math.sin(a) * 265, z: -40 + Math.cos(a) * 268 };
    });
    for (let k = 0; k + 1 < arc.length; k++) {
      const a = arc[k], b = arc[k + 1], l = Math.hypot(b.x - a.x, b.z - a.z), nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
      const jag = () => between(-0.6, 0.6);
      const q = (p: { x: number; z: number }, w: number, y: number) => [p.x + nx * w, y, p.z + nz * w] as const;
      m.hexa([q(a, -13, -9), q(b, -13, -9), q(b, 13, -9), q(a, 13, -9)], [q(a, -2.6, 3.4 + jag()), q(b, -2.6, 3.4 + jag()), q(b, 2.6, 3.4 + jag()), q(a, 2.6, 3.4 + jag())], [0.27, 0.25, 0.22], Mat.Concrete);
      m.solid((a.x + b.x) / 2, (a.z + b.z) / 2, l / 2 + 1, 4, -9, 3.6, Math.atan2(-(b.z - a.z), b.x - a.x));
    }
    for (const [p, c] of [[arc[0], [0.2, 6, 1.5]], [arc[22], [7, 0.4, 0.2]]] as const) {
      m.drum(p.x, p.z, 1.6, 1.1, 3, 12, WHITE, Mat.Matte, 10);
      const w = world(p.x, p.z);
      out.lights.push({ x: w.x, y: 13, z: w.z, r: c[0], g: c[1], b: c[2], size: 2.6, type: 1, phase: rand(), dx: 0, dz: 0 });
    }
    out.meshes.push(m);
  }

  // --- The ocean terminal at the tip of the peninsula, a liner alongside.
  {
    const m = new Mason(), P = PIER;
    m.at(P.x, 0, P.z, P.angle);
    m.box(0, 0, P.hx, P.hz, -16, P.top, CONCRETE, Mat.Concrete, true);
    const world = (x: number, z: number) => ({ x: P.x + x * Math.cos(P.angle) + z * Math.sin(P.angle), z: P.z - x * Math.sin(P.angle) + z * Math.cos(P.angle) });
    for (let i = 0; i < 5; i++) {
      // A run of sail-like shells for a roof.
      const z = -92 + i * 46;
      for (const s of [-1, 1]) m.face([[s * 15, P.top + 8, z - 23], [s * 15, P.top + 8, z + 23], [0, P.top + 13, z + 23], [0, P.top + 21, z]], WHITE, Mat.Ribbed, [s, 1, 0]), m.face([[s * 15, P.top + 8, z - 23], [0, P.top + 21, z], [0, P.top + 13, z - 23]], WHITE, Mat.Ribbed, [s, 1, 0]);
    }
    const hall = world(0, 0);
    part({ ...hall, hx: 14, hz: 115, angle: P.angle, y0: 0, y1: 8, skin: Skin.Glass, tint: [0.12, 0.16, 0.18], floor: 8, bay: 3, lit: 0.7 }, P.top);
    m.solid(0, 0, 15, 115, P.top, P.top + 14);
    for (let z = -P.hz + 12; z < P.hz; z += 26) for (const x of [-21, 21]) {
      m.beam([x, P.top, z], [x, P.top + 7, z], 0.2, 0.2, STEEL, Mat.Metal, true);
      const w = world(x, z);
      lamp(w.x, P.top + 7, w.z, 0.8);
    }
    const ship = world(P.hx + 19, 6);
    out.moored.push({ x: ship.x, z: ship.z, angle: P.angle + Math.PI / 2, kind: Boat.Cruise, scale: 1 });
    m.solid(P.hx + 19, 6, 15, 128, -8, 36);
    out.meshes.push(m);
  }

  // --- Halden Field.
  {
    const m = new Mason(), Y = AIRFIELD.y;
    m.at(0, Y, 0);
    const hangar = (x: number, z: number, w: number, d: number, top: number, col: RGB, face: 1 | -1) => {
      // A shallow vault.
      const N = 14, arc = Array.from({ length: N + 1 }, (_, k) => {
        const t = (k / N) * 2 - 1;
        return [x + t * w, 5 + (top - 5) * (1 - Math.abs(t) ** 2.6)] as const;
      });
      for (let k = 0; k < N; k++) {
        const [x0, y0] = arc[k], [x1, y1] = arc[k + 1];
        m.face([[x0, y0, z - d], [x1, y1, z - d], [x1, y1, z + d], [x0, y0, z + d]], col, Mat.Ribbed, [x0 + x1 - 2 * x, 14, 0]);
        for (const s of [-1, 1]) {
          // The middle doors stand open on a lit hall; the rest are closed.
          const open = s === face && k > 3 && k < 10, sill = open ? top * 0.62 : 0;
          m.face([[x0, sill, z + s * d], [x1, sill, z + s * d], [x1, y1, z + s * d], [x0, y0, z + s * d]], s === face && !open ? [col[0] * 0.7, col[1] * 0.75, col[2] * 0.8] : col, Mat.Ribbed, [0, 0, s]);
        }
        if (k > 3 && k < 10) m.face([[x0, 0, z - face * (d - 1)], [x1, 0, z - face * (d - 1)], [x1, top * 0.62, z - face * (d - 1)], [x0, top * 0.62, z - face * (d - 1)]], k % 2 ? [0.5, 0.36, 0.21] : [0.42, 0.31, 0.19], Mat.Glow, [0, 0, face]);
        if (k > 3 && k < 10) m.beam([(x0 + x1) / 2, top * 0.8, z - d + 4], [(x0 + x1) / 2, top * 0.8, z + d - 3], 0.5, 0.2, [5, 4, 2.8], Mat.Glow);
      }
      for (const s of [-1, 1]) m.face([[x + s * w, 0, z - d], [x + s * w, 0, z + d], [x + s * w, 5, z + d], [x + s * w, 5, z - d]], col, Mat.Ribbed, [s, 0, 0]);
      m.solid(x, z, w, d, 0, top * 0.62);
      m.solid(x, z, w * 0.72, d, 0, top * 0.93);
      m.solid(x, z, w * 0.4, d, 0, top);
    };
    hangar(-5410, -535, 46, 36, 27, [0.52, 0.54, 0.55], -1);
    hangar(-5305, -535, 46, 36, 27, [0.52, 0.54, 0.55], -1);
    hangar(-5150, -530, 78, 40, 38, [0.6, 0.59, 0.56], -1);
    hangar(-3490, -540, 52, 34, 28, [0.38, 0.42, 0.45], -1);
    // Terminal: a long glass hall under a floating roof.
    part({ x: -3730, z: -536, hx: 150, hz: 19, y0: 0, y1: 14, skin: Skin.Glass, tint: [0.12, 0.16, 0.17], floor: 7, bay: 4, lit: 0.75 }, Y);
    m.box(-3730, -540, 162, 29, 15.2, 16.6, [0.68, 0.66, 0.62], Mat.Metal, true);
    for (let x = -3880; x <= -3580; x += 30) m.beam([x, 0, -567], [x, 15.2, -567], 0.7, 0.7, WHITE);
    for (const x of [-3830, -3730, -3630]) m.box(x, -583, 2.6, 15, 4.2, 7.6, [0.4, 0.42, 0.44], Mat.Glass), m.box(x, -597, 1.2, 1.2, 0, 4.2, STEEL);
    // Control tower.
    const T = AIRFIELD.tower;
    m.box(T.x, T.z, 14, 11, 0, 7, PALE, Mat.Concrete, true);
    m.drum(T.x, T.z, 4.6, 3.6, 0, 50, WHITE, Mat.Concrete, 16);
    m.drum(T.x, T.z, 3.8, 8.4, 46, 52, WHITE, Mat.Concrete, 20);
    m.drum(T.x, T.z, 7.6, 9, 52, 57, DARK, Mat.Glass, 12);
    m.drum(T.x, T.z, 9.6, 8.6, 57, 58.4, WHITE, Mat.Metal, 20);
    m.beam([T.x, 58, T.z], [T.x, 70, T.z], 0.4, 0.4, STEEL, Mat.Metal, true);
    m.solid(T.x, T.z, 4.4, 4.4, 0, 46);
    m.solid(T.x, T.z, 8.5, 8.5, 46, 58.4);
    red(T.x, Y + 70.5, T.z);
    // Fuel farm.
    for (let i = 0; i < 6; i++) {
      const x = -4830 + (i % 3) * 36, z = i < 3 ? -560 : -524;
      m.drum(x, z, 13, 13, 0, 13, WHITE, Mat.Metal, 24);
      m.drum(x, z, 13, 2, 13, 15, WHITE, Mat.Metal, 24);
      m.solid(x, z, 11.5, 11.5, 0, 14);
    }
    m.box(-4794, -542, 60, 0.4, 0, 1.6, CONCRETE, Mat.Concrete);
    for (const z of [-580, -503]) m.box(-4794, z, 60, 0.4, 0, 1.6, CONCRETE, Mat.Concrete);
    for (const x of [-4854, -4734]) m.box(x, -541.5, 0.4, 38.5, 0, 1.6, CONCRETE, Mat.Concrete);
    // Offices and sheds along the road.
    for (const [x, w, hh, skin] of [[-4640, 30, 12, Skin.Glass], [-4560, 26, 17, Skin.Concrete], [-4470, 34, 9, Skin.Metal], [-4380, 28, 9, Skin.Metal], [-4210, 32, 13, Skin.Concrete]] as const)
      part({ x, z: -520, hx: w, hz: 15, y0: 0, y1: hh, skin, tint: skin === Skin.Glass ? [0.1, 0.14, 0.16] : [0.55, 0.53, 0.49], floor: skin === Skin.Metal ? hh : 4, bay: skin === Skin.Metal ? 6 : 3 }, Y);
    // Floodlight masts round the apron and pad.
    for (const [x, z] of [[-4020, -812], [-3860, -812], [-3560, -812], [-3410, -700], [-4400, -625], [-4200, -625], [-4060, -650], [-5500, -690], [-4940, -690]]) {
      m.beam([x, 0, z], [x, 26, z], 0.6, 0.6, STEEL);
      m.box(x, z, 2.4, 0.5, 26, 27.6, [7, 5.6, 4], Mat.Glow);
      m.solid(x, z, 0.5, 0.5, 0, 27.6);
      lamp(x, Y + 27, z, 3);
    }
    // Parked craft: lifting bodies on the stands, small wings by the west hangars.
    const craft = (x: number, z: number, a: number, s: number, col: RGB) => {
      m.at(x, Y, z, a);
      const nose: [number, number, number] = [19 * s, 3 * s, 0];
      const ring = [[-15, 2, -4.4], [-15, 2, 4.4], [-15, 5.6, 2.8], [-15, 5.6, -2.8]].map((q) => [q[0] * s, q[1] * s, q[2] * s] as const);
      const mid = [[6, 1.7, -3.4], [6, 1.7, 3.4], [6, 5.4, 2], [6, 5.4, -2]].map((q) => [q[0] * s, q[1] * s, q[2] * s] as const);
      m.hexa(ring, mid, col, Mat.Metal);
      for (let k = 0; k < 4; k++) m.face([mid[k], mid[(k + 1) % 4], nose], k === 2 ? DARK : col, k === 2 ? Mat.Glass : Mat.Metal, [1, k === 2 ? 1 : k === 0 ? -1 : 0, k === 1 ? 1 : k === 3 ? -1 : 0]);
      for (const z1 of [-1, 1]) {
        m.hexa([[8 * s, 2.2 * s, 3 * z1 * s], [-14 * s, 2.2 * s, 3 * z1 * s], [-15 * s, 2.7 * s, 13 * z1 * s], [-10 * s, 2.7 * s, 13 * z1 * s]], [[8 * s, 2.7 * s, 3 * z1 * s], [-14 * s, 3 * s, 3 * z1 * s], [-15 * s, 2.9 * s, 13 * z1 * s], [-10 * s, 2.9 * s, 13 * z1 * s]], col, Mat.Metal);
        m.face([[-9 * s, 5 * s, 2.6 * z1 * s], [-15 * s, 5 * s, 2.6 * z1 * s], [-18 * s, 11 * s, 4.6 * z1 * s], [-14.5 * s, 11 * s, 4.6 * z1 * s]], RED, Mat.Metal, [0, 0, z1]);
        m.face([[-9 * s, 5 * s, 2.6 * z1 * s], [-15 * s, 5 * s, 2.6 * z1 * s], [-18 * s, 11 * s, 4.6 * z1 * s], [-14.5 * s, 11 * s, 4.6 * z1 * s]], RED, Mat.Metal, [0, 0, -z1]);
        m.drum(-15.5 * s, 2.1 * z1 * s, 1.3 * s, 1.3 * s, 2.6 * s, 2.7 * s, DARK, Mat.Metal, 8);
        m.box(-9 * s, 4 * z1 * s, 0.5 * s, 0.3 * s, 0, 2.2 * s, DARK);
      }
      m.box(9 * s, 0, 0.4 * s, 0.3 * s, 0, 2 * s, DARK);
      m.solid(0, 0, 16 * s, 5 * s, 0, 6 * s);
      m.solid(-9 * s, 0, 7 * s, 13 * s, 0, 3 * s);
      m.at(0, Y, 0);
    };
    for (const [i, x] of [-3961, -3863, -3765, -3569, -3471].entries()) if (i !== 3) craft(x, -700, Math.PI / 2, i === 1 ? 1.35 : 1.1, i % 2 ? [0.66, 0.65, 0.62] : [0.5, 0.52, 0.55]);
    for (const [i, x] of [-5410, -5305, -5170, -5110].entries()) craft(x, -625, -Math.PI / 2, 0.8, i % 2 ? [0.16, 0.2, 0.26] : [0.66, 0.65, 0.62]);
    out.meshes.push(m);
    fieldLights(out.lights);
    // Lamps along the field road.
    for (let x = -5200; x < -3200; x += 44) lamp(x, h.heightAt(x, FIELD_ROAD_Z + 13) + 8, FIELD_ROAD_Z + 13, 0.9);
  }

  for (const m of out.meshes) out.solids.push(...m.solids);
  return out;
}

/** Runway 09/27: white edges (amber over the last 600 m), green threshold, red end, approach bars, PAPI; blue taxiways; a ring round the pad. */
function fieldLights(L: Light[]) {
  const { runway: R, pad } = FIELD, y = FIELD.elevation + 0.5;
  const add = (x: number, z: number, c: readonly [number, number, number], size = 1.5, type = 0, dx = 0, dz = 0, phase = 0, yy = y) => L.push({ x, y: yy, z, r: c[0], g: c[1], b: c[2], size, type, phase, dx, dz });
  const white = [6, 5.6, 4.8] as const, green = [0.3, 6, 1.6] as const, blue = [0.25, 0.7, 6] as const, redL = [7, 0.4, 0.2] as const, amber = [7, 3.6, 0.6] as const;
  for (let x = R.x0; x <= R.x1; x += 60) for (const s of [-1, 1]) add(x, R.z + s * 31.5, white, 1.6);
  for (let x = R.x0 + 30; x < R.x1; x += 30) add(x, R.z, white, 0.9);
  for (let z = -30; z <= 30; z += 3) {
    add(R.x0 - 1, R.z + z, green, 1.4, 4, -1, 0), add(R.x1 + 1, R.z + z, green, 1.4, 4, 1, 0);
    if (z % 6 === 0) add(R.x0 - 2, R.z + z, redL, 1.4, 4, 1, 0), add(R.x1 + 2, R.z + z, redL, 1.4, 4, -1, 0);
  }
  // Approach: a bar every 30 m out to 900 m (720 m on the town side), a wide crossbar at 300 m, and the running rabbit.
  for (const [x0, d, n] of [[R.x0, -1, 30], [R.x1, 1, 24]] as const)
    for (let i = 1; i <= n; i++) {
      const x = x0 + d * i * 30, w = i === 10 ? 15 : i % 5 === 0 ? 8 : 2;
      for (let z = -w; z <= w; z += i === 10 ? 3 : 2) add(x, R.z + z, white, 1.7, 4, d, 0, 0, y + 1.2);
      add(x, R.z, [9, 9, 9], 2.4, 2, d, 0, 1 - i / 34, y + 1.6);
    }
  // PAPI: four lamps left of the runway 330 m in; each turns from red to white at its own angle about 3°.
  for (const [x, d, side] of [[R.x0 + 330, -1, -1], [R.x1 - 330, 1, 1]] as const) for (let i = 0; i < 4; i++) add(x, R.z + side * (46 + i * 9), [8, 8, 8], 2.2, 3, d, 0, 3.5 - i * 0.333, y + 0.4);
  for (let x = R.x0 - 40; x <= R.x1 + 40; x += 40) for (const s of [-1, 1]) add(x, AIRFIELD.taxiway.z + s * 14, blue, 1);
  for (const x of AIRFIELD.links) for (let z = R.z + 48; z < AIRFIELD.taxiway.z - 16; z += 26) for (const s of [-1, 1]) add(x + s * 14, z, blue, 1);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    add(pad.x + Math.cos(a) * (pad.radius + 1), pad.z + Math.sin(a) * (pad.radius + 1), i % 2 ? amber : green, 1.5);
  }
  // Lead-in lights, running towards the pad.
  for (let i = 1; i <= 12; i++) for (const s of [-1, 1]) add(pad.x + s * 3, pad.z + 60 + i * 9, white, 1.4, 2, 0, 0, i / 13);
}
