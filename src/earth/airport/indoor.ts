import {
  Data3DTexture, DataTexture, DataUtils, DepthTexture, DoubleSide, HalfFloatType, LessEqualCompare, LinearFilter, LinearMipmapLinearFilter, Matrix4, NoBlending, OrthographicCamera, RedFormat, RGBAFormat, Scene,
  ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector3, Vector4, WebGLRenderTarget, type Material, type Object3D, type WebGLProgramParametersWithUniforms, type WebGLRenderer,
} from "three";
import { earthUniforms, INDIRECT_DONE } from "../light";
import { compiled, offscreen, pass, passMaterial } from "../light/gpu";
import { EARTH } from "../layout";
import type { EarthCtx } from "../types";
import { arch, EAST_DOOR, GABLE, LAMPS, OPENINGS, ROOM, WEST_DOOR, Y, type Opening } from "./plan";

/**
 * Light inside the hangar. The Earth's sun shadow is a height map seen from above: under a roof it only says "dark".
 * So the inside has its own, in three parts, all worked out once at load:
 *
 *  1. The even part. The room is an empty box of ~450 patches. Lamps, the sky in every opening and the sun's patches
 *     on floor and walls light them; three bounces of radiosity carry that round the room (a convex box needs no
 *     visibility). A volume of 2.5 m cells then stores light by direction: E(n) = c0 + c1·n, the form of `eAmbient`.
 *  2. The sun: a depth map of the hangar and all in it, from the sun. Mullions, trusses and crates cast real shadows,
 *     and marching a view ray through it gives the shafts in the dusty air.
 *  3. Corners: how much each spot of the floor is hemmed in, from a height map of what stands on it.
 */
const N = { x: 32, y: 9, z: 38 } as const;
const LO = { x: ROOM.x0 - 1.2, y: Y - 1.2, z: ROOM.z0 - 1.2 };
const SIZE = { x: ROOM.x1 - ROOM.x0 + 2.4, y: 24, z: ROOM.z1 - ROOM.z0 + 2.4 };
/** Lamplight: a warm white LED next to old sodium. Radiant intensity straight down. */
const LAMP: readonly [number, number, number] = [350, 280, 190];
/** How narrow their beam is (cos to this power): pools of light, 15 m apart. */
const BEAM = 4.5;
const S = EARTH.sun;

const texel = (v: number) => {
  const t = new Data3DTexture(new Uint16Array([v, 0, 0, 0].map((c) => DataUtils.toHalfFloat(c))), 1, 1, 1);
  t.type = HalfFloatType;
  t.needsUpdate = true;
  return t;
};
const white = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;
/** Shared by every material that can be inside (see `withHangarLight`). */
export const indoorUniforms = {
  hVolR: { value: texel(0.4) },
  hVolG: { value: texel(0.32) },
  hVolB: { value: texel(0.24) },
  hSunMap: { value: null as DepthTexture | null },
  hSunMat: { value: new Matrix4() },
  hFloorAo: { value: white as unknown },
  /** Mean radiance of its walls and roof: what a shiny thing sees where it sees nothing else. */
  hWall: { value: new Vector3(0.1, 0.08, 0.06) },
  /** A car standing on the floor: x, z, cos and sin of its three.js angle (nose = local +x). `hCarOn` 0: none. */
  hCar: { value: new Vector4(0, 0, 1, 0) },
  hCarOn: { value: 0 },
};

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${+v.toFixed(5)}`);
const openRect = (o: Opening) => `vec4(${f(o.u0)}, ${f(o.u1)}, ${f(Y + o.y0)}, ${f(Y + o.y1)})`;
/** How fast the sun's rays climb, and drift south, per metre towards the west. */
const RISE = S.y / -S.x, DRIFT = S.z / -S.x;
/** Half-extents of the sun's map (m), and its texel. */
const MAP = { hx: 54, hy: 33 } as const;

/** Needs EARTH_LIGHT_GLSL before it. `wp` as there: the unbent world position. */
export const INDOOR_GLSL = /* glsl */ `
#ifndef HANGAR_LIGHT
#define HANGAR_LIGHT
uniform highp sampler3D hVolR;
uniform highp sampler3D hVolG;
uniform highp sampler3D hVolB;
uniform highp sampler2DShadow hSunMap;
uniform mat4 hSunMat;
uniform vec3 hWall;
uniform vec4 hCar;
uniform float hCarOn;
const vec3 hLo = vec3(${f(ROOM.x0)}, ${f(Y)}, ${f(ROOM.z0)}), hHi = vec3(${f(ROOM.x1)}, ${f(Y + ROOM.crown)}, ${f(ROOM.z1)});
// The west wall's windows, then the car's door: z0, y0, z1, y1.
const vec4 hOpen[6] = vec4[6](${[...GABLE, WEST_DOOR].map((o) => `vec4(${f(o.u0)}, ${f(Y + o.y0)}, ${f(o.u1)}, ${f(Y + o.y1)})`).join(", ")});
// 1 inside, 0 out: fades over the 3.5 m round a doorway, so nothing jumps as it drives out.
float hInside(vec3 wp) {
  if (wp.y > hHi.y || wp.y < hLo.y - 2.0) return 0.0;
  vec2 a = smoothstep(vec2(-2.0), vec2(1.5), min(wp.xz - hLo.xz, hHi.xz - wp.xz));
  return a.x * a.y;
}
// Irradiance on a face turned to n from everything but the sun itself.
vec3 hAmbient(vec3 wp, vec3 n) {
  vec3 q = (wp - vec3(${f(LO.x)}, ${f(LO.y)}, ${f(LO.z)})) / vec3(${f(SIZE.x)}, ${f(SIZE.y)}, ${f(SIZE.z)});
  vec4 k = vec4(1.0, n);
  return max(vec3(dot(textureLod(hVolR, q, 0.0), k), dot(textureLod(hVolG, q, 0.0), k), dot(textureLod(hVolB, q, 0.0), k)), 0.0);
}
float hTap(vec3 q) { return textureLod(hSunMap, q, 0.0); }
// A car's body between wp and the sun (x), and the dark under it (y): light let through.
vec2 hCarShade(vec3 wp) {
  vec2 d = wp.xz - hCar.xy;
  if (hCarOn < 0.5 || dot(d, d) > 80.0 || wp.y > ${f(Y + 1.3)}) return vec2(1.0);
  vec3 p = vec3(d.x * hCar.z - d.y * hCar.w, wp.y - ${f(Y)}, d.x * hCar.w + d.y * hCar.z), s = vec3(eSunDir.x * hCar.z - eSunDir.z * hCar.w, eSunDir.y, eSunDir.x * hCar.w + eSunDir.z * hCar.z);
  vec3 h = vec3(2.2, 0.5, 0.88), c = vec3(0.0, 0.72, 0.0), inv = 1.0 / (s + 1e-4), t0 = (c - h - p) * inv, t1 = (c + h - p) * inv, a = min(t0, t1), b = max(t0, t1);
  float near = max(a.x, max(a.y, a.z)), far = min(b.x, min(b.y, b.z));
  vec2 e = max(abs(p.xz) - vec2(2.0, 0.72), 0.0);
  return vec2(1.0 - smoothstep(-0.03, 0.12, far - max(near, 0.0)), mix(1.0, 0.16 + 0.84 * smoothstep(0.0, 1.15, length(e)), 1.0 - smoothstep(0.0, 0.7, p.y)));
}
// 0..1: the sun through doors and windows. Half a degree of sun over ~30 m: edges some 25 cm soft.
float hSun(vec3 wp) {
  // Nothing gets in between wall and roof. And 20 cm towards the sun: past a texel's worth of floor at this low angle.
  float z = (wp.z - ${f(ROOM.z)}) / ${f((ROOM.z1 - ROOM.z0) / 2)};
  if (wp.y > hHi.y - ${f(ROOM.crown - ROOM.eave)} * z * z - 0.8) return 0.0;
  vec3 q = (hSunMat * vec4(wp + eSunDir * 0.2, 1.0)).xyz;
  #ifdef LOW_LIGHT
  return hTap(q);
  #endif
  const vec2 r = vec2(0.075) / vec2(${f(2 * MAP.hx)}, ${f(2 * MAP.hy)});
  return 0.25 * (hTap(q + vec3(r.x, r.y * 0.6, 0.0)) + hTap(q + vec3(-r.x * 0.6, r.y, 0.0)) + hTap(q + vec3(-r.x, -r.y * 0.6, 0.0)) + hTap(q + vec3(r.x * 0.6, -r.y, 0.0)));
}
float hBox(vec2 p, vec4 r, float w) { vec2 a = smoothstep(vec2(-w), vec2(w), p - r.xz) * smoothstep(vec2(-w), vec2(w), r.yw - p); return a.x * a.y; }
// What a shiny face at wp sees along r: the bright doors and windows, the lamps, dim walls. The room as a box.
vec3 hReflect(vec3 wp, vec3 r, float rough) {
  vec3 inv = 1.0 / (r + vec3(1e-5)), a = (hLo - wp) * inv, b = (vec3(hHi.x, ${f(Y + 17)}, hHi.z) - wp) * inv, m = max(a, b);
  float t = max(min(m.x, min(m.y, m.z)), 0.0), w;
  vec3 h = wp + r * t, col = hWall * (r.y < 0.0 ? 1.3 : 0.7 + 0.6 * smoothstep(0.0, 14.0, h.y - hLo.y));
  // The two end walls as endless planes: a blurred window has no hard edge where the wall stops.
  vec3 e = wp + r * m.x, sky = min(eSkyTable(normalize(vec3(r.x, max(r.y, 0.02), r.z)), 0.0, 0.0), vec3(3.0));
  w = 0.04 + rough * 0.55 * min(m.x, 60.0);
  if (r.x > 0.0) col = mix(col, sky * mix(0.45, 1.0, smoothstep(-0.02, 0.05, r.y)), hBox(e.zy, ${openRect(EAST_DOOR)}, w));
  else {
    float k = 0.0;
    for (int i = 0; i < 6; i++) k += hBox(e.zy, hOpen[i].xzyw, w) * (i == 5 ? 1.0 : 0.7);
    col = mix(col, sky, min(k, 1.0));
  }
  float tl = (${f(Y + LAMPS.y - 0.6)} - wp.y) * inv.y;
  if (r.y > 0.0 && tl > 0.0 && tl < t) {
    const vec2 at = vec2(${f(LAMPS.x0)}, ${f(LAMPS.z0)}), pitch = vec2(${f(LAMPS.dx)}, ${f(LAMPS.dz)});
    vec2 q = (wp.xz + r.xz * tl - at) / pitch, o = (q - clamp(floor(q + 0.5), vec2(0.0), vec2(${f(LAMPS.nx - 1)}, ${f(LAMPS.nz - 1)}))) * pitch;
    float R2 = ${f(LAMPS.r * LAMPS.r)}, s2 = R2 + pow(rough * 0.42 * tl, 2.0);
    col += vec3(20.0, 14.6, 8.8) * (R2 / s2) * exp(-dot(o, o) / s2);
  }
  return col;
}
// Dust in the shafts between the eye and wp: light added.
vec3 hShafts(vec3 wp) {
  vec3 o = cameraPosition, d = wp - o;
  float L = length(d);
  vec3 inv = 1.0 / (d + vec3(1e-4)), a = (hLo - o) * inv, b = (hHi - o) * inv, lo = min(a, b), hi = max(a, b);
  float t0 = max(max(lo.x, lo.y), max(lo.z, 0.0)), t1 = min(min(hi.x, hi.y), min(hi.z, 1.0));
  if (t1 <= t0) return vec3(0.0);
  // Slide everything along the sunbeams onto the west wall: the ray becomes a straight line there, each window a rectangle, and
  // the lit length of the ray is simply where the line is inside. Exact, so there is no grain to hide.
  vec2 u0 = o.zy + (o.x - hLo.x) * vec2(${f(DRIFT)}, ${f(RISE)}), iu = d.zy + d.x * vec2(${f(DRIFT)}, ${f(RISE)});
  // Never less than a metre sideways: along the side of a beam that spreads its edge over a metre.
  iu = 1.0 / (max(abs(iu), 1.0) * (step(0.0, iu) * 2.0 - 1.0));
  float sum = 0.0;
  for (int k = 0; k < 6; k++) {
    vec4 w = hOpen[k];
    vec2 p = (w.xy - u0) * iu, q = (w.zw - u0) * iu, l = min(p, q), m = max(p, q);
    sum += max(min(t1, min(m.x, m.y)) - max(t0, max(l.x, l.y)), 0.0) * (k == 5 ? 1.0 : 0.72);
  }
  // Dust throws light forward: strong looking up the shaft, faint looking down it.
  return eSunColor * sum * L * 0.0011 * (0.35 + 1.7 * pow(0.5 + 0.5 * dot(d, eSunDir) / L, 5.0));
}
#endif
`;

// ---------------------------------------------------------------- the solve

const WEST = OPENINGS.filter((o) => o.wall === "w"), SOUTH = OPENINGS.filter((o) => o.wall === "s");
/** Does the ray from here to the sun leave by an opening? Share of light let through (no trusses or mullions). */
export function sunThrough(x: number, y: number, z: number): number {
  const tw = (x - ROOM.x0) / -S.x, uw = z + tw * S.z;
  if (tw >= 0 && uw < ROOM.z1) {
    const h = y + tw * S.y - Y;
    for (const o of WEST) if (uw > o.u0 && uw < o.u1 && h > o.y0 && h < o.y1) return o.pass;
    return 0;
  }
  const ts = (ROOM.z1 - z) / S.z, h = y + ts * S.y - Y, u = x + ts * S.x;
  if (ts >= 0) for (const o of SOUTH) if (u > o.u0 && u < o.u1 && h > o.y0 && h < o.y1) return o.pass;
  return 0;
}

interface Patch { x: number; y: number; z: number; nx: number; ny: number; nz: number; area: number; r: number; g: number; b: number }
interface Wall extends Patch { albedo: readonly number[]; er: number; eg: number; eb: number }

/** 12 numbers a cell: c0, cx, cy, cz for red, then green, then blue. */
const cells = new Float32Array(N.x * N.y * N.z * 12);
let solved = false;

async function solve(breathe: () => Promise<void>) {
  const amb = earthUniforms.eAmb.value as Vector3[], sun = earthUniforms.eSunColor.value as Vector3;
  const light: Patch[] = [], walls: Wall[] = [];
  // Sky in each opening: what a face looking out there receives, spread over its half of the world.
  for (const o of OPENINGS) {
    const h = o.wall === "e" || o.wall === "w", s = o.wall === "e" || o.wall === "s" ? 1 : -1, nu = Math.max(1, Math.round((o.u1 - o.u0) / 6)), nv = Math.max(1, Math.round((o.y1 - o.y0) / 5));
    const L = (a: number, b: number) => Math.max(0, a + s * b) * (o.pass / Math.PI), c = h ? 1 : 3;
    const r = L(amb[0].x, amb[c].x), g = L(amb[0].y, amb[c].y), b = L(amb[0].z, amb[c].z), area = ((o.u1 - o.u0) * (o.y1 - o.y0)) / (nu * nv);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = o.u0 + ((i + 0.5) / nu) * (o.u1 - o.u0), y = Y + o.y0 + ((j + 0.5) / nv) * (o.y1 - o.y0);
      light.push(h ? { x: s > 0 ? ROOM.x1 : ROOM.x0, y, z: u, nx: -s, ny: 0, nz: 0, area, r, g, b } : { x: u, y, z: s > 0 ? ROOM.z1 : ROOM.z0, nx: 0, ny: 0, nz: -s, area, r, g, b });
    }
  }
  const grid = (nu: number, nv: number, at: (u: number, v: number) => readonly number[], n: readonly number[], area: number, albedo: readonly number[]) => {
    const facing = n[0] * S.x + n[1] * S.y + n[2] * S.z;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const [x, y, z] = at((i + 0.5) / nu, (j + 0.5) / nv);
      // The sun's patches: sixteen looks each.
      let lit = 0;
      if (facing > 0) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
        const q = at((i + (a + 0.5) / 4) / nu, (j + (b + 0.5) / 4) / nv);
        lit += sunThrough(q[0], q[1], q[2]) / 16;
      }
      lit *= facing * 0.85;
      walls.push({ x, y, z, nx: n[0], ny: n[1], nz: n[2], area: area / (nu * nv), r: 0, g: 0, b: 0, albedo, er: sun.x * lit, eg: sun.y * lit, eb: sun.z * lit });
    }
  };
  const { x0, x1, z0, z1 } = ROOM, W = x1 - x0, D = z1 - z0, mixed = (a: number, b: number, t: number) => a + (b - a) * t;
  grid(12, 14, (u, v) => [mixed(x0, x1, u), Y, mixed(z0, z1, v)], [0, 1, 0], W * D, [0.2, 0.205, 0.205]);
  grid(9, 12, (u, v) => [mixed(x0, x1, u), Y + arch(mixed(z0, z1, v)) - 0.6, mixed(z0, z1, v)], [0, -1, 0], W * D, [0.32, 0.325, 0.31]);
  for (const s of [-1, 1]) {
    grid(10, 3, (u, v) => [s > 0 ? x1 : x0, Y + v * 15, mixed(z0, z1, u)], [-s, 0, 0], D * 15, [0.44, 0.435, 0.4]);
    grid(9, 3, (u, v) => [mixed(x0, x1, u), Y + v * 13, s > 0 ? z1 : z0], [0, 0, -s], W * 13, [0.44, 0.435, 0.4]);
  }
  const lamps = Array.from({ length: LAMPS.nx * LAMPS.nz }, (_, i) => ({ x: LAMPS.x0 + (i % LAMPS.nx) * LAMPS.dx, z: LAMPS.z0 + Math.floor(i / LAMPS.nx) * LAMPS.dz }));
  for (const w of walls)
    for (const l of lamps) {
      const dx = l.x - w.x, dy = Y + LAMPS.y - w.y, dz = l.z - w.z, r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2);
      if (dy <= 0) continue;
      const e = ((dy / r) ** BEAM * Math.max(0, (w.nx * dx + w.ny * dy + w.nz * dz) / r)) / r2;
      (w.er += LAMP[0] * e), (w.eg += LAMP[1] * e), (w.eb += LAMP[2] * e);
    }
  await breathe();
  /** Light each patch gets from a list of glowing ones. */
  const gather = async (from: readonly Patch[], sink: (i: number, r: number, g: number, b: number) => void) => {
    for (let i = 0; i < walls.length; i++) {
      if (i % 40 === 0) await breathe();
      const w = walls[i];
      let r = 0, g = 0, b = 0;
      for (const p of from) {
        const dx = p.x - w.x, dy = p.y - w.y, dz = p.z - w.z, d2 = dx * dx + dy * dy + dz * dz, a = w.nx * dx + w.ny * dy + w.nz * dz, c = -(p.nx * dx + p.ny * dy + p.nz * dz);
        if (a <= 0 || c <= 0) continue;
        const k = (p.area * a * c) / (d2 * (d2 + p.area / Math.PI));
        (r += p.r * k), (g += p.g * k), (b += p.b * k);
      }
      sink(i, r, g, b);
    }
  };
  const glow = () => {
    for (const w of walls) (w.r = (w.er * w.albedo[0]) / Math.PI), (w.g = (w.eg * w.albedo[1]) / Math.PI), (w.b = (w.eb * w.albedo[2]) / Math.PI);
  };
  await gather(light, (i, r, g, b) => ((walls[i].er += r), (walls[i].eg += g), (walls[i].eb += b)));
  const direct = walls.map((w) => [w.er, w.eg, w.eb]);
  for (let bounce = 0; bounce < 3; bounce++) {
    glow();
    await gather(walls, (i, r, g, b) => ((walls[i].er = direct[i][0] + r), (walls[i].eg = direct[i][1] + g), (walls[i].eb = direct[i][2] + b)));
  }
  glow();
  const upper = walls.filter((w) => w.ny <= 0), all = upper.reduce((s, w) => s + w.area, 0), mean = indoorUniforms.hWall.value.set(0, 0, 0);
  for (const w of upper) (mean.x += (w.r * w.area) / all), (mean.y += (w.g * w.area) / all), (mean.z += (w.b * w.area) / all);

  // The volume. Light e from direction d counts as E(n) = e·(0.3 + 0.6 n·d): first-order harmonics, a touch crisper.
  const from = [...light, ...walls];
  let o = 0;
  for (let k = 0; k < N.z; k++)
    for (let j = 0; j < N.y; j++)
      for (let i = 0; i < N.x; i++, o += 12) {
        if (i % 16 === 0) await breathe();
        const x = Math.min(x1 - 0.4, Math.max(x0 + 0.4, LO.x + ((i + 0.5) / N.x) * SIZE.x)), z = Math.min(z1 - 0.4, Math.max(z0 + 0.4, LO.z + ((k + 0.5) / N.z) * SIZE.z));
        const y = Math.min(Y + arch(z) - 1, Math.max(Y + 0.3, LO.y + ((j + 0.5) / N.y) * SIZE.y));
        const add = (e: number, v: number, dx: number, dy: number, dz: number, at: number) => {
          const c = e * v;
          (cells[at] += 0.3 * c), (cells[at + 1] += 0.6 * c * dx), (cells[at + 2] += 0.6 * c * dy), (cells[at + 3] += 0.6 * c * dz);
        };
        for (const p of from) {
          const dx = p.x - x, dy = p.y - y, dz = p.z - z, d2 = dx * dx + dy * dy + dz * dz + 0.01, c = -(p.nx * dx + p.ny * dy + p.nz * dz);
          if (c <= 0) continue;
          const d = Math.sqrt(d2), e = (p.area * c) / (d * (d2 + p.area / Math.PI));
          add(e, p.r, dx / d, dy / d, dz / d, o), add(e, p.g, dx / d, dy / d, dz / d, o + 4), add(e, p.b, dx / d, dy / d, dz / d, o + 8);
        }
        for (const l of lamps) {
          const dx = l.x - x, dy = Y + LAMPS.y - y, dz = l.z - z;
          if (dy <= 0) continue;
          const d2 = dx * dx + dy * dy + dz * dz + 0.6, d = Math.sqrt(d2), e = (dy / d) ** BEAM / d2;
          for (let q = 0; q < 3; q++) add(e, LAMP[q], dx / d, dy / d, dz / d, o + q * 4);
        }
      }
  solved = true;
  const n = cells.length / 12;
  for (const [q, u] of [indoorUniforms.hVolR, indoorUniforms.hVolG, indoorUniforms.hVolB].entries()) {
    const half = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) half[i * 4 + j] = DataUtils.toHalfFloat(cells[i * 12 + q * 4 + j]);
    const t = new Data3DTexture(half, N.x, N.y, N.z);
    t.format = RGBAFormat;
    t.type = HalfFloatType;
    t.minFilter = t.magFilter = LinearFilter;
    t.needsUpdate = true;
    u.value.dispose();
    u.value = t;
    await breathe();
  }
}

const SUN_VERT = "void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }";
const HEIGHT_VERT = `varying float vH; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vH = p.y - ${f(Y)}; gl_Position = projectionMatrix * viewMatrix * p; }`;
/** Twelve ways out from each spot: how high does what stands there reach? That part of the light overhead is gone. */
const AO_FRAG = /* glsl */ `
uniform sampler2D tSrc;
void main() {
  vec2 p = gl_FragCoord.xy / (vec2(textureSize(tSrc, 0))), m = 1.0 / vec2(${f(ROOM.x1 - ROOM.x0)}, ${f(ROOM.z1 - ROOM.z0)});
  float own = textureLod(tSrc, p, 0.0).r, sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + 0.5) * 0.5236, top = 0.0;
    for (int j = 1; j <= 9; j++) {
      float r = 0.07 * exp2(float(j) * 0.68);
      top = max(top, textureLod(tSrc, p + vec2(cos(a), sin(a)) * r * m, 0.0).r / r);
    }
    sum += top * top / (1.0 + top * top);
  }
  gl_FragColor = vec4(own > 0.12 ? 0.3 : 1.0 - 0.9 * sum / 12.0, 0.0, 0.0, 1.0);
}`;

export class Indoors {
  private trash: { dispose(): void }[] = [];

  /** `all`: everything in and round the room; `low`: what stands on the floor. */
  async build(ctx: EarthCtx, all: Object3D[], low: Object3D[]) {
    const { renderer, breathe } = ctx;
    await solve(breathe);
    const size = ctx.quality === "low" ? 1024 : 2048;
    const depth = new DepthTexture(size, size, UnsignedIntType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    const sun = new WebGLRenderTarget(size, size, { depthTexture: depth, format: RedFormat, type: UnsignedByteType });
    const cam = new OrthographicCamera(-MAP.hx, MAP.hx, MAP.hy, -MAP.hy, 0, 140), mid = new Vector3((ROOM.x0 + ROOM.x1) / 2, Y + 9, ROOM.z);
    cam.position.copy(mid).addScaledVector(S, 70);
    cam.lookAt(mid);
    cam.updateMatrixWorld();
    const plain = new ShaderMaterial({ vertexShader: SUN_VERT, fragmentShader: "void main() { gl_FragColor = vec4(1.0); }", side: DoubleSide, blending: NoBlending, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
    const high = new ShaderMaterial({ vertexShader: HEIGHT_VERT, fragmentShader: "varying float vH; void main() { gl_FragColor = vec4(max(vH, 0.0), 0.0, 0.0, 1.0); }", side: DoubleSide, blending: NoBlending });
    const ao = passMaterial(AO_FRAG, { tSrc: { value: null } });
    await compiled(renderer, breathe, [plain, high, ao]);
    const scene = new Scene();
    scene.matrixWorldAutoUpdate = false;
    const draw = (what: Object3D[], m: ShaderMaterial, to: WebGLRenderTarget, c: OrthographicCamera) => {
      scene.children = what;
      scene.overrideMaterial = m;
      offscreen(renderer, () => {
        renderer.setRenderTarget(to);
        renderer.clear(true, true, false);
        renderer.render(scene, c);
      });
      scene.children = [];
    };
    draw(all, plain, sun, cam);
    await breathe();
    // World → the map's 0..1 cube.
    indoorUniforms.hSunMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.4996, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    indoorUniforms.hSunMap.value = depth;

    const hw = (ROOM.x1 - ROOM.x0) / 2, hd = (ROOM.z1 - ROOM.z0) / 2, top = new OrthographicCamera(-hw, hw, hd, -hd, 0, 40);
    top.position.set(mid.x, Y + 30, mid.z);
    top.rotation.x = -Math.PI / 2;
    top.updateMatrixWorld();
    const tall = new WebGLRenderTarget(size / 2, size / 2, { format: RedFormat, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter });
    const near = new WebGLRenderTarget(size / 2, size / 2, { format: RedFormat, type: UnsignedByteType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false });
    draw(low, high, tall, top);
    ao.uniforms.tSrc.value = tall.texture;
    offscreen(renderer, () => pass(renderer, ao, near));
    indoorUniforms.hFloorAo.value = near.texture;
    for (const t of [tall, plain, high, ao]) t.dispose();
    this.trash.push(sun, near, depth);
    await breathe();
  }

  dispose() {
    for (const t of this.trash) t.dispose();
  }
}

// ---------------------------------------------------------------- for everybody else

export interface IndoorLight {
  /** 0 outdoors … 1 inside; fades over 3.5 m at the doors. Mix your outdoor light with this one by it. */
  inside: number;
  /** Irradiance by direction, same form as `eAmb`: E(n) = amb[0] + amb[1]·n.x + amb[2]·n.y + amb[3]·n.z. Multiply by albedo / π. */
  amb: [Vector3, Vector3, Vector3, Vector3];
  /** 0..1: how much of the sun gets here through doors and windows. Use it where you'd use `eSun`. */
  sun: number;
}
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const shared: IndoorLight = { inside: 0, amb: [new Vector3(), new Vector3(), new Vector3(), new Vector3()], sun: 0 };

/**
 * The light at a point in the hangar, for things lit from the CPU. Allocates nothing: fills and returns `out`
 * (one shared object if you give none). Materials should rather use `withHangarLight`.
 */
export function indoorLight(x: number, y: number, z: number, out: IndoorLight = shared): IndoorLight {
  const edge = Math.min(smooth(-2, 1.5, x - ROOM.x0), smooth(-2, 1.5, ROOM.x1 - x)) * Math.min(smooth(-2, 1.5, z - ROOM.z0), smooth(-2, 1.5, ROOM.z1 - z));
  out.inside = y > Y + arch(z) || y < Y - 2 ? 0 : edge;
  for (const v of out.amb) v.set(0, 0, 0);
  out.sun = 0;
  if (!solved || out.inside === 0) return out;
  out.sun = sunThrough(Math.max(x, ROOM.x0 + 0.01), y, z);
  const at = (v: number, lo: number, size: number, n: number) => Math.max(0, Math.min(n - 1.001, ((v - lo) / size) * n - 0.5));
  const gx = at(x, LO.x, SIZE.x, N.x), gy = at(y, LO.y, SIZE.y, N.y), gz = at(z, LO.z, SIZE.z, N.z), i = Math.floor(gx), j = Math.floor(gy), k = Math.floor(gz);
  for (let c = 0; c < 8; c++) {
    const a = c & 1, b = (c >> 1) & 1, d = c >> 2, w = (a ? gx - i : 1 - gx + i) * (b ? gy - j : 1 - gy + j) * (d ? gz - k : 1 - gz + k), o = (((k + d) * N.y + j + b) * N.x + i + a) * 12;
    for (let q = 0; q < 4; q++) {
      const v = out.amb[q];
      (v.x += w * cells[o + q]), (v.y += w * cells[o + 4 + q]), (v.z += w * cells[o + 8 + q]);
    }
  }
  return out;
}

/**
 * For standard materials of things that go in and out (the car, a person): call after `withEarthLight`.
 * Outside nothing changes; inside, sun, sky light and reflections are the hangar's.
 */
export function withHangarLight<T extends Material>(mat: T): T {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) => {
    prev.call(mat, shader, renderer);
    const { hVolR, hVolG, hVolB, hSunMap, hSunMat, hWall, hCar, hCarOn } = indoorUniforms;
    Object.assign(shader.uniforms, { hVolR, hVolG, hVolB, hSunMap, hSunMat, hWall, hCar, hCarOn });
    const swap = (from: string, to: string) => {
      const next = shader.fragmentShader.replace(from, to);
      if (next === shader.fragmentShader) throw new Error("hangar light: call withEarthLight first (or its patch changed)");
      shader.fragmentShader = next;
    };
    swap("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${INDOOR_GLSL}`);
    swap("float eLit = eSun(vEarthWp);", "float hIn = hInside(vEarthWp), eLit = hIn < 1.0 ? eSun(vEarthWp) : 0.0;\nif (hIn > 0.0) eLit = mix(eLit, hSun(vEarthWp), hIn);");
    swap(
      INDIRECT_DONE,
      `if (hIn > 0.0) iblIrradiance = mix(iblIrradiance, hAmbient(vEarthWp, inverseTransformDirection(normal, viewMatrix)), hIn);
           #if defined( RE_IndirectSpecular )
             if (hIn > 0.0) radiance = mix(radiance, hReflect(vEarthWp, reflect(normalize(vEarthWp - cameraPosition), inverseTransformDirection(normal, viewMatrix)), material.roughness), hIn);
           #endif`,
    );
  };
  mat.customProgramCacheKey = () => `${key()}|hangar`;
  mat.needsUpdate = true;
  return mat;
}
