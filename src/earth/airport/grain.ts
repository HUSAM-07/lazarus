import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from "three";
import { mulberry32 } from "../../engine/noise";

/**
 * One small tile of noise that every surface here reads instead of working it out: a floor needs a dozen kinds,
 * and at 3024 × 1890 that was most of the hangar's cost. R: soft lumps, 64 to the tile. G: three sizes of them, for
 * stains and wear, 32 to the tile. B: distance to a crack, 16 cells. A: bare grain, one to a texel.
 */
export const GRAIN = { size: 512, r: 64, g: 32, b: 16 } as const;
export const grainUniform = { value: null as DataTexture | null };

export async function buildGrain(breathe: () => Promise<void>) {
  const S = GRAIN.size, px = new Uint8Array(S * S * 4), rand = mulberry32(747);
  const lumps = (cells: number) => {
    const at = Float32Array.from({ length: cells * cells }, rand), ix = new Int32Array(S), fx = new Float32Array(S);
    for (let i = 0; i < S; i++) {
      const p = (i * cells) / S, t = p - Math.floor(p);
      ix[i] = Math.floor(p);
      fx[i] = t * t * (3 - 2 * t);
    }
    return (x: number, y: number) => {
      const i = ix[x], j = ix[y] * cells, i1 = (i + 1) % cells, j1 = ((ix[y] + 1) % cells) * cells, u = fx[x], v = fx[y];
      return (at[j + i] * (1 - u) + at[j + i1] * u) * (1 - v) + (at[j1 + i] * (1 - u) + at[j1 + i1] * u) * v;
    };
  };
  const a = lumps(64), b1 = lumps(32), b2 = lumps(73), b3 = lumps(151), c1 = lumps(16), c2 = lumps(67);
  for (let y = 0, o = 0; y < S; y++) {
    if (y % 32 === 0) await breathe();
    for (let x = 0; x < S; x++, o += 4) {
      px[o] = a(x, y) * 255;
      px[o + 1] = (0.5 * b1(x, y) + 0.3 * b2(x, y) + 0.2 * b3(x, y)) * 255;
      px[o + 2] = Math.min(1, (Math.abs(c1(x, y) - 0.5) + 0.35 * Math.abs(c2(x, y) - 0.5)) * 6) * 255;
      px[o + 3] = rand() * 255;
    }
  }
  const t = new DataTexture(px, S, S, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  grainUniform.value = t;
  return t;
}
/** `w`: a pixel's width in the units of p; the mip map does the fading. */
export const GRAIN_GLSL = /* glsl */ `
uniform sampler2D uGrain;
float fnoise(vec2 p, float w) { return textureLod(uGrain, p / 64.0, log2(max(w, 1e-4) * 8.0)).r; }
float blot(vec2 p, float w) { return textureLod(uGrain, p / 32.0, log2(max(w, 1e-4) * 16.0)).g; }
float crack(vec2 p, float w) { return textureLod(uGrain, p / 16.0, log2(max(w, 1e-4) * 32.0)).b; }
// Single grains, d metres across.
float grit(vec2 p, float d, float px) { return textureLod(uGrain, p / (d * 512.0), log2(max(px / d, 1e-4))).a; }
`;
