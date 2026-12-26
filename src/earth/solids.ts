import type { SolidBox, Solids } from "./types";

/** Everybody's solids as one: the city's, the landmarks', the airport's. */
export class SolidHub implements Solids {
  /** During an intercity flight the destination replaces the local collision providers. */
  region?: Solids;
  private parts: { from: Solids; found: SolidBox[] }[] = [];

  add(from: Solids) {
    this.parts.push({ from, found: [] });
  }

  query(x: number, z: number, r: number, out: SolidBox[]): number {
    if (this.region) return this.region.query(x, z, r, out);
    let n = 0;
    for (const p of this.parts) {
      const m = p.from.query(x, z, r, p.found);
      for (let i = 0; i < m; i++) out[n++] = p.found[i];
    }
    return n;
  }

  deckAt(x: number, z: number, y: number): number {
    if (this.region) return this.region.deckAt?.(x, z, y) ?? -Infinity;
    let best = -Infinity;
    for (const p of this.parts) if (p.from.deckAt) best = Math.max(best, p.from.deckAt(x, z, y));
    return best;
  }
}
