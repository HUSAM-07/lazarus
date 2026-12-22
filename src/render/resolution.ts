import type { PostQuality } from "../fx/post";

/**
 * How many pixels to draw. Fill rate is what limits this game (every pixel
 * runs the rock shader, ray-traced shadows, 4× MSAA, bloom and god rays), so
 * cost follows the render's pixel count, not the screen's size in points.
 *
 * A MacBook's own Retina panel is ~5.6 MP at 2×, and that is the budget:
 * there the game renders at the full 2× as before. On a 5K display (14.7 MP
 * at 2×) it renders at ~1.3× instead: still 3300 × 1850, sharper than 1440p,
 * at 40 % of the work. Pixel density hides the difference; frame rate doesn't.
 */
export const PIXEL_BUDGET = {
  space: { high: 6.0e6, low: 3.2e6 },
  // On the Earth no pixel is black sky: ground, sea, haze and clouds are all computed. An M4 holds 60 fps at about
  // this many. It's where the Earth starts, not its limit: adaptive.ts climbs towards the budget above if frames allow.
  earth: { high: 3.7e6, low: 2.1e6 },
};
export type Place = keyof typeof PIXEL_BUDGET;

/** The highest pixel ratio within budget for a canvas of w × h CSS pixels. */
export function maxPixelRatio(w: number, h: number, dpr: number, quality: "high" | "low", place: Place = "space") {
  const fit = Math.sqrt(PIXEL_BUDGET[place][quality] / Math.max(1, w * h));
  return Math.max(1, Math.floor(Math.min(dpr, 2, fit) * 20) / 20);
}

/**
 * Post-processing that suits a pixel ratio. Above 1.2× the pixels are already
 * so small that 2× MSAA hides the edges (a 5K screen runs at 1.25×, where it
 * saves 1.3–2.2 ms of a 16.7 ms frame over 4×); god rays are a soft blur, so a
 * ~1 MP buffer looks the same as a 3 MP one.
 */
export function postQualityFor(w: number, h: number, ratio: number, place: Place = "space"): PostQuality {
  const px = w * h * ratio * ratio;
  return { msaa: ratio >= 1.2 || place === "earth" ? 2 : 4, godRaysScale: Math.min(0.5, Math.sqrt(1.1e6 / Math.max(1, px))) };
}
