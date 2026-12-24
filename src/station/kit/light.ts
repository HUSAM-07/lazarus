import {
  CubeTexture, Data3DTexture, DataUtils, HalfFloatType, LinearFilter, Matrix4, RGBAFormat, Vector3, Vector4, type Color, type MeshStandardMaterial, type Texture,
} from "three";
import type { Asset } from "./asset";

/**
 * Light in the free air of the station: a grid of small probes per module (baked, see scripts/station/kit/light.py), one
 * layer per set of lamps. At a point it says how much light passes (rgb) and which way it leans; a face turned to n gets
 * E(n) = c·(1 + d·n), already divided by π: the brightness of white paper there.
 *
 * All modules' grids sit in one 3D texture, stacked. Module materials read their own box; things that move (hands, props)
 * find theirs by where they are. When a module's lamps change, its layers are added up again here, on the CPU.
 */

const W = 32, DEPTH = 704, MAX = 14;
export type Layer = "lamps" | "emergency" | "day";

/** For a module's own material. The colour of light hardly changes within a module (its mirrored walls are all white), so it is one
 * number a module; how much there is and which way it leans is read from the grid. */
export interface Look {
  /** Colour of the lamps' light, times their level (rgb). */
  lamps: Vector4;
  /** Colour of all other light, emergency lamps and day; w: 0 when there is next to none, and then nobody has to read it. */
  other: Vector4;
}

interface Box {
  cell: string;
  slot: number;
  lo: Vector3;
  hi: Vector3;
  /** Cells per metre. */
  inv: Vector3;
  n: [number, number, number];
  /** The long axis, which is stacked along the texture's depth. */
  long: number;
  start: number;
  layers: { name: Layer; c: Float32Array; d: Float32Array }[];
  /** Added up at the present levels. */
  sum: Float32Array;
  level: Record<Layer, number>;
  look: Look;
}

const volume = (depth = DEPTH, w = W) => {
  const t = new Data3DTexture(new Uint16Array(w * w * depth * 4), w, w, depth);
  t.format = RGBAFormat;
  t.type = HalfFloatType;
  t.minFilter = t.magFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};

/** How bright the picture is: baked units → the game's (white panels end near 0.6). */
export const EXPOSURE = 2.4;
const vec4s = () => Array.from({ length: MAX }, () => new Vector4(0, 0, 0, -1));

/** Shared by the modules' material and by everything patched with `withStationLight`. */
export const stationUniforms = {
  /** Lamps only, at full: direction and luminance. Lightmap / this = how hemmed in a spot is. */
  sAirLamps: { value: volume(1, 1) },
  sAirC: { value: volume(1, 1) },
  sAirD: { value: volume(1, 1) },
  /** All but the lamps, at present levels: direction and luminance. For the modules' own material. */
  sAirX: { value: volume(1, 1) },
  /** Per box: corner and long axis; cells per metre and first slice; cells. */
  sBoxLo: { value: vec4s() },
  sBoxInv: { value: vec4s() },
  sBoxN: { value: vec4s() },
  /** Where there is no baked module: plain light. */
  sPlain: { value: new Vector3(0.62, 0.61, 0.58) },
  /** Surroundings of whatever is near the viewer (see mirror.ts): picture, where it was taken, the room's box, brightness. */
  sMirror: { value: null as Texture | null },
  sMirrorAt: { value: new Vector3() },
  sRoomLo: { value: new Vector3(-1, -1, -1) },
  sRoomHi: { value: new Vector3(1, 1, 1) },
  sMirrorGain: { value: 0 },
  /** The viewer's eye in the station. */
  sEye: { value: new Vector3() },
  /** A torch in somebody's hand: place and strength (0 off), direction and cosine of its half angle, colour. Station frame. */
  sTorchAt: { value: new Vector4(0, 0, 0, 0) },
  sTorchDir: { value: new Vector4(0, 0, -1, 0.9) },
  sTorchColor: { value: new Vector3(1, 0.94, 0.82) },
};
{
  const black = new CubeTexture();
  stationUniforms.sMirror.value = black;
}

export const STATION_LIGHT_GLSL = /* glsl */ `
#ifndef STATION_LIGHT
#define STATION_LIGHT
uniform highp sampler3D sAirLamps;
uniform highp sampler3D sAirC;
uniform highp sampler3D sAirD;
uniform vec4 sBoxLo[${MAX}];
uniform vec4 sBoxInv[${MAX}];
uniform vec4 sBoxN[${MAX}];
uniform vec3 sPlain;
uniform samplerCube sMirror;
uniform vec3 sMirrorAt;
uniform vec3 sRoomLo;
uniform vec3 sRoomHi;
uniform float sMirrorGain;
uniform vec3 sEye;
uniform vec4 sTorchAt;
uniform vec4 sTorchDir;
uniform vec3 sTorchColor;
vec3 airCoord(int i, vec3 p) {
  vec4 lo = sBoxLo[i], k = sBoxInv[i];
  vec3 g = clamp((p - lo.xyz) * k.xyz, vec3(0.0), sBoxN[i].xyz - 1.0) + 0.5;
  g = lo.w < 0.5 ? g.zyx : lo.w < 1.5 ? g.xzy : g;
  return vec3(g.xy / ${W}.0, (g.z + k.w) / ${DEPTH}.0);
}
// How far inside a box p is (m), negative outside.
float airInside(int i, vec3 p) {
  if (sBoxLo[i].w < 0.0) return -1e3;
  vec3 a = p - sBoxLo[i].xyz, b = sBoxLo[i].xyz + (sBoxN[i].xyz - 1.0) / sBoxInv[i].xyz - p, m = min(a, b);
  return min(m.x, min(m.y, m.z));
}
// The two boxes a thing at p takes its light from, and how much of the second (xyz; -1: none).
vec3 airBoxes(vec3 p) {
  int a = -1, b = -1; float da = -0.45, db = -0.45;
  for (int i = 0; i < ${MAX}; i++) { float d = airInside(i, p); if (d > da) { b = a; db = da; a = i; da = d; } else if (d > db) { b = i; db = d; } }
  float wa = clamp(da + 0.45, 0.0, 0.6), wb = clamp(db + 0.45, 0.0, 0.6);
  return vec3(float(a), float(b), a < 0 ? 0.0 : wb / max(wa + wb, 1e-4));
}
void airLight(vec3 boxes, vec3 p, out vec3 c, out vec3 d) {
  if (boxes.x < 0.0) { c = sPlain; d = vec3(0.0, 0.35, 0.0); return; }
  vec3 q = airCoord(int(boxes.x + 0.5), p);
  c = textureLod(sAirC, q, 0.0).rgb; d = textureLod(sAirD, q, 0.0).xyz;
  if (boxes.y >= 0.0 && boxes.z > 0.01) { q = airCoord(int(boxes.y + 0.5), p); c = mix(c, textureLod(sAirC, q, 0.0).rgb, boxes.z); d = mix(d, textureLod(sAirD, q, 0.0).xyz, boxes.z); }
}
// Picture levels are blurred by roughness, a fifth each (mirror.ts).
vec3 mirrorIn(samplerCube m, vec3 at, vec3 lo, vec3 hi, vec3 p, vec3 r, float rough) {
  vec3 inv = 1.0 / (r + vec3(1e-5)), a = (lo - p) * inv, b = (hi - p) * inv, f = max(a, b);
  float t = max(min(f.x, min(f.y, f.z)), 0.0);
  return textureLod(m, p + r * t - at, rough * 5.0).rgb;
}
vec3 mirrorLight(vec3 p, vec3 r, float rough) { return mirrorIn(sMirror, sMirrorAt, sRoomLo, sRoomHi, p, r, rough) * sMirrorGain; }
// Share of light a glossy face sends on: (scale of f0, added). Karis' fit.
vec2 glossShare(float rough, float nv) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1; float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}
// The torch: light on a face at p (already /π), and its glint.
vec3 torchLight(vec3 p, vec3 n, vec3 v, float rough, out vec3 glint) {
  glint = vec3(0.0);
  if (sTorchAt.w <= 0.0) return vec3(0.0);
  vec3 l = sTorchAt.xyz - p; float d2 = max(dot(l, l), 0.01); l *= inversesqrt(d2);
  float c = dot(-l, sTorchDir.xyz), nl = max(dot(n, l), 0.0);
  float cone = smoothstep(sTorchDir.w, mix(sTorchDir.w, 1.0, 0.45), c), spill = 0.045 * smoothstep(0.25, 0.8, c);
  vec3 e = sTorchColor * (sTorchAt.w * (cone * (0.75 + 0.5 * smoothstep(0.985, 1.0, c)) + spill) * nl / d2);
  vec3 h = normalize(l + v); float a = max(rough * rough, 0.004), a2 = a * a, nh = max(dot(n, h), 0.0), k = nh * nh * (a2 - 1.0) + 1.0;
  glint = e * a2 / (k * k) * 0.25 / max(max(dot(l, h), 0.1) * (rough + 0.5), 0.05);
  return e;
}
#endif
`;

/** World → station (kept by the interior, once a frame). */
export const stationMatrix = { value: new Matrix4() };

const half = DataUtils.toHalfFloat;
const LUM = [0.2126, 0.7152, 0.0722];
let next = 0, booked = false;

export class Air {
  private readonly boxes: Box[] = [];
  private dirty = new Set<Box>();

  /** A module's grid comes in. Returns its number (`sBox` of its material). */
  add(a: Asset): number {
    const { grid, cell } = a.head;
    let b = this.boxes.find((x) => x.cell === cell);
    if (!b) {
      const n = grid.n, long = n.indexOf(Math.max(...n));
      const u = stationUniforms;
      if (!booked) {
        booked = true;
        for (const k of ["sAirLamps", "sAirC", "sAirD", "sAirX"] as const) u[k].value.dispose(), (u[k].value = volume());
      }
      const lo = new Vector3(...grid.lo), hi = new Vector3(...grid.hi), inv = new Vector3((n[0] - 1) / (hi.x - lo.x), (n[1] - 1) / (hi.y - lo.y), (n[2] - 1) / (hi.z - lo.z));
      b = { cell, slot: this.boxes.length, lo, hi, inv, n, long, start: next, layers: [], sum: new Float32Array(n[0] * n[1] * n[2] * 6), level: { lamps: 1, emergency: 0, day: 1 }, look: { lamps: new Vector4(), other: new Vector4() } };
      next += n[long];
      if (next > DEPTH || b.slot >= MAX) throw new Error(`station light: no room for ${cell}`);
      this.boxes.push(b);
      u.sBoxLo.value[b.slot].set(lo.x, lo.y, lo.z, long);
      u.sBoxInv.value[b.slot].set(inv.x, inv.y, inv.z, b.start);
      u.sBoxN.value[b.slot].set(n[0], n[1], n[2], 0);
      const cells = n[0] * n[1] * n[2];
      for (const name of a.head.layers) {
        const raw = a.arrays[`air-${name}`] as Uint16Array, c = new Float32Array(cells * 3), d = new Float32Array(cells * 3), s = (grid.scale[name] / (4095 * 4095)) * EXPOSURE * (name === "emergency" ? 2.2 : 1);
        for (let i = 0; i < cells; i++) for (let k = 0; k < 3; k++) (c[i * 3 + k] = raw[i * 6 + k] ** 2 * s), (d[i * 3 + k] = ((raw[i * 6 + 3 + k] << 16) >> 16) / 2047);
        b.layers.push({ name, c, d });
      }
      const lamps = b.layers.find((l) => l.name === "lamps");
      if (lamps) this.write(b, stationUniforms.sAirLamps.value, (i, o) => { for (let k = 0; k < 3; k++) o[k] = lamps.d[i * 3 + k]; o[3] = lum(lamps.c, i * 3); });
      this.dirty.add(b);
    }
    return b.slot;
  }

  private write(b: Box, t: Data3DTexture, get: (i: number, o: number[]) => void) {
    const [nx, ny, nz] = b.n, d = t.image.data as Uint16Array, o = [0, 0, 0, 0];
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) {
      get(i, o);
      const [p, q, r] = b.long === 0 ? [z, y, x] : b.long === 1 ? [x, z, y] : [x, y, z];
      const at = ((r + b.start) * W * W + q * W + p) * 4;
      for (let k = 0; k < 4; k++) d[at + k] = half(o[k]);
    }
    t.needsUpdate = true;
  }

  /** Levels of a module's lamps, 0..1. Returns true when they changed. */
  level(cell: string, lamps: number, emergency: number, day = 1) {
    const b = this.boxes.find((x) => x.cell === cell), l = b?.level;
    if (!b || !l || (Math.abs(l.lamps - lamps) < 0.004 && Math.abs(l.emergency - emergency) < 0.004 && Math.abs(l.day - day) < 0.004)) return false;
    (l.lamps = lamps), (l.emergency = emergency), (l.day = day);
    this.dirty.add(b);
    return true;
  }

  look(cell: string) { return this.boxes.find((x) => x.cell === cell)!.look; }

  /** A box's `look`, and its part of sAirX. */
  private others(b: Box) {
    const lit = b.layers.find((l) => l.name === "lamps"), k = b.level.lamps, t = [0, 0, 0], m = b.n[0] * b.n[1] * b.n[2];
    let w = 0;
    if (lit) for (let i = 0; i < lit.c.length; i++) t[i % 3] += lit.c[i];
    if (lit) w = lum(t, 0);
    b.look.lamps.set(t[0], t[1], t[2], 0).multiplyScalar(w > 0 ? k / w : 0);
    const x = new Float32Array(m * 4), c = [0, 0, 0];
    let most = 0;
    for (const l of b.layers) {
      const q = b.level[l.name];
      if (l.name === "lamps" || q <= 0) continue;
      for (let i = 0; i < m; i++) { const e = lum(l.c, i * 3) * q; for (let j = 0; j < 3; j++) (x[i * 4 + j] += l.d[i * 3 + j] * e), (c[j] += l.c[i * 3 + j] * q); x[i * 4 + 3] += e; }
    }
    for (let i = 0; i < m; i++) { const e = x[i * 4 + 3]; most = Math.max(most, e); for (let j = 0; j < 3; j++) x[i * 4 + j] /= Math.max(e, 1e-6); }
    const s = lum(c, 0);
    b.look.other.set(c[0], c[1], c[2], 0).multiplyScalar(s > 0 ? 1 / s : 0);
    b.look.other.w = most > 0.004 ? 1 : 0;
    this.write(b, stationUniforms.sAirX.value, (i, o) => { for (let j = 0; j < 4; j++) o[j] = x[i * 4 + j]; });
  }

  /** Once a frame: add up what changed. */
  update() {
    if (!this.dirty.size) return;
    const u = stationUniforms;
    for (const b of this.dirty) {
      this.others(b);
      const s = b.sum.fill(0);
      for (const l of b.layers) {
        const k = b.level[l.name];
        if (k <= 0) continue;
        for (let i = 0; i < l.c.length; i += 3) {
          const w = lum(l.c, i) * k, o = i * 2;
          for (let j = 0; j < 3; j++) (s[o + j] += l.c[i + j] * k), (s[o + 3 + j] += l.d[i + j] * w);
        }
      }
      for (let i = 0; i < s.length; i += 6) { const w = 1 / Math.max(lum(s, i), 1e-6); (s[i + 3] *= w), (s[i + 4] *= w), (s[i + 5] *= w); }
      this.write(b, u.sAirC.value, (i, o) => { for (let k = 0; k < 3; k++) o[k] = s[i * 6 + k]; o[3] = 1; });
      this.write(b, u.sAirD.value, (i, o) => { for (let k = 0; k < 3; k++) o[k] = s[i * 6 + 3 + k]; o[3] = 0; });
    }
    this.dirty.clear();
  }

  /** The light at a point: c (rgb) and d (which way it leans), as in the shader. False: no baked module there. */
  at(x: number, y: number, z: number, c: Vector3, d: Vector3) {
    let best: Box | null = null, depth = -0.45;
    for (const b of this.boxes) {
      const k = Math.min(x - b.lo.x, b.hi.x - x, y - b.lo.y, b.hi.y - y, z - b.lo.z, b.hi.z - z);
      if (k > depth) (depth = k), (best = b);
    }
    c.set(0, 0, 0), d.set(0, 0, 0);
    if (!best) return c.copy(stationUniforms.sPlain.value), d.set(0, 0.35, 0), false;
    const { n, lo, inv, sum } = best, g = [(x - lo.x) * inv.x, (y - lo.y) * inv.y, (z - lo.z) * inv.z].map((v, k) => Math.max(0, Math.min(n[k] - 1.001, v)));
    const [i, j, k] = g.map(Math.floor), [fx, fy, fz] = [g[0] - i, g[1] - j, g[2] - k];
    for (let q = 0; q < 8; q++) {
      const a = q & 1, b = (q >> 1) & 1, e = q >> 2, w = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (e ? fz : 1 - fz), o = ((k + e) * n[1] * n[0] + (j + b) * n[0] + i + a) * 6;
      (c.x += sum[o] * w), (c.y += sum[o + 1] * w), (c.z += sum[o + 2] * w), (d.x += sum[o + 3] * w), (d.y += sum[o + 4] * w), (d.z += sum[o + 5] * w);
    }
    return true;
  }
}
const lum = (a: ArrayLike<number>, i: number) => a[i] * LUM[0] + a[i + 1] * LUM[1] + a[i + 2] * LUM[2];

/** The station's one. */
export const air = new Air();

const C = new Vector3(), D = new Vector3();
/** Light at a point of the station (its frame, metres), for code: colour, and a vector towards where it comes from (longer = harder light, ≤ 0.9). */
export function stationLight(x: number, y: number, z: number) {
  air.at(x, y, z, C, D);
  return { color: C, lean: D };
}
/** The same as lamps and a sky, for shaders that want those (the crew's body: src/station/hands/body.ts, `StationLight`). */
export function bodyLight(x: number, y: number, z: number, out: { lamps: { dir: Vector3; color: Color }[]; sky: Color; ground: Color }) {
  air.at(x, y, z, C, D);
  const k = D.length(), l = out.lamps[0];
  // c(1 + d·n) as one lamp plus light from all round: the lamp gives its light on one side only, twice as steeply.
  if (l) l.dir.copy(k > 1e-3 ? D : D.set(0, 1, 0)).normalize(), l.color.setRGB(C.x, C.y, C.z).multiplyScalar(k * 2 * Math.PI);
  for (let i = 1; i < out.lamps.length; i++) out.lamps[i].color.setRGB(0, 0, 0);
  const s = Math.max(0, 1 - k * 0.8);
  const up = l ? 0 : D.y;
  out.sky.setRGB(C.x, C.y, C.z).multiplyScalar(s + up), out.ground.setRGB(C.x, C.y, C.z).multiplyScalar(s - up);
}

/**
 * Light a MeshStandardMaterial (or Physical) as the station does: no scene lamps and no Sun through the hull, but the air's
 * light where the thing is, the mirror picture nearest the viewer, and the torch. For whatever moves: props, gear, cloth.
 * The thing must be under the interior's root (`stationRoot`), in metres.
 */
export function withStationLight<T extends MeshStandardMaterial>(m: T): T {
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    inner.call(m, sh, r);
    Object.assign(sh.uniforms, stationUniforms, { sStation: stationMatrix });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        ${STATION_LIGHT_GLSL}
        uniform mat4 sStation;
        varying vec3 vStP;
        flat varying vec3 vStBox;`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        { mat4 k = sStation * modelMatrix; vStP = (k * vec4(transformed, 1.0)).xyz; vStBox = airBoxes(k[3].xyz); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        ${STATION_LIGHT_GLSL}
        uniform mat4 sStation;
        varying vec3 vStP;
        flat varying vec3 vStBox;`)
      // Scene lamps out, the station's in. Three works in the camera's frame; the station's is one rotation away.
      .replace("#include <lights_fragment_begin>", "vec3 geometryPosition = -vViewPosition, geometryNormal = normal, geometryViewDir = normalize(vViewPosition), geometryClearcoatNormal = vec3(0.0);")
      .replace("#include <lights_fragment_maps>", "")
      .replace("#include <lights_fragment_end>", `{
          mat3 toSt = mat3(sStation) * transpose(mat3(viewMatrix));
          vec3 sn = normalize(toSt * normal), sv = normalize(sEye - vStP), c, d, glint;
          airLight(vStBox, vStP, c, d);
          float rough = material.roughness, nv = clamp(dot(sn, sv), 0.0, 1.0);
          vec2 g = glossShare(rough, nv);
          reflectedLight.indirectDiffuse += c * max(1.0 + dot(d, sn), 0.0) * material.diffuseContribution;
          vec3 torch = torchLight(vStP, sn, sv, rough, glint);
          reflectedLight.directDiffuse += torch * material.diffuseContribution;
          reflectedLight.indirectSpecular += mirrorLight(vStP, reflect(-sv, sn), rough) * (material.specularColorBlended * g.x + g.y);
          reflectedLight.directSpecular += glint * material.specularColorBlended;
        }`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}-station`;
  m.needsUpdate = true;
  return m;
}
