// Can a floating body reach every part of Harbor? Floods the free space from the docking hatch, all hatches open, round the
// solid things of the built modules (a few seconds, no browser).
//   node scripts/station-reach.mjs
import { rolldown } from "rolldown";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const b = await rolldown({ input: "src/station/layout.ts", logLevel: "silent" });
const { output } = await b.generate({ format: "esm" });
const m = await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
const R = +readFileSync("src/station/crew.ts", "utf8").match(/const RADIUS = ([\d.]+)/)[1], S = 0.1, boxes = m.airBoxes();
const REACH_IN = +readFileSync("src/station/crew.ts", "utf8").match(/const REACH_IN = ([\d.]+)/)[1];
const solids = m.CELLS.flatMap((c) => {
  const f = `public/station/${c.id}.bin`;
  if (!existsSync(f)) return [];
  const raw = readFileSync(f), d = raw[0] === 0x1f ? gunzipSync(raw) : raw;
  return JSON.parse(d.toString("utf8", 4, 4 + d.readUInt32LE(0))).solids;
});
const clear = (x, y, z) => solids.every(([x0, y0, z0, x1, y1, z1]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1), Math.max(z0 - z, 0, z - z1)) >= REACH_IN);
const free = (x, y, z) => clear(x, y, z) && boxes.some((b) => x >= b.min.x + R && x <= b.max.x - R && y >= b.min.y + R && y <= b.max.y - R && z >= b.min.z + R && z <= b.max.z - R);
const seen = new Set(), todo = [[0, 0, 212]];
while (todo.length) {
  const [i, j, k] = todo.pop(), key = `${i},${j},${k}`;
  if (seen.has(key) || !free(i * S, j * S, k * S)) continue;
  seen.add(key);
  todo.push([i + 1, j, k], [i - 1, j, k], [i, j + 1, k], [i, j - 1, k], [i, j, k + 1], [i, j, k - 1]);
}
const got = [...seen].map((s) => s.split(",").map((v) => v * S));
let bad = 0;
const say = (name, x, y, z) => { const d = got.reduce((a, g) => Math.min(a, Math.hypot(g[0] - x, g[1] - y, g[2] - z)), 1e9), ok = d < 0.35; ok || bad++; console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `nearest ${d.toFixed(1)} m`); };
for (const c of m.CELLS) for (const r of c.runs) for (const f of [0.12, 0.5, 0.88]) say(`${c.id} ${r.style} at ${(r.a0 + (r.a1 - r.a0) * f).toFixed(1)}`, ...m.runPoint(r, r.a0 + (r.a1 - r.a0) * f, 0, 0));
say("cup bottom window", m.CUPOLA.x, -2.5, m.CUPOLA.z);
console.log(bad ? `${bad} out of reach` : "all within reach");
process.exit(bad ? 1 : 0);
