import { BufferAttribute, BufferGeometry } from "three";

/** Index ranges [start, count] of the unit box: `near` has a parapet round the roof, `far` is five plain faces. */
export const BOX_LOD = { near: [0, 0] as [number, number], far: [0, 0] as [number, number] };

/** Unit box: x, z = ±1, y = 0 or 1; aLip = (set in by the parapet's thickness, raised by its height). */
export function boxGeometry(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], lip: number[] = [], idx: number[] = [];
  const quad = (c: readonly (readonly [number, number, number, number, number])[], n: readonly [number, number, number]) => {
    const o = pos.length / 3;
    for (const [x, y, z, i, r] of c) pos.push(x, y, z), nor.push(...n), lip.push(i, r);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const sides = [[[1, 1], [1, -1], [1, 0, 0]], [[-1, -1], [-1, 1], [-1, 0, 0]], [[-1, 1], [1, 1], [0, 0, 1]], [[1, -1], [-1, -1], [0, 0, -1]]] as const;
  const roof = (i: number) => quad([[-1, 1, 1, i, 0], [1, 1, 1, i, 0], [1, 1, -1, i, 0], [-1, 1, -1, i, 0]], [0, 1, 0]);
  for (const [a, b, n] of sides) {
    quad([[a[0], 0, a[1], 0, 0], [b[0], 0, b[1], 0, 0], [b[0], 1, b[1], 0, 1], [a[0], 1, a[1], 0, 1]], n);
    quad([[a[0], 1, a[1], 0, 1], [b[0], 1, b[1], 0, 1], [b[0], 1, b[1], 1, 1], [a[0], 1, a[1], 1, 1]], [0, 1, 0]);
    quad([[b[0], 1, b[1], 1, 0], [a[0], 1, a[1], 1, 0], [a[0], 1, a[1], 1, 1], [b[0], 1, b[1], 1, 1]], [-n[0], 0, -n[2]]);
  }
  roof(1);
  BOX_LOD.near = [0, idx.length];
  const from = idx.length;
  for (const [a, b, n] of sides) quad([[a[0], 0, a[1], 0, 0], [b[0], 0, b[1], 0, 0], [b[0], 1, b[1], 0, 0], [a[0], 1, a[1], 0, 0]], n);
  roof(0);
  BOX_LOD.far = [from, idx.length - from];
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aLip", new BufferAttribute(new Float32Array(lip), 2));
  g.setIndex(idx);
  return g;
}

/**
 * The same with rounded corners. position.xz: which corner (±1); aArc: outward direction, and ±(1 + how far round
 * the arc from its middle), + on the half that belongs to a face running along x.
 */
export function roundGeometry(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], lip: number[] = [], arc: number[] = [], idx: number[] = [];
  const ring: { sx: number; sz: number; a: number; x: number }[] = [];
  const SEG = 6; // per corner, split at 45°
  // Counter-clockwise seen from above (x east, z south): from +x round through −z.
  for (const [sx, sz, a0] of [[1, -1, 0], [-1, -1, 1], [-1, 1, 2], [1, 1, 3]] as const)
    for (let half = 0; half < 2; half++)
      for (let k = 0; k <= SEG / 2; k++) {
        const t = (half * SEG) / 2 + k, th = ((a0 + t / SEG) * Math.PI) / 2;
        const alongX = (a0 % 2 === 0) === (half === 1); // near ±z the wall runs along x
        const off = Math.abs(t / SEG - 0.5) * 2;
        ring.push({ sx, sz, a: th, x: (alongX ? 1 : -1) * (1 + off) });
      }
  const n = ring.length;
  for (const y of [0, 1]) for (const r of ring) pos.push(r.sx, y, r.sz), nor.push(Math.cos(r.a), 0, -Math.sin(r.a)), lip.push(0, 0), arc.push(Math.cos(r.a), -Math.sin(r.a), r.x);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, j, n + j, i, n + j, n + i);
  }
  const o = pos.length / 3;
  for (const r of ring) pos.push(r.sx, 2, r.sz), nor.push(0, 1, 0), lip.push(0, 0), arc.push(Math.cos(r.a), -Math.sin(r.a), r.x);
  for (let i = 1; i + 1 < n; i++) idx.push(o, o + i, o + i + 1);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aLip", new BufferAttribute(new Float32Array(lip), 2));
  g.setAttribute("aArc", new BufferAttribute(new Float32Array(arc), 3));
  g.setIndex(idx);
  return g;
}

/** `near` adds the chimney. position.y says which part a corner belongs to (see HOUSE_VERTEX). */
export const HOUSE_LOD = { near: [0, 0] as [number, number], far: [0, 0] as [number, number] };
export function houseGeometry(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const face = (c: readonly (readonly [number, number, number])[], n: readonly [number, number, number]) => {
    const o = pos.length / 3;
    for (const p of c) pos.push(...p), nor.push(...n);
    for (let i = 1; i + 1 < c.length; i++) idx.push(o, o + i, o + i + 1);
  };
  face([[1, 0, 1], [1, 0, -1], [1, 1, -1], [1, 2, 0], [1, 1, 1]], [1, 0, 0]);
  face([[-1, 0, -1], [-1, 0, 1], [-1, 1, 1], [-1, 2, 0], [-1, 1, -1]], [-1, 0, 0]);
  face([[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]], [0, 0, 1]);
  face([[1, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1]], [0, 0, -1]);
  face([[-1, 3, 1], [1, 3, 1], [1, 4, 1], [-1, 4, 1]], [0, 1, 1]);
  face([[1, 3, -1], [-1, 3, -1], [-1, 4, -1], [1, 4, -1]], [0, 1, -1]);
  HOUSE_LOD.far = [0, idx.length];
  for (const [a, b, n] of [[[1, 1], [1, -1], [1, 0, 0]], [[-1, -1], [-1, 1], [-1, 0, 0]], [[-1, 1], [1, 1], [0, 0, 1]], [[1, -1], [-1, -1], [0, 0, -1]]] as const) face([[a[0], 5, a[1]], [b[0], 5, b[1]], [b[0], 6, b[1]], [a[0], 6, a[1]]], n);
  face([[-1, 6, 1], [1, 6, 1], [1, 6, -1], [-1, 6, -1]], [0, 1, 0]);
  HOUSE_LOD.near = [0, idx.length];
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return g;
}
