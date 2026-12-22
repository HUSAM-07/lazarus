// The Earth, end to end in a real browser, driven through the game's own keys.
//   node scripts/test-earth.mjs [entry] [land] [water] [deck] [climb]   (no names: all)  --out <dir> for the pictures
import { mkdirSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";
const args = process.argv.slice(2), oi = args.indexOf("--out"), out = oi < 0 ? `${process.env.TMPDIR ?? "/tmp/"}lazarus-earth` : args.splice(oi, 2)[1];
mkdirSync(out, { recursive: true });
let failed = 0;
const check = (name, ok, info = "") => (console.log(ok ? "PASS" : "FAIL", name, info), ok || failed++);
const url = (q) => `http://localhost:5198/?bench&${q}`;
const tap = (p, k) => p.ev(`__saad.input.press("${k}"), new Promise(r => setTimeout(() => (__saad.input.release("${k}"), r(1)), 120))`);
const tele = (p) => p.ev(`(() => { const t = __saad.earthSide?.tele, a = __saad.earthSide?.air; return t && { on: __saad.earthSide.active, alt: Math.round(t.asl), agl: Math.round(t.agl), v: Math.round(t.airspeed), mach: +t.mach.toFixed(2), g: +t.g.toFixed(1), heat: +t.heat.toFixed(2), vs: +t.vs.toFixed(1), km: +(__saad.earthSide.toField / 1000).toFixed(1), landed: t.landed, afloat: t.afloat, surface: t.surface, ap: a.autopilot, x: Math.round(a.position.x), z: Math.round(a.position.z), crash: window.__lastCrash ?? null }; })()`);
const session = async (name, q, run, o = {}) => {
  const p = await open(url(q), { width: 1440, height: 810, maxSeconds: 200, ...o });
  try {
    await run(p);
    check(`${name}: no page errors`, !p.errors.length, [...new Set(p.errors)].slice(0, 3).join(" | ").slice(0, 900));
  } catch (e) {
    check(name, false, String(e).slice(0, 900));
  }
  await p.close();
};
const ready = (p) => p.until("window.__saad?.earthSide?.active", 120);
const cases = {
  // M-10 from space: the globe, the plasma, the swap, the descent, the autopilot onto the pad.
  entry: () => session("Entry", "warp=2&mission=m10", async (p) => {
    await p.until("window.__saad?.runner.def?.id === 'm10'", 40);
    await sleep(1200);
    await p.shot(`${out}/1-globe.png`);
    await p.until("__saad.earthSide?.tele.heat > 0.5 || __saad.earthSide?.active", 60);
    await p.shot(`${out}/2-plasma.png`);
    const t0 = Date.now();
    await ready(p);
    check("Entry: swaps to the Earth", true, `${((Date.now() - t0) / 1000).toFixed(1)} s behind the plasma`);
    let n = 3, last = null;
    for (let i = 0; i < 60; i++) {
      await sleep(3000);
      const t = await tele(p);
      console.log("  ", JSON.stringify(t));
      if (i % 4 === 0) await p.shot(`${out}/${n++}-descent.png`);
      last = t;
      if (t.crash || t.landed) break;
      if (t.v < 420 && t.ap === "off") await tap(p, "KeyP");
    }
    check("Entry: landed in one piece", last.landed && !last.crash, JSON.stringify(last));
    console.log("   hitches", JSON.stringify(await p.ev("__hitches.slice(-12)")));
  }),
  // Approach autopilot from the coast, onto the pad; then lift off again.
  land: () => session("Landing", "autostart&warp=3&earth=-7000,900,6500,150", async (p) => {
    await ready(p);
    await sleep(600);
    await p.shot(`${out}/land-1.png`);
    await tap(p, "KeyP");
    await sleep(6000);
    await p.shot(`${out}/land-2.png`);
    await p.until("__saad.earthSide.tele.landed || window.__lastCrash", 90);
    const t = await tele(p);
    check("Landing: autopilot sets down on the pad", t.landed && !t.crash && t.km < 0.03, JSON.stringify(t));
    await sleep(800);
    await p.shot(`${out}/land-3.png`);
    const y0 = await p.ev("__saad.earthSide.air.position.y");
    await sleep(1500);
    check("Landing: rests still", Math.abs((await p.ev("__saad.earthSide.air.position.y")) - y0) < 0.03);
    await p.ev(`__saad.input.press("Space")`);
    await sleep(2500);
    await p.ev(`__saad.input.release("Space")`);
    check("Landing: lifts off again", (await tele(p)).agl > 5, JSON.stringify(await tele(p)));
  }),
  // Out of the ship on the pad: down the ramp, run, jump (9.81 m/s²: over in about half a second), back in.
  walk: () => session("Walk", "autostart&warp=2&earth=-4300,45,-720,0,1", async (p) => {
    await ready(p);
    await p.ev(`__saad.input.press("KeyC")`);
    await p.until("__saad.earthSide.tele.landed || window.__lastCrash", 60);
    await p.ev(`__saad.input.release("KeyC")`);
    await tap(p, "KeyG");
    await p.until("__saad.earthSide.walk.state === 'walking'", 40);
    await p.shot(`${out}/walk-1.png`);
    const a = await p.ev("__saad.earthSide.walk.astro.walked");
    await p.ev(`__saad.input.press("KeyW", "ShiftLeft")`);
    await sleep(2500);
    await p.ev(`__saad.input.release("KeyW", "ShiftLeft")`);
    const d = (await p.ev("__saad.earthSide.walk.astro.walked")) - a;
    check("Walk: runs", d > 8, `${d.toFixed(1)} m`);
    await sleep(600);
    const j = await p.ev(`new Promise((done) => { const w = __saad.earthSide.walk, y0 = w.position.y; let top = 0, t = 0; __saad.input.press("Space"); window.__devTick = (dt) => { top = Math.max(top, w.position.y - y0); t += dt; if (t > 0.1) __saad.input.release("Space"); if (t > 0.3 && w.astro.onGround) { window.__devTick = null; done({ top, t }); } }; })`);
    check("Walk: jump under 9.81 m/s²", j.top > 0.25 && j.top < 0.45 && j.t < 0.75, JSON.stringify(j));
    await p.shot(`${out}/walk-2.png`);
    await tap(p, "KeyV");
    await sleep(700);
    await p.shot(`${out}/walk-3.png`);
  }),
  // Set down gently on the bay: it floats.
  water: () => session("Water", "autostart&warp=3&earth=3000,45,3200,0", async (p) => {
    await ready(p);
    await p.ev(`__saad.input.press("KeyC")`);
    await p.until("__saad.earthSide.tele.afloat || __saad.earthSide.tele.landed || window.__lastCrash", 60);
    await p.ev(`__saad.input.release("KeyC")`);
    await sleep(2000);
    const t = await tele(p);
    check("Water: floats", t.surface === "water" && !t.crash, JSON.stringify(t));
    await p.shot(`${out}/water.png`);
  }),
  // The flight deck over the city: no z-fighting, the panel lit.
  deck: () => session("Flight deck", "autostart&earth=-1500,700,3500,140", async (p) => {
    await ready(p);
    await tap(p, "KeyV");
    await sleep(1500);
    check("Flight deck: draws", (await p.shot(`${out}/deck.png`)) > 15);
    await tap(p, "KeyV");
    await sleep(800);
    await p.shot(`${out}/chase.png`);
  }),
  // Straight back up: through 32 km and out over the globe.
  climb: () => session("Climb", "autostart&warp=4&earth=0,29000,30000,900", async (p) => {
    await ready(p);
    await p.ev(`(() => { const a = __saad.earthSide.air; a.velocity.set(0, 700, -300); const V = a.position.constructor; a.quaternion.setFromUnitVectors(new V(0, 0, -1), new V(0, 0.92, -0.39).normalize()); __saad.input.press("ShiftLeft", "KeyW"); })()`);
    await p.until("!__saad.earthSide.active", 40);
    await p.ev(`__saad.input.release("ShiftLeft", "KeyW")`);
    await sleep(700);
    const km = await p.ev(`(() => { const f = __saad.flight.position; return (Math.hypot(f.x + 62000, f.y - 24000, f.z + 98000) - 9000) / 1000; })()`);
    check("Climb: back in space over the globe", km > 5 && km < 40, `${km.toFixed(1)} km`);
    await p.shot(`${out}/orbit.png`);
  }),
};
for (const [n, run] of Object.entries(cases)) if (!args.length || args.includes(n)) await run();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
