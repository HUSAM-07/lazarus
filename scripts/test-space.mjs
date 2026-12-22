// The space side, end to end in a real browser: Moon landing and moonwalk, asteroid landing, first person, missions start.
//   node scripts/test-space.mjs [moon] [rock] [missions]      (no names: all of them, one page each)
import { open, sleep } from "./chrome.mjs";
const want = process.argv.slice(2), base = "http://localhost:5198/?bench&warp=6&mission=";
let failed = 0;
const check = (name, ok, info = "") => (console.log(ok ? "PASS" : "FAIL", name, info), ok || failed++);
const tap = (p, k) => p.ev(`__saad.input.press("${k}"), new Promise(r => setTimeout(() => (__saad.input.release("${k}"), r(1)), 120))`);
const cases = {
  async moon() {
    const p = await open(base + "m7", { width: 1000, height: 640, maxSeconds: 110 });
    try {
      await p.until("window.__saad?.runner.def && __saad.ship.root.visible", 40);
      await sleep(1500);
      await tap(p, "KeyP");
      await p.until("__saad.lazSim.landed || window.__lastCrash", 60);
      check("Moon: autopilot lands on the pad", await p.ev("__saad.lazSim.landed && !window.__lastCrash"), await p.ev("window.__lastCrash"));
      await p.until("__saad.lazSim.settle > 1.2", 10);
      await tap(p, "KeyG");
      await p.until("__saad.eva.onFoot && !__saad.eva.astro.scripted", 30);
      const a = await p.ev("__saad.eva.astro.walked");
      await p.ev(`__saad.input.press("KeyW")`);
      await sleep(1500);
      await p.ev(`__saad.input.release("KeyW")`);
      check("Moon: walks outside", (await p.ev("__saad.eva.astro.walked")) - a > 3, (await p.ev("__saad.eva.astro.walked")) - a);
      check("Moon: no page errors", !p.errors.length, p.errors.slice(0, 2).join(" ").slice(0, 400));
    } catch (e) { check("Moon", false, String(e).slice(0, 600)); }
    await p.close();
  },
  async rock() {
    const p = await open(base + "free", { width: 1000, height: 640, maxSeconds: 110 });
    try {
      await p.until("window.__saad?.runner.def", 40);
      await sleep(1000);
      // Beside the biggest loose rock away from the Moon, drifting with it.
      const at = await p.ev(`(() => { const s = __saad, V = s.flight.position.constructor; let best = null;
        for (const c of s.debris.colliders) { if (!c.alive || c.radius < 24 || c.radius > 120) continue; const w = s.debris.group.localToWorld(c.local.clone()); if (w.length() < 2600) continue; if (!best || c.radius > best.c.radius) best = { c, w }; }
        const out = best.w.clone().normalize(), pos = best.w.clone().addScaledVector(out, best.c.radius + 130), v = new V(); s.debris.velocityAt(best.c, v);
        s.flight.reset(pos, best.w.clone().addScaledVector(new V(0, 1, 0), 900), v); return best.c.radius; })()`);
      await tap(p, "KeyP");
      await p.until("__saad.rockLand.landed || window.__lastCrash", 60);
      check("Asteroid: autopilot sets down", await p.ev("__saad.rockLand.landed && !window.__lastCrash"), `r ${at?.toFixed(0)} m ${(await p.ev("window.__lastCrash")) ?? ""}`);
      check("Asteroid: no page errors", !p.errors.length, p.errors.slice(0, 2).join(" ").slice(0, 400));
    } catch (e) { check("Asteroid", false, String(e).slice(0, 600)); }
    await p.close();
  },
  async missions() {
    const p = await open(base + "free", { width: 1000, height: 640, maxSeconds: 110 });
    try {
      await p.until("window.__saad?.runner.def", 40);
      for (const id of ["m1", "m2", "m3", "m4", "m5", "m6", "m8", "m9"]) {
        await p.ev(`__saad.launch("${id}")`);
        await sleep(2200);
        const s = await p.ev(`({ id: __saad.runner.def.id, st: __saad.runner.state })`);
        const lum = await p.shot(`${process.env.TMPDIR ?? "/tmp/"}lazarus-${id}.png`);
        check(`Mission ${id} starts`, s.id === id && s.st === "active" && lum > 1, `${s.st} brightness ${lum}`);
      }
      await tap(p, "KeyV");
      check("Missions: no page errors", !p.errors.length, p.errors.slice(0, 2).join(" ").slice(0, 400));
    } catch (e) { check("Missions", false, String(e).slice(0, 600)); }
    await p.close();
  },
};
for (const [n, run] of Object.entries(cases)) if (!want.length || want.includes(n)) await run();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
