import { type Box3, Vector3 } from "three";
import { type CellId, type HatchDef, HATCHES } from "../layout";

/**
 * Which modules can be seen from a point: its own, those behind open hatches, and through those the next, as far as a straight
 * line gets. Only the place counts, not where one looks, so nothing appears late when a head turns (what is out of the picture
 * isn't drawn anyway).
 */
type Poly = Vector3[];
const V = new Vector3(), W = new Vector3();

const opening = (h: HatchDef): Poly => {
  const [x, y, z] = h.at, e = h.half * 1.1;
  return [[-e, -e], [e, -e], [e, e], [-e, e]].map(([a, b]) => (h.axis === "x" ? new Vector3(x, y + a, z + b) : h.axis === "y" ? new Vector3(x + a, y, z + b) : new Vector3(x + a, y + b, z)));
};
/** The part of p on the inner side of all planes (through the eye, given by their normals). */
function clip(p: Poly, planes: Vector3[], eye: Vector3): Poly {
  for (const n of planes) {
    const out: Poly = [], side = p.map((q) => V.subVectors(q, eye).dot(n));
    p.forEach((q, i) => {
      const j = (i + 1) % p.length;
      if (side[i] >= 0) out.push(q);
      if (side[i] >= 0 !== side[j] >= 0) out.push(q.clone().lerp(p[j], side[i] / (side[i] - side[j])));
    });
    if ((p = out).length < 3) return [];
  }
  return p;
}
/** Planes from the eye through the edges of an opening. */
function through(p: Poly, eye: Vector3) {
  const mid = p.reduce((s, q) => s.add(q), new Vector3()).divideScalar(p.length).sub(eye);
  return p.map((q, i) => { const n = new Vector3().crossVectors(V.subVectors(q, eye), W.subVectors(p[(i + 1) % p.length], eye)); return n.dot(mid) < 0 ? n.negate() : n; }).filter((n) => n.lengthSq() > 1e-12);
}

/** How a module is seen: through which hatch, between which planes, and whether that hatch is shut. */
export interface Sight { hatch: Vector3 | null; planes: Vector3[]; shut: boolean }
export const ALL: Sight = { hatch: null, planes: [], shut: false };
/** Can any of a box be seen? What is round the hatch itself always counts: it may stand out to this side. */
export function inView(s: Sight, b: Box3, eye: Vector3) {
  if (!s.hatch || b.distanceToPoint(s.hatch) < 0.7) return true;
  return !s.shut && s.planes.every((n) => V.set(n.x > 0 ? b.max.x : b.min.x, n.y > 0 ? b.max.y : b.min.y, n.z > 0 ? b.max.z : b.min.z).sub(eye).dot(n) >= 0);
}

/** All cells that can be seen from a point in one of them. `open`: can one see through a hatch. */
export function inSight(eye: Vector3, from: CellId, open: (id: string) => boolean): Map<CellId, Sight> {
  const seen = new Map<CellId, Sight>([[from, ALL]]);
  const visit = (cell: CellId, planes: Vector3[], via: HatchDef | null) => {
    for (const h of HATCHES) {
      if (!h.passage || h === via || !h.b || h.b === "ship" || h.a === h.b || (h.a !== cell && h.b !== cell)) continue;
      const p = clip(opening(h), planes, eye), next = h.a === cell ? h.b : h.a, hatch = new Vector3(...h.at);
      if (!p.length || seen.has(next)) continue;
      // In the hatchway itself it hides nothing.
      const cone = hatch.distanceTo(eye) < h.half * 1.6 ? planes : through(p, eye), shut = !open(h.id);
      seen.set(next, { hatch: cone === planes && !shut ? null : hatch, planes: cone, shut });
      if (!shut) visit(next, cone, h);
    }
  };
  visit(from, [], null);
  return seen;
}
