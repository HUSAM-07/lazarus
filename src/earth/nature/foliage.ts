import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from "three";
import { mulberry32 } from "../../engine/noise";

/**
 * The leaf cards' texture, drawn with a 2D canvas: three 512 px pictures.
 * (0,0) a spruce bough seen from above, twig at the left edge, tip at the right;
 * (1,0) a clump of broad leaves; (0,1) a clump of small ones (birch). Not colours but ingredients, so each
 * species tints them: R brightness, G how yellow, B leaf (1) or wood (0), A cover.
 */
const S = 512;

export async function drawFoliage(breathe: () => Promise<void>, anisotropy: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S * 2;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const rand = mulberry32(99);
  const ink = (bright: number, yellow: number, leaf: number) => `rgb(${Math.round(255 * Math.min(1, bright))},${Math.round(255 * Math.min(1, yellow))},${Math.round(255 * leaf)})`;
  const cell = async (cx: number, cy: number, steps: number, draw: (step: number) => void) => {
    for (let k = 0; k < steps; k++) {
      g.save();
      g.beginPath();
      g.rect(cx * S, cy * S, S, S);
      g.clip();
      g.translate(cx * S, cy * S);
      g.lineCap = "round";
      draw(k);
      g.restore();
      await breathe();
    }
  };
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, c: string) => {
    g.strokeStyle = c;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  const twig = (x: number, y: number, a: number, len: number, bright: number) => {
    const ca = Math.cos(a), sa = Math.sin(a), n = Math.max(6, Math.round(len / 3.4));
    line(x, y, x + ca * len, y + sa * len, 3, ink(0.3, 0.6, 0));
    for (let i = 0; i <= n; i++)
      for (const side of [-1, 1]) {
        const t = i / n, l = 14 * (1 - 0.35 * t) * (0.8 + 0.4 * rand()), b = a + side * (0.75 - 0.35 * t) * (0.8 + 0.4 * rand());
        const px = x + ca * len * t, py = y + sa * len * t;
        line(px, py, px + Math.cos(b) * l, py + Math.sin(b) * l, 2.2, ink(bright * (0.5 + 0.5 * t) + 0.25 * rand(), 0.25 + 0.4 * t * rand(), 1));
      }
  };

  const twigs = 19;
  // One twig a step: the first strokes on a fresh canvas are slow.
  await cell(0, 0, twigs * 2 + 1, (k) => {
    if (k === 0) line(0, S / 2, S * 0.96, S / 2, 7, ink(0.25, 0.7, 0));
    if (k === twigs * 2) return twig(S * 0.8, S / 2, 0, S * 0.15, 0.75);
    const side = k % 2 ? 1 : -1, t = ((k >> 1) + rand() * 0.7) / twigs;
    // Outline of the bough: widest a third of the way out.
    const width = Math.min(1, 0.25 + t * 2.6) * (1 - t) ** 0.75;
    const a = side * (1.0 - 0.35 * t) + (rand() - 0.5) * 0.2;
    twig(S * 0.93 * t, S / 2, a, 18 + width * S * 0.47 * (0.8 + 0.3 * rand()), 0.35 + 0.3 * t);
  });

  const leaf = (x: number, y: number, a: number, l: number, w: number, bright: number, yellow: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    for (const side of [1, -1]) {
      g.fillStyle = ink(bright * (side > 0 ? 1 : 0.76), yellow, 1);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(l * 0.45, side * w, l, 0);
      g.closePath();
      g.fill();
    }
    g.restore();
  };
  const clump = (count: number, l: number, w: number, step: number) => {
    if (step === 0) for (let i = 0; i < 9; i++) {
      const a = rand() * 6.283;
      line(S / 2, S / 2, S / 2 + Math.cos(a) * S * 0.36, S / 2 + Math.sin(a) * S * 0.36, 4, ink(0.22, 0.6, 0));
    }
    for (let i = Math.round((count * step) / 12); i < (count * (step + 1)) / 12; i++) {
      // Back to front, dark to light: depth inside one card. Leaves crowd along the twigs, so the outline is ragged.
      const t = i / count, reach = S * (0.5 - (l / S) * 0.9), r = reach * rand() ** 0.6, a = Math.round(rand() * 8) * 0.785 + 0.5 * Math.sin(t * 3) + (rand() - 0.5) * (1.3 - 0.9 * (r / reach));
      leaf(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, a + (rand() - 0.5) * 2.4, l * (0.75 + 0.5 * rand()), w * (0.8 + 0.4 * rand()), 0.25 + 0.5 * t + 0.25 * rand(), rand() * rand());
    }
  };
  await cell(1, 0, 12, (k) => clump(190, 42, 19, k));
  await cell(0, 1, 12, (k) => clump(290, 30, 15, k));
  // Bare canvas is black: give it the leaves' own average, or every mipmap gets dark rims.
  const px = g.getImageData(0, 0, S * 2, S * 2).data;
  for (let i = 0; i < px.length; i += 4)
    if (px[i + 3] < 24) (px[i] = 128), (px[i + 1] = 70), (px[i + 2] = 245);
  const t = new DataTexture(new Uint8Array(px.buffer), S * 2, S * 2, RGBAFormat, UnsignedByteType);
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  await breathe();
  return t;
}
/** UV corner of each picture. */
export const BOUGH = [0, 0] as const, LEAVES = [0.5, 0] as const, SMALL = [0, 0.5] as const;
