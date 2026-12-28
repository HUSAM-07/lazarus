import { BufferAttribute, BufferGeometry, IcosahedronGeometry, Vector3 } from "three";

// The Moon and the shards only use a position and a smooth normal. Emit
// indexed triangles directly, without UV seams or a sixfold triangle
// soup to weld. The small templates are shared across repeated fractures.
const cache = new Map<number, BufferGeometry>();
export function rockSphere(detail: number): BufferGeometry {
  const existing = cache.get(detail);
  if (existing) return existing.clone();

  const n = detail + 1;
  const count = 10 * n * n + 2;
  const pos = new Float32Array(3 * count);
  const indices = count > 65535 ? new Uint32Array(60 * n * n) : new Uint16Array(60 * n * n);
  const base = new IcosahedronGeometry(1, 0);
  const corners = base.getAttribute("position");
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), point = new Vector3();
  const left = new Vector3(), right = new Vector3();
  const side = n + 1, face = new Uint32Array(side * side);
  const edges = new Map<number, number>();
  let vertices = 0, at = 0;
  for (let f = 0; f < corners.count; f += 3) {
    a.fromBufferAttribute(corners, f + 2);
    b.fromBufferAttribute(corners, f);
    c.fromBufferAttribute(corners, f + 1);
    for (let i = 0; i <= n; i++) {
      left.lerpVectors(a, c, i / n);
      right.lerpVectors(b, c, i / n);
      for (let j = 0; j <= n - i; j++) {
        point.lerpVectors(left, right, j / (n - i || 1)).normalize();
        const slot = i * side + j;
        // Only boundary vertices can coincide. Three 17-bit coordinates
        // fit exactly into a JS number, far finer than the 97-way grid.
        if (!i || !j || j === n - i) {
          const key = (Math.round(point.x * 50000) * 131072 + Math.round(point.y * 50000)) * 131072 + Math.round(point.z * 50000);
          const shared = edges.get(key);
          if (shared !== undefined) { face[slot] = shared; continue; }
          edges.set(key, vertices);
        }
        face[slot] = vertices;
        point.toArray(pos, 3 * vertices++);
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) {
      const k = i * side + j;
      indices[at++] = face[k + 1];
      indices[at++] = face[k + side];
      indices[at++] = face[k];
      if (j + i + 1 < n) {
        indices[at++] = face[k + 1];
        indices[at++] = face[k + side + 1];
        indices[at++] = face[k + side];
      }
    }
  }
  base.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  if (detail <= 14) cache.set(detail, geometry.clone());
  return geometry;
}
