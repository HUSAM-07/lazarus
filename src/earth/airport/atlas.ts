import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from "three";

/** Every word on the field, drawn once into one mask: signs, liveries, stencils. */
export interface Word {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Width over height of the whole box, and that height over the capitals'. */
  aspect: number;
  tall: number;
}
const STYLES = [
  '700 {} "Helvetica Neue", Helvetica, Arial, sans-serif',
  // Stencils and big lettering.
  '900 {} "Arial Black", "Helvetica Neue", Arial, sans-serif',
  // Liveries.
  'italic 600 {} "Avenir Next", "Gill Sans", "Helvetica Neue", Arial, sans-serif',
];
const W = 2048, H = 2048, PX = 78;

export class Atlas {
  private canvas = document.createElement("canvas");
  private g: CanvasRenderingContext2D;
  private words = new Map<string, Word>();
  private x = 4;
  private y = 4;
  private map: CanvasTexture | null = null;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext("2d")!;
    this.g.fillStyle = "#000";
    this.g.fillRect(0, 0, W, H);
    this.g.fillStyle = this.g.strokeStyle = "#fff";
    this.g.textBaseline = "alphabetic";
  }

  /** `^`, `<`, `>`: arrows; `*`: the Lazarus badge. */
  word(text: string, style = 0): Word {
    const key = `${style}|${text}`, had = this.words.get(key);
    if (had) return had;
    const { g } = this, cap = PX * 0.72, h = Math.round(PX * 1.12), base = h * 0.79;
    g.font = STYLES[style].replace("{}", `${PX}px`);
    const symbol = text.length === 1 && "^<>*".includes(text), w = Math.ceil(symbol ? h * (text === "*" ? 1 : 0.86) : g.measureText(text).width + 8);
    if (this.x + w + 6 > W) (this.x = 4), (this.y += h + 6);
    if (this.y + h > H) throw new Error(`airport: no room left for "${text}"`);
    const { x, y } = this;
    if (symbol) this.symbol(text, x, y, w, h);
    else g.fillText(text, x + 4, y + base);
    this.x += w + 6;
    const r: Word = { u0: x / W, u1: (x + w) / W, v0: 1 - (y + h) / H, v1: 1 - y / H, aspect: w / h, tall: h / cap };
    this.words.set(key, r);
    if (this.map) this.map.needsUpdate = true;
    return r;
  }

  private symbol(s: string, x: number, y: number, w: number, h: number) {
    const g = this.g;
    g.save();
    g.translate(x + w / 2, y + h / 2);
    if (s === "*") {
      // A ring, a rising vessel and its wake.
      g.lineWidth = h * 0.05;
      g.beginPath();
      g.arc(0, 0, h * 0.44, 0, 7);
      g.stroke();
      g.beginPath();
      g.moveTo(0, -h * 0.34), g.lineTo(h * 0.2, h * 0.16), g.lineTo(0, h * 0.05), g.lineTo(-h * 0.2, h * 0.16);
      g.fill();
      g.beginPath();
      g.arc(0, h * 0.5, h * 0.3, -2.5, -0.64);
      g.stroke();
    } else {
      g.rotate(s === "<" ? -Math.PI / 2 : s === ">" ? Math.PI / 2 : 0);
      const a = h * 0.4;
      g.beginPath();
      g.moveTo(0, -a), g.lineTo(a * 0.72, -a * 0.1), g.lineTo(a * 0.3, -a * 0.18), g.lineTo(a * 0.3, a), g.lineTo(-a * 0.3, a), g.lineTo(-a * 0.3, -a * 0.18), g.lineTo(-a * 0.72, -a * 0.1);
      g.fill();
    }
    g.restore();
  }

  get texture() {
    if (!this.map) {
      this.map = new CanvasTexture(this.canvas);
      this.map.minFilter = LinearMipmapLinearFilter;
      this.map.magFilter = LinearFilter;
      this.map.anisotropy = 8;
    }
    return this.map;
  }
  dispose() {
    this.map?.dispose();
  }
}
