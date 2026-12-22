// Where an Earth frame goes: every view with everything on, then with one part off at a time (interleaved, medians).
//   node scripts/earth-bench.mjs [--size 2560x1440] [--msaa 2] [--q "q=low"]
import { open } from "./chrome.mjs";
const opt = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const [width, height] = opt("--size", "2560x1440").split("x").map(Number);
const VIEWS = {
  coast: ["-1500,700,3500", "600,150,-2500"],
  towers: ["200,420,1100", "700,60,-1500"],
  field: ["-4300,g14,-680", "-5200,g20,-2400"],
  forest: ["-3000,g60,-6500", "-2000,g40,-9500"],
  high: ["-5300,12000,17000", "-1000,0,-3000"],
};
const p = await open(`http://localhost:5198/earth-lab.html?msaa=${opt("--msaa", "2")}&${opt("--q", "")}`, { width, height, maxSeconds: 170 });
await p.until("window.__lab?.ready", 90);
const r = await p.ev(`(async () => {
  const L = __lab, W = L.world, views = ${JSON.stringify(VIEWS)}, parts = ["terrain", "city", "water", "nature", "clouds", "post"], out = {};
  const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const only = ${JSON.stringify(opt("--views", ""))}.split(",").filter(Boolean);
  for (const [name, v] of Object.entries(views)) {
    if (only.length && !only.includes(name)) continue;
    L.view(...v);
    L.bench(20);
    const t = { all: [] }; let info;
    for (const k of parts) t[k] = [];
    for (let round = 0; round < 3; round++) for (const k of ["all", ...parts]) {
      if (k === "clouds") L.composer.setWorld(W.scene, []);
      else if (k === "post") L.composer.fx.pass.enabled = false;
      else if (k !== "all" && W[k].object) W[k].object.visible = false;
      const b = L.bench(24);
      if (k === "all") info = b;
      t[k].push(b.total.med);
      if (k === "clouds") L.composer.setWorld(W.scene, W.passes);
      else if (k === "post") L.composer.fx.pass.enabled = true;
      else if (k !== "all" && W[k].object) W[k].object.visible = true;
      await new Promise((r) => setTimeout(r, 0));
    }
    const all = med(t.all);
    out[name] = { all, ...Object.fromEntries(parts.map((k) => [k, +(all - med(t[k])).toFixed(1)])), cpu: info.cpu.med, p95: info.total.p95, calls: info.calls, Mtri: +(info.triangles / 1e6).toFixed(2) };
  }
  return out;
})()`);
console.table(r);
const errors = [...new Set(p.errors)];
if (errors.length) console.log("errors:", errors.slice(0, 3).join("\n").slice(0, 1500));
await p.close();
process.exit(0);
