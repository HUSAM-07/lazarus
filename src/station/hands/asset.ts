import { BufferAttribute, BufferGeometry, LinearMipmapLinearFilter, LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from "three";

/**
 * public/hands.bin and hands.*.webp: the first-person hands, forearms, sleeves and watch, sculpted and baked by
 * `node scripts/hands-build.mjs` (scripts/hands/*.py). The file is a right arm in the wrist bone's frame (metres:
 * fingers down −y, palm −x, thumb −z, the forearm up +y); a left arm is its mirror in x, made here.
 */
interface Entry { at: number; type: string; size: number; n: number; scale?: number }
export interface HandsHead {
  /** Bones of one arm in the order of the skin indices; the game's names without L / R. */
  bones: string[];
  /** Joints that bend, as [finger, joint]: the order of the shader's uFlex. */
  hinges: [number, number][];
  /** The bend (rad) the corrections were made for. */
  ref: number;
  /** Millimetres of skin to one unit of uv. */
  uvmm: number;
  meshes: Record<string, Record<string, Entry>>;
  [k: string]: unknown;
}
const TYPES = { float32: Float32Array, int8: Int8Array, uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array, uint32: Uint32Array } as const;
const BASE = import.meta.env.BASE_URL;

export class HandsAsset {
  private constructor(readonly head: HandsHead, private data: Uint8Array) {}
  private static loading: Promise<HandsAsset> | null = null;
  static load(): Promise<HandsAsset> {
    return (HandsAsset.loading ??= HandsAsset.fetch().catch((e) => {
      HandsAsset.loading = null;
      throw e;
    }));
  }
  private static async fetch() {
    const r = await fetch(`${BASE}hands.bin`);
    if (!r.ok || !r.body) throw new Error(`hands.bin: ${r.status}`);
    const raw = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const len = new DataView(raw.buffer).getUint32(0, true), at = 4 + len + ((4 - ((4 + len) % 4)) % 4);
    return new HandsAsset(JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + len))), raw.subarray(at));
  }

  has(mesh: string) {
    return !!this.head.meshes[mesh];
  }
  entry(mesh: string, name: string) {
    return this.head.meshes[mesh][name];
  }
  private array(e: Entry) {
    const T = TYPES[e.type as keyof typeof TYPES], d = this.data;
    return new T(d.buffer.slice(d.byteOffset + e.at, d.byteOffset + e.at + e.n * e.size * T.BYTES_PER_ELEMENT) as ArrayBuffer);
  }
  /** One mesh as a geometry; `left`: mirrored in x, for the other arm. */
  geometry(mesh: string, left: boolean): BufferGeometry {
    const m = this.head.meshes[mesh], g = new BufferGeometry();
    for (const k in m) {
      const e = m[k], a = this.array(e);
      if (k === "index") {
        if (left) for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; }
        g.setIndex(new BufferAttribute(a, 1));
        continue;
      }
      // Mirror: every vector's x; a tangent's handedness too.
      if (left && (k === "position" || k === "normal" || k === "tangent" || k === "c1" || k === "c2")) {
        for (let i = 0; i < a.length; i += e.size) a[i] = -a[i];
        if (k === "tangent") for (let i = 3; i < a.length; i += 4) a[i] = -a[i];
      }
      const norm = e.type !== "float32" && k !== "skinIndex" && k !== "cj";
      g.setAttribute(k, new BufferAttribute(a, e.size, norm));
    }
    return g;
  }
  /** A picture of the set: `skin` (colour), `nrm`, `orm` (roughness, light through, sky seen), … */
  texture(name: string, colour = false, repeat = false): Texture {
    const t = new TextureLoader().load(`${BASE}hands.${name}.webp`);
    t.colorSpace = colour ? SRGBColorSpace : LinearSRGBColorSpace;
    t.anisotropy = 8;
    t.minFilter = LinearMipmapLinearFilter;
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
    return t;
  }
}
