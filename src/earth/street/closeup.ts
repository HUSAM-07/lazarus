import { along, BLACK, CAB, cargo, hull, lid, mirrors, outline, pair, ring, roofSign, SEDAN, Skin, SUV, VAN, type Form, type Line } from "./coach";
import { type Shape, type V3 } from "./mesh";

/**
 * The vehicles next to the camera. The same outlines as further off (coach.ts), so that one can dissolve into the other, but with
 * what you see from the next lane: bumpers that stand out, wheel arches with a lip and a dark well behind it, wheels with
 * spokes in front of a disc, and behind the glass a furnished, occupied cabin.
 */
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Side of a car from sill to shoulder: rocker, hollow over it, waist, crease, rounding into the bonnet. */
const SIDE: Line = [[0, 0.12], [0.04, 0.06], [0.09, 0.034], [0.15, 0.03], [0.175, 0.02], [0.3, 0.014], [0.45, 0.005], [0.6, 0], [0.72, 0.003], [0.745, 0], [0.765, 0.015], [0.85, 0.03], [0.93, 0.056], [0.975, 0.088], [1, 0.13]];
const FLAT: Line = [[0, 0.1], [0.05, 0.045], [0.1, 0.02], [0.3, 0.004], [0.5, 0], [0.75, 0.008], [0.9, 0.035], [0.97, 0.055], [1, 0.07]];
/** Size of an arch against its wheel; the shader cuts the hole with the same number. */
export const ARCH = 1.2;

interface Look {
  side: Line;
  /** How far the bumpers stand out, front and back. */
  bumper: readonly [number, number];
  flare: number;
}

/** How far the body swells round its wheels. */
function swell(f: Form, l: Look, x: number, y: number, share: number): number {
  let d = 0;
  for (const h of f.axles) {
    const off = Math.hypot(x - h, y - f.wheel[0]) - f.wheel[0] * ARCH;
    d = Math.max(d, l.flare * Math.max(0, 1 - Math.max(0, off) / 0.17) ** 2);
  }
  return d * (1 - smooth(0.55, 0.8, share));
}
/** |z| of the flank at x and height y. */
function flank(f: Form, l: Look, x: number, y: number): number {
  const y0 = along(f.bottom, x), share = Math.max(0, Math.min(1, (y - y0) / (along(f.top, x) - y0)));
  return f.hull.hw - along(l.side, share) + swell(f, l, x, y, share);
}

function body(s: Shape, f: Form, l: Look, sides: number, glass: number) {
  const p = f.hull, half = outline(p, sides, true, true), mid = (p.front + p.rear) / 2, len = (p.front - p.rear) / 2;
  const at = ([share, inset]: readonly [number, number]) => half.map((q): V3 => {
    let x = mid + (q.x - mid) * (1 - inset / len), z = q.z * (1 - inset / p.hw);
    const y0 = along(f.bottom, x), y = y0 + (along(f.top, x) - y0) * share, out = smooth(0.06, 0.14, share) * (1 - smooth(0.42, 0.5, share));
    x += out * ((1 - smooth(0.8, 1.15, q.u)) * l.bumper[0] - smooth(1.85, 2.2, q.u) * l.bumper[1]);
    if (q.u > 1 && q.u < 2) z -= swell(f, l, x, y, share);
    return [x, y, z];
  });
  s.as(Skin.Paint).skin(l.side.map((k) => ring(at(k))));
  // Bonnet, shoulders and boot: from the hull's edge in to the foot of the glass, which has as many points, one for one. The middle stays open.
  const rim = at(l.side[l.side.length - 1]), foot = outline(f.base, sides, true, true), rise = (x: number, z: number, t: number) => along(f.top, x) + f.crown[0] * Math.max(0, 1 - (z / p.hw) ** 2) * Math.min(1, t * 2.5);
  s.skin(Array.from({ length: 7 }, (_, j) => ring(rim.map((a, i): V3 => {
    const t = j / 6, x = a[0] + (foot[i].x - a[0]) * t, z = a[2] + (foot[i].z - a[2]) * t;
    return [x, rise(x, z, t), z];
  }))));
  // The glasshouse.
  const top = outline(f.roof, sides, true, true), levels = [0, 0.05, 0.1, 0.3, 0.5, 0.7, 0.88, 0.95, 1, 1.02];
  const pane = (share: number) => foot.map((a, i): V3 => {
    const q = top[i], k = share + 0.16 * share * (1 - share), y0 = rise(a.x, a.z, 1) - 0.006;
    return [a.x + (q.x - a.x) * k, y0 + (f.y - y0) * Math.min(share, 1) + (share > 1 ? 0.03 : 0), (a.z + (q.z - a.z) * k) * (share > 1 ? 0.93 : 1)];
  });
  const m = foot.length;
  s.as(Skin.Cabin).skin(levels.map((v) => ring(pane(v))), (j, i) => [foot[i < m ? i : 2 * m - 2 - i].u, levels[j]]);
  lid(s, pane(1.02), f.crown[1]);
  // A bright or a black line under the side windows.
  const sill = pane(0.035).filter((_, i) => foot[i].u > 1.02 && foot[i].u < glass);
  s.as(Skin.Bright);
  for (const d of [1, -1]) s.tube(sill.map((q): V3 => [q[0], q[1] + 0.004, (q[2] - 0.004) * d]), 0.013, 6);
  // Wipers, at rest along the foot of the windscreen.
  const low = pane(0.05), up = pane(0.13);
  s.as(Skin.Trim, BLACK);
  for (const [a, b] of [[6, 2], [0, 4]] as const) {
    const z = a === 0 ? 1 : -1, q = up[b];
    s.bar([low[a][0] + 0.03, low[a][1], low[a][2]], [q[0] + 0.025, q[1], q[2] * z], 0.011, 0.007, 4);
  }
  // Nothing under the seats but a floor, or the road would show through the windows.
  s.quad([p.rear + 0.25, 0.42, 0.85], [p.front - 0.4, 0.42, 0.85], [p.front - 0.4, 0.42, -0.85], [p.rear + 0.25, 0.42, -0.85]);
}

/** Lip, well and wheel for each corner. */
function corners(s: Shape, f: Form, l: Look | null, lip: Skin) {
  const [r, hw, w] = f.wheel, n = 22, R = r * ARCH;
  for (const x of f.axles) {
    for (const d of [1, -1]) wheel(s, x, r, d * (hw + 0.012), d, w);
    if (!l || x < f.hull.rear || x > f.hull.front) continue;
    const from = Math.asin(Math.max(-1, (along(f.bottom, x) + 0.02 - r) / R)), arc = Array.from({ length: n + 1 }, (_, i) => {
      const a = from + ((Math.PI - 2 * from) * i) / n;
      return [x + Math.cos(a) * R, r + Math.sin(a) * R] as const;
    });
    for (const d of [1, -1]) {
      s.as(lip, BLACK);
      const at = (i: number): V3 => [arc[i][0], arc[i][1], d * (flank(f, l, arc[i][0], arc[i][1]) - 0.002)];
      s.tube(arc.map((_, i) => at(i)), 0.014, 6);
      s.as(Skin.Trim, [0.008, 0.008, 0.008]);
      const inner = d * (hw - w - 0.16);
      for (let i = 0; i < n; i++) {
        const [a, b] = d > 0 ? [i, i + 1] : [i + 1, i], p = at(a), q = at(b);
        s.quad(p, q, [q[0], q[1], inner], [p[0], p[1], inner]);
        s.quad([x, r * 0.6, inner], [arc[a][0], arc[a][1], inner], [arc[b][0], arc[b][1], inner], [x, r * 0.6, inner]);
      }
    }
  }
}
/** Turned about the axle: [radius, how far out], from the middle outwards and round the back. */
function turned(s: Shape, x: number, y: number, z: number, side: number, rings: Line, n: number, R: number) {
  const o = s.size, m = rings.length;
  for (let j = 0; j < m; j++) {
    const a = rings[Math.max(0, j - 1)], b = rings[Math.min(m - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nr = (a[1] - b[1]) / l, nz = (b[0] - a[0]) / l;
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2, c = Math.cos(t), e = Math.sin(t);
      s.v([x + c * rings[j][0], y + e * rings[j][0], z + side * rings[j][1]], [c * nr, e * nr, side * nz], rings[j][0] / R, i / n);
    }
  }
  for (let j = 0; j + 1 < m; j++) for (let i = 0; i < n; i++) {
    const a = o + j * (n + 1) + i, b = a + n + 1;
    if (side > 0) s.idx.push(a, b, b + 1, a, b + 1, a + 1);
    else s.idx.push(a, b + 1, b, a, a + 1, b + 1);
  }
}
function wheel(s: Shape, x: number, r: number, z: number, side: number, w: number) {
  const n = 26;
  s.as(Skin.Tyre, [0.016, 0.016, 0.017]);
  turned(s, x, r, z, side, [[0.66 * r, -0.004], [0.7 * r, 0.004], [0.83 * r, 0.01], [0.94 * r, 0], [0.985 * r, -0.016], [r, -0.035], [r, 0.03 - w], [0.94 * r, -w]], n, r);
  s.as(Skin.Rim);
  turned(s, x, r, z, side, [[0.6 * r, -0.14], [0.6 * r, -0.05], [0.625 * r, -0.012], [0.665 * r, -0.002]], n, r);
  turned(s, x, r, z, side, [[0.001, -0.012], [0.07 * r, -0.013], [0.1 * r, -0.02], [0.17 * r, -0.024], [0.19 * r, -0.045]], 14, r);
  for (let k = 0; k < 10; k++) {
    // Spokes in pairs, wider and further out at the rim.
    const a = ((k >> 1) / 5) * Math.PI * 2 + (k & 1 ? 0.17 : -0.17), c = Math.cos(a), e = Math.sin(a);
    const at = (q: number, h: number, out: number): V3 => [x + c * q * r - e * h, r + e * q * r + c * h, z + side * out], q0 = 0.12, q1 = 0.615, h0 = 0.017, h1 = 0.021;
    const A = at(q0, -h0, -0.022), B = at(q1, -h1, -0.018), C = at(q1, h1, -0.018), D = at(q0, h0, -0.022), back = (p: V3): V3 => [p[0], p[1], p[2] - side * 0.03];
    if (side > 0) s.quad(A, B, C, D).quad(back(A), back(B), B, A).quad(D, C, back(C), back(D));
    else s.quad(D, C, B, A).quad(A, B, back(B), back(A)).quad(back(D), back(C), C, D);
  }
  // Brake disc with its caliper, and the dark behind.
  s.as(Skin.Metal, [0.1, 0.1, 0.105]);
  turned(s, x, r, z, side, [[0.1 * r, -0.075], [0.5 * r, -0.075], [0.5 * r, -0.095]], 20, r);
  s.as(Skin.Trim, [0.05, 0.05, 0.055]);
  const p = x - r * 0.4;
  s.box(p - 0.05, r - 0.075, side > 0 ? z - 0.1 : z + 0.05, p + 0.05, r + 0.075, side > 0 ? z - 0.05 : z + 0.1, "");
  s.as(Skin.Trim, [0.004, 0.004, 0.004]);
  turned(s, x, r, z, side, [[0.001, -0.135], [0.62 * r, -0.135]], 12, r);
}

/** A padded block: seat back, bench, head-rest, dashboard. `lean`: metres back per metre up. */
function pad(s: Shape, x: number, z: number, y0: number, y1: number, w: number, d: number, lean = 0) {
  const n = 14, bend = (v: number) => Math.sign(v) * Math.abs(v) ** 0.55;
  s.skin([[0, 0.9], [0.08, 1], [0.8, 1], [0.92, 0.93], [0.985, 0.72], [1, 0.02]].map(([f, k]) => Array.from({ length: n }, (_, i): V3 => {
    const a = (i / n) * Math.PI * 2, y = y0 + (y1 - y0) * f;
    return [x - lean * (y - y0) + bend(Math.cos(a)) * (d / 2) * k, y, z - bend(Math.sin(a)) * (w / 2) * (0.35 + 0.65 * k)];
  })));
}
/** Seat zero is the driver. Other seats use a lower vertex count and a resting pose. */
function occupant(s: Shape, x: number, y: number, z: number, seat: number, bus = false) {
  const start = s.size, driving = seat === 0, sides = bus && !driving ? 8 : 14;
  const rings = (rows: number[][], lean = 0) => rows.map(([h, dx, dz]) => Array.from({ length: sides }, (_, i): V3 => {
    const a = i / sides * Math.PI * 2;
    return [x + 0.03 - h * lean + Math.cos(a) * dx, y + h, z - Math.sin(a) * dz];
  }));
  s.as(Skin.Rider).skin(rings([[0, 0.145, 0.17], [0.18, 0.13, 0.16], [0.36, 0.14, 0.195], [0.46, 0.10, 0.208], [0.52, 0.067, 0.084]], 0.2));
  const nx = x - 0.053, ny = y + 0.51;
  s.as(Skin.Face).lathe(nx, z, [[0.05, ny - 0.01], [0.053, ny + 0.075]], 8);
  // The jaw, cheekbones and forehead have different depths. Map the existing face atlas only over the forward surface.
  const headStart = s.size;
  const face = [[0.04, 0.038, 0.036], [0.062, 0.080, 0.055], [0.105, 0.093, 0.073], [0.164, 0.098, 0.083], [0.22, 0.093, 0.078], [0.259, 0.067, 0.066], [0.273, 0.014, 0.018]];
  s.as(Skin.Face).skin(face.map(([h, dx, dz]) => Array.from({ length: sides }, (_, i): V3 => {
    const a = i / sides * Math.PI * 2;
    return [nx + Math.cos(a) * dx + (h < 0.1 ? 0.014 : 0), ny + h, z - Math.sin(a) * dz];
  })));
  for (let i = headStart; i < s.size; i++) {
    const at = i * 3;
    s.uv[i * 2] = 0.5 - (s.pos[at + 2] - z) * 6.2;
    s.uv[i * 2 + 1] = Math.max(0.01, Math.min(0.99, 0.3 + (ny + 0.163 - s.pos[at + 1]) * 6.3));
  }
  const headEnd = s.size;
  s.bar([nx + 0.091, ny + 0.159, z], [nx + 0.112, ny + 0.123, z], 0.009, 0.014, 5, true);
  // The hairline sits above the brows and drops behind the ears.
  const longerHair = seat % 3 === 2;
  s.as(Skin.Hair).skin([[0, 1], [0.48, 1.02], [0.82, 0.78], [1, 0.06]].map(([f, r]) => Array.from({ length: sides }, (_, i): V3 => {
    const a = i / sides * Math.PI * 2, fringe = Math.cos(a);
    const line = 0.15 + 0.065 * fringe - (longerHair ? 0.10 * (1 - smooth(-0.35, 0.65, fringe)) : 0);
    return [nx - 0.007 + r * Math.cos(a) * 0.10, ny + line + f * (0.28 - line), z - r * Math.sin(a) * 0.085];
  })));
  for (const d of [-1, 1]) {
    s.as(Skin.Face).lathe(nx, z + d * 0.078, [[0.005, ny + 0.117], [0.014, ny + 0.143], [0.006, ny + 0.166]], 5);
  }
  // A passenger looks into the aisle or out of the window. Rotate the face, nose, ears and hair together about the neck.
  const turn = driving ? 0 : Math.sin(seat * 2.3) * 0.44, c = Math.cos(turn), sn = Math.sin(turn);
  for (let i = headStart; i < s.size; i++) {
    const at = i * 3, dx = s.pos[at] - nx, dz = s.pos[at + 2] - z, normalX = s.nor[at], normalZ = s.nor[at + 2];
    s.pos[at] = nx + c * dx + sn * dz;
    s.pos[at + 2] = z - sn * dx + c * dz;
    s.nor[at] = c * normalX + sn * normalZ;
    s.nor[at + 2] = -sn * normalX + c * normalZ;
  }
  for (const d of [-1, 1]) {
    const elbow: V3 = [x + (driving ? 0.14 : 0.055), y + (driving ? 0.24 : 0.18), z + d * 0.205];
    const wrist: V3 = [x + (driving ? 0.39 : 0.23), y + (driving ? 0.35 : 0.14), z + d * (driving ? 0.17 : 0.085)];
    s.as(Skin.Rider).bar([x - 0.055, y + 0.435, z + d * 0.17], elbow, 0.063, 0.047, 6).bar(elbow, wrist, 0.048, 0.033, 6);
    s.as(Skin.Face).bar(wrist, [wrist[0] + 0.072, wrist[1] + (driving ? 0.042 : -0.008), wrist[2] - d * 0.022], 0.034, 0.027, 6, true);
  }
  if (!bus) {
    const outside = Math.sign(z);
    s.as(Skin.Rider, [0.085, 0.085, 0.085]).tube([[x - 0.035, y + 0.487, z + outside * 0.162], [x + 0.07, y + 0.342, z + outside * 0.08], [x + 0.15, y + 0.10, z - outside * 0.149]], 0.018, 4);
  }
  // The cabin mesh is instanced. Seat number and portrait coordinates fit in the existing UV attribute.
  for (let i = start; i < s.size; i++) {
    if (i < headStart || i >= headEnd) { s.uv[i * 2] = -1; s.uv[i * 2 + 1] = 0; }
    s.uv[i * 2 + 1] += 2 * seat;
  }
}
function helm(s: Shape, x: number, y: number, z: number, r: number, tilt: number) {
  s.as(Skin.Trim, BLACK);
  const at = (i: number): V3 => {
    const a = (i / 16) * Math.PI * 2, u = Math.sin(a) * r;
    return [x - u * Math.sin(tilt), y + u * Math.cos(tilt), z + Math.cos(a) * r];
  };
  s.tube(Array.from({ length: 16 }, (_, i) => at(i)), 0.015, 5, true);
  for (const i of [0, 8, 12]) s.bar([x, y, z], at(i), 0.018, 0.012, 4);
  s.bar([x, y, z], [x + 0.25, y - 0.12, z], 0.03, 0.04, 6);
}
/** Front seats, dashboard, wheel, driver, and what is behind. `x`: hips of those in front; `y`: height of their cushions; `back`: x of a rear bench. */
function inside(s: Shape, f: Form, x: number, y: number, half: number, back: number | null) {
  const w = f.base.hw - 0.09;
  for (const d of [-1, 1]) {
    s.as(Skin.Seat);
    pad(s, x - 0.15, d * half, y - 0.1, y + 0.6, 0.5, 0.15, 0.24);
    pad(s, x - 0.31, d * half, y + 0.63, y + 0.8, 0.26, 0.1, 0.1);
    pad(s, x + 0.12, d * half, y - 0.14, y + 0.02, 0.5, 0.52);
    s.as(Skin.Metal, [0.3, 0.3, 0.3]);
    for (const k of [-0.06, 0.06]) s.bar([x - 0.305, y + 0.56, d * half + k], [x - 0.31, y + 0.66, d * half + k], 0.007, 0.007, 4);
  }
  if (back !== null) {
    s.as(Skin.Seat);
    pad(s, back, 0, y - 0.1, y + 0.55, w * 2 - 0.1, 0.17, 0.28);
    for (const d of [-1, 1]) pad(s, back - 0.18, d * half, y + 0.55, y + 0.7, 0.26, 0.09, 0.1);
    // The shelf behind it.
    s.as(Skin.Trim, [0.02, 0.02, 0.022]).box(f.base.rear + 0.12, y + 0.28, -w * 0.8, back - 0.12, y + 0.42, w * 0.8);
  }
  const dash = f.base.front - 0.46;
  s.as(Skin.Trim, [0.022, 0.022, 0.024]);
  pad(s, dash, 0, y - 0.05, along(f.top, dash) + f.crown[0] - 0.015, w * 2, 0.62);
  helm(s, x + 0.47, y + 0.36, -half, 0.185, 0.42);
  occupant(s, x, y, -half, 0);
  occupant(s, x, y, half, 1);
  if (back !== null) {
    occupant(s, back + 0.16, y - 0.035, half, 2);
    occupant(s, back + 0.16, y - 0.035, -half, 3);
  }
  // The mirror in the middle of the windscreen.
  s.as(Skin.Trim, BLACK).box(f.roof.front - 0.02, f.y - 0.15, -0.12, f.roof.front + 0.02, f.y - 0.08, 0.12, "");
}
/** Number plates in their frames. y: middle of each. */
function plates(s: Shape, front: readonly [number, number] | null, rear: readonly [number, number] | null) {
  for (const [p, d] of [[front, 1], [rear, -1]] as const) {
    if (!p) continue;
    const [x, y] = p, a = x + d * 0.012, h = 0.082, w = 0.162;
    s.as(Skin.Trim, BLACK).box(Math.min(x - d * 0.05, a), y - h, -w, Math.max(x - d * 0.05, a), y + h, w, "");
    const b = a + d * 0.003, q = 0.076, u = 0.152;
    s.as(Skin.Plate).quad([b, y - q, d * u], [b, y - q, -d * u], [b, y + q, -d * u], [b, y + q, d * u]);
  }
}
function handles(s: Shape, f: Form, l: Look, xs: readonly number[], y: number) {
  for (const x of xs) for (const d of [-1, 1]) {
    const z = flank(f, l, x, y);
    s.as(Skin.Trim, [0.01, 0.01, 0.01]).box(x - 0.09, y - 0.022, d > 0 ? z - 0.02 : -z - 0.004, x + 0.09, y + 0.022, d > 0 ? z + 0.004 : -z + 0.02, "");
    s.as(Skin.Bright);
    s.bar([x - 0.115, y + 0.004, d * (z + 0.012)], [x, y + 0.006, d * (z + 0.03)], 0.011, 0.013, 6);
    s.bar([x, y + 0.006, d * (z + 0.03)], [x + 0.115, y + 0.004, d * (z + 0.012)], 0.013, 0.011, 6);
  }
}
/** Aerial on the roof, exhausts under the bumper. */
function trimmings(s: Shape, fin: readonly [number, number] | null, pipes: readonly [number, number, number] | null) {
  if (fin) s.as(Skin.Shell).skin([[0, 1], [0.6, 0.62], [1, 0.12]].map(([h, k]) => Array.from({ length: 8 }, (_, i): V3 => {
    const a = (i / 8) * Math.PI * 2;
    return [fin[0] - h * 0.05 + Math.cos(a) * 0.075 * k, fin[1] + h * 0.055, -Math.sin(a) * 0.022 * k];
  })));
  if (pipes) for (const d of [-1, 1]) {
    s.as(Skin.Metal, [0.45, 0.45, 0.46]).bar([pipes[0] + 0.2, pipes[1], d * pipes[2]], [pipes[0], pipes[1], d * pipes[2]], 0.034, 0.036, 10);
    s.as(Skin.Trim, [0.004, 0.004, 0.004]).bar([pipes[0] + 0.05, pipes[1], d * pipes[2]], [pipes[0] + 0.01, pipes[1], d * pipes[2]], 0.03, 0.03, 8, true);
  }
}

/** A part of a vehicle; a few milliseconds each. */
type Piece = (s: Shape) => void;
function sedan(): Piece[] {
  const l: Look = { side: SIDE, bumper: [0.035, 0.05], flare: 0.02 };
  return [
    (s) => {
      body(s, SEDAN, l, 30, 1.95);
    },
    (s) => {
      corners(s, SEDAN, l, Skin.Shell);
    },
    (s) => {
      inside(s, SEDAN, -0.12, 0.56, 0.36, -1.0);
    },
    (s) => {
      handles(s, SEDAN, l, [0.02, -0.94], 0.815);
      mirrors(s, 0.7, 0.83, 0.8, 0.07);
      plates(s, [2.475, 0.45], [-2.485, 0.62]);
      trimmings(s, [-0.85, 1.45], [-2.37, 0.305, 0.6]);
      roofSign(s, 1.45, -0.15);
    },
  ];
}
function suv(): Piece[] {
  const l: Look = { side: SIDE, bumper: [0.035, 0.055], flare: 0.03 };
  return [
    (s) => {
      body(s, SUV, l, 30, 1.98);
    },
    (s) => {
      corners(s, SUV, l, Skin.Trim);
    },
    (s) => {
      inside(s, SUV, -0.05, 0.74, 0.38, -1.02);
    },
    (s) => {
      handles(s, SUV, l, [0, -0.96], 0.9);
      mirrors(s, 0.7, 0.95, 0.82, 0.075);
      // Roof rails.
      s.as(Skin.Bright);
      for (const d of [-1, 1]) s.tube([[0.34, 1.67, d * 0.56], [0.26, 1.72, d * 0.56], [0.14, 1.737, d * 0.56], [-1.68, 1.737, d * 0.56], [-1.8, 1.72, d * 0.56], [-1.88, 1.67, d * 0.56]], 0.016, 6);
      plates(s, [2.42, 0.56], [-2.435, 0.68]);
      trimmings(s, [-1.72, 1.71], [-2.33, 0.37, 0.62]);
      roofSign(s, 1.71, -0.1);
    },
  ];
}
function van(): Piece[] {
  const l: Look = { side: FLAT, bumper: [0.04, 0.07], flare: 0.02 };
  return [
    (s) => {
      body(s, VAN, l, 30, 1.25);
    },
    (s) => {
      corners(s, VAN, l, Skin.Trim);
    },
    (s) => {
      inside(s, VAN, 0.95, 0.86, 0.42, null);
    },
    (s) => {
      // The load is behind a wall.
      s.as(Skin.Trim, [0.06, 0.06, 0.06]).box(0.3, 0.45, -0.8, 0.36, 2.36, 0.8);
      handles(s, VAN, l, [0.5, 0.05], 1.02);
      mirrors(s, 1.8, 1.32, 0.88, 0.11);
      plates(s, [2.995, 0.52], [-3.03, 0.66]);
      trimmings(s, null, null);
    },
  ];
}
function truck(): Piece[] {
  const l: Look = { side: FLAT, bumper: [0.09, 0], flare: 0.015 };
  return [
    (s) => {
      body(s, CAB, l, 12, 1.6);
    },
    (s) => {
      corners(s, CAB, l, Skin.Trim);
    },
    (s) => {
      inside(s, CAB, 2.75, 1.02, 0.5, null);
    },
    (s) => {
      handles(s, CAB, l, [2.22], 1.2);
      cargo(s, true);
    },
    (s) => {
      s.as(Skin.Trim, BLACK);
      // Mirrors on their arms, steps to the doors, rear guard and mudflaps.
      pair(s, 3.3, 1.5, 1.14, 3.4, 2.05, 1.34);
      for (const d of [-1, 1]) for (const y of [1.6, 1.95]) s.bar([3.3, y, d * 0.98], [3.35, y, d * 1.2], 0.014, 0.014, 5);
      pair(s, 1.98, 0.42, 0.86, 2.2, 0.47, 1.1);
      pair(s, -2.55, 0.22, 0.78, -2.53, 0.95, 1.14);
      s.as(Skin.Metal, [0.35, 0.35, 0.36]);
      for (const y of [1.25, 1.6, 2.3]) pair(s, -3.99, y, 0.06, -3.95, y + 0.05, 0.42);
      plates(s, [4.045, 0.62], [-4.085, 0.72]);
    },
  ];
}
function bus(): Piece[] {
  const f: Form = { ...CAB, hull: { front: 6.1, rear: -6.1, hw: 1.28, cf: 0.3, cr: 0.2, bow: 0.1 }, bottom: [[-6, 0.34], [6, 0.32]], top: [[-6.1, 3], [6.1, 3]], axles: [3.45, -2.75], wheel: [0.49, 1.27, 0.3] };
  const side: Line = [[0, 0.05], [0.03, 0.012], [0.06, 0], [0.3, 0], [0.33, 0.004], [0.75, 0.02], [0.86, 0.036], [0.93, 0.07], [0.975, 0.13], [1, 0.2]];
  return [
    (s) => {
      hull(s.as(Skin.Bus), f.hull, f.bottom, f.top, side, 0.06, 26, true);
    },
    (s) => {
      corners(s, f, { side, bumper: [0, 0], flare: 0 }, Skin.Trim);
    },
    (s) => {
      s.as(Skin.Trim, [0.55, 0.56, 0.58]).box(-5.2, 3.0, -0.75, -2.6, 3.26, 0.75);
      // Floor, seats two by two, poles, two rows of lamps.
      s.as(Skin.Trim, [0.05, 0.05, 0.055]).quad([-5.95, 0.78, 1.2], [5.9, 0.78, 1.2], [5.9, 0.78, -1.2], [-5.95, 0.78, -1.2]);
      for (let i = 0; i < 9; i++) {
        const x = 3.1 - i * 0.92;
        for (const d of [-1, 1]) {
          if (d > 0 && (i === 3 || i === 4)) continue;
          if (i % 2 === 0) occupant(s, x, 1.2, d * 0.92, 1 + i + (d > 0 ? 1 : 0), true);
          s.as(Skin.Trim, [0.02, 0.07, 0.24]);
          s.box(x - 0.24, 1.18, d > 0 ? 0.32 : -1.16, x - 0.17, 1.78, d > 0 ? 1.16 : -0.32, "").box(x - 0.2, 1.1, d > 0 ? 0.32 : -1.16, x + 0.22, 1.2, d > 0 ? 1.16 : -0.32, "");
        }
        if (i % 2) s.as(Skin.Trim, [0.75, 0.45, 0.02]).bar([x, 0.8, i % 4 === 1 ? 0.3 : -0.3], [x, 2.85, i % 4 === 1 ? 0.3 : -0.3], 0.018, 0.018, 6);
      }
      s.as(Skin.Lamp, [0.9, 0.95, 1]);
      for (const d of [-1, 1]) s.quad([-5.5, 2.86, d * 0.72 - 0.08], [5.2, 2.86, d * 0.72 - 0.08], [5.2, 2.86, d * 0.72 + 0.08], [-5.5, 2.86, d * 0.72 + 0.08]);
      s.as(Skin.Trim, BLACK);
      pad(s, 5.4, -0.55, 0.8, 1.35, 1.1, 0.5);
      s.as(Skin.Seat);
      pad(s, 4.45, -0.62, 1.1, 1.95, 0.5, 0.14, 0.15);
      occupant(s, 4.65, 1.27, -0.62, 0, true);
      helm(s, 5.1, 1.62, -0.62, 0.23, 0.95);
      // Mirrors like ears, wipers, bumpers.
      s.as(Skin.Trim, BLACK);
      for (const d of [-1, 1]) s.bar([5.9, 2.75, d * 1.15], [6.22, 2.6, d * 1.36], 0.022, 0.018, 6).bar([6.1, 1.12, d * 0.2], [6.09, 1.85, d * 0.62], 0.013, 0.009, 4);
      pair(s, 6.16, 1.95, 1.27, 6.26, 2.55, 1.47);
      s.box(6.02, 0.36, -1.02, 6.19, 0.58, 1.02, "").box(-6.17, 0.38, -1.1, -6.05, 0.62, 1.1, "");
      plates(s, [6.19, 0.47], [-6.17, 0.78]);
    },
  ];
}

/** In the order of `Model`; bicycles have no such level. */
export const CLOSE: readonly (readonly Piece[])[] = [sedan(), suv(), van(), truck(), bus()];
