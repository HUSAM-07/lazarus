import { Vector3 } from "three";
import type { Interactable } from "../build";
import type { Interactions } from "../interact";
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

/** How far a hand comes down on a hatch's frame (m). */
const PUSH = 0.012;
const AX = { x: 0, y: 1, z: 2 } as const;

/**
 * The old interactables as things to touch: a laptop key, a panel button, a hatch's edge. `act` does
 * what F used to do, at the moment the hand gets there. Which way each faces is not recorded in the
 * old data: towards the middle of the module it is in (and for a hatch, into the opening).
 */
export function oldItems(things: Interactions, interior: Interior, act: (it: Interactable) => void, skip: (it: Interactable) => boolean, prompt: (it: Interactable) => string) {
  const mid = new Vector3(), out = new Vector3();
  for (const it of interior.items) {
    let best = Infinity;
    // The middle line of the nearest box of this cell.
    for (const b of interior.air) {
      if (b.hatch || b.leaves || b.cell !== it.cell) continue;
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
      // The underside of the frame overhead, a hand's width into the tunnel: a place that is there and in reach from either side. He
      // comes to it with his eyes just below it (hands/index.ts, `pull`; aboard.ts, `backOut`), an arm's length off: the hand is seen on it.
      // (The door itself stands open out of reach of anyone in the hatchway: its hinge is beside the opening and it is swung right back.)
      const i = AX[hatch.axis], [lo, hi] = hatch.passage!, into = hi[i] - hatch.at[i] > hatch.at[i] - lo[i] ? 1 : -1, r = hatch.half;
      if (hatch.axis === "y") {
        // One in the deck: the slope round its edge.
        at.x += 0.17, (at.z += r + 0.055), (at.y += into * 0.04);
        out.set(0, -0.81 * into, -0.59);
      } else {
        const u = hatch.axis === "x" ? "z" : "x", s = u === "z" ? -1 : 1, round = hatch.style === "rs";
        out.set(0, round ? -0.933 : -1, 0)[u] = round ? -0.36 * s : 0;
        at[u] += s * (round ? 0.36 * r : 0.17), (at.y += round ? 0.93 * r : r - 0.004), (at[hatch.axis] += into * 0.12);
      }
      // Pressed (at the end of its range) it is on the metal, not in it.
      at.addScaledVector(out, PUSH);
    }
    things.addControl({
      id: `old:${it.cell}:${it.id}`, kind: hatch ? "latch" : "button", label: it.label, motion: "slide", pivot: at.toArray(), axis: [-out.x, -out.y, -out.z], range: [0, hatch ? PUSH : 0.004], spring: 0,
      grip: { shape: hatch ? "flat" : "press", at: at.toArray(), out: out.toArray() },
      prompt: () => prompt(it), hidden: () => skip(it), onChange: () => act(it),
    });
  }
}
