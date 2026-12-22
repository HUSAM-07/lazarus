// Pictures and timings of the Earth lab in one Chrome session.
//   node scripts/earth-shot.mjs <outDir> "name|cam|look" ... [--q "only=terrain,light"] [--size 1440x900] [--bench] [--eval "js"]
//   cam / look: x,y,z in metres; y may be g+30 (30 m above the ground there).
import { mkdirSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const flag = (n) => { const i = args.indexOf(n); return i >= 0 && !!args.splice(i, 1); };
const query = opt("--q", ""), size = opt("--size", "1440x900").split("x").map(Number), js = opt("--eval", null), port = opt("--port", "5198"), bench = flag("--bench");
const [out, ...views] = args;
mkdirSync(out, { recursive: true });
const p = await open(`http://localhost:${port}/earth-lab.html?${query}`, { width: size[0], height: size[1] });
try {
  await p.until("window.__lab?.ready", 100);
  console.log("built", JSON.stringify(await p.ev("__lab.world.timings")));
  if (js) console.log("eval", JSON.stringify(await p.ev(js)));
  for (const v of views) {
    const [name, cam, look] = v.split("|");
    await p.ev(`(__lab.view("${cam}", "${look}"), Array.from({ length: 24 }, () => __lab.frame(1 / 60)), 1)`);
    await sleep(80);
    await p.ev("__lab.frame(1 / 60), 1");
    console.log(name, "brightness", await p.shot(`${out}/${name}.png`), bench ? JSON.stringify(await p.ev("__lab.bench(60)")) : "");
  }
} catch (e) {
  console.error(String(e).slice(0, 3000));
}
console.log("errors:", p.errors.length ? [...new Set(p.errors)].slice(0, 8).join("\n").slice(0, 4000) : "none");
await p.close();
process.exit(0);
