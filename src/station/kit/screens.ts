import { BufferAttribute, BufferGeometry, CanvasTexture, LinearFilter, LinearMipmapLinearFilter, Quaternion, ShaderMaterial, Sphere, SRGBColorSpace, Vector3, type IUniform } from "three";
import type { Asset } from "./asset";
import { STATION_LIGHT_GLSL, stationUniforms } from "./light";
import { NODE_GLSL } from "./material";
import { A, C, D, desk, field, G, grid, MONO, type Page, rnd, SANS, small, text, W, wave } from "./screen-draw";
import { PAGES_LABS } from "./screens-labs";
import { PAGES_LIVING } from "./screens-living";
import { PAGES_RU } from "./screens-ru";

/**
 * Lit displays: quads that glow, with the room reflected in the glass. Pages are written as if
 * all were on one canvas, 2048 wide: rows 0 to 1600 are this file's, 1600 to 2048 screens-ru.ts, 2048 to 3072 screens-living.ts, 3072 to
 * 3584 screens-labs.ts. In fact a module gets a canvas of its own with the pages it shows, so only their size counts.
 */
const PAGES: Record<string, Page> = {
  eps: [0, 0, 1024, 640, (g, w, h) => {
    desk(g, w, h, "LAB: EPS: RPCM LA1A3A");
    for (let i = 0; i < 8; i++) { const y = 92 + i * 44; g.strokeStyle = "#2b3338"; g.lineWidth = 3; g.strokeRect(330, y - 15, 118, 30); g.fillStyle = i === 7 ? "#d8dcdd" : "#8fd39c"; g.fillRect(332, y - 13, 114, 26); text(g, i === 7 ? "OPEN" : "CLOSED", 389, y, SANS(15), "#10181c", "center"); g.fillStyle = "#2b3338"; g.fillRect(230, y - 1.5, 100, 3); g.fillRect(448, y - 1.5, 70, 3); text(g, `RPC ${i + 1}`, 480, y - 12, SANS(12), "#20262b", "center"); text(g, ["Destiny lights", "CDRA", "EXPRESS rack 2", "MSG glovebox", "IMV fan LAB", "Smoke detectors", "MDM LA-1", "Spare"][i], 530, y, SANS(17), "#14191c"); text(g, `${[4.2, 9.8, 6.1, 5.4, 1.2, 0.4, 2.2, 0][i].toFixed(1)} A`, 790, y, MONO(17, 700), "#0c5a2a", "right"); }
    g.fillStyle = "#2b3338"; g.fillRect(228, 90, 4, 310); g.fillRect(150, 243, 80, 4); g.strokeStyle = "#2b3338"; g.lineWidth = 3; g.strokeRect(50, 214, 104, 62); text(g, "DDCU LA1A", 102, 235, SANS(15), "#14191c", "center"); text(g, "124.6 V", 102, 258, MONO(17, 700), "#0c5a2a", "center");
    field(g, "Input V", "123.9", 50, 470), field(g, "Input A", "29.3", 50, 504), field(g, "Temp °C", "31.2", 320, 470), field(g, "Trips 24 h", "0", 320, 504); wave(g, 600, 440, 360, 100, "#0d5c96", (t) => 0.5 + 0.18 * Math.sin(t * 21) + 0.1 * Math.sin(t * 53), 2.5);
  }],
  eclss: [1024, 0, 1024, 640, (g, w, h) => {
    desk(g, w, h, "LAB: ECLSS: ATMOSPHERE");
    [["Cabin P  kPa", "101.3"], ["ppO2  kPa", "21.3"], ["ppCO2  mmHg", "2.24"], ["ppN2  kPa", "78.9"], ["Cabin T  °C", "22.4"], ["Dew pt  °C", "9.8"], ["LTL in  °C", "4.4"], ["MTL in  °C", "16.1"]].forEach(([k, v], i) => field(g, k, v, 40, 84 + i * 40));
    g.fillStyle = "#f4f6f6"; g.fillRect(320, 68, 660, 300); g.strokeStyle = "#8a9195"; g.strokeRect(320, 68, 660, 300); g.save(); g.globalCompositeOperation = "multiply"; g.strokeStyle = "#ccd2d6"; for (let i = 1; i < 12; i++) g.strokeRect(320 + i * 55, 68, 0.01, 300); for (let i = 1; i < 6; i++) g.strokeRect(320, 68 + i * 50, 660, 0.01); g.restore();
    wave(g, 320, 78, 660, 280, "#b2341f", (t) => 0.42 + 0.16 * Math.sin(t * 19) * (1 - t * 0.4) + 0.05 * Math.sin(t * 71), 3); wave(g, 320, 78, 660, 280, "#0d5c96", (t) => 0.7 + 0.03 * Math.sin(t * 40), 3); text(g, "ppCO2 24 h", 336, 92, SANS(15), "#b2341f"); text(g, "ppO2 24 h", 336, 114, SANS(15), "#0d5c96");
    ["CDRA  bed 1 adsorbing", "CCAA  fan 3400 rpm", "IMV fwd  135 cfm", "TCCS  on, catalytic 398 °C"].forEach((t, i) => { g.fillStyle = "#8fd39c"; g.fillRect(320, 398 + i * 36, 18, 18); text(g, t, 350, 408 + i * 36, SANS(17), "#14191c"); });
    ["LAB1P6", "LAB1S4", "NOD1", "NOD2"].forEach((t, i) => field(g, `Smoke ${t}`, "0.1 %", 730, 408 + i * 36));
  }],
  proc: [0, 640, 1024, 720, (g, w, h) => {
    g.fillStyle = "#f3f1ea"; g.fillRect(0, 0, w, h); g.fillStyle = "#1d4470"; g.fillRect(0, 0, w, 62); text(g, "2.4.102  CDRA BED CHANGEOVER", 28, 32, SANS(28), "#fff"); text(g, "STEP 7 / 16", w - 26, 32, SANS(24), "#cfe0f2", "right");
    ["Verify CDRA power - on, both fans steady", "Open rack LAB1D6 lower closeout, four fasteners", "Turn BED select to 2, wait for click", "Check HTR lamp amber, then off within 40 s", "Read ppCO2 on LAB PCS 2: below 3.0 mmHg", "Wipe screen S4, photograph before and after", "Install closeout, flags in line", "Call Harbor on S/G 2: bed changed"].forEach((t, i) => { const y = 112 + i * 66; if (i === 3) (g.fillStyle = "#fbe8a8"), g.fillRect(14, y - 31, w - 28, 62); g.strokeStyle = "#333a40"; g.lineWidth = 3; g.strokeRect(34, y - 13, 26, 26); if (i < 3) { g.strokeStyle = "#1a7a3a"; g.lineWidth = 6; g.beginPath(); g.moveTo(39, y); g.lineTo(47, y + 8); g.lineTo(62, y - 13); g.stroke(); } text(g, `${i + 4}`, 84, y, SANS(25, 700), "#14191c"); text(g, t, 128, y, SANS(25, 500), "#14191c"); });
    g.fillStyle = "#d9dcdc"; g.fillRect(0, h - 60, w, 60); ["Back", "Notes", "Photo", "Done"].forEach((t, i) => text(g, t, 128 + i * 256, h - 30, SANS(24), "#1d4470", "center"));
  }],
  cdra: [1024, 640, 512, 320, (g, w, h) => { small(g, w, h, "CO2 REMOVAL"); text(g, "ppCO2", 20, 80, SANS(22), D); text(g, "2.24", 20, 126, MONO(58, 700), G); text(g, "mmHg", 190, 138, SANS(22), D); ["BED 1  ADSORB", "BED 2  DESORB", "BLOWER 1420 rpm", "HTR   204 °C"].forEach((t, i) => text(g, t, 20, 186 + i * 34, MONO(24, 600), i === 3 ? A : W)); grid(g, 300, 70, 190, 220, 4, 4); wave(g, 300, 70, 190, 220, G, (t) => 0.3 + 0.35 * Math.abs(Math.sin(t * 9))); }],
  payload: [1536, 640, 512, 320, (g, w, h) => { small(g, w, h, "BIOCULTURE 3", G); ["37.0 °C", "5.0 % CO2", "95 % RH", "MED 412 mL"].forEach((t, i) => { g.fillStyle = "#13222c"; g.fillRect(14 + (i % 2) * 246, 58 + Math.floor(i / 2) * 84, 236, 74); text(g, t, 132 + (i % 2) * 246, 96 + Math.floor(i / 2) * 84, MONO(29, 700), i === 3 ? A : W, "center"); }); g.fillStyle = "#1e6b3b"; g.fillRect(14, 236, 484 * 0.62, 28); g.strokeStyle = D; g.strokeRect(14, 236, 484, 28); text(g, "RUN 6 d 04 h", 256, 291, MONO(24, 600), C, "center"); }],
  plot: [1024, 960, 512, 320, (g, w, h) => { small(g, w, h, "ACCEL  µg RMS", A); grid(g, 16, 60, w - 32, 214, 10, 5); for (let k = 0; k < 3; k++) wave(g, 16, 60, w - 32, 214, [G, C, A][k], (t) => 0.22 + k * 0.28 + 0.09 * Math.sin(t * (30 + k * 23)) * (0.3 + rnd(Math.floor(t * 60) + k * 99)), 2); text(g, "X 12  Y 9  Z 31", 20, 298, MONO(23, 600), W); }],
  temps: [1536, 960, 512, 320, (g, w, h) => { small(g, w, h, "THERMAL"); for (let i = 0; i < 6; i++) { const v = 0.3 + 0.6 * rnd(i + 4), x = 26 + i * 80; g.strokeStyle = D; g.lineWidth = 2; g.strokeRect(x, 64, 54, 190); g.fillStyle = v > 0.8 ? A : "#2f9ad0"; g.fillRect(x + 3, 64 + 187 * (1 - v), 48, 187 * v); text(g, (4 + v * 30).toFixed(1), x + 27, 276, MONO(20, 700), W, "center"); text(g, `T${i + 1}`, x + 27, 300, SANS(18), D, "center"); } }],
  melfi: [0, 1360, 512, 240, (g, w, h) => { small(g, w, h, "MELFI 2  · BRAYTON 74 krpm"); [["D1", "−97.1"], ["D2", "−96.8"], ["D3", "−37.2"], ["D4", "+2.1"]].forEach(([k, v], i) => { g.fillStyle = "#13222c"; g.fillRect(12 + i * 124, 58, 116, 118); text(g, k, 70 + i * 124, 82, SANS(23), D, "center"); text(g, v, 70 + i * 124, 126, MONO(30, 700), i < 2 ? C : W, "center"); text(g, "°C", 70 + i * 124, 158, SANS(18), D, "center"); }); text(g, "N2 LOOP OK · DOORS CLOSED", 14, 208, MONO(22, 600), G); }],
  worf: [512, 1360, 512, 240, (g, w, h) => { small(g, w, h, "WINDOW FACILITY", W); ["CAM A  NADIR  400 mm", "PASS 14:31  ANDES", "HTR 24.0 °C  SHUTTER OPEN"].forEach((t, i) => text(g, t, 16, 82 + i * 38, MONO(26, 600), [C, A, G][i])); text(g, "EXP 1/1600  ISO 200", 16, 204, MONO(24, 600), D); }],
  msg: [1024, 1280, 512, 320, (g, w, h) => { small(g, w, h, "GLOVEBOX", G); text(g, "−1.31", 20, 100, MONO(58, 700), G); text(g, "mbar", 224, 112, SANS(24), D); ["AIR 24.1 °C", "O2 20.9 %", "FILTER 81 %", "LAMPS 1000 lx"].forEach((t, i) => text(g, t, 20, 162 + i * 38, MONO(25, 600), W)); g.strokeStyle = G; g.lineWidth = 9; g.beginPath(); g.arc(400, 190, 78, Math.PI * 0.8, Math.PI * 1.75); g.stroke(); text(g, "FAN 3", 400, 190, SANS(26), W, "center"); }],
  atu: [1536, 1280, 512, 200, (g, w, h) => { g.fillStyle = "#0a1a10"; g.fillRect(0, 0, w, h); text(g, "S/G 1   S/G 2", 22, 56, MONO(46, 700), "#8df5ae"); text(g, "ICOM  PRIV  C&W", 22, 134, MONO(42, 600), "#58b878"); }],
  power: [1536, 1480, 512, 120, (g, w, h) => { g.fillStyle = "#07110b"; g.fillRect(0, 0, w, h); text(g, "123.9 V  29.3 A", w / 2, h / 2, MONO(48, 700), "#8df5ae", "center"); }],
  ...PAGES_RU,
  ...PAGES_LIVING,
  ...PAGES_LABS,
};
const CW = 2048;

/** A module's own canvas with just its pages, in rows from tall to low. Where each page went: [x, y, w, h]. */
function sheet(names: string[]) {
  const at: Record<string, [number, number, number, number]> = {};
  let x = 0, y = 0, tall = 0;
  for (const name of [...new Set(names)].sort((p, q) => PAGES[q][3] - PAGES[p][3])) {
    const [, , w, h] = PAGES[name];
    if (x + w > CW) (x = 0), (y += tall), (tall = 0);
    at[name] = [x, y, w, h];
    (x += w), (tall = Math.max(tall, h));
  }
  const cv = document.createElement("canvas"), g = cv.getContext("2d")!;
  (cv.width = y ? CW : x), (cv.height = y + tall);
  const size = [cv.width, cv.height];
  for (const name in at) { const [px, py, w, h] = at[name]; g.save(); g.beginPath(); g.rect(px, py, w, h); g.clip(); g.translate(px, py); PAGES[name][4](g, w, h); g.restore(); }
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.onUpdate = () => void (cv.width = cv.height = 1); // the graphics card has it
  return { texture: t, at, size };
}

const VERT = /* glsl */ `
attribute vec3 normal2;
attribute vec2 aUv;
attribute float aNode;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
${NODE_GLSL}
void main() {
  vec3 p = position, n = normal2; int k = int(aNode + 0.5);
  if (k > 0) { p = nodeMove(k, p, 1.0); n = nodeMove(k, n, 0.0); }
  vP = p; vN = n; vUv = aUv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = /* glsl */ `
${STATION_LIGHT_GLSL}
uniform sampler2D mPage;
uniform float mOn;
uniform float mCapture;
varying vec3 vP;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec3 n = normalize(vN), v = normalize(sEye - vP); float nv = clamp(dot(n, v), 0.0, 1.0);
  // An LCD: never quite black, paler and dimmer from the side.
  vec3 c = texture2D(mPage, vUv).rgb; c = (c * 0.82 + 0.006) * mix(0.55, 1.0, smoothstep(0.05, 0.9, nv)) * mOn;
  vec2 g = glossShare(0.42, nv); // matt film
  if (mCapture < 0.5) c += mirrorLight(vP, reflect(-v, n), 0.42) * (0.03 * g.x + g.y) * 0.6;
  gl_FragColor = vec4(c, 1.0);
}`;

export function makeScreens(a: Asset, shared: Record<string, IUniform>) {
  const list = a.head.screens.filter((s) => PAGES[s.page]);
  if (!list.length) return null;
  const { texture, at, size } = sheet(list.map((s) => s.page));
  const n = list.length, pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), uv = new Float32Array(n * 8), node = new Float32Array(n * 4), idx: number[] = [];
  const Q = new Quaternion(), V = new Vector3(), N = new Vector3(), min = new Vector3(1e9, 1e9, 1e9), max = new Vector3(-1e9, -1e9, -1e9);
  list.forEach((s, i) => {
    const [px, py, pw, ph] = at[s.page];
    Q.set(s.at[3], s.at[4], s.at[5], s.at[6]), N.set(0, 0, 1).applyQuaternion(Q);
    for (let k = 0; k < 4; k++) {
      const x = k === 1 || k === 2 ? 1 : 0, y = k > 1 ? 1 : 0, o = i * 4 + k;
      V.set((x - 0.5) * s.w, (y - 0.5) * s.h, 0).applyQuaternion(Q).add(N.clone().multiplyScalar(0)).add(new Vector3(s.at[0], s.at[1], s.at[2]));
      min.min(V), max.max(V);
      V.toArray(pos, o * 3), N.toArray(nor, o * 3);
      uv[o * 2] = (px + x * pw) / size[0], uv[o * 2 + 1] = 1 - (py + (1 - y) * ph) / size[1];
      node[o] = s.in;
    }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3)), g.setAttribute("normal2", new BufferAttribute(nor, 3)), g.setAttribute("aUv", new BufferAttribute(uv, 2)), g.setAttribute("aNode", new BufferAttribute(node, 1));
  g.setIndex(idx);
  g.boundingSphere = new Sphere(min.clone().add(max).multiplyScalar(0.5), min.distanceTo(max) / 2);
  const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG });
  material.uniforms = { ...stationUniforms, ...shared, mPage: { value: texture }, mOn: { value: 1 } };
  return { geometry: g, material };
}
