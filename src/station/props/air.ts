import { Vector3 } from "three";
import type { Prop } from "../interact";
import { type CellId, CELLS, HATCHES } from "../layout";

/** What the cabin's air does to things adrift. No scene in it: scripts/props-test.mjs runs it in Node. */
export interface Adrift {
  prop: Prop;
  cell: CellId;
  /** Where it was let go and came to rest: it stays about there. */
  tether: CellId;
  phase: number;
}

export const HOPS = hops();
/** How many hatches lie between any two modules. */
function hops() {
  const next = new Map<string, string[]>(CELLS.map((c) => [c.id, []]));
  for (const h of HATCHES) if (h.b && next.has(h.b)) next.get(h.a)!.push(h.b), next.get(h.b)!.push(h.a);
  const all = new Map<string, Map<string, number>>();
  for (const c of CELLS) {
    const d = new Map([[c.id as string, 0]]);
    for (const at of d.keys()) for (const n of next.get(at)!) if (!d.has(n)) d.set(n, d.get(at)! + 1);
    all.set(c.id, d);
  }
  return all;
}

const A = new Vector3(), D = new Vector3();
/** Cabin air: a slow stir that differs from place to place, and a drift back to the module a thing was left in. */
export function air(it: Adrift, t: number, dt: number) {
  const p = it.prop, q = p.position, v = p.velocity, near = it.cell === it.tether;
  if (v.lengthSq() > 0.02) it.tether = it.cell; // on its way somewhere: thrown
  A.set(Math.sin(q.y * 2.1 + t * 0.11 + it.phase), Math.sin(q.z * 1.7 + t * 0.09 + it.phase * 2), Math.sin(q.x * 1.9 + t * 0.07 + it.phase * 3)).multiplyScalar(0.0022);
  if (!near) {
    // Towards the hatch that leads back.
    const home = HOPS.get(it.tether)!, d = home.get(it.cell) ?? 0;
    const h = HATCHES.find((x) => x.b && ((x.a === it.cell && (home.get(x.b) ?? 9) < d) || (x.b === it.cell && (home.get(x.a) ?? 9) < d)));
    if (h) D.fromArray(h.at).sub(q), A.addScaledVector(D, 0.012 / Math.max(D.length(), 0.3));
  }
  p.asleep = false;
  v.addScaledVector(A, dt);
}
