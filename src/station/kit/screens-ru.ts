import { A, C, D, G, grid, MONO, type Page, SANS, text, W, wave } from "./screen-draw";

/** Displays of Zarya and Zvezda, by the name `g.screen(name, …)` uses: [x, y, width, height, draw(g, w, h)] on the shared canvas, rows 1600 to 2048 only. */
const INK = "#1b2024", RED = "#b2341f", BLUE = "#0d5c96", OK = "#0c5a2a";
type G2 = CanvasRenderingContext2D;

/** The laptops' desktop: a grey window with a menu under its title, and a row of buttons. */
function window_(g: G2, w: number, h: number, title: string, tag: string) {
  g.fillStyle = "#4d6156"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#d3d1c8"; g.fillRect(10, 8, w - 20, h - 50);
  g.fillStyle = "#2c4a3c"; g.fillRect(12, 10, w - 24, 26);
  text(g, title, 22, 24, SANS(16), "#fff"); text(g, "ДМВ 17:22:08", w - 22, 24, MONO(14, 700), "#dfeee4", "right");
  ["Файл", "Системы", "Режим", "Журнал", "Справка"].forEach((t, i) => text(g, t, 24 + i * 84, 49, SANS(14, 500), INK));
  g.fillStyle = "#b9b7ad"; g.fillRect(0, h - 34, w, 34);
  ["СУД", "СЭП", "СОЖ", "БВС", "ТВ"].forEach((t, i) => { g.fillStyle = i === 2 ? "#e3d98a" : "#dcdad2"; g.fillRect(10 + i * 78, h - 29, 72, 24); text(g, t, 46 + i * 78, h - 17, SANS(14), INK, "center"); });
  text(g, tag, w - 12, h - 17, SANS(14), INK, "right");
}
const row = (g: G2, k: string, v: string, x: number, y: number, w = 250, c = OK) => { text(g, k, x, y, SANS(14, 500), "#20262b"); g.fillStyle = "#f5f4ee"; g.fillRect(x + w - 92, y - 11, 92, 22); g.strokeStyle = "#8f8d84"; g.lineWidth = 1; g.strokeRect(x + w - 92, y - 11, 92, 22); text(g, v, x + w - 6, y, MONO(15, 700), c, "right"); };
const dark = (g: G2, w: number, h: number, title: string, c = G) => { g.fillStyle = "#060a07"; g.fillRect(0, 0, w, h); g.strokeStyle = c + "88"; g.lineWidth = 2; g.strokeRect(5, 5, w - 10, h - 10); text(g, title, w / 2, 26, MONO(22, 700), c, "center"); };

export const PAGES_RU: Record<string, Page> = {
  // Life support: the air in the segment, the scrubber's three beds.
  "ru-sozh": [0, 1600, 704, 448, (g, w, h) => {
    window_(g, w, h, "СОЖ · СОСТАВ АТМОСФЕРЫ · СМ", "РС 1");
    [["Давление, мм рт. ст.", "746"], ["pO₂, мм рт. ст.", "161"], ["pCO₂, мм рт. ст.", "2,6"], ["Влажность, %", "47"], ["Температура, °C", "23,1"]].forEach(([k, v], i) => row(g, k, v, 26, 82 + i * 30));
    g.fillStyle = "#f5f4ee"; g.fillRect(300, 66, 382, 150); g.strokeStyle = "#8f8d84"; g.strokeRect(300, 66, 382, 150);
    wave(g, 300, 70, 382, 142, RED, (t) => 0.42 + 0.2 * Math.sin(t * 20) * (1 - t * 0.4), 2.5); wave(g, 300, 70, 382, 142, BLUE, (t) => 0.72 + 0.03 * Math.sin(t * 37), 2.5); text(g, "pCO₂ за сутки", 312, 80, SANS(13), RED);
    text(g, "ВОЗДУХ", 28, 246, SANS(17), INK);
    ["Патрон 1  поглощение", "Патрон 2  регенерация", "Патрон 3  ожидание"].forEach((t, i) => { g.fillStyle = ["#8fd39c", "#e6b95a", "#c4c2b8"][i]; g.fillRect(28 + i * 220, 264, 208, 44); g.strokeStyle = "#5f5d55"; g.strokeRect(28 + i * 220, 264, 208, 44); text(g, t, 38 + i * 220, 286, SANS(15), INK); });
    row(g, "Электрон-ВМ, А", "24", 26, 338); row(g, "СКВ-1", "ВКЛ", 26, 368); row(g, "Вентиляторы, шт.", "17", 300, 338, 230); row(g, "СРВ-К, л/сут", "21,4", 300, 368, 230);
  }],
  // Attitude: a ball-less plan view with numbers, as on the central post.
  "ru-sud": [704, 1600, 704, 448, (g, w, h) => {
    window_(g, w, h, "СУД · ОРИЕНТАЦИЯ · ОСК", "РС 2");
    g.fillStyle = "#0b1420"; g.fillRect(22, 64, 400, 330);
    g.save(); g.beginPath(); g.rect(22, 64, 400, 330); g.clip(); g.strokeStyle = "#3f77a8"; g.lineWidth = 1.5; for (let i = -9; i <= 9; i++) { g.beginPath(); g.ellipse(222, 229, Math.abs(150 * Math.sin((i * Math.PI) / 18)), 150, 0, 0, 7); g.stroke(); g.beginPath(); g.moveTo(222 - 150 * Math.cos((i * Math.PI) / 20), 229 + 150 * Math.sin((i * Math.PI) / 20)); g.lineTo(222 + 150 * Math.cos((i * Math.PI) / 20), 229 + 150 * Math.sin((i * Math.PI) / 20)); g.stroke(); }
    g.strokeStyle = "#ffc659"; g.lineWidth = 3; g.beginPath(); for (let i = 0; i <= 80; i++) g[i ? "lineTo" : "moveTo"](72 + i * 3.75, 229 - 78 * Math.sin(i / 13)); g.stroke(); g.fillStyle = "#ff5a3c"; g.beginPath(); g.arc(259, 172, 6, 0, 7); g.fill(); text(g, "виток 5417", 34, 80, MONO(15, 700), C); g.restore();
    [["Крен, °", "+0,14"], ["Рыскание, °", "−4,02"], ["Тангаж, °", "−1,37"], ["ωx, °/с", "0,001"], ["ωy, °/с", "0,066"], ["ωz, °/с", "0,000"], ["Высота, км", "418,2"], ["Тень через", "00:21"]].forEach(([k, v], i) => row(g, k, v, 440, 84 + i * 34, 242));
    text(g, "Управление: АС · гиродины", 440, 368, SANS(14), RED);
  }],
  // The old rendezvous monitor: the target cross over a grey camera picture.
  "ru-tv": [1408, 1600, 384, 288, (g, w, h) => {
    const k = g.createRadialGradient(w * 0.52, h * 0.46, 10, w / 2, h / 2, w * 0.6); k.addColorStop(0, "#c9d0cc"); k.addColorStop(0.3, "#74807a"); k.addColorStop(1, "#121816"); g.fillStyle = k; g.fillRect(0, 0, w, h);
    g.fillStyle = "#39423e"; g.beginPath(); g.arc(w * 0.52, h * 0.47, 62, 0, 7); g.fill(); g.fillStyle = "#a8b1ac"; g.beginPath(); g.arc(w * 0.52, h * 0.47, 46, 0, 7); g.fill(); g.fillStyle = "#1a201d"; g.fillRect(w * 0.52 - 2, h * 0.47 - 40, 4, 80); g.fillRect(w * 0.52 - 40, h * 0.47 - 2, 80, 4);
    g.strokeStyle = "#e9f2ec"; g.lineWidth = 1.5; g.strokeRect(w / 2, 14, 0.01, h - 28); g.strokeRect(20, h / 2, w - 40, 0.01); for (let i = -6; i <= 6; i++) g.strokeRect(w / 2 + i * 26, h / 2 - 6, 0.01, 12);
    text(g, "АО  Д 00,0", 14, 22, MONO(17, 700), "#eef5f0"); text(g, "СТЫКОВКА", w - 14, 22, MONO(17, 700), "#eef5f0", "right"); text(g, "ТВ КАМЕРА 2", 14, h - 18, MONO(15, 700), "#eef5f0");
    g.fillStyle = "#00000030"; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.6);
  }],
  "ru-clock": [1792, 1600, 256, 96, (g, w, h) => { g.fillStyle = "#070403"; g.fillRect(0, 0, w, h); text(g, "17:22:08", w / 2, 40, MONO(46, 700), "#ff6a35", "center"); text(g, "МОСКВА", w / 2, 78, SANS(17), "#c05030", "center"); }],
  "ru-gas": [1792, 1696, 256, 192, (g, w, h) => { dark(g, w, h, "ГАЗОАНАЛИЗ", C); [["O₂", "21,2 %", G], ["CO₂", "0,34 %", G], ["CO", "0 ppm", G], ["H₂O", "10,1", A]].forEach(([k, v, c], i) => { text(g, k, 18, 62 + i * 33, MONO(22, 700), D); text(g, v, w - 18, 62 + i * 33, MONO(23, 700), c, "right"); }); }],
  "ru-list": [1408, 1888, 384, 160, (g, w, h) => { dark(g, w, h, "СБОРКА СУБА  2-я ПОЛ."); ["ВЕНТ-1  ВКЛ   КОНД  НОРМА", "НАСОС 2 ВКЛ   ГЖТ   НОРМА", "ДНИЩЕ   ЗАКР  28,3 В"].forEach((t, i) => text(g, t, 18, 62 + i * 31, MONO(18, 600), G)); }],
  "ru-plot": [1792, 1888, 256, 160, (g, w, h) => { dark(g, w, h, "ПУЛЬС  72"); grid(g, 12, 44, w - 24, 100, 8, 4); wave(g, 12, 44, w - 24, 100, G, (t) => { const p = (t * 5) % 1; return 0.3 + (p > 0.4 && p < 0.46 ? 0.6 : p > 0.46 && p < 0.5 ? -0.2 : 0.06 * Math.sin(p * 12)); }); void W; }],
};
