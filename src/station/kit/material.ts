import { ShaderMaterial, Vector3, type DataTexture, type IUniform, type Texture } from "three";
import { HAND_GLSL, handShadow } from "../hands/body";
import { SIZE } from "./detail";
import MATERIALS from "./materials.json";
import { type Look, STATION_LIGHT_GLSL, stationUniforms } from "./light";

/** Turns a point or direction with the control it is part of: see module.ts, `Nodes`. */
export const NODE_GLSL = /* glsl */ `
uniform highp sampler2D mNodes;
vec3 nodeMove(int k, vec3 p, float w) { vec4 q = vec4(p, w); return vec3(dot(texelFetch(mNodes, ivec2(0, k), 0), q), dot(texelFetch(mNodes, ivec2(1, k), 0), q), dot(texelFetch(mNodes, ivec2(2, k), 0), q)); }
float nodeOpen(int k) { return texelFetch(mNodes, ivec2(3, k), 0).x; }
`;

/**
 * The one material every module is drawn with. A vertex names its row in materials.json; the pattern, the relief, dirt and
 * worn edges are worked out per pixel, the light comes from the module's lightmap (how much) and the air grid (which way it
 * leans), shine from the nearest mirror. No scene lights.
 *
 * It fills the screen, several times over at every sliver, so it comes in three programs by distance: CLOSE 2 with all, 1 (from
 * NEAR) without finger marks and scratches, 0 (from 5 m) without any pattern. What a program leaves out has faded to nothing
 * where the next takes over, so a group can change programs unseen.
 */
/** Finger marks, scratches and worn edges are seen to here (m). */
const NEAR = 1.6;

const VERT = /* glsl */ `
${STATION_LIGHT_GLSL}
uniform highp sampler3D sAirX;
uniform int mBox;
uniform vec4 mOther;
attribute vec4 aPos;
attribute vec4 aLook; // normal (octahedron), row in materials.json, seed
attribute vec2 aUv;
attribute vec2 aLm;
uniform vec3 mLo;
uniform float mStep;
varying vec3 vP;
varying vec3 vN;
varying vec4 vUL; // the part's own metres, place on the lightmap
flat varying float vM; // row in materials.json
flat varying vec3 vK; // seed, how open what hides it is (-1: hidden by nothing), a control's own part
varying vec4 vAir; // the lamps' light in the air here: which way it leans, how much
varying float vOther; // all other light on this face
${NODE_GLSL}
void main() {
  vec3 p = aPos.xyz * mStep + mLo, n = vec3((aLook.xy - 127.0) / 127.0, 0.0);
  n.z = 1.0 - abs(n.x) - abs(n.y);
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  int node = int(aPos.w + 0.5); bool behind = node > 32767;
  if (behind) node -= 32768;
  vK = vec3(aLook.w / 255.0, -1.0, 0.0);
  if (node > 0) {
    if (behind) vK.y = nodeOpen(node);
    else { p = nodeMove(node, p, 1.0); n = nodeMove(node, n, 0.0); vK.z = nodeOpen(node); }
  }
  vM = aLook.z;
  vP = p; vN = normalize(n); vUL = vec4(aUv * 0.00025, aLm / 16.0);
  // The air is only read here, not per pixel: how bright a face is, is the lightmap's to say.
  vec3 q = airCoord(mBox, p + vN * 0.05);
  vAir = textureLod(sAirLamps, q, 0.0); vOther = 0.0;
  if (mOther.w > 0.0) { vec4 o = textureLod(sAirX, q, 0.0); vOther = o.w * max(1.0 + dot(o.xyz, vN), 0.06); }
  gl_Position = projectionMatrix * (modelViewMatrix * vec4(p, 1.0));
}`;

/** Needs the varyings above and what `sharedUniforms` lists. */
const FRAG = /* glsl */ `
precision highp sampler2DArray;
${STATION_LIGHT_GLSL}
${HAND_GLSL}
uniform sampler2DArray mDetail;
uniform sampler2D mLight;
uniform float mLmSize;
uniform float mLmScale;
uniform vec4 mLamps;
uniform vec4 mOther;
uniform samplerCube mMirror;
uniform vec3 mMirrorAt;
uniform vec3 mRoomLo;
uniform vec3 mRoomHi;
uniform float mMirrorGain;
uniform vec3 mLevels; // lamps, emergency, day
uniform float mCapture;
varying vec3 vP;
varying vec3 vN;
varying vec4 vUL;
flat varying float vM;
flat varying vec3 vK;
varying vec4 vAir;
varying float vOther;
uniform vec4 mTable[${Object.keys(MATERIALS).length * 4}];
uniform mat4 modelViewMatrix;

void main() {
  int row = int(vM + 0.5) * 4;
  vec4 vM0 = mTable[row], vM1 = mTable[row + 1], vM2 = mTable[row + 2]; vec3 vGlow = mTable[row + 3].rgb;
  vec3 n0 = normalize(vN), v = sEye - vP, n = n0, px = dFdx(vP), py = dFdy(vP); float dist = length(v); v /= dist;
  float seed = vK.x, metal = vM1.x, rough = vM0.w, grime = vM2.z;
  vec4 det = vec4(0.5), smu = vec4(0.5), scr = vec4(0.5); float patchy = 0.4;

#if CLOSE > 0
  // Which size of the patterns to read: that of a tile of 1 m, from how much surface a pixel covers. Midway between the sharp
  // and the blurred way of reading a slanted texture; anisotropic reads were a third of a frame.
  float level = 0.5 * log2(max(length(cross(px, py)), 1e-14)) + ${Math.log2(SIZE).toFixed(1)}, own = level - log2(vM1.z);
  bool cloth = vM1.y > 4.5 && vM1.y < 5.5; // cloth has creases instead of finger marks
  // Every pattern has a size at which there is nothing left of it (detail.ts): it fades out before, and is not read beyond.
  float ends = mTable[row + 3].w, seen = (1.0 - smoothstep(3.5, 5.0, dist)) * (1.0 - smoothstep(ends - 1.0, ends, own)), close = 1.0 - smoothstep(0.72, 1.0, dist / (cloth ? 5.0 : NEAR));
  vec2 ux = dFdx(vUL.xy), uy = dFdy(vUL.xy);
  // One tile of pattern a copy of the part away from the next copy.
  if (seen > 0.0) det = mix(det, textureLod(mDetail, vec3(vUL.xy / vM1.z + vec2(seed * 7.13, seed * 3.71), vM1.y), own), seen);
  // Dirt and scratches do not care what they are on: laid over by where things are.
#if CLOSE > 1
  if (close > 0.0) {
#else
  if (cloth && close > 0.0) {
#endif
    vec3 an = abs(n0); vec2 wp = an.x > an.y && an.x > an.z ? vP.zy : an.y > an.z ? vP.xz : vP.xy;
    smu = mix(smu, textureLod(mDetail, vec3(wp / 0.42 + seed * 5.3, cloth ? 10.0 : 14.0), level + 1.25), close);
    // Where hands go: patches some 30 cm across. Too soft for a picture to be read for them.
    vec2 w = wp * 9.0 + seed * 41.0; w += 1.3 * sin(w.yx * 0.63 + 1.7);
    patchy = mix(patchy, smoothstep(0.1, 0.9, sin(w.x) * sin(w.y) + 0.35 * sin(w.x * 2.3 + w.y * 1.7)), close);
#if CLOSE > 1
    if (!cloth) scr = mix(scr, textureLod(mDetail, vec3((an.x > 0.6 ? wp.yx : wp) / 0.31 + seed * 9.1, 15.0), level + 1.69), close);
#endif
  }
  // Slope of the pattern in the surface's own directions, from how uv runs over the screen.
  if (seen > 0.0) {
    vec3 c1 = cross(py, n0), c2 = cross(n0, px), T = c1 * ux.x + c2 * uy.x, B = c1 * ux.y + c2 * uy.y;
    vec2 slope = (det.xy - 0.5) * 2.0 * vM1.w * (1.0 - 0.8 * smoothstep(0.7, 2.5, dist)) + (scr.xy - 0.5) * 0.45 * vM2.y + (cloth ? (smu.xy - 0.5) * 0.9 : vec2(0.0));
    n = normalize(n0 - (T * slope.x + B * slope.y) * inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)));
  }
  vec3 col = vM0.rgb * (1.0 + (det.z - 0.5) * 2.0 * vM2.x) * (0.965 + 0.07 * fract(seed * 11.7));
  rough = clamp(rough + (det.w - 0.5) * (metal > 0.3 ? 0.2 : 0.34) + (cloth ? 0.0 : (smu.w - 0.5) * 0.16 * grime) + (scr.w - 0.5) * 0.35 * grime, 0.04, 1.0);
#else
  vec3 col = vM0.rgb * (0.965 + 0.07 * fract(seed * 11.7));
#endif

  // The lightmap is the lamps' light on this face; the air's lean only turns it with the pattern's slope. occ is how hemmed in the
  // spot is, the same light over the air's with nothing in the way: for all other light, and for what is reflected.
  float s = texture(mLight, vec2(vUL.z, mLmSize - vUL.w) / mLmSize).r, lit = s * s * mLmScale, lean = max(1.0 + dot(vAir.xyz, n0), 0.12), air = max(vAir.w * lean, 0.004), occ = min(lit / air, 6.0);
  if (vK.z > 0.0) { occ = mix(occ, clamp(occ, 0.75, 1.15), vK.z); lit = air * occ; } // a door swung out into the room
  if (vK.y >= 0.0) { occ = max(occ, vK.y * 0.42); lit = max(lit, air * occ); }      // behind a door, as it opens
  vec3 E = mLamps.rgb * (lit * max(1.0 + dot(vAir.xyz, n), 0.06) / lean) + mOther.rgb * (vOther * occ);

#if CLOSE > 1
  // Worn edges: paint goes to primer or metal, anodising to bright aluminium. Dirt gathers where cloths don't reach.
  float curve = length(fwidth(vN)) / max(length(px) + length(py), 1e-6);
  float edge = curve < 120.0 ? 0.0 : smoothstep(120.0, 520.0, curve) * vM2.y * smoothstep(0.42, 0.62, smu.z * 0.6 + det.w * 0.25 + scr.z * 0.3 + 0.16 * fract(seed * 5.0)) * (1.0 - smoothstep(0.6 * NEAR, NEAR, dist));
  vec3 bare = metal > 0.3 ? vec3(0.62, 0.63, 0.64) : mix(vec3(0.42, 0.43, 0.42), col * 1.25, 0.35);
  float hair = clamp((scr.z - 0.56) * 2.6, 0.0, 1.0) * vM2.y;
  col = mix(col, bare, clamp(edge * 0.8 + hair * 0.2, 0.0, 1.0));
  metal = mix(metal, metal > 0.3 ? 1.0 : metal, edge);
#endif
  // Crews wipe everything down once a week: most of it is clean, with a dull patch here and there where hands go.
  float dirt = grime * (patchy * clamp(0.10 + (smu.z - 0.5) * 0.5, 0.0, 0.3) + 0.012);
  col *= mix(vec3(1.0), vec3(0.62, 0.56, 0.46), dirt);
  rough = mix(rough, max(rough, 0.6), dirt);

  // Tiny bevels seen from afar are a blur of directions: rougher, not sparkling.
  vec3 nx = dFdx(vN), ny = dFdy(vN); float var = min(0.35 * (dot(nx, nx) + dot(ny, ny)), 0.3);
  float r2 = rough * rough; rough = sqrt(sqrt(min(r2 * r2 + var, 1.0)));

  vec3 f0 = mix(vec3(0.03), col, metal), diff = col * (1.0 - metal), glint, torch = torchLight(vP, n, v, rough, glint);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  vec3 light = (E + torch) * diff + glint * f0;
  if (mCapture > 0.5) light += E * f0;
  else {
    vec2 g = glossShare(rough, nv);
    // What blocks the view of the room is itself a lit, mostly white thing close by. Cloth and paper see all of the room at once: the light on them.
    vec3 room = E * 0.4; float sharp = 1.0 - smoothstep(0.7, 0.8, rough);
    if (sharp > 0.0) {
      room = mix(room, mirrorIn(mMirror, mMirrorAt, mRoomLo, mRoomHi, vP, reflect(-v, n), rough) * mMirrorGain, min(occ, 1.0));
    }
    light += mix(E, room, sharp) * (f0 * g.x + g.y);
  }
  // Its own light: lamp covers look brighter in mirrors than the picture could bear straight on.
  float on = vM2.w < 0.5 ? mLevels.x : vM2.w < 1.5 ? mLevels.y : 1.0;
  light += vGlow * on * (mCapture > 0.5 && vM2.w < 1.5 ? 9.0 : 1.0) * (vM2.w < 0.5 ? 0.86 + 0.14 * nv : 1.0);
  if (mCapture < 0.5) light *= hOccAll.w > 0.0 ? handShade((modelViewMatrix * vec4(vP, 1.0)).xyz) : 1.0;
  gl_FragColor = vec4(light, 1.0);
}`;

/** How far away a group has to be for the plainer programs: see above. */
export const closeness = (d: number) => (d < NEAR ? 2 : d < 5 ? 1 : 0);

/** One stretch of a module (everything is shared with the others but the mirror), one material per program: index = `closeness`. */
export function moduleMaterials(shared: Record<string, IUniform>, mirror: { texture: Texture; at: Vector3 }) {
  const uniforms = { ...stationUniforms, ...handShadow, ...shared, mMirror: { value: mirror.texture }, mMirrorAt: { value: mirror.at }, mMirrorGain: { value: 0 } };
  return [0, 1, 2].map((k) => {
    const m = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, defines: { CLOSE: k, NEAR: NEAR.toFixed(1) } });
    m.uniforms = uniforms;
    return m;
  });
}

export function sharedUniforms(o: { table: Float32Array; detail: Texture; light: Texture; size: number; scale: number; box: number; look: Look; nodes: DataTexture; lo: Vector3; step: number; room: [Vector3, Vector3] }) {
  return {
    mTable: { value: o.table }, mDetail: { value: o.detail }, mLight: { value: o.light }, mLmSize: { value: o.size }, mLmScale: { value: o.scale }, mBox: { value: o.box }, mNodes: { value: o.nodes }, mLo: { value: o.lo }, mStep: { value: o.step },
    mLamps: { value: o.look.lamps }, mOther: { value: o.look.other }, mLevels: { value: new Vector3(1, 0, 1) }, mCapture: { value: 0 }, mRoomLo: { value: o.room[0] }, mRoomHi: { value: o.room[1] },
  };
}
export type Shared = ReturnType<typeof sharedUniforms>;
