// The Earth in the real game (ship, HUD, effects and all), on a MacBook's panel (1512x945 at 2x) unless told otherwise.
//   node scripts/bench-earth.mjs [--ratio 2,1.6] [--only midtown,harbour] [--size 1512x945] [--shots dir] [--eval "js, S = __saad"] [--pace 5]
// ms = GPU-blocking frame (median / p95); fps and late = the real loop, vsync on: late is frames over 22 ms.
import { mkdirSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";
const opt = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const [width, height] = opt("--size", "1512x945").split("x").map(Number), ratios = opt("--ratio", "2").split(",").map(Number);
const only = opt("--only", "").split(",").filter(Boolean), shots = opt("--shots", null), js = opt("--eval", ""), pace = Number(opt("--pace", "5"));
if (shots) mkdirSync(shots, { recursive: true });
// x, y, z (metres, north is -z), speed
const SCENES = { harbour: [-2400, 500, 6200, 120], midtown: [500, 380, 1400, 60], fifth: [-560, 160, 1500, 40], park: [900, 300, -200, 60], field: [6900, 60, 3400, 60], high: [-2400, 9000, 17000, 230] };
const p = await open(`http://localhost:5198/?bench&autostart&earth=-2400,700,6200,120`, { width, height, maxSeconds: 200 });
await p.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
await p.until("window.__saad?.earthSide?.active", 90);
await sleep(1500);
const rows = {};
for (const [name, [x, y, z, v]] of Object.entries(SCENES)) {
  if (only.length && !only.includes(name)) continue;
  for (const r of ratios) {
    const row = await p.ev(`(async () => {
      const S = __saad, V = S.camera.position.constructor, wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const put = () => S.goDown({ position: new V(${x}, ${y}, ${z}), velocity: new V(0, 0, ${-v}) });
      put();
      await wait(700);
      S.renderer.setPixelRatio(${r}); S.composer.setSize(innerWidth, innerHeight);
      ${js};
      await wait(500);
      const gaps = []; let last = performance.now(), t0 = last;
      while (last - t0 < ${pace * 1000}) { await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); gaps.push(n - last); last = n; }
      put();
      await wait(300);
      const b = __bench(60);
      const px = S.renderer.domElement;
      return { b, fps: +(gaps.length * 1000 / (last - t0)).toFixed(1), late: (100 * gaps.filter((g) => g > 22).length / gaps.length).toFixed(1) + "%", px: px.width + "x" + px.height };
    })()`);
    rows[`${name} ${r}`] = { ...(row.b.total ?? row.b), fps: row.fps, late: row.late, px: row.px };
    if (shots) await p.shot(`${shots}/${name}-${r}.png`);
  }
}
console.log(JSON.stringify(rows).slice(0, 300));
console.table(rows);
if (p.errors.length) console.log("errors:", [...new Set(p.errors)].slice(0, 3).join("\n").slice(0, 1200));
await p.close();
process.exit(0);
