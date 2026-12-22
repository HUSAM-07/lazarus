import { BufferAttribute, BufferGeometry } from "three";
import { RIVER } from "../layout";
import { riverLevel } from "../terrain/river";

/** Metres between rows, quads across, and how far past the water's edge the ribbon runs: the banks trim it. */
const STEP = 30, ACROSS = 8, MARGIN = 14;

/**
 * The river's surface: a ribbon down the centre line, every vertex at the
 * terrain's own water level (`riverLevel`). It stops where that level reaches
 * the sea's: from there on the sea itself fills the bed.
 * `flow`: direction downstream, speed (steeper and narrower = faster), −1..1 across.
 */
export function riverRibbon() {
  const pos: number[] = [], flow: number[] = [], index: number[] = [];
  const last = Math.max(1, RIVER.findIndex((p) => p.y <= 0));
  const heading = (i: number) => {
    const a = RIVER[Math.max(0, i)], b = RIVER[Math.min(RIVER.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return [(b.x - a.x) / l, (b.z - a.z) / l];
  };
  // At a point of the course the ribbon faces half-way between the reach before and the one after.
  const turn = (i: number) => {
    const p = heading(Math.max(0, i - 1)), q = heading(Math.min(RIVER.length - 2, i));
    return [p[0] + q[0], p[1] + q[1]];
  };
  let rows = 0;
  for (let i = 0; i < last; i++) {
    const a = RIVER[i], b = RIVER[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(len / STEP), from = turn(i), to = turn(i + 1);
    const fall = Math.max(0, a.y - b.y) / len;
    for (let s = 0; s < n + (i === last - 1 ? 1 : 0); s++) {
      const t = s / n, w = a.w + (b.w - a.w) * t;
      let tx = from[0] + (to[0] - from[0]) * t, tz = from[1] + (to[1] - from[1]) * t;
      const l = Math.hypot(tx, tz);
      tx /= l;
      tz /= l;
      const speed = 0.5 + 14 * Math.sqrt(fall) * (0.6 + 6 / w);
      for (let c = 0; c <= ACROSS; c++) {
        const e = (c / ACROSS) * 2 - 1, r = e * (w + MARGIN), x = a.x + (b.x - a.x) * t - tz * r, z = a.z + (b.z - a.z) * t + tx * r;
        pos.push(x, Math.max(0.03, riverLevel(x, z)), z);
        flow.push(tx, tz, speed, r / w);
      }
      if (rows++ > 0)
        for (let c = 0; c < ACROSS; c++) {
          const q = (rows - 1) * (ACROSS + 1) + c, p = q - ACROSS - 1;
          index.push(p, q, p + 1, p + 1, q, q + 1);
        }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("flow", new BufferAttribute(new Float32Array(flow), 4));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
