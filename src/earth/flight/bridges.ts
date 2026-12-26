import { BRIDGES, bridgeDeck, inland } from "../layout";
import type { HeightField } from "../types";

/** What a bridge puts in the air at a point: from the girders (y0) to the cables (y1). */
export interface Span {
  y0: number;
  y1: number;
}

/** The ground at a bridge's end, found as the drawn road finds it (city/roads.ts). */
const foot = (land: HeightField, p: { x: number; z: number }) => (inland(p.x, p.z) > 0 ? land.heightAt(p.x, p.z) : 4);
const LIST = BRIDGES.map((b) => {
  const dx = b.b.x - b.a.x, dz = b.b.z - b.a.z, len = Math.hypot(dx, dz);
  return { b, len, ux: dx / len, uz: dz / len, x: (b.a.x + b.b.x) / 2, z: (b.a.z + b.b.z) / 2 };
});

/** Is any bridge within `r` of here? Cheap: ask before going through a grid of points. */
export const bridgeNear = (x: number, z: number, r: number) => LIST.some((l) => Math.hypot(x - l.x, z - l.z) < r + l.len / 2 + 30);

/**
 * The bridge over or under (x, z), `margin` m beyond its edges counted as part of it; null where there is none.
 * Straight from the layout, because cables and hangers are drawn but aren't solid boxes. The space under the deck is free: fly through.
 */
export function bridgeAt(land: HeightField, x: number, z: number, margin: number, out: Span): Span | null {
  if (land.region === "dubai") return null;
  for (const l of LIST) {
    const { b } = l, px = x - b.a.x, pz = z - b.a.z;
    const along = px * l.ux + pz * l.uz;
    if (along < 0 || along > l.len || Math.abs(px * l.uz - pz * l.ux) > b.half + 4 + margin) continue;
    const t = along / l.len, deck = bridgeDeck(b, t, foot(land, b.a), foot(land, b.b)), [t0, t1] = b.at;
    // Main cables: a parabola between the towers, straight to the ground outside them.
    const mid = (2 * (t - t0)) / (t1 - t0) - 1;
    const cable = t < t0 ? deck + (b.tower - deck) * (t / t0) : t > t1 ? deck + (b.tower - deck) * ((1 - t) / (1 - t1)) : deck + (b.tower - deck) * mid * mid;
    const tower = Math.min(Math.abs(t - t0), Math.abs(t - t1)) * l.len < 12 + margin;
    out.y0 = tower ? -100 : deck - 9;
    out.y1 = tower ? b.tower + 4 : cable + 4;
    return out;
  }
  return null;
}
