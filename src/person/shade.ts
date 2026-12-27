import {
  CanvasTexture,
  Color,
  Data3DTexture,
  DataTexture,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix3,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  ShaderChunk,
  SRGBColorSpace,
  Vector2,
  Vector3,
  DataUtils,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { withHangarLight } from "../earth/airport/indoor";
import { withEarthLight } from "../earth/light";
import { BONE_INDEX, HEAD_AT } from "./rig";
import { faceAtlas, FACE_GLSL } from "./faceAtlas";
import { SHADOW_GLSL } from "./shadow";

/**
 * Skin, eyes, hair and cloth. All are three.js standard materials with their
 * diffuse term replaced, so they take the Earth's sun and sky through
 * `withEarthLight`, or a scene's own lamps, unchanged.
 */
export type Uniforms = Record<string, { value: unknown }>;

// ------------------------------------------------------------------ textures made here
const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Tiling 48³ noise: R smooth (6 cells), G smooth (16 cells), B pores (12 cells: distance to the nearest), A a random number per pore. */
function makeNoise() {
  const N = 48, d = new Uint8Array(N * N * N * 4), grid = (n: number, seed: number) => Float32Array.from({ length: n * n * n }, (_, i) => hash(i, seed, 7));
  const a = grid(6, 1), b = grid(16, 2), P = 12, pt = Array.from({ length: P * P * P }, (_, i) => [hash(i, 3, 1), hash(i, 3, 2), hash(i, 3, 3), hash(i, 3, 4)]);
  const val = (g: Float32Array, n: number, x: number, y: number, z: number) => {
    const f = (v: number) => { const q = (v / N) * n, i = Math.floor(q), t = q - i; return [i % n, (i + 1) % n, t * t * (3 - 2 * t)]; };
    const [x0, x1, u] = f(x), [y0, y1, v] = f(y), [z0, z1, w] = f(z), at = (i: number, j: number, k: number) => g[i + n * (j + n * k)], l = (p: number, q: number, t: number) => p + (q - p) * t;
    return l(l(l(at(x0, y0, z0), at(x1, y0, z0), u), l(at(x0, y1, z0), at(x1, y1, z0), u), v), l(l(at(x0, y0, z1), at(x1, y0, z1), u), l(at(x0, y1, z1), at(x1, y1, z1), u), v), w);
  };
  let o = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    d[o++] = val(a, 6, x, y, z) * 255;
    d[o++] = val(b, 16, x, y, z) * 255;
    const qx = (x / N) * P, qy = (y / N) * P, qz = (z / N) * P, cx = Math.floor(qx), cy = Math.floor(qy), cz = Math.floor(qz);
    let best = 9, id = 0;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = pt[((cx + i + P) % P) + P * (((cy + j + P) % P) + P * ((cz + k + P) % P))], dx = cx + i + p[0] - qx, dy = cy + j + p[1] - qy, dz = cz + k + p[2] - qz, e = dx * dx + dy * dy + dz * dz;
      if (e < best) (best = e), (id = p[3]);
    }
    d[o++] = Math.min(1, Math.sqrt(best)) * 255;
    d[o++] = id * 255;
  }
  const t = new Data3DTexture(d, N, N, N);
  t.format = RGBAFormat;
  t.wrapS = t.wrapT = t.wrapR = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
/**
 * Light round a bend of skin (Penner's pre-integrated scattering): x = N·L, y = curvature (0..1/6 per mm).
 * d'Eon's six gaussians, integrated round a ring; what bleeds past the terminator is red.
 */
function makeScatter() {
  const W = 64, H = 16, d = new Uint16Array(W * H * 4), G: [number, number[]][] = [[0.0064, [0.233, 0.455, 0.649]], [0.0484, [0.1, 0.336, 0.344]], [0.187, [0.118, 0.198, 0]], [0.567, [0.113, 0.007, 0.007]], [1.99, [0.358, 0.004, 0]], [7.41, [0.078, 0, 0]]];
  for (let j = 0; j < H; j++) {
    const r = 1 / Math.max(0.004, (j / (H - 1)) / 6);
    for (let i = 0; i < W; i++) {
      const th = Math.acos((i / (W - 1)) * 2 - 1), s = [0, 0, 0], w = [0, 0, 0];
      for (let k = -48; k <= 48; k++) {
        const x = (k / 48) * Math.PI * Math.min(1, 9 / r), dist = 2 * r * Math.sin(x / 2), l = Math.max(0, Math.cos(th + x));
        for (let c = 0; c < 3; c++) {
          let q = 0;
          for (const [v, a] of G) q += (a[c] * Math.exp((-dist * dist) / (2 * v))) / (2 * Math.PI * v);
          s[c] += q * l; w[c] += q;
        }
      }
      for (let c = 0; c < 3; c++) d[(j * W + i) * 4 + c] = DataUtils.toHalfFloat(s[c] / w[c]);
      d[(j * W + i) * 4 + 3] = DataUtils.toHalfFloat(1);
    }
  }
  const t = new DataTexture(d, W, H, RGBAFormat, HalfFloatType);
  t.magFilter = t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
/** Four locks side by side: strands of different length and weight, root at the bottom. */
function makeLocks() {
  const W = 256, H = 128, d = new Uint8Array(W * H * 2);
  let seed = 3;
  const STRANDS = 9;
  const R = () => hash(seed++, 5, 9);
  for (let c = 0; c < 4; c++) for (let n = 0; n < STRANDS; n++) {
    const x0 = (c + 0.1 + 0.8 * ((n + R()) / STRANDS)) * 64, bend = (R() - 0.5) * 9, tip = 0.55 + 0.45 * R(), w = 1.6 + 1.9 * R(), tone = 90 + 165 * R(), start = 0.16 * R() ** 2;
    for (let y = 0; y < H; y++) {
      const v = y / H, half = w * Math.min(1, (v - start) * 9 + 0.3) * (1 - Math.max(0, (v - tip * 0.35) / (tip * 0.65 + 1e-3)));
      if (v < start) continue;
      if (v > tip) break;
      const x = x0 + bend * v * v;
      for (let k = Math.floor(x - half - 1); k <= x + half + 1; k++) {
        if (k < c * 64 + 1 || k > c * 64 + 62) continue;
        const a = Math.max(0, Math.min(1, half + 0.5 - Math.abs(k - x))) * 255, i = (y * W + k) * 2;
        if (a > d[i + 1]) (d[i + 1] = a), (d[i] = tone);
      }
    }
  }
  const t = new DataTexture(d, W, H, RGFormat);
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
/** The patches: embroidery drawn on a canvas. Invented insignia. */
function makePatches(name: string) {
  const S = 1024, c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!, font = (px: number, w = 700) => (g.font = `${w} ${px}px "PP Frama", "Helvetica Neue", Arial, sans-serif`);
  const ring = (x: number, y: number, r: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const arcText = (s: string, x: number, y: number, r: number, from: number, step: number, out = 1) => { [...s].forEach((ch, i) => { const a = from + i * step; g.save(); g.translate(x + Math.cos(a) * r, y + Math.sin(a) * r); g.rotate(a + (out * Math.PI) / 2); g.fillText(ch, 0, 0); g.restore(); }); };
  g.textAlign = "center";
  g.textBaseline = "middle";
  // Mission: a broken Moon with a light in the crack, a ship climbing past it.
  ring(256, 256, 256, "#c8762a"); ring(256, 256, 240, "#101a33"); ring(256, 256, 168, "#d9cdb4"); ring(256, 256, 160, "#16254a");
  g.save(); g.beginPath(); g.arc(256, 256, 160, 0, 7); g.clip();
  g.fillStyle = "#e9e4d6"; for (const [x, y, r] of [[150, 170, 3], [330, 140, 4], [370, 230, 3], [190, 350, 3], [300, 370, 4], [140, 270, 2.5]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  ring(246, 262, 84, "#cfcbc0"); ring(222, 240, 16, "#b3afa4"); ring(262, 300, 11, "#b3afa4"); ring(276, 238, 9, "#b3afa4");
  g.strokeStyle = "#ef7a22"; g.lineWidth = 11; g.lineJoin = "round"; g.beginPath(); g.moveTo(206, 190); g.lineTo(238, 236); g.lineTo(222, 268); g.lineTo(262, 304); g.lineTo(256, 346); g.stroke();
  g.strokeStyle = "#5ea6e6"; g.lineWidth = 9; g.beginPath(); g.moveTo(110, 366); g.quadraticCurveTo(270, 330, 360, 168); g.stroke();
  g.fillStyle = "#f3efe4"; g.beginPath(); g.moveTo(378, 132); g.lineTo(374, 188); g.lineTo(356, 174); g.lineTo(334, 178); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = "#f3efe4"; font(50); arcText("LAZARUS", 256, 256, 204, -Math.PI / 2 - 0.66, 0.22); font(34); arcText("EARTH · MOON", 256, 256, 204, Math.PI / 2 + 0.72, -0.131, -1);
  // The ship's badge.
  ring(768, 256, 256, "#1b1d22"); ring(768, 256, 238, "#c8762a"); ring(768, 256, 222, "#20304f");
  g.fillStyle = "#f3efe4"; g.beginPath(); g.moveTo(768, 92); g.lineTo(812, 250); g.lineTo(886, 330); g.lineTo(800, 312); g.lineTo(768, 352); g.lineTo(736, 312); g.lineTo(650, 330); g.lineTo(724, 250); g.closePath(); g.fill();
  g.fillStyle = "#20304f"; g.fillRect(764, 150, 8, 130); font(58); g.fillStyle = "#f0a35a"; g.fillText("LZ·01", 768, 404);
  // Name tape: wings over the name.
  g.fillStyle = "#15171b"; g.fillRect(0, 512, 1024, 307); g.strokeStyle = "#c9a45c"; g.lineWidth = 12; g.strokeRect(14, 526, 996, 279);
  g.fillStyle = "#d8b56a"; for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(512 + s * 34, 588 + i * 9); g.quadraticCurveTo(512 + s * (170 - i * 14), 560 + i * 12, 512 + s * (250 - i * 32), 572 + i * 14); g.quadraticCurveTo(512 + s * (150 - i * 12), 590 + i * 11, 512 + s * 34, 598 + i * 9); g.fill(); }
  ring(512, 606, 30, "#d8b56a"); ring(512, 606, 17, "#15171b");
  g.fillStyle = "#eadfc4"; font(98); g.fillText(name, 512, 702); font(40, 600); g.fillText("PILOT  ·  LAZARUS", 512, 772);
  // Flag for the shoulder: Earth over the grey.
  g.fillStyle = "#e8e4da"; g.fillRect(0, 819, 348, 205); g.fillStyle = "#1c3c74"; g.fillRect(10, 829, 328, 185); g.fillStyle = "#8c8d8e"; g.fillRect(10, 952, 328, 62); ring(174, 936, 52, "#3f86c9"); g.fillStyle = "#e9eef0"; g.fillRect(134, 918, 62, 9); g.fillRect(150, 940, 56, 8); g.fillStyle = "#4f8f55"; g.fillRect(146, 928, 30, 12); g.fillStyle = "#8c8d8e"; g.fillRect(10, 962, 328, 52);
  const t = new CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let shared: { noise: Data3DTexture; scatter: DataTexture; locks: DataTexture } | null = null;
export const sharedTextures = () => (shared ??= { noise: makeNoise(), scatter: makeScatter(), locks: makeLocks() });

// ------------------------------------------------------------------ common patches
const must = (s: string, a: string, b: string) => {
  if (!s.includes(a)) throw new Error(`person: three.js shader changed: ${a.slice(0, 60)}`);
  return s.replace(a, b);
};
const PHYS = ShaderChunk.lights_physical_pars_fragment;
/** The stock direct light with its cosine, and what the diffuse and specular parts each get, open to change. */
const relit = (cosine: string, spec: string, diffuse: string) => {
  let s = must(PHYS, "vec3 irradiance = dotNL * directLight.color;", `vec3 irradiance = dotNL * directLight.color; ${cosine}`);
  s = must(s, "reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;", spec);
  return must(s, "reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );", diffuse);
};
interface Parts { uniforms: Uniforms; vPars?: string; vNormal?: string; vBegin?: string; /** Once skinned. */ vPlace?: string; vEnd?: string; fPars?: string; fColor?: string; fRough?: string; fMetal?: string; fNormal?: string; light?: string; fEnd?: string; ao?: string }
/**
 * Join our parts into a standard material, then the Earth's light round it. Positions go to the screen through
 * the model-view matrix (worked out in doubles), not through world space: 10 km from the origin a float steps by 1 mm.
 */
function join<T extends Material>(mat: T, key: string, earth: boolean, p: Parts): T {
  mat.onBeforeCompile = (sh: WebGLProgramParametersWithUniforms) => {
    Object.assign(sh.uniforms, p.uniforms);
    let v = must(sh.vertexShader, "#include <common>", `#include <common>\nvarying vec3 vRootP;\nvarying vec3 vRootN;\n${p.vPars ?? ""}`);
    if (p.vNormal) v = must(v, "#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${p.vNormal}`);
    if (p.vBegin) v = must(v, "#include <begin_vertex>", `#include <begin_vertex>\n${p.vBegin}`);
    v = must(v, "#include <project_vertex>", `${p.vPlace ?? ""}\nvRootP = transformed;\n#include <project_vertex>`);
    v = v.replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\nvRootN = objectNormal;");
    if (p.vEnd) v = v.replace(/}\s*$/, `${p.vEnd}\n}`);
    sh.vertexShader = v;
    let f = must(sh.fragmentShader, "#include <common>", `#include <common>\n${SHADOW_GLSL}\n${p.fPars ?? ""}`);
    if (p.fColor) f = must(f, "#include <color_fragment>", p.fColor);
    if (p.fRough) f = must(f, "#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${p.fRough}`);
    if (p.fMetal) f = must(f, "#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${p.fMetal}`);
    if (p.fNormal) f = must(f, "#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${p.fNormal}`);
    if (p.light) f = must(f, "#include <lights_physical_pars_fragment>", p.light);
    if (p.ao) f = must(f, "#include <aomap_fragment>", p.ao);
    if (p.fEnd) f = must(f, "#include <opaque_fragment>", `${p.fEnd}\n#include <opaque_fragment>`);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `person-${key}`;
  if (!earth) return mat;
  withHangarLight(withEarthLight(mat)); // the same outdoors, the hangar's lamps and windows inside it
  const inner = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    inner.call(mat, sh, r);
    sh.vertexShader = must(sh.vertexShader, "vec4 mvPosition = viewMatrix * vec4(eBend(eWp.xyz), 1.0);", "vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);\n{ vec2 eD = eWp.xz - cameraPosition.xz; mvPosition.xyz -= viewMatrix[1].xyz * dot(eD, eD) * eCurve; }");
  };
  return mat;
}
/** Bumps from a height (in metres) known at every pixel (Mikkelsen's surface gradient). */
const BUMP = /* glsl */ `
vec3 pBump(vec3 n, vec3 vp, float h) {
  vec3 dx = dFdx(vp), dy = dFdy(vp), r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g + 1e-12 * n);
}
`;

// ------------------------------------------------------------------ skin
const FACE_MOTION = /* glsl */ `
uniform vec3 uExpression;
vec3 expressionOffset(vec3 p) {
  if (p.y < 1.52 || p.z > -.037) return vec3(0.);
  vec2 q = vec2(abs(p.x), p.y - ${HEAD_AT.y});
  vec2 brow = (q - vec2(.029,.021)) / vec2(.026,.012);
  vec2 corner = (q - vec2(.026,-.071)) / vec2(.017,.015);
  float lift = uExpression.x * exp(-dot(brow,brow)) * (1. + sign(p.x)*.16);
  float smile = uExpression.y * exp(-dot(corner,corner));
  float breath = uExpression.z * (1.-smoothstep(.003,.019,q.x))
                 * smoothstep(.072,.084,-q.y) * (1.-smoothstep(.10,.14,-q.y));
  return vec3(sign(p.x)*.002*smile, .003*lift + .004*smile - .0015*breath, .001*smile + .0012*breath);
}
`;
export interface Look { skin: Color; blood: number; hair: Color; stubble: number; freckles: number; iris: Color }
export function skinMaterial(earth: boolean, u: Uniforms, look: Look) {
  const t = sharedTextures(), uniforms: Uniforms = { ...u, ...faceAtlas(), pNoise: { value: t.noise }, pScatter: { value: t.scatter }, uSkin: { value: look.skin }, uHair: { value: look.hair }, uTone: { value: new Vector3(look.blood, look.stubble, look.freckles) } };
  const m = new MeshStandardMaterial({ roughness: 0.5 });
  return join(m, `skin${earth ? "e" : ""}`, earth, {
    uniforms,
    vPars: FACE_MOTION + "attribute vec4 aA;\nattribute vec4 aB;\nattribute float aO;\nvarying vec4 vA;\nvarying vec4 vB;\nvarying float vO;\nvarying vec3 vRest;",
    vBegin: "vA = aA; vB = aB; vO = aO; vRest = position; transformed += expressionOffset(position);",
    fPars: /* glsl */ `
      uniform highp sampler3D pNoise;
      ${FACE_GLSL}
      uniform sampler2D pScatter;
      uniform vec3 uSkin; uniform vec3 uHair; uniform vec3 uTone;
      varying vec4 vA; varying vec4 vB; varying float vO; varying vec3 vRest;
      const float HEAD_MM = ${(HEAD_AT.y * 1000).toFixed(1)}, HEAD_Z = ${(HEAD_AT.z * 1000).toFixed(1)};
      float pCurve, pThin, pOcc, pPx, pPore, pLine;
      vec3 pSoft;
      ${BUMP}`,
    // vA uses head channels for lips, beard and scalp, and hand channels
    // for the nail's free edge, creases and palm. Redness is shared.
    fColor: /* glsl */ `
      vec3 mm = vRest * 1000.0;
      pPx = max(length(dFdx(mm)), length(dFdy(mm)));           // millimetres to a pixel
      float isHead = step(1200.0, mm.y) * step(abs(mm.x), 130.0);
      vec4 n1 = texture(pNoise, mm / 95.0), n2 = texture(pNoise, mm / 23.0 + 0.31), n3 = texture(pNoise, mm / 8.6);
      vec4 kA = clamp(vA, 0.0, 1.0), kB = clamp(vB, 0.0, 1.0);
      float lip = kA.x * isHead, beard = kA.y * isHead, scalp = kA.z * isHead;
      float red = kA.w, lid = kB.x, nail = (1.0 - isHead) * kB.w, pink = isHead * kB.w * 2.0;
      float nailEdge = (1.0 - isHead) * min(nail, kA.x), handCrease = (1.0 - isHead) * kA.y;
      float palm = (1.0 - isHead) * kA.z * (1.0 - nail);
      vec3 c = uSkin;
      // On the head, from the pupils' level: height, and distance from the middle (mm).
      float hy = mm.y - HEAD_MM, hx = abs(mm.x), nose = isHead * smoothstep(17.0, 7.0, hx) * smoothstep(-54.0, -44.0, hy) * smoothstep(8.0, -8.0, hy) * step(mm.z, HEAD_Z);
      float brow = isHead * smoothstep(24.0, 40.0, hy) * (1.0 - scalp);
      // Blotches, big and small; blood where skin is thin over it; a yellower forehead; duller, bluer lids.
      c *= 1.0 + 0.20 * (n1.r - 0.5) + 0.14 * (n2.r - 0.5) + 0.08 * (n2.g - 0.5);
      c *= mix(vec3(1.0), vec3(1.03, 1.01, 0.90), brow * 0.7);
      float blood = clamp(red * uTone.x * (0.55 + 0.9 * n1.g) + nose * 0.10, 0.0, 1.0) + 0.16 * (n2.g - 0.5) + 0.12 * (n1.g - 0.5);
      c = mix(c, uSkin * vec3(1.04, 0.57, 0.50), clamp(blood * 0.56, 0.0, 1.0));
      c = mix(c, uSkin * vec3(0.68, 0.57, 0.62), lid * 0.55);
      // Pores: darker mouths, widest on the nose and beside it.
      pPore = smoothstep(0.55, 0.08, n3.b) * (0.45 + 0.55 * n3.a) * (1.0 - lip) * (1.0 - nail) * (1.0 - scalp) * (0.55 + 0.75 * nose + 0.45 * red);
      c *= 1.0 - 0.15 * pPore * (1.0 - smoothstep(0.15, 0.6, pPx));
      // Lines he has earned: three across the forehead, a fan at the eyes' corners.
      pLine = 0.0;
      if (isHead > 0.5 && mm.z < HEAD_Z) {
        for (int k = 0; k < 3; k++) {
          float fk = float(k), d = (hy - 35.0 - 8.5 * fk - 1.7 * sin(mm.x * 0.05 + fk * 2.1) - 5.0 * (n1.r - 0.5)) / 0.75;
          pLine += exp(-d * d) * smoothstep(0.30, 0.62, texture(pNoise, vec3(mm.x / 90.0, fk * 0.31, 0.2)).g);
        }
        pLine *= smoothstep(46.0, 24.0, hx);
        vec2 q = vec2(hx - 45.5, hy + 0.5);
        float r = length(q), an = atan(q.y, q.x);
        pLine += pow(0.5 + 0.5 * cos(an * 8.5 + 4.0 * (n1.g - 0.5) + 0.6), 10.0) * smoothstep(3.0, 7.0, r) * smoothstep(19.0, 9.0, r) * smoothstep(1.15, 0.6, abs(an)) * 0.8;
      }
      c *= 1.0 - 0.10 * pLine;
      // Freckles and a mole or two.
      vec4 fr = texture(pNoise, mm / 41.0 + 0.13);
      c = mix(c, uSkin * vec3(0.62, 0.47, 0.38), uTone.z * smoothstep(0.42, 0.2, fr.b) * step(0.72, fr.a) * (0.3 + red) * isHead);
      vec4 mole = texture(pNoise, mm / 176.0 + vec3(0.37, 0.11, 0.62));
      c = mix(c, uSkin * vec3(0.52, 0.38, 0.32), smoothstep(0.24, 0.1, mole.b) * step(0.93, mole.a) * isHead * (1.0 - scalp));
      // Shaved this morning: cut hairs under the skin make it grey-blue, with an edge of its own; from close by, each one a dark
      // stroke 0.13 mm wide, laid out in the plane the skin mostly faces.
      beard = smoothstep(0.08, 0.95, beard + 0.30 * (n2.g - 0.5) * beard + 0.25 * (n1.r - 0.5) * beard);
      float near = 1.0 - smoothstep(0.16, 0.5, pPx), stroke = 0.0;
      if (beard > 0.01 && near > 0.0) {
        vec3 an = abs(vRootN); vec2 p0 = an.z > max(an.x, an.y) ? mm.xy : an.x > an.y ? mm.zy : mm.xz;
        // Two sparse layers, turned against each other, so no rows show.
        for (int k = 0; k < 2; k++) {
          vec2 p2 = (k == 0 ? mat2(0.88, 0.47, -0.47, 0.88) : mat2(0.55, -0.835, 0.835, 0.55)) * p0 / 0.92 + float(k) * 7.3, ce = floor(p2);
          vec3 rn = fract(sin(vec3(dot(ce, vec2(127.1, 311.7)), dot(ce, vec2(269.5, 183.3)), dot(ce, vec2(419.2, 371.9)))) * 43758.5453);
          vec2 q = (fract(p2) - 0.16 - 0.68 * rn.xy) * 0.92;
          q = (k == 0 ? mat2(0.88, -0.47, 0.47, 0.88) : mat2(0.55, 0.835, -0.835, 0.55)) * q;
          q.x += q.y * (rn.z - 0.5); q.y -= clamp(q.y, -0.10 * rn.z, 0.05);
          stroke = max(stroke, clamp((0.05 + 0.03 * rn.z - length(q)) / max(pPx, 0.02) + 0.5, 0.0, 1.0) * step(rn.z, 0.25 + 0.75 * beard) * min(1.0, 0.13 / max(pPx, 0.02)));
        }
      }
      c = mix(c, uSkin * vec3(0.52, 0.62, 0.74), beard * uTone.y * 0.55);
      c = mix(c, uHair * 1.2 + 0.01, clamp(mix(0.17, 1.25 * stroke, near) * beard * min(1.0, uTone.y * 1.5), 0.0, 0.85));
      // Under the hair: scalp in the hair's shade.
      c = mix(c, mix(uSkin * 0.30, uHair, 0.72), scalp * 0.90);
      // Lips: the red comes in over two millimetres and never evenly; fuller below, darker and wetter inside.
      lip = smoothstep(0.08, 0.92, lip + 0.30 * (n2.g - 0.5) * (1.0 - abs(2.0 * lip - 1.0)));
      float crease = texture(pNoise, vec3(mm.x / 15.0, mm.y / 130.0, mm.z / 60.0)).g;
      vec3 lipC = uSkin * vec3(0.80, 0.525, 0.515) * (0.88 + 0.34 * (n2.g - 0.5) + 0.22 * crease);
      c = mix(c, lipC, lip * 0.82);
      c = mix(c, uSkin * vec3(0.98, 0.77, 0.74), pink);
      c = mix(c, uSkin * vec3(1.19, 1.23, 1.27), palm * .32);
      c *= 1.0 - handCrease * (.13 + .07 * red) * (1.0 - smoothstep(.65, 2.7, pPx));
      vec3 nailBed = uSkin * vec3(1.19, .94, .95) + .028;
      c = mix(c, nailBed, .72 * nail);
      c = mix(c, uSkin * vec3(1.22, 1.27, 1.29) + .17, .84 * nailEdge);
      // Register the portrait by the brow, nose and lip crease. The eyelid
      // rim belongs to the mesh. Leave its moving edge clear of the portrait.
      if (uFacesReady > .5 && isHead > .5 && mm.z < HEAD_Z-14. && pPx < 6.) {
        float uvY = .282 - hy * mix(.00637,.00668,smoothstep(-72.,-38.,hy));
        vec2 uv = vec2(.505 - mm.x * .00659, uvY);
        float face = smoothstep(14.,55.,HEAD_Z-mm.z) * (1.-smoothstep(52.,74.,hx))
                   * smoothstep(-114.,-91.,hy) * (1.-smoothstep(36.,59.,hy));
        float eye = 1.-smoothstep(.76,1.18,length(vec2((hx-31.5)/20.,(hy+1.)/9.8)));
        float mouth = 1.-smoothstep(.62,1.16,length(vec2(mm.x/34.,(hy+72.)/15.)));
        vec3 photo = portrait(1.,uv);
        // Retain the stubble and pores through the projected colour.
        vec3 pigment = photo * (.95 + .17*(n2.r-.5) - .18*stroke);
        float weight = face*(1.-eye)*(1.-scalp)*(1.-smoothstep(2.,6.,pPx));
        c = mix(c,pigment,weight*mix(.74,.87,mouth));
        float edge = 1.-smoothstep(.32,1.22 + .50*pPx,abs(hy+72.4+.95*cos(mm.x*.33)));
        c *= 1.-mouth*edge*.44;
        float socket = 1.-smoothstep(.51,1.32,length(vec2((hx-31.5)/21.,(hy-2.)/15.)));
        float lash = 1.-smoothstep(.32,1.66+.29*pPx,abs(hy-5.+.019*(hx-32.)*(hx-32.)));
        c *= mix(vec3(1.),vec3(.72,.58,.51),socket*.83);
        c *= 1.-.56*lash*eye;
        float beardZone = smoothstep(48.,81.,-hy)*smoothstep(16.,40.,hx)*(1.-smoothstep(103.,133.,-hy));
        c *= 1.-beardZone*(.14+.28*stroke);
      }
      diffuseColor.rgb = c;
      // MSAA samples a triangle's edge from outside it: interpolated values may overshoot, and pow() of a negative is NaN.
      pOcc = clamp(vO, 0.0, 1.0); pOcc = mix(pOcc, 0.30 + 0.70 * pOcc, lip); pThin = clamp(vB.y, 0.0, 1.0); pCurve = clamp(vB.z, 0.0, 1.0);`,
    fRough: /* glsl */ `
      // Oilier down the middle of the face, most of all on nose and forehead; drier cheeks and hands; damp lids and lips. Broken up, or it is wax.
      float tz = isHead * smoothstep(46.0, 8.0, hx) * smoothstep(-90.0, -20.0, hy);
      roughnessFactor = mix(0.62, 0.49, max(tz * 0.7, max(nose, brow * smoothstep(50.0, 20.0, hx) * 0.9))) + 0.16 * (n2.r - 0.5) + 0.10 * (n1.g - 0.5) + 0.12 * pPore + 0.04 * (1.0 - isHead);
      roughnessFactor = mix(roughnessFactor, 0.36, lip * 0.75);
      roughnessFactor = mix(roughnessFactor, 0.34, lid * 0.35 + pink * 0.8);
      roughnessFactor = mix(roughnessFactor, .37 + .14 * (n2.r - .5), nail);
      roughnessFactor += .045 * palm + .025 * handCrease;
      roughnessFactor = mix(roughnessFactor, 0.8, max(scalp, beard * 0.25));`,
    fNormal: /* glsl */ `
      pSoft = normal;
      {
        // Each scale of relief lasts until it is finer than two pixels: pores (0.7 mm), the net of furrows (1.4 mm), lumps under the skin (6 mm).
        float bare = (1.0 - nail) * (1.0 - scalp), f1 = 1.0 - smoothstep(0.12, 0.45, pPx), f2 = 1.0 - smoothstep(0.3, 0.9, pPx), f3 = 1.0 - smoothstep(1.2, 4.0, pPx);
        float h = f1 * bare * (-0.105 * pPore + 0.06 * (texture(pNoise, mm / 5.1).g - 0.5));
        h += f2 * bare * (0.17 * (n2.g - 0.5) * (1.0 - 0.5 * lip) - 0.15 * pLine);
        h += f3 * bare * 0.24 * (n1.g - 0.5) * (1.0 - lip);
        h -= f2 * .19 * handCrease;
        h += f1 * nail * .025 * (n3.g - .5);
        // Skin round the eyes is creased along the lids.
        h += f2 * lid * 0.12 * (texture(pNoise, vec3(mm.x / 60.0, mm.y / 11.0, mm.z / 60.0)).g - 0.5);
        h -= f2 * lip * 0.13 * smoothstep(0.55, 0.2, crease);
        h += beard * 0.03 * stroke;
        normal = pBump(normal, -vViewPosition, h * 0.001);
      }`,
    light: relit(
      "",
      `float pS = pLit(vRootP, normalize(vRootN), 0.0022);
       // Two lobes: the skin's own and the oil on it (Weyrich: 0.45 / 0.27 on a face).
       PhysicalMaterial oil = material; oil.roughness = material.roughness * 0.62;
       vec3 spec2 = BRDF_GGX(directLight.direction, geometryViewDir, geometryNormal, oil);
       // The shine takes the softer edge as well: a sliver of light one texel wide comes out as a dotted line.
       float pW = pLit(vRootP, normalize(vRootN), 0.0045);
       reflectedLight.directSpecular += irradiance * mix(specularBRDF, spec2, 0.16) * min(pS, pW) * mix(0.55, 1.0, pOcc);`,
      `// Scattered: the cosine is blurred round the form, red the furthest; so are the edges of shadows.
       vec3 pD = texture2D(pScatter, vec2(dot(pSoft, directLight.direction) * 0.5 * 0.984 + 0.5, clamp(pCurve * 0.9375 + 0.03125, 0.03, 0.97))).rgb;
       vec3 pE = mix(vec3(pS), vec3(mix(pW, sqrt(pW), 0.12), mix(pW, pS, 0.25), mix(pW, pS, 0.5)), 0.7);
       vec3 pIr = directLight.color * pD * pE;
       // Through ears, nostrils and fingertips.
       float back = saturate(dot(-pSoft, directLight.direction) * 0.75 + 0.25) * pThin * pThin;
       pIr += directLight.color * vec3(0.85, 0.16, 0.05) * back * 0.55;
       reflectedLight.directDiffuse += pIr * diffuseBRDF * (1.0 - F);`,
    ),
    ao: /* glsl */ `
      // Occlusion on skin stays warm: light bounces about in there.
      vec3 aoC = pow(vec3(pOcc), vec3(0.72, 1.0, 1.12));
      reflectedLight.indirectDiffuse *= aoC;
      reflectedLight.indirectSpecular *= pOcc * mix(0.35, 1.0, pOcc);`,
  });
}

// ------------------------------------------------------------------ clothes, boots, everything sewn on
const SUIT_V = {
  vPars: "attribute vec3 aD;\nattribute vec3 aN1;\nattribute vec4 aFlex;\nuniform vec4 uFlexL;\nuniform vec4 uFlexR;\nfloat pFlex() { float w = 0.03 + 0.09 * aFlex.w; return dot(aFlex, mix(uFlexL, uFlexR, smoothstep(-w, w, position.x))); }",
  vNormal: "objectNormal = normalize(mix(objectNormal, aN1, clamp(pFlex(), 0.0, 1.0)));",
  vBegin: "transformed += aD * pFlex();",
};
export function suitMaterial(earth: boolean, u: Uniforms, cloth: Color, name: string) {
  const uniforms: Uniforms = { ...u, pNoise: { value: sharedTextures().noise }, uCloth: { value: cloth }, uPatches: { value: makePatches(name) } };
  const m = new MeshStandardMaterial({ roughness: 0.85, side: DoubleSide });
  return join(m, `suit${earth ? "e" : ""}`, earth, {
    uniforms,
    vPars: `${SUIT_V.vPars}\nuniform float uBare;\nattribute vec4 aCol;\nattribute vec4 aPar;\nattribute vec2 aUv;\nvarying vec4 vCol;\nvarying vec4 vPar;\nvarying vec2 vTex;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nvarying float vBend;`,
    vNormal: SUIT_V.vNormal,
    vBegin: `${SUIT_V.vBegin}
      vCol = vec4(aCol.rgb * aCol.rgb, aCol.a); vPar = aPar; vTex = aUv; vRest = position; vRestN = normal; vBend = pFlex();`,
    // Bare arms (Person.setArms): below the shoulder every point goes to one on the upper arm's axis, where it covers no pixel. All by the same bone: by their own, a bent elbow
    // would pull that one point apart into ribbons. No `discard`: it would cost the whole suit its early depth test.
    vPlace: `if (uBare > 0.0) {
        float sx = sign(position.x); vec3 q0 = vec3(sx * 0.185, 1.445, 0.012), dir = vec3(sx * 0.581, -0.814, 0.0), q = position - q0;
        float down = dot(q, dir); // (9 cm round the axis at the armpit, where the chest is near; 12 below it, for the widest fold.)
        if (down > uBare && length(q - dir * down) < (down > 0.25 ? 0.12 : 0.09)) transformed = (getBoneMatrix(sx < 0.0 ? ${BONE_INDEX.armTopL}.0 : ${BONE_INDEX.armTopR}.0) * vec4(q0 + dir * uBare, 1.0)).xyz;
      }`,
    fPars: /* glsl */ `
      uniform highp sampler3D pNoise;
      uniform vec3 uCloth; uniform sampler2D uPatches;
      varying vec4 vCol; varying vec4 vPar; varying vec2 vTex; varying vec3 vRest; varying vec3 vRestN; varying float vBend;
      float pOcc, pWeave, pH;
      ${BUMP}
      // Twill: diagonal ribs of 0.7 mm, threads across them.
      float twill(vec2 p) { float r = p.x + p.y; return 0.5 + 0.5 * sin(r * 8.976) * (0.75 + 0.25 * sin((p.x - p.y) * 11.0)); }`,
    fColor: /* glsl */ `
      vec3 mm = vRest * 1000.0;
      float px = max(length(dFdx(mm)), length(dFdy(mm)));
      vec4 n1 = texture(pNoise, mm / 240.0), n2 = texture(pNoise, mm / 37.0);
      pWeave = clamp(vPar.z, 0.0, 1.0); pOcc = clamp(vCol.a, 0.0, 1.0);
      vec3 c = max(vCol.rgb, 0.0);
      float cloth = smoothstep(0.6, 0.7, pWeave);
      // Worn cloth: faded where it stands proud and rubs, darker in the folds, a little uneven everywhere.
      vec3 dye = uCloth * (1.0 + 0.22 * (n1.r - 0.5) + 0.10 * (n2.r - 0.5));
      dye = mix(dye, dye * 1.28 + 0.006, smoothstep(0.72, 0.98, pOcc) * 0.35);
      c *= mix(vec3(1.0), dye, cloth);
      vec3 an = abs(vRestN); vec2 tp = an.z > max(an.x, an.y) ? mm.xy : an.x > an.y ? mm.zy : mm.xz;
      // (A rib is half a millimetre across. Under some five pixels each it beats with them, and in a low sun as stripes of light and dark.)
      float fw = 1.0 - smoothstep(0.05, 0.13, px), tw = twill(tp);
      c *= 1.0 - pWeave * fw * 0.32 * (1.0 - tw);
      pH = pWeave * fw * tw * 0.09;
      // The deep drape is in the mesh. Smaller compression creases show
      // up at elbows and knees as the cloth bends, then fade at distance.
      float compression = smoothstep(.19, .78, vBend) * cloth * (1.0 - smoothstep(1.5, 7.0, px));
      float grain = sin((mm.y - .60 * abs(mm.x) + .25 * mm.z) * .29 + n2.r * 2.6);
      float fold = pow(.5 + .5 * grain, 5.0) * compression;
      c *= 1.0 + compression * .065 - fold * .21;
      pH -= fold * .43;
      if (vPar.w > 0.5) {
        vec4 e = texture2D(uPatches, vTex);
        // Embroidery: satin stitch, slightly shiny, running across the shapes.
        float st = 0.5 + 0.5 * sin(dot(vTex, vec2(760.0, 240.0)) * 2.0);
        float sf = 1.0 - smoothstep(0.15, 0.6, px);
        c = e.rgb * mix(1.0, 0.72 + 0.4 * st, sf);
        pH = sf * st * 0.16; pWeave = 0.3;
      }
      // Leather is never one colour.
      float lea = (1.0 - smoothstep(0.02, 0.1, pWeave)) * step(vPar.y, 0.5);
      c *= 1.0 + lea * (0.7 * (n2.r - 0.5) + 0.5 * (n1.g - 0.5));
      pH += lea * 0.10 * (texture(pNoise, mm / 14.0).g - 0.5) * (1.0 - smoothstep(0.2, 0.8, px));
      diffuseColor.rgb = c;`,
    fRough: "roughnessFactor = vPar.x + 0.12 * (n2.g - 0.5);",
    fMetal: "metalnessFactor = vPar.y;",
    fNormal: "pH += pWeave * 0.16 * (texture(pNoise, mm / 26.0).g - 0.5) * (1.0 - smoothstep(0.8, 3.0, px));\nnormal = pBump(normal, -vViewPosition, pH * 0.001);",
    light: relit(
      "",
      "float pS = pLit(vRootP, normalize(vRootN) * (gl_FrontFacing ? 1.0 : -1.0), 0.0025);\nirradiance *= pS;\nreflectedLight.directSpecular += irradiance * specularBRDF * mix(0.4, 1.0, pOcc);",
      `reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );
       // The nap catches light at grazing angles.
       float nap = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 3.0) * smoothstep(0.3, 0.7, pWeave);
       reflectedLight.directDiffuse += directLight.color * pS * saturate(dotNL * 0.7 + 0.3) * nap * (material.diffuseContribution * 0.35 + 0.012);`,
    ),
    ao: "reflectedLight.indirectDiffuse *= pOcc;\nreflectedLight.indirectSpecular *= pOcc * mix(0.3, 1.0, pOcc);\nif (!gl_FrontFacing) { reflectedLight.indirectDiffuse *= 0.35; reflectedLight.directDiffuse *= 0.5; }",
  });
}

// ------------------------------------------------------------------ hair
const HAIR_V = {
  vPars: FACE_MOTION + "attribute vec4 aH;\nuniform vec3 uHairFlex;\nvarying vec4 vH;",
  vBegin: `vH = aH;
    if (aH.w > .4 && aH.w < .7) transformed += expressionOffset(position);
    // Stagger the roots along the temples so bundles overlap instead of
    // cutting a straight edge into the forehead.
    float hairline = (1.-smoothstep(-.068,-.024,position.z))*smoothstep(1.719,1.76,position.y);
    transformed.y += hairline*(1.-step(.12,aH.w))*(aH.z-.44)*.0058*(1.-aH.x);
    float tip = aH.x * aH.x * (1.0 - step(.12, aH.w)) * smoothstep(1.71, 1.79, position.y);
    transformed += uHairFlex * tip * (.69 + .48 * aH.z);`,
};
export function hairMaterial(earth: boolean, u: Uniforms, look: Look) {
  const uniforms: Uniforms = { ...u, pLocks: { value: sharedTextures().locks }, uHair: { value: look.hair } };
  const m = new MeshStandardMaterial({ roughness: 0.6, side: DoubleSide, alphaTest: 0.42 });
  m.alphaToCoverage = true;
  return join(m, `hair${earth ? "e" : ""}`, earth, {
    uniforms,
    // aH: along (0 root..1 tip), across (0..1), random, kind (0 lock, 0.25 clipped hair, 0.5 brow, 1 lash). aT: the strand's direction.
    vPars: `${HAIR_V.vPars}\nattribute vec3 aT;\nvarying vec3 vTan;`,
    vBegin: HAIR_V.vBegin,
    vEnd: "{ vec3 t = aT;\n#ifdef USE_SKINNING\n t = (skinMatrix * vec4(t, 0.0)).xyz;\n#endif\n vTan = normalMatrix * t; }",
    fPars: "uniform sampler2D pLocks;\nuniform vec3 uHair;\nvarying vec4 vH;\nvarying vec3 vTan;\nvec3 pT; float pDeep, pLock;",
    fColor: /* glsl */ `
      pLock = step(vH.w, 0.45);
      float tone = 0.6, a = 1.0;
      if (vH.w < 0.12) {
        vec2 uv = vec2((floor(vH.z * 3.999) + 0.03 + 0.94 * vH.y) * 0.25, vH.x);
        vec2 s = texture2D(pLocks, uv).rg;
        // Small on screen, a lock's gaps average out: keep its cover instead of letting it thin away.
        float lod = max(0.0, log2(max(length(dFdx(uv * vec2(256.0, 128.0))), length(dFdy(uv * vec2(256.0, 128.0))))));
        a = s.g * (1.0 + 0.55 * lod); tone = s.r;
      }
      diffuseColor.a = min(a, 1.0);
      pDeep = pLock > 0.5 ? smoothstep(-0.1, 0.62, vH.x) : 1.0;
      float rnd = fract(vH.z * 17.0);
      float along = clamp(vH.x, 0.0, 1.0);
      vec3 c = uHair * (0.58 + 0.84 * tone) * (0.86 + 0.28 * rnd) * mix(0.77, 1.36, along);
      // A few sun-bleached strands.
      c = mix(c, c * vec3(1.7, 1.5, 1.3), step(0.9, rnd) * pLock);
      if (vH.w > 0.75) c *= 0.29;
      else if (vH.w > 0.4) c *= 1.25;
      diffuseColor.rgb = c;
      pT = normalize(vTan);`,
    fRough: "",
    light: relit(
      "",
      `float pS = pLit(vRootP, normalize(vRootN), 0.004);
       vec3 h = normalize(directLight.direction + geometryViewDir);
       // Marschner's two highlights the cheap way (Scheuermann): a white one shifted to the root, a coloured one to the tip.
       float j = (fract(vH.z * 31.0) - 0.5) * 0.16;
       vec3 t1 = normalize(pT + geometryNormal * (j - 0.10)), t2 = normalize(pT + geometryNormal * (j + 0.14));
       float d1 = dot(t1, h), d2 = dot(t2, h), k1 = pow(sqrt(max(0.0, 1.0 - d1 * d1)), 110.0), k2 = pow(sqrt(max(0.0, 1.0 - d2 * d2)), 22.0);
       float facing = smoothstep(-0.25, 0.35, dot(geometryNormal, directLight.direction));
       vec3 lit = directLight.color * pS * facing * mix(0.25, 1.0, pDeep) * mix(0.25, 1.0, pLock);
       reflectedLight.directSpecular += lit * (0.030 * k1 + material.diffuseColor * 0.42 * k2);
       // Light passing through the edge of the hair from behind.
       float rim = pow(saturate(dot(-geometryViewDir, directLight.direction)), 4.0) * pS;
       reflectedLight.directSpecular += directLight.color * material.diffuseColor * rim * 1.3 * pLock * pDeep;`,
      `float tl = dot(pT, directLight.direction), around = sqrt(max(0.0, 1.0 - tl * tl));
       reflectedLight.directDiffuse += directLight.color * pS * diffuseBRDF * mix(0.3, 1.0, pDeep) * around * saturate(dot(geometryNormal, directLight.direction) * 0.65 + 0.35);`,
    ),
    ao: "// Light gets about between hairs: more comes back than one bounce off a dark strand.\nreflectedLight.indirectDiffuse *= mix(0.8, 2.2, pDeep);\nreflectedLight.indirectSpecular *= mix(0.08, 0.5, pDeep) * pLock;",
  });
}

// ------------------------------------------------------------------ eyes
export function eyeMaterial(earth: boolean, u: Uniforms, look: Look, lids: [number, number][], fissure: { x0: number; x1: number }, side: number) {
  const uniforms: Uniforms = { ...u, pNoise: { value: sharedTextures().noise }, uIris: { value: look.iris }, uEye: { value: new Matrix3() }, uSide: { value: side }, uBlink: { value: 0 }, uLids: { value: lids.map(([a, b]) => new Vector2(a, b)) }, uSkin: { value: look.skin } };
  const m = new MeshStandardMaterial({ roughness: 0.06 });
  join(m, `eye${earth ? "e" : ""}`, earth, {
    uniforms,
    vPars: "uniform float uSide;\nvarying vec3 vE;\nvarying vec3 vEN;\nvarying vec3 vEV;",
    vBegin: `vE = (position - vec3(uSide * 0.0315, ${HEAD_AT.y}, ${(HEAD_AT.z - 0.0726).toFixed(4)})) * 1000.0; vEN = normal;`,
    vEnd: "vEV = transpose(mat3(skinMatrix)) * (transpose(mat3(modelViewMatrix)) * -mvPosition.xyz);",
    fPars: /* glsl */ `
      uniform highp sampler3D pNoise;
      uniform vec3 uIris; uniform mat3 uEye; uniform float uSide; uniform float uBlink; uniform vec2 uLids[${lids.length}]; uniform vec3 uSkin;
      varying vec3 vE; varying vec3 vEN; varying vec3 vEV;
      float pOcc, pIris;`,
    fColor: /* glsl */ `
      vec3 N = normalize(vEN), V = normalize(vEV);
      // Lids, in the head's frame (mm): how far under each edge this point is.
      vec3 hp = uEye * vE;
      float X = 31.5 + hp.x * uSide, tl = clamp((X - ${fissure.x0.toFixed(2)}) / ${(fissure.x1 - fissure.x0).toFixed(2)}, 0.0, 1.0) * ${(lids.length - 1).toFixed(1)};
      int li = int(min(floor(tl), ${(lids.length - 2).toFixed(1)}));
      vec2 lid = mix(uLids[li], uLids[li + 1], tl - float(li));
      float up = mix(lid.x, lid.y, uBlink) - hp.y, lo = hp.y - lid.y;
      pOcc = smoothstep(-0.8, 4.6, up) * smoothstep(-0.8, 2.0, lo) * smoothstep(-0.5, 3.0, min(X - ${fissure.x0.toFixed(2)}, ${fissure.x1.toFixed(2)} - X));
      pOcc = 0.2 + 0.8 * pOcc;
      float r0 = length(vE.xy);
      vec3 sc = vec3(0.47, 0.434, 0.41);
      // White of the eye: never white; redder and yellower to the corners, a few threads of vein.
      float cor = smoothstep(5.5, 11.0, abs(vE.x));
      sc = mix(sc, vec3(0.55, 0.38, 0.32), cor * 0.6);
      float ve = abs(texture(pNoise, vec3(vE.x / 26.0, vE.y / 9.0, 0.3)).r - 0.5);
      sc = mix(sc, vec3(0.50, 0.17, 0.13), smoothstep(0.02, 0.0, ve) * smoothstep(6.0, 9.5, r0) * 0.3);
      vec3 c = sc;
      pIris = 0.0;
      if (r0 < 7.0 && vE.z < 0.0) {
        // Look through the cornea: bent at its surface, down to the iris 2.7 mm below.
        vec3 r = refract(-V, N, 1.0 / 1.336);
        vec3 q = vE + r * max(0.0, -10.6 - vE.z) / max(r.z, 0.35);
        float ri = length(q.xy), an = atan(q.y, q.x), edge = 6.01;
        float fib = texture(pNoise, vec3(an * 1.9, ri * 0.045, 0.2)).g * 0.6 + texture(pNoise, vec3(an * 5.1 + ri * 0.05, ri * 0.09, 0.7)).g * 0.4;
        float crypt = texture(pNoise, vec3(an * 0.8, ri * 0.13, 0.45)).r;
        vec3 ic = uIris * (0.35 + 1.5 * fib) * (0.75 + 0.6 * crypt);
        ic = mix(ic, uIris * vec3(1.9, 1.35, 0.75), smoothstep(3.3, 2.3, ri) * 0.55);          // the lighter collar round the pupil
        ic *= 1.0 - 0.78 * smoothstep(4.5, 5.75, ri);                                           // limbal ring
        float pupil = smoothstep(2.07, 2.40, ri + 0.12 * (fib - 0.5));
        ic *= pupil;
        pIris = 1.0 - smoothstep(edge - 0.35, edge + 0.55, ri);
        c = mix(sc * (0.65 + 0.35 * smoothstep(6.,7.2,r0)), ic, pIris);
      }
      diffuseColor.rgb = c;`,
    fRough: "roughnessFactor = mix(0.13, 0.045, pIris);",
    fNormal: /* glsl */ `
      // The line of tears on the lower lid: a tiny ramp that always finds some sky.
      { float wet = smoothstep(0.75, 0.1, lo) * step(0.0, lo + 0.4); normal = normalize(normal + normalMatrix0 * vec3(0.0, 1.1, 0.0) * wet); }`,
    light: relit(
      "",
      `float pS = pLit(vRootP, normalize(vRootN), 0.0012) * smoothstep(0.2, 0.62, pOcc);
       reflectedLight.directSpecular += min(irradiance * specularBRDF, vec3(14.0)) * pS;`,
      `// The iris is a bowl under a lens: light from one side gathers on the other.
       float bowl = saturate(0.55 + 0.45 * dot(geometryNormal, directLight.direction)) * 1.15;
       vec3 wrap = mix(vec3(saturate(dotNL * 0.8 + 0.2)) * vec3(1.0, 0.94, 0.9), vec3(bowl * smoothstep(0.0, 0.25, dotNL)), pIris);
       reflectedLight.directDiffuse += directLight.color * wrap * pS * diffuseBRDF * ( 1.0 - F );`,
    ),
    fEnd: /* glsl */ `
      // The reflected window is independent of iris pigmentation, even above
      // a black pupil. Use view space for the reflection, head space for lids.
      vec3 skyUp = (viewMatrix * vec4(0.,1.,0.,0.)).xyz;
      vec3 windowN = normalize(skyUp*.235 + vec3(-.18,0.,.96));
      float glint = 1.-smoothstep(.049,.135,length(normal-windowN));
      float streak = 1.-smoothstep(.0,.18,length((normal-windowN-vec3(.23,-.052,0.))*vec3(.67,3.,1.)));
      float film = (1.-smoothstep(.07,.42,abs(lo-.29)))*smoothstep(-.3,2.5,up);
      float lidShade = smoothstep(.0,3.8,up)*smoothstep(-.8,1.6,lo);
      float clear = smoothstep(.12,.74,pOcc);
      vec3 daylight = ${earth ? "eAmbient(normalize(vec3(0.,.86,.22))) * .31831" : "vec3(.38,.34,.31)"};
      vec3 fill = daylight * c * (.11+.59*lidShade) * vec3(1.,.965,.95);
      fill *= mix(.32,1.,smoothstep(-.6,2.3,up)) * (1.-.43*cor);
      vec3 lens = daylight * (glint * 2.8 + streak*.37 + film*.29 +
                  .084*smoothstep(-.28,.78,dot(normal,skyUp)));
      outgoingLight = max(outgoingLight * mix(.14,.74,pOcc),fill) + lens * (.23+.77*clear);`,
  });
  // The lid line's tilt needs the head's up in view space.
  const inner = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    inner.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace("normalMatrix0 * vec3(0.0, 1.1, 0.0)", "(viewMatrix * vec4(0.0, 1.1, 0.0, 0.0)).xyz");
  };
  return { material: m, uniforms };
}

// ------------------------------------------------------------------ into the shadow map
export function depthMaterial(kind: "skin" | "suit" | "hair", u: Uniforms) {
  const m = new MeshBasicMaterial({ side: DoubleSide, colorWrite: false });
  if (kind === "skin") {
    m.onBeforeCompile = sh => {
      sh.uniforms.uExpression = u.uExpression;
      sh.vertexShader = must(must(sh.vertexShader, "#include <common>", "#include <common>\n" + FACE_MOTION),
        "#include <begin_vertex>", "#include <begin_vertex>\ntransformed += expressionOffset(position);");
    };
    m.customProgramCacheKey = () => "person-depth-skin";
    return m;
  }
  if (kind === "hair") m.alphaTest = 0.5;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { pLocks: { value: sharedTextures().locks } });
    if (kind === "suit") {
      sh.vertexShader = must(must(sh.vertexShader, "#include <common>", `#include <common>\n${SUIT_V.vPars}`), "#include <begin_vertex>", `#include <begin_vertex>\n${SUIT_V.vBegin}`);
      return;
    }
    sh.vertexShader = must(must(sh.vertexShader, "#include <common>", `#include <common>\n${HAIR_V.vPars}`), "#include <begin_vertex>", `#include <begin_vertex>\n${HAIR_V.vBegin}`);
    sh.fragmentShader = must(must(sh.fragmentShader, "#include <common>", "#include <common>\nuniform sampler2D pLocks;\nvarying vec4 vH;"), "#include <map_fragment>", "diffuseColor.a = vH.w < 0.12 ? texture2D(pLocks, vec2((floor(vH.z * 3.999) + 0.03 + 0.94 * vH.y) * 0.25, vH.x)).g : 0.0;");
  };
  m.customProgramCacheKey = () => `person-depth-${kind}`;
  return m;
}
