import { FIELD } from "../layout";
import type { HeightField } from "../types";
import type { Lamp } from "./lamps";
import { DRIVE_Z, GATE_HALF as ROAD_HALF, GATE_LINE, ROOM, Y } from "./plan";
import { C } from "./props";
import { Mat, type RGB, type Smith, type V3 } from "./smith";

const GREEN: RGB = [0.012, 0.14, 0.055], STEEL: RGB = [0.44, 0.45, 0.46];

interface Spot { x: number; z: number; /** Unit direction of travel, away from the hangar. */ dx: number; dz: number; s: number }
/** Along the gate road, `s` metres from the hangar's door. */
export function gateRoad(s: number): Spot {
  let left = s;
  for (let i = 0; i + 1 < GATE_LINE.length; i++) {
    const a = GATE_LINE[i], b = GATE_LINE[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
    if (left <= l || i + 2 === GATE_LINE.length) return { x: a[0] + dx * left, z: a[1] + dz * left, dx, dz, s };
    left -= l;
  }
  throw new Error("gate road has no length");
}
const LENGTH = GATE_LINE.slice(1).reduce((s, b, i) => s + Math.hypot(b[0] - GATE_LINE[i][0], b[1] - GATE_LINE[i][1]), 0);

/** The way out: kerbs, lamps, the gate with its booth and raised barriers, green signs for the city, and the fence round it all. */
export function buildGate(m: Smith, words: Smith, L: Lamp[], h: HeightField) {
  const ground = (x: number, z: number) => Math.max(h.heightAt(x, z), Math.abs(x - FIELD.center.x) < FIELD.half.x && Math.abs(z - FIELD.center.z) < FIELD.half.z ? Y - 0.06 : -9);
  const off = (p: Spot, w: number, along = 0): [number, number] => [p.x - p.dz * w + p.dx * along, p.z + p.dx * w + p.dz * along];
  // three.js angle that turns local +x into the direction of travel.
  const turn = (p: Spot) => Math.atan2(-p.dz, p.dx);
  m.at(0, 0, 0);
  words.at(0, 0, 0);
  // Kerbs, broken where Terminal Drive and the yard join.
  const joint = (x: number, z: number) => (Math.abs(z - DRIVE_Z) < 16 && x < 6330) || (x > 6698 && z < 2428);
  for (const side of [-1, 1]) for (let s = 28; s + 6 <= LENGTH - 4; s += 6) {
    const a = off(gateRoad(s), side * (ROAD_HALF + 0.12)), b = off(gateRoad(s + 6), side * (ROAD_HALF + 0.12));
    if (joint(a[0], a[1]) || joint(b[0], b[1])) continue;
    m.beam([a[0], ground(a[0], a[1]) + 0.02, a[1]], [b[0], ground(b[0], b[1]) + 0.02, b[1]], 0.24, 0.26, C.concrete, Mat.Concrete);
  }
  for (let s = 40; s < LENGTH - 20; s += 38) {
    const p = gateRoad(s), side = Math.round(s / 38) % 2 ? 1 : -1, [x, z] = off(p, side * (ROAD_HALF + 1.4)), y = ground(x, z), [ax, az] = off(p, side * (ROAD_HALF - 1.4));
    if (joint(x, z)) continue;
    m.lathe([x, y, z], 1, [[0, 0.15], [9, 0.08]], STEEL, Mat.Steel, 8);
    m.beam([x, y + 9, z], [ax, y + 9.4, az], 0.09, 0.09, STEEL, Mat.Steel);
    m.box(ax, az, 0.3, 0.3, y + 9.28, y + 9.4, C.dark, Mat.Paint);
    L.push({ x: ax, y: y + 9.2, z: az, c: [5, 3.4, 1.9], size: 1.9 });
  }

  // The gate: a canopy across both ways, a booth in the middle, barriers up for the pilot.
  {
    const p = gateRoad(LENGTH - 92), y = ground(p.x, p.z), a = turn(p);
    m.at(p.x, y, p.z, a);
    m.box(0, 0, 2.6, 0.95, 0, 0.16, C.concrete, Mat.Concrete);
    m.box(0, 0, 1.5, 0.75, 0.16, 1.15, C.navy, Mat.Paint);
    m.box(0, 0, 1.46, 0.71, 1.15, 2.35, C.dark, Mat.Pane);
    m.box(0, 0, 1.2, 0.5, 1.9, 2.3, [1.8, 1.3, 0.8], Mat.Glow);
    m.solid(0, 0, 1.6, 0.8, 0, 2.6);
    m.box(0, 0, 3.6, 10.2, 5.4, 6.1, [0.6, 0.6, 0.57], Mat.Paint);
    m.box(0, 0, 3.66, 10.26, 5.55, 5.75, [0.5, 0.12, 0.02], Mat.Paint);
    for (const z of [-9.4, 0, 9.4]) m.box(0, z, 0.28, 0.28, z ? 0 : 2.35, 5.4, STEEL, Mat.Paint, z !== 0);
    for (const z of [-6.6, -3.2, 3.2, 6.6]) m.box(0, z, 2.2, 0.12, 5.34, 5.4, [6, 5, 3.6], Mat.Glow);
    for (const s of [-1, 1]) {
      m.box(s * 2.9, s * 1.35, 0.22, 0.2, 0, 1.1, C.yellow, Mat.Paint, true);
      m.beam([s * 2.9, 1.0, s * 1.35], [s * 2.9, 6.6 - 1.6, s * 2.3], 0.09, 0.12, [0.7, 0.68, 0.64], Mat.Hazard);
    }
    words.at(p.x, y, p.z, a);
    // Both sides of the canopy.
    words.text("IDLEWILD FIELD", [-3.7, 5.93, 0], [0, 0, 1], [0, 1, 0], 0.001, C.navy);
    words.text("THANK YOU  FLY AGAIN", [-3.68, 5.92, 0], [0, 0, 1], [0, 1, 0], 0.26, C.navy, 0.1);
    words.text("IDLEWILD FIELD  SPACEPORT NEW YORK", [3.68, 5.92, 0], [0, 0, -1], [0, 1, 0], 0.26, C.navy, 0.1);
  }

  /** A green panel over or beside the road, read by someone driving away from the hangar (`way` 1) or towards it (−1). */
  const board = (p: Spot, w0: number, w1: number, y0: number, hi: number, way: 1 | -1, lines: readonly (readonly [string, number])[], exit?: string) => {
    const y = ground(p.x, p.z), mid = (w0 + w1) / 2, half = Math.abs(w1 - w0) / 2;
    m.at(p.x, y, p.z, turn(p));
    words.at(p.x, y, p.z, turn(p));
    m.box(0.12 * way, mid, 0.05, half, y0, y0 + hi, STEEL, Mat.Steel);
    m.box(0.05 * way, mid, 0.03, half, y0, y0 + hi, GREEN, Mat.Paint);
    const x = 0.012 * way, right: V3 = [0, 0, way];
    // White border.
    for (const [a, b, c, d] of [[-1, 1, 0, 1], [-1, 1, 1, 1], [-1, -1, 0, 1], [1, 1, 0, 1]] as const) {
      if (a !== b) m.box(x, mid, 0.008, half - 0.1, y0 + (c ? hi - 0.16 : 0.1), y0 + (c ? hi - 0.1 : 0.16), [0.75, 0.75, 0.72], Mat.Paint);
      else m.box(x, mid + a * (half - 0.13), 0.008, 0.03, y0 + 0.1, y0 + hi * d - 0.1, [0.75, 0.75, 0.72], Mat.Paint);
    }
    let top = y0 + hi - 0.28;
    for (const [t, size] of lines) {
      words.text(t, [x - 0.03 * way, top - size / 2, mid], right, [0, 1, 0], size, [0.8, 0.8, 0.77], 0.18);
      top -= size * 1.62;
    }
    if (exit) {
      m.box(0.05 * way, mid - way * (half - 1.1), 0.03, 1.1, y0 + hi, y0 + hi + 0.6, GREEN, Mat.Paint);
      words.text(exit, [x, y0 + hi + 0.3, mid - way * (half - 1.1)], right, [0, 1, 0], 0.3, [0.8, 0.8, 0.77], 0.18);
    }
  };
  const gantry = (p: Spot, reach: number) => {
    m.at(p.x, ground(p.x, p.z), p.z, turn(p));
    for (const s of [-1, 1]) m.lathe([0.4, 0, s * reach], 1, [[0, 0.24], [8.6, 0.2]], STEEL, Mat.Steel, 12), m.solid(0.4, s * reach, 0.3, 0.3, 0, 8.6);
    for (const y of [6.7, 8.2]) m.beam([0.4, y, -reach], [0.4, y, reach], 0.16, 0.16, STEEL, Mat.Steel);
    for (let i = 0; i < 12; i++) m.beam([0.4, i % 2 ? 6.7 : 8.2, -reach + (i * reach) / 6], [0.4, i % 2 ? 8.2 : 6.7, -reach + ((i + 1) * reach) / 6], 0.08, 0.08, STEEL, Mat.Steel);
  };
  // After the first bend: straight on for Manhattan, right for the terminal. Driving on the right (local +z).
  const fork = gateRoad(LENGTH - 330);
  gantry(fork, 9);
  board(fork, 0.4, 7.4, 5.6, 2.9, 1, [["Manhattan  ^", 0.62], ["Queensboro Bridge", 0.42], ["Midtown  9", 0.42]]);
  board(fork, -7.4, -0.6, 5.6, 2.2, -1, [["Hangars 1-2  ^", 0.5], ["Spaceport", 0.42]]);
  const last = gateRoad(LENGTH - 34);
  gantry(last, 9);
  board(last, 0.3, 7.6, 5.6, 3, 1, [["495  WEST", 0.4], ["Manhattan", 0.72], ["KEEP RIGHT  ^", 0.36]]);
  board(last, -7.6, -0.3, 5.6, 2.4, -1, [["Idlewild Field", 0.6], ["Departures  Spaceport", 0.38]]);
  // Beside the road out of the hangar: a small one, then the speed limit.
  const near = gateRoad(62);
  board(near, 9, 13.2, 1.9, 1.9, 1, [["New York City", 0.4], ["Manhattan  ^", 0.4]]);
  for (const w of [9.6, 12.6]) m.beam([0.2, 0, w], [0.2, 3.6, w], 0.1, 0.1, STEEL, Mat.Steel);
  const limit = gateRoad(110), [lx, lz] = off(limit, 8.6);
  m.at(lx, ground(lx, lz), lz, turn(limit));
  words.at(lx, ground(lx, lz), lz, turn(limit));
  m.beam([0.06, 0, 0], [0.06, 3, 0], 0.06, 0.06, STEEL, Mat.Steel);
  m.box(0, 0, 0.015, 0.38, 2.05, 3, C.white, Mat.Paint);
  words.text("SPEED LIMIT", [-0.03, 2.86, 0], [0, 0, 1], [0, 1, 0], 0.095, C.dark);
  words.text("25", [-0.03, 2.42, 0], [0, 0, 1], [0, 1, 0], 0.42, C.dark);
  // Terminal Drive's own.
  const drive: Spot = { x: 6420, z: DRIVE_Z, dx: 1, dz: 0, s: 0 };
  gantry(drive, 9.4);
  board(drive, 0.4, 7.2, 5.6, 2.4, 1, [["Terminal", 0.6], ["Flight Center  ^", 0.42]]);
  board(drive, -7.2, -0.4, 5.6, 2.4, -1, [["Manhattan  ^", 0.55], ["Exit to 495 West", 0.38]]);

  // The fence: mesh is a decal, posts are steel. Along the landside of the hangar yard, and either side of the gate.
  const fence = (pts: readonly (readonly [number, number])[]) => {
    m.at(0, 0, 0);
    words.at(0, 0, 0);
    let u = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 12));
      for (let k = 0; k < n; k++) {
        const x0 = ax + ((bx - ax) * k) / n, z0 = az + ((bz - az) * k) / n, x1 = ax + ((bx - ax) * (k + 1)) / n, z1 = az + ((bz - az) * (k + 1)) / n, y0 = ground(x0, z0), y1 = ground(x1, z1), d = l / n;
        words.face([[x0, y0, z0], [x1, y1, z1], [x1, y1 + 2.4, z1], [x0, y0 + 2.4, z0]], [0.4, 0.41, 0.42], Mat.Fence, undefined, [[u, 0], [u + d, 0], [u + d, 2.4], [u, 2.4]]);
        for (let j = 0; j < 4; j++) {
          const t = j / 4, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, y = y0 + (y1 - y0) * t;
          m.beam([x, y, z], [x, y + 2.45, z], 0.06, 0.06, STEEL, Mat.Steel, true);
        }
        u += d;
      }
      m.solid((ax + bx) / 2, (az + bz) / 2, l / 2, 0.08, ground(ax, az), ground(ax, az) + 2.4, Math.atan2(-(bz - az), bx - ax));
    }
  };
  const g = gateRoad(LENGTH - 92), n1 = off(g, -10.4), s1 = off(g, 10.4);
  // Travel is north-west here: +w is to the right (north-east side), −w to the left (south-west).
  fence([s1, [6215, DRIVE_Z - 22], [6300, DRIVE_Z - 14], [7866, DRIVE_Z - 14]]);
  fence([n1, [6060, 2190], [5660, 2300], [5270, 2300], [5270, 2480]]);
  // Between the landside road and the field.
  fence([[6704, 2220], [6704, 2417]]);
  fence([[6721, 2220], [6721, 2392], [ROOM.x0 - 1, 2392]]);
  fence([[6735, 2224], [7026, 2224]]);
  // A flagpole at the corner of the yard.
  m.at(6724, Y, 2486);
  m.lathe([0, 0, 0], 1, [[0, 0.16], [15, 0.06], [15.1, 0.14], [15.3, 0.02]], [0.66, 0.66, 0.64], Mat.Gloss, 10);
  m.piece(() => {
  const nu = 12, id = Array.from({ length: nu + 1 }, (_, i) => {
    const t = i / nu, w = 0.34 * t * Math.sin(t * 9 + 0.6), d = 0.34 * Math.sin(t * 9 + 0.6) + 3 * t * Math.cos(t * 9 + 0.6), q = Math.hypot(d / 4.4, 1);
    return [0, 1].map((v) => m.vertex([0.1 + t * 4.3, 12.3 - t * t * 0.5 + v * 2.4, w + t * 1.1], [-(d / 4.4) / q, 0, 1 / q], C.white, Mat.Flag, t, v));
  });
  for (let i = 0; i < nu; i++) m.tri(id[i][0], id[i + 1][0], id[i + 1][1]), m.tri(id[i][0], id[i + 1][1], id[i][1]);
  });
}
