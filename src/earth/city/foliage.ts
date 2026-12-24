import { BufferGeometry, DataTexture, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, RedFormat, UnsignedByteType } from "three";
import { mulberry32 } from "../../engine/noise";

// What street/trees.ts builds its crowns from.

/** A sprig of leaves as coverage, with its own mips so distant crowns stay full. */
export function leafTexture(): DataTexture {
  const N = 128, rand = mulberry32(5), a = new Uint8Array(N * N);
  for (let i = 0; i < 95; i++) {
    const r = Math.sqrt(rand()) * 0.4, t = rand() * 6.283, cx = (0.5 + Math.cos(t) * r) * N, cy = (0.5 + Math.sin(t) * r) * N, dir = t + (rand() - 0.5) * 2, L = (0.05 + 0.035 * rand()) * N, W = L * 0.5;
    const shade = 120 + 135 * rand();
    for (let y = Math.max(0, Math.floor(cy - L)); y < Math.min(N, cy + L); y++)
      for (let x = Math.max(0, Math.floor(cx - L)); x < Math.min(N, cx + L); x++) {
        const u = ((x - cx) * Math.cos(dir) + (y - cy) * Math.sin(dir)) / L, v = (-(x - cx) * Math.sin(dir) + (y - cy) * Math.cos(dir)) / W;
        if (u * u + Math.abs(v) < 1) a[y * N + x] = shade;
      }
  }
  const t = new DataTexture(a, N, N, RedFormat, UnsignedByteType);
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Share one unit mesh between chunks: only the instance attributes differ. */
export function instanced(base: BufferGeometry, attributes: Record<string, [Float32Array, number]>, count: number): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  g.setIndex(base.getIndex());
  for (const [k, [a, size]] of Object.entries(attributes)) g.setAttribute(k, new InstancedBufferAttribute(a, size));
  g.instanceCount = count;
  return g;
}
