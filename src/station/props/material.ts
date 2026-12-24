import { CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector3, Vector4, type IUniform, type Texture } from "three";
import { HAND_GLSL, handShadow } from "../hands/body";
import { LAYERS, SIZE } from "../kit/detail";
import { STATION_LIGHT_GLSL, stationMatrix, stationUniforms } from "../kit/light";
import MATERIALS from "./materials.json";

/**
 * The one material the props are drawn with: the kit's way of doing it (a row in materials.json, patterns and wear worked out
 * per pixel, the air's light, the nearest mirror), but in the prop's own frame, as it moves, with shade baked per corner, its
 * print from one sheet, and what the walls don't have: film, water, cloth with a nap, coated glass, displays.
 */
type Row = { c: string; r: number; m: number; d: string; s: number; b: number; a: number; w: number; g: number; e?: number[]; k?: string; o?: number };
const KINDS = ["", "cloth", "film", "lens", "screen", "lamp", "lcd", "water", "milk"];
const linear = (h: string) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const ROWS = Object.values(MATERIALS) as Row[];
/** Four vectors a row: colour, roughness; metal, pattern, its tile (m), relief; mottling, wear, grime, kind; glow, opacity. */
const table = new Float32Array(ROWS.flatMap((m) => [...linear(m.c), m.r, m.m, LAYERS.indexOf(m.d as (typeof LAYERS)[number]), m.s, m.b, m.a, m.w, m.g, KINDS.indexOf(m.k ?? ""), ...(m.e ?? [0, 0, 0]), m.o ?? 1]));

const VERT = /* glsl */ `
${STATION_LIGHT_GLSL}
attribute vec4 aAt; // place in steps; w: row + 256 * softness
attribute vec2 aNor;
attribute vec2 aUv;
attribute vec2 aEtc;
uniform mat4 sStation;
uniform vec3 pLo;
uniform float pStep;
uniform vec3 pSwing; // where the loosest end is, off its rest (m, prop's frame)
uniform vec3 pBend;  // cloth: how far its middle is out of line, and which way it hangs (per metre)
uniform vec3 pTail;
uniform vec3 pWave;  // water: how far it is from round, by axis (sums to 0)
varying vec3 vP;   // in the station
varying vec3 vN;
varying vec3 vO;   // in the prop's own frame
varying vec3 vON;
varying vec3 vView;
varying vec2 vUv;
varying float vOpen;
flat varying vec3 vK;   // row, copy, print
flat varying vec3 vBox;
void main() {
  vec3 o = aAt.xyz * pStep + pLo, n = vec3(aNor / 2047.0, 0.0);
  n.z = 1.0 - abs(n.x) - abs(n.y);
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  n = normalize(n);
  float w = aAt.w, soft = floor(w / 256.0), etc = aEtc.x;
  vK = vec3(w - soft * 256.0, mod(floor(etc / 64.0), 64.0) / 64.0, floor(etc / 4096.0));
  vOpen = mod(etc, 64.0) / 63.0;
  vO = o; vON = n;
  float a = soft / 255.0;
  o += pSwing * a + pBend * (4.0 * a * (1.0 - a));
  // (Its faces turn with it: the slope of the line above along the cloth.)
  n = normalize(n - pTail * dot(n, pSwing + pBend * (4.0 - 8.0 * a)) * 1.5 * pow(a, 0.333));
  if (pWave != vec3(0.0)) { vec3 q = normalize(o); float f = dot(pWave, q * q); o *= 1.0 + f; n = normalize(n - 2.0 * (pWave * q - q * f)); }
  vUv = vK.z > 0.5 ? aUv / 65535.0 : aUv / 20000.0;
  mat4 own = mat4(1.0);
#ifdef USE_INSTANCING
  own = instanceMatrix;
#endif
  mat4 k = sStation * modelMatrix * own;
  vP = (k * vec4(o, 1.0)).xyz; vN = mat3(k) * n; vView = (modelViewMatrix * own * vec4(o, 1.0)).xyz;
  vBox = airBoxes(k[3].xyz);
  gl_Position = projectionMatrix * vec4(vView, 1.0);
  // Print lies a hair above what it is on: a hair nearer too, from far off.
  if (vK.z > 0.5) gl_Position.z -= 3e-6 * gl_Position.w;
}`;

const FRAG = /* glsl */ `
precision highp sampler2DArray;
${STATION_LIGHT_GLSL}
${HAND_GLSL}
uniform sampler2DArray pDetail;
uniform sampler2D pSheet;
uniform vec4 pTable[${ROWS.length * 4}];
uniform float pOn;
uniform vec4 pDigits;  // 0-9, 10 blank, 11 a dash; left to right
uniform vec4 pLcd;     // width, height (m), how many figures, the point after which
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec3 vON;
varying vec3 vView;
varying vec2 vUv;
varying float vOpen;
flat varying vec3 vK;
flat varying vec3 vBox;

float lodOf(vec2 a, vec2 b) { return 0.25 * log2(max(dot(a, a) * dot(b, b), 1e-20)) + ${Math.log2(SIZE).toFixed(1)}; }
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }

float bar(vec2 p, vec2 a, vec2 b, float r) { vec2 d = b - a; p -= a; return length(p - d * clamp(dot(p, d) / dot(d, d), 0.0, 1.0)) - r; }
// Seven bars. p: 0..1 across, 0..2 up.
float figure(vec2 p, float d) {
  int n = int(d + 0.5);
  int on = n == 0 ? 63 : n == 1 ? 6 : n == 2 ? 91 : n == 3 ? 79 : n == 4 ? 102 : n == 5 ? 109 : n == 6 ? 125 : n == 7 ? 7 : n == 8 ? 127 : n == 9 ? 111 : n == 11 ? 64 : 0;
  float r = 0.075, k = 0.06, s = 9.0;
  if ((on & 1) != 0) s = min(s, bar(p, vec2(k * 2.0, 2.0), vec2(1.0 - k * 2.0, 2.0), r));
  if ((on & 2) != 0) s = min(s, bar(p, vec2(1.0, 2.0 - k * 2.0), vec2(1.0, 1.0 + k * 2.0), r));
  if ((on & 4) != 0) s = min(s, bar(p, vec2(1.0, 1.0 - k * 2.0), vec2(1.0, k * 2.0), r));
  if ((on & 8) != 0) s = min(s, bar(p, vec2(k * 2.0, 0.0), vec2(1.0 - k * 2.0, 0.0), r));
  if ((on & 16) != 0) s = min(s, bar(p, vec2(0.0, 1.0 - k * 2.0), vec2(0.0, k * 2.0), r));
  if ((on & 32) != 0) s = min(s, bar(p, vec2(0.0, 2.0 - k * 2.0), vec2(0.0, 1.0 + k * 2.0), r));
  if ((on & 64) != 0) s = min(s, bar(p, vec2(k * 2.0, 1.0), vec2(1.0 - k * 2.0, 1.0), r));
  return s;
}
float lcd(vec2 u) {
  float n = pLcd.z, h = pLcd.y * 0.36, w = pLcd.x / n;
  vec2 p = u - vec2(0.0, pLcd.y * 0.14); p.x -= p.y * 0.09;
  float i = floor(p.x / w); if (i < 0.0 || i >= n) return 0.0;
  vec2 q = vec2(p.x - i * w - w * 0.2, p.y) / h; q.x *= h / (w * 0.6);
  float s = figure(q, i < 0.5 ? pDigits.x : i < 1.5 ? pDigits.y : i < 2.5 ? pDigits.z : pDigits.w);
  if (abs(i - pLcd.w) < 0.5) s = min(s, length(vec2((q.x - 1.32) * w * 0.6 / h, q.y)) - 0.12);
  float f = max(fwidth(q.y), 0.02);
  return 1.0 - smoothstep(-f, f * 0.4, s);
}

void main() {
  int row = int(vK.x + 0.5) * 4;
  vec4 m0 = pTable[row], m1 = pTable[row + 1], m2 = pTable[row + 2], m3 = pTable[row + 3];
  int kind = int(m2.w + 0.5);
  bool cloth = kind == 1, film = kind == 2;
  vec3 n0 = normalize(vN), on = normalize(vON), v = normalize(sEye - vP);
  if (!gl_FrontFacing) n0 = -n0, on = -on;
  float seed = vK.y, dist = distance(sEye, vP);

  // Water: a lens that shows the room upside down.
  if (kind == 7) {
    float nv = clamp(dot(n0, v), 0.0, 1.0), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
    vec3 a = refract(-v, n0, 0.752), nb = normalize(n0 * 0.55 + a * 1.15), q = vP + a * 0.03, b = refract(a, -nb, 1.33);
    if (dot(b, b) < 0.1) b = reflect(a, -nb);
    vec3 c, d, glint; airLight(vBox, vP, c, d); torchLight(vP, n0, v, 0.05, glint);
    // At its rim light arrives after more water and at a flatter angle: darker there, with a bright line where the lamps gather.
    vec3 through = mirrorLight(q, b, 0.06) * mix(0.5, 0.97, smoothstep(0.05, 0.6, nv));
    vec3 inner = mirrorLight(vP, reflect(a, -nb), 0.15) * 0.05;
    vec3 light = mix(through, mirrorLight(vP, reflect(-v, n0), 0.0), F) + inner + c * 0.012 + glint * 0.03;
    gl_FragColor = vec4(light * handShade(vView), 1.0);
    return;
  }

  // Print: ink over whatever it is on.
  vec4 ink = vec4(0.0);
  bool print = vK.z > 0.5;
  vec3 an = abs(on);
  vec2 face = an.x > an.y && an.x > an.z ? vO.zy : an.y > an.z ? vO.xz : vO.xy, uv = print ? face : vUv;
  if (print) { ink = texture2D(pSheet, vUv, -0.4); ink.rgb = toLinear(min(ink.rgb / max(ink.a, 0.004), 1.0)); }

  vec2 at = uv / m1.z + vec2(seed * 7.13, seed * 3.71), ga = dFdx(at), gb = dFdy(at);
  float seen = 1.0 - smoothstep(2.2, 3.4, dist), close = 1.0 - smoothstep(1.0, 1.6, dist);
  vec4 det = vec4(0.5), smu = vec4(0.5), scr = vec4(0.5);
  if (seen > 0.0) det = mix(det, textureLod(pDetail, vec3(at, m1.y), lodOf(ga, gb)), seen);
  vec2 q1 = face / 0.30 + seed * 5.3, q2 = (an.x > 0.6 ? face.yx : face) / 0.17 + seed * 9.1, g1 = dFdx(q1), g2 = dFdy(q1), g3 = dFdx(q2), g4 = dFdy(q2);
  if (close > 0.0) {
    smu = mix(smu, textureLod(pDetail, vec3(q1, cloth ? 10.0 : 14.0), lodOf(g1, g2)), close);
    if (!cloth) scr = mix(scr, textureLod(pDetail, vec3(q2, 15.0), lodOf(g3, g4)), close);
  }

  vec3 px = dFdx(vP), py = dFdy(vP); vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 c1 = cross(py, n0), c2 = cross(n0, px), T = c1 * ux.x + c2 * uy.x, B = c1 * ux.y + c2 * uy.y;
  vec2 slope = (det.xy - 0.5) * 2.0 * m1.w * (1.0 - 0.8 * smoothstep(0.7, 2.2, dist)) + (scr.xy - 0.5) * 0.4 * m2.y + (cloth ? (smu.xy - 0.5) * 0.35 : vec2(0.0));
  vec3 n = normalize(n0 - (T * slope.x + B * slope.y) * inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)));

  float metal = m1.x, rough = m0.w, grime = m2.z;
  vec3 col = m0.rgb * (1.0 + (det.z - 0.5) * 2.0 * m2.x) * (0.975 + 0.05 * fract(seed * 11.7));
  rough = clamp(rough + (det.w - 0.5) * (metal > 0.3 ? 0.2 : 0.3) + (cloth ? 0.0 : (smu.w - 0.5) * 0.3 * grime) + (scr.w - 0.5) * 0.3 * grime, 0.03, 1.0);
  if (kind == 6) {
    // Liquid crystal: figures float a hair above their own shadow.
    vec3 tv = vec3(dot(v, normalize(T)), dot(v, normalize(B)), max(dot(v, n0), 0.3));
    float fig = lcd(vUv), sh = lcd(vUv + tv.xy / tv.z * 0.0009);
    col *= mix(1.0, 0.72, sh); col = mix(col, vec3(0.018, 0.02, 0.018), fig * pOn);
  }
  // Worn edges, by how sharply the surface turns: paint to metal or paler plastic. Little scuffs on flat faces.
  float curve = length(fwidth(vON)) / max(length(dFdx(vO)) + length(dFdy(vO)), 1e-6);
  float edge = smoothstep(260.0, 900.0, curve) * m2.y * smoothstep(0.40, 0.62, smu.z * 0.45 + det.w * 0.2 + scr.z * 0.45 + 0.1 * fract(seed * 5.0)) * (1.0 - smoothstep(1.5, 3.0, dist));
  float hair = clamp((scr.z - 0.58) * 2.4, 0.0, 1.0) * m2.y;
  col = mix(col, metal > 0.3 ? vec3(0.60, 0.61, 0.62) : mix(vec3(0.42, 0.43, 0.42), col * 1.4, 0.6), clamp(edge * 0.75 + hair * 0.16, 0.0, 1.0));
  metal = mix(metal, metal > 0.3 ? 1.0 : metal, edge);
  if (print && kind != 4) { float a = ink.a * (1.0 - 0.55 * hair); col = mix(col, ink.rgb * (0.985 + 0.03 * det.z), a); metal *= 1.0 - a * 0.85; rough = mix(rough, max(rough, 0.34), a * 0.7); }
  // Dirt sits in the corners.
  float dirt = grime * (0.05 + 0.5 * (1.0 - vOpen) + clamp((smu.z - 0.5) * 0.4, 0.0, 0.2)) * 0.5;
  col *= mix(vec3(1.0), vec3(0.62, 0.56, 0.47), dirt);

  vec3 nx = dFdx(n0), ny = dFdy(n0); float var = min(0.3 * (dot(nx, nx) + dot(ny, ny)), 0.25), r2 = rough * rough;
  rough = sqrt(sqrt(min(r2 * r2 + var, 1.0)));

  vec3 c, d, glint; airLight(vBox, vP, c, d);
  // Light that reaches a corner after a bounce has the colour of its walls.
  vec3 open = vOpen / (1.0 - col * (1.0 - metal) * (1.0 - vOpen) * 0.85);
  float lean = max(1.0 + dot(d, n), 0.08);
  if (cloth || kind == 8) lean = mix(lean, 1.0, 0.3);
  vec3 E = c * open * lean, torch = torchLight(vP, n, v, rough, glint) * vOpen;
  vec3 f0 = mix(vec3(0.035), col, metal), diff = col * (1.0 - metal);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  vec3 light = (E + torch) * diff + glint * f0;
  vec2 g = glossShare(rough, nv);
  float so = clamp(pow(nv + vOpen, exp2(-16.0 * rough - 1.0)) - 1.0 + vOpen, 0.0, 1.0);
  // What blocks the view of the room is the thing itself, lit about as well.
  vec3 room = mirrorLight(vP, reflect(-v, n), rough), near = E * mix(vec3(0.25), col, 0.6);
  float hand = hOccAll.w > 0.0 ? handShade(vView) : 1.0;
  if (film) {
    // Two skins of it: shine and a little haze over what lies behind.
    float o = m3.w * (1.0 + 2.5 * pow(1.0 - nv, 3.0)), F = clamp(0.045 * g.x + g.y * 1.4, 0.0, 1.0);
    if (print) o = max(o, ink.a * 0.97);
    o = clamp(o, 0.0, 1.0);
    vec3 s = room * F * 1.1 + glint * 0.05;
    gl_FragColor = vec4((E + torch) * col * o * (1.0 - F) * hand + s * hand, 1.0 - (1.0 - o) * (1.0 - F));
    return;
  }
  if (kind == 3) {
    // Coated glass: a faint green and violet in what it throws back, and the next lens behind it, the other way round.
    light = diff * E + room * (vec3(0.040, 0.026, 0.050) * g.x + g.y);
    vec3 back = reflect(-v, normalize(mix(n0, v, 0.55)));
    light += mirrorLight(vP, back, 0.12) * vec3(0.012, 0.026, 0.016);
  } else light += mix(near, room, so) * (f0 * g.x + g.y);
  if (cloth) light += c * lean * open * mix(col, vec3(0.6), 0.25) * pow(1.0 - nv, 3.0) * 0.35;
  if (kind == 4) light += ink.rgb * m3.rgb * pOn * (0.75 + 0.25 * nv);
  else if (kind == 5) light += m3.rgb * pOn;
  else light += m3.rgb;
  light *= mix(1.0, hand, kind == 4 || kind == 5 ? 0.3 : 1.0);
  gl_FragColor = vec4(light, 1.0);
}`;

export interface PropUniforms extends Record<string, IUniform> {
  pSwing: { value: Vector3 };
  pBend: { value: Vector3 };
  pTail: { value: Vector3 };
  pWave: { value: Vector3 };
  pOn: { value: number };
  pDigits: { value: Vector4 };
  pLcd: { value: Vector4 };
}
/** One prop's: everything but its own few numbers is shared, and all use one program. */
export function propMaterial(detail: Texture, sheet: Texture, lo: Vector3, step: number, clear: boolean) {
  const own: PropUniforms = { pLo: { value: lo }, pStep: { value: step }, pSwing: { value: new Vector3() }, pBend: { value: new Vector3() }, pTail: { value: new Vector3() }, pWave: { value: new Vector3() }, pOn: { value: 1 }, pDigits: { value: new Vector4(10, 10, 10, 10) }, pLcd: { value: new Vector4(1, 1, 4, 9) } };
  const m = new ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG,
    ...(clear ? { transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true } : {}),
  });
  m.uniforms = { ...stationUniforms, ...handShadow, sStation: stationMatrix, pDetail: { value: detail }, pSheet: { value: sheet }, pTable: { value: table }, ...own };
  return Object.assign(m, { own });
}
