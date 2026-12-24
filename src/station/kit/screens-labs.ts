import { A, C, D, desk, field, G, grid, MONO, type Page, rnd, SANS, small, text, W, wave } from "./screen-draw";

/** Columbus' and Kibo's displays: rows 3072 to 3584 of the shared canvas (see screens.ts). */
export const PAGES_LABS: Record<string, Page> = {
  // Kibo's arm: its joints, the tip's place, a side view of where it is.
  rms: [0, 3072, 512, 320, (g, w, h) => {
    small(g, w, h, "ARM  MANUAL · TIP FRAME", G);
    ["SY", "SP", "EP", "WP", "WY", "WR"].forEach((j, i) => { const v = [-38.2, 71.4, -96.0, 24.7, 3.1, -90.0][i], y = 70 + i * 29; text(g, j, 18, y, SANS(19), D); g.fillStyle = "#13222c"; g.fillRect(56, y - 9, 130, 18); g.fillStyle = "#2f9ad0"; g.fillRect(121, y - 9, (v / 180) * 65, 18); text(g, v.toFixed(1), 262, y, MONO(20, 700), W, "right"); });
    g.strokeStyle = "#5b6a74"; g.lineWidth = 3; g.strokeRect(288, 150, 58, 60); g.strokeRect(346, 172, 128, 38);
    g.strokeStyle = "#dfe6ea"; g.lineWidth = 7; g.lineJoin = "round"; g.beginPath(); g.moveTo(322, 150); g.lineTo(352, 78); g.lineTo(430, 104); g.lineTo(446, 142); g.stroke();
    g.fillStyle = A; for (const [x, y] of [[322, 150], [352, 78], [430, 104]]) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
    ["X  +4.812", "Y  −1.206", "Z  +2.377"].forEach((t, i) => text(g, t, 288, 236 + i * 25, MONO(19, 700), C)); text(g, "RATE 0.03 m/s", 18, 262, MONO(19, 600), A); text(g, "BRAKES OFF", 18, 290, MONO(19, 700), G);
  }],
  // The platform outside, from a camera on the module's end.
  platform: [512, 3072, 512, 320, (g, w, h) => {
    g.fillStyle = "#030609"; g.fillRect(0, 0, w, h);
    const s = g.createRadialGradient(w * 0.3, 1010, 740, w * 0.3, 1010, 800); s.addColorStop(0, "#4f7fa8"), s.addColorStop(0.7, "#a8cfea"), s.addColorStop(1, "#03060900"); g.fillStyle = s; g.fillRect(0, 180, w, 140);
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(238,243,246,${0.1 + rnd(i) * 0.3})`; g.beginPath(); g.ellipse(rnd(i + 200) * w, 262 + rnd(i + 300) * 60, 8 + rnd(i + 9) * 26, 2 + rnd(i + 70) * 5, 0, 0, 7); g.fill(); }
    g.fillStyle = "#a9adab"; g.beginPath(); g.moveTo(60, 320), g.lineTo(150, 168), g.lineTo(402, 150), g.lineTo(512, 268), g.lineTo(512, 320); g.fill();
    g.strokeStyle = "#6d7372"; g.lineWidth = 2; for (let i = 1; i < 7; i++) { g.beginPath(); g.moveTo(60 + i * 64, 320); g.lineTo(150 + i * 36, 168 - i * 2.6); g.stroke(); }
    [[150, 118, 88, 74, "#c9a24a"], [262, 96, 96, 82, "#dcdcd6"], [380, 128, 74, 66, "#8f9698"]].forEach(([x, y, a, b, c]) => { g.fillStyle = c as string; g.fillRect(x as number, y as number, a as number, b as number); g.fillStyle = "#00000055"; g.fillRect((x as number) + (a as number) * 0.7, y as number, (a as number) * 0.3, b as number); g.strokeStyle = "#2c3031"; g.strokeRect(x as number, y as number, a as number, b as number); });
    text(g, "CAM 7  PLATFORM", 14, 20, MONO(19, 700)); text(g, "GMT 357/14:22:08", w - 14, 20, MONO(17, 600), W, "right"); text(g, "EXP A −41 °C   B +12 °C   C −8 °C", 14, h - 16, MONO(17, 700), G);
  }],
  // Kibo's airlock: pressures, the two hatches, the table that slides out.
  airlock: [1024, 3072, 512, 320, (g, w, h) => {
    small(g, w, h, "AIRLOCK", C);
    text(g, "101.2", 18, 88, MONO(50, 700), G); text(g, "kPa", 182, 100, SANS(20), D); text(g, "ΔP CABIN  0.1", 18, 134, MONO(20, 600), W); text(g, "ΔP SPACE  101.2", 18, 162, MONO(20, 600), W);
    g.strokeStyle = "#91a0a8"; g.lineWidth = 4; g.strokeRect(290, 74, 170, 100); g.fillStyle = "#1e6b3b"; g.fillRect(282, 74, 12, 100); g.fillStyle = "#9c3a22"; g.fillRect(456, 74, 12, 100); g.fillStyle = "#33505f"; g.fillRect(304, 120, 96, 16); text(g, "CABIN", 288, 196, SANS(16), D, "center"); text(g, "SPACE", 462, 196, SANS(16), D, "center");
    ["INNER HATCH   CLOSED · LATCHED", "OUTER HATCH   CLOSED · LOCKED", "TABLE         STOWED", "VENT VALVE    CLOSED"].forEach((t, i) => text(g, t, 18, 212 + i * 27, MONO(19, 600), i === 1 ? A : W));
  }],
  // Fluid physics: the interference picture of a warmed layer.
  fluid: [1536, 3072, 512, 320, (g, w, h) => {
    small(g, w, h, "FLUID CELL 2 · INTERFEROMETER", C);
    const im = g.createImageData(256, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) { const u = x / 256, v = y / 128, f = v * 11 + 1.6 * Math.sin(u * 9 + v * 3) * Math.sin(v * 3.1) + 0.5 * Math.sin(u * 21), k = 0.5 + 0.5 * Math.cos(f * 6.28), o = (y * 256 + x) * 4; im.data[o] = 30 + 90 * k; im.data[o + 1] = 60 + 190 * k; im.data[o + 2] = 50 + 110 * k; im.data[o + 3] = 255; }
    const c = document.createElement("canvas"); (c.width = 256), (c.height = 128); c.getContext("2d")!.putImageData(im, 0, 0); g.drawImage(c, 14, 56, 340, 190);
    ["ΔT 12.00", "Ra 4.1e4", "f 2.0 Hz", "LED 78 %"].forEach((t, i) => text(g, t, 368, 78 + i * 42, MONO(23, 700), i ? W : A)); wave(g, 14, 256, 484, 54, G, (t) => 0.5 + 0.3 * Math.sin(t * 40) * Math.exp(-t * 1.6), 2);
  }],
  biolab: [0, 3392, 512, 192, (g, w, h) => {
    small(g, w, h, "INCUBATOR", G); text(g, "37.0", 16, 92, MONO(58, 700), G); text(g, "°C", 168, 102, SANS(24), D);
    ["ROTOR A  1.000 g", "ROTOR B  0.166 g", "CO2 5.0 %  RH 95 %"].forEach((t, i) => text(g, t, 232, 68 + i * 34, MONO(23, 600), i === 1 ? A : W)); text(g, "RUN 06:04:11  · SAMPLE 14 / 24", 16, 168, MONO(21, 600), C);
  }],
  pulse: [512, 3392, 512, 192, (g, w, h) => {
    small(g, w, h, "CARDIO · CREW 3", G); grid(g, 0, 46, w, 146, 20, 6);
    const beat = (t: number) => { const q = (t * 5) % 1; return 0.3 + 0.62 * Math.exp(-(((q - 0.3) / 0.018) ** 2)) - 0.16 * Math.exp(-(((q - 0.345) / 0.02) ** 2)) + 0.13 * Math.exp(-(((q - 0.55) / 0.05) ** 2)) + 0.07 * Math.exp(-(((q - 0.18) / 0.03) ** 2)); };
    wave(g, 0, 52, 372, 80, G, beat, 3); wave(g, 0, 138, 372, 46, C, (t) => 0.2 + 0.6 * Math.abs(Math.sin(t * 15.7)) ** 3, 3); text(g, "64", 396, 92, MONO(58, 700), G); text(g, "118/76", 392, 156, MONO(26, 700), C);
  }],
  cells: [1024, 3392, 512, 192, (g, w, h) => {
    small(g, w, h, "CELL CULTURE  · GAS 5 % CO2", C);
    for (let i = 0; i < 12; i++) { const x = 18 + (i % 6) * 54, y = 58 + Math.floor(i / 6) * 60, v = rnd(i + 31); g.fillStyle = "#13222c"; g.fillRect(x, y, 48, 52); g.fillStyle = v > 0.8 ? "#8a5a1e" : "#1e6b3b"; g.fillRect(x + 4, y + 48 - 40 * (0.3 + v * 0.7), 40, 40 * (0.3 + v * 0.7)); text(g, `${i + 1}`, x + 24, y + 16, SANS(17), W, "center"); }
    text(g, "37.0 °C", 356, 82, MONO(28, 700), G); text(g, "4.0 °C", 356, 120, MONO(28, 700), C); text(g, "DOOR CLOSED", 356, 158, MONO(19, 600), D);
  }],
  // A laptop's page for Columbus: what its racks are doing.
  colsys: [1536, 3392, 512, 192, (g) => {
    g.save(); g.scale(0.5, 0.3); desk(g, 1024, 640, "COL: PAYLOADS: STATUS");
    [["Biolab", "RUN"], ["Fluid lab", "RUN"], ["Physiology", "STBY"], ["Drawer rack", "RUN"], ["Printer", "OFF"], ["Platform", "RUN"]].forEach(([k, v], i) => field(g, k, v, 40 + Math.floor(i / 3) * 260, 100 + (i % 3) * 46, v === "RUN" ? "#0c5a2a" : "#8a4a10")); wave(g, 40, 280, 920, 260, "#0d5c96", (t) => 0.5 + 0.2 * Math.sin(t * 27) + 0.08 * Math.sin(t * 90), 4); g.restore();
  }],
};
