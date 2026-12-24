import { Vector3 } from "three";
import type { Interactable } from "../build";
import type { Control, Interactions } from "../interact";
import type { Interior } from "../interior";
import { CELLS, HATCHES, runPoint } from "../layout";
import { boxRoom, type Room } from "./physics";

/**
 * The station as it stands today, described for the hands: until the kit's modules bring their own
 * handholds, controls and props, these are read off the old interior (build.ts) so that every F
 * still has a hand behind it. Everything registered here has an id starting "old:", so
 * `things.remove("old:")` takes it all away again, or `remove("old:<cell>")` one module's.
 */

/** The four corner rails of every bay, exactly where build.ts draws them. */
export function oldHolds(things: Interactions) {
  for (const c of CELLS)
    for (const r of c.runs) {
      if (r.style === "tunnel") continue;
      const k = r.style === "rs" ? 0.3 : 0.24;
      let u = r.a0;
      for (const seg of r.segs) {
        const u0 = u, u1 = (u += seg.len);
        for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const ps = s * (r.w - k * 0.5 - 0.09), pt = t * (r.h - k * 0.5 - 0.09);
          // Away from the corner it stands in.
          const c0 = runPoint(r, 0, 0, 0), c1 = runPoint(r, 0, -s, -t), o = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]], l = Math.hypot(...o);
          things.addHold({ id: `old:${c.id}:rail`, a: runPoint(r, u0 + 0.15, ps, pt), b: runPoint(r, u1 - 0.15, ps, pt), radius: 0.018, out: [o[0] / l, o[1] / l, o[2] / l] });
        }
      }
    }
}

/** Free air for hands and loose things: the interior's own boxes, passages only while their hatch is open. */
export function oldRoom(interior: Interior): Room {
  return boxRoom(() => interior.air);
}

/**
 * The old interactables as things to touch: a laptop key, a panel button, a hatch's edge. `act` does
 * what F used to do, at the moment the hand gets there. Which way each faces is not recorded in the
 * old data: towards the middle of the module it is in (and for a hatch, towards you: see `face`).
 */
export class OldItems {
  private hatches: { c: Control; axis: "x" | "y" | "z"; at: Vector3 }[] = [];
  constructor(things: Interactions, interior: Interior, act: (it: Interactable) => void, skip: (it: Interactable) => boolean, prompt: (it: Interactable) => string) {
    const mid = new Vector3(), out = new Vector3();
    for (const it of interior.items) {
      let best = Infinity;
      // The middle line of the nearest box of this cell.
      for (const b of interior.air) {
        if (b.hatch || b.cell !== it.cell) continue;
        const size = out.subVectors(b.max, b.min), ax = size.x > size.z ? (size.x > size.y ? "x" : "y") : size.z > size.y ? "z" : "y";
        const m = new Vector3().addVectors(b.min, b.max).multiplyScalar(0.5);
        m[ax] = Math.max(b.min[ax], Math.min(b.max[ax], it.at[ax]));
        const d = m.distanceToSquared(it.at);
        if (d < best) (best = d), mid.copy(m);
      }
      out.subVectors(mid, it.at);
      if (out.lengthSq() < 0.01) out.set(0, 1, 0);
      out.normalize();
      const hatch = it.kind === "hatch" ? HATCHES.find((h) => `hatch:${h.id}` === it.id) : undefined;
      const at = it.at.clone();
      if (hatch) {
        // The frame of the opening, up at its side where a hand is seen: flat on it, and pushed off from as you back out.
        // (The door itself stands open out of reach of anyone in the hatchway: its hinge is beside the opening and it is swung right back.)
        const r = hatch.half + 0.035;
        // (High on it: his eyes are level with the top of an opening he floats through the middle of.)
        if (hatch.axis === "x") at.z -= r * 0.5;
        else at.x += r * 0.5;
        at[hatch.axis === "y" ? "z" : "y"] += r * 0.87;
        out.set(0, 0, 0)[hatch.axis] = 1;
      }
      const c = things.addControl({
        id: `old:${it.cell}:${it.id}`, kind: hatch ? "latch" : "button", label: it.label, motion: "slide", pivot: at.toArray(), axis: [-out.x, -out.y, -out.z], range: [0, hatch ? 0.012 : 0.004], spring: 0,
        grip: { shape: hatch ? "flat" : "press", at: at.toArray(), out: out.toArray() },
        prompt: () => prompt(it), hidden: () => skip(it), onChange: () => act(it),
      });
      if (hatch) this.hatches.push({ c, axis: hatch.axis, at });
    }
  }
  /** A hatch is worked from whichever side you are on. */
  face(eye: Vector3) {
    for (const h of this.hatches) {
      const g = h.c.def.grip, s = eye[h.axis] >= h.at[h.axis] ? 1 : -1, i = h.axis === "x" ? 0 : h.axis === "y" ? 1 : 2;
      // The one place a contract's data is rewritten: the old hatch has no side of its own.
      (g.out as unknown as number[])[i] = s;
      (h.c.def.axis as unknown as number[])[i] = -s;
      h.c.axis.fromArray(h.c.def.axis);
    }
  }
}
