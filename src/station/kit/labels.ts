import { BufferAttribute, type BufferGeometry, DataTexture, FrontSide, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Quaternion, RedFormat, ShaderMaterial, Sphere, UnsignedByteType, Vector3, type IUniform } from "three";
import { HAND_GLSL, handShadow } from "../hands/body";
import type { Asset, LabelMeta } from "./asset";
import { STATION_LIGHT_GLSL, stationUniforms } from "./light";
import { NODE_GLSL } from "./material";

/**
 * Everything written on things: real text, sharp at any distance. Letters are drawn once into a page of distances to their
 * outline; a label is a few quads (its plate, stripes, bars, then a quad a letter) lying on the surface it is stuck to and
 * lit by that spot of the lightmap. Styles (`s`), h = height of a capital:
 *   ink plain print · plate white sticker · bar sticker with a bar code · code location code in a black frame · tag white on blue ·
 *   sign big black on white · caution yellow and black · danger red head · fire red hazard border · page procedure sheet · card bag card
 */
const CELL = 64, COLS = 32, EM = 44, PAD = 9;
type Face = 0 | 1 | 2 | 3;
const FONTS = [`600 ${EM}px "Helvetica Neue", Helvetica, Arial, sans-serif`, `700 ${EM}px "Helvetica Neue", Helvetica, Arial, sans-serif`, `500 ${EM}px Menlo, Consolas, "Courier New", monospace`, `400 ${EM}px "Bradley Hand", Noteworthy, "Segoe Print", "Comic Sans MS", cursive`];
/** Height of a capital, in ems. */
const CAP = [0.72, 0.72, 0.73, 0.66];

interface Font { texture: DataTexture; glyph: Map<string, { i: number; adv: number }>; rows: number }
let font: Font | null = null;

/** Squared distance to the nearest zero, along one line (Felzenszwalb and Huttenlocher). */
function line(f: Float64Array, at: number, step: number, n: number, v: Int32Array, z: Float64Array, g: Float64Array) {
  for (let q = 0; q < n; q++) g[q] = f[at + q * step];
  let k = 0;
  v[0] = 0, z[0] = -1e20, z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s: number;
    do { const r = v[k]; s = (g[q] - g[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    v[++k] = q, z[k] = s, z[k + 1] = 1e20;
  }
  for (let q = 0, j = 0; q < n; q++) { while (z[j + 1] < q) j++; const r = v[j]; f[at + q * step] = g[r] + (q - r) * (q - r); }
}

/** Letters used by all labels and pages, three faces. Runs in slices. */
function* makeFont(text: Set<string>): Generator<void, Font> {
  const cv = document.createElement("canvas");
  cv.width = cv.height = CELL;
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  const all: [Face, string][] = [];
  for (let c = 33; c < 127; c++) text.add(String.fromCharCode(c));
  for (const f of [0, 1, 2, 3] as Face[]) for (const c of text) if (c > " ") all.push([f, c]);
  const rows = Math.ceil(all.length / COLS), page = new Uint8Array(COLS * CELL * rows * CELL), glyph: Font["glyph"] = new Map();
  const N = CELL * CELL, a = new Float64Array(N), b = new Float64Array(N), v = new Int32Array(CELL), z = new Float64Array(CELL + 1), t = new Float64Array(CELL);
  g.textBaseline = "alphabetic";
  for (let i = 0; i < all.length; i++) {
    const [f, c] = all[i];
    g.font = FONTS[f];
    g.clearRect(0, 0, CELL, CELL);
    g.fillText(c, PAD, CELL - PAD - 8);
    const d = g.getImageData(0, 0, CELL, CELL).data;
    for (let k = 0; k < N; k++) { const x = d[k * 4 + 3] / 255; a[k] = x <= 0 ? 1e20 : Math.max(0, 0.5 - x) ** 2; b[k] = x >= 1 ? 1e20 : Math.max(0, x - 0.5) ** 2; }
    for (const s of [a, b]) { for (let x = 0; x < CELL; x++) line(s, x, CELL, CELL, v, z, t); for (let y = 0; y < CELL; y++) line(s, y * CELL, 1, CELL, v, z, t); }
    const ox = (i % COLS) * CELL, oy = Math.floor(i / COLS) * CELL;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) { const k = y * CELL + x; page[(oy + y) * COLS * CELL + ox + x] = Math.max(0, Math.min(255, 128 + (Math.sqrt(b[k]) - Math.sqrt(a[k])) * 16)); }
    glyph.set(f + c, { i, adv: g.measureText(c).width / EM });
    if (i % 24 === 23) yield;
  }
  for (const f of [0, 1, 2, 3] as Face[]) g.font = FONTS[f], glyph.set(`${f} `, { i: -1, adv: g.measureText(" ").width / EM });
  const texture = new DataTexture(page, COLS * CELL, rows * CELL, RedFormat, UnsignedByteType);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, glyph, rows };
}

const TITLES = ["1. Verify Rack Power Switch - on", "2. Check smoke detector LED blinking", "3. Mate W0421 to J14, turn until red band hidden", "4. Open fire port, inspect with torch", "5. Record delta-P on the log, call Harbor on S/G 2", "6. Remove four fasteners (1/4 turn, 5/32 hex)", "7. Slide drawer out to first stop", "8. Wipe seal with a dry wipe, look for hair", "9. Close valve V2 to the stop, then back 1/8", "10. Photograph the connector before and after", "11. Stow tools, count: 7 of 7", "12. Torque to 2.8 N-m, mark with a paint pen", "NOTE: loop stays cold for 20 min after pump off", "If FAN light amber: wait 5 min, cycle once", "13. Route hose behind the seat track", "14. Close out panel, check all flags in line", "15. Tell the ground the rack is theirs", "16. Update stowage: item moved to LAB1D2_H1"];
const HANDS = ["return to LAB1S3!", "ok 14 Dec  MK", "half full", "spare - do not trash", "check battery", "for Thu", "left loop is stiff", "used 3"];
const hex = (h: string) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return Math.round(255 * Math.sqrt(v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); });
const INK = "#15171a", WHITE = "#e9e7de", RED = "#b51f17", YELLOW = "#e8b616", BLUE = "#173f7a";

/** kind: 0 letter, 1 flat patch, 2 slanting stripes over a patch, 3 frame. x, y: its middle, w, h: its size (m, label frame). */
interface Quad { kind: number; x: number; y: number; w: number; h: number; col: number[]; u?: number; r?: number }

class Pen {
  quads: Quad[] = [];
  constructor(private f: Font) {}
  width(t: string, h: number, face: Face) {
    let w = 0;
    for (const c of t) w += this.f.glyph.get(face + c)?.adv ?? 0.5;
    return (w * h) / CAP[face];
  }
  text(t: string, x: number, y: number, h: number, col = INK, face: Face = 0, align = 0.5) {
    const em = h / CAP[face], c0 = hex(col);
    let at = x - this.width(t, h, face) * align;
    for (const c of t) {
      const g = this.f.glyph.get(face + c);
      if (g && g.i >= 0) { const s = (CELL / EM) * em; this.quads.push({ kind: 0, x: at + (CELL / 2 - PAD) * (em / EM), y: y + (CELL / 2 - PAD - 8) * (em / EM) - h / 2, w: s, h: s, col: c0, u: g.i }); }
      at += (g?.adv ?? 0.5) * em;
    }
  }
  rect(x: number, y: number, w: number, h: number, col: string, r = 0.0008, kind = 1) { this.quads.push({ kind, x, y, w, h, col: hex(col), r }); }
  bars(x: number, y: number, w: number, h: number, seed: number) {
    let s = (seed * 7919 + 13) >>> 0;
    for (let at = x - w / 2; at < x + w / 2; ) { s = (s * 1103515245 + 12345) >>> 0; const a = (w / 70) * (1 + ((s >> 16) % 3)), b = (w / 70) * (1 + ((s >> 20) % 2)); if (at + a <= x + w / 2) this.rect(at + a / 2, y, a, h, INK, 0); at += a + b; }
  }
}

function draw(p: Pen, l: LabelMeta, k: number) {
  const lines = l.t.split("\n"), h = l.h, lead = h * 1.62, seed = l.seed ?? k;
  const widest = (face: Face, q = lines) => Math.max(...q.map((t) => p.width(t, h, face)));
  const block = (face: Face, col: string, y = 0, q = lines, x = 0, align = 0.5, size = h) => q.forEach((t, i) => p.text(t, x, y + ((q.length - 1) / 2 - i) * size * 1.62, size, col, face, align));
  const tall = h + (lines.length - 1) * lead;
  switch (l.s) {
    case "plate": { const w = widest(0) + h * 1.5; p.rect(0, 0, w, tall + h * 1.1, WHITE, h * 0.25); return block(0, l.color ?? INK); }
    case "bar": { const w = Math.max(widest(2) + h * 2, h * 14), b = h * 3.2, H = tall + b + h * 2.2; p.rect(0, 0, w, H, WHITE, h * 0.3); block(2, INK, H / 2 - h * 0.8 - tall / 2); return p.bars(0, -H / 2 + b / 2 + h * 0.7, w - h * 2, b, seed); }
    case "code": { const w = widest(1) + h * 1.3; p.rect(0, 0, w, tall + h * 0.95, INK, h * 0.12); p.rect(0, 0, w - h * 0.24, tall + h * 0.71, WHITE, h * 0.06); return block(1, INK); }
    case "tag": { p.rect(0, 0, widest(1) + h * 1.3, tall + h * 0.9, BLUE, h * 0.2); return block(1, "#eef1f4"); }
    case "sign": { p.rect(0, 0, widest(1) + h * 0.9, tall + h * 0.8, WHITE, h * 0.1); return block(1, INK); }
    case "caution": case "danger": case "fire": {
      const w = l.w ?? widest(1) + h * 3, H = l.hh ?? tall + h * 3, q = l.s === "caution" ? YELLOW : WHITE;
      if (l.s === "fire") { p.rect(0, 0, w, H, WHITE, 0.002); p.rect(0, 0, w, H, RED, h * 0.75, 2); p.rect(0, 0, w - h * 1.5, H - h * 1.5, WHITE, 0.0005); return block(1, RED); }
      if (l.s === "danger") { p.rect(0, 0, w, H, INK, 0.002); p.rect(0, 0, w - 0.002, H - 0.002, WHITE, 0.001); const b = h * 1.9; p.rect(0, H / 2 - b / 2 - 0.0016, w - 0.0032, b, RED, 0.0012); p.text(lines[0], 0, H / 2 - b / 2 - 0.0016, h * 1.1, "#ffffff", 1); return block(1, INK, -b / 2, lines.slice(1)); }
      p.rect(0, 0, w, H, INK, 0.0015); p.rect(0, 0, w - 0.0016, H - 0.0016, q, 0.001);
      const s = h * 1.1; p.rect(0, H / 2 - s / 2 - 0.0008, w - 0.0016, s, INK, s * 0.9, 2);
      const size = Math.min(h, (H - s - h) / (lines.length * 1.62)); return lines.forEach((t, i) => p.text(t, 0, -s / 2 + ((lines.length - 1) / 2 - i) * size * 1.62, i ? size : size * 1.15, INK, 1));
    }
    case "page": {
      const w = l.w!, H = l.hh!, m = w * 0.07, x = -w / 2 + m; let y = H / 2 - m - h;
      p.text(l.t, x, y, Math.min(h * 1.25, (h * 1.25 * (w - 2 * m)) / p.width(l.t, h * 1.25, 1)), INK, 1, 0);
      p.rect(0, (y -= h * 1.5), w - 2 * m, 0.0004, INK, 0); y -= h * 1.6;
      const size = h * 0.62, top = y;
      for (let i = 0; y > -H / 2 + m * 1.4; i++) {
        const t = TITLES[(seed * 5 + i) % TITLES.length], room = Math.floor((w - 2 * m) / (size * 0.95));
        for (let s = t, first = true; s && y > -H / 2 + m * 1.4; first = false) { let cut = s.length > room ? s.lastIndexOf(" ", room) : s.length; if (cut <= 0) cut = room; p.text(s.slice(0, cut), x + (first ? 0 : size * 2.4), y, size, INK, 0, 0); s = s.slice(cut + 1); y -= size * 1.75; }
        y -= size * 0.7;
      }
      if (seed % 2) p.text(HANDS[seed % HANDS.length], x + w * 0.35, (top + y) / 2 - H * 0.12, h * 1.7, "#2a3f8f", 3, 0.3);
      return p.text(`PAGE ${1 + (seed % 4)} OF 4`, w / 2 - m, -H / 2 + m * 0.7, size * 0.8, "#555a60", 0, 1);
    }
    case "card": {
      const w = l.w!, H = l.hh!, size = Math.min(h * 1.3, (h * 1.3 * (w - 0.01)) / Math.max(1e-4, p.width(lines[0], h * 1.3, 1)), (h * 1.3 * (w - 0.01)) / Math.max(1e-4, p.width(lines[1] ?? "", h * 1.3, 1)));
      p.rect(0, 0, w, H, WHITE, 0.003); p.text(lines[0], 0, H * 0.33, size, INK, 1); if (lines[1]) p.text(lines[1], 0, H * 0.13, size, INK, 0);
      p.rect(0, H * 0.01, w - 0.008, 0.0004, INK, 0); p.bars(-w * 0.12, -H * 0.27, w * 0.6, H * 0.22, seed); p.text(`${100000 + ((seed * 7717) % 899999)}J`, -w * 0.12, -H * 0.43, h * 0.55, INK, 2);
      return p.text(HANDS[(seed * 3) % HANDS.length], w * 0.0, -H * 0.075, h * 0.95, "#1d2f86", 3);
    }
    default: return block(l.h > 0.009 ? 1 : 0, l.color ?? INK);
  }
}

const VERT = /* glsl */ `
${STATION_LIGHT_GLSL}
attribute vec2 aCorner;
attribute vec3 iAt;
attribute vec4 iTurn;
attribute vec2 iHalf;
attribute vec4 iInfo; // kind + 4 x letter; control it rides on; place on the lightmap (1/16 texel)
attribute vec4 iCol;
uniform vec2 mFontCells;
uniform sampler2D mLight;
uniform float mLmSize;
uniform float mLmScale;
uniform int mBox;
uniform vec4 mLamps;
uniform vec4 mOther;
uniform highp sampler3D sAirX;
uniform float mCapture;
varying vec3 vP;
flat varying vec3 vN;
varying vec3 vV;
varying vec4 vQ;
flat varying vec3 vCol;
flat varying vec2 vKind;
varying vec3 vE;
varying vec4 vShine;
${NODE_GLSL}
vec3 turn(vec3 a) { vec3 t = 2.0 * cross(iTurn.xyz, a); return a + iTurn.w * t + cross(iTurn.xyz, t); }
void main() {
  int what = int(iInfo.x + 0.5), kind = what & 3, letter = what >> 2, node = int(iInfo.y + 0.5);
  vec2 h = iHalf + (kind > 0 ? 0.0003 : 0.0); float moved = 0.0;
  vec3 p = iAt + turn(vec3(aCorner * h, 0.0)), n = turn(vec3(0.0, 0.0, 1.0));
  if (node > 0) { p = nodeMove(node, p, 1.0); n = nodeMove(node, n, 0.0); moved = nodeOpen(node); }
  vP = p; vN = n; vCol = iCol.rgb * iCol.rgb; vKind = vec2(float(kind), iCol.a);
  vQ = kind == 0 ? vec4((aCorner * vec2(0.5, -0.5) + 0.5) * ${CELL}.0, float(letter % ${COLS}) * ${CELL}.0, float(letter / ${COLS}) * ${CELL}.0) : vec4(aCorner * h, iHalf);
  vec4 q4 = modelViewMatrix * vec4(p, 1.0); vV = q4.xyz;
  gl_Position = projectionMatrix * q4;
  // The light, once a corner: a label is flat, small and in one spot of the lightmap. (Letters fill the screen with little triangles;
  // reading all this per pixel was a fifth of the module's cost.)
  vec3 v = normalize(sEye - p), q = airCoord(mBox, p + n * 0.05);
  vec4 la = textureLod(sAirLamps, q, 0.0); vec2 lm = iInfo.zw / 16.0; float lean = 1.0 + dot(la.xyz, n);
  float s = textureLod(mLight, vec2(lm.x, mLmSize - lm.y) / mLmSize, 0.0).r, occ = min(s * s * mLmScale / max(la.w * max(lean, 0.12), 0.004), 6.0);
  occ = mix(occ, clamp(occ, 0.75, 1.15), moved);
  vE = mLamps.rgb * (la.w * occ * max(lean, 0.06));
  if (mOther.w > 0.0) { vec4 o = textureLod(sAirX, q, 0.0); vE += mOther.rgb * (o.w * occ * max(1.0 + dot(o.xyz, n), 0.06)); }
  vec2 g = glossShare(0.45, clamp(dot(n, v), 0.0, 1.0));
  vShine = vec4(mCapture > 0.5 ? vec3(0.0) : mirrorLight(p, reflect(-v, n), 0.45) * min(occ, 1.0) * (0.04 * g.x + g.y), 0.0);
}`;
const FRAG = /* glsl */ `
${STATION_LIGHT_GLSL}
${HAND_GLSL}
uniform sampler2D mFont;
uniform vec2 mFontCells;
uniform float mCapture;
varying vec3 vP;
flat varying vec3 vN;
varying vec3 vV;
varying vec4 vQ;
flat varying vec3 vCol;
flat varying vec2 vKind;
varying vec3 vE;
varying vec4 vShine;
void main() {
  float a;
  if (vKind.x < 0.5) {
    // vQ: place in the letter's square (texels), its corner on the page.
    vec2 q = clamp(vQ.xy, 0.5, ${CELL}.0 - 0.5); float w = max(length(vec2(dFdx(vQ.x), dFdy(vQ.x))), 1e-3), d = (texture(mFont, (vQ.zw + q) / mFontCells).r * 255.0 - 128.0) / 16.0;
    a = clamp(d / w + 0.5, 0.0, 1.0) * clamp(14.0 / w, 0.0, 1.0);
  } else {
    // vQ: place from the middle (m), half size. A patch with round corners.
    float r = vKind.x > 1.5 ? 0.001 : min(vKind.y * 0.02, min(vQ.z, vQ.w)); vec2 e = abs(vQ.xy) - vQ.zw + r; float d = min(max(e.x, e.y), 0.0) + length(max(e, 0.0)) - r, w = max(fwidth(vQ.x) + fwidth(vQ.y), 1e-6);
    a = clamp(0.5 - d / w * 1.4, 0.0, 1.0);
    if (vKind.x > 1.5) { float p = vKind.y * 0.02 * 2.0, s = (vQ.x + vQ.y) / p, k = w / p; a *= clamp((abs(fract(s) - 0.5) - 0.25) / max(k, 1e-4) + 0.5, 0.0, 1.0); }
  }
  vec3 glint = vec3(0.0), torch = vec3(0.0);
  if (sTorchAt.w > 0.0) torch = torchLight(vP, vN, normalize(sEye - vP), 0.45, glint);
  vec3 col = (vE + torch) * vCol + vShine.rgb + glint * 0.04;
  if (mCapture < 0.5 && hOccAll.w > 0.0) col *= handShade(vV);
  gl_FragColor = vec4(col, a);
}`;

export interface LabelChunk { geometry: BufferGeometry; far: number }
export interface Labels { chunks: LabelChunk[]; material: ShaderMaterial; letters: number }

export function* makeLabels(a: Asset, shared: Record<string, IUniform>): Generator<void, Labels> {
  if (!font) {
    const used = new Set<string>();
    for (const l of a.head.labels) for (const c of l.t) if (c > "~") used.add(c);
    for (const c of "→←↻↺°₂Δ·−×±µΩ·–—№«»") used.add(c);
    // The page is made once, from the first module's labels: the Russian ones may come later.
    for (const c of "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ") used.add(c), used.add(c.toLowerCase());
    font = yield* makeFont(used);
  }
  const { head } = a, long = [0, 1, 2].sort((p, q) => head.grid.hi[q] - head.grid.lo[q] - (head.grid.hi[p] - head.grid.lo[p]))[0];
  // By stretch of the module and size: small print is not worth drawing from across the room.
  const sets = new Map<number, { l: LabelMeta; quads: Quad[] }[]>();
  let letters = 0;
  for (let i = 0; i < head.labels.length; i++) {
    const l = head.labels[i], pen = new Pen(font);
    draw(pen, l, i);
    letters += pen.quads.length;
    let bay = 0, best = 1e9;
    head.probes.forEach((p, k) => { const d = Math.abs(p[long] - l.at[long]); if (d < best) (best = d), (bay = k); });
    const key = bay * 2 + (l.h > 0.0055 || l.s === "page" ? 1 : 0);
    (sets.get(key) ?? sets.set(key, []).get(key)!).push({ l, quads: pen.quads });
    if (i % 200 === 199) yield;
  }
  const chunks: LabelChunk[] = [], Q = new Quaternion(), O = new Vector3(), V = new Vector3();
  const corner = new BufferAttribute(new Int8Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2), index = new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1);
  for (const [key, list] of sets) {
    // 40 bytes a quad.
    const n = list.reduce((s, x) => s + x.quads.length, 0);
    const at = new Float32Array(n * 3), turn = new Int16Array(n * 4), size = new Float32Array(n * 2), col = new Uint8Array(n * 4), info = new Uint16Array(n * 4);
    const min = new Vector3(1e9, 1e9, 1e9), max = new Vector3(-1e9, -1e9, -1e9);
    let i = 0;
    for (const { l, quads } of list) {
      O.fromArray(l.at), Q.set(l.at[3], l.at[4], l.at[5], l.at[6]).normalize();
      for (const q of quads) {
        V.set(q.x, q.y, 0).applyQuaternion(Q).add(O).toArray(at, i * 3);
        const r = Math.hypot(q.w, q.h) / 2;
        min.min(V.addScalar(-r)), max.max(V.addScalar(2 * r));
        turn.set([Q.x * 32767, Q.y * 32767, Q.z * 32767, Q.w * 32767], i * 4);
        size.set([q.w / 2, q.h / 2], i * 2);
        col.set([q.col[0], q.col[1], q.col[2], q.kind ? Math.min(255, ((q.r ?? 0) / 0.02) * 255) : 255], i * 4);
        info.set([q.kind + (q.u ?? 0) * 4, l.in, l.lm[0] * 16, l.lm[1] * 16], i * 4);
        i++;
      }
    }
    const g = new InstancedBufferGeometry(), put = (name: string, a: Int16Array | Uint16Array | Uint8Array | Float32Array, k: number, norm = false) => g.setAttribute(name, new InstancedBufferAttribute(a, k, norm));
    g.setAttribute("aCorner", corner), g.setIndex(index);
    put("iAt", at, 3), put("iTurn", turn, 4, true), put("iHalf", size, 2), put("iInfo", info, 4), put("iCol", col, 4, true);
    g.instanceCount = n;
    g.boundingSphere = new Sphere(min.clone().add(max).multiplyScalar(0.5), min.distanceTo(max) / 2);
    chunks.push({ geometry: g, far: key % 2 ? 9 : 3 });
    yield;
  }
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: FrontSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  material.uniforms = { ...stationUniforms, ...handShadow, ...shared, mFont: { value: font.texture }, mFontCells: { value: { x: COLS * CELL, y: font.rows * CELL } } };
  return { chunks, material, letters };
}
