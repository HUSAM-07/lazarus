import type { SolidBox } from "../types";
import { Mat, Mason, type RGB } from "./mason";
import { highwayLift, Road, type Streets } from "./streets";
import type { Ribbon } from "./roads";
import type { HeightField } from "../types";
import { segDist } from "./geo";

/** What holds the expressway up, and the concrete along the raised roads. The bridges' towers and cables are the landmarks'. */
export interface Structures {
  meshes: Mason[];
  solids: SolidBox[];
}

const CONCRETE: RGB = [0.4, 0.385, 0.35], BARRIER: RGB = [0.47, 0.455, 0.42], STEEL: RGB = [0.15, 0.19, 0.16];

export async function buildStructures(ribbons: readonly Ribbon[], streets: Streets, h: HeightField, breathe: () => Promise<void>): Promise<Structures> {
  const out: Structures = { meshes: [], solids: [] };
  for (const r of ribbons) {
    if (!r.deck) continue;
    const m = new Mason(), P = r.pts, n = P.length, s = [0], high = r.kind === "highway";
    for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
    const L = s[n - 1], side = (i: number) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z);
      return { x: -(b.z - a.z) / l, z: (b.x - a.x) / l };
    };
    m.at(0, 0, 0);
    for (let i = 0; i + 1 < n; i++) {
      if (i % 24 === 0) await breathe();
      const a = P[i], b = P[i + 1], A = side(i), B = side(i + 1), l = s[i + 1] - s[i], ang = Math.atan2(-(b.z - a.z), b.x - a.x), mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      // Jersey barriers: along both edges and down the middle, open where the road runs into the streets.
      const near = Math.min(s[i], L - s[i + 1]);
      const wall = (w: number, thick: number, tall: number) => {
        const p = (q: typeof a, S: typeof A, o: number, y: number): [number, number, number] => [q.x + S.x * (w + o), q.y + y, q.z + S.z * (w + o)];
        m.hexa([p(a, A, -thick, -0.25), p(b, B, -thick, -0.25), p(b, B, thick, -0.25), p(a, A, thick, -0.25)], [p(a, A, -thick * 0.45, tall), p(b, B, -thick * 0.45, tall), p(b, B, thick * 0.45, tall), p(a, A, thick * 0.45, tall)], BARRIER, Mat.Concrete);
        out.solids.push({ x: mid.x + ((A.x + B.x) / 2) * w, z: mid.z + ((A.z + B.z) / 2) * w, hx: l / 2 + 0.15, hz: thick * 0.8, angle: ang, y0: Math.min(a.y, b.y) - 0.3, y1: (a.y + b.y) / 2 + tall });
      };
      if (near > (high ? 24 : 34)) {
        for (const w of [-1, 1]) wall(w * (r.half - 0.28), 0.27, 0.86);
        if (r.half > 10) wall(0, 0.27, 0.86);
      }
      if (!high) continue;
      // Deck: steel girders painted green, a concrete edge.
      const ga = h.heightAt(a.x, a.z), gb = h.heightAt(b.x, b.z);
      if (Math.min(a.y - ga, b.y - gb) > 1.6)
        for (const [w0, w1, y0, y1, c] of [[-r.half, r.half, -0.35, -0.04, CONCRETE], [-r.half + 1.4, -r.half + 1.9, -1.5, -0.35, STEEL], [-3.6, -3.1, -1.5, -0.35, STEEL], [3.1, 3.6, -1.5, -0.35, STEEL], [r.half - 1.9, r.half - 1.4, -1.5, -0.35, STEEL]] as const) {
          const p = (q: typeof a, S: typeof A, w: number, y: number): [number, number, number] => [q.x + S.x * w, q.y + y, q.z + S.z * w];
          m.hexa([p(a, A, w0, y0), p(b, B, w0, y0), p(b, B, w1, y0), p(a, A, w1, y0)], [p(a, A, w0, y1), p(b, B, w0, y1), p(b, B, w1, y1), p(a, A, w1, y1)], c, c === STEEL ? Mat.Metal : Mat.Concrete);
        }
      else {
        // Ramps on fill: walls down to the ground.
        for (const w of [-1, 1]) {
          const p = (q: typeof a, S: typeof A, y: number): [number, number, number] => [q.x + S.x * w * r.half, y, q.z + S.z * w * r.half];
          m.face([p(a, A, ga - 1), p(b, B, gb - 1), p(b, B, b.y), p(a, A, a.y)], CONCRETE, Mat.Concrete, [A.x * w, 0, A.z * w]);
        }
      }
      // Bents every 30 m: two columns and a crosshead; pushed along if a street runs under there.
      if (i % 3 === 0 && highwayLift(s[i], L) > 5.2) {
        const under = streets.chains.some((c) => Math.abs(c.pts[0].x - a.x) < 500 && Math.abs(c.pts[0].z - a.z) < 500 && c.pts.some((q, k) => k > 0 && segDist(a.x, a.z, c.pts[k - 1], q) < [11, 7, 4.6][c.road as Road] + 4));
        if (!under) {
          m.at(a.x, 0, a.z, ang);
          m.box(0, 0, 0.8, r.half - 1, a.y - 2.7, a.y - 1.5, CONCRETE, Mat.Concrete);
          for (const w of [-r.half * 0.55, r.half * 0.55]) m.box(0, w, 0.75, 0.75, ga - 2, a.y - 2.7, CONCRETE, Mat.Concrete, true);
          m.at(0, 0, 0);
        }
      }
    }
    if (!m.empty) out.meshes.push(m), out.solids.push(...m.solids);
    await breathe();
  }
  return out;
}
