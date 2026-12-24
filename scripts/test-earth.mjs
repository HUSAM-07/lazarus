// The Earth, end to end in a real browser, driven through the game's own keys.
//   node scripts/test-earth.mjs [entry] [land] [walk] [trip] [water] [deck] [climb]   (no names: all)  --out <dir> for the pictures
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
const short = args.includes("--short") && args.splice(args.indexOf("--short"), 1);
/** In the page: a walker who wants his car. */
const walkToCar = () => {
  const e = window.__saad.earthSide, w = e.walk, i = window.__saad.input, V = w.position.constructor, to = new V(), was = w.position.clone();
  let t = 0, stuck = 0, aside = 0;
  i.press("KeyW", "ShiftLeft");
  window.__devTick = (dt) => {
    if (w.prompt?.text === "Drive" || w.state !== "walking") return i.release("KeyW", "ShiftLeft", "KeyA"), void (window.__devTick = null);
    to.subVectors(e.car.position, w.position).setY(0).normalize();
    w.astro.camHeading.copy(to);
    if ((t += dt) > 0.5) (stuck = w.position.distanceTo(was) < 0.5 ? stuck + 1 : 0), was.copy(w.position), (t = 0);
    if (stuck > 1) (aside = 2), (stuck = 0);
    if ((aside -= dt) > 0) i.press("KeyA");
    else i.release("KeyA");
  };
};
/** In the page: a patient driver on the blue line, on the keys (the lab's `__car.steer`, shorter). */
const drive = () => {
  const S = window.__saad, e = S.earthSide, car = e.car, i = S.input, V = car.position.constructor, Q = car.quaternion.constructor, a = new V(), q = new Q(), ahead = [];
  const trip = (window.__trip = { t: 0, recovered: 0 });
  let still = 0, waited = 0, pass = 0, back = 0, cool = 0, beat = 0, stuck = 0, sx = 0, sz = 0;
  const held = (c, on) => (on ? i.press(c) : i.release(c));
  window.__devTick = (dt) => {
    if (e.walk.state !== "driving") return;
    trip.t += dt;
    const p = car.position, r = car.route, v = Math.abs(car.tele.speed), look = 6 + v * 0.45;
    let left = look, x = r[2] ?? p.x, z = r[3] ?? p.z, tx = x, tz = z, dx = 0, dz = 0, sharp = 1e9, run = 0, px = 0, pz = 0, queue = 1e9;
    for (let k = 4; k + 1 < r.length && run < 320; k += 2) {
      const l = Math.hypot(r[k] - x, r[k + 1] - z);
      if (l < 0.5) continue;
      const ux = (r[k] - x) / l, uz = (r[k + 1] - z) / l;
      if (left > 0) (tx = x + ux * Math.min(left, l)), (tz = z + uz * Math.min(left, l)), (dx = ux), (dz = uz), (left -= l);
      if (k > 4) {
        const turn = Math.abs(Math.atan2(px * uz - pz * ux, px * ux + pz * uz)), slow = turn < 0.05 ? 90 : Math.sqrt(60 / Math.tan(Math.min(turn, 2.8) / 2 + 0.02));
        sharp = Math.min(sharp, Math.sqrt(slow * slow + 10 * Math.max(0, run - 6)));
      }
      (px = ux), (pz = uz), (run += l), (x = r[k]), (z = r[k + 1]);
    }
    const street = car.tele.street, high = street === "Queens Expressway" || (car.body.onDeck && Math.hypot(p.x - 6900, p.z - 2440) > 1500);
    const side = high ? 5.35 + (pass > 0 ? 3.4 : 0) : Math.hypot(p.x - 6770, p.z - 2440) < 60 ? 0 : street === "Gate Road" ? 3.5 : 2.2 + (pass > 0 ? 3.4 : 0);
    q.copy(car.object.quaternion).invert();
    for (let n = e.world.street.near(p.x, p.z, 60, ahead) - 1; n >= 0; n--) {
      const m = ahead[n];
      a.set(m.x - p.x, 0, m.z - p.z).applyQuaternion(q);
      if (Math.abs(m.y - p.y) < 3 && a.z < 0 && Math.abs(a.x) < 2.3 - a.z * 0.03) queue = Math.min(queue, Math.max(0, (-a.z - m.hx - 5) * 0.45));
    }
    // Red or amber ahead: to a stop at the line, if there is still room to. Standing there is not being stuck.
    a.set(0, 0, -1).applyQuaternion(car.object.quaternion);
    const light = e.world.street.light(p.x, p.z, a.x, a.z), red = !!light && light.lamp > 0 && light.left > (v * v) / 14 - 1;
    if (red) queue = Math.min(queue, Math.max(0, (light.left - 3) * 0.45));
    a.set(tx - dz * side - p.x, 0, tz + dx * side - p.z).applyQuaternion(q);
    waited = v < 0.5 && !(red && light.left < 60) ? waited + dt : 0;
    // Half a minute behind something that never moves (longer than any red light): round it, once.
    pass -= dt;
    if (waited > 30 && pass < -30) pass = 6;
    if (pass > 0 && !red) queue = Math.max(queue, 4);
    const want = Math.min(queue, Math.max(3.5, Math.min((high ? 100 : 50) / 3.6, sharp)));
    let s = Math.max(-1, Math.min(1, Math.atan2(a.x, -a.z) * 6));
    if (still > 2.5 && back < -3) back = 2;
    if ((back -= dt) > 0) s = -s;
    beat = (beat + 1 / 6) % 1;
    held("KeyD", s > 0.06 && s > beat), held("KeyA", s < -0.06 && -s > beat);
    held("KeyW", back <= 0 && car.tele.speed < want - 0.4), held("KeyS", back > 0 || car.tele.speed > want + 1.2);
    still = v < 0.5 && queue > 3 ? still + dt : 0;
    // To and fro on one spot with a clear road: as stuck as standing.
    if (Math.hypot(p.x - sx, p.z - sz) > 12) (sx = p.x), (sz = p.z), (stuck = 0);
    else if (queue > 3) stuck += dt;
    if (((cool -= dt) < 0 && (still > 12 || stuck > 20)) || waited > 75) (cool = 15), (waited = stuck = 0), trip.recovered++, car.recover();
  };
};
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
  land: () => session("Landing", "autostart&warp=3&earth=5200,900,9500,150", async (p) => {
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
  walk: () => session("Walk", "autostart&warp=2&earth=6900,45,2440,0,1", async (p) => {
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
  // M-11: from the pad, on foot to the hangar, into the car and to Times Square, on the player's keys. `--short`: out of the airport is enough.
  trip: () => session("Trip", "warp=6&mission=m11", async (p) => {
    await ready(p);
    await sleep(1500);
    await p.shot(`${out}/trip-1-pad.png`);
    check("Trip: starts landed on the pad", (await tele(p)).landed || (await p.until("__saad.earthSide.tele.landed", 10)), JSON.stringify(await tele(p)));
    await tap(p, "KeyG");
    await p.until("__saad.earthSide.walk.state === 'walking'", 40);
    await p.shot(`${out}/trip-2-ramp.png`);
    // Walk to the car: turn the camera to it, hold W; a step aside when something stands in the way.
    await p.ev(`(${walkToCar})()`);
    await p.until("__saad.earthSide.walk.prompt?.text === 'Drive'", 60);
    await p.shot(`${out}/trip-3-car.png`);
    await tap(p, "KeyG");
    await p.until("__saad.earthSide.walk.state === 'driving'", 30);
    await sleep(700);
    await p.shot(`${out}/trip-4-wheel.png`);
    check("Trip: at the wheel", true);
    await p.ev(`(${drive})()`);
    let n = 5, last = null, views = 0;
    for (let i = 0; i < 250; i++) {
      await sleep(3000);
      last = await p.ev(`(() => { const e = __saad.earthSide, c = e.car, t = c.tele; return { s: Math.round(window.__trip.t), kmh: Math.round(t.kmh), street: t.street, toGo: Math.round(t.toGo), square: Math.round(e.toSquare), knocks: t.knocks, hardest: +t.hardest.toFixed(1), recovered: window.__trip.recovered, x: Math.round(c.position.x), z: Math.round(c.position.z), stage: __saad.runner.stage?.objective, state: __saad.runner.state }; })()`);
      if (i % 4 === 0) {
        console.log("  ", JSON.stringify(last));
        await p.shot(`${out}/trip-${n++}.png`);
        if (++views < 4) await tap(p, "KeyV");
      }
      if (last.state === "complete" || (short && last.x < 5000)) break;
    }
    check(short ? "Trip: out of the airport" : "Trip: reaches Times Square", short ? last.x < 5000 : last.state === "complete", JSON.stringify(last));
    await p.shot(`${out}/trip-end.png`);
  }, { maxSeconds: 980 }),
  // Set down gently on the bay: it floats.
  water: () => session("Water", "autostart&warp=3&earth=-2200,45,5400,0", async (p) => {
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
  deck: () => session("Flight deck", "autostart&earth=-2400,600,5200,140", async (p) => {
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
