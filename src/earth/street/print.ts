import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, UnsignedByteType } from "three";

/** Where a piece of print is in the sheet: u0, v0, u1, v1 (v runs up). */
export type Cell = readonly [number, number, number, number];
const SIZE = 2048;
type Pen = CanvasRenderingContext2D;

/**
 * Everything written on the street (street names, cab doors, shop fronts, the walking man) as one sheet of
 * coverage: the colours come from whatever it is printed on. Pieces are asked for first, then all drawn at once.
 */
export class Print {
  private jobs: { x: number; y: number; w: number; h: number; draw: (g: Pen, w: number, h: number) => void }[] = [];
  private cells = new Map<string, Cell>();
  private x = 0;
  private y = 0;
  private row = 0;

  cell(key: string, w: number, h: number, draw: (g: Pen, w: number, h: number) => void): Cell {
    const had = this.cells.get(key);
    if (had) return had;
    // 4 px of nothing round each, so that far mips don't bleed.
    if (this.x + w + 8 > SIZE) (this.x = 0), (this.y += this.row), (this.row = 0);
    if (this.y + h + 8 > SIZE) throw new Error("print sheet full");
    const x = this.x + 4, y = this.y + 4;
    this.x += w + 8;
    this.row = Math.max(this.row, h + 8);
    this.jobs.push({ x, y, w, h, draw });
    const c: Cell = [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE];
    this.cells.set(key, c);
    return c;
  }
  /** One line, squeezed to fit. */
  text(s: string, w = 256, h = 40, font = "700 34px Arial, Helvetica, sans-serif"): Cell {
    return this.cell(`${s}|${w}|${font}`, w, h, (g) => {
      g.font = font;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(s, w / 2, h / 2 + h * 0.04, w - 8);
    });
  }

  async texture(breathe: () => Promise<void>): Promise<DataTexture> {
    const c = document.createElement("canvas");
    c.width = c.height = SIZE;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = g.strokeStyle = "#fff";
    for (const [i, j] of this.jobs.entries()) {
      if (i % 60 === 59) await breathe();
      g.save();
      g.translate(j.x, j.y);
      g.beginPath();
      g.rect(0, 0, j.w, j.h);
      g.clip();
      j.draw(g, j.w, j.h);
      g.restore();
    }
    const a = new Uint8Array(SIZE * SIZE), strip = 256;
    for (let y0 = 0; y0 < SIZE; y0 += strip) {
      await breathe();
      const px = g.getImageData(0, y0, SIZE, strip).data;
      for (let y = 0; y < strip; y++) for (let x = 0, o = (SIZE - 1 - y0 - y) * SIZE; x < SIZE; x++) a[o + x] = px[(y * SIZE + x) * 4 + 3];
    }
    const t = new DataTexture(a, SIZE, SIZE, RedFormat, UnsignedByteType);
    t.generateMipmaps = true;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }
}
