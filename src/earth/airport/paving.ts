import { BufferAttribute, BufferGeometry } from "three";
import { FIELD } from "../layout";
import { CARGO_APRON, DRIVE_Z, FIRE, GATE_HALF, GATE_PAVED, HANGAR2, LINKS, PAD, PAD_SLAB, ROOM, RUNWAY, TAXI, TERMINAL_APRON, Y } from "./plan";
import { CLIP_GLSL, TOOLS_GLSL } from "./shade.glsl";

/** The field's hard ground: one flat sheet, every spot covered once. Lines on it are decals (markings.ts), except the runway's. */
const enum K { Runway = 0, Taxiway = 1, Apron = 2, Pad = 3, Road = 4, Path = 5 }
interface Piece { x0: number; x1: number; z0: number; z1: number; kind: K }
const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${+v.toFixed(4)}`);

const rects: Piece[] = [];
const add = (kind: K, x0: number, x1: number, z0: number, z1: number) => rects.push({ kind, x0, x1, z0, z1 });
const T = TAXI, north = T.z - T.half, south = T.z + T.half;
/** Later ones win. */
{
  // Landside: Terminal Drive, its forecourt, car parks, roads round the hangar.
  add(K.Road, 6212, 7860, DRIVE_Z - 7, DRIVE_Z + 7);
  add(K.Path, 7404, 7576, DRIVE_Z + 7, 2302);
  add(K.Road, 7180, 7404, 2207, 2290);
  add(K.Road, 7576, 7800, 2207, 2290);
  add(K.Path, 7170, 7404, 2290, 2302);
  add(K.Path, 7576, 7810, 2290, 2302);
  add(K.Path, 7030, 7096, 2216, 2276);
  add(K.Road, 7056, 7068, 2207, 2216);
  add(K.Road, 6706, 6717, DRIVE_Z + 7, 2492);
  add(K.Apron, 6717, ROOM.x0 - 0.4, 2402, 2478);
  add(K.Road, 7850, 7860, DRIVE_Z + 7, 2596);
  add(K.Road, 7860, 8330, 2284, 2294);
  // Airside.
  add(K.Road, 6966, 7850, 2590, 2600);
  add(K.Apron, 7080, 7850, TERMINAL_APRON.z0 - 2, TERMINAL_APRON.z1);
  add(K.Apron, CARGO_APRON.x0, CARGO_APRON.x1, CARGO_APRON.z0 - 2, CARGO_APRON.z1);
  add(K.Apron, HANGAR2.x - 60, HANGAR2.x + 60, HANGAR2.z + HANGAR2.hz, PAD_SLAB.z0);
  add(K.Apron, 6966, 7080, 2418, 2462);
  add(K.Apron, FIRE.x - 36, FIRE.x + 36, FIRE.z + 14, FIRE.z + 44);
  add(K.Taxiway, FIRE.x - 9, FIRE.x + 9, FIRE.z + 44, north);
  // Taxiways: A along the field, its links to the runway and the aprons.
  for (const x of LINKS) add(K.Taxiway, x - T.half, x + T.half, south, RUNWAY.z - 38);
  for (const x of [5800, 6100, 7200, 7500, 7790]) add(K.Taxiway, x - T.half, x + T.half, x < 6500 ? CARGO_APRON.z1 : 2600, north);
  add(K.Taxiway, PAD.x - T.half, PAD.x + T.half, PAD_SLAB.z1, north);
  add(K.Taxiway, T.x0, T.x1, north, south);
  add(K.Pad, PAD_SLAB.x0, PAD_SLAB.x1, PAD_SLAB.z0, PAD_SLAB.z1);
  add(K.Runway, RUNWAY.x0 - 60, RUNWAY.x1 + 60, RUNWAY.z - 38, RUNWAY.z + 38);
}
/** Rounded inside corners where taxiways meet: corner, the two ways out from it, radius. */
const FILLETS: { x: number; z: number; sx: number; sz: number; r: number }[] = [];
for (const s of [-1, 1]) {
  for (const x of LINKS) {
    if (x + s * T.half > T.x0 && x + s * T.half < T.x1) FILLETS.push({ x: x + s * T.half, z: south, sx: s, sz: 1, r: 26 });
    FILLETS.push({ x: x + s * T.half, z: RUNWAY.z - 38, sx: s, sz: -1, r: 24 });
  }
  for (const x of [5800, 6100, 7200, 7500, 7790, PAD.x]) FILLETS.push({ x: x + s * T.half, z: north, sx: s, sz: -1, r: x === PAD.x ? 30 : 22 });
  for (const x of [5800, 6100]) FILLETS.push({ x: x + s * T.half, z: CARGO_APRON.z1, sx: s, sz: 1, r: 18 });
  FILLETS.push({ x: PAD.x + s * T.half, z: PAD_SLAB.z1, sx: s, sz: 1, r: 26 });
}

/** Is this spot paved (or floored)? The level is Y everywhere. */
export function paved(x: number, z: number): boolean {
  if (Math.abs(x - FIELD.center.x) > FIELD.half.x + 40 || Math.abs(z - FIELD.center.z) > FIELD.half.z + 10) return false;
  if (x > ROOM.x0 - 0.5 && x < ROOM.x1 + 1.5 && z > ROOM.z0 - 0.5 && z < ROOM.z1 + 0.5) return true;
  if (x < 6715 && z < 2445) for (let i = 1; i < GATE_PAVED.length; i++) {
    const [ax, az] = GATE_PAVED[i - 1], dx = GATE_PAVED[i][0] - ax, dz = GATE_PAVED[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < GATE_HALF ** 2) return true;
  }
  for (const r of rects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
  return false;
}

export function pavingGeometry(): BufferGeometry {
  const p: number[] = [], k: number[] = [], idx: number[] = [];
  const v = (x: number, z: number, kind: K) => (p.push(x, Y, z), k.push(kind), k.length - 1);
  const cuts = (g: (r: Piece) => number[]) => [...new Set(rects.flatMap(g))].sort((a, b) => a - b);
  // Cells stay under 60 m: a 3 km chord would dive 18 cm below the curve of the Earth, and the runway with it.
  const xs = cuts((r) => [r.x0, r.x1, ...Array.from({ length: Math.floor((r.x1 - r.x0) / 60) }, (_, i) => Math.ceil(r.x0 / 60) * 60 + i * 60)]), zs = cuts((r) => [r.z0, r.z1]);
  for (let j = 0; j + 1 < zs.length; j++) {
    const mz = (zs[j] + zs[j + 1]) / 2;
    for (let i = 0; i + 1 < xs.length; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      let r: Piece | null = null;
      for (const q of rects) if (mx > q.x0 && mx < q.x1 && mz > q.z0 && mz < q.z1) r = q;
      if (!r) continue;
      const a = v(xs[i], zs[j], r.kind), b = v(xs[i + 1], zs[j], r.kind), c = v(xs[i + 1], zs[j + 1], r.kind), d = v(xs[i], zs[j + 1], r.kind);
      idx.push(a, c, b, a, d, c);
    }
  }
  for (const { x, z, sx, sz, r } of FILLETS) {
    const o = v(x, z, K.Taxiway), rim = Array.from({ length: 9 }, (_, i) => {
      const t = (i / 8) * (Math.PI / 2);
      return v(x + sx * r * (1 - Math.sin(t)), z + sz * r * (1 - Math.cos(t)), K.Taxiway);
    });
    for (let i = 0; i < 8; i++) if (sx * sz > 0) idx.push(o, rim[i], rim[i + 1]);
    else idx.push(o, rim[i + 1], rim[i]);
  }
  // The gate road. It crosses Terminal Drive's end in the same plane and the same tar.
  const rail = GATE_PAVED.map(([x, z], i) => {
    const a = GATE_PAVED[Math.max(0, i - 1)], b = GATE_PAVED[Math.min(GATE_PAVED.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / l) * GATE_HALF, nz = ((b[0] - a[0]) / l) * GATE_HALF;
    return [v(x + nx, z + nz, K.Road), v(x - nx, z - nz, K.Road)];
  });
  for (let i = 1; i < rail.length; i++) idx.push(rail[i - 1][0], rail[i - 1][1], rail[i][1], rail[i - 1][0], rail[i][1], rail[i][0]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute("aKind", new BufferAttribute(new Float32Array(k), 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export const PAVING_VERTEX = /* glsl */ `
${CLIP_GLSL}
attribute float aKind;
varying vec3 vWp;
flat varying float vKind;
void main() { vWp = position; vKind = aKind; gl_Position = fieldClip(position, 0.0); }
`;

export const PAVING_FRAGMENT = /* glsl */ `
${TOOLS_GLSL}
uniform sampler2D uWords;
uniform vec4 uNine, uL, uTwo, uSeven, uR; // where the runway's figures are in the word atlas
varying vec3 vWp;
flat varying float vKind;

// A pixel's size for grain: between its long and its short side. By the long side alone all grain is gone 3 m from your boots.
float fineness(vec2 p) { vec2 a = dFdx(p), b = dFdy(p); return sqrt(max(abs(a.x * b.y - a.y * b.x), 1e-10)); }
vec3 asphalt(vec2 p, float px, float age) {
  float big = fnoise(p * 0.05, px * 0.05) - 0.5, mid = fnoise(p * 0.6, px * 0.6) - 0.5, fine = fnoise(p * 14.0, px * 14.0) - 0.5, gx = fineness(p);
  // Up close: stones in the tar.
  float stones = 1.7 * (grit(p, 0.011, gx) - 0.5) + 0.8 * (grit(p + 3.1, 0.0045, gx) - 0.5);
  return vec3(0.073, 0.082, 0.091) * age * (1.0 + 0.35 * big + 0.22 * mid + 0.2 * fine + 0.6 * stones);
}
// Cracks sealed with tar: only where the ground is old, only up close.
float cracks(vec2 p, float px) { return smoothstep(0.13, 0.05, crack(p * 0.45, px * 0.45)) * (1.0 - smoothstep(0.02, 0.09, px)) * step(0.58, fnoise(p * 0.03, 0.0)); }
vec3 paint(vec3 under, vec2 p, float px, float k, vec3 colour) {
  float wear = 1.0 - 0.35 * smoothstep(0.5, 0.8, blot(p * 4.6, px * 4.6)) - 0.18 * fnoise(p * 17.0, px * 17.0);
  return mix(under, colour, clamp(k, 0.0, 1.0) * wear);
}
vec3 slabs(vec2 p, vec2 pw, float size, vec3 a, float joint) {
  vec2 q = p / size, id = floor(q), e = min(fract(q), 1.0 - fract(q)) * size;
  float px = max(pw.x, pw.y), h = h12(id), gx = fineness(p), near = 1.0 - smoothstep(0.004, 0.03, gx);
  // Each poured on its own day: its own grey, warm or cool.
  a *= mix(vec3(0.88) + 0.2 * h + vec3(0.02, 0.0, -0.025) * (h12(id + 5.0) - 0.5) * 3.0, vec3(1.0), smoothstep(0.3, 1.0, px / size));
  a *= 1.0 + 0.3 * (fnoise(p * 0.11, px * 0.11) - 0.5) + 0.3 * (blot(p * 1.7, px * 1.7) - 0.5) + 0.34 * (blot(p * 9.0, gx * 9.0) - 0.5);
  // Bare aggregate and sand, and the broom dragged over it wet, a different way on every slab.
  vec2 b = h12(id + 17.0) > 0.5 ? p : p.yx;
  a *= 1.0 + 0.5 * (grit(p, 0.016, gx) - 0.5) + 0.5 * (grit(p + 1.7, 0.006, gx) - 0.5) + 0.34 * (fnoise(b * vec2(2.0, 60.0), gx * 60.0) - 0.5);
  a *= 1.0 - 0.35 * near * smoothstep(0.985, 1.0, grit(p, 0.013, 0.0));
  // Repairs, hairline cracks across a few, drips of oil, the dirt that gathers along the edges.
  a *= 1.0 - 0.22 * step(0.965, h12(id + 71.0)) * (1.0 - smoothstep(0.3, 1.0, px / size));
  a *= 1.0 - 0.55 * step(0.72, h12(id + 33.0)) * smoothstep(0.075, 0.02, crack(p * 0.3 + h * 7.0, px * 0.3)) * (1.0 - smoothstep(0.01, 0.06, px));
  a *= 1.0 - 0.36 * smoothstep(0.68, 0.79, blot(p * 3.1 + 11.0, px * 3.1)) * smoothstep(0.5, 0.62, fnoise(p * 0.16 + 4.0, px * 0.16));
  float edge = min(e.x, e.y), rag = 0.6 + 0.9 * fnoise(p * 6.0, px * 6.0);
  a *= 1.0 - 0.16 * (1.0 - smoothstep(0.0, 0.35, edge)) * (1.0 - smoothstep(0.05, 0.3, px));
  float j = max(pulse(q.x + 0.5 * joint / size, 0.0, joint * rag / size, pw.x / size), pulse(q.y + 0.5 * joint / size, 0.0, joint * rag / size, pw.y / size));
  return mix(a, vec3(0.045, 0.046, 0.05), 0.75 * j);
}
// One figure: p from the middle of its foot, 18 m tall.
float figure(vec2 p, vec4 r) {
  vec2 uv = vec2(p.x / 8.6 + 0.5, (p.y + 5.9) / 28.0);
  if (max(abs(uv.x - 0.5), abs(uv.y - 0.5)) > 0.5) return 0.0;
  return smoothstep(0.35, 0.65, textureGrad(uWords, mix(r.xy, r.zw, uv), dFdx(uv) * (r.zw - r.xy), dFdy(uv) * (r.zw - r.xy)).r);
}

vec3 runway(vec2 p, vec2 pw, inout float rough) {
  vec2 q = vec2(p.x - ${f(RUNWAY.x0)}, p.y - ${f(RUNWAY.z)});
  float px = max(pw.x, pw.y), len = ${f(RUNWAY.x1 - RUNWAY.x0)};
  bool east = q.x > len * 0.5;
  // The same from both ends: u from the nearer threshold, v to the right of someone landing over it.
  float u = east ? len - q.x : q.x, v = east ? -q.y : q.y, av = abs(v);
  vec3 base = asphalt(p, px, 1.65) * mix(1.0, 0.68, step(30.0, av));
  // Laid in 7.5 m strips, grooved across (6 mm wide every 38 mm in life; here you see the pattern, not each groove).
  base *= 1.0 - 0.14 * pulse(v / 7.5 + 0.5, 0.0, 0.012, pw.y / 7.5);
  base *= (0.94 + 0.12 * step(0.5, h11(floor(v / 7.5 + 0.5) + 3.0 + floor(q.x / 260.0) * 7.0)));
  base *= 1.0 - 0.16 * (1.0 - smoothstep(0.02, 0.06, px)) * pulse(q.x / 0.12, 0.0, 0.3, pw.x / 0.12);
  base *= 1.0 - 0.6 * cracks(p, px);
  float w = 0.0;
  if (u > 0.0 && av < 30.0) {
    // Threshold: 16 bars, 45 m long, 1.8 m wide, doubled gap in the middle.
    w += line(u, 28.5, 22.5, pw.x) * pulse((av - 1.8) / 3.45, 0.0, 0.522, pw.y / 3.45) * step(1.8, av) * step(av, 29.2);
    // Which runway: the letter first, the number beyond it.
    vec2 d = vec2(v, u - 63.0);
    w += figure(d, east ? uR : uL);
    d.y -= 27.0;
    w += east ? figure(d + vec2(4.9, 0.0), uTwo) + figure(d - vec2(4.9, 0.0), uSeven) : figure(d, uNine);
    // Centre line: 36 m stripes, 24 m gaps.
    w += line(v, 0.0, 0.45, pw.y) * pulse((u - 126.0) / 60.0, 0.0, 0.6, pw.x / 60.0) * step(126.0, u);
    // Aiming point 311 m in; touchdown zone bars every 152 m: 3, then 2, 2, 1, 1.
    w += line(u, 333.0, 22.5, pw.x) * line(av, 15.5, 4.6, pw.y);
    float zone = floor(u / 152.4), at = u - 152.4 * zone;
    if (zone > 0.5 && zone < 6.5 && abs(zone - 2.0) > 0.4) {
      float n = zone < 1.5 ? 3.0 : zone < 4.5 ? 2.0 : 1.0;
      w += line(at, 11.4, 11.4, pw.x) * pulse((av - 11.0) / 3.3, 0.0, 0.55, pw.y / 3.3) * step(11.0, av) * step(av, 11.0 + n * 3.3);
    }
  }
  w += line(av, 29.2, 0.45, pw.y) * step(-1.0, u);
  float chev = u < 0.0 ? pulse((-u + av) / 15.0, 0.0, 0.06, px / 15.0) * step(av, 30.0) : 0.0;
  // Rubber: decades of arrivals.
  float streak = 0.55 + 0.9 * fnoise(vec2(q.x * 0.012, v * 1.7), pw.y * 1.7);
  float rub = exp(-pow((u - 430.0) / 250.0, 2.0)) * (exp(-pow((av - 5.4) / 2.6, 2.0)) + 0.45 * exp(-av * av / 70.0)) * streak;
  base = paint(base, p, px, w, vec3(0.62, 0.61, 0.57));
  base = paint(base, p, px, chev, vec3(0.6, 0.36, 0.05));
  rough = 0.5;
  return base * (1.0 - 0.68 * clamp(rub, 0.0, 1.0));
}

void main() {
  vec2 p = vWp.xz, pw = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), vec2(1e-5));
  float px = max(pw.x, pw.y), rough = 0.8;
  vec3 v = normalize(vWp - cameraPosition), n = vec3(0.0, 1.0, 0.0), col;
  if (vKind < 0.5) col = runway(p, pw, rough);
  else if (vKind < 1.5) {
    col = asphalt(p, px, 1.35) * (1.0 - 0.5 * cracks(p, px));
    // Nose and main wheels keep to the middle.
    rough = 0.55;
  } else if (vKind < 2.5) {
    col = slabs(p, pw, 6.0, vec3(0.258, 0.284, 0.303), 0.035);
    col *= 1.0 - 0.16 * smoothstep(0.4, 0.8, blot(p * 0.07, px * 0.07)) - 0.18 * smoothstep(0.58, 0.78, blot(p * 0.8 + 3.0, px * 0.8));
    rough = 0.65;
  } else if (vKind < 3.5) {
    // The Lazarus's pad: scorched concrete in a paler apron.
    vec2 q = p - vec2(${f(PAD.x)}, ${f(PAD.z)});
    float r = length(q), R = ${f(PAD.radius)}, a = atan(q.y, q.x);
    col = slabs(p, pw, 6.0, vec3(0.272, 0.299, 0.318), 0.035);
    col *= 1.0 - 0.14 * smoothstep(0.4, 0.8, blot(p * 0.07, px * 0.07));
    if (r < R) {
      col = slabs(q, pw, 4.0, vec3(0.178, 0.197, 0.213), 0.03);
      col *= mix(0.42 + 0.35 * fnoise(q * 0.12, px * 0.12), 1.0, smoothstep(4.0, 30.0, r + 7.0 * fnoise(vec2(a * 3.0, 2.0), 0.0) + 4.0 * fnoise(q * 0.6, px * 0.6)));
    }
    rough = 0.6;
  } else if (vKind < 4.5) {
    col = asphalt(p, px, 0.95) * (1.0 - 0.6 * cracks(p, px));
    rough = 0.6;
  } else col = slabs(p, pw, 1.8, vec3(0.31, 0.3, 0.27), 0.03);
  float sun = eSun(vWp);
  col = col * (eSunAt(vWp.y) * eSunDir.y * sun + eAmbient(n) + spill(vWp, n)) * 0.31830989 + sunSpec(n, v, rough, vec3(0.035), sun) * 0.7;
  gl_FragColor = vec4(eAerial(max(col, 0.0), vWp), 1.0);
}
`;
