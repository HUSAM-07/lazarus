import { Box3, BufferAttribute, BufferGeometry, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, Sphere, Texture, Vector3 } from "three";

/**
 * The props' two files: `props.bin` (scripts/station/props_build.py: a gzipped JSON head, then each prop's corners and
 * triangles) and `props.webp`, the sheet with all their print (scripts/props-art.mjs). Fetched once, kept.
 */
interface Head {
  props: Record<string, { lo: number[]; hi: number[]; step: number; solid: number }>;
  toc: Record<string, { at: number; n: number; stride: number; delta?: number }>;
}
export interface Shape {
  geometry: BufferGeometry;
  /** Corners are 16-bit steps from `lo` (m). */
  lo: Vector3;
  step: number;
  /** Some of it is clear film, drawn after the rest. */
  clear: boolean;
}
export interface PropFiles {
  shapes: Map<string, Shape>;
  sheet: Texture;
}

function ints(d: Uint8Array, t: Head["toc"][string]) {
  const { n, stride } = t, o = new Uint16Array(n * stride);
  for (let s = 0; s < stride; s++) {
    const lo = t.at + 2 * s * n, hi = lo + n;
    let v = 0;
    for (let i = 0, k = s; i < n; i++, k += stride) {
      const c = d[lo + i] | (d[hi + i] << 8);
      o[k] = v = t.delta ? (v + ((c >> 1) ^ -(c & 1))) & 0xffff : c;
    }
  }
  return o;
}

export function unpack(raw: ArrayBuffer): Map<string, Shape> {
  const n = new DataView(raw).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n))) as Head, d = new Uint8Array(raw, 4 + n);
  const out = new Map<string, Shape>();
  for (const [name, p] of Object.entries(head.props)) {
    const get = (k: string) => ints(d, head.toc[`${name}.${k}`]), pos = get("pos"), mat = get("mat"), nor = get("nor"), uv = get("uv"), etc = get("etc"), run = get("idx"), count = mat.length;
    const at = new Uint16Array(count * 4), dir = new Int16Array(count * 2), aux = new Uint16Array(count * 2);
    for (let i = 0; i < count; i++) {
      at.set([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], mat[i]], i * 4);
      dir.set([nor[i * 2], nor[i * 2 + 1]], i * 2);
      aux[i * 2] = etc[i];
    }
    const idx = new Uint16Array(run.length);
    for (let i = 0, top = -1; i < run.length; i++) (idx[i] = top + 1 - run[i]), (top = Math.max(top, idx[i]));
    const g = new BufferGeometry();
    g.setAttribute("aAt", new BufferAttribute(at, 4));
    g.setAttribute("aNor", new BufferAttribute(dir, 2));
    g.setAttribute("aUv", new BufferAttribute(uv, 2));
    g.setAttribute("aEtc", new BufferAttribute(aux, 2));
    g.setIndex(new BufferAttribute(idx, 1));
    // Room for what swings (straps, cords).
    const box = new Box3(new Vector3(...p.lo), new Vector3(...p.hi)).expandByScalar(0.06);
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new Sphere());
    out.set(name, { geometry: g, lo: new Vector3(...p.lo), step: p.step, clear: p.solid < idx.length / 3 });
  }
  return out;
}

async function load(base: string): Promise<PropFiles> {
  const [shapes, sheet] = await Promise.all([
    fetch(`${base}station/props.bin`).then(async (r) => {
      if (!r.ok) throw new Error(`props.bin: ${r.status}`);
      const raw = new Uint8Array(await r.arrayBuffer());
      // Some servers unpack a gzipped file on the way, some don't.
      return unpack(raw[0] === 0x1f && raw[1] === 0x8b ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : raw.buffer);
    }),
    fetch(`${base}station/props.webp`).then(async (r) => {
      if (!r.ok) throw new Error(`props.webp: ${r.status}`);
      // Colour times alpha, so that smaller copies of it blend right at the edge of the ink; the shader divides again.
      const page = await createImageBitmap(await r.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "premultiply" }), t = new Texture(page);
      t.colorSpace = NoColorSpace;
      t.flipY = false;
      t.generateMipmaps = true;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.anisotropy = 8;
      t.needsUpdate = true;
      t.onUpdate = () => page.close();
      return t;
    }),
  ]);
  return { shapes, sheet };
}

let files: Promise<PropFiles> | null = null;
/** The files, fetched on the first call; tried again after a failure. */
export function propFiles(base = import.meta.env.BASE_URL) {
  files ??= load(base).catch((e) => ((files = null), Promise.reject(e)));
  return files;
}
