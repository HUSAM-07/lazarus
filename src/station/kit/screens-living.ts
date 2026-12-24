import { A, C, D, G, MONO, type Page, SANS, W, grid, rnd, small, text, wave } from "./screen-draw";

/** What an arm camera sees: a dark sky, the limb of the Earth, a bit of truss; the crosshair and the numbers burnt in over it. */
function view(g: CanvasRenderingContext2D, w: number, h: number, name: string, tilt: number, limb: number, truss: (g: CanvasRenderingContext2D) => void) {
  g.fillStyle = "#04070b"; g.fillRect(0, 0, w, h);
  g.save(); g.translate(w / 2, h * limb); g.rotate(tilt);
  const s = g.createRadialGradient(0, 1500, 1440, 0, 1500, 1530);
  s.addColorStop(0, "#5f93bd"), s.addColorStop(0.6, "#9cc8e8"), s.addColorStop(0.72, "#4f8fd0"), s.addColorStop(1, "#04070b00");
  g.fillStyle = s; g.fillRect(-w, -60, w * 2, 900);
  for (let i = 0; i < 170; i++) { const y = 70 + rnd(i) * 420, x = (rnd(i + 400) - 0.5) * w * 1.9, r = 5 + rnd(i + 900) * 26; g.fillStyle = `rgba(236,242,246,${0.1 + rnd(i + 77) * 0.32})`; g.beginPath(); g.ellipse(x, y, r * 2.4, r * 0.55, rnd(i + 5) * 0.5, 0, 7); g.fill(); }
  g.restore();
  truss(g);
  g.strokeStyle = "#e8edf0cc"; g.lineWidth = 2; g.beginPath(); g.moveTo(w / 2 - 34, h / 2), g.lineTo(w / 2 - 9, h / 2), g.moveTo(w / 2 + 9, h / 2), g.lineTo(w / 2 + 34, h / 2), g.moveTo(w / 2, h / 2 - 34), g.lineTo(w / 2, h / 2 - 9), g.moveTo(w / 2, h / 2 + 9), g.lineTo(w / 2, h / 2 + 34); g.stroke();
  text(g, name, 16, 24, MONO(20, 700)); text(g, "GMT 357/14:22:08", w - 16, 24, MONO(18, 600), W, "right");
}
/** A lattice boom from a to b. */
function boom(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number, c: string) {
  const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.round(L / w));
  g.save(); g.translate(x0, y0); g.rotate(Math.atan2(y1 - y0, x1 - x0)); g.strokeStyle = c; g.lineWidth = Math.max(2, w * 0.11);
  g.strokeRect(0, -w / 2, L, w); g.beginPath();
  for (let i = 0; i < n; i++) g.moveTo((i * L) / n, -w / 2), g.lineTo(((i + 1) * L) / n, w / 2), g.moveTo((i * L) / n, w / 2), g.lineTo(((i + 1) * L) / n, -w / 2);
  g.stroke(); g.restore();
}
/** A thick round arm link with its lit upper side. */
function link(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number) {
  const L = Math.hypot(x1 - x0, y1 - y0);
  g.save(); g.translate(x0, y0); g.rotate(Math.atan2(y1 - y0, x1 - x0));
  const s = g.createLinearGradient(0, -w / 2, 0, w / 2); s.addColorStop(0, "#f1f1ec"), s.addColorStop(0.55, "#b9bab6"), s.addColorStop(1, "#4b4e50");
  g.fillStyle = s; g.fillRect(0, -w / 2, L, w); g.fillStyle = "#33373a"; for (const q of [0.06, 0.5, 0.93]) g.fillRect(L * q, -w / 2, 5, w);
  g.restore();
}

/** Displays of Unity, Tranquility, the Cupola and Quest, by the name `g.screen(name, …)` uses: [x, y, width, height, draw(g, w, h)] on the shared canvas, rows 2048 to 3072 only. */
export const PAGES_LIVING: Record<string, Page> = {
  rws1: [0, 2048, 512, 384, (g, w, h) => view(g, w, h, "CAM 4  P1 LOOB", -0.12, 0.66, (g) => { boom(g, -20, 330, 300, 250, 62, "#c9cbc6"); link(g, 540, 60, 300, 200, 30); link(g, 300, 200, 236, 320, 26); g.fillStyle = "#2c3033"; g.beginPath(); g.arc(300, 200, 23, 0, 7); g.fill(); text(g, "PAN −41.2  TILT +08.7  Z 32", 16, h - 22, MONO(18, 600), G); })],
  rws2: [512, 2048, 512, 384, (g, w, h) => view(g, w, h, "TIP LEE", 0.05, 0.8, (g) => { g.fillStyle = "#a9aca9"; g.beginPath(); g.arc(256, 186, 92, 0, 7); g.fill(); g.fillStyle = "#14171a"; g.beginPath(); g.arc(256, 186, 76, 0, 7); g.fill(); g.strokeStyle = "#d9dbd6"; g.lineWidth = 5; for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.4; g.beginPath(); g.moveTo(256 + Math.cos(a) * 88, 186 + Math.sin(a) * 88), g.lineTo(256 + Math.cos(a) * 22, 186 + Math.sin(a) * 22); g.stroke(); } g.fillStyle = "#f3f3ee"; g.fillRect(247, 177, 18, 18); g.strokeStyle = "#14171a"; g.lineWidth = 2; g.strokeRect(250, 180, 12, 12); text(g, "RNG 1.42 m", 16, h - 22, MONO(18, 600), G); text(g, "CAPTURE ZONE", w - 16, h - 22, MONO(18, 700), A, "right"); })],
  rws3: [1024, 2048, 512, 384, (g, w, h) => {
    small(g, w, h, "ARM STATUS"); [["SHO ROLL", 12.4], ["SHO YAW", -68.1], ["SHO PITCH", 41.7], ["ELB PITCH", -103.2], ["WRI PITCH", 22.9], ["WRI YAW", 5.3], ["WRI ROLL", 171.0]].forEach(([k, v], i) => { const y = 72 + i * 33; text(g, k as string, 16, y, SANS(19), D); text(g, (v as number).toFixed(1).replace("-", "−"), 218, y, MONO(21, 700), W, "right"); g.fillStyle = "#13222c"; g.fillRect(236, y - 9, 130, 18); g.fillStyle = i === 3 ? A : G; g.fillRect(236 + 65, y - 7, ((v as number) / 180) * 65, 14); });
    ["MANUAL", "VERNIER", "FOR: LEE", "BRAKES OFF"].forEach((t, i) => { g.fillStyle = i === 3 ? "#6b4d10" : "#16392a"; g.fillRect(384, 60 + i * 58, 116, 46); text(g, t, 442, 84 + i * 58, SANS(17), i === 3 ? A : G, "center"); });
    grid(g, 16, 306, w - 32, 62, 12, 3); wave(g, 16, 306, w - 32, 62, C, (t) => 0.45 + 0.3 * Math.sin(t * 11) * Math.exp(-t * 1.6)), wave(g, 16, 306, w - 32, 62, G, (t) => 0.3 + 0.08 * Math.sin(t * 31));
  }],
  ogs: [0, 2432, 512, 320, (g, w, h) => {
    small(g, w, h, "OXYGEN GENERATION"); text(g, "5.4", 20, 104, MONO(74, 700), G); text(g, "kg O₂ / day", 160, 122, SANS(20), D);
    [["CELL STACK", "26.1 °C", G], ["CURRENT", "38.2 A", W], ["H₂ SENSOR", "0.02 %", G], ["WATER IN", "OK", G]].forEach(([k, v, c], i) => { const y = 168 + i * 32; text(g, k as string, 20, y, SANS(19), D); text(g, v as string, 252, y, MONO(20, 700), c as string, "right"); });
    grid(g, 280, 70, 214, 196, 6, 5); wave(g, 280, 70, 214, 196, G, (t) => 0.55 + 0.08 * Math.sin(t * 9) + 0.02 * Math.sin(t * 61)); wave(g, 280, 70, 214, 196, C, (t) => 0.24 + 0.05 * Math.sin(t * 5 + 1));
    g.fillStyle = "#16392a"; g.fillRect(20, 286, 474, 26); text(g, "PROCESS", 257, 300, SANS(17), G, "center");
  }],
  wrs: [512, 2432, 512, 320, (g, w, h) => {
    small(g, w, h, "WATER RECOVERY"); [["POTABLE", 0.71, C], ["WASTE", 0.34, A], ["URINE", 0.52, A], ["BRINE", 0.83, "#d1553c"]].forEach(([k, v, c], i) => { const x = 24 + i * 78; g.strokeStyle = "#5d6b75"; g.lineWidth = 2; g.strokeRect(x, 70, 50, 170); g.fillStyle = c as string; g.fillRect(x + 3, 70 + 167 * (1 - (v as number)), 44, 167 * (v as number)); text(g, `${Math.round((v as number) * 100)}`, x + 25, 258, MONO(19, 700), W, "center"); text(g, k as string, x + 25, 282, SANS(13), D, "center"); });
    [["DISTILL", "ON", G], ["DRUM", "1420 rpm", W], ["COND", "3.1 µS", G], ["TOC", "212 ppb", G], ["IODINE", "0.0 ppm", G]].forEach(([k, v, c], i) => { const y = 84 + i * 40; text(g, k as string, 346, y, SANS(16), D); text(g, v as string, 498, y + 18, MONO(18, 700), c as string, "right"); });
  }],
  tread: [1024, 2432, 512, 240, (g, w) => {
    g.fillStyle = "#06090c"; g.fillRect(0, 0, w, 240); [["km/h", "0.0"], ["min", "00:00"], ["km", "4.82"], ["LOAD %", "72"]].forEach(([k, v], i) => { const x = 18 + (i % 2) * 250, y = 18 + (i >> 1) * 84; g.strokeStyle = "#2b3a44"; g.lineWidth = 2; g.strokeRect(x, y, 226, 74); text(g, v, x + 212, y + 40, MONO(46, 700), i ? W : G, "right"); text(g, k, x + 12, y + 18, SANS(15), D); });
    g.fillStyle = "#13222c"; g.fillRect(18, 192, 476, 32); for (let i = 0; i < 24; i++) { const q = 4 + 22 * Math.abs(Math.sin(i * 0.55)); g.fillStyle = i < 15 ? G : "#24442f"; g.fillRect(24 + i * 19.6, 222 - q, 14, q); }
  }],
  uia: [1536, 2432, 512, 200, (g, w) => {
    g.fillStyle = "#0a0f0a"; g.fillRect(0, 0, w, 200); [["EMU 1  O₂", "6205 kPa"], ["EMU 2  O₂", "6198 kPa"], ["BUS A", "18.6 V"], ["BUS B", "18.5 V"], ["C/L PRESS", "101.3 kPa"]].forEach(([k, v], i) => { text(g, k, 20, 28 + i * 36, MONO(22, 600), "#7fd58a"); text(g, v, w - 20, 28 + i * 36, MONO(22, 700), "#a5f5ae", "right"); });
  }],
  whc: [1536, 2640, 256, 128, (g, w) => {
    g.fillStyle = "#0a0f0a"; g.fillRect(0, 0, w, 128); text(g, "FAN SEP  2140", 12, 28, MONO(20, 700), "#a5f5ae"); text(g, "DOSE     OK", 12, 62, MONO(20, 700), "#7fd58a"); text(g, "EDV      38 %", 12, 96, MONO(20, 700), "#7fd58a");
  }],
};
