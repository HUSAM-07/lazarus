import { BufferAttribute, BufferGeometry } from "three";

type Range = readonly [number, number];
/**
 * Index ranges [start, count] of the unit box. Up close: `walls` (8 triangles, up to the parapet's lip) and `tops` (roof,
 * parapet, cornice: 46). `plain` is five faces. `far` is a `roof` and two `sides` that the vertex shader turns towards the
 * camera: from outside a box shows no more.
 */
export const BOX_LOD: Record<"walls" | "tops" | "plain" | "far" | "roof" | "sides", Range> = { walls: [0, 0], tops: [0, 0], plain: [0, 0], far: [0, 0], roof: [0, 0], sides: [0, 0] };

type V = readonly [number, number, number, number, number];
/**
 * Unit box: x, z = ±1, y = 0 or 1. aLip = (inwards by the parapet's thickness, up by its height, 0) on the box itself;
 * on the cornice (outwards by its depth, up its height, which side: the Flag it needs, or 1 for the street front).
 */
export function boxGeometry(): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], lip: number[] = [], idx: number[] = [];
  const quad = (c: readonly V[], n: readonly [number, number, number], side = 0) => {
    const o = pos.length / 3;
    for (const [x, y, z, i, r] of c) pos.push(x, y, z), nor.push(...n), lip.push(i, r, side);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const sides = [[[1, 1], [1, -1], [1, 0, 0], 4], [[-1, -1], [-1, 1], [-1, 0, 0], 2], [[-1, 1], [1, 1], [0, 0, 1], 1], [[1, -1], [-1, -1], [0, 0, -1], 8]] as const;
  const roof = (i: number) => quad([[-1, 1, 1, i, 0], [1, 1, 1, i, 0], [1, 1, -1, i, 0], [-1, 1, -1, i, 0]], [0, 1, 0]);
  for (const [a, b, n] of sides) quad([[a[0], 0, a[1], 0, 0], [b[0], 0, b[1], 0, 0], [b[0], 1, b[1], 0, 1], [a[0], 1, a[1], 0, 1]], n);
  BOX_LOD.walls = [0, idx.length];
  for (const [a, b, n, side] of sides) {
    quad([[a[0], 1, a[1], 0, 1], [b[0], 1, b[1], 0, 1], [b[0], 1, b[1], 1, 1], [a[0], 1, a[1], 1, 1]], [0, 1, 0]);
    quad([[b[0], 1, b[1], 1, 0], [a[0], 1, a[1], 1, 0], [a[0], 1, a[1], 1, 1], [b[0], 1, b[1], 1, 1]], [-n[0], 0, -n[2]]);
    // Cornice: face, soffit, top.
    quad([[a[0], 1, a[1], 1, 0], [b[0], 1, b[1], 1, 0], [b[0], 1, b[1], 1, 1], [a[0], 1, a[1], 1, 1]], n, side);
    quad([[b[0], 1, b[1], 0, 0], [a[0], 1, a[1], 0, 0], [a[0], 1, a[1], 1, 0], [b[0], 1, b[1], 1, 0]].map((q) => q as unknown as V).reverse(), [0, -1, 0], side);
    quad([[a[0], 1, a[1], 1, 1], [b[0], 1, b[1], 1, 1], [b[0], 1, b[1], 0, 1], [a[0], 1, a[1], 0, 1]], [0, 1, 0], side);
  }
  // The front cornice's ends, over the lower house next door.
  for (const x of [-1, 1] as const) quad(([[x, 1, 1, 0, 0], [x, 1, 1, 1, 0], [x, 1, 1, 1, 1], [x, 1, 1, 0, 1]] as V[])[x > 0 ? "reverse" : "slice"](), [x, 0, 0], 1);
  roof(1);
  const from = idx.length;
  BOX_LOD.tops = [BOX_LOD.walls[1], from - BOX_LOD.walls[1]];
  for (const [a, b, n] of sides) quad([[a[0], 0, a[1], 0, 0], [b[0], 0, b[1], 0, 0], [b[0], 1, b[1], 0, 0], [a[0], 1, a[1], 0, 0]], n);
  roof(0);
  BOX_LOD.plain = [from, idx.length - from];
  // The roof just made is shared: two walls marked -1 follow it.
  const top = idx.length - 6;
  for (const [a, b, n] of [sides[0], sides[2]]) quad([[a[0], 0, a[1], 0, 0], [b[0], 0, b[1], 0, 0], [b[0], 1, b[1], 0, 0], [a[0], 1, a[1], 0, 0]], n, -1);
  BOX_LOD.far = [top, idx.length - top];
  BOX_LOD.roof = [top, 6];
  BOX_LOD.sides = [top + 6, idx.length - top - 6];
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aLip", new BufferAttribute(new Float32Array(lip), 3));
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
  for (const y of [0, 1]) for (const r of ring) pos.push(r.sx, y, r.sz), nor.push(Math.cos(r.a), 0, -Math.sin(r.a)), lip.push(0, 0, 0), arc.push(Math.cos(r.a), -Math.sin(r.a), r.x);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, j, n + j, i, n + j, n + i);
  }
  const o = pos.length / 3;
  for (const r of ring) pos.push(r.sx, 2, r.sz), nor.push(0, 1, 0), lip.push(0, 0, 0), arc.push(Math.cos(r.a), -Math.sin(r.a), r.x);
  for (let i = 1; i + 1 < n; i++) idx.push(o, o + i, o + i + 1);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute("aLip", new BufferAttribute(new Float32Array(lip), 3));
  g.setAttribute("aArc", new BufferAttribute(new Float32Array(arc), 3));
  g.setIndex(idx);
  return g;
}
