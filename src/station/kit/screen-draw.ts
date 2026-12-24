/** What pages of displays are drawn with: colours, faces and a few habits of the station's software. Used by screens.ts, screens-ru.ts and screens-living.ts. */
export type Page = [x: number, y: number, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void];
export const MONO = (s: number, b = 500) => `${b} ${s}px Menlo, Consolas, monospace`, SANS = (s: number, b = 600) => `${b} ${s}px "Helvetica Neue", Arial, sans-serif`;
export const G = "#6fe39a", C = "#8fd3ff", A = "#ffc659", W = "#e8edf0", D = "#7d8a92";

export const text = (g: CanvasRenderingContext2D, t: string, x: number, y: number, font: string, c = W, align: CanvasTextAlign = "left") => { g.font = font; g.fillStyle = c; g.textAlign = align; g.textBaseline = "middle"; g.fillText(t, x, y); };
export const wave = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string, f: (t: number) => number, lw = 2) => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); for (let i = 0; i <= 160; i++) g[i ? "lineTo" : "moveTo"](x + (w * i) / 160, y + h * (1 - f(i / 160))); g.stroke(); };
export const grid = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, nx: number, ny: number) => { g.strokeStyle = "#ffffff22"; g.lineWidth = 1; for (let i = 0; i <= nx; i++) g.strokeRect(x + (w * i) / nx, y, 0.01, h); for (let i = 0; i <= ny; i++) g.strokeRect(x, y + (h * i) / ny, w, 0.01); };
export const rnd = (i: number) => { const s = Math.sin(i * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };

/** A laptop's desktop: a window with a title bar over a dull blue ground. */
export function desk(g: CanvasRenderingContext2D, w: number, h: number, title: string) {
  g.fillStyle = "#33506b"; g.fillRect(0, 0, w, h);
  g.fillStyle = "#c9cdcf"; g.fillRect(16, 14, w - 32, h - 62);
  g.fillStyle = "#26486f"; g.fillRect(19, 17, w - 38, 30);
  text(g, title, 30, 33, SANS(17), "#fff"); text(g, "GMT 357/14:22:08", w - 30, 33, MONO(16, 700), "#dfe9f2", "right");
  g.fillStyle = "#b4b9bc"; g.fillRect(0, h - 40, w, 40);
  ["Task", "C&W", "EPS", "ECLSS", "CDH", "PROC"].forEach((t, i) => { g.fillStyle = i === 1 ? "#d8d25a" : "#d4d8da"; g.fillRect(12 + i * 106, h - 34, 98, 28); text(g, t, 61 + i * 106, h - 19, SANS(15), "#1b2024", "center"); });
  text(g, "LAB PCS 2", w - 14, h - 19, SANS(15), "#1b2024", "right");
}
export const field = (g: CanvasRenderingContext2D, k: string, v: string, x: number, y: number, c = "#0c5a2a") => { text(g, k, x, y, SANS(15, 500), "#20262b"); g.fillStyle = "#f4f6f6"; g.fillRect(x + 128, y - 12, 92, 24); g.strokeStyle = "#8a9195"; g.lineWidth = 1; g.strokeRect(x + 128, y - 12, 92, 24); text(g, v, x + 214, y, MONO(16, 700), c, "right"); };
export const small = (g: CanvasRenderingContext2D, w: number, h: number, title: string, c = C) => { g.fillStyle = "#070b0e"; g.fillRect(0, 0, w, h); g.fillStyle = "#13222c"; g.fillRect(0, 0, w, 44); text(g, title, 14, 23, SANS(23), c); text(g, "14:22", w - 14, 23, MONO(21, 700), W, "right"); };
