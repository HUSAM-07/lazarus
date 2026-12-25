/**
 * Arrays in a file, small: numbers are rounded to a `step`, each stored as its difference from what its neighbours in the grid
 * (left, above) lead one to expect, low bytes first, then the higher ones, and the whole gzipped. Written by
 * scripts/build-earth.mjs, read in a worker (loadPack) or wherever `unpack` is called.
 */
export type Numbers = Float32Array | Int16Array | Uint8Array | Uint32Array;
const KINDS = { Float32Array, Int16Array, Uint8Array, Uint32Array };
interface Entry { kind: keyof typeof KINDS; n: number; stride: number; row: number; step: number | number[]; at: number }
export interface Shape {
  /** Numbers per cell or corner; each of them is a sequence of its own. */
  stride: number;
  /** Cells in a row of a grid; 0: a plain list. */
  row: number;
  /** What a number is rounded to (floats), for all or for each of the `stride`. 0: every bit is kept. */
  step: number | number[];
}

export function pack(meta: unknown, arrays: Record<string, [Numbers, Shape]>): Uint8Array {
  const toc: Record<string, Entry> = {}, parts: Uint8Array[] = [];
  let at = 0;
  for (const [name, [a, s]] of Object.entries(arrays)) {
    const n = a.length, kind = a.constructor.name as Entry["kind"], out = new Uint8Array(n * 4), step = steps(s.step, s.stride), v = s.step ? Int32Array.from(a, (x, i) => Math.round(x / step[i % s.stride])) : kind === "Float32Array" ? new Int32Array(a.buffer, a.byteOffset, n) : Int32Array.from(a);
    each(n, s.stride, s.row, (i, k, guess) => {
      const d = (v[i] - guess(v)) | 0, z = (d << 1) ^ (d >> 31);
      out[k] = z, (out[n + k] = z >>> 8), (out[2 * n + k] = z >>> 16), (out[3 * n + k] = z >>> 24);
    });
    toc[name] = { kind, n, stride: s.stride, row: s.row, step: s.step, at };
    parts.push(out), (at += out.length);
  }
  const head = new TextEncoder().encode(JSON.stringify({ meta, toc })), file = new Uint8Array(4 + head.length + at);
  new DataView(file.buffer).setUint32(0, head.length, true);
  file.set(head, 4);
  at = 4 + head.length;
  for (const p of parts) file.set(p, at), (at += p.length);
  return file;
}

export function unpack(file: Uint8Array): { meta: unknown; arrays: Record<string, Numbers> } {
  const len = new DataView(file.buffer, file.byteOffset).getUint32(0, true), { meta, toc } = JSON.parse(new TextDecoder().decode(file.subarray(4, 4 + len))) as { meta: unknown; toc: Record<string, Entry> };
  const arrays: Record<string, Numbers> = {};
  for (const [name, e] of Object.entries(toc)) {
    const { n } = e, v = new Int32Array(n), b = file.subarray(4 + len + e.at, 4 + len + e.at + 4 * n);
    each(n, e.stride, e.row, (i, k, guess) => {
      const z = b[k] | (b[n + k] << 8) | (b[2 * n + k] << 16) | (b[3 * n + k] << 24);
      v[i] = (guess(v) + ((z >>> 1) ^ -(z & 1))) | 0;
    });
    const step = steps(e.step, e.stride);
    arrays[name] = e.step ? Float32Array.from(v, (x, i) => x * step[i % e.stride]) : e.kind === "Float32Array" ? new Float32Array(v.buffer) : new KINDS[e.kind](v);
  }
  return { meta, arrays };
}

const steps = (s: number | number[], n: number) => (typeof s === "number" ? Array<number>(n).fill(s) : s);

/** Every number once: its place, its place in the file, and what the ones before it make one expect. */
function each(n: number, stride: number, row: number, f: (i: number, k: number, guess: (v: Int32Array) => number) => void) {
  const up = row * stride;
  let i = 0;
  const plane = (v: Int32Array) => {
    const left = i % up >= stride, above = i >= up;
    return ((left ? v[i - stride] : 0) + (above ? v[i - up] : 0) - (left && above ? v[i - up - stride] : 0)) | 0;
  }, line = (v: Int32Array) => (i >= stride ? v[i - stride] : 0), guess = row ? plane : line;
  let k = 0;
  for (let s = 0; s < stride; s++) for (i = s; i < n; i += stride) f(i, k++, guess);
}

/** Fetch and unpack. */
export async function loadPack(url: string) {
  // The terrain and car workers can generate their own geometry if a download stalls.
  // The deadline also applies while reading the response body after headers arrive.
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  let raw = new Uint8Array(await r.arrayBuffer());
  // Some servers unpack a gzipped file on the way, some don't.
  if (raw[0] === 0x1f && raw[1] === 0x8b) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  return unpack(raw);
}
