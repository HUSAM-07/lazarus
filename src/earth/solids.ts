import type { SolidBox, Solids } from "./types";

/** Everybody's solids as one: the city's, the landmarks', the airport's. */
export class SolidHub implements Solids {
  private parts: { from: Solids; found: SolidBox[] }[] = [];

  add(from: Solids) {
    this.parts.push({ from, found: [] });
  }

  query(x: number, z: number, r: number, out: SolidBox[]): number {
    let n = 0;
    for (const p of this.parts) {
      const m = p.from.query(x, z, r, p.found);
      for (let i = 0; i < m; i++) out[n++] = p.found[i];
    }
    return n;
  }

  deckAt(x: number, z: number, y: number): number {
    let best = -Infinity;
    for (const p of this.parts) if (p.from.deckAt) best = Math.max(best, p.from.deckAt(x, z, y));
    return best;
  }
}
