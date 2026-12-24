/** Reads public/person.bin, written by scripts/build-person.mjs (format: scripts/person/pack.mjs). */
interface Entry {
  at: number;
  n: number;
  stride?: number;
  bits?: number;
  index?: number;
  lo?: number[];
  size?: number;
  mats?: { c: [number, number, number]; r: number; m: number; w: number }[];
  flex?: Record<"elbow" | "knee" | "hip", [number, number]>;
  turn?: number;
  eye?: { x: number; y: number; z: number; r: number };
  fissure?: { x0: number; x1: number };
  lids?: [number, number][];
}
export class PersonAsset {
  private constructor(private toc: Record<string, Entry>, private data: Uint8Array) {}

  private static loading: Promise<PersonAsset> | null = null;
  /** Fetched once, however many people there are. */
  static load(): Promise<PersonAsset> {
    return (PersonAsset.loading ??= PersonAsset.fetch().catch((e) => {
      PersonAsset.loading = null; // a failed download may be tried again
      throw e;
    }));
  }
  private static async fetch() {
    const r = await fetch(`${import.meta.env.BASE_URL}person.bin`);
    if (!r.ok || !r.body) throw new Error(`person.bin: ${r.status}`);
    const raw = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
    const len = new DataView(raw.buffer).getUint32(0, true);
    return new PersonAsset(JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + len))), raw.subarray(4 + len));
  }

  meta(name: string) {
    return this.toc[name];
  }
  /** Undo the byte planes, zigzag and deltas. */
  ints(name: string): Int32Array {
    const e = this.toc[name], stride = e.stride!, n = e.n / stride, two = e.bits! > 8, d = this.data, out = new Int32Array(e.n), full = two ? 65536 : 256;
    let o = e.at;
    for (let s = 0; s < stride; s++) {
      let v = 0;
      for (let i = 0; i < n; i++) {
        const z = two ? d[o + i] | (d[o + n + i] << 8) : d[o + i];
        v = (v + (z & 1 ? -((z + 1) >> 1) : z >> 1)) & (full - 1);
        out[i * stride + s] = v;
      }
      o += n * (two ? 2 : 1);
    }
    return out;
  }
  bytes(name: string): Uint8Array {
    return Uint8Array.from(this.ints(name));
  }
  points(name: string): Float32Array {
    const e = this.toc[name], a = this.ints(name), out = new Float32Array(a.length), k = e.size! / 65535, lo = e.lo!;
    for (let i = 0; i < a.length; i++) out[i] = lo[i % 3] + a[i] * k;
    return out;
  }
  /** Signed numbers, `size` across. */
  steps(name: string): Float32Array {
    const a = this.ints(name), size = this.toc[name].size!, out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = ((a[i] > 32767 ? a[i] - 65536 : a[i]) / 65535) * size;
    return out;
  }
  /** Octahedral unit vectors → signed 16-bit, four to a vertex. */
  normals(name: string, bits: number): Int16Array {
    const a = this.ints(name), full = this.toc[name].bits! > 8 ? 65536 : 256, k = 1 / ((1 << (bits - 1)) - 1), n = a.length / 2, out = new Int16Array(n * 4);
    for (let i = 0; i < n; i++) {
      let x = (a[i * 2] >= full / 2 ? a[i * 2] - full : a[i * 2]) * k, y = (a[i * 2 + 1] >= full / 2 ? a[i * 2 + 1] - full : a[i * 2 + 1]) * k;
      const z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) {
        const p = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1);
        y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1);
        x = p;
      }
      const l = 32767 / Math.hypot(x, y, z);
      out[i * 4] = x * l;
      out[i * 4 + 1] = y * l;
      out[i * 4 + 2] = z * l;
    }
    return out;
  }
  index(name: string): Uint32Array {
    const e = this.toc[name], d = this.data, out = new Uint32Array(e.n);
    let o = e.at, top = 0;
    for (let i = 0; i < e.n; i++) {
      let z = 0, s = 0, b;
      do {
        b = d[o++];
        z |= (b & 127) << s;
        s += 7;
      } while (b & 128);
      const v = top - (z & 1 ? -((z + 1) >>> 1) : z >>> 1);
      out[i] = v;
      if (v >= top) top = v + 1;
    }
    return out;
  }
}
