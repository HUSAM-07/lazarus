import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace } from "three";

/**
 * One 2048² texture for the whole station interior, drawn procedurally on a
 * canvas: 32 rack fronts (256×352), 256 location labels (128×16) and 48
 * surface tiles (128×128). Everything inside shares it, so a module is a
 * handful of draw calls no matter how much is in it.
 *
 * It is drawn a piece at a time (`steps()` yields after each piece) while the
 * hatch procedure runs, so building it never costs a frame more than a few
 * milliseconds, and it is never drawn at all if nobody goes aboard.
 */

export const ATLAS = 2048;
const RACK_W = 256;
const RACK_H = 352;
const LABEL_Y = 1408;
const LABEL_W = 128;
const LABEL_H = 16;
const TILE_Y = 1664;
const TILE = 128;

/** UV rectangle: u0, v0 (bottom-left), u1, v1 (top-right). */
export type UV = [number, number, number, number];

const rect = (x: number, y: number, w: number, h: number, inset = 1.5): UV => [
  (x + inset) / ATLAS,
  1 - (y + h - inset) / ATLAS,
  (x + w - inset) / ATLAS,
  1 - (y + inset) / ATLAS,
];

/** Rack fronts, in atlas order (each name is one 256×352 design). */
export const RACKS = [
  "stow-a", "stow-b", "stow-c", "stow-d", "express-a", "express-b", "express-c", "sys-a",
  "sys-b", "sys-c", "cq", "msg", "cdra", "ogs", "wrs", "whc",
  "galley", "melfi", "eps", "fsl", "biolab", "jem-a", "jem-b", "rs-panel-a",
  "rs-panel-b", "rs-store", "rs-control", "rs-cabin", "rs-asu", "worf", "ared", "emu",
] as const;
export type RackName = (typeof RACKS)[number];

/** Surface tiles. */
export const TILES = [
  "panel", "standoff", "bulkhead", "rs-wall", "rs-floor", "rs-ceiling", "hatch-us", "hatch-rs",
  "light", "laptop", "bag-white", "bag-blue", "rail", "cable", "metal", "fabric",
  "hazard", "rs-screen", "glass", "sleep", "vent", "dark", "frame", "netting",
  "laptop-eps", "laptop-eclss", "laptop-sum", "foam", "pfe", "pba", "light-off", "warn-panel",
  "glow-green", "glow-amber", "glow-red", "kapton", "white", "label-blank", "screen-cam", "bag-food",
] as const;
export type TileName = (typeof TILES)[number];

export function rackUV(name: RackName): UV {
  const i = RACKS.indexOf(name);
  return rect((i % 8) * RACK_W, Math.floor(i / 8) * RACK_H, RACK_W, RACK_H, 2);
}
export function tileUV(name: TileName): UV {
  const i = TILES.indexOf(name);
  return rect((i % 16) * TILE, TILE_Y + Math.floor(i / 16) * TILE, TILE, TILE);
}

/** Location labels: allocated as the builder asks for them, drawn as the atlas is built. */
export class Labels {
  private texts: string[] = [];
  /** Set by the atlas once it's drawn: labels asked for later are drawn on the spot. */
  onLate: ((text: string, i: number) => void) | null = null;
  /** UV of a label strip for `text` (≤ 256 labels; later ones reuse the blank tile). */
  uv(text: string): UV {
    let i = this.texts.indexOf(text);
    if (i < 0 && this.texts.length < 256) {
      i = this.texts.push(text) - 1;
      this.onLate?.(text, i);
    }
    if (i < 0) return tileUV("label-blank");
    return rect((i % 16) * LABEL_W, LABEL_Y + Math.floor(i / 16) * LABEL_H, LABEL_W, LABEL_H, 0.5);
  }
  get all() {
    return this.texts;
  }
}

// ------------------------------------------------------------------ drawing

type G = CanvasRenderingContext2D;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function grime(g: G, x: number, y: number, w: number, h: number, n = 40, a = 0.05) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(60,55,50,${rnd() * a})`;
    g.fillRect(x + rnd() * w, y + rnd() * h, 2 + rnd() * 18, 1 + rnd() * 4);
  }
}
function text(g: G, s: string, x: number, y: number, size: number, color = "#1a1d22", weight = 600, align: CanvasTextAlign = "left") {
  g.font = `${weight} ${size}px "Helvetica Neue", Arial, sans-serif`;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillText(s, x, y);
}
function screw(g: G, x: number, y: number) {
  g.fillStyle = "#8e949b";
  g.beginPath();
  g.arc(x, y, 2.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#4b5056";
  g.fillRect(x - 1.6, y - 0.4, 3.2, 0.8);
}
function frame(g: G, x: number, y: number, w: number, h: number, fill: string, edge = "#8b9096") {
  g.fillStyle = edge;
  g.fillRect(x, y, w, h);
  g.fillStyle = fill;
  g.fillRect(x + 3, y + 3, w - 6, h - 6);
}
/** A Nomex cargo transfer bag, strapped, with its contents label. */
function bag(g: G, x: number, y: number, w: number, h: number, color: string, label: string) {
  const grad = g.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, color);
  grad.addColorStop(1, shade(color, -18));
  g.fillStyle = grad;
  g.beginPath();
  g.roundRect(x, y, w, h, 8);
  g.fill();
  g.strokeStyle = "rgba(0,0,0,0.18)";
  g.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    g.beginPath();
    g.moveTo(x + 4, y + (h * i) / 4 + (rnd() - 0.5) * 4);
    g.quadraticCurveTo(x + w / 2, y + (h * i) / 4 + (rnd() - 0.5) * 8, x + w - 4, y + (h * i) / 4);
    g.stroke();
  }
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.fillRect(x + w * 0.18, y + h * 0.18, w * 0.64, Math.min(26, h * 0.3));
  text(g, label, x + w / 2, y + h * 0.18 + Math.min(13, h * 0.15), 9, "#20242a", 700, "center");
  g.fillStyle = "#3d4a5c";
  g.fillRect(x + w * 0.1, y - 2, 6, h + 4);
  g.fillRect(x + w * 0.9 - 6, y - 2, 6, h + 4);
}
function shade(hex: string, d: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, v + d));
  return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
}
function locker(g: G, x: number, y: number, w: number, h: number, label: string) {
  frame(g, x, y, w, h, "#d9dbd7", "#7f858c");
  for (const [sx, sy] of [[6, 6], [w - 6, 6], [6, h - 6], [w - 6, h - 6]]) screw(g, x + sx, y + sy);
  g.fillStyle = "#9aa0a6";
  g.fillRect(x + w / 2 - 14, y + h / 2 - 3, 28, 6);
  text(g, label, x + 10, y + 13, 8, "#33383e", 600);
}
function grille(g: G, x: number, y: number, w: number, h: number) {
  g.fillStyle = "#30353b";
  g.fillRect(x, y, w, h);
  g.fillStyle = "#5a6068";
  for (let yy = y + 3; yy < y + h - 2; yy += 5) g.fillRect(x + 3, yy, w - 6, 2);
}
function screen(g: G, x: number, y: number, w: number, h: number, hue: "green" | "blue" | "amber") {
  g.fillStyle = "#0b0f14";
  g.fillRect(x, y, w, h);
  const c = hue === "green" ? "#5de38c" : hue === "amber" ? "#ffb347" : "#7fc4ff";
  g.strokeStyle = c;
  g.fillStyle = c;
  g.lineWidth = 1;
  for (let i = 0; i < 5; i++) g.fillRect(x + 6, y + 8 + i * ((h - 12) / 5), (w - 12) * (0.3 + rnd() * 0.6), 2);
}
function cable(g: G, x0: number, y0: number, x1: number, y1: number, color = "#16181b") {
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x0, y0);
  g.bezierCurveTo(x0 + (rnd() - 0.5) * 60, y0 + 40, x1 + (rnd() - 0.5) * 60, y1 - 40, x1, y1);
  g.stroke();
}

/** One 256×352 rack front at (x, y). */
function drawRack(g: G, name: RackName, x: number, y: number) {
  const W = RACK_W, H = RACK_H;
  seed = 1000 + RACKS.indexOf(name) * 97;
  g.save();
  g.beginPath();
  g.rect(x, y, W, H);
  g.clip();
  // Rack frame: the ISPR's posts and the seat-track edges.
  g.fillStyle = "#c9ccc8";
  g.fillRect(x, y, W, H);
  g.fillStyle = "#9da3a9";
  g.fillRect(x, y, 10, H);
  g.fillRect(x + W - 10, y, 10, H);
  for (let i = 0; i < 22; i++) {
    g.fillStyle = "#6d737a";
    g.fillRect(x + 3, y + 8 + i * 16, 4, 3);
    g.fillRect(x + W - 7, y + 8 + i * 16, 4, 3);
  }
  const ix = x + 14, iy = y + 8, iw = W - 28, ih = H - 16;
  const stowLabels = ["FOOD BAG 12", "CLOTHING", "HYGIENE", "SPARES EPS", "TOWELS", "IMV SPARES", "CTB 1.0 HTV", "CREW PREF", "ISS MED KIT", "CHECKOUT", "FILTERS", "TOOLS IVA"];
  switch (name) {
    case "stow-a":
    case "stow-b":
    case "stow-c":
    case "stow-d": {
      // Cargo transfer bags packed into the rack, held by bungees and a net.
      const cols = name === "stow-a" ? 2 : name === "stow-b" ? 3 : 2;
      const rows = name === "stow-c" ? 5 : 4;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const bw = iw / cols - 4, bh = ih / rows - 5;
          const col = rnd() < 0.7 ? "#e8e6df" : rnd() < 0.5 ? "#9fb7d6" : "#d9c9a3";
          bag(g, ix + c * (iw / cols) + 2, iy + r * (ih / rows) + 2, bw, bh, col, stowLabels[Math.floor(rnd() * stowLabels.length)]);
        }
      if (name !== "stow-a") {
        g.strokeStyle = "rgba(40,48,60,0.55)";
        g.lineWidth = 1.5;
        for (let i = 0; i < 9; i++) {
          g.beginPath();
          g.moveTo(ix + (i * iw) / 8, iy);
          g.lineTo(ix + (i * iw) / 8 + 18, iy + ih);
          g.stroke();
        }
      }
      for (const yy of [0.33, 0.66]) {
        g.fillStyle = "#2b4f8a";
        g.fillRect(ix - 4, iy + ih * yy, iw + 8, 5);
      }
      break;
    }
    case "express-a":
    case "express-b":
    case "express-c": {
      // EXPRESS rack: middeck lockers and ISIS drawers, a laptop and patch panel.
      text(g, "EXPRESS RACK " + (RACKS.indexOf(name) - 3), ix + 4, iy + 10, 11, "#1b2a44", 800);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) locker(g, ix + c * (iw / 2) + 2, iy + 24 + r * 62, iw / 2 - 4, 58, `MDL ${r * 2 + c + 1}`);
      for (let i = 0; i < 2; i++) {
        frame(g, ix + 2, iy + 276 + i * 28, iw - 4, 24, "#cfd3d6");
        g.fillStyle = "#555b62";
        g.fillRect(ix + iw / 2 - 20, iy + 286 + i * 28, 40, 4);
      }
      if (name !== "express-c") screen(g, ix + iw - 74, iy + 30, 62, 40, "blue");
      for (let i = 0; i < 5; i++) cable(g, ix + 20 + i * 30, iy + 260, ix + 30 + i * 34, iy + ih);
      break;
    }
    case "sys-a":
    case "sys-b":
    case "sys-c":
    case "eps":
    case "cdra":
    case "ogs":
    case "wrs": {
      // Systems racks: closed-out panels, ventilation, fluid QDs, caution labels.
      const title = { "sys-a": "TCS MTL PUMP", "sys-b": "ECLSS AVIONICS", "sys-c": "CMG / GNC MDM", eps: "EPS · RPCM", cdra: "CDRA", ogs: "OGS · O₂ GEN", wrs: "WRS · H₂O RECOVERY" }[name];
      frame(g, ix, iy, iw, ih, "#dedfda", "#868c92");
      text(g, title, ix + 10, iy + 16, 13, "#152238", 800);
      grille(g, ix + 12, iy + 34, iw - 24, 46);
      for (let r = 0; r < 3; r++) {
        frame(g, ix + 10, iy + 92 + r * 70, iw - 20, 62, "#e6e7e3", "#9399a0");
        for (const [sx, sy] of [[8, 8], [iw - 28, 8], [8, 52], [iw - 28, 52]]) screw(g, ix + 10 + sx, iy + 92 + r * 70 + sy);
      }
      if (name === "eps") {
        // Remote power controller module: a row of RPC status LEDs and the trip indicators.
        for (let i = 0; i < 18; i++) {
          g.fillStyle = i % 7 === 3 ? "#ffb347" : "#5de38c";
          g.beginPath();
          g.arc(ix + 24 + (i % 9) * 22, iy + 112 + Math.floor(i / 9) * 22, 5, 0, Math.PI * 2);
          g.fill();
        }
        text(g, "RPCM LA1A3A", ix + 20, iy + 170, 11, "#152238", 700);
      }
      if (name === "cdra" || name === "ogs" || name === "wrs") {
        for (let i = 0; i < 4; i++) {
          g.fillStyle = ["#2b6cb0", "#c53030", "#2f855a", "#b7791f"][i];
          g.beginPath();
          g.arc(ix + 30 + i * 52, iy + 316, 9, 0, Math.PI * 2);
          g.fill();
        }
        text(g, name === "cdra" ? "BED 1   BED 2   AIR SAVE" : name === "ogs" ? "H₂ VENT · DO NOT OPEN" : "UPA · WPA", ix + 14, iy + 296, 10, "#2a2f36", 700);
      }
      g.fillStyle = "#f2c230";
      g.fillRect(ix + 10, iy + ih - 18, 80, 12);
      text(g, "CAUTION", ix + 14, iy + ih - 12, 9, "#111", 800);
      for (let i = 0; i < 3; i++) cable(g, ix + 40 + i * 50, iy + 80, ix + 60 + i * 40, iy + ih, i === 1 ? "#a53030" : "#16181b");
      break;
    }
    case "cq": {
      // Crew quarters: a soft white door with a zip, a name tag and a personal touch or two.
      frame(g, ix, iy, iw, ih, "#f0efe9", "#a0a5aa");
      g.strokeStyle = "#8d9297";
      g.lineWidth = 2;
      g.strokeRect(ix + 16, iy + 16, iw - 32, ih - 32);
      g.setLineDash([3, 3]);
      g.strokeRect(ix + 22, iy + 22, iw - 44, ih - 44);
      g.setLineDash([]);
      g.fillStyle = "#24476e";
      g.fillRect(ix + iw / 2 - 40, iy + 40, 80, 22);
      text(g, "CREW QTRS", ix + iw / 2, iy + 51, 10, "#fff", 700, "center");
      g.fillStyle = "#e8d7b0";
      g.fillRect(ix + 40, iy + 120, 60, 44);
      g.fillStyle = "#9cc3e8";
      g.fillRect(ix + 120, iy + 130, 50, 70);
      grille(g, ix + iw / 2 - 30, iy + ih - 70, 60, 30);
      break;
    }
    case "msg":
    case "fsl":
    case "biolab": {
      // Science: the glovebox's window and glove ports, or a facility front.
      frame(g, ix, iy, iw, ih, "#d4d8da", "#7c8288");
      text(g, name === "msg" ? "MICROGRAVITY SCIENCE GLOVEBOX" : name === "fsl" ? "FLUID SCIENCE LABORATORY" : "BIOLAB", ix + 8, iy + 14, 9, "#152238", 800);
      g.fillStyle = "#16202a";
      g.fillRect(ix + 16, iy + 40, iw - 32, 130);
      g.fillStyle = "rgba(140,190,230,0.25)";
      g.fillRect(ix + 20, iy + 44, iw - 40, 40);
      if (name === "msg") for (const cx of [ix + iw * 0.3, ix + iw * 0.7]) {
        g.fillStyle = "#e1e3e0";
        g.beginPath();
        g.arc(cx, iy + 140, 22, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#24292f";
        g.beginPath();
        g.arc(cx, iy + 140, 15, 0, Math.PI * 2);
        g.fill();
      }
      else for (let i = 0; i < 6; i++) screen(g, ix + 24 + (i % 3) * 64, iy + 60 + Math.floor(i / 3) * 56, 54, 44, i % 2 ? "green" : "blue");
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) locker(g, ix + 6 + c * (iw / 2), iy + 186 + r * 74, iw / 2 - 12, 68, `L${r * 2 + c + 1}`);
      break;
    }
    case "jem-a":
    case "jem-b": {
      frame(g, ix, iy, iw, ih, "#e3e2dc", "#888d93");
      text(g, name === "jem-a" ? "SAIBO" : "RYUTAI", ix + 10, iy + 16, 14, "#7a1f1f", 800);
      for (let r = 0; r < 5; r++) frame(g, ix + 8, iy + 34 + r * 60, iw - 16, 54, r % 2 ? "#d9dcdb" : "#ececE6".toLowerCase(), "#9aa0a5");
      screen(g, ix + 20, iy + 44, 90, 34, "green");
      break;
    }
    case "melfi": {
      frame(g, ix, iy, iw, ih, "#cfd6de", "#7d848b");
      text(g, "MELFI −80 °C", ix + 10, iy + 16, 13, "#13304f", 800);
      for (let r = 0; r < 4; r++) {
        g.fillStyle = "#e9edf1";
        g.beginPath();
        g.roundRect(ix + 14, iy + 36 + r * 76, iw - 28, 68, 10);
        g.fill();
        g.fillStyle = "#56606a";
        g.fillRect(ix + iw / 2 - 18, iy + 66 + r * 76, 36, 8);
      }
      screen(g, ix + iw - 70, iy + 6, 56, 22, "green");
      break;
    }
    case "galley": {
      frame(g, ix, iy, iw, ih, "#e7e5df", "#8d9298");
      text(g, "GALLEY · FOOD WARMER", ix + 10, iy + 16, 11, "#152238", 800);
      frame(g, ix + 14, iy + 34, iw - 28, 70, "#c8ccd0");
      for (let i = 0; i < 4; i++) g.fillRect(ix + 24 + i * 52, iy + 58, 40, 4);
      g.fillStyle = "#2a5d9a";
      g.fillRect(ix + 20, iy + 120, 50, 30);
      text(g, "H₂O HOT", ix + 45, iy + 135, 8, "#fff", 700, "center");
      g.fillStyle = "#4a8bd6";
      g.fillRect(ix + 80, iy + 120, 50, 30);
      text(g, "AMBIENT", ix + 105, iy + 135, 8, "#fff", 700, "center");
      for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
        const col = ["#e9c46a", "#f4a261", "#e76f51", "#90be6d", "#ffffff"][(r + c) % 5];
        g.fillStyle = col;
        g.fillRect(ix + 14 + c * 44, iy + 170 + r * 40, 38, 32);
        g.fillStyle = "rgba(0,0,0,0.25)";
        g.fillRect(ix + 18 + c * 44, iy + 176 + r * 40, 30, 4);
      }
      break;
    }
    case "whc": {
      // The toilet: a privacy curtain, the funnel hose and the handholds.
      frame(g, ix, iy, iw, ih, "#ececE6".toLowerCase(), "#8d9298");
      text(g, "WHC", ix + 10, iy + 16, 14, "#152238", 800);
      g.fillStyle = "#dfe3e6";
      g.fillRect(ix + 20, iy + 40, iw - 40, 180);
      g.fillStyle = "#f4d35e";
      g.beginPath();
      g.arc(ix + iw / 2, iy + 120, 30, 0, Math.PI * 2);
      g.fill();
      cable(g, ix + iw / 2, iy + 150, ix + 40, iy + 300, "#e0b100");
      g.fillStyle = "#2a6f97";
      g.fillRect(ix + 8, iy + 240, iw - 16, 90);
      for (let i = 0; i < 8; i++) {
        g.fillStyle = "rgba(255,255,255,0.15)";
        g.fillRect(ix + 8 + i * 28, iy + 240, 2, 90);
      }
      break;
    }
    case "worf":
    case "ared":
    case "emu": {
      // Behind 3D hardware: a dim close-out panel the props stand in front of.
      frame(g, ix, iy, iw, ih, "#cfd1cd", "#868c92");
      text(g, name === "worf" ? "WORF · NADIR WINDOW" : name === "ared" ? "ARED" : "EMU DON/DOFF", ix + 10, iy + 16, 12, "#152238", 800);
      grille(g, ix + 12, iy + ih - 50, iw - 24, 36);
      break;
    }
    default: {
      // Russian segment: beige and green panels, Cyrillic stencils, hand-painted feel.
      const rs = name as string;
      g.fillStyle = rs === "rs-store" ? "#cbbf9c" : rs === "rs-cabin" ? "#d4cbb0" : "#d9cfb2";
      g.fillRect(x, y, W, H);
      g.fillStyle = "#b9ae8e";
      g.fillRect(x, y, 6, H);
      g.fillRect(x + W - 6, y, 6, H);
      const ru = { "rs-panel-a": "ПАНЕЛЬ 210", "rs-panel-b": "ПАНЕЛЬ 305", "rs-store": "УКЛАДКА 12", "rs-control": "ПОСТ 1", "rs-cabin": "КАЮТА", "rs-asu": "АСУ" }[rs] ?? "ИСС";
      if (rs === "rs-control") {
        frame(g, ix, iy + 30, iw, 120, "#3a4a3a", "#7c7a6a");
        for (let i = 0; i < 3; i++) screen(g, ix + 10 + i * 72, iy + 44, 62, 46, "green");
        for (let i = 0; i < 24; i++) {
          g.fillStyle = i % 5 ? "#c9c3a6" : "#d9472b";
          g.fillRect(ix + 12 + (i % 12) * 18, iy + 104 + Math.floor(i / 12) * 18, 12, 12);
        }
      } else if (rs === "rs-cabin") {
        frame(g, ix + 10, iy + 10, iw - 20, ih - 20, "#e2dbc4", "#a89f82");
        g.fillStyle = "#8fb0c9";
        g.fillRect(ix + 40, iy + 60, 50, 36);
        g.fillStyle = "#c9a14a";
        g.fillRect(ix + 110, iy + 70, 40, 54);
      } else
        for (let r = 0; r < 4; r++) {
          frame(g, ix + 4, iy + 8 + r * 82, iw - 8, 76, rs === "rs-store" ? "#bfb390" : "#e0d7bc", "#a69c7d");
          g.fillStyle = "#6f6a58";
          g.fillRect(ix + iw / 2 - 16, iy + 40 + r * 82, 32, 6);
          for (const [sx, sy] of [[10, 10], [iw - 18, 10], [10, 66], [iw - 18, 66]]) screw(g, ix + 4 + sx, iy + 8 + r * 82 + sy);
        }
      text(g, ru, ix + 10, iy + ih - 12, 13, "#3b3a30", 700);
      if (rs === "rs-store") for (let i = 0; i < 3; i++) bag(g, ix + 12 + i * 70, iy + 200, 62, 50, "#e8e6df", "ЕДА");
      break;
    }
  }
  grime(g, x, y, W, H);
  g.restore();
}

function drawTile(g: G, name: TileName, x: number, y: number) {
  const T = TILE;
  seed = 5000 + TILES.indexOf(name) * 31;
  g.save();
  g.beginPath();
  g.rect(x, y, T, T);
  g.clip();
  const fill = (c: string) => ((g.fillStyle = c), g.fillRect(x, y, T, T));
  switch (name) {
    case "panel":
      fill("#e4e4df");
      g.strokeStyle = "#a9adb1";
      g.strokeRect(x + 2, y + 2, T - 4, T - 4);
      for (const [sx, sy] of [[8, 8], [T - 8, 8], [8, T - 8], [T - 8, T - 8]]) screw(g, x + sx, y + sy);
      break;
    case "standoff":
      fill("#c6cacd");
      g.fillStyle = "#9ea4aa";
      for (let i = 0; i < 4; i++) g.fillRect(x + 8 + i * 30, y, 3, T);
      g.fillStyle = "#e7e8e4";
      g.fillRect(x, y + T * 0.42, T, 18);
      break;
    case "bulkhead":
      fill("#d7d9d6");
      g.strokeStyle = "#9aa0a5";
      g.lineWidth = 2;
      g.strokeRect(x + 6, y + 6, T - 12, T - 12);
      for (let i = 0; i < 8; i++) screw(g, x + 12 + i * 15, y + 12);
      break;
    case "rs-wall":
      fill("#d6cba9");
      g.strokeStyle = "#a99f80";
      g.strokeRect(x + 3, y + 3, T - 6, T - 6);
      break;
    case "rs-floor":
      fill("#56604f");
      g.fillStyle = "#4a5345";
      for (let i = 0; i < 8; i++) g.fillRect(x, y + i * 16, T, 2);
      break;
    case "rs-ceiling":
      fill("#ece6d2");
      break;
    case "hatch-us":
      fill("#c4c8cb");
      g.fillStyle = "#e6e7e3";
      g.beginPath();
      g.roundRect(x + 8, y + 8, T - 16, T - 16, 14);
      g.fill();
      g.fillStyle = "#1a2430";
      g.beginPath();
      g.arc(x + T / 2, y + T * 0.34, 13, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#3a4048";
      g.fillRect(x + T / 2 - 30, y + T * 0.66, 60, 10);
      g.fillStyle = "#d24a3a";
      g.fillRect(x + T * 0.74, y + T * 0.54, 12, 12);
      break;
    case "hatch-rs":
      fill("#bdb59a");
      g.fillStyle = "#cfc7aa";
      g.beginPath();
      g.arc(x + T / 2, y + T / 2, T * 0.44, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#6f6a58";
      g.lineWidth = 5;
      g.beginPath();
      g.arc(x + T / 2, y + T / 2, T * 0.2, 0, Math.PI * 2);
      g.stroke();
      break;
    case "light":
      fill("#fffaf0");
      g.fillStyle = "#f3eee2";
      for (let i = 0; i < 6; i++) g.fillRect(x, y + i * 22, T, 3);
      break;
    case "light-off":
      fill("#9a9b98");
      break;
    case "laptop":
    case "laptop-eps":
    case "laptop-eclss":
    case "laptop-sum": {
      fill("#0d1824");
      g.fillStyle = "#1d3a5a";
      g.fillRect(x, y, T, 12);
      const hue = name === "laptop-eps" ? "#ffb347" : name === "laptop-eclss" ? "#5de38c" : "#7fc4ff";
      g.fillStyle = hue;
      for (let i = 0; i < 7; i++) g.fillRect(x + 8, y + 20 + i * 14, 20 + rnd() * 90, 4);
      g.strokeStyle = hue;
      g.strokeRect(x + 70, y + 60, 50, 50);
      break;
    }
    case "bag-white":
      bag(g, x + 2, y + 2, T - 4, T - 4, "#e8e6df", "CTB");
      break;
    case "bag-blue":
      bag(g, x + 2, y + 2, T - 4, T - 4, "#9fb7d6", "M-01");
      break;
    case "bag-food":
      bag(g, x + 2, y + 2, T - 4, T - 4, "#e9c46a", "FOOD");
      break;
    case "rail":
      fill("#7e8f9f");
      g.fillStyle = "#9fb0bf";
      g.fillRect(x, y + 20, T, 20);
      break;
    case "cable":
      fill("#17191c");
      break;
    case "metal":
      fill("#9aa1a8");
      break;
    case "fabric":
      fill("#2d4f7c");
      break;
    case "hazard":
      fill("#f2c230");
      g.fillStyle = "#111";
      for (let i = -4; i < 8; i++) {
        g.beginPath();
        g.moveTo(x + i * 24, y + T);
        g.lineTo(x + i * 24 + 12, y + T);
        g.lineTo(x + i * 24 + 12 + T, y);
        g.lineTo(x + i * 24 + T, y);
        g.fill();
      }
      break;
    case "rs-screen":
      screen(g, x, y, T, T, "green");
      break;
    case "screen-cam":
      fill("#0b0f14");
      g.strokeStyle = "#7fc4ff";
      g.strokeRect(x + 30, y + 30, T - 60, T - 60);
      g.beginPath();
      g.moveTo(x + T / 2, y + 20);
      g.lineTo(x + T / 2, y + T - 20);
      g.moveTo(x + 20, y + T / 2);
      g.lineTo(x + T - 20, y + T / 2);
      g.stroke();
      break;
    case "glass":
      fill("#0a1016");
      break;
    case "sleep":
      fill("#3e6f9e");
      g.fillStyle = "#335d86";
      for (let i = 0; i < 6; i++) g.fillRect(x, y + i * 22, T, 6);
      break;
    case "vent":
      grille(g, x, y, T, T);
      break;
    case "dark":
      fill("#25292e");
      break;
    case "frame":
      fill("#8c9298");
      break;
    case "netting":
      fill("#c9ccc8");
      g.strokeStyle = "#3d4a5c";
      for (let i = 0; i < 10; i++) {
        g.beginPath();
        g.moveTo(x + i * 14, y);
        g.lineTo(x + i * 14 + T / 2, y + T);
        g.moveTo(x + i * 14, y + T);
        g.lineTo(x + i * 14 + T / 2, y);
        g.stroke();
      }
      break;
    case "foam":
      fill("#d8cfa8");
      break;
    case "pfe":
      fill("#c0392b");
      text(g, "PFE", x + T / 2, y + T / 2, 30, "#fff", 800, "center");
      break;
    case "pba":
      fill("#2f6db5");
      text(g, "PBA", x + T / 2, y + T / 2, 30, "#fff", 800, "center");
      break;
    case "warn-panel":
      fill("#20262d");
      for (let i = 0; i < 4; i++) {
        g.fillStyle = ["#d63a2f", "#f2a32c", "#f2d12c", "#7fc4ff"][i];
        g.fillRect(x + 10 + i * 28, y + 40, 22, 22);
      }
      text(g, "C&W", x + T / 2, y + 20, 16, "#e6e6e6", 800, "center");
      break;
    case "glow-green":
      fill("#5de38c");
      break;
    case "glow-amber":
      fill("#ffb347");
      break;
    case "glow-red":
      fill("#ff4d3a");
      break;
    case "kapton":
      fill("#c98a2e");
      break;
    case "white":
      fill("#ffffff");
      break;
    case "label-blank":
      fill("#f5f5f0");
      break;
  }
  if (["panel", "standoff", "bulkhead", "rs-wall", "rs-floor", "rail", "metal"].includes(name)) grime(g, x, y, T, T, 14, 0.06);
  g.restore();
}

function drawLabel(g: G, s: string, i: number) {
  const x = (i % 16) * LABEL_W, y = LABEL_Y + Math.floor(i / 16) * LABEL_H;
  g.fillStyle = "#f6f5ef";
  g.fillRect(x, y, LABEL_W, LABEL_H);
  g.fillStyle = "#2c3a4f";
  g.fillRect(x, y, 4, LABEL_H);
  text(g, s, x + LABEL_W / 2 + 2, y + LABEL_H / 2 + 0.5, 11, "#14181d", 700, "center");
}

export class InteriorAtlas {
  readonly canvas = document.createElement("canvas");
  readonly texture: CanvasTexture;
  ready = false;
  private g: G;

  constructor(readonly labels: Labels) {
    this.canvas.width = this.canvas.height = ATLAS;
    this.g = this.canvas.getContext("2d")!;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.texture.minFilter = LinearMipmapLinearFilter;
  }

  private started = false;

  /**
   * Draw the atlas a piece at a time; the caller runs steps until its frame
   * budget is spent. Shared by every interior: a second caller just waits.
   */
  *steps(): Generator<void> {
    if (this.started) {
      while (!this.ready) yield;
      return;
    }
    this.started = true;
    const g = this.g;
    g.fillStyle = "#c9ccc8";
    g.fillRect(0, 0, ATLAS, ATLAS);
    for (let i = 0; i < TILES.length; i++) {
      drawTile(g, TILES[i], (i % 16) * TILE, TILE_Y + Math.floor(i / 16) * TILE);
      if (i % 6 === 5) yield;
    }
    for (let i = 0; i < RACKS.length; i++) {
      drawRack(g, RACKS[i], (i % 8) * RACK_W, Math.floor(i / 8) * RACK_H);
      yield;
    }
    const all = this.labels.all;
    for (let i = 0; i < all.length; i++) {
      drawLabel(g, all[i], i);
      if (i % 24 === 23) yield;
    }
    this.texture.needsUpdate = true;
    this.ready = true;
    this.labels.onLate = (t, i) => {
      drawLabel(g, t, i);
      this.texture.needsUpdate = true;
    };
  }
}

let kit: { labels: Labels; atlas: InteriorAtlas } | null = null;
/** The one atlas every interior draws from (Harbor's modules, the lunar habitat). */
export function interiorKit() {
  if (!kit) {
    const labels = new Labels();
    kit = { labels, atlas: new InteriorAtlas(labels) };
  }
  return kit;
}
