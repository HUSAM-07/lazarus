// node scripts/props-art.mjs <work folder>   (stage "art" of scripts/props-build.mjs)
// All print on the things to pick up, drawn in millimetres by Chrome on one sheet: public/station/props.webp, and art.json in the
// work folder (name -> its rectangle in pixels, its size in mm) for the Blender stage. Every name and mark here is made up.
// Where nothing is drawn the sheet is clear: the shader lays the ink over whatever material the label sits on.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { open } from "./chrome.mjs";

const work = process.argv[2], W = 4096, H = 2048;
const picture = (n) => `data:image/png;base64,${readFileSync(join(work, n)).toString("base64")}`;

/** Runs in the page. */
async function draw(W, H, pics) {
  const img = {};
  for (const [k, u] of Object.entries(pics)) (img[k] = new Image()), (img[k].src = u), await img[k].decode();
  const items = [], c = document.createElement("canvas");
  (c.width = W), (c.height = H);
  const g = c.getContext("2d", { willReadFrequently: true });
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const SANS = "'Helvetica Neue', Arial", DIN = "'DIN Alternate', 'Helvetica Neue'", COND = "'DIN Condensed', 'Arial Narrow'", MONO = "Menlo, monospace", AV = "'Avenir Next', 'Helvetica Neue'", HAND = "'Bradley Hand', cursive", MARK = "'Marker Felt', cursive";
  // ---- helpers, all in mm
  const T = (s, x, y, h, o = {}) => {
    g.font = `${o.w ?? 500} ${h}px ${o.f ?? SANS}`;
    (g.textAlign = o.a ?? "left"), (g.textBaseline = o.b ?? "alphabetic"), (g.fillStyle = o.c ?? "#1a1b1d");
    g.letterSpacing = `${o.s ?? 0}px`;
    if (o.max) { const m = g.measureText(s).width; if (m > o.max) g.font = `${o.w ?? 500} ${(h * o.max) / m}px ${o.f ?? SANS}`; }
    g.fillText(s, x, y);
    const w = g.measureText(s).width;
    g.letterSpacing = "0px";
    return w;
  };
  const wrap = (s, x, y, h, w, o = {}) => {
    g.font = `${o.w ?? 400} ${h}px ${o.f ?? SANS}`;
    let line = "";
    for (const q of s.split(" ")) { if (line && g.measureText(line + " " + q).width > w) T(line, x, y, h, { w: 400, ...o }), (y += h * (o.lh ?? 1.28)), (line = q); else line = line ? line + " " + q : q; }
    T(line, x, y, h, { w: 400, ...o });
    return y + h * (o.lh ?? 1.28);
  };
  const R = (x, y, w, h, col, r = 0) => { g.fillStyle = col; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  const S = (x, y, w, h, col, t = 0.25, r = 0) => { (g.strokeStyle = col), (g.lineWidth = t); g.beginPath(); g.roundRect(x, y, w, h, r); g.stroke(); };
  const L = (x0, y0, x1, y1, col, t = 0.25) => { (g.strokeStyle = col), (g.lineWidth = t); g.beginPath(), g.moveTo(x0, y0), g.lineTo(x1, y1), g.stroke(); };
  const C = (x, y, r, col, t) => { g.beginPath(), g.arc(x, y, r, 0, 7); if (t) (g.strokeStyle = col), (g.lineWidth = t), g.stroke(); else (g.fillStyle = col), g.fill(); };
  const P = (pts, col, t) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (t) (g.strokeStyle = col), (g.lineWidth = t), (g.lineJoin = "round"), g.stroke(); else g.closePath(), (g.fillStyle = col), g.fill(); };
  const bars = (x, y, w, h, col = "#111") => { let q = x; while (q < x + w - 0.6) { const b = 0.18 + 0.18 * Math.floor(rnd() * 3); R(q, y, b, h, col); q += b + 0.18 + 0.18 * Math.floor(rnd() * 3); } };
  const code2d = (x, y, s, n = 16) => { R(x - 0.6, y - 0.6, s + 1.2, s + 1.2, "#fff"); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (i === 0 || j === n - 1 || (j === 0 && i % 2 === 0) || (i === n - 1 && j % 2) || (i && j && i < n - 1 && j < n - 1 && rnd() < 0.48)) R(x + (i * s) / n, y + (j * s) / n, s / n + 0.02, s / n + 0.02, "#111"); };
  const cover = (im, x, y, w, h) => { const k = Math.max(w / im.width, h / im.height), a = w / k, b = h / k; g.drawImage(im, (im.width - a) / 2, (im.height - b) / 2, a, b, x, y, w, h); };
  const paper = (w, h, col, r = 0) => { R(0, 0, w, h, col, r); };
  const item = (name, w, h, px, f) => items.push({ name, w, h, px, f });
  // The station's mark: a ring with a gap and a star rising through it.
  const mark = (x, y, r, col) => { (g.strokeStyle = col), (g.lineWidth = r * 0.17), g.beginPath(), g.arc(x, y, r, -0.9, 4.4), g.stroke(); P([[x, y - r * 1.15], [x + r * 0.17, y - r * 0.2], [x + r * 0.62, y], [x + r * 0.17, y + r * 0.2], [x, y + r * 0.75], [x - r * 0.17, y + r * 0.2], [x - r * 0.62, y], [x - r * 0.17, y - r * 0.2]], col); };

  // ---- the crew's papers
  item("photo", 150, 100, 6, () => { paper(150, 100, "#f4f2ec"); cover(img.lake, 4, 4, 142, 92); });
  item("photo_back", 150, 100, 3.4, () => {
    paper(150, 100, "#efece4");
    for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) { g.save(), g.translate(12 + i * 42 + (j % 2) * 20, 12 + j * 22), g.rotate(-0.5), T("Halden Photo", 0, 0, 3.2, { c: "#d8d3c8", w: 500, f: AV }), g.restore(); }
    T("The lake, the week before.", 14, 36, 8.6, { f: HAND, c: "#24356e", w: 700 }), T("Boat still leaks. Come home and fix it.", 14, 50, 7.6, { f: HAND, c: "#24356e", w: 700 }), T("— D.", 108, 68, 9, { f: HAND, c: "#24356e", w: 700 });
  });
  const steps = [["1", "ROBOT", "All segments clear of module walls"], ["2", "HATCH", "NOD2 aft — √ OPEN"], ["3", "PCS", "Robotics: Overview"], ["", "", "sel Arm Power — ON (√ green)"], ["4", "ARM", "Brakes — OFF one joint at a time"]];
  item("cue_page", 132, 204, 5.4, () => {
    paper(132, 204, "#f6f5ef", 3);
    R(0, 12, 132, 11, "#b3261d"), T("EMER-1   FIRE / SMOKE", 6, 20.3, 7.4, { c: "#fff", w: 700, f: DIN, max: 88 }), T("LZ/CUE/ALL", 126, 19.8, 4, { c: "#fff", a: "right", w: 600 });
    T("Any crew who sees smoke, smells burning or hears the alarm:", 6, 30, 3.5, { w: 500, c: "#333" });
    const row = (n, who, s, y, o = {}) => { if (n) T(n + ".", 6, y, 4.6, { w: 700 }); if (who) T(who, 13, y, 3.7, { w: 700, c: "#444" }); return wrap(s, 36, y, 4.3, 90, { w: 500, lh: 1.24, ...o }) + 1.6; };
    let y = 38;
    y = row("1", "ALL", "Shout FIRE and the module. Push the nearest FIRE button.", y);
    y = row("2", "MASKS", "Don masks. √ seal, √ flow, √ each other.", y);
    y = row("3", "VENT", "√ Fans off in the module (auto). If not: PCS, ECLSS, Fans — OFF", y);
    R(5, y - 4, 122, 18.5, "#fdf0c4"), S(5, y - 4, 122, 18.5, "#c79100", 0.6), T("CAUTION", 66, y + 0.8, 4.4, { a: "center", w: 700 }), wrap("Do not open a rack until its power is off. Flame here is a pale ball, not a tongue: look for smoke and heat.", 8, y + 5.6, 3.5, 116, { w: 500 });
    y += 20;
    y = row("4", "POWER", "RPC to the rack — OPEN. Wait 30 s. Smoke thinner?", y);
    T("Yes  →  go to 7", 40, y - 0.8, 4.2, { w: 600 }), T("No   →  go to 5", 40, y + 5, 4.2, { w: 600 }), (y += 11.6);
    y = row("5", "PFE", "Nozzle into the fire port. Discharge ALL of it. Hold on: it pushes you.", y);
    y = row("6", "LEAVE", "All crew out. Hatch — CLOSE. Count heads: ___ of ___", y);
    y = row("7", "AIR", "Sample every 15 min. Masks stay on until:", y);
    const tx = 13, ty = y - 2;
    [["CO", "< 25 ppm"], ["HCN", "< 2 ppm"], ["HCl", "< 1 ppm"]].forEach(([a, b], i) => { S(tx + i * 38, ty, 38, 7, "#333", 0.3), T(a, tx + 3 + i * 38, ty + 5, 4, { w: 700 }), T(b, tx + 35 + i * 38, ty + 5, 4, { a: "right" }); });
    y = ty + 14;
    y = row("8", "GROUND", "Call on the big loop: module, crew count, readings.", y);
    L(6, 190, 126, 190, "#777", 0.25), T("HARBOR STATION   ·   CUE CARD 1 of 9   ·   REV 14", 6, 196, 3.2, { c: "#555" }), T("Next: DEPRESS →", 126, 196, 3.2, { c: "#555", a: "right", w: 700 });
    T("spare PFE behind lab aft panel!", 60, 184, 5, { f: HAND, c: "#1d3b8f", w: 700 }), P([[58, 186], [82, 185.4], [120, 186.2]], "#1d3b8f", 0.4);
    for (const x of [33, 66, 99]) { g.globalCompositeOperation = "destination-out"; C(x, 6, 2.9, "#000"); g.globalCompositeOperation = "source-over"; }
  });
  item("cue_cover", 132, 204, 3.6, () => {
    paper(132, 204, "#b3261d", 3);
    R(8, 30, 116, 70, "#f6f5ef", 1.5), T("EMERGENCY", 66, 52, 17, { a: "center", w: 700, f: DIN, max: 106 }), T("CUE CARDS", 66, 70, 14, { a: "center", w: 700, f: DIN, max: 90 }), T("Fire   ·   Depress   ·   Toxic air", 66, 84, 5.4, { a: "center" }), T("ALL CREW", 66, 94, 4.2, { a: "center", w: 700, s: 1 });
    mark(66, 134, 14, "#f6f5ef"), T("HARBOR STATION", 66, 164, 6, { a: "center", c: "#f6f5ef", w: 600, s: 0.8 }), T("Return to: NOD2 deck, by the hatch", 66, 176, 4, { a: "center", c: "#f6d9d3" });
    R(82, 184, 40, 12, "#fff", 0.6), T("P/N LZ-7714-09", 84, 189, 2.6), bars(84, 190.4, 36, 3.8);
    for (const x of [33, 66, 99]) { g.globalCompositeOperation = "destination-out"; C(x, 6, 2.9, "#000"); g.globalCompositeOperation = "source-over"; }
  });

  // ---- tablet
  item("tablet_screen", 216, 152, 5, () => {
    paper(216, 152, "#0f1419");
    R(0, 0, 216, 9, "#161d24"), T("06:42 GMT", 5, 6.4, 4.2, { c: "#dfe7ee", w: 600 }), T("LZ-NET", 186, 6.4, 3.6, { c: "#8fa2b3", a: "right" }), S(192, 3, 10, 4.2, "#8fa2b3", 0.4, 1), R(192.8, 3.8, 6.2, 2.6, "#7bd88f", 0.5), T("71%", 204, 6.4, 3.4, { c: "#8fa2b3" });
    T("Today", 7, 23, 9, { c: "#fff", w: 700 }), T("Day 128  ·  Thursday", 36, 22.6, 4.4, { c: "#8fa2b3" });
    const x0 = 34, x1 = 142, hr = (x1 - x0) / 5;
    for (let i = 0; i <= 5; i++) L(x0 + i * hr, 31, x0 + i * hr, 146, "#25303a", 0.25), T(String(6 + i).padStart(2, "0"), x0 + i * hr + 1, 34.4, 3.2, { c: "#6d7f8f" });
    [["You", [[0.1, 1, "Breakfast", "#3a4a58"], [1.1, 1.5, "Lab: cell cultures", "#2563a8"], [2.7, 1.2, "Exercise", "#2f7d4f"], [4, 0.95, "Photo pass", "#9a5b1e"]]], ["Mara", [[0.1, 1, "Breakfast", "#3a4a58"], [1.1, 0.9, "Water sample", "#1f7f86"], [2.1, 1.4, "Exercise", "#2f7d4f"], [3.6, 1.3, "Suit check", "#7a4aa0"]]], ["Ilya", [[0, 0.7, "Sleep", "#262e36"], [0.8, 0.9, "Breakfast", "#3a4a58"], [1.8, 1.8, "Pump swap, SM", "#8d2f2c"], [3.8, 1.1, "Exercise", "#2f7d4f"]]], ["Yuki", [[0.1, 1, "Breakfast", "#3a4a58"], [1.2, 2.2, "Cargo: unpack 1–14", "#5a6470"], [3.6, 1.3, "Ham radio", "#2563a8"]]]].forEach(([who, list], i) => {
      const y = 38 + i * 27; T(who, 7, y + 13, 5, { c: "#dfe7ee", w: 600 }), L(5, y + 24.5, x1, y + 24.5, "#1f2932", 0.25);
      for (const [a, b, s, col] of list) { const X = x0 + a * hr, w = b * hr - 0.8; R(X, y + 1, w, 20.5, col, 1.3); g.save(), g.beginPath(), g.rect(X, y, w, 23), g.clip(), wrap(s, X + 1.8, y + 6.6, 3.7, w - 3, { c: "#fff", w: 600 }), g.restore(); }
    });
    L(x0 + 0.7 * hr, 31, x0 + 0.7 * hr, 146, "#ff5a4a", 0.6), C(x0 + 0.7 * hr, 31, 1.3, "#ff5a4a");
    R(148, 14, 62, 41, "#1a232b", 2), cover(img.earth, 150, 16, 58, 26), T("Cupola: coast at sunrise 07:51", 151, 48, 3.5, { c: "#dfe7ee", w: 600 }), T("Long lens. Shutter 1/1000.", 151, 52.6, 3.1, { c: "#8fa2b3" });
    R(148, 58, 62, 56, "#1a232b", 2), T("Before you start", 151, 65, 4.4, { c: "#fff", w: 700 });
    ["√ Glove box fan on", "√ Kit C, blue bag", "   Label tubes 1–12", "   Freezer −80 by 09:00"].forEach((s, i) => { S(151, 70 + i * 9.6, 5, 5, "#5b6c7a", 0.4, 1); if (i < 2) P([[152, 72.6], [153.3, 74], [155.4, 71]], "#7bd88f", 0.8); T(s.slice(2).trim(), 159, 74 + i * 9.6, 4, { c: i < 2 ? "#6d7f8f" : "#dfe7ee" }); });
    R(148, 117, 62, 29, "#1a232b", 2), T("Cabin", 151, 123.6, 4, { c: "#8fa2b3" }), T("22.4°", 151, 134, 9, { c: "#fff", w: 300 }), T("CO₂ 2.1 mmHg", 151, 141.6, 4, { c: "#e7b65a" });
    P(Array.from({ length: 40 }, (_, i) => [180 + i * 0.7, 134 - 5 * Math.sin(i * 0.2) - 2 * rnd()]), "#5fb0e8", 0.5);
  });
  item("tablet_label", 74, 16, 7, () => { paper(74, 16, "#f2f1ec", 0.8), T("CREW TABLET  07", 3, 6.6, 5, { w: 700, f: DIN }), T("P/N LZ-2207-003   S/N 0419", 3, 10, 2.6, { f: MONO }), bars(3, 11.2, 40, 3.4), code2d(60, 2.6, 10.6, 14); });
  // ---- camera
  item("cam_lcd", 74, 49.6, 7.4, () => {
    R(0, 0, 74, 49.6, "#000"), cover(img.earth, 0, 0, 74, 49.6);
    const w = { c: "#fff", w: 600 }; R(0, 43, 74, 6.6, "rgba(0,0,0,.45)"), T("1/1000", 3, 47.7, 3.6, w), T("F5.6", 21, 47.7, 3.6, w), T("ISO 400", 34, 47.7, 3.6, w), T("[ 1284 ]", 71, 47.7, 3.6, { ...w, a: "right" }), T("400mm", 3, 5, 3.2, w), S(62, 2.4, 7, 3.2, "#fff", 0.35, 0.5), R(62.6, 3, 4.2, 2, "#fff");
    for (const [x, y, a, b] of [[30, 18, 1, 1], [44, 18, -1, 1], [30, 30, 1, -1], [44, 30, -1, -1]]) P([[x + 3 * a, y], [x, y], [x, y + 3 * b]], "#fff", 0.35);
  });
  item("cam_brand", 34, 7, 15, () => T("ORRIN", 17, 6.2, 7.6, { a: "center", c: "#eceae4", w: 700, f: AV, s: 0.9 }));
  item("cam_model", 14, 9, 16, () => (T("8", 0.6, 7.6, 9.5, { c: "#eceae4", w: 700, f: AV }), T("s", 6.6, 7.6, 6, { c: "#d2442a", w: 700, f: AV })));
  item("cam_dial", 20, 20, 18, () => { ["M", "S", "A", "P", "U1", "U2", "B", "▲"].forEach((s, i) => { g.save(), g.translate(10, 10), g.rotate((i * Math.PI) / 4), T(s, 0, -6.1, i > 3 && i < 6 ? 2.4 : 3, { a: "center", c: i === 7 ? "#7bd88f" : "#eceae4", w: 700 }), g.restore(); }); });
  item("cam_marks", 60, 8, 12, () => ["MENU", "ISO", "▶", "INFO", "AF-ON", "Q"].forEach((s, i) => T(s, 5 + i * 10, 5.4, 2.6, { a: "center", c: "#d9d7d0", w: 600 })));
  item("lens_scale", 130, 11, 8, () => { ["120", "150", "200", "250", "300", "400"].forEach((s, i) => (T(s, 8 + i * 22, 7.6, 5.6, { a: "center", c: "#eceae4", w: 600, f: DIN }), L(8 + i * 22, 8.8, 8 + i * 22, 11, "#eceae4", 0.45))); });
  item("lens_focus", 130, 9, 8, () => { ["2.4", "3", "4", "6", "10", "30", "∞"].forEach((s, i) => T(s, 6 + i * 18, 4.2, 3.6, { a: "center", c: "#e0bf5a", w: 600, f: DIN })), ["8", "10", "13", "20", "33", "100", "∞"].forEach((s, i) => T(s, 6 + i * 18, 8.4, 3.4, { a: "center", c: "#eceae4", w: 600, f: DIN })), T("ft", 126, 4.2, 3, { c: "#e0bf5a" }), T("m", 126, 8.4, 3, { c: "#eceae4" }); });
  item("lens_name", 92, 7, 11, () => (T("ORRIN", 0.5, 5.4, 5.2, { c: "#eceae4", w: 700, f: AV, s: 0.4 }), T("TELE 120–400 mm  1:5.6", 24, 5.2, 4.2, { c: "#eceae4", w: 500, f: AV }), T("OS", 80, 5.2, 4.2, { c: "#d2442a", w: 700, f: AV })));
  item("lens_switch", 24, 26, 13, () => { ["AF   MF", "FULL  6m–∞", "OS   OFF"].forEach((s, i) => T(s, 12, 3.4 + i * 8.6, 2.7, { a: "center", c: "#eceae4", w: 600 })); });
  item("strap_print", 96, 26, 6, () => { T("ORRIN", 48, 19.5, 20, { a: "center", c: "#e9e6dd", w: 700, f: AV, s: 2.4 }); });
  item("cam_tag", 34, 13, 9, () => { paper(34, 13, "#f2f1ec", 0.5), T("LZ-CAM 04", 2, 5.4, 5, { w: 700, f: DIN }), bars(2, 7, 20, 4.4), T("CUPOLA", 33, 11, 2.3, { a: "right", w: 700 }); });
  // ---- light and pens
  item("torch_ink", 58, 9, 11, () => (T("LUMBRA", 0.5, 6.4, 6.6, { c: "#e6e4de", w: 700, f: DIN, s: 0.5 }), T("H2  ·  900 lm  ·  IPX8", 33, 6, 2.9, { c: "#e6e4de", w: 500, f: DIN })));
  item("torch_tag", 40, 12, 9, () => { paper(40, 12, "#f3d23b", 0.5), T("NOD2  LIGHT 3", 2, 5.4, 4.6, { w: 700, f: DIN }), T("CHECK CELLS MONTHLY", 2, 9.8, 2.7, { w: 700 }); });
  item("pen_ink", 56, 4.6, 14, () => (T("NORRBY", 0.5, 3.5, 3.4, { c: "#20242b", w: 700, f: AV, s: 0.4 }), T("pressurised  ·  fine", 20, 3.4, 2.5, { c: "#20242b", f: AV })));
  item("marker_label", 57, 62, 7.5, () => {
    paper(57, 62, "#ece9e2"), R(0, 0, 57, 15, "#16171a"), R(0, 15, 57, 1.6, "#c8372b");
    for (const o of [0, 28.5]) { g.save(), g.translate(o + 14, 58), g.rotate(-Math.PI / 2); if (!o) T("NORRBY", 1, 4, 8.6, { w: 700, f: AV, s: 0.2 }), T("permanent · chisel", 1, 9, 4.2, { f: AV, w: 600 }); else T("Low odour. Cap it: ink floats.", 0, 0, 2.7, { f: AV }), T("Not for skin or windows.", 0, 4, 2.7, { f: AV }), bars(0, 6, 22, 5), T("4 081220 77", 1, 13.6, 2.4, { f: MONO }); g.restore(); }
  });
  // ---- food: stickers as a station's food lab would print them
  const food = (name, title, sub, how, w = 64, h = 42, dot = "#c8372b") => item(name, w, h, 7, () => { paper(w, h, "#f3f1ea", 1), T(title, 3, 8.2, 6.2, { w: 700, f: SANS, max: w - 14 }), C(w - 5.6, 6, 2.6, dot), T(sub, 3, 13, 3.1, { w: 500 }), L(3, 15.2, w - 3, 15.2, "#1a1b1d", 0.3), wrap(how, 3, 20, 3.3, w - 6, { w: 600 }), bars(3, h - 11, w * 0.52, 6.4), T("LZ FOOD LAB  ·  LOT 0921-B", 3, h - 1.8, 2.3, { f: MONO }), T("USE BY 03/41", w - 3, h - 5.4, 2.7, { a: "right", w: 700 }); });
  food("lab_curry", "LENTIL CURRY", "heat-treated  ·  227 g  ·  352 kcal", "Warm 10 min. Cut along the line. Eat from the pouch with a long spoon.");
  food("lab_shrimp", "PRAWN COCKTAIL", "freeze-dried  ·  add water", "Cold water 65 ml. Knead. Wait 10 min.", 58, 38, "#2563a8");
  food("lab_nuts", "NUTS & CANDY", "ready to eat  ·  45 g  ·  240 kcal", "Open small. They get away.", 50, 34, "#2f7d4f");
  const strip = (name, title, how, dot) => item(name, 27, 92, 6.5, () => { paper(27, 92, "#f3f1ea", 2.6); g.save(), g.translate(17.5, 86), g.rotate(-Math.PI / 2), T(title, 0, 0, 11.5, { w: 700, max: 78 }), T(how, 0.5, 6, 3.7, { w: 500, max: 78 }), g.restore(); C(6, 7, 2.6, dot); });
  strip("lab_drink", "Mango Peach", "cold water 240 ml  ·  shake  ·  2 min", "#e08a1e"), strip("lab_coffee", "Coffee, white", "hot water 200 ml  ·  shake  ·  careful, HOT", "#6b3d1e");
  item("lab_lot", 50, 15, 8, () => { paper(50, 15, "#ebe8dc", 0.8), T("8 oz  2–3 min", 2.4, 5.2, 4, { f: MONO }), T("LOT 0877   S/N LD2206", 2.4, 9.4, 2.8, { f: MONO }), bars(2.4, 10.4, 30, 3.6); });
  item("tortilla_print", 176, 92, 5, () => {
    g.globalAlpha = 0.96, R(0, 0, 176, 25, "#c9302a"), (g.globalAlpha = 1), T("CASA BRISA", 88, 18.6, 18, { a: "center", c: "#fff7e6", w: 700, f: "'Avenir Next Condensed', 'Arial Narrow'", s: 1.4 });
    R(0, 25, 176, 2.4, "#f2c230"), T("6 tortillas de trigo  ·  soft flour tortillas", 88, 36, 6.2, { a: "center", c: "#7a1512", w: 600, f: AV });
    g.save(), g.translate(147, 66), g.rotate(-0.16), C(0, 0, 18, "#f2c230"), T("no", 0, -4, 7, { a: "center", w: 700, c: "#7a1512", f: AV }), T("crumbs", 0, 4.4, 8, { a: "center", w: 700, c: "#7a1512", f: AV }), T("keeps 18 months", 0, 10, 3.2, { a: "center", w: 600, c: "#7a1512" }), g.restore();
    R(5, 74, 46, 14, "#fff", 0.6), bars(8, 76, 40, 8), T("0 77140 22519 3", 28, 87, 2.6, { a: "center", f: MONO }); T("Peso neto 210 g", 56, 86, 3.6, { c: "#7a1512", w: 600 });
  });
  item("can_label", 229, 33, 5.6, () => {
    paper(229, 33, "#12406b"), R(0, 0, 229, 2.2, "#e9e2cd"), R(0, 30.8, 229, 2.2, "#e9e2cd");
    for (const o of [0, 114.5]) {
      g.save(), g.translate(o, 0), P(Array.from({ length: 60 }, (_, i) => [8 + i * 0.95, 27 + Math.sin(i * 0.55) * 0.9]), "#7fb4d8", 0.6);
      T("PORT HALDEN", 36, 10, 5.6, { a: "center", c: "#e9e2cd", w: 700, f: DIN, s: 1.2 }), T("Smoked Mackerel", 36, 19.4, 8.4, { a: "center", c: "#fff", w: 600, f: "Georgia, serif", max: 60 }), T("in rapeseed oil", 36, 24.2, 3.7, { a: "center", c: "#e9e2cd", f: "Georgia, serif" });
      o || P([[68, 12], [76, 7.5], [88, 7], [97, 11], [103, 7], [102, 12], [103, 17], [97, 13], [88, 17], [76, 16.6]], "#d9c78c"), o || C(73, 11.4, 0.7, "#12406b"), o || T("Net 160 g", 86, 24, 4, { a: "center", c: "#e9e2cd", w: 600 });
      g.restore();
    }
    R(196, 6, 28, 19, "#fff", 0.5), bars(198, 8, 24, 12), T("5 700330 118", 210, 23.4, 2.5, { a: "center", f: MONO });
  });
  // ---- tools
  item("driver_label", 62, 22, 8.5, () => { paper(62, 22, "#e8b01e", 1), R(0, 14.4, 62, 7.6, "#1a1b1d", 1), T("BRANNOCH", 3, 10.6, 8.4, { w: 700, f: DIN, max: 40 }), T("PD-4", 59, 10.6, 5.4, { w: 700, f: DIN, a: "right" }), T("3.6 V ⎓  Li-ion  ·  4 N·m  ·  180 rpm", 3, 19.6, 3.6, { c: "#e8b01e", w: 600, f: DIN }); });
  item("driver_scale", 84, 7, 10, () => { for (let i = 0; i < 11; i++) T(i < 10 ? String(i + 1) : "▮", 5 + i * 7.4, 5.4, 4.4, { a: "center", c: "#eceae4", w: 700, f: DIN }); });
  item("tool_tag", 34, 9, 10, () => { paper(34, 9, "#f2f1ec", 0.6), T("KIT D-12", 2, 4.6, 4, { w: 700, f: DIN }), bars(2, 5.6, 18, 2.6), T("LAB 07", 32, 7.8, 2.8, { a: "right", w: 700, f: DIN }); });
  item("ratchet_ink", 58, 5, 14, () => (T("BRANNOCH", 0.5, 3.9, 4, { c: "#33343a", w: 700, f: DIN, s: 0.3 }), T("CHROME VANADIUM  3/8", 26, 3.8, 2.8, { c: "#33343a", w: 600, f: DIN })));
  item("scissor_ink", 26, 4, 15, () => T("BRANNOCH  18/8", 0.5, 3, 3, { c: "#4a4b50", w: 700, f: DIN }));
  item("tape_core", 112, 40, 4, () => { paper(112, 40, "#b99a6c"); for (const x of [6, 62]) T("BRANNOCH", x, 17, 8.4, { c: "#6d3b1c", w: 700, f: DIN }), T("50 mm × 25 m  ·  cloth tape", x, 24, 3.7, { c: "#6d3b1c", w: 600 }), T("tears by hand", x, 30, 3.6, { c: "#6d3b1c" }); });
  item("dmm_dial", 74, 74, 8, () => {
    const list = [["OFF", 0], ["V~", 1], ["V⎓", 1], ["mV", 2], ["Ω", 3], ["▶|", 3], ["A~", 4], ["A⎓", 4], ["µA", 4], ["Hz", 5]], col = ["#fff", "#e8b01e", "#e8b01e", "#8fd0a0", "#e58a72", "#9db7e0"];
    list.forEach(([s, k], i) => { const a = -2.35 + (i * 4.7) / 9; T(s, 37 + Math.sin(a) * 31, 37 - Math.cos(a) * 31, 5, { a: "center", b: "middle", c: col[k], w: 700 }), L(37 + Math.sin(a) * 22.5, 37 - Math.cos(a) * 22.5, 37 + Math.sin(a) * 25.5, 37 - Math.cos(a) * 25.5, "#fff", 0.7); });
  });
  item("dmm_brand", 60, 8, 11, () => (T("AMBRIC", 0.5, 6.4, 7, { c: "#fff", w: 700, f: DIN, s: 0.7 }), T("88 TRUE RMS", 33, 6.2, 4, { c: "#e8b01e", w: 700, f: DIN })));
  item("dmm_icons", 58, 6, 11, () => (T("AUTO", 1, 4.4, 3.4, { c: "#171a16", w: 700 }), T("DC", 16, 4.4, 3.4, { c: "#171a16", w: 700 }), T("V", 57, 4.8, 5, { c: "#171a16", w: 700, a: "right" }), S(26, 1.6, 6, 2.6, "#171a16", 0.4), R(26.6, 2.1, 3.6, 1.6, "#171a16")));
  item("dmm_jacks", 70, 9, 9, () => { [["10A", "#fff"], ["mA µA", "#fff"], ["COM", "#fff"], ["VΩ", "#e58a72"]].forEach(([s, c_], i) => T(s, 9 + i * 17.3, 4.4, 3.8, { a: "center", c: c_, w: 700 })), T("⚠ 600 V  CAT III", 35, 8.4, 2.9, { a: "center", c: "#e8b01e", w: 700 }); });
  item("dmm_keys", 70, 5, 10, () => ["HOLD", "RANGE", "MIN MAX", "☼"].forEach((s, i) => T(s, 9 + i * 17.3, 3.6, 2.9, { a: "center", c: "#fff", w: 700 })));
  item("dmm_back", 62, 34, 6, () => { paper(62, 34, "#d9dadb", 0.8), T("AMBRIC INSTRUMENTS", 3, 6, 4, { w: 700, f: DIN }), wrap("Take the leads out before you open the case. 9 V cell. Fuses 11 A / 0.44 A, fast.", 3, 11.6, 3, 56), T("CAL DUE", 3, 27, 3, { w: 700 }), S(17, 23.4, 20, 5.4, "#333", 0.3), T("11/40", 19, 27.8, 4.6, { f: HAND, c: "#1d3b8f", w: 700 }), bars(3, 30, 30, 2.8); });
  item("co2_face", 58, 24, 9, () => (T("CO₂", 2, 8.4, 8, { c: "#fff", w: 700, f: DIN }), T("mmHg", 56, 8.4, 4.2, { c: "#fff", w: 600, a: "right", f: DIN }), T("AIRWARD  CDM-2", 2, 14.2, 3.4, { c: "#cfd6da", w: 600, f: DIN }), R(2, 17, 18, 2.4, "#47a662"), R(20.6, 17, 18, 2.4, "#e0a22a"), R(39.2, 17, 17, 2.4, "#cc3b2c"), ["0", "3", "6", "9"].forEach((s, i) => T(s, [2, 20, 39, 56][i], 23.4, 3, { c: "#cfd6da", a: i === 3 ? "right" : i ? "center" : "left", w: 600 }))));
  item("co2_label", 46, 22, 8, () => { paper(46, 22, "#f2f1ec", 0.7), T("CARBON DIOXIDE MONITOR", 2.4, 4.8, 2.8, { w: 700 }), T("S/N 1032   CAL 08/40", 2.4, 9, 2.7, { f: MONO }), bars(2.4, 10.4, 26, 5), T("Clip where you breathe.", 2.4, 19.4, 2.6), code2d(34, 9.6, 9, 12); });
  // ---- odds and ends
  item("sample_label", 66, 40, 7.5, () => { paper(66, 40, "#fbfaf6", 1), T("SAMPLE", 3, 7, 5.4, { w: 700, f: DIN }), T("LZ-LIFE SCI", 63, 6.6, 3, { a: "right", w: 700 }), ["What", "Where", "Who / when"].forEach((s, i) => (T(s, 3, 15.4 + i * 8, 2.7, { c: "#555" }), L(18, 16 + i * 8, 63, 16 + i * 8, "#888", 0.2))), T("basalt, 3 pcs", 20, 15.2, 5.6, { f: HAND, c: "#17181a", w: 700 }), T("shard L9, sun side", 20, 23.2, 5.2, { f: HAND, c: "#17181a", w: 700, max: 43 }), T("me, day 121", 20, 31.2, 5.4, { f: HAND, c: "#17181a", w: 700 }), bars(3, 34, 30, 4), T("KEEP SEALED", 63, 37.6, 3, { a: "right", w: 700, c: "#b3261d" }); });
  item("bag_card", 104, 62, 5.6, () => { paper(104, 62, "#f6f5ef", 1), R(0, 0, 104, 12, "#1f4f8a", 1), T("CARGO  0.1", 4, 9, 8, { c: "#fff", w: 700, f: DIN }), T("LZ-CTB-1147", 100, 8.6, 5, { c: "#fff", a: "right", w: 600, f: MONO }), T("CLOTHES, MIXED", 4, 22, 7.4, { w: 700, f: DIN }), T("socks (12)  ·  T-shirts (4)  ·  towels (3)", 4, 28.6, 3.9), L(4, 32, 100, 32, "#999", 0.25), T("From  NOD1 deck 4     To  NOD2 stbd", 4, 38, 3.8, { w: 500 }), T("open me first", 48, 52, 5.6, { f: MARK, c: "#1a1b1d" }), bars(4, 43, 40, 11), T("1147 0021 09", 24, 58.6, 3.2, { a: "center", f: MONO }), code2d(88, 45, 12, 14); });
  item("cloth_tag", 26, 13, 10, () => { paper(26, 13, "#f4f2ec"), T("100% cotton", 13, 5, 3.2, { a: "center" }), T("wear, then burn", 13, 9.4, 2.9, { a: "center" }); });
  item("towel_tag", 30, 15, 9, () => { paper(30, 15, "#f4f2ec"), T("HALDEN MILLS", 15, 6.4, 3.4, { a: "center", w: 700, f: DIN }), T("wash 40°   no soap", 15, 11, 2.6, { a: "center" }); });
  item("plush_tag", 20, 20, 10, () => { paper(20, 20, "#f4f2ec"), T("Wellie", 10, 9, 5.4, { a: "center", f: HAND, w: 700, c: "#24356e" }), T("first to float", 10, 14, 2.8, { a: "center", f: AV, w: 600, c: "#24356e" }); });
  item("headset_ink", 24, 24, 11, () => (C(12, 12, 10.6, "#cfd3d6", 0.35), T("CORVANE", 12, 11.6, 4, { a: "center", c: "#cfd3d6", w: 700, f: DIN, s: 0.2 }), T("QUIET 3", 12, 16, 2.7, { a: "center", c: "#cfd3d6", w: 600, f: DIN })));
  item("glasses_ink", 34, 4, 14, () => T("RIDGE & FINCH", 0.5, 3, 3, { c: "#c9b27a", w: 600, f: AV, s: 0.3 }));
  item("harp_ink", 78, 20, 10, () => (T("Meridian", 39, 11, 13, { a: "center", c: "#3c3a37", w: 600, f: "'Snell Roundhand', cursive" }), T("BLUES HARP   ·   10 HOLES   ·   PORT HALDEN", 39, 17.6, 2.9, { a: "center", c: "#3c3a37", w: 600, f: DIN, s: 0.2 })));
  item("harp_nums", 80, 5, 12, () => { for (let i = 0; i < 10; i++) T(String(i + 1), 4 + i * 8, 4, 3.8, { a: "center", c: "#3c3a37", w: 700, f: DIN }); });
  item("harp_key", 8, 8, 18, () => T("C", 4, 6.6, 7, { a: "center", c: "#3c3a37", w: 700, f: "Georgia, serif" }));
  item("spoon_ink", 30, 5, 14, () => (mark(3, 2.7, 1.5, "#55565a"), T("HARBOR", 6.4, 3.9, 3.4, { c: "#55565a", w: 700, f: DIN, s: 0.5 })));

  // ---- packing: tall ones first, on shelves; everything a little smaller until it fits
  const art = {}, pad = 6;
  items.sort((a, b) => b.h * b.px - a.h * a.px);
  let y = 0, k = 1.02, places;
  do {
    (k -= 0.02), (y = pad), (places = []);
    const shelves = [];
    for (const i of items) {
      const w = Math.round(i.w * i.px * k), h = Math.round(i.h * i.px * k);
      let s = shelves.find((q) => q.x + w + pad <= W && h <= q.h);
      if (!s) shelves.push((s = { x: pad, y, h })), (y += h + pad);
      places.push([i, s.x, s.y, w, h]), (s.x += w + pad);
    }
  } while (y > H && k > 0.5);
  for (const [i, x, y, w, h] of places) {
    g.save(), g.translate(x, y), g.beginPath(), g.rect(0, 0, w, h), g.clip(), g.scale(w / i.w, h / i.h), i.f(), g.restore();
    art[i.name] = { x, y, w, h, mm: [i.w, i.h] };
  }
  art.sheet = { w: W, h: H, used: y, k };
  const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.86)), a = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768));
  return { art, file: btoa(s) };
}

const page = await open("about:blank", { width: 800, height: 600, maxSeconds: 90 });
try {
  const r = await page.ev(`(${draw})(${W}, ${H}, ${JSON.stringify({ lake: picture("lake.png"), earth: picture("earth.png") })})`);
  const data = Buffer.from(r.file, "base64");
  writeFileSync(new URL("../public/station/props.webp", import.meta.url), data);
  writeFileSync(join(work, "art.json"), JSON.stringify(r.art));
  console.log(`[props] ${Object.keys(r.art).length - 1} prints, sheet used to ${r.art.sheet.used} of ${H} at ${r.art.sheet.k.toFixed(2)}, ${(data.length / 1024).toFixed(0)} KB`);
} finally {
  await page.close();
}
