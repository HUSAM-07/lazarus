// The layout as a picture, without a browser: node scripts/earth-map.mjs out.png [centre x,z] [span m] [pixels]
import { rolldown } from "rolldown";
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
const root = new URL("..", import.meta.url).pathname, E = "\0map";
const b = await rolldown({ input: E, logLevel: "silent", plugins: [{ name: "e", resolveId: (id) => (id === E ? id : null), load: (id) => (id === E ? `export * from "${root}src/earth/layout.ts";` : null) }] });
const L = await import("data:text/javascript;base64," + Buffer.from((await b.generate({ format: "esm" })).output[0].code).toString("base64"));
const [out, c = "0,0", span = "32768", px = "1000"] = process.argv.slice(2), [cx, cz] = c.split(",").map(Number), N = +px, S = +span, m = S / N;
const img = Buffer.alloc((N * 3 + 1) * N), put = (x, z, r, g, b) => { const i = Math.floor((x - cx) / m + N / 2), j = Math.floor((z - cz) / m + N / 2); if (i >= 0 && j >= 0 && i < N && j < N) img.set([r, g, b], j * (N * 3 + 1) + 1 + i * 3); };
const t0 = performance.now();
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = cx + (i + 0.5 - N / 2) * m, z = cz + (j + 0.5 - N / 2) * m, d = L.inland(x, z), g = L.graded(x, z), k = L.mountain(x, z), h = g > 0.5 ? L.gradedHeight(x, z) : 0;
  const p = L.toGrid(x, z), park = p.s > L.PARK.s0 && p.s < L.PARK.s1 && p.e > L.PARK.e0 && p.e < L.PARK.e1;
  let col = d < 0 || L.riverDistance(x, z) < 0 ? [40, 70, 100 + Math.max(-60, d / 40)] : park ? [60, 120, 50] : [90 + 90 * g + h * 1.2 - 40 * k, 120 + 40 * g + 60 * k, 70 + 90 * g + 100 * k];
  put(x, z, ...col.map((v) => Math.max(0, Math.min(255, v))));
}
const line = (a, b, r, g, bl) => { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / m * 1.5); for (let i = 0; i <= n; i++) put(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n, r, g, bl); };
const G = (s, e) => L.fromGrid(s, e);
for (const a of L.AVENUES) line(G(1550, a.e), G(8000, a.e), 120, 120, 125);
L.BROADWAY.forEach((p, i) => i && line(G(L.BROADWAY[i - 1].s, L.BROADWAY[i - 1].e), G(p.s, p.e), 255, 210, 80));
L.HIGHWAY.forEach((p, i) => i && line(L.HIGHWAY[i - 1], p, 255, 255, 255));
for (const v of L.BRIDGES) { line(v.a, v.b, 255, 60, 60); for (const t of v.at) for (const o of [-2, -1, 0, 1, 2]) put(v.a.x + (v.b.x - v.a.x) * t + o * m, v.a.z + (v.b.z - v.a.z) * t, 0, 0, 0), put(v.a.x + (v.b.x - v.a.x) * t, v.a.z + (v.b.z - v.a.z) * t + o * m, 0, 0, 0); }
for (const l of L.LANDMARKS) for (const [a, c] of [[-1, -1], [-1, 1], [1, 1], [1, -1]].map((q, i, l4) => [q, l4[(i + 1) % 4]])) line(G(l.s + a[0] * l.hs, l.e + a[1] * l.he), G(l.s + c[0] * l.hs, l.e + c[1] * l.he), 160, 0, 160);
const f = L.FIELD, r = f.runway; for (let o = -r.width / 2; o < r.width / 2; o += m / 2) line({ x: r.x0, z: r.z + o }, { x: r.x1, z: r.z + o }, 30, 30, 30);
for (let a = 0; a < 6.3; a += 0.02) put(f.pad.x + Math.cos(a) * f.pad.radius, f.pad.z + Math.sin(a) * f.pad.radius, 20, 20, 20);
put(L.LIBERTY.x, L.LIBERTY.z, 0, 255, 160);
const crc = (() => { const t = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }); return (b) => { let c = ~0; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; }; })();
const chunk = (type, data) => { const h = Buffer.alloc(8), t = Buffer.alloc(4); h.writeUInt32BE(data.length); h.write(type, 4); t.writeUInt32BE(crc(Buffer.concat([h.subarray(4), data]))); return Buffer.concat([h, data, t]); };
const head = Buffer.alloc(13); head.writeUInt32BE(N, 0); head.writeUInt32BE(N, 4); head.set([8, 2, 0, 0, 0], 8);
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(img)), chunk("IEND", Buffer.alloc(0))]));
console.log(`${out}: ${Math.round(performance.now() - t0)} ms`);
