// Frame-time bench of the space game: node scripts/bench-space.mjs <out.json> [--size 2560x1440,3300x1850] [--runs 3]
//   [--only free,earth3] [--frames 120] [--ablate moon,earth] [--eval "js before"] [--shots dir] [--pacing] [--url http://…]
// Every scene is benched `runs` times and the run with the best median kept (other work shares the machine).
// 3300×1850 is what the 6 MP budget (src/render/resolution.ts) gives a 5K display.
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { open, sleep } from "./chrome.mjs";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? def : args[i + 1]?.startsWith("--") || args[i + 1] === undefined ? true : args[i + 1];
};
const out = args[0]?.startsWith("--") ? null : args[0];
const sizes = opt("size", "2560x1440,3300x1850").split(",").map((s) => s.split("x").map(Number));
const runs = Number(opt("runs", 3)), frames = Number(opt("frames", 120));
const only = opt("only", null)?.split(",");
const base = opt("url", "http://localhost:5198/");
const shots = opt("shots", null);
if (shots) mkdirSync(shots, { recursive: true });

// Each scene: a mission to launch, then a position and look-at (world metres), as an expression over S = window.__saad.
const E = "[-62000,24000,-98000]";
/** The ship waits 81 km from the Earth: nearer than 75 the game starts building the surface world, which is another bench. */
const parked = `(()=>{const V=S.flight.position.constructor,e=new V(...${E});return [new V(1,1,1).normalize().multiplyScalar(90000).add(e),e]})()`;
/** The camera alone, `alt` m over the day side, looking at a point `tilt` radians along the surface. */
const earthFrom = (alt, tilt) => `(()=>{const V=S.flight.position.constructor,e=new V(...${E}),u=new V(0.75,0.35,0.55).normalize(),t=new V(0,1,0).cross(u).normalize();
  const local=(v)=>v.sub(S.flight.position).applyQuaternion(S.flight.quaternion.clone().invert()).toArray();
  __photoLocal(local(e.clone().addScaledVector(u,9000+${alt})), local(e.clone().addScaledVector(u,9000*Math.cos(${tilt})).addScaledVector(t,9000*Math.sin(${tilt}))));})()`;
const SCENES = {
  menu: { mission: null },
  free: { mission: "free" },
  shards: { mission: "free", at: "(()=>{const V=S.flight.position.constructor,b=new V(0.35,0.25,1).normalize();return [b.clone().multiplyScalar(1200*2.9),new V()]})()" },
  moon: { mission: "free", at: "(()=>{const V=S.flight.position.constructor,b=new V(0.7,0.5,0.3).normalize(),t=new V(0,1,0).cross(b).normalize();return [b.clone().multiplyScalar(S.moonShape.surfaceRadius(b)+110),b.clone().multiplyScalar(1200).addScaledVector(t,700)]})()" },
  base: { mission: "free", at: "(()=>{const c=S.base.pad.center,V=c.constructor,b=c.clone().normalize(),t=new V(1,0,0).cross(b).normalize();return [c.clone().addScaledVector(b,45).addScaledVector(t,190),c.clone().addScaledVector(b,8)]})()" },
  harbor: { mission: "free", at: "(()=>{const h=S.harbor.root.position;return [h.clone().add(new h.constructor(120,60,260)),h.clone()]})()" },
  earth100: { mission: "free", at: parked, cam: earthFrom(100000, 0) },
  earth30: { mission: "free", at: parked, cam: earthFrom(30000, 0.1) },
  earth12: { mission: "free", at: parked, cam: earthFrom(12000, 0.3) },
  earth3: { mission: "free", at: parked, cam: earthFrom(3000, 0.6) },
};
const names = Object.keys(SCENES).filter((n) => !only || only.includes(n));
const report = { when: new Date().toISOString(), commit: execSync("git rev-parse --short HEAD").toString().trim(), scenes: {} };

for (const [width, height] of sizes) {
  const t0 = Date.now();
  const p = await open(`${base}?bench`, { width, height, maxSeconds: 280 });
  await p.until("window.__saad && window.__saad.menus.current === 'menu'", 60);
  const key = `${width}x${height}`;
  report[key] = { firstFrameMs: await p.ev("Math.round(performance.now())"), waitedForLock: p.waited, wall: Date.now() - t0 };
  await sleep(1500);
  const pre = opt("eval", null);
  if (pre) await p.ev(`(()=>{const S=__saad;${pre}})()`);
  const ablate = opt("ablate", "").toString().split(",").filter(Boolean);
  for (const a of ablate) await p.ev(`__ablate(${JSON.stringify(a)}, false)`);
  let flying = false;
  for (const name of names) {
    const s = SCENES[name];
    if (s.mission && !flying) {
      // Dev flight (?mission=) needs no pointer lock; the menu needs a page without it.
      flying = true;
      await p.send("Page.navigate", { url: `${base}?bench&mission=free` });
      await sleep(500);
      await p.until("window.__saad && window.__saad.runner.def", 60);
      await sleep(2500);
      report[key].hitches = await p.ev("__hitches");
      if (pre) await p.ev(`(()=>{const S=__saad;${pre}})()`);
      for (const a of ablate) await p.ev(`__ablate(${JSON.stringify(a)}, false)`);
    }
    if (s.mission) {
      await p.ev(`__saad.launch(${JSON.stringify(s.mission)})`);
      await sleep(1200);
      await p.ev("window.__devTick = undefined; 0");
      if (s.at) await p.ev(`(()=>{const S=__saad;const [a,l]=${s.at};S.flight.reset(a,l);S.camera.position.copy(a);})()`);
    }
    // Hold still: the ship coasting through the bench would change the view between runs.
    await p.ev(`(()=>{const S=__saad,f=S.craft,a=f.position.clone(),q=f.quaternion.clone();window.__devTick=()=>{if(${!!s.at}){f.position.copy(a);f.quaternion.copy(q);f.velocity.set(0,0,0)}};})()`);
    if (s.cam) await p.ev(`(()=>{const S=__saad;${s.cam}})()`);
    await p.ev("__bench(40)");
    let best = null;
    for (let i = 0; i < runs; i++) {
      const r = await p.ev(`__bench(${frames})`);
      if (!best || r.total.med < best.total.med) best = r;
    }
    (report.scenes[name] ??= {})[key] = best;
    const c = best;
    console.log(`${key} ${name.padEnd(9)} total ${String(c.total.med).padStart(6)} / ${String(c.total.p95).padEnd(6)} sim ${c.sim.med} shadows ${c.shadows.med} refl ${c.reflections.med} hud ${c.hud.med} render+gpu ${c["render+gpu"].med} · ${c.calls} calls ${(c.triangles / 1e6).toFixed(2)} Mtri ${c.programs} prog`);
    if (shots) console.log("  brightness", await p.shot(`${shots}/${name}-${key}.png`));
  }
  await p.ev("window.__devTick = undefined; 0");
  report[key].errors = p.errors;
  if (p.errors.length) console.log("ERRORS", p.errors.slice(0, 5));
  await p.close();
}

// Real pacing: requestAnimationFrame intervals and hitches over the first 15 s of free flight, then heap growth over half a minute (others wait for this Chrome).
if (opt("pacing", false)) {
  const [width, height] = sizes[0];
  const p = await open(`${base}?mission=free&demo`, { width, height, maxSeconds: 90 });
  await p.until("!!window.__saad", 60); // !!: the object itself is too big to send back
  await p.ev(`(()=>{const d=window.__dt=[];let l=performance.now();const f=(t)=>{d.push(t-l);l=t;requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
  await sleep(15000);
  const pace = await p.ev(`(()=>{const a=__dt.slice(5).sort((x,y)=>x-y);return {frames:a.length,med:a[a.length>>1],p95:a[Math.floor(a.length*.95)],p99:a[Math.floor(a.length*.99)],max:a.at(-1),over25:a.filter(x=>x>25).length,hitches:__hitches,ratio:__saad.adaptive.ratio}})()`);
  await p.send("HeapProfiler.enable");
  const heap = async () => (await p.send("HeapProfiler.collectGarbage"), await p.ev("performance.memory.usedJSHeapSize"));
  const h0 = await heap(), raw0 = await p.ev("performance.memory.usedJSHeapSize");
  await sleep(10000);
  const raw1 = await p.ev("performance.memory.usedJSHeapSize"); // before a collection: the garbage made
  await sleep(20000);
  const h1 = await heap();
  report.pacing = { ...pace, heapMB: +(h0 / 1e6).toFixed(1), leakMBperMin: +(((h1 - h0) / 1e6) * 2).toFixed(2), garbageMBper10s: +((raw1 - raw0) / 1e6).toFixed(2) };
  console.log("pacing", JSON.stringify(report.pacing));
  await p.close();
}
try {
  const dir = new URL("../dist/assets/", import.meta.url).pathname;
  report.bundle = Object.fromEntries(readdirSync(dir).map((f) => [f, { kB: Math.round(readFileSync(dir + f).length / 1e3), gz: Math.round(gzipSync(readFileSync(dir + f)).length / 1e3) }]));
} catch {}
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ first: sizes.map(([w, h]) => report[`${w}x${h}`]), bundle: report.bundle }));
process.exit(0);
