import { mulberry32 } from "../../engine/noise";
import { CARGO_APRON, DRIVE_Z, FIRE, GATE_PAVED, HANGAR2, HOLD, JETS, LINKS, PAD, PAD_SLAB, ROOM, RUNWAY, STANDS, STOP_Z, TAXI, TERMINAL_APRON, Y } from "./plan";
import { Mat, type RGB, type Smith } from "./smith";

const YELLOW: RGB = [0.62, 0.38, 0.045], WHITE: RGB = [0.62, 0.61, 0.57], RED: RGB = [0.5, 0.05, 0.035], ORANGE: RGB = [0.7, 0.24, 0.03];
type P = readonly [number, number];
/** Quarter turn from one straight into another, for centre lines. */
const bend = (x: number, z: number, sx: number, sz: number, r: number): P[] =>
  Array.from({ length: 13 }, (_, i) => {
    const t = (i / 12) * (Math.PI / 2);
    return [x + sx * r * (1 - Math.sin(t)), z + sz * r * (1 - Math.cos(t))] as const;
  });

/** Everything painted on the outdoor paving but the runway: FAA colours (yellow for aircraft, white for vehicles and the pad). */
export function markings(m: Smith) {
  const rand = mulberry32(77), T = TAXI;
  m.at(0, Y, 0);
  const flat = (words: string, x: number, z: number, h: number, col: RGB, way: "n" | "s" | "e" | "w" = "n", style = 0) => {
    // `way`: which way someone reading it is looking.
    const [r, u] = { n: [[1, 0, 0], [0, 0, -1]], s: [[-1, 0, 0], [0, 0, 1]], e: [[0, 0, 1], [1, 0, 0]], w: [[0, 0, -1], [-1, 0, 0]] }[way] as [[number, number, number], [number, number, number]];
    return m.text(words, [x, 0.014, z], r, u, h, col, 0, style);
  };
  // Taxiway A and its links: centre lines with curves both ways, double edge lines, hold short lines.
  m.line([[T.x0, T.z], [T.x1, T.z]], 0.15, YELLOW);
  const stops = [T.x0, ...LINKS.flatMap((x) => [x - T.half, x + T.half]), T.x1];
  for (let i = 0; i < stops.length; i += 2) if (stops[i + 1] - stops[i] > 56) for (const e of [T.half - 0.7, T.half - 1.15]) m.line([[stops[i] + 26, T.z + e], [stops[i + 1] - 26, T.z + e]], 0.075, YELLOW);
  for (const [i, x] of LINKS.entries()) {
    m.line([[x, T.z], [x, RUNWAY.z]], 0.15, YELLOW);
    for (const s of [-1, 1]) {
      if (x + s * 34 > T.x0 && x + s * 34 < T.x1) m.line(bend(x, T.z, s, 1, 34), 0.15, YELLOW);
      m.line(bend(x, RUNWAY.z, s, -1, 46), 0.15, YELLOW);
      for (const e of [T.half - 0.7, T.half - 1.15]) m.line([[x + s * e, T.z + T.half + 26], [x + s * e, RUNWAY.z - 64]], 0.075, YELLOW);
    }
    // Two solid, two dashed; the solid ones on the side that must stop.
    const z = RUNWAY.z - HOLD;
    for (const [k, o] of [-0.9, -0.3, 0.3, 0.9].entries()) m.line([[x - T.half + 1.4, z + o], [x + T.half - 1.4, z + o]], 0.15, YELLOW, 0.013, k < 2 ? [0, 0] : [1.8, 0.5]);
    flat(`9L-27R`, x - 6.4, z - 4.5, 1.8, WHITE, "s");
    flat(`A${i + 1}`, x + 6.4, z - 4.5, 1.8, YELLOW, "s");
    for (let k = 0; k < 3; k++) m.patch(x + (rand() - 0.5) * 7, z - 20 - k * 22, 0.7, 11, [0.03, 0.03, 0.03], Mat.Scuff, 0.008, [0.7, 11, rand() * 50]);
  }
  for (const x of [5800, 6100, 7200, 7500, 7790, PAD.x]) {
    const from = x === PAD.x ? PAD.z + PAD.radius + 6 : x < 6500 ? CARGO_APRON.z1 - 40 : 2548;
    m.line([[x, T.z], [x, from]], 0.15, YELLOW);
    for (const s of [-1, 1]) m.line(bend(x, T.z, s, -1, 34), 0.15, YELLOW);
  }

  // The stands: a taxilane, then a lead-in line and stop bars for each.
  m.line([[TERMINAL_APRON.x0 + 40, 2548], [7830, 2548]], 0.15, YELLOW);
  for (const [i, s] of STANDS.entries()) {
    m.line([[s.x, STOP_Z + 4], [s.x, 2516]], 0.15, YELLOW);
    m.line(bend(s.x, 2548, 1, -1, 32), 0.15, YELLOW);
    m.line([[s.x - 2.2, STOP_Z + 6], [s.x + 2.2, STOP_Z + 6]], 0.2, YELLOW);
    flat(`${20 + i * 2}`, s.x + 5, 2512, 2.6, YELLOW);
    const w = s.kind === "wide" ? 33 : 21.5, back = s.kind === "wide" ? 2440 : 2412;
    for (const k of [-1, 1]) {
      m.line([[s.x + k * w, 2354], [s.x + k * w, back + 6]], 0.1, RED);
      m.patch(s.x + k * (w - 5), 2360, 3.6, 5, WHITE, Mat.Hatch);
    }
    m.line([[s.x - w, back + 6], [s.x + w, back + 6]], 0.1, RED);
    for (let k = 0; k < 3; k++) m.patch(s.x + (rand() - 0.5) * 16, 2376 + rand() * 40, 1.5 + rand() * 3, 1.5 + rand() * 4, [0.035, 0.03, 0.028], Mat.Scuff, 0.008);
  }
  // Vehicles: a road of their own along the south of the apron, and one in front of the terminal.
  for (const [z, a, b] of [[2595, 6966, 7850], [2351.5, 7090, 7840]] as const) {
    for (const s of [-3.9, 3.9]) if (z > 2500 || s > 0) m.line([[a, z + s], [b, z + s]], 0.08, WHITE);
    m.line([[a, z], [b, z]], 0.07, WHITE, 0.012, [6, 0.5]);
  }
  for (const j of JETS) if (j.kind === "freighter") {
    m.line([[j.x, j.z + 6], [j.x, 2556]], 0.15, YELLOW);
    m.line([[j.x - 36, 2410], [j.x + 36, 2410], [j.x + 36, 2500], [j.x - 36, 2500], [j.x - 36, 2410]], 0.1, RED);
  }
  m.line([[CARGO_APRON.x0 + 30, 2556], [CARGO_APRON.x1 - 30, 2556]], 0.15, YELLOW);

  // The pad: touchdown circle, a ring of orange, a big L, and the way to the hangar.
  const ring = (r: number, half: number, col: RGB, dash: readonly [number, number] = [0, 0], y = 0.012) =>
    m.line(Array.from({ length: 97 }, (_, i) => [PAD.x + Math.cos((i / 96) * Math.PI * 2) * r, PAD.z + Math.sin((i / 96) * Math.PI * 2) * r] as const), half, col, y, dash, true);
  ring(PAD.radius - 1.4, 0.6, WHITE);
  ring(PAD.radius - 4, 0.4, ORANGE, [(2 * Math.PI * (PAD.radius - 4)) / 48, 0.5]);
  ring(26, 0.3, WHITE, [(2 * Math.PI * 26) / 40, 0.66]);
  flat("L", PAD.x, PAD.z, 21, WHITE, "n", 1);
  flat("LAZARUS", PAD.x, PAD.z + 35, 3, WHITE, "n", 1);
  flat("1", PAD_SLAB.x1 - 12, PAD_SLAB.z1 - 12, 9, YELLOW);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.line([[PAD.x + x * 56, PAD.z + z * 40], [PAD.x + x * 56, PAD.z + z * 56], [PAD.x + x * 40, PAD.z + z * 56]], 0.25, WHITE);
  // On foot from the ramp to the hangar door: a green walkway.
  for (const s of [-1.3, 1.3]) m.line([[PAD.x - PAD.radius - 1, ROOM.z + 14 + s], [ROOM.x1 + 1, ROOM.z + 14 + s]], 0.08, WHITE);
  m.line([[PAD.x - PAD.radius - 1, ROOM.z + 14], [ROOM.x1 + 1, ROOM.z + 14]], 1.15, [0.04, 0.19, 0.09], 0.01);
  for (let x = ROOM.x1 + 6; x < PAD.x - PAD.radius; x += 9) flat("^", x, ROOM.z + 14, 1.1, WHITE, "w");
  // Towing line into the hangar, clear of the big doors' tracks.
  m.line([[PAD.x - PAD.radius, ROOM.z], [ROOM.x1 + 1, ROOM.z]], 0.15, YELLOW);
  m.line([[ROOM.x1 + 5, ROOM.z - 32], [ROOM.x1 + 5, ROOM.z + 32]], 0.15, RED);
  flat("KEEP CLEAR OF DOORS", ROOM.x1 + 7, ROOM.z - 18, 0.8, RED, "w");
  for (let i = 0; i < 16; i++) m.patch(ROOM.x1 + 3 + rand() * 36, ROOM.z + (rand() - 0.5) * 60, 2 + rand() * 8, 0.3 + rand() * 0.6, [0.03, 0.028, 0.026], Mat.Scuff, 0.008);

  m.line([[HANGAR2.x, HANGAR2.z + HANGAR2.hz + 1], [HANGAR2.x, PAD_SLAB.z0 + 14]], 0.15, YELLOW);
  m.line([[7086, 2440], [PAD.x + 60, 2440]], 0.07, WHITE, 0.012, [6, 0.5]);
  flat("FIRE", FIRE.x, FIRE.z + 30, 3, YELLOW, "n", 1);
  m.patch(FIRE.x, FIRE.z + 38, 30, 4, YELLOW, Mat.Hatch);

  // Tyres: tugs and trucks turning on the pad and towards the hangar, always in pairs.
  const RUBBER: RGB = [0.03, 0.03, 0.032];
  for (let i = 0; i < 64; i++) {
    let x = 6818 + rand() * 140, z = 2384 + rand() * 112, a = rand() < 0.6 ? (rand() - 0.5) * 0.7 + (rand() < 0.5 ? Math.PI : 0) : rand() * 6.28;
    const bend = (rand() - 0.5) * 0.13, track = rand() < 0.5 ? 0.78 : 1.15, wide = 0.09 + rand() * 0.07, n = 6 + Math.floor(rand() * 15), left: [number, number][] = [], right: [number, number][] = [];
    for (let k = 0; k < n; k++, a += bend) {
      const c = Math.cos(a), s = Math.sin(a);
      left.push([x + s * track, z + c * track]);
      right.push([x - s * track, z - c * track]);
      x += c * 1.4;
      z -= s * 1.4;
    }
    m.tyre(left, wide, RUBBER, 0.006, i * 3.1);
    m.tyre(right, wide, RUBBER, 0.006, i * 3.1 + 1.3);
  }

  // Behind the hangar: the car's way out to the gate road, and a few bays.
  for (const s of [-3.4, 3.4]) m.line([[ROOM.x0 - 0.6, 2428 + s], [6718, 2428 + s]], 0.07, YELLOW);
  flat("<", 6724, 2428, 2.4, WHITE, "n");
  for (let i = 0; i <= 7; i++) m.line([[6720, 2442 + i * 2.7 + 6], [6725.4, 2442 + i * 2.7 + 6]], 0.05, WHITE);
  for (const x of [6706.3, 6716.7]) m.line([[x, 2208], [x, x < 6710 ? 2419 : 2400]], 0.06, WHITE);
  m.line([[6711.5, 2208], [6711.5, 2419]], 0.06, YELLOW, 0.012, [9, 0.33]);

  // The gate road, as far as it is ours.
  const beside = (o: number) => GATE_PAVED.map(([x, z], i): [number, number] => {
    const a = GATE_PAVED[Math.max(0, i - 1)], b = GATE_PAVED[Math.min(GATE_PAVED.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [x - ((b[1] - a[1]) / l) * o, z + ((b[0] - a[0]) / l) * o];
  });
  for (const o of [-0.18, 0.18]) m.line(beside(o), 0.06, YELLOW);
  for (const o of [-6.5, 6.5]) m.line(beside(o).filter(([, z]) => o < 0 || z > DRIVE_Z + 14), 0.06, WHITE);

  // Terminal Drive: two ways, and its forecourt; car parks.
  const w0 = 6240;
  for (const s of [-0.18, 0.18]) m.line([[w0, DRIVE_Z + s], [7850, DRIVE_Z + s]], 0.06, YELLOW);
  for (const s of [-6.5, 6.5]) m.line([[w0, DRIVE_Z + s], [7850, DRIVE_Z + s]], 0.06, WHITE);
  for (const s of [-3.4, 3.4]) m.line([[w0, DRIVE_Z + s], [7850, DRIVE_Z + s]], 0.05, WHITE, 0.012, [9, 0.33]);
  for (const x of [7450, 7530]) for (let i = 0; i < 9; i++) m.line([[x + i * 0.9 - 3.6, DRIVE_Z - 6], [x + i * 0.9 - 3.6, DRIVE_Z + 6]], 0.2, WHITE);
  for (const x0 of [7180, 7576]) for (const z of [2219, 2241, 2263]) for (let i = 0; i <= 80; i++) m.line([[x0 + 3 + i * 2.7, z], [x0 + 3 + i * 2.7, z + 11]], 0.05, WHITE);
}
