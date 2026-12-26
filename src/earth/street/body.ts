import { faceAtlas, FACE_GLSL } from "../../person/faceAtlas";
import { ShaderMaterial } from "three";
import { CITY_FRAGMENT, CITY_VERTEX } from "../city/glsl";
import { earthUniforms } from "../light";
import { dubaiPortraits } from "../dubai/face";
import { residentBun, residentHair, residentSkull } from "../dubai/faceMesh";
import { DUBAI_FRAGMENT_GLSL, DUBAI_VERTEX_GLSL } from "../dubai/faceShader";
import { AIR_FRAGMENT, AIR_VERTEX, PAINT_GLSL, Shape, type V3 } from "./mesh";

/** Which bones move a vertex, and which clothes can hide it. */
const enum Bone {
  Torso = 0,
  LegL = 1,
  LegR = 2,
  ArmL = 3,
  ArmR = 4,
  Head = 5,
  Hair = 6,
  Skirt = 7,
  Pack = 8,
  Tote = 9,
  Long = 10,
  Hat = 11,
}
/** Whose colour it takes. */
const enum Slot {
  Top = 0,
  Legs = 1,
  Skin = 2,
  Shoes = 3,
  Hair = 4,
  Bag = 5,
  Hat = 6,
  Paper = 7,
  Bundle = 8,
  Stem = 9,
  Bloom = 10,
  Recorder = 11,
  Coffee = 12,
}

/** An oval slice of a limb: height, middle (x forwards, z right), radii. */
type Slice = readonly [y: number, cx: number, cz: number, rx: number, rz: number];

/** Chin, lips, nose, eyes, brow, forehead: rings of the head, and how far (m) the front of each comes out at the middle and 15°, 30°, 45°, 60° from it. */
const HEAD: readonly Slice[] = [
  [1.503, 0.036, 0, 0.03, 0.03], [1.515, 0.03, 0, 0.054, 0.044], [1.535, 0.022, 0, 0.073, 0.056], [1.552, 0.016, 0, 0.081, 0.062], [1.565, 0.013, 0, 0.085, 0.065], [1.585, 0.009, 0, 0.09, 0.069],
  [1.608, 0.006, 0, 0.094, 0.073], [1.632, 0.003, 0, 0.095, 0.074], [1.652, 0.002, 0, 0.097, 0.075], [1.68, -0.002, 0, 0.097, 0.075], [1.71, -0.006, 0, 0.089, 0.069], [1.735, -0.01, 0, 0.066, 0.053],
];
const FACE: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0], [0.005, 0.003, 0, 0, 0], [0.007, 0.004, -0.001, 0, 0], [-0.001, 0, 0, 0, 0], [0.006, 0.003, -0.001, 0, 0], [0.002, 0.001, 0, 0.001, 0.001],
  [0.003, 0, 0.001, 0.004, 0.003], [0.002, -0.005, -0.008, -0.003, 0], [0.003, 0.004, 0.003, 0.002, 0], [0.001, 0.001, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0],
];

/** Faces +x, right is +z, feet at 0, 1.76 m tall. Colour slots travel as whole numbers. */
export function body(level: 0 | 1 | 2, transport = false, operator = false, dubaiResident = false): Shape {
  const s = new Shape(), pick = (n: number) => (level === 0 ? n : level === 1 ? Math.max(4, Math.round(n * 0.5)) : 4);
  // Shape stores √colour in 8 bits: this comes out as the slot itself.
  const as = (b: Bone, c: Slot) => s.as(b, [(c / 255) ** 2, 0, 0]);
  const thin = <T,>(l: readonly T[], keep: readonly number[]) => (level === 0 ? l : keep.map((i) => l[i]));
  const loft = (slices: readonly Slice[], n: number, closeTop = false, closeFoot = false) => {
    const rings = slices.map(([y, cx, cz, rx, rz]) => Array.from({ length: n }, (_, i): V3 => {
      const a = (i / n) * Math.PI * 2;
      return [cx + Math.cos(a) * rx, y, cz - Math.sin(a) * rz];
    }));
    s.skin(rings);
    const cap = (r: V3[], up: number, y: number, cx: number, cz: number) => {
      const o = s.v([cx, y, cz], [0, up, 0]);
      for (const p of r) s.v(p, [0, up, 0]);
      for (let i = 0; i < n; i++) {
        if (up > 0) s.tri(o, o + 1 + i, o + 1 + ((i + 1) % n));
        else s.tri(o, o + 1 + ((i + 1) % n), o + 1 + i);
      }
    };
    const top = slices[slices.length - 1], foot = slices[0];
    if (closeTop) cap(rings[rings.length - 1], 1, top[0] + 0.005, top[1], top[2]);
    if (closeFoot) cap(rings[0], -1, foot[0], foot[1], foot[2]);
  };
  // Trunk: hips, waist, ribs, shoulders, the slope up to the neck.
  as(Bone.Torso, Slot.Top);
  loft(thin([[0.84, -0.005, 0, 0.1, 0.155], [0.93, -0.01, 0, 0.118, 0.172], [1.06, 0, 0, 0.105, 0.15], [1.2, 0.012, 0, 0.12, 0.168], [1.33, 0.008, 0, 0.118, 0.176], [1.4, -0.005, 0, 0.098, 0.166], [1.45, -0.015, 0, 0.075, 0.112], [1.48, -0.015, 0, 0.058, 0.066]], level === 1 ? [0, 2, 4, 6, 7] : [0, 4, 7]), pick(12), true);
  // Skirts of a coat; long ones reach the knee.
  as(Bone.Skirt, Slot.Top);
  loft(thin([[0.5, 0, 0, 0.16, 0.2], [0.68, 0, 0, 0.145, 0.192], [0.96, -0.005, 0, 0.122, 0.174]], [0, 2]), pick(12));
  for (const d of [-1, 1]) {
    as(d < 0 ? Bone.LegL : Bone.LegR, Slot.Legs);
    loft(thin([[0.07, -0.01, d * 0.092, 0.058, 0.052], [0.3, -0.018, d * 0.094, 0.066, 0.06], [0.48, 0.002, d * 0.095, 0.066, 0.062], [0.68, 0.004, d * 0.094, 0.082, 0.078], [0.9, 0, d * 0.085, 0.098, 0.088]], level === 1 ? [0, 2, 4] : [0, 4]), pick(8));
    as(d < 0 ? Bone.LegL : Bone.LegR, Slot.Shoes);
    if (level < 2) loft(thin([[0, 0.055, d * 0.097, 0.138, 0.043], [0.012, 0.055, d * 0.097, 0.147, 0.05], [0.026, 0.055, d * 0.097, 0.144, 0.049], [0.05, 0.046, d * 0.096, 0.128, 0.047], [0.072, 0.024, d * 0.094, 0.098, 0.045], [0.092, 0.002, d * 0.093, 0.07, 0.045], [0.13, -0.012, d * 0.092, 0.055, 0.046]], [0, 2, 4, 6]), pick(14), false, true);
    else s.box(-0.08, 0, d * 0.095 - 0.05, 0.19, 0.09, d * 0.095 + 0.05, "");
    if (level === 2) continue;
    as(d < 0 ? Bone.ArmL : Bone.ArmR, Slot.Top);
    loft(thin([[0.87, 0.012, d * 0.222, 0.038, 0.034], [1.0, 0.004, d * 0.219, 0.042, 0.038], [1.12, -0.006, d * 0.211, 0.043, 0.04], [1.28, -0.002, d * 0.196, 0.048, 0.042], [1.355, -0.002, d * 0.184, 0.05, 0.044], [1.4, -0.004, d * 0.167, 0.047, 0.043], [1.428, -0.008, d * 0.148, 0.036, 0.034], [1.443, -0.01, d * 0.13, 0.02, 0.018]], [0, 2, 4, 7]), pick(12), true);
    as(d < 0 ? Bone.ArmL : Bone.ArmR, Slot.Skin);
    loft(thin([[0.7, 0.03, d * 0.223, 0.022, 0.012], [0.745, 0.026, d * 0.223, 0.036, 0.017], [0.81, 0.016, d * 0.223, 0.038, 0.019], [0.88, 0.01, d * 0.222, 0.026, 0.023]], [0, 2, 3]), pick(6), false, true);
  }
  if (level < 2 && !dubaiResident) {
    // A folded call sheet or manifest tucked against the right palm while reading.
    as(Bone.ArmR, Slot.Paper);
    s.quad([.03, .61, .133], [.03, .80, .133], [.03, .80, .273], [.03, .61, .273]);
    s.quad([.032, .61, .273], [.032, .80, .273], [.032, .80, .133], [.032, .61, .133]);
    if (transport) {
      as(Bone.ArmR, Slot.Recorder);
      s.box(.005, .694, .219, .043, .825, .267, "");
      as(Bone.ArmR, Slot.Coffee);
      s.bar([.061, .776, .226], [.047, .651, .226], .032, .045, 8);
      s.bar([.047, .651, .226], [.045, .643, .226], .048, .046, 8);
    }
    // Delivery props move with the left hand and disappear with distance.
    as(Bone.ArmL, Slot.Bundle);
    s.box(-.018, .64, -.34, .050, .92, -.113, "");
    as(Bone.ArmL, Slot.Stem);
    s.bar([.015, .80, -.225], [.22, .68, -.245], .0035, .0025, 3);
    as(Bone.ArmL, Slot.Bloom);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 2 / 5, cy = .68, cz = -.245;
      s.quad([.212, cy, cz], [.224, cy + .025 * Math.cos(a - .58), cz + .025 * Math.sin(a - .58)],
        [.230, cy + .041 * Math.cos(a), cz + .041 * Math.sin(a)],
        [.224, cy + .025 * Math.cos(a + .58), cz + .025 * Math.sin(a + .58)]);
    }
  }
  // Neck, jaw, cheeks, brow, crown.
  as(Bone.Head, Slot.Skin);
  if (dubaiResident) residentSkull(s, level > 0);
  else {
    if (level < 2) loft([[1.42, -0.015, 0, 0.052, 0.054], [1.52, -0.008, 0, 0.05, 0.05]], pick(8));
    if (level > 0) loft(level === 1 ? [HEAD[0], HEAD[3], HEAD[7], HEAD[11]] : [HEAD[0], HEAD[5], HEAD[11]], pick(14), true, true);
    else {
      // The front of each ring is pushed in or out: sockets either side of the bridge, cheekbones, lips, chin.
      const n = 24;
      s.skin(HEAD.map(([y, cx, , rx, rz], j) => Array.from({ length: n }, (_, i): V3 => {
        const a = (i / n) * Math.PI * 2, off = Math.min(i, n - i), out = off < 5 ? FACE[j][off] : 0;
        return [cx + Math.cos(a) * rx + out, y, -Math.sin(a) * rz];
      })));
      loft([[1.735, -0.01, 0, 0.066, 0.053], [1.75, -0.01, 0, 0.04, 0.03]], n, true);

      // Nose and ears.
      const t = s.v([0.1, 1.646, 0], [0.95, 0.3, 0]), e = s.v([0.124, 1.6, 0], [1, 0, 0]), l = s.v([0.093, 1.594, -0.018], [0.45, -0.1, -0.88]), r = s.v([0.093, 1.594, 0.018], [0.45, -0.1, 0.88]), u = s.v([0.095, 1.589, 0], [0.4, -0.9, 0]);
      s.idx.push(t, l, e, t, e, r, l, u, e, u, r, e);
      for (const d of [-1, 1]) loft([[1.59, -0.005, d * 0.075, 0.012, 0.008], [1.62, -0.012, d * 0.081, 0.02, 0.009], [1.65, -0.012, d * 0.08, 0.016, 0.008]], 5, true, true);
    }
  }
  as(Bone.Hair, Slot.Hair);
  if (dubaiResident) {
    residentHair(s, level > 0);
    as(Bone.Long, Slot.Hair);
    residentBun(s, level > 0);
  } else loft(thin([[1.545, -0.036, 0, 0.066, 0.066], [1.6, -0.03, 0, 0.081, 0.08], [1.65, -0.02, 0, 0.093, 0.086], [1.69, -0.006, 0, 0.108, 0.087], [1.72, -0.004, 0, 0.107, 0.083], [1.75, -0.008, 0, 0.088, 0.07], [1.772, -0.014, 0, 0.055, 0.045]], level === 1 ? [0, 2, 3, 6] : [0, 3, 6]), pick(16), true);
  if (level < 2 && !dubaiResident) {
    as(Bone.Long, Slot.Hair);
    loft(thin([[1.33, -0.1, 0, 0.022, 0.07], [1.4, -0.096, 0, 0.034, 0.09], [1.48, -0.076, 0, 0.048, 0.096], [1.56, -0.045, 0, 0.066, 0.093], [1.66, -0.022, 0, 0.09, 0.09]], [0, 2, 4]), pick(14));
    as(Bone.Hat, Slot.Hat);
    loft(thin([[1.655, 0, 0, 0.107, 0.088], [1.69, 0, 0, 0.11, 0.09], [1.74, -0.008, 0, 0.09, 0.075], [1.785, -0.014, 0, 0.045, 0.04]], [0, 1, 3]), pick(10), true);
    if(operator) {
      as(Bone.Head, Slot.Hat);
      s.tube([[0,1.612,-.097],[-.012,1.705,-.093],[-.026,1.752,-.040],[-.026,1.752,.04],[-.012,1.705,.093],[0,1.612,.097]],.012,6);
      for(const side of [-1,1])s.bar([-.006,1.609,.080*side],[-.006,1.609,.108*side],.045,.040,10);
      s.tube([[.008,1.588,.102],[.070,1.562,.094],[.095,1.552,.052]],.006,5);
      s.bar([.084,1.552,.045],[.103,1.553,.047],.009,.009,6);
    }
    as(Bone.Pack, Slot.Bag);
    s.box(-0.27, 1.02, -0.14, -0.1, 1.42, 0.14, "X");
    if (level === 0) for (const d of [-1, 1]) s.box(-0.1, 1.38, d * 0.1 - 0.02, 0.1, 1.455, d * 0.1 + 0.02, "xXy").box(0.09, 1.1, d * 0.1 - 0.02, 0.135, 1.42, d * 0.1 + 0.02, "x");
    as(Bone.Tote, Slot.Bag);
    s.box(-0.15, 0.68, 0.2, 0.15, 0.98, 0.29, "");
    if (level === 0) s.box(-0.012, 0.98, 0.225, 0.012, 1.44, 0.24, "Y").box(-0.012, 1.4, 0.13, 0.012, 1.45, 0.235, "");
  }
  return s;
}

/** Per person: place and heading; stride phase, how much of a stride (0 stands), seed, 64 if carrying a delivery + role × 8 + hand pose. */
export const PERSON = { aPos: 4, aSet: 4 };
/** Legs reach this far apart: metres walked per full cycle (two steps) at full stride, for somebody 1.76 m tall. */
export const STRIDE = 1.42;

export function peopleMaterial(low: boolean, dubaiResident = false): ShaderMaterial {
  const defines: Record<string, string> = {};
  if (low) defines.LOW = "";
  if (dubaiResident) defines.DUBAI_RESIDENT = "";
  return new ShaderMaterial({
    uniforms: { ...earthUniforms, ...(dubaiResident ? dubaiPortraits() : faceAtlas()) },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, defines,
  });
}

const VERTEX = /* glsl */ `
${CITY_VERTEX}
${AIR_VERTEX}
${PAINT_GLSL}
${DUBAI_VERTEX_GLSL}
attribute vec4 aPos;
attribute vec4 aSet;
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec3 vCol;
flat varying float vFaceId;
flat varying vec2 vHow; // slot, seed
float hash(float s, float k) { return fract(sin(s * 127.1 + k * 311.7) * 43758.547); }
// Turn (x, y) round a joint: a > 0 swings what hangs from it forwards.
void turn(inout vec3 p, inout vec3 n, vec2 joint, float a) {
  float c = cos(a), s = sin(a);
  vec2 d = p.xy - joint;
  p.xy = joint + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
}
vec3 cloth(float r, float j) {
  // What New York wears in October: charcoal, navy, greys and denim, but camel, olive, rust, cream and bright shells too.
  // Dark cloth still throws back 4 to 6 % of the light; anything less is a hole, not a coat.
  vec3 c = r < 0.13 ? vec3(0.045, 0.045, 0.05) : r < 0.23 ? vec3(0.045, 0.062, 0.115) : r < 0.33 ? vec3(0.11, 0.115, 0.125) : r < 0.42 ? vec3(0.27, 0.27, 0.28) : r < 0.52 ? vec3(0.36, 0.235, 0.125) : r < 0.6 ? vec3(0.125, 0.135, 0.07)
    : r < 0.67 ? vec3(0.2, 0.035, 0.045) : r < 0.75 ? vec3(0.1, 0.18, 0.31) : r < 0.84 ? vec3(0.58, 0.55, 0.48) : r < 0.89 ? vec3(0.42, 0.16, 0.05) : r < 0.92 ? vec3(0.55, 0.07, 0.04) : r < 0.95 ? vec3(0.05, 0.25, 0.22) : r < 0.975 ? vec3(0.6, 0.4, 0.07) : vec3(0.38, 0.26, 0.42);
  return mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, 0.85) * (0.8 + 0.45 * j);
}
void main() {
  vec3 p = position, n = normal.xyz;
  float bone = aPaint.a, slot = floor(aPaint.r + 0.5), seed = aSet.z, ph = aSet.x, go = aSet.y, role = mod(floor(aSet.w / 8.0), 8.0), hands = mod(aSet.w, 8.0);
#ifdef TRANSPORT_CREW
  float seatId = floor((seed - .124) / .132 + .5);
  bool onErrand = aSet.w == -1. || aSet.w == -2.;
  bool inConversation = aSet.w <= -2.;
  bool hasPaper = seatId == 0. || seatId == 1. || seatId == 4.;
  hands = inConversation ? 5. : onErrand && seatId != 2. ? 1. : 0.;
  role = 0.;
#endif
  bool carrying = aSet.w >= 64.0;
  float woman = role == 0.0 ? step(0.5, hash(seed, 1.0)) : (role == 2.0 || role == 3.0 || role == 4.0 ? 1.0 : 0.0), coat = hash(seed, 2.0), stout = hash(seed, 3.0), tall = (woman > 0.5 ? 0.94 : 1.0) * (0.95 + 0.1 * hash(seed, 4.0));
#ifdef TRANSPORT_CREW
  woman = seatId == 0. || seatId == 2. || seatId == 4. ? 1. : 0.;
  tall = (woman > .5 ? .94 : 1.) * (.95 + .10 * hash(seed, 4.));
#endif
#ifdef DUBAI_RESIDENT
  int residentId = int(aExpression.x);
  woman = residentId == 0 || residentId == 3 || residentId == 5 || residentId == 6 ? 1.0 : 0.0;
  tall = uDubaiSkin[residentId].w;
  vExpression = vec4(aExpression.yzw, aLook.w);
  vGaze = clamp(aLook.x * 2.6, -1.0, 1.0);
#endif
  float longCoat = coat < 0.34 ? 1.0 : coat < 0.68 ? 0.42 : 0.0, bag = hash(seed, 5.0);
  // The florist keeps a tote; the courier carries a delivery pack. Len wears a flat cap.
  if (role > 0.0) {
    bag = role == 5.0 ? .12 : role == 3.0 ? .42 : .8;
    if (role == 2.0 || role == 3.0) longCoat = .55;
  }
  bool cap = role == 1.0 || (role == 0.0 && hash(seed, 7.0) <= .16);
  bool gone = bone == 8.0 && bag > 0.22 || bone == 9.0 && (bag < 0.22 || bag > 0.5) || bone == 10.0 && (woman < 0.5 || hash(seed, 6.0) > 0.62) || bone == 11.0 && !cap || bone == 7.0 && longCoat == 0.0;
  if (slot == 7.0) gone = (role != 4.0 && role != 5.0) || hands != 1.0;
  if (slot == 8.0) gone = !carrying || role != 5.0;
  if (slot >= 9.0) gone = !carrying || role != 4.0;
#ifdef DUBAI_RESIDENT
  cap = false;
  longCoat = residentId == 0 || residentId == 6 ? .59 : residentId == 5 ? .46 : 0.0;
  gone = bone == 10.0 && residentId != 0 && residentId != 5 || bone == 7.0 && longCoat == 0.0;
#endif
  // Build: shoulders, hips, belly.
  float wide = 0.92 + 0.26 * stout * stout;
  if (bone < 0.5 || bone == 7.0) {
    p.z *= wide * mix(1.0, mix(1.06, 0.92, smoothstep(0.95, 1.35, p.y)), woman);
    p.x *= mix(1.0, wide * 1.06, smoothstep(1.4, 1.1, p.y));
  } else if (bone < 2.5) {
    p.z *= mix(1.0, wide, 0.7);
    // Some trousers are cut wide.
    if (slot == 1.0) { float loose = 1.0 + 0.45 * step(0.6, hash(seed, 8.0)) * smoothstep(0.75, 0.2, p.y); p.x *= loose; p.z = sign(p.z) * (0.093 + (abs(p.z) - 0.093) * loose); }
  }
  else if (bone < 4.5) p.z += sign(p.z) * (wide * mix(1.0, 0.93, woman) - 1.0) * 0.18;
  if (bone == 7.0) { p.y = 0.96 - (0.96 - p.y) * (longCoat < 0.9 ? 0.5 : 1.0); p.xz *= mix(vec2(1.0), vec2(1.17, 1.08), smoothstep(0.96, 0.75, position.y)); }
  // Everybody's hair falls its own way.
#ifdef DUBAI_RESIDENT
  if (bone == 5.0 || bone == 6.0 || bone == 10.0) poseResidentHead(p, bone, residentId);
#else
  if (bone == 6.0 && cap) p = vec3((p.x + 0.01) * 0.9 - 0.01, min(p.y, 1.72), p.z * 0.9); // under a hat
  else if (bone == 6.0) p.xyz += vec3(p.x + 0.01, max(p.y - 1.66, 0.0) * 1.6, p.z) * (hash(seed, 9.0) - 0.25) * 0.14;
#endif
  float A = 0.43 * go, phL = ph, phR = ph + 3.14159;
  float hipL = A * sin(phL) + 0.04 * go, hipR = A * sin(phR) + 0.04 * go;
  float drop = 0.84 * (1.0 - cos(A * abs(sin(ph)) * 0.94));
  if (bone == 1.0 || bone == 2.0) {
    float q = bone < 1.5 ? phL : phR, hip = bone < 1.5 ? hipL : hipR;
    // The knee folds as the leg swings through, and gives a little when it lands.
    float knee = go * (0.1 + 1.0 * pow(max(cos(q + 0.45), 0.0), 2.0) + 0.16 * pow(max(sin(q - 0.5), 0.0), 3.0));
    float foot = go * (0.35 * pow(max(-sin(q), 0.0), 2.0) - 0.22 * pow(max(sin(q), 0.0), 3.0));
    turn(p, n, vec2(-0.01, 0.09), -foot * smoothstep(0.14, 0.07, position.y));
    turn(p, n, vec2(0.0, 0.48), -knee * smoothstep(0.55, 0.41, position.y));
    turn(p, n, vec2(0.0, 0.9), hip * smoothstep(1.0, 0.8, position.y));
  } else if (bone == 7.0) {
    // The coat rides on whichever leg pushes it.
    float side = smoothstep(-0.1, 0.1, p.z), a = mix(hipL, hipR, side), front = sign(p.x) * a;
    turn(p, n, vec2(0.0, 0.9), a * (front > 0.0 ? 0.8 : 0.25) * smoothstep(0.92, 0.6, p.y));
  } else {
    // Transfer weight over the planted leg, shoulders counter-rotating above the pelvis.
    float torso = smoothstep(0.85, 1.38, p.y);
    p.z += go * (0.018 + 0.008 * hash(seed, 20.0)) * cos(ph) * torso;
    float lean = (0.037 + 0.024 * hash(seed, 21.0)) * go, twist = (0.078 + 0.042 * hash(seed, 22.0)) * go * sin(ph);
    if (bone == 3.0 || bone == 4.0) {
      float q = bone < 3.5 ? phR : phL, swing = go * (0.42 * sin(q) + 0.05), bend = 0.18 + go * (0.22 + 0.18 * sin(q));
      float phone = hands > 0.5 && hands < 1.5 && bone > 3.5 ? 1.0 : 0.0, pocket = hands == 2.0 ? 1.0 : 0.0;
      swing = mix(mix(swing, 0.35, phone), -0.12, pocket);
      bend = mix(mix(bend, 1.75, phone), 0.55, pocket);
      if (hands == 3.0) {
        swing = 0.31 + 0.13 * sin(eTime * 1.8 + bone);
        bend = 0.85 + 0.25 * sin(eTime * 1.8 + bone);
      }
      if (hands == 4.0) {
        // One hand steadies the work, the other reaches and draws back.
        float reach = .5 + .5 * sin(eTime * (role == 3.0 ? 1.6 : 1.15) + seed * 8.0);
        swing = bone == 3.0 ? .29 : .24 + .29 * reach;
        bend = bone == 3.0 ? 1.0 : 1.2 - .5 * reach;
      } else if (hands == 5.0 && bone == 4.0) {
        float beat = max(0.0, sin(eTime * 1.6 + seed * 9.0)) * (.5 + .5 * sin(eTime * .61));
#ifdef DUBAI_RESIDENT
        beat *= .48 + .52 * aExpression.y;
#endif
        swing = .08 + .23 * beat;
        bend = .48 + .61 * beat;
      }
      if (carrying && bone == 3.0) {
        swing = .24 + .04 * go * sin(q);
        bend = role == 5.0 ? 1.27 : .66;
      }
      if (hands < 2.5 && bone < 3.5 && bag >= 0.22 && bag < 0.3) bend = 1.3; // a cup of coffee
      turn(p, n, vec2(0.0, 1.13), bend * smoothstep(1.2, 1.06, position.y));
      if (phone > 0.5) p.z -= 0.13 * smoothstep(1.2, 0.8, position.y);
      turn(p, n, vec2(0.0, 1.4), swing * smoothstep(1.45, 1.33, position.y));
    }
    if (bone >= 5.0 && bone != 8.0 && bone != 9.0) {
      // Looking about; down at the telephone.
      float a = 0.35 * sin(eTime * 0.37 + seed * 50.0) * sin(eTime * 0.23 + seed * 90.0) - twist;
#ifdef DUBAI_RESIDENT
      a = a * (.75 - .70 * aLook.z) + aLook.x;
#endif
      float c = cos(a), s = sin(a);
      p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
      n.xz = vec2(n.x * c - n.z * s, n.x * s + n.z * c);
#ifdef DUBAI_RESIDENT
      float down = hands == 1.0 ? -.27 : hands == 4.0 ? -.13 : 0.0;
      turn(p, n, vec2(-.02, 1.50), aLook.y + down * (1.0 - aLook.z));
#else
      if (hands == 4.0) turn(p, n, vec2(-0.02, 1.5), -.17);
      if (hands == 5.0) turn(p, n, vec2(-0.02, 1.5), .05 * sin(eTime * 2.2 + seed * 40.0));
      if (hands > 0.5 && hands < 1.5) turn(p, n, vec2(-0.02, 1.5), -0.38);
#endif
    }
    if (bone == 9.0) turn(p, n, vec2(0.0, 1.4), 0.1 * go * sin(phL));
    if (p.y > 0.95) {
      float a = twist * smoothstep(0.95, 1.35, p.y);
      p.xz += vec2(-p.z, p.x) * a;
    }
    turn(p, n, vec2(0.0, 0.92), -lean * smoothstep(0.9, 1.2, p.y));
  }
  p.y -= drop;
  if (go < 0.05) p.x += 0.006 * sin(eTime * 1.7 + seed * 30.0) * p.y;
  p *= tall;
#ifdef TRANSPORT_CREW
  gone = bone == 7. || bone == 9. || bone == 10. && (woman < .5 || cap) ||
         bone == 11. && !cap || bone == 8. && seatId != 0. && seatId != 3. || slot >= 7.;
  float seated = clamp(aSet.w,0.0,1.0);
  float signal = max(0.0, aSet.w-1.0);
#ifdef PULSE_OPERATOR
  gone=bone==7.||bone==8.||bone==9.||bone==10.||bone==11.||slot>=7.;
  if(bone==3.||bone==4.){
    float press=bone==4.?signal:signal*.35;
    turn(p,n,vec2(0.,1.13)*tall,(1.23-.38*press)*smoothstep(1.21,1.06,position.y));
    turn(p,n,vec2(0.,1.40)*tall,(.46+.27*press)*smoothstep(1.45,1.33,position.y));
  }
  if(bone!=1.&&bone!=2.)turn(p,n,vec2(0.,.95)*tall,-.065*signal);
#else
  if(bone==4.0 && signal>0.0){
    turn(p,n,vec2(0.0,1.13)*tall,1.08*signal*smoothstep(1.21,1.06,position.y));
    turn(p,n,vec2(0.0,1.40)*tall,.74*signal*smoothstep(1.45,1.33,position.y));
  }
#endif
  if (onErrand && slot >= 7.)
    gone = !(hasPaper && slot == 7. || seatId == 2. && (slot == 9. || slot == 10.) ||
             seatId == 3. && slot == 11. || seatId == 5. && slot == 12.);
  if (seated > 0.) {
    if (bone == 1.0 || bone == 2.0) {
      float kneeFold=1.4;
#ifdef PULSE_OPERATOR
      // Feet tuck under the console and rest on the internal foot shelf.
      kneeFold=2.10;
#endif
      if (position.y < .49) turn(p,n,vec2(.012,.49)*tall,-kneeFold*seated);
      turn(p,n,vec2(0.,.9)*tall,1.4*seated);
#ifdef PULSE_OPERATOR
      p.y+=.072*seated*(1.-smoothstep(.29,.49,position.y));
#endif
    }
    p.y -= .88*tall*seated;
  }
#endif
  if (gone) p = vec3(0.0, 1.0, 0.0);

  float c = cos(aPos.w), s = sin(aPos.w);
  vWp = aPos.xyz + vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vN = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
#ifdef TRANSPORT_CREW
  vWp = (modelMatrix * vec4(vWp,1.0)).xyz;
  vN = mat3(modelMatrix) * vN;
#endif
  vP = position;
  float r1 = hash(seed, 11.0), r2 = hash(seed, 12.0), tone = hash(seed, 13.0), hair = hash(seed, 14.0);
  // Keep the delivery pair visually distinct at the same window, down to their exposed hands.
  if (role == 1.0) tone = .31;
  else if (role == 2.0) tone = .85;
  else if (role == 5.0) tone = .63;
#ifdef PULSE_OPERATOR
  woman=step(.5,seed);tone=seed<.5?.41:.84;
#endif
  vFaceId = woman > 0.5 ? (tone > 0.55 ? 0.0 : 2.0) : (tone > 0.5 ? 1.0 : 3.0);
  vec3 skin = tone < 0.4 ? mix(vec3(0.56, 0.33, 0.23), vec3(0.44, 0.25, 0.16), tone * 2.5) : tone < 0.72 ? mix(vec3(0.38, 0.2, 0.115), vec3(0.24, 0.12, 0.066), (tone - 0.4) * 3.1) : mix(vec3(0.15, 0.072, 0.042), vec3(0.075, 0.037, 0.023), (tone - 0.72) * 3.5);
  vCol = slot < 0.5 ? cloth(r1, r2)
    : slot < 1.5 ? (r2 < 0.4 ? vec3(0.07, 0.105, 0.19) * (0.7 + 0.8 * r1) : r2 < 0.6 ? vec3(0.045, 0.045, 0.05) : r2 < 0.75 ? vec3(0.13, 0.13, 0.14) : r2 < 0.9 ? vec3(0.32, 0.245, 0.15) : vec3(0.5, 0.48, 0.42))
    : slot < 2.5 ? skin
    : slot < 3.5 ? (r1 > 0.7 ? vec3(0.55) : r1 > 0.55 ? vec3(0.16, 0.08, 0.035) : vec3(0.04))
    : slot < 4.5 ? (hair < 0.4 || tone > 0.6 ? vec3(0.026, 0.021, 0.019) : hair < 0.72 ? vec3(0.075, 0.042, 0.024) : hair < 0.86 ? vec3(0.27, 0.17, 0.075) : hair < 0.94 ? vec3(0.32, 0.31, 0.3) : vec3(0.16, 0.045, 0.015))
    : slot < 5.5 ? cloth(hash(seed, 15.0), 0.5) : cloth(hash(seed, 16.0), 0.8);
  if (role == 1.0) {
    if (slot == 0.0) vCol = vec3(.18, .095, .060);
    if (slot == 4.0) vCol = vec3(.31, .29, .25);
    if (slot == 6.0) vCol = vec3(.12, .105, .085);
  } else if (role == 3.0 && slot == 0.0) {
    vCol = bone == 7.0 ? vec3(.055, .12, .065) : vec3(.22, .295, .16);
  } else if (role == 4.0 && slot == 0.0) {
    vCol = vec3(.044, .047, .063);
  } else if (role == 5.0) {
    if (slot == 0.0) vCol = vec3(.49, .14, .043);
    if (slot == 5.0) vCol = vec3(.047, .12, .17);
  }
  if (slot == 7.0 || slot == 8.0) vCol = vec3(.67, .63, .53);
  if (slot == 9.0) vCol = vec3(.085, .16, .064);
  if (slot == 10.0) vCol = vec3(.71, .16, .082);
  if (role == 2.0 && slot < 0.5) {
    vCol = bone == 7.0 ? vec3(.032, .16, .14) : vec3(.69, .59, .45);
    if (bone == 0.0) slot = -1.0; // Torso under the barista's bib, cut per pixel.
  }
#ifdef TRANSPORT_CREW
  if (slot == 0.0 || slot == 1.0 || slot == 5.0 || slot == 6.0)
    vCol = mix(vec3(.076,.086,.052),vec3(.155,.150,.094),r2) * (slot == 5.0 ? .64 : 1.);
  // Repeated jacket colours let the player recognize the same person on the roof and in a crowd.
  if (slot == 0.) vCol = seatId == 0. ? vec3(.135,.205,.173) : seatId == 1. ? vec3(.15,.085,.049) :
    seatId == 2. ? vec3(.28,.145,.115) : seatId == 3. ? vec3(.073,.105,.145) :
    seatId == 4. ? vec3(.195,.157,.108) : vec3(.086,.106,.063);
  if (slot == 3.0) vCol = vec3(.051,.040,.030);
  if (slot == 10.) vCol = vec3(.8,.78,.68);
  if (slot == 11.) vCol = position.y > .798 ? vec3(.21,.23,.24) : vec3(.033,.038,.041);
  if (slot == 12.) vCol = position.y < .652 ? vec3(.09,.078,.065) : vec3(.62,.46,.29);
#ifdef PULSE_OPERATOR
  if(slot==0.){
    vCol=seed<.5?vec3(.065,.128,.158):vec3(.180,.091,.055);
    if((bone==3.||bone==4.) && position.y>1.28 && position.y<1.34)vCol=vec3(.74,.49,.15);
  }
  if(slot==6.)vCol=vec3(.22,.17,.075);
  vCol+=vec3(.018,.065,.083)*signal*max(0.,n.x+.2);
#endif
#endif
#ifdef DUBAI_RESIDENT
  if (slot <= .0) vCol = dubaiClothing(residentId) * (bone == 7.0 ? .77 : 1.0);
  if (slot == 2.0) vCol = uDubaiSkin[residentId].rgb;
  if (slot == 4.0) vCol = uDubaiHair[residentId].rgb;
  slot = max(slot, 0.0);
  vFaceId = float(residentId);
#endif
  vHow = vec2(slot, seed);
  air(vWp);
  gl_Position = cityClip(vWp);
}
`;

const FRAGMENT = /* glsl */ `
${CITY_FRAGMENT}
${AIR_FRAGMENT}
${FACE_GLSL}
${DUBAI_FRAGMENT_GLSL}
varying vec3 vWp;
varying vec3 vN;
varying vec3 vP;
flat varying vec3 vCol;
flat varying float vFaceId;
flat varying vec2 vHow;
void main() {
  vec3 n = normalize(vN), v = normalize(vWp - cameraPosition), a = vCol, p = vP;
  if (dot(n, v) > 0.0) n = -n;
  vec3 smoothN = n;
  float slot = max(vHow.x, 0.0), seed = vHow.y, w = length(fwidth(p)), near = 1.0 - smoothstep(0.004, 0.012, w), sheen = 0.0;
#ifdef PULSE_OPERATOR
  if(slot==0.&&p.x>.072&&p.y>1.01&&p.y<1.438){
    float strap=1.-smoothstep(.014,.022+w,abs(abs(p.z)-(.074+.12*(p.y-1.02))));
    a=mix(a,vec3(.043,.051,.050),strap);
    if(p.y>1.24&&p.y<1.285&&p.z<-.02)a=mix(a,vec3(.54,.40,.14),strap);
  }
#endif
  if (slot == 8.0) {
    a *= 1.0 - .75 * (1.0 - smoothstep(.008, .013 + w, abs(p.z + .224)));
    if (p.x > .049 && p.y > .79 && p.y < .87 && abs(p.z + .224) < .086) a *= .33;
  }
  if (slot == 7.0 && p.y > .63 && p.y < .775 && abs(p.z - .202) < .05) {
    a *= 1.0 - .53 * near * (1.0 - smoothstep(.15, .36, fract(p.y * 74.0)));
  }
  if (slot < 0.5) {
    if (vHow.x < 0.0) {
      float edge = max(w, .001);
      float bib = 1.0 - smoothstep(.10 - edge, .10 + edge, abs(p.z));
      bib *= smoothstep(.029, .041, p.x) * (1.0 - smoothstep(1.37, 1.38, p.y));
      float belt = 1.0 - smoothstep(1.13, 1.14, p.y);
      a = mix(a, vec3(.032, .16, .14), max(belt, bib));
    }
    // Folds, a front edge, a shirt or scarf at the neck.
    if (near > 0.0) {
      float fold = vnoise(vec2(p.y * 9.0 + p.z * 5.0, atan(p.z, p.x) * 2.2 + seed * 70.0)) - 0.5;
      a *= 1.0 + near * 0.5 * fold;
      n = normalize(n + near * fold * 0.35 * vec3(0.3, 1.0, 0.3));
    }
#ifdef DUBAI_RESIDENT
    if (near > .0) a = mix(a, residentTailoring(a, p, int(vFaceId), w), near);
#else
    if (vHow.x >= 0.0 && p.x > 0.0 && abs(p.z) < 0.17) {
      float open = fract(seed * 7.13) < 0.55 ? smoothstep(1.12, 1.47, p.y) * 0.055 : 0.0;
      if (abs(p.z) < open) a = fract(seed * 3.7) < 0.5 ? vec3(0.5, 0.5, 0.48) : vec3(0.1, 0.03, 0.03) + 0.2 * h32(vec2(seed * 90.0));
      a *= 1.0 - 0.6 * near * line(p.z, open, 0.004, w);
    }
#endif
    sheen = 0.06;
  } else if (slot < 1.5) a *= 1.0 + near * 0.5 * (vnoise(vec2(p.y * 16.0, atan(p.z, p.x) * 2.0 + seed * 40.0)) - 0.5);
#ifdef DUBAI_RESIDENT
  else if (slot < 2.5 && p.y > 1.45) {
    float portraitDetail = 1.0 - smoothstep(.009, .022, w);
    a = dubaiFace(p, a, int(vFaceId), portraitDetail);
    a *= 1.0 - .15 * (1.0 - smoothstep(1.50, 1.56, p.y));
    sheen = .10;
  } else if (slot > 3.5 && slot < 4.5) {
    a = dubaiHair(p, a, int(vFaceId), near, w);
    sheen = .30;
  }
#else
  else if (slot < 2.5 && p.y > 1.45) {
    // A face, painted: sockets, eyes, brows, lips; blood nearer the surface at nose and cheeks.
    if (p.x > 0.03) {
      vec2 e = vec2(abs(p.z) - 0.031, p.y - 1.634);
      a *= 1.0 - 0.3 * smoothstep(0.022, 0.0, length(e * vec2(0.8, 1.3)));
      if (near > 0.0) {
        float white = smoothstep(0.0115, 0.0095, length(e * vec2(1.0, 2.0))), iris = smoothstep(0.0052, 0.004, length(e));
        a = mix(a, vec3(0.45), white * near);
        a = mix(a, vec3(0.02, 0.014, 0.01), iris * near);
        a = mix(a, a * 0.25, near * smoothstep(0.0045, 0.002, abs(p.y - 1.657 + 0.1 * e.x + 5.0 * e.x * e.x)) * step(abs(e.x), 0.02) * 0.8);
        a = mix(a, a * vec3(0.75, 0.42, 0.4), near * smoothstep(0.0075, 0.004, abs(p.y - 1.562)) * smoothstep(0.024, 0.016, abs(p.z)));
      }
      a *= mix(vec3(1.0), vec3(1.1, 0.88, 0.84), smoothstep(0.035, 0.0, length(vec2(abs(p.z) - 0.04, p.y - 1.59))));
    }
    // Under the lip, the chin and the jaw it is darker: that is what makes it a head.
    a *= 1.0 - 0.35 * smoothstep(1.53, 1.5, p.y) - 0.16 * smoothstep(0.012, 0.0, abs(p.y - 1.551)) * step(abs(p.z), 0.03) * step(0.03, p.x);
    // Some have a beard.
    if (fract(seed * 5.31) > 0.8) a = mix(a, a * 0.3, smoothstep(1.585, 1.56, p.y) * step(1.5, p.y));
    if (uFacesReady > 0.5 && near > 0.0 && p.x > 0.025) {
      float eye = vFaceId < 0.5 ? 0.30 : 0.28;
      vec2 uv = vec2(0.5 - p.z * 6.95, eye + (1.634 - p.y) * 6.7);
      float face = smoothstep(0.025, 0.063, p.x) * (1.0 - smoothstep(0.055, 0.073, abs(p.z)))
                 * smoothstep(1.51, 1.535, p.y) * (1.0 - smoothstep(1.664, 1.692, p.y));
      a = mix(a, portrait(vFaceId, uv), face * near);
    }
    sheen = 0.12;
  } else if (slot > 3.5 && slot < 4.5) {
    // Strands: they part at the crown and end unevenly.
    float t = atan(p.z, p.x), strand = vnoise(vec2(t * 26.0 + seed * 50.0, p.y * 6.0)) + 0.5 * vnoise(vec2(t * 60.0, p.y * 9.0));
    // Bobs end at the jaw, short cuts at the ear and the nape; fringes are swept to one side.
    bool bob = fract(sin(seed * 127.1 + 311.7) * 43758.547) >= 0.5;
    if (p.y < 1.64 && p.y > 1.5 && p.y < (bob ? 1.54 : 1.578) + 0.03 * strand * near) discard;
    if (p.x > 0.055 && p.y < 1.692 + 0.012 * strand + (fract(seed * 17.0) - 0.5) * 0.5 * p.z) discard;
    a *= 1.0 + near * (0.9 * strand - 0.6);
    n = normalize(n + near * (strand - 0.75) * 0.5 * vec3(-sin(t), 0.3, cos(t)));
    sheen = 0.45;
  }
#endif
  if (slot > 2.5 && slot < 3.5 && p.y < 0.026) a = mix(a, fract(seed * 9.7) < 0.5 ? vec3(0.5) : vec3(0.03), 0.8 * near); // soles
  // Less sky low down between bodies, cars and walls; none under the arms.
  float ao = mix(0.62, 1.0, smoothstep(0.0, 1.2, p.y)) * (slot < 1.5 ? 1.0 - 0.25 * smoothstep(0.13, 0.19, abs(p.z)) * step(0.9, p.y) * smoothstep(1.36, 1.1, p.y) : 1.0);
  float sun = sunAt(vWp), nl = dot(n, eSunDir);
  // The bright pavement and shop windows fill a street's shade from all sides.
  vec3 col = a * (lit(n, vWp, ao, sun) + eAmbient(vec3(0.0, 1.0, 0.0)) * 0.085 * ao * (0.75 + 0.25 * dot(smoothN, -v)));
  // Light goes a little way into skin.
  if (slot > 1.5 && slot < 2.5) col += a * vec3(1.0, 0.35, 0.2) * eSunAt(vWp.y) * sun * 0.06 * smoothstep(-0.35, 0.1, nl) * smoothstep(0.5, 0.0, nl);
  if (sheen > 0.0) col += (pow(1.0 - max(-dot(n, v), 0.0), 4.0) * eAmbient(n) * 0.2 + sunSpec(n, v, 0.5, 0.04, sun)) * sheen;
  gl_FragColor = vec4(hazed(max(col, 0.0), vWp), 1.0);
}
`;
