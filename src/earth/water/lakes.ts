import { BufferGeometry, Float32BufferAttribute } from "three";
import { fromGrid } from "../layout";
import { LAKES } from "../terrain/park";

/** Central Park's waters: a level sheet over each one's box in the grid frame. The banks trim it to the shore. */
export function lakeSheets(): BufferGeometry {
  const pos: number[] = [], index: number[] = [], N = 6;
  for (const l of LAKES) {
    const o = pos.length / 3;
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const p = fromGrid(l.s0 - 5 + ((l.s1 - l.s0 + 10) * j) / N, l.e0 - 5 + ((l.e1 - l.e0 + 10) * i) / N), q = o + j * (N + 1) + i;
        pos.push(p.x, l.y, p.z);
        if (i < N && j < N) index.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1);
      }
  }
  const g = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(pos, 3)).setIndex(index);
  g.computeBoundingSphere();
  return g;
}
