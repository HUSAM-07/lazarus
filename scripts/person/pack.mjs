// The asset: a JSON table of contents, then every array delta-coded and split into byte planes, the lot gzipped. src/person/asset.ts reads it back.
import { gzipSync } from "node:zlib";
export class Pack {
  toc = {}; parts = []; at = 0;
  /** ints: values already quantised to `bits` (≤ 16 per plane pair); stride: how many numbers a vertex has. */
  ints(name, a, stride, { bits = 16, meta = {} } = {}) {
    const n = a.length / stride, two = bits > 8, out = new Uint8Array(a.length * (two ? 2 : 1)), mask = two ? 0xffff : 0xff;
    let o = 0;
    for (let s = 0; s < stride; s++) {
      let last = 0;
      const lo = o, hi = o + n;
      for (let i = 0; i < n; i++) {
        const v = a[i * stride + s] & mask; let d = (v - last) & mask; last = v;
        const half = two ? 0x8000 : 0x80; d = d >= half ? ((mask + 1 - d) * 2 - 1) : d * 2; // zigzag
        out[lo + i] = d & 255; if (two) out[hi + i] = d >> 8;
      }
      o += n * (two ? 2 : 1);
    }
    this.toc[name] = { at: this.at, n: a.length, stride, bits, ...meta };
    this.parts.push(Buffer.from(out)); this.at += out.length;
  }
  /** Triangle indices as signed varints of the step from the highest index so far (most are small). */
  index(name, idx) {
    const out = []; let top = 0;
    for (const i of idx) { let d = top - i; d = d < 0 ? -d * 2 - 1 : d * 2; while (d > 127) { out.push((d & 127) | 128); d >>>= 7; } out.push(d); if (i >= top) top = i + 1; }
    this.toc[name] = { at: this.at, n: idx.length, bytes: out.length, index: 1 };
    const b = Buffer.from(out); this.parts.push(b); this.at += b.length;
  }
  end() {
    const head = Buffer.from(JSON.stringify(this.toc)), size = Buffer.alloc(4); size.writeUInt32LE(head.length);
    return gzipSync(Buffer.concat([size, head, ...this.parts]), { level: 9 });
  }
}
/** Unit vectors → two numbers (octahedral), `bits` each, signed. */
export function octa(n, bits) {
  const k = (1 << (bits - 1)) - 1, out = new Int32Array((n.length / 3) * 2);
  for (let i = 0; i < n.length / 3; i++) {
    let x = n[i * 3], y = n[i * 3 + 1], z = n[i * 3 + 2]; const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= s; y /= s; z /= s;
    if (z < 0) { const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), b = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = a; y = b; }
    out[i * 2] = Math.round(x * k); out[i * 2 + 1] = Math.round(y * k);
  }
  return out;
}
