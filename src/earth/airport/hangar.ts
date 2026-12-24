import { mulberry32 } from "../../engine/noise";
import { CAR_BAY } from "../layout";
import type { Lamp } from "./lamps";
import { arch, CLERESTORY, EAST_DOOR, GABLE, LAMPS, MEZZ, ROOM, TRUSSES, WEST_DOOR, Y, type Opening } from "./plan";
import { bench, bowser, C, chest, cone, crate, drumBarrel, engine, extinguisher, forklift, gantry, hardcase, ladder, platform, reel, shelving, trainer, wheel } from "./props";
import { Mat, type RGB, type Smith, type V3 } from "./smith";

/**
 * The Lazarus hangar: a 76 × 90 m steel arch, 22 m to the crown, after the big bow-roofed hangars of the thirties.
 * Its east gable is one door 60 m wide, always open to the pad; the car leaves by a door in the west gable.
 */
export interface HangarParts {
  /** Outside faces, in the daylight mesh. */
  out: Smith;
  /** Inside: floor, walls, roof, steelwork. */
  room: Smith;
  /** What stands on the floor. */
  props: Smith;
  /** Glass from inside: not in the sun's way. */
  glass: Smith;
  /** Paint and words inside, and outside. */
  marksIn: Smith;
  marksOut: Smith;
  lamps: Lamp[];
}
const WALL: RGB = [0.5, 0.49, 0.45], CLAD: RGB = [0.56, 0.56, 0.54], BAND: RGB = [0.52, 0.12, 0.02], BLUE: RGB = [0.03, 0.055, 0.12], TRUSS: RGB = [0.42, 0.45, 0.44], ROOFING: RGB = [0.5, 0.52, 0.52];
const T = 0.4, { x0, x1, z0, z1, eave } = ROOM;

export async function buildHangar(p: HangarParts, breathe: () => Promise<void>) {
  const { out, room, glass, marksIn, marksOut, lamps } = p;
  for (const s of [out, room, p.props, glass, marksIn, marksOut]) s.at(0, Y, 0);
  // What stands in front is drawn first: the walls behind it are then thrown out by depth, unshaded.
  steel(room);
  await breathe();
  windows(out, room, glass);
  lampRow(room, lamps);
  await breathe();
  doors(out, room, marksOut, lamps);
  mezzanine(room, marksIn);
  await breathe();
  shell(out, room);
  await breathe();
  await contents(p, breathe);
  floorPaint(marksIn);
  await breathe();
  words(marksIn, marksOut, room);
}

/** Wall panels between the holes. */
function gable(m: Smith, x: number, holes: readonly Opening[], face: V3, colour: (y: number) => RGB) {
  const cuts = [...new Set([...Array.from({ length: 31 }, (_, i) => z0 + i * 3), ...holes.flatMap((o) => [o.u0, o.u1])])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2;
    if (b - a < 0.02) continue;
    let y = 0;
    const put = (to: number | null) => {
      // Bands of colour are cut at their edges.
      for (const [lo, hi] of [[0, 1.4], [1.4, 7.4], [7.4, 8.5], [8.5, 99]]) {
        const l = Math.max(lo, y), ha = to === null ? Math.min(hi, arch(a)) : Math.min(hi, to), hb = to === null ? Math.min(hi, arch(b)) : Math.min(hi, to);
        if (Math.max(ha, hb) > l + 0.01) m.face([[x, l, a], [x, l, b], [x, Math.max(l, hb), b], [x, Math.max(l, ha), a]], colour((l + Math.min(ha, hb)) / 2), Mat.Ribbed, face);
      }
    };
    for (const o of holes.filter((o) => mid > o.u0 && mid < o.u1).sort((p, q) => p.y0 - q.y0)) {
      put(o.y0);
      y = o.y1;
    }
    put(null);
  }
}

function shell(out: Smith, room: Smith) {
  const outer = (y: number): RGB => (y < 1.4 ? BLUE : y > 7.4 && y < 8.5 ? BAND : CLAD), inner = (y: number): RGB => (y < 1.4 ? [0.12, 0.17, 0.17] : WALL);
  const west = [WEST_DOOR, ...GABLE];
  gable(out, x0 - T, west, [-1, 0, 0], outer);
  gable(room, x0, west, [1, 0, 0], inner);
  gable(out, x1 + T, [EAST_DOOR], [1, 0, 0], outer);
  gable(room, x1, [EAST_DOOR], [-1, 0, 0], inner);
  // Long walls, between the clerestory windows.
  for (const s of [-1, 1]) {
    const z = s < 0 ? z0 : z1, holes = CLERESTORY.filter((o) => o.wall === (s < 0 ? "n" : "s"));
    for (const [m, at, face, col] of [[out, z + s * T, s, outer], [room, z, -s, inner]] as const) {
      const strip = (a: number, b: number, l: number, h: number) => {
        for (const [lo, hi] of [[0, 1.4], [1.4, 7.4], [7.4, 8.5], [8.5, 99]]) {
          const u = Math.max(lo, l), v = Math.min(hi, h);
          if (v > u) m.face([[a, u, at], [b, u, at], [b, v, at], [a, v, at]], col((u + v) / 2), Mat.Ribbed, [0, 0, face]);
        }
      };
      strip(x0 - T, x1 + T, 0, holes[0].y0);
      strip(x0 - T, x1 + T, holes[0].y1, eave);
      let a = x0 - T;
      for (const o of [...holes, { u0: x1 + T, u1: 0 }]) strip(a, o.u0, holes[0].y0, holes[0].y1), (a = o.u1);
    }
    // Eaves gutter and downpipes.
    out.beam([x0 - 1, eave - 0.1, z + s * (T + 0.25)], [x1 + 1, eave - 0.1, z + s * (T + 0.25)], 0.4, 0.35, CLAD, Mat.Steel);
    for (const x of TRUSSES) out.beam([x, 0, z + s * (T + 0.12)], [x, eave, z + s * (T + 0.12)], 0.16, 0.16, CLAD, Mat.Paint);
    room.solid((x0 + x1) / 2, z + (s * T) / 2, (x1 - x0) / 2 + T, T / 2 + 0.05, 0, eave);
  }
  // Roof: outside skin with ribs, inside lining, a ridge vent along the top.
  const N = 24, zs = Array.from({ length: N + 1 }, (_, i) => z0 + ((z1 - z0) * i) / N), over = 1.2;
  const top = (z: number): V3 => {
    const d = (2 * (ROOM.crown - eave) * (z - ROOM.z)) / 45 ** 2, l = Math.hypot(d, 1);
    return [0, 1 / l, d / l];
  };
  const ends = (i: number) => [zs[i], zs[i + 1], i === 0 ? zs[i] - 0.9 : zs[i], i === N - 1 ? zs[i + 1] + 0.9 : zs[i + 1]] as const;
  for (const [m, l, r, dy, s, col] of [[out, x0 - over, x1 + over + 1.6, 0.25, 1, ROOFING], [room, x0, x1, -0.35, -1, [0.32, 0.325, 0.31]]] as const) m.piece(() => {
    for (let i = 0; i < N; i++) {
      const [a, b, ea, eb] = ends(i), q = [[l, a, ea], [r, a, ea], [r, b, eb], [l, b, eb]].map(([x, u, z]) => {
        const n = top(u);
        return m.vertex([x, arch(u) + dy - (z !== u ? 0.35 : 0), z], [0, n[1] * s, n[2] * s], col as RGB, Mat.Ribbed);
      });
      if (s > 0) m.tri(q[0], q[2], q[1]), m.tri(q[0], q[3], q[2]);
      else m.tri(q[0], q[1], q[2]), m.tri(q[0], q[2], q[3]);
    }
  });
  for (let i = 0; i < N; i++) {
    const [a, b, ea, eb] = ends(i);
    // Barge boards on both gables.
    for (const x of [x0 - over, x1 + over + 1.6]) out.beam([x, arch(a) - 0.1, ea], [x, arch(b) - 0.1, eb], 0.16, 0.75, BLUE, Mat.Paint);
  }
  out.box((x0 + x1) / 2, ROOM.z, (x1 - x0) / 2 - 6, 1.6, ROOM.crown, ROOM.crown + 1.5, ROOFING, Mat.Ribbed);
  for (let x = x0 + 10; x < x1 - 6; x += 9) out.box(x, ROOM.z + 14, 1.1, 1.1, arch(ROOM.z + 14) - 0.2, arch(ROOM.z + 14) + 1.3, C.steel, Mat.Steel);
  // Solid: gables in pieces round their doors, and the roof as strips you can land on.
  const wall = (x: number, a: number, b: number, l: number, h: number) => room.solid(x, (a + b) / 2, T / 2 + 0.05, (b - a) / 2, l, h);
  wall(x0 - T / 2, z0, WEST_DOOR.u0, 0, eave + 2);
  wall(x0 - T / 2, WEST_DOOR.u1, z1, 0, eave + 2);
  wall(x0 - T / 2, WEST_DOOR.u0, WEST_DOOR.u1, WEST_DOOR.y1, eave + 2);
  wall(x1 + T / 2, z0, EAST_DOOR.u0, 0, eave + 2);
  wall(x1 + T / 2, EAST_DOOR.u1, z1, 0, eave + 2);
  wall(x1 + T / 2, EAST_DOOR.u0, EAST_DOOR.u1, EAST_DOOR.y1, eave + 3);
  for (const x of [x0 - T / 2, x1 + T / 2]) wall(x, ROOM.z - 24, ROOM.z + 24, eave + 2, ROOM.crown - 2.4);
  for (let i = 0; i < 18; i++) {
    const a = z0 + i * 5, mid = arch(a + 2.5);
    room.solid((x0 + x1) / 2, a + 2.5, (x1 - x0) / 2 + 1, 2.5, mid - 1.1, mid + 0.25);
  }
  // The floor, and the steel sill the doors run on.
  room.face([[x0 - T, 0, z0], [x1 + T, 0, z0], [x1 + T, 0, z1], [x0 - T, 0, z1]], [0.3, 0.3, 0.3], Mat.Floor, [0, 1, 0]);
  for (const x of [0.75, 1.55, 2.35]) out.box(x1 + T + x, ROOM.z, 0.06, 44, -0.02, 0.012, C.steel, Mat.Steel);
}

function steel(m: Smith) {
  const N = 20, zs = Array.from({ length: N + 1 }, (_, i) => z0 + 0.45 + ((z1 - z0 - 0.9) * i) / N);
  const upper = (z: number) => arch(z) - 0.75, lower = (z: number) => arch(z) - 0.95 - 2.1 * Math.min(1, (45 - Math.abs(z - ROOM.z)) / 9);
  for (const x of TRUSSES) {
    for (let i = 0; i < N; i++) {
      const a = zs[i], b = zs[i + 1], mid = (a + b) / 2;
      m.beam([x, upper(a), a], [x, upper(b), b], 0.28, 0.24, TRUSS, Mat.Paint);
      m.beam([x, lower(a), a], [x, lower(b), b], 0.28, 0.22, TRUSS, Mat.Paint);
      m.beam([x, lower(a), a], [x, upper(mid), mid], 0.12, 0.12, TRUSS, Mat.Paint);
      m.beam([x, upper(mid), mid], [x, lower(b), b], 0.12, 0.12, TRUSS, Mat.Paint);
    }
    for (const s of [-1, 1]) {
      const z = s < 0 ? z0 + 0.45 : z1 - 0.45;
      // Column: two flanges and a web; knee brace.
      for (const o of [-0.22, 0.22]) m.box(x, z + o, 0.18, 0.02, 0, eave - 0.6, TRUSS, Mat.Paint);
      m.box(x, z, 0.02, 0.2, 0, eave - 0.6, TRUSS, Mat.Paint);
      m.box(x, z, 0.24, 0.3, 0, 0.9, C.yellow, Mat.Hazard);
      m.solid(x, z, 0.2, 0.3, 0, eave);
      m.beam([x, eave - 3.4, z - s * 0.2], [x, lower(z - s * 4), z - s * 4], 0.18, 0.18, TRUSS, Mat.Paint);
    }
  }
  // Purlins, and ties between the lower chords.
  for (let i = 0; i <= N; i += 1) m.beam([x0, upper(zs[i]) + 0.22, zs[i]], [x1, upper(zs[i]) + 0.22, zs[i]], 0.12, 0.2, TRUSS, Mat.Paint);
  for (const i of [3, 7, 10, 13, 17]) m.beam([x0 + 0.6, lower(zs[i]), zs[i]], [x1 - 0.6, lower(zs[i]), zs[i]], 0.12, 0.14, TRUSS, Mat.Paint);
  for (const k of [0, 7]) for (const [a, b] of [[3, 7], [7, 10], [10, 13], [13, 17]]) m.beam([TRUSSES[k], lower(zs[a]), zs[a]], [TRUSSES[k + 1], lower(zs[b]), zs[b]], 0.06, 0.06, TRUSS, Mat.Paint), m.beam([TRUSSES[k + 1], lower(zs[a]), zs[a]], [TRUSSES[k], lower(zs[b]), zs[b]], 0.06, 0.06, TRUSS, Mat.Paint);
  // A run of ventilation duct, sprinkler pipes, a cable tray.
  const d = z0 + 11, dy = arch(d) - 3.9;
  m.lathe([x0 + 1, dy, d], 0, [[0, 0.55], [x1 - x0 - 2, 0.55]], [0.5, 0.51, 0.5], Mat.Steel, 14);
  for (let x = x0 + 5; x < x1; x += 7) m.lathe([x, dy, d], 0, [[0, 0.58], [0.12, 0.58]], [0.4, 0.4, 0.4], Mat.Steel, 14), m.box(x + 3, d, 0.35, 0.3, dy - 0.75, dy - 0.45, [0.4, 0.4, 0.4], Mat.Steel);
  for (const z of [ROOM.z - 18, ROOM.z + 18]) m.tube([[x0 + 0.3, lower(z) - 0.12, z], [x1 - 0.5, lower(z) - 0.12, z]], 0.05, C.red, Mat.Paint, 6);
}

function windows(out: Smith, room: Smith, glass: Smith) {
  const FRAME: RGB = [0.1, 0.14, 0.13];
  for (const o of [...GABLE, ...CLERESTORY]) {
    const w = o.u1 - o.u0, h = o.y1 - o.y0, end = o.wall === "w", at = end ? x0 - 0.2 : o.wall === "n" ? z0 - 0.2 : z1 + 0.2, side = o.wall === "s" ? 1 : -1;
    const v = (u: number, y: number, d = 0): V3 => (end ? [at + side * d, y, u] : [u, y, at + side * d]), look: V3 = end ? [1, 0, 0] : [0, 0, -side];
    const quad = (d: number) => [v(o.u0, o.y0, d), v(o.u1, o.y0, d), v(o.u1, o.y1, d), v(o.u0, o.y1, d)], uv = [[0, 0], [w, 0], [w, h], [0, h]] as const;
    glass.face(quad(0), C.dark, Mat.Window, look, uv);
    out.face(quad(0.02), C.dark, Mat.Window, [-look[0], 0, -look[2]], uv);
    const nu = Math.round(w / 1.175), nv = Math.round(h / 1.2);
    for (const m of [room, out]) {
      const d = m === room ? -0.05 : 0.08;
      for (let i = 0; i <= nu; i++) {
        const u = o.u0 + (w * i) / nu, t = i % 4 ? 0.055 : 0.13;
        m.beam(v(u, o.y0, d), v(u, o.y1, d), t, t, FRAME, Mat.Paint, m === out);
      }
      for (let j = 0; j <= nv; j++) {
        const y = o.y0 + (h * j) / nv, t = j % nv ? 0.055 : 0.13;
        m.beam(v(o.u0, y, d), v(o.u1, y, d), t, t, FRAME, Mat.Paint, m === out);
      }
      // Sill.
      m.beam(v(o.u0 - 0.1, o.y0 - 0.06, d * 3), v(o.u1 + 0.1, o.y0 - 0.06, d * 3), 0.3, 0.12, FRAME, Mat.Paint);
    }
  }
}

function lampRow(m: Smith, lamps: Lamp[]) {
  for (let i = 0; i < LAMPS.nx; i++)
    for (let j = 0; j < LAMPS.nz; j++) {
      const x = LAMPS.x0 + i * LAMPS.dx, z = LAMPS.z0 + j * LAMPS.dz, y = LAMPS.y, top = arch(z) - 3;
      if (top > y + 0.5) m.beam([x, y + 0.42, z], [x, top, z], 0.03, 0.03, C.dark, Mat.Paint);
      // Bell shade, ballast, the bright mouth.
      m.lathe([x, y, z], 1, [[-0.32, 0.44], [-0.1, 0.36], [0.05, 0.2], [0.12, 0.14]], [0.1, 0.13, 0.12], Mat.Gloss, 14);
      m.drum(x, z, 0.13, 0.11, y + 0.1, y + 0.44, C.grey, Mat.Paint, 10);
      m.disc([x, y - 0.24, z], 1, 0.4, [20, 14.6, 8.8], Mat.Glow, 14, -1);
      lamps.push({ x, y: Y + y - 0.4, z, c: [5, 3.4, 1.8], size: 1.5 });
    }
  // Cable trays the lamps hang from, one per row.
  for (let j = 0; j < LAMPS.nz; j++) {
    const z = LAMPS.z0 + j * LAMPS.dz + 0.5, y = Math.min(arch(z) - 3.1, 16.8);
    if (y > LAMPS.y + 0.6) m.box((x0 + x1) / 2, z, (x1 - x0) / 2 - 1, 0.12, y, y + 0.05, C.steel, Mat.Steel);
  }
}

function doors(out: Smith, room: Smith, marks: Smith, lamps: Lamp[]) {
  // East: six leaves, 11 m each, three run back to either side on their own tracks outside the wall.
  const H = EAST_DOOR.y1 + 0.3;
  out.box(x1 + T + 1.55, ROOM.z, 1.45, 45, H, H + 0.7, CLAD, Mat.Ribbed);
  out.box(x1 + T + 3.02, ROOM.z, 0.03, 45, H - 0.15, H + 0.75, BAND, Mat.Paint);
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const x = x1 + T + 0.75 + k * 0.8, z = ROOM.z + s * (EAST_DOOR.u1 - ROOM.z + 6.3 + (2 - k) * 1.25), hz = 5.6;
    out.box(x, z, 0.16, hz, 0.12, H - 0.05, [0.5, 0.52, 0.52], Mat.Ribbed, true);
    for (const y of [0.35, 5, 10, H - 0.35]) out.box(x + 0.2, z, 0.05, hz, y - 0.16, y + 0.16, C.steel, Mat.Paint);
    for (const e of [-1, 0, 1]) out.box(x + 0.2, z + e * (hz - 0.16), 0.05, 0.16, 0.12, H - 0.05, C.steel, Mat.Paint);
    out.box(x + 0.19, z, 0.03, hz - 0.4, 5.9, 8.1, C.dark, Mat.Pane);
    out.box(x + 0.22, z - s * (hz - 0.35), 0.03, 0.3, 0.12, 2.4, C.yellow, Mat.Hazard);
    for (const e of [-1, 1]) wheel(out, x, 0.14, z + e * (hz - 1), 0.14, 0.1);
    if (k === 2) marks.text(s < 0 ? "1" : "2", [x + 0.27, 11.6, z], [0, 0, -1], [0, 1, 0], 2.6, BLUE, 0, 1);
  }
  // West: the car's door, rolled up. Guides, drum box, a foot of curtain, bollards.
  const w = WEST_DOOR;
  for (const u of [w.u0 - 0.12, w.u1 + 0.12]) {
    out.box(x0 - T / 2, u, T / 2 + 0.12, 0.14, 0, w.y1 + 0.2, C.yellow, Mat.Hazard);
    room.box(x0 + 0.1, u, 0.1, 0.14, 0, w.y1 + 0.2, C.yellow, Mat.Hazard);
    for (const x of [x0 - 1.7, x0 + 1.3]) {
      const z = u + (u === w.u0 - 0.12 ? -0.45 : 0.45), m = x < x0 ? out : room;
      m.drum(x, z, 0.13, 0.13, 0, 1.05, C.yellow, Mat.Hazard, 12);
      m.solid(x, z, 0.15, 0.15, 0, 1.05);
    }
  }
  out.box(x0 - T / 2, (w.u0 + w.u1) / 2, T / 2 + 0.05, (w.u1 - w.u0) / 2, w.y1, w.y1 + 0.25, C.steel, Mat.Ribbed);
  room.box(x0 + 0.42, (w.u0 + w.u1) / 2, 0.4, (w.u1 - w.u0) / 2 + 0.3, w.y1 + 0.05, w.y1 + 0.95, C.steel, Mat.Ribbed);
  out.box(x0 - T - 0.8, (w.u0 + w.u1) / 2, 0.8, (w.u1 - w.u0) / 2 + 0.6, w.y1 + 0.5, w.y1 + 0.62, C.steel, Mat.Steel);
  for (const z of [w.u0 - 0.9, w.u1 + 0.9]) {
    out.box(x0 - T - 0.16, z, 0.14, 0.1, 3.1, 3.4, [7, 4.9, 2.7], Mat.Glow);
    lamps.push({ x: x0 - T - 0.4, y: Y + 3.2, z, c: [5, 3.4, 1.8], size: 1.2 });
  }
  // A side door for people, shut, with its own lamp.
  out.box(x0 - T - 0.03, w.u1 + 4, 0.04, 0.5, 0, 2.15, BAND, Mat.Paint);
  out.box(x0 - T - 0.1, w.u1 + 4, 0.08, 0.2, 2.4, 2.52, [6, 4.4, 2.6], Mat.Glow);
  // Floodlights over the big door, washing the name.
  for (const z of [-22, -11, 0, 11, 22]) {
    out.beam([x1 + T + 2.9, H + 0.6, ROOM.z + z], [x1 + T + 4.1, H + 0.9, ROOM.z + z], 0.06, 0.06, C.dark, Mat.Paint);
    out.box(x1 + T + 4.2, ROOM.z + z, 0.18, 0.3, H + 0.8, H + 1.05, C.dark, Mat.Paint);
    out.face([[x1 + T + 4.02, H + 0.85, ROOM.z + z - 0.26], [x1 + T + 4.02, H + 0.85, ROOM.z + z + 0.26], [x1 + T + 4.2, H + 1.06, ROOM.z + z + 0.26], [x1 + T + 4.2, H + 1.06, ROOM.z + z - 0.26]], [9, 7.6, 5.6], Mat.Glow, [-1, 1, 0]);
  }
}

function mezzanine(m: Smith, marks: Smith) {
  const M = MEZZ, y = M.y, fz = M.office, DECK: RGB = [0.3, 0.31, 0.31], len = (M.x1 - M.x0) / 2, cx = (M.x0 + M.x1) / 2;
  // Deck on posts, office on it, a gallery along the front with a railing.
  m.box(cx, (M.z0 + M.z1) / 2, len, (M.z1 - M.z0) / 2, y - 0.32, y, DECK, Mat.Steel);
  m.solid(cx, (M.z0 + M.z1) / 2, len, (M.z1 - M.z0) / 2, y - 0.32, y);
  m.box(cx, M.z1 + 0.02, len, 0.03, y - 0.34, y + 0.1, C.yellow, Mat.Hazard);
  for (let x = M.x0 + 6; x <= M.x1; x += 5.98) m.box(x, M.z1 - 0.3, 0.12, 0.12, 0, y - 0.3, TRUSS, Mat.Paint, true);
  const rail = (a: V3, b: V3, posts: number) => {
    for (const h of [0.55, 1.08]) m.beam([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], 0.05, 0.05, C.yellow, Mat.Paint);
    for (let i = 0; i <= posts; i++) {
      const t = i / posts, q: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      m.beam(q, [q[0], q[1] + 1.08, q[2]], 0.05, 0.05, C.yellow, Mat.Paint);
    }
  };
  rail([M.x0 + 0.1, y, M.z1 - 0.06], [M.x1, y, M.z1 - 0.06], 16);
  m.solid(cx, M.z1 - 0.06, len, 0.06, y, y + 1.1);
  // Stair, down to the east.
  const n = 20;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    m.box(M.stairX1 + (M.stairX0 - M.stairX1) * t, (M.stairZ0 + M.stairZ1) / 2, 0.17, (M.stairZ1 - M.stairZ0) / 2 - 0.06, y * t - 0.02 + 0.08, y * t + 0.11, C.steel, Mat.Steel);
  }
  for (const z of [M.stairZ0, M.stairZ1]) {
    m.beam([M.stairX1, 0.05, z], [M.stairX0, y + 0.02, z], 0.07, 0.28, DECK, Mat.Paint);
    rail([M.stairX1, 0.1, z], [M.stairX0, y, z], 7);
    m.solid((M.stairX0 + M.stairX1) / 2, z, (M.stairX1 - M.stairX0) / 2, 0.05, 0, y + 1);
  }
  // Office: a lit room behind glass. Its own light is painted in.
  const h = 3, w0 = M.x0 + 0.2, w1 = M.x1 - 1.2, lit = (k: number): RGB => [0.62 * k, 0.45 * k, 0.28 * k];
  m.face([[w0, y + 0.01, M.z0], [w1, y + 0.01, M.z0], [w1, y + 0.01, fz], [w0, y + 0.01, fz]], lit(0.3), Mat.Glow, [0, 1, 0]);
  m.face([[w0, y + h, M.z0], [w1, y + h, M.z0], [w1, y + h, fz], [w0, y + h, fz]], lit(0.9), Mat.Glow, [0, -1, 0]);
  m.face([[w0, y, M.z0 + 0.05], [w1, y, M.z0 + 0.05], [w1, y + h, M.z0 + 0.05], [w0, y + h, M.z0 + 0.05]], lit(0.8), Mat.Glow, [0, 0, 1]);
  m.box(cx, (M.z0 + fz) / 2, len, (fz - M.z0) / 2 + 0.15, y + h, y + h + 0.18, WALL, Mat.Paint);
  for (let x = w0 + 2.2; x < w1; x += 3.4) {
    m.box(x, M.z0 + 3.4, 1.1, 0.12, y + h - 0.12, y + h - 0.04, [6.5, 5.6, 4.4], Mat.Glow);
    m.box(x, M.z0 + 4.6, 0.8, 0.4, y + 0.7, y + 0.76, lit(0.22), Mat.Glow);
    m.box(x + 0.1, M.z0 + 4.4, 0.3, 0.03, y + 0.85, y + 1.2, [0.12, 0.3, 0.5], Mat.Glow);
    m.box(x - 0.5, M.z0 + 3.4, 0.25, 0.25, y, y + 1.15, lit(0.08), Mat.Glow);
  }
  // On its back wall: charts, a map of the bay, shelves.
  for (const [x, w2, col] of [[2.6, 1.3, [0.08, 0.17, 0.26]], [6.4, 1.9, [0.55, 0.5, 0.42]], [11, 1.1, [0.45, 0.12, 0.05]], [15.4, 2.2, [0.12, 0.22, 0.2]], [20, 1, [0.5, 0.45, 0.3]]] as const) m.box(w0 + x, M.z0 + 0.08, w2 / 2, 0.02, y + 1.1, y + 2.2, col, Mat.Glow);
  m.box(cx, fz, len - 0.7, 0.07, y, y + 0.95, [0.16, 0.22, 0.22], Mat.Ribbed);
  m.solid(cx, (M.z0 + fz) / 2, len - 0.4, (fz - M.z0) / 2, y, y + h);
  for (let x = w0; x <= w1 + 0.01; x += (w1 - w0) / 13) m.beam([x, y + 0.9, fz], [x, y + h, fz], 0.08, 0.1, [0.14, 0.18, 0.18], Mat.Paint);
  for (const q of [0.95, 2.45, h]) m.beam([w0, y + q, fz], [w1, y + q, fz], 0.08, 0.08, [0.14, 0.18, 0.18], Mat.Paint);
  m.face([[w1, y, M.z0], [w1, y, fz], [w1, y + h, fz], [w1, y + h, M.z0]], [0.16, 0.22, 0.22], Mat.Ribbed, [1, 0, 0]);
  marks.text("FLIGHT OPERATIONS", [cx - 2, y - 0.16, M.z1 + 0.06], [1, 0, 0], [0, 1, 0], 0.2, C.white, 0.25);
  // Under it: the workshop, with its own strip lights.
  for (let x = M.x0 + 3; x < M.x1; x += 6) m.box(x, M.z0 + 3.6, 1.2, 0.07, y - 0.45, y - 0.38, [8, 6.6, 4.8], Mat.Glow);
}

async function contents(p: HangarParts, breathe: () => Promise<void>) {
  const { props: m, marksIn: k } = p, rand = mulberry32(1962), put = (x: number, z: number, a = 0, s = 1) => m.at(x, Y, z, a, s);
  // Workshop along the north wall, under the office.
  for (const x of [2.4, 5.4, 8.4, 13.4, 16.4]) put(x0 + x, z0 + 0.75, 0), bench(m, 2.7);
  for (let i = 0; i < 6; i++) {
    put(x0 + 19.2 + i * 0.62, z0 + 0.45);
    m.box(0, 0, 0.3, 0.28, 0, 1.95, i % 2 ? C.blue : [0.05, 0.13, 0.27], Mat.Paint, true);
    m.box(0.18, 0.285, 0.03, 0.01, 1.0, 1.12, C.steel, Mat.Steel);
  }
  put(x0 + 11, z0 + 3.4, 0.1), chest(m);
  put(x0 + 4, z0 + 5.2, -0.4), chest(m, C.navy, 0.9, 1.0);
  put(x0 + 15, z0 + 5, 0.3), hardcase(m, 0.7, 0.45, 0.6);
  // Compressor.
  put(x0 + 20.6, z0 + 3.6, 0);
  m.lathe([-0.7, 0.55, 0], 0, [[0, 0.1], [0.12, 0.32], [1.3, 0.32], [1.42, 0.1]], C.red, Mat.Gloss, 16);
  m.box(0, 0, 0.35, 0.2, 0.88, 1.25, C.grey, Mat.Paint);
  m.solid(0, 0, 0.8, 0.4, 0, 1.2);
  await breathe();

  // By the car: what you'd want next to a car, all of it more than 4 m from the bay.
  put(x0 + 21, CAR_BAY.z - 9.2, 0.06), chest(m, C.red, 1.4, 1.25);
  put(x0 + 23, CAR_BAY.z - 9.3, -0.05), chest(m, C.red, 1.1, 1.0);
  put(x0 + 18.6, CAR_BAY.z - 9.4, 0);
  for (let i = 0; i < 4; i++) m.lathe([0, i * 0.23, 0], 1, [[0, 0.2], [0.01, 0.31], [0.11, 0.335], [0.21, 0.31], [0.22, 0.2]], C.tyre, Mat.Rubber, 18), m.lathe([0.85, i * 0.23, 0.1], 1, [[0, 0.2], [0.01, 0.31], [0.11, 0.335], [0.21, 0.31], [0.22, 0.2]], C.tyre, Mat.Rubber, 18);
  m.solid(0.4, 0, 0.8, 0.35, 0, 0.92);
  put(x0 + 26, CAR_BAY.z - 9, 0.4), extinguisher(m);
  put(x0 + 28.5, CAR_BAY.z - 8.8, 2.9);
  // Trolley jack.
  m.box(0, 0, 0.42, 0.16, 0.08, 0.2, C.red, Mat.Gloss);
  m.beam([0.35, 0.2, 0], [1.0, 0.95, 0], 0.035, 0.035, C.steel);
  for (const x of [-0.3, 0.3]) for (const z of [-0.18, 0.18]) wheel(m, x, 0.06, z, 0.06, 0.04);

  // North-east: the crew's trainer, a ladder at its cockpit, chocks.
  put(6789.5, 2411, -0.5), trainer(m);
  k.at(6789.5, Y, 2411, -0.5);
  for (const s of [-1, 1]) k.text("LAZARUS", [0.1, 1.58, s * 1.055], [s, 0, 0], [0, 1, 0], 0.36, C.navy, 0, 1);
  put(6791.2, 2415.6, 1.1), ladder(m, 2.2);
  put(6781, 2404.5, 0.5), chest(m, C.navy);
  put(6801.5, 2402, -0.3), platform(m, 2.8);
  for (let i = 0; i < 5; i++) put(6776 + i * 0.7, z0 + 0.6, 0), drumBarrel(m, 0, 0, [C.blue, C.blue, C.orange, C.green, C.blue][i]);
  put(6795, z0 + 0.8, 0), shelving(m, 9, 3.8, 91);
  await breathe();

  // South: the engine under the gantry crane, tools round it, crates and stores along the wall.
  put(6779, 2467, 0.12), engine(m);
  put(6779, 2467, 0.12), gantry(m, 4.6, 6.4);
  put(6783.5, 2464.2, -0.5), chest(m);
  put(6783.6, 2470, 2.2), chest(m, C.navy, 0.9, 0.95);
  put(6775, 2471.5, -0.3), platform(m, 1.6);
  put(6776.2, 2463.6, 0.3), hardcase(m, 0.55, 0.35, 0.4), hardcase(m, 0.5, 0.33, 0.35, 0.42, C.olive);
  put(6799, 2473, Math.PI + 0.02), bowser(m);
  k.at(6799, Y, 2473, Math.PI + 0.02);
  for (const s of [-1, 1]) k.text("JET A-1", [-1.4, 1.95, s * 1.2], [s, 0, 0], [0, 1, 0], 0.55, C.navy, 0, 1);
  put(6738, 2480.5, 0), shelving(m, 9, 4.9, 1234);
  put(6748.6, 2480.5, 0), shelving(m, 9, 4.9, 777);
  // Crates for the Moon: a stack with stencils.
  const crates: [number, number, number, number, number, number][] = [[6741, 2466, 1.2, 0.9, 1.5, 0.08], [6743.8, 2466.2, 1.0, 0.9, 1.2, -0.05], [6741.2, 2468.6, 1.3, 1.0, 1.8, 0], [6744.3, 2468.8, 1.1, 0.8, 1.1, 0.1], [6747.3, 2467.4, 0.8, 0.8, 1.2, 0.3]];
  for (const [x, z, hx, hz, h, a] of crates) {
    put(x, z, a), crate(m, hx, hz, h);
    k.at(x, Y, z, a);
    k.text("LAZARUS", [0, h * 0.66, -hz - 0.045], [-1, 0, 0], [0, 1, 0], 0.2, C.dark, 0, 1);
    k.text("THIS WAY UP ^", [0, h * 0.4, -hz - 0.045], [-1, 0, 0], [0, 1, 0], 0.11, C.dark);
  }
  put(6741.1, 2466.1, 0.3), crate(m, 0.7, 0.6, 0.9, 1.52);
  put(6749.8, 2470.6, -0.9), forklift(m);
  for (const [x, z, c] of [[6753.4, 2474.4, C.orange], [6755, 2475.2, C.dark], [6736, 2461.5, C.green]] as const) put(x, z, rand() * 3), reel(m, c);
  for (const x of [6762, 6765, 6768.6, 6787, 6790]) put(x, z1 - 0.75, Math.PI), bench(m, 2.7);
  put(6772.4, 2481.4, 0.2), ladder(m, 3.4);
  for (let i = 0; i < 7; i++) put(6793.5 + (i % 4) * 0.68, z1 - 0.7 - Math.floor(i / 4) * 0.68), drumBarrel(m, 0, 0, i % 3 ? C.navy : C.orange);
  await breathe();
  // Hoses and cables on the floor: from the wall to the engine, from the compressor out.
  put(0, 0);
  const wander = (a: readonly [number, number], b: readonly [number, number], s: number) => Array.from({ length: 26 }, (_, i): V3 => {
    const t = i / 25, w = Math.sin(t * Math.PI) * s, nx = -(b[1] - a[1]), nz = b[0] - a[0], l = Math.hypot(nx, nz);
    const o = w * Math.sin(t * 9 + s);
    return [a[0] + (b[0] - a[0]) * t + (nx / l) * o, 0.025, a[1] + (b[1] - a[1]) * t + (nz / l) * o];
  });
  m.at(0, Y, 0);
  m.tube(wander([6778, 2468.2], [6771, z1 - 0.5], 1.1), 0.022, C.orange);
  m.tube(wander([6781, 2468], [6786.2, z1 - 0.8], 0.8), 0.03, C.dark);
  m.tube(wander([6753.5, 2398.8], [6783, 2409], 1.4), 0.024, C.red);
  for (const [x, z] of [[6771.4, 2461.2], [6787, 2461.4], [6787.4, 2472.6], [6795.5, 2417.6], [6783.2, 2418.6], [x1 - 1.2, 2451.8], [x1 - 1.2, 2456.4]]) cone(m, x, z);
  // On the walls: panels, extinguishers, first aid, a clock over the west door.
  for (const x of [TRUSSES[3] + 1.2, TRUSSES[5] + 1.2]) for (const s of [-1, 1]) {
    const z = s < 0 ? z0 + 0.12 : z1 - 0.12;
    m.box(x + 4, z, 0.55, 0.14, 0.6, 2.2, C.grey, Mat.Paint);
    m.box(x + 5.2, z, 0.3, 0.12, 0.9, 1.9, C.grey, Mat.Paint);
    m.at(x + 6.4, Y + 0.6, z - s * 0.12), extinguisher(m), m.at(0, Y, 0);
  }
  m.lathe([x0 + 0.02, 7.7, 2428], 0, [[0, 0.62], [0.1, 0.62], [0.1, 0.55]], C.dark, Mat.Gloss, 24);
  m.disc([x0 + 0.09, 7.7, 2428], 0, 0.56, [0.9, 0.86, 0.78], Mat.Glow, 24);
  for (const [a, l] of [[2.2, 0.32], [5.1, 0.47]]) m.beam([x0 + 0.13, 7.7, 2428], [x0 + 0.13, 7.7 + Math.cos(a) * l, 2428 - Math.sin(a) * l], 0.045, 0.02, C.dark, Mat.Paint);
  // Flags hung from the trusses, either side of the way in.
  const cloth = (x: number, z: number, w: number, h: number, top: number, mat: Mat, col: RGB) => {
    const nu = 14;
    m.piece(() => {
    const id = Array.from({ length: nu + 1 }, (_, i) => {
      const u = i / nu, b = 0.13 * Math.sin(u * 13) + 0.07 * Math.sin(u * 29 + 1);
      const d = 0.13 * 13 * Math.cos(u * 13) + 0.07 * 29 * Math.cos(u * 29 + 1), l = Math.hypot(d / w, 1), n: V3 = [1 / l, 0, d / w / l];
      return [0, 1].map((v) => m.vertex([x + b * (1.2 - v), top - h * (1 - v), z + w / 2 - w * u], n, col, mat, u, v));
    });
    for (let i = 0; i < nu; i++) m.tri(id[i][0], id[i + 1][0], id[i + 1][1]), m.tri(id[i][0], id[i + 1][1], id[i][1]);
    });
    m.beam([x, top + 0.04, z - w / 2 - 0.2], [x, top + 0.04, z + w / 2 + 0.2], 0.07, 0.07, C.steel, Mat.Steel);
    for (const s of [-1, 1]) m.beam([x, top, z + (s * w) / 2], [x, arch(z) - 2.8, z + (s * w) / 2], 0.02, 0.02, C.steel, Mat.Steel);
  };
  cloth(TRUSSES[2] + 0.4, ROOM.z - 16.5, 10.6, 5.6, 14.7, Mat.Flag, C.white);
  cloth(TRUSSES[2] + 0.4, ROOM.z + 16.5, 10.6, 5.6, 14.7, Mat.Paint, C.navy);
  k.at(0, Y, 0);
  k.text("*", [TRUSSES[2] + 0.75, 12.6, ROOM.z + 16.5], [0, 0, -1], [0, 1, 0], 2, C.white, 0.04);
  k.text("LAZARUS", [TRUSSES[2] + 0.75, 10.35, ROOM.z + 16.5], [0, 0, -1], [0, 1, 0], 1.1, C.white, 0.04, 1);
}

function floorPaint(k: Smith) {
  const YEL: RGB = [0.6, 0.35, 0.03], WHT: RGB = [0.62, 0.61, 0.56], GRN: RGB = [0.035, 0.15, 0.08], RED: RGB = [0.42, 0.04, 0.03], y = 0.004, rand = mulberry32(5);
  k.at(0, Y, 0);
  const flat = (t: string, x: number, z: number, h: number, col: RGB, way: "w" | "e", style = 0) => k.text(t, [x, 0.006, z], [0, 0, way === "w" ? -1 : 1], [way === "w" ? -1 : 1, 0, 0], h, col, 0, style);
  // The car's bay: a white box with its corners, the lane out to the west door, arrows.
  const B = CAR_BAY, hx = 3.4, hz = 1.9;
  k.line([[B.x - hx, B.z - hz], [B.x + hx, B.z - hz], [B.x + hx, B.z + hz], [B.x - hx, B.z + hz]], 0.05, WHT, y);
  for (const s of [-1, 1]) {
    k.patch(B.x, B.z + s * (hz + 0.65), hx, 0.55, YEL, Mat.Hatch, y);
    k.line([[B.x - hx - 0.4, B.z + s * 2.7], [x0 - T, B.z + s * 2.7]], 0.05, YEL, y, [1.4, 0.6]);
    // Tyre marks out of the door.
    for (const o of [0, 0.25]) k.patch(x0 + 13, B.z + s * (0.75 + o * 0.4), 13.5, 0.12, [0.02, 0.02, 0.02], Mat.Scuff, 0.003, [13.5, 0.12, 3 + o * 40 + s]);
  }
  for (const x of [x0 + 8, x0 + 18]) flat("^", x, B.z, 1.5, WHT, "w");
  flat("01", B.x + hx + 1.1, B.z, 0.9, WHT, "w", 1);
  // Walkway from the pad: along the south of the middle, then across to the car.
  const way: [number, number][] = [[x1 + T, ROOM.z + 14], [B.x + 9.5, ROOM.z + 14], [B.x + 9.5, B.z + 5.4], [B.x + 5, B.z + 5.4]];
  const green = (a: number, b: number, c: number, d: number) => k.patch((a + b) / 2, (c + d) / 2, (b - a) / 2, (d - c) / 2, GRN, Mat.Line, 0.003, [(b - a) / 2, 0, 0]);
  green(B.x + 8.7, x1 + T, ROOM.z + 13.2, ROOM.z + 14.8);
  green(B.x + 8.7, B.x + 10.3, B.z + 6.2, ROOM.z + 13.2);
  green(B.x + 5, B.x + 10.3, B.z + 4.6, B.z + 6.2);
  for (const o of [-0.85, 0.85]) k.line(way.map(([x, z], i): [number, number] => [x - (i === 1 || i === 2 ? o : 0), z + o]), 0.05, WHT, y);
  for (const x of [6803, 6795, 6787]) flat("^", x, ROOM.z + 14, 0.8, WHT, "w");
  // The middle: towing line, the mission's badge.
  k.line([[x1 + T, ROOM.z], [B.x + 13, ROOM.z]], 0.09, YEL, y);
  k.text("*", [6789, 0.006, ROOM.z], [0, 0, -1], [-1, 0, 0], 4.6, [0.08, 0.12, 0.22]);
  // Keep-clear boxes round the engine, the panels, the stairs.
  k.line([[6771.4, 2461], [6787, 2461], [6787, 2473], [6771.4, 2473]], 0.06, RED, y, [0, 0], false);
  k.line([[6787, 2473], [6771.4, 2473], [6771.4, 2461]], 0.06, RED, y);
  k.patch(MEZZ.stairX1 + 0.8, (MEZZ.stairZ0 + MEZZ.stairZ1) / 2, 0.7, 1, YEL, Mat.Hatch, y);
  k.line([[x0 + 1, z0 + 9.9], [x0 + 24, z0 + 9.9]], 0.05, YEL, y);
  k.line([[x1 - 0.5, z0 + 15], [x1 - 0.5, z1 - 15]], 0.2, YEL, y);
  for (let i = 0; i < 46; i++) k.patch(x0 + 4 + rand() * 68, z0 + 12 + rand() * 70, 0.6 + rand() * 4, 0.12 + rand() * 0.9, [0.035, 0.03, 0.026], Mat.Scuff, 0.002, [0, 0, 0], rand() * 3);
}

function words(k: Smith, out: Smith, room: Smith) {
  k.at(0, Y, 0);
  out.at(0, Y, 0);
  // Over the big door, in the evening shade, lit by its floods.
  out.text("LAZARUS", [x1 + T + 0.03, 18.45, ROOM.z - 2.4], [0, 0, -1], [0, 1, 0], 2.5, BLUE, 0, 1);
  out.text("*", [x1 + T + 0.03, 18.6, ROOM.z + 11.5], [0, 0, -1], [0, 1, 0], 2.6, BAND);
  out.text("IDLEWILD FIELD  HANGAR 1", [x1 + T + 3.07, EAST_DOOR.y1 + 0.63, ROOM.z], [0, 0, -1], [0, 1, 0], 0.48, C.white, 0.15);
  // West side, for whoever drives in.
  out.text("LAZARUS", [x0 - T - 0.03, 6.75, WEST_DOOR.u1 + 9.5], [0, 0, 1], [0, 1, 0], 0.9, BLUE, 0, 1);
  out.text("HANGAR 1", [x0 - T - 0.03, 5.5, WEST_DOOR.u1 + 9.5], [0, 0, 1], [0, 1, 0], 0.6, BAND);
  out.text("4.8 m", [x0 - T - 0.03, WEST_DOOR.y1 + 0.95, 2428], [0, 0, 1], [0, 1, 0], 0.3, C.dark);
  // On the roof, for whoever flies over.
  out.text("IDLEWILD", [ROOM.x0 + 38, arch(ROOM.z + 22) + 0.34, ROOM.z + 22], [1, 0, 0], [0, 0.2, -0.98], 9, [0.62, 0.62, 0.6], 0, 1);
  // Inside: exit sign, safety boards.
  k.text("NEW YORK CITY  <", [x0 + 0.86, WEST_DOOR.y1 + 0.5, 2428], [0, 0, -1], [0, 1, 0], 0.36, C.dark);
  room.at(0, Y, 0);
  room.box(x0 + 0.12, WEST_DOOR.u1 + 1.6, 0.06, 0.5, 2.5, 2.8, [0.05, 1.5, 0.45], Mat.Glow);
  k.text("EXIT", [x0 + 0.2, 2.65, WEST_DOOR.u1 + 1.6], [0, 0, -1], [0, 1, 0], 0.18, [1, 1, 1], 1.6);
  for (const [z, w] of [[2440, "SAFETY FIRST"], [2452, "NO NAKED FLAME"], [2464, "FLY HOME"]] as const) {
    room.box(x0 + 0.06, z, 0.03, 2.2, 5.9, 6.8, C.white, Mat.Paint);
    k.text(w, [x0 + 0.11, 6.35, z], [0, 0, -1], [0, 1, 0], 0.42, C.navy);
  }
}
