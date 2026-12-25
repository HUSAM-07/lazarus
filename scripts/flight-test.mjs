// Headless tests of the ship in air: node scripts/flight-test.mjs [filter] [--trace]
// Bundles src/earth/flight with the rolldown that ships inside vite, and flies it over an analytic New York.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = (file) => JSON.stringify(join(root, file));
const ENTRY = "\0flight-entry";
const bundle = await rolldown({
  input: ENTRY,
  logLevel: "silent",
  plugins: [
    {
      name: "entry",
      resolveId: (id) => (id === ENTRY ? id : null),
      load: (id) =>
        id === ENTRY
          ? `export { AirFlight } from ${source("src/earth/flight/index.ts")};
             export { EarthPulses, boxFraction } from ${source("src/earth/flight/pulse.ts")};
             export * as guidance from ${source("src/earth/flight/guidance.ts")};
             export * as bridges from ${source("src/earth/flight/bridges.ts")};
             export * as air from ${source("src/earth/flight/air.ts")};
             export { Ground } from ${source("src/earth/ground.ts")};
             export * as layout from ${source("src/earth/layout.ts")};
             export { ChaseCamera } from ${source("src/ship/chaseCamera.ts")};
             export { PerspectiveCamera, Scene, Vector3, Quaternion } from ${source("node_modules/three/build/three.module.js")};`
          : null,
    },
  ],
});
const { output } = await bundle.generate({ format: "esm" });
globalThis.matchMedia ??= () => ({ matches: false });
const { AirFlight, ChaseCamera, PerspectiveCamera, Scene, EarthPulses, boxFraction, air, guidance, bridges, Ground, layout, Vector3, Quaternion } = await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
const { FIELD, EARTH, CITY, LANDMARKS, BRIDGES, AVENUES, HOUSTON, STREET_PITCH, PARK, GRID_ANGLE, LIBERTY, bridgeDeck, fromGrid, inland, graded, gradedHeight, mountain, riverDistance } = layout;

const args = process.argv.slice(2);
const TRACE = args.includes("--trace");
const only = args.find((a) => !a.startsWith("--"));
const G = 9.81, MASS = 120000;
const V3 = (x, y, z) => new Vector3(x, y, z);
const hyp = Math.hypot;

// ---------------------------------------------------------------- an analytic world
const cityHeight = (x, z) => {
  const d = inland(x, z);
  if (d < 0) return Math.max(-60, d * 0.06);
  const wild = 4 + d * 0.012 + mountain(x, z) * (1500 + 900 * Math.sin(x / 1700) * Math.cos(z / 2100));
  let h = wild + (gradedHeight(x, z) - wild) * graded(x, z);
  const r = riverDistance(x, z);
  if (r < 60) h = Math.min(h, r < 0 ? -3 : -3 + r * 0.25);
  return h;
};
const field = (heightAt) => ({
  heightAt,
  normalAt(x, z, out) {
    const e = 2;
    return out.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
  },
});
const towers = [];
{
  // Manhattan as blocks between its avenues and streets, four buildings to a block: tall in Midtown and downtown, 15–35 m between.
  let q = 7;
  const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const free = (s, e) => LANDMARKS.every((l) => Math.abs(s - l.s) > l.hs + 20 || Math.abs(e - l.e) > l.he + 20) && !(s > PARK.s0 && s < PARK.s1 && e > PARK.e0 && e < PARK.e1);
  for (let s = 150; s < 7000; s += STREET_PITCH)
    for (let a = 0; a + 1 < AVENUES.length; a++) {
      const e0 = AVENUES[a].e + 15, e1 = AVENUES[a + 1].e - 15, mid = Math.exp(-(((s - 3500) / 700) ** 2)) + Math.exp(-(((s - 550) / 380) ** 2));
      for (let k = 0; k < 2; k++) {
        const e = e0 + ((k + 0.5) / 2) * (e1 - e0), p = fromGrid(s, e);
        if (!free(s, e) || inland(p.x, p.z) < 45) continue;
        const y0 = cityHeight(p.x, p.z), tall = rnd() < 0.45 * mid;
        towers.push({ x: p.x, z: p.z, hx: (e1 - e0) / 4 - 1, hz: 33, angle: GRID_ANGLE, y0: y0 - 2, y1: y0 + (tall ? 90 + 170 * rnd() : 15 + 22 * rnd() + 25 * mid * rnd()) });
      }
    }
  for (const l of LANDMARKS) {
    const p = fromGrid(l.s, l.e), y0 = cityHeight(p.x, p.z), slim = l.h > 200 ? 0.6 : 1;
    towers.push({ x: p.x, z: p.z, hx: l.he * slim, hz: l.hs * slim, angle: GRID_ANGLE, y0: y0 - 2, y1: y0 + l.h, id: l.id });
  }
  towers.push({ x: LIBERTY.x, z: LIBERTY.z, hx: 12, hz: 12, angle: 0, y0: 0, y1: 93, id: "liberty" });
}
const span = { y0: 0, y1: 0 };
const deckAt = (x, z, y) => {
  for (const b of BRIDGES) {
    const dx = b.b.x - b.a.x, dz = b.b.z - b.a.z, l = hyp(dx, dz), t = ((x - b.a.x) * dx + (z - b.a.z) * dz) / l / l;
    if (t < 0 || t > 1 || Math.abs((x - b.a.x) * dz - (z - b.a.z) * dx) / l > b.half) continue;
    const d = bridgeDeck(b, t, 4, 4);
    if (d <= y) return d;
  }
  return -Infinity;
};
/** Boxes in 200 m cells, as a real city would keep them. */
const solids = (boxes) => ({
  cells: boxes.length > 9 ? boxes.reduce((m, b) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = (Math.round(b.x / 200) + i) * 1e4 + Math.round(b.z / 200) + j; m.set(k, [...(m.get(k) ?? []), b]); } return m; }, new Map()) : null,
  query(x, z, r, out) {
    let n = 0;
    if (this.cells && r >= 90) {
      const seen = new Set();
      for (let i = Math.floor((x - r) / 200); i <= Math.ceil((x + r) / 200); i++) for (let j = Math.floor((z - r) / 200); j <= Math.ceil((z + r) / 200); j++)
        for (const b of this.cells.get(i * 1e4 + j) ?? []) if (!seen.has(b) && hyp(b.x - x, b.z - z) < r + hyp(b.hx, b.hz)) seen.add(b), (out[n++] = b);
      return n;
    }
    const list = this.cells ? this.cells.get(Math.round(x / 200) * 1e4 + Math.round(z / 200)) ?? [] : boxes;
    for (const b of list) if (hyp(b.x - x, b.z - z) < r + hyp(b.hx, b.hz)) out[n++] = b;
    return n;
  },
});
const NEWYORK = { h: field(cityHeight), s: Object.assign(solids(towers), { deckAt }) };
const SEA = { h: field(() => -50), s: solids([]) };
const FLAT = { h: field(() => 14), s: solids([]) };
const feet = [V3(-3.96, -10.08, -27.6), V3(3.96, -10.08, -27.6), V3(-7.2, -10.08, 18.6), V3(7.2, -10.08, 18.6)];
const SOLE = 10.08;

class Keys {
  keys = new Set(); fresh = new Set(); stick = { x: 0, y: 0 }; pad = { x: 0, y: 0 }; look = { x: 0, y: 0 };
  down(...c) { return c.some((k) => this.keys.has(k)); }
  usePad() {}
  justPressed(c) { return this.fresh.has(c); }
  set(...c) { for (const k of c) if (!this.keys.has(k)) this.fresh.add(k); this.keys = new Set(c); }
}

/** A flight: the ship, its keys, and everything it reported. The tests that aim the ring fly by pointing; `byStick` is what the game starts with. */
function fly(world = NEWYORK, gear = false) {
  const log = { touch: [], crash: null, damage: 0, toasts: [], booms: 0, gear: [] };
  const ship = new AirFlight(new Ground(world.h, world.s), world.s, feet.map((f) => f.clone()), {
    touchdown: (vs, kind) => log.touch.push({ vs, kind }),
    crash: (r) => (log.crash = r),
    damage: (p) => (log.damage += p),
    toast: (t) => log.toasts.push(t),
    boom: () => log.booms++,
    gear: (down) => log.gear.push(down),
  });
  ship.gearDown = gear;
  ship.pointing = true;
  const keys = new Keys();
  const f = {
    ship, keys, log, t: 0, dt: 1 / 60,
    /** pos, velocity; nose along the velocity (or `yaw`), pitched up by `aoa` degrees. */
    enter(p, v, aoa = 0, yaw = null) {
      const h = hyp(v.x, v.z), y = yaw ?? (h > 1e-6 ? Math.atan2(-v.x, -v.z) : 0);
      const q = new Quaternion().setFromAxisAngle(V3(0, 1, 0), y).multiply(new Quaternion().setFromAxisAngle(V3(1, 0, 0), (h > 1e-6 ? Math.atan2(v.y, h) : 0) + (aoa * Math.PI) / 180));
      ship.enter(p, q, v);
      return f;
    },
    /** The hand: move the mouse so that the ring sits at this heading and elevation (degrees). */
    point(heading, pitch = 0) {
      const a = ship.aim, d = Math.PI / 180, w = heading * d - a.yaw;
      keys.look = { x: Math.atan2(Math.sin(w), Math.cos(w)), y: a.pitch - pitch * d };
      return f;
    },
    run(seconds, each) {
      const end = f.t + seconds;
      while (f.t < end - 1e-9) {
        ship.update(f.dt, keys);
        keys.fresh.clear();
        keys.look = { x: 0, y: 0 };
        // As Input.endFrame lets the mouse's stick drift back.
        keys.stick.x *= Math.exp(-f.dt * 0.6);
        keys.stick.y *= Math.exp(-f.dt * 0.6);
        f.t += f.dt;
        if (each && each(ship.tele, ship, f) === true) return true;
      }
      return false;
    },
  };
  return f;
}
const D = 180 / Math.PI;
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
/** Where she is really going (degrees). */
const track = (s) => Math.atan2(s.velocity.x, -s.velocity.z) * D;
const raw = (f) => { f.keys.set("KeyT"); f.run(f.dt / 2); f.keys.set(); return f; };

// ---------------------------------------------------------------- the tests
let failed = 0;
const t0 = performance.now();
function test(name, fn) {
  if (only && !name.includes(only)) return;
  const t = performance.now();
  let ok = true;
  const notes = [];
  const T = {
    note: (s) => notes.push(s),
    ok(cond, s) { if (!cond) { ok = false; notes.push("✗ " + s); } },
    near(a, b, tol, s) { T.ok(Math.abs(a - b) <= tol, `${s}: ${a.toFixed(3)} (want ${b.toFixed(3)} ± ${tol.toFixed(3)})`); },
  };
  try { fn(T); } catch (e) { ok = false; notes.push("threw " + (e.stack ?? e)); }
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(26)} ${notes.join("; ")}  [${((performance.now() - t) / 1000).toFixed(1)} s]`);
}
const co = { lift: 0, drag: 0, side: 0, slope: 0, zero: 0, stalled: 0 };
const A = (h) => air.atmosphere(h, { density: 0, temperature: 0, sound: 0 });

test("earth pulses: occlusion and pause", (T) => {
  const wall = { x: 0, z: -90, hx: 25, hz: .08, y0: 5, y1: 60, angle: .3 };
  const targetBox = { ...wall, z: -110, angle: 0 };
  const make = (box) => {
    const scene = new Scene(), impacts = [], shots = [];
    const s = { query(x, z, r, out) { T.ok(r < 25, "long frame subdivides spatial queries"); if (box) out[0] = box; return box ? 1 : 0; } };
    const ground = new Ground(field(() => 0), s);
    const fx = new EarthPulses(scene, ground, s, {
      trace(from, to) {
        const fraction = boxFraction(from, to, targetBox);
        return fraction <= 1 ? { fraction, target: "cab" } : null;
      },
      impact(p, target, box) { impacts.push({ p: p.clone(), target, box }); },
      fired(i) { shots.push(i); },
    });
    return { fx, scene, impacts, shots };
  };
  const pos = V3(0, 30, 0), q = new Quaternion(), v = V3(0, 0, 0);
  for (const [box, expected] of [[wall, null], [null, "cab"], [targetBox, "cab"]]) {
    const { fx, impacts, scene } = make(box);
    fx.update(.15, true, pos, q, v);
    T.ok(impacts.length === 1 && impacts[0].target === expected, "first surface wins on a long frame, including equal indexed target");
    if (box === wall) T.ok(impacts[0]?.box === wall && impacts[0]?.p.z > -94, "exact thin wall is reported");
    fx.dispose();
    T.ok(scene.children.length === 0, "releases the draw mesh");
  }
  const { fx, scene, shots, impacts } = make(null);
  fx.update(0, true, pos, q, v);
  T.ok(!shots.length && !impacts.length, "paused trigger is silent");
  pos.y = 150;
  for (let i = 0; i < 120; i++) fx.update(1 / 60, true, pos, q, v);
  T.ok(shots.length === 9 && shots.every((barrel, i) => barrel === i % 2), "cadence and alternating barrels");
  T.ok(scene.children.length === 1 && scene.children[0].count <= 9, "bounded instances in a single mesh");
  const count = scene.children[0].count;
  fx.update(0, false, pos, q, v);
  T.ok(scene.children[0].count === count, "pause freezes lights");
  for (let i = 0; i < 120; i++) fx.update(1 / 60, false, pos, q, v);
  T.ok(scene.children[0].count === 0 && !scene.children[0].visible, "no draws after expiry");
  fx.update(.01, true, pos, q, v);
  fx.clear();
  T.ok(scene.children[0].count === 0 && !scene.children[0].visible, "restart clears in-flight effects");
});
test("earth pulses: water and suspended deck", (T) => {
  // Nose at z=-50 before it pitches. Point down and check which surface intercepts the light.
  const slope = new Quaternion().setFromAxisAngle(V3(1, 0, 0), -.45);
  const vertical = new Quaternion().setFromAxisAngle(V3(1, 0, 0), -Math.PI / 2);
  for (const [start, deck, expected, rotation] of [[90, 35, 35, slope], [50, 80, 0, slope], [80, -Infinity, 0, slope], [120, 2, 2, vertical]]) {
    const s = { query: () => 0, deckAt: (_x, _z, y) => deck <= y ? deck : -Infinity };
    const ground = new Ground(field(() => -12), s);
    ground.waterAt = () => 0;
    let y = Infinity;
    const fx = new EarthPulses(new Scene(), ground, s, { trace: () => null, impact: p => { y = p.y; } });
    fx.update(.3, true, V3(0, start, 0), rotation, V3(0, 0, 0));
    T.near(y, expected, .05, `from ${start} over deck ${deck}`);
    fx.dispose();
  }
});

test("atmosphere", (T) => {
  // US Standard Atmosphere 1976 tables.
  for (const [h, rho, a] of [[0, 1.225, 340.3], [5000, 0.7364, 320.5], [11000, 0.3639, 295.1], [20000, 0.088, 295.1], [30000, 0.01841, 301.7]]) {
    T.near(A(h).density / rho, 1, 0.015, `ρ(${h})`);
    T.near(A(h).sound, a, 0.6, `a(${h})`);
  }
});

test("vacuum energy", (T) => {
  const f = raw(fly(SEA).enter(V3(0, 300000, 0), V3(300, 400, -200)));
  f.keys.set("KeyS"); f.run(5); // lever right back
  const E = () => 0.5 * f.ship.velocity.lengthSq() + G * f.ship.position.y;
  const e0 = E();
  f.run(60);
  T.near(E() / e0, 1, 1e-4, "E/E₀");
  T.near(f.ship.tele.g, 0, 0.01, "felt g");
});

test("terminal velocity", (T) => {
  // Engines idle, nose held straight down from 14 km until drag holds the weight.
  const f = fly(SEA).enter(V3(0, 14000, 0), V3(0, -200, -5), 0);
  f.keys.set("KeyS"); f.run(4);
  f.point(0, -82);
  f.run(120, (t) => t.asl < 3500);
  const t = f.ship.tele, V = t.airspeed, a = A(f.ship.position.y);
  const c = air.aeroCoeffs(V / a.sound, (t.aoa * Math.PI) / 180, 0, 0, t.airbrake, 9, co);
  // Drag holds the weight, and slows her as the air thickens: V ∝ ρ^−½, scale height ~9 km, so another m·V²/2H.
  const hold = G * Math.sin((-t.flightPath * Math.PI) / 180) + (V * V) / 18000;
  const vt = Math.sqrt((2 * MASS * hold) / (a.density * 600 * c.drag));
  T.ok(t.flightPath < -75 && t.thrust < 0.01, `diving (${t.flightPath.toFixed(0)}°, thrust ${t.thrust.toFixed(2)})`);
  T.near(V / vt, 1, 0.05, "V / Vt");
  T.note(`${V.toFixed(0)} m/s at ${t.asl.toFixed(0)} m, theory ${vt.toFixed(0)}, airbrake ${t.airbrake.toFixed(2)}`);
});

test("cruise trim", (T) => {
  for (const [v, h] of [[120, 500], [200, 1000], [250, 6000]]) {
    const f = fly(SEA).enter(V3(0, h, 0), V3(0, 0, -v), 3);
    f.run(8);
    const y = f.ship.position.y;
    f.run(20);
    T.near(f.ship.position.y, y, 3, `height held at ${v} m/s`);
    T.near(f.ship.tele.bank, 0, 0.2, "bank");
    T.near(f.ship.tele.g, 1, 0.12, "g");
    T.note(`${v}→${f.ship.tele.airspeed.toFixed(0)} α ${f.ship.tele.aoa.toFixed(1)}°`);
  }
});

test("stall", (T) => {
  let top = 0, at = 0;
  for (let a = 0; a < 0.6; a += 0.002) { const l = air.aeroCoeffs(0.15, a, 0, 0, 0, 9, co).lift; if (l > top) { top = l; at = a; } }
  const vs = Math.sqrt((2 * MASS * G) / (1.225 * 600 * top));
  T.ok(vs > 48 && vs < 58, `stall speed ${vs.toFixed(1)}`);
  T.note(`CLmax ${top.toFixed(2)} at ${(at * 57.3).toFixed(0)}°, Vs ${vs.toFixed(0)} m/s`);
  // Assist on, idle, stick hard back from 100 m/s: never past the limit, never tumbles.
  const f = fly(SEA).enter(V3(0, 2000, 0), V3(0, 0, -140), 5);
  f.keys.set("KeyS"); f.point(0, 80);
  let worst = 0, roll = 0;
  f.run(25, (t) => { worst = Math.max(worst, t.airspeed > 60 ? t.aoa : 0); roll = Math.max(roll, t.airspeed > 60 ? Math.abs(t.bank) % 180 : 0); });
  T.ok(worst < 22, `alpha limited (${worst.toFixed(1)}°)`);
  // Raw: held back it stalls and mushes, nose falling, wings level enough; let go and it flies again.
  const r = raw(fly(SEA).enter(V3(0, 3000, 0), V3(0, 0, -90), 5));
  r.keys.set("ArrowUp");
  let st = 0;
  r.run(12, (t) => { st = Math.max(st, t.stall); });
  r.keys.set();
  r.run(15);
  T.ok(st > 0.9, `raw stall reached (${st.toFixed(2)})`);
  T.ok(Math.abs(r.ship.tele.aoa) < 12, `recovers (α ${r.ship.tele.aoa.toFixed(1)}°)`);
});

test("turn radius", (T) => {
  // D held: she goes round as fast as a steep, level turn allows, for as long as it is held.
  for (const [v, h] of [[200, 2000], [130, 1000], [75, 400]]) {
    const f = fly(SEA).enter(V3(0, h, 0), V3(0, 0, -v), 3);
    f.keys.set("KeyD");
    f.run(6);
    let n = 0, V = 0, W = 0, bank = 0;
    const y = f.ship.position.y;
    let hd = track(f.ship);
    f.run(6, (t, s) => { const k = track(s); W += wrap(k - hd) / D / f.dt; hd = k; V += t.airspeed; bank += t.bank; n++; });
    V /= n; W /= n; bank /= n;
    const R = V / W, theory = (V * V) / (G * Math.tan(bank / D));
    T.near(R / theory, 1, 0.08, "R / theory");
    T.near(f.ship.position.y, y, 10, "level turn");
    f.keys.set(); f.run(6);
    T.near(f.ship.tele.bank, 0, 3, "levels when let go");
    T.note(`${V.toFixed(0)} m/s bank ${bank.toFixed(0)}° R ${R.toFixed(0)} m`);
  }
});

test("g limits", (T) => {
  const f = fly(SEA).enter(V3(0, 5000, 0), V3(0, 0, -260), 2);
  let hi = 0, lo = 9;
  f.point(0, 70); f.run(3, (t) => { hi = Math.max(hi, t.g); });
  f.point(0, -60); f.run(4, (t) => { lo = Math.min(lo, t.g); });
  T.ok(hi > 4 && hi < 6.6, `pull ${hi.toFixed(1)}`);
  T.ok(lo < 0 && lo > -1.4, `push ${lo.toFixed(1)}`);
  T.note(`+${hi.toFixed(1)} / ${lo.toFixed(1)} g`);
});

test("speeds", (T) => {
  const dry = fly(SEA).enter(V3(0, 300, 0), V3(0, 0, -200), 2);
  dry.keys.set("KeyW"); dry.run(90);
  T.ok(dry.ship.tele.mach > 0.82 && dry.ship.tele.mach < 1, `dry Mach ${dry.ship.tele.mach.toFixed(2)}`);
  const wet = fly(SEA).enter(V3(0, 9000, 0), V3(0, 0, -250), 2);
  wet.keys.set("ShiftLeft"); wet.run(60);
  T.ok(wet.ship.tele.mach > 1.3 && wet.log.booms === 1, `burner at 9 km: Mach ${wet.ship.tele.mach.toFixed(2)}, booms ${wet.log.booms}`);
  T.note(`dry M${dry.ship.tele.mach.toFixed(2)} low, burner M${wet.ship.tele.mach.toFixed(2)} at 9 km`);
});

const START = guidance.ENTRY;
/** From the edge of space, down the line of the Narrows. */
function entry(pitchDeg, speed, hand, until = 400) {
  const p = pitchDeg / D, v = V3(Math.sin(START.heading) * Math.cos(p), Math.sin(p), -Math.cos(START.heading) * Math.cos(p)).multiplyScalar(speed);
  const f = fly(NEWYORK).enter(V3(START.x, 30000, START.z), v, 20);
  const r = { peakG: 0, peakT: 0, sub: null, low: null, rows: [], out: null };
  let next = 0;
  f.run(until, (t, s) => {
    hand?.(f, t);
    if (f.t > 1.5) r.peakG = Math.max(r.peakG, t.g);
    r.peakT = Math.max(r.peakT, t.skin);
    const left = hyp(s.position.x + 3110, s.position.z - 6990);
    if (f.t >= next) { r.rows.push([f.t, t.asl / 1000, t.mach, t.airspeed, t.g, t.heat, t.skin, t.flightPath, t.aoa, t.airbrake, left / 1000, t.assist]); next += 10; }
    if (!r.sub && t.mach < 1) r.sub = { t: f.t, h: t.asl, left };
    if (!r.low && t.asl < 1000) r.low = { t: f.t, v: t.airspeed };
    if (s.position.y > 32000) { r.out = "space"; return true; }
    if (f.log.crash) { r.out = "crash"; return true; }
    if (!hand && s.autopilot === "approach") { r.out = "arrived"; return true; }
  });
  return { f, ...r };
}
const table = (rows) => rows.map((r) => `        ${r[0].toFixed(0).padStart(4)} s ${r[1].toFixed(1).padStart(5)} km  M ${r[2].toFixed(2)}  ${r[3].toFixed(0).padStart(4)} m/s  ${r[4].toFixed(1)} g  heat ${r[5].toFixed(2)}  ${r[6].toFixed(0).padStart(4)} K  γ ${r[7].toFixed(0).padStart(3)}°  α ${r[8].toFixed(0).padStart(2)}°  brake ${r[9].toFixed(1)}  bridge ${r[10].toFixed(1)} km  ${r[11]}`).join("\n");

test("entry, hands off", (T) => {
  for (const speed of [1500, 1700, 1900]) {
    const e = entry(-4.3, speed);
    if (speed === 1700 || TRACE) console.log(table(e.rows));
    T.ok(e.peakG >= 2.4 && e.peakG <= 4.2, `${speed}: peak ${e.peakG.toFixed(1)} g`);
    T.ok(e.sub && e.sub.h > 7000 && e.sub.h < 13500 && e.sub.left > 8000 && e.sub.left < 25000, `${speed}: subsonic ${JSON.stringify(e.sub)}`);
    T.ok(e.low && e.low.t > 85 && e.low.t < 160, `${speed}: down ${JSON.stringify(e.low)}`);
    T.ok(e.out === "arrived" && e.f.log.damage === 0 && e.peakT > 1300, `${speed}: ${e.out} damage ${e.f.log.damage} skin ${e.peakT.toFixed(0)}`);
    T.note(`${speed}: ${e.peakG.toFixed(1)} g, ${e.peakT.toFixed(0)} K, M1 at ${(e.sub?.h / 1000).toFixed(1)} km / ${(e.sub?.left / 1000).toFixed(0)} km out, below 1 km at ${e.low?.t.toFixed(0)} s, over the harbour at ${e.f.t.toFixed(0)} s`);
  }
});

test("arrival, hands off", (T) => {
  // The whole way with nobody touching anything: between the Narrows' towers, past Liberty, and down on the pad.
  const e = entry(-4.3, 1700, () => {}, 0.01), f = e.f, s = f.ship;
  let bridge = null, liberty = 1e9, side = 0, low = 1e9, near = 1e9, sees = null, next = 0;
  f.run(700, (t) => {
    const p = s.position;
    if (!bridge && p.z < 6990) bridge = { x: p.x, y: p.y, v: t.airspeed };
    const d = hyp(p.x - LIBERTY.x, p.z - LIBERTY.z);
    if (d < liberty) (liberty = d), (side = wrap(Math.atan2(LIBERTY.x - p.x, p.z - LIBERTY.z) * D - track(s)));
    if (!sees && p.z < 6000) sees = wrap(Math.atan2(CITY.x - p.x, p.z - CITY.z) * D - track(s));
    if (p.y < 1500) { low = Math.min(low, t.agl > 60 || hyp(p.x - FIELD.pad.x, p.z - FIELD.pad.z) > 900 ? t.agl : 1e9); for (const b of towers) near = Math.min(near, p.y < b.y1 + 20 ? hyp(b.x - p.x, b.z - p.z) - hyp(b.hx, b.hz) : 1e9); }
    if (TRACE && f.t > next) { next = f.t + 5; console.log(`   ${f.t.toFixed(0)} s  x ${p.x.toFixed(0)} z ${p.z.toFixed(0)} y ${p.y.toFixed(0)} v ${t.airspeed.toFixed(0)} bank ${t.bank.toFixed(0)} ${t.assist}`); }
    return t.landed || !!f.log.crash;
  });
  const d = hyp(s.position.x - FIELD.pad.x, s.position.z - FIELD.pad.z);
  T.ok(bridge && bridge.x > -3484 + 60 && bridge.x < -2780 - 60 && bridge.y > 260 && bridge.y < 700, `bridge ${JSON.stringify(bridge)}`);
  T.ok(liberty < 1200 && side < -40, `Liberty ${liberty.toFixed(0)} m, ${side.toFixed(0)}°`);
  T.ok(Math.abs(sees) < 25, `skyline ${sees?.toFixed(0)}° off the nose`);
  T.ok(s.tele.landed && !f.log.crash && d < 10 && f.log.damage === 0, `lands: ${f.log.crash} ${d.toFixed(0)} m`);
  T.ok(near > 100 && low > 60, `clear of everything: ${near.toFixed(0)} m, ${low.toFixed(0)} m up`);
  T.ok(f.log.gear[0] === true, "gear by itself");
  T.note(`Narrows at ${bridge?.y.toFixed(0)} m and ${bridge?.v.toFixed(0)} m/s, Liberty ${liberty.toFixed(0)} m to the ${side < 0 ? "left" : "right"}, skyline ${sees?.toFixed(0)}° off, landed after ${f.t.toFixed(0)} s, ${d.toFixed(1)} m off`);
});

test("entry, steep and shallow", (T) => {
  const steep = entry(-4.3, 1700, (f) => f.t < 14 && f.point(START.heading * D, -55), 60);
  if (TRACE) console.log(table(steep.rows));
  T.ok(steep.f.log.damage > 5, `steep overheats: ${steep.f.log.damage.toFixed(0)} pts, ${steep.peakT.toFixed(0)} K, ${steep.peakG.toFixed(1)} g`);
  const skip = entry(-4.3, 1700, (f) => f.point(START.heading * D, 25), 120);
  T.ok(skip.out === "space", `pull up skips out (${skip.out})`);
  // Half a minute of playing with it, then hands off near the line: the computer takes her down again.
  const back = entry(-4.3, 1700, (f) => f.t < 25 && f.point(START.heading * D + 6 * Math.sin(f.t), -9), 400);
  T.ok(back.f.ship.tele.landed && !back.f.log.crash, `resumes: ${back.f.log.crash} at ${back.f.ship.position.y.toFixed(0)} m, ${back.f.ship.tele.assist}`);
  T.note(`steep ${steep.f.log.damage.toFixed(0)} pts ${steep.peakT.toFixed(0)} K ${steep.peakG.toFixed(1)} g; skip ${skip.f.t.toFixed(0)} s`);
});

test("entry, steered by mouse", (T) => {
  // Swinging the ring 40° either way, all the way down.
  const e = entry(-4.3, 1700, (f) => f.point(START.heading * D + 40 * Math.sin(f.t / 7) * Math.sin(f.t / 3.1), -20 + 6 * Math.sin(f.t / 5)), 160);
  const s = e.f.ship;
  T.ok(!e.f.log.crash && e.f.log.damage === 0 && e.peakG < 6.6, `${e.f.log.crash} damage ${e.f.log.damage.toFixed(0)} peak ${e.peakG.toFixed(1)} g`);
  T.ok(e.sub && e.sub.t < 110 && s.position.y > 5, `subsonic ${JSON.stringify(e.sub)}, height at the end ${s.position.y.toFixed(0)}`);
  T.note(`peak ${e.peakG.toFixed(1)} g, M1 at ${(e.sub?.h / 1000).toFixed(1)} km, ${s.position.y.toFixed(0)} m after ${e.f.t.toFixed(0)} s`);
});

test("climb to space", (T) => {
  const f = fly(NEWYORK).enter(V3(-3000, 300, 2000), V3(0, 0, 150), 3);
  f.keys.set("ShiftLeft"); f.point(180, 65);
  const up = f.run(200, (t, s) => s.position.y > 32000);
  T.ok(up && f.ship.velocity.y > 100, `reached (${f.ship.position.y.toFixed(0)} m)`);
  T.ok(f.t < 130, `in ${f.t.toFixed(0)} s`);
  T.note(`${f.t.toFixed(0)} s, ${f.ship.velocity.length().toFixed(0)} m/s at the top`);
});

test("transition and hover", (T) => {
  const f = fly(FLAT, true).enter(V3(0, 300, 0), V3(0, 0, -160), 4);
  f.keys.set("KeyB"); f.run(0.1); f.keys.set(); // one press is enough
  let lo = 1e9, hi = 0;
  f.run(40, (t) => { lo = Math.min(lo, t.asl); hi = Math.max(hi, t.asl); return t.airspeed < 0.5; });
  T.ok(f.ship.tele.airspeed < 0.6, `stops (${f.ship.tele.airspeed.toFixed(2)} m/s)`);
  T.ok(hi - lo < 25, `height within ${(hi - lo).toFixed(1)} m`);
  T.note(`160 → 0 m/s in ${f.t.toFixed(0)} s, height ±${((hi - lo) / 2).toFixed(1)} m`);
  f.keys.set();
  f.run(5);
  const p = f.ship.position.clone();
  f.run(60);
  T.ok(p.distanceTo(f.ship.position) < 1, `drift ${p.distanceTo(f.ship.position).toFixed(2)} m in 60 s`);
  f.ship.autopilot = "hover";
  f.ship.velocity.x = 3;
  f.run(60);
  const q = f.ship.position.clone();
  f.run(30);
  T.ok(q.distanceTo(f.ship.position) < 0.1, `hold drift ${q.distanceTo(f.ship.position).toFixed(3)} m`);
  // W nudges and stops; a longer hold keeps going.
  f.ship.autopilot = "off";
  f.keys.set("KeyW"); f.run(0.6); f.keys.set(); f.run(12);
  T.ok(f.ship.tele.airspeed < 0.3, `nudge stops (${f.ship.tele.airspeed.toFixed(2)})`);
  f.point(90); f.run(7);
  T.near(f.ship.tele.heading, 90, 1, "the nose goes where you point in the hover");
  // W up to 20 and let go: she keeps it. A sidestep stops when the key does.
  f.keys.set("KeyW"); f.run(30, (t) => t.airspeed > 20); f.keys.set(); f.run(8);
  T.near(f.ship.tele.airspeed, 21, 2.5, "keeps the speed");
  f.keys.set("KeyB"); f.run(0.1); f.keys.set(); f.run(12);
  const a = f.ship.position.clone();
  f.keys.set("KeyD"); f.run(4); f.keys.set(); f.run(4);
  T.ok(f.ship.position.z - a.z > 15 && f.ship.tele.airspeed < 0.4, `sidestep ${(f.ship.position.z - a.z).toFixed(0)} m, then ${f.ship.tele.airspeed.toFixed(2)} m/s`);
  const b = f.ship.position.clone();
  f.keys.set("KeyS"); f.run(4); f.keys.set(); f.run(4);
  T.ok(f.ship.position.x - b.x < -5 && f.ship.tele.airspeed < 0.4, `S backs away ${(f.ship.position.x - b.x).toFixed(0)} m`);
});

/** Straight down at `vs` onto whatever is under (x, z), jets off for the last instant. */
function drop(world, x, z, y, vs, gear = true, vx = 0) {
  const f = fly(world, gear);
  f.enter(V3(x, y, z), V3(vx, -vs, 0), 0, vx ? -Math.PI / 2 : 0);
  return f;
}
test("pad landing 1/2/3/5/8 m/s", (T) => {
  for (const vs of [1, 2, 3, 5, 8]) {
    const f = drop(NEWYORK, FIELD.pad.x, FIELD.pad.z, FIELD.elevation + SOLE + 0.4 + 0.02 * vs, vs);
    f.keys.set("KeyC");
    f.run(0.5); f.keys.set();
    let peak = -99;
    f.run(8, (t, s) => { if (f.t > 1.2) peak = Math.max(peak, s.position.y); });
    const t = f.ship.tele, sunk = f.ship.position.y - FIELD.elevation - SOLE;
    if (vs === 8) T.ok(!!f.log.crash, "8 m/s crashes");
    else {
      T.ok(!f.log.crash, `${vs}: ${f.log.crash}`);
      T.ok(t.landed, `${vs}: landed`);
      T.ok(f.log.touch.length === 1 && Math.abs(f.log.touch[0].vs - vs) < 0.7, `${vs}: touchdown ${JSON.stringify(f.log.touch)}`);
      T.ok(vs < 4.5 ? f.log.damage === 0 : f.log.damage > 3 && f.log.damage < 40, `${vs}: damage ${f.log.damage.toFixed(1)}`);
      T.near(sunk, 0, 0.04, `${vs}: soles on the pad`);
      T.ok(peak - FIELD.elevation - SOLE < 1, `${vs}: bounce ${peak.toFixed(2)}`);
    }
    T.note(`${vs}: ${f.log.crash ? "crash" : f.log.damage.toFixed(0) + " pts"}`);
  }
});

test("land by hand, lift off", (T) => {
  const f = fly(NEWYORK, true).enter(V3(FIELD.pad.x, 150, FIELD.pad.z), V3(0, 0, 0), 0, 0);
  f.keys.set("KeyC");
  const ok = f.run(90, (t) => { if (t.agl < 0.01) f.keys.set(); return t.landed; });
  T.ok(ok, "lands holding C");
  T.ok(f.log.touch[0]?.vs < 2, `at ${f.log.touch[0]?.vs.toFixed(2)} m/s`);
  T.note(`150 m in ${f.t.toFixed(0)} s, ${f.log.touch[0]?.vs.toFixed(2)} m/s`);
  // Still means still.
  const p = f.ship.position.clone(), q = f.ship.quaternion.clone();
  f.run(20);
  T.ok(p.equals(f.ship.position) && q.equals(f.ship.quaternion), "nothing moves at rest");
  f.keys.set("Space");
  f.run(0.2);
  T.ok(f.ship.tele.landed, "a tap doesn't lift off");
  f.run(4);
  T.ok(!f.ship.tele.landed && f.ship.tele.agl > 8, `lifts off (${f.ship.tele.agl.toFixed(1)} m)`);
  f.keys.set();
  f.run(4);
  const y = f.ship.position.y;
  f.run(10);
  T.near(f.ship.position.y, y, 0.5, "then hangs there");
});

test("runway landing", (T) => {
  const { runway } = FIELD;
  for (const v of [75, 90]) {
    const f = fly(NEWYORK, true).enter(V3(runway.x0 - 900, FIELD.elevation + SOLE + 60, runway.z), V3(v, -v * 0.055, 0), 5);
    // Lever at the hover detent (90 m/s) or under; stick alone until the wheels are down.
    let speed = 0;
    const done = f.run(90, (t) => {
      if (f.log.touch.length && !speed) speed = t.airspeed;
      // Ring on the runway's near end until the flare takes over, then the brakes.
      f.keys.set(...(f.log.touch.length ? ["KeyS"] : []));
      return t.landed;
    });
    const p = f.ship.position;
    T.ok(done && !f.log.crash, `${v}: stops (${f.log.crash} ${f.ship.tele.airspeed.toFixed(1)} m/s)`);
    T.ok(p.x > runway.x0 && p.x < runway.x1 && Math.abs(p.z - runway.z) < 15, `${v}: on the runway (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`);
    T.ok(f.log.damage === 0, `${v}: damage ${f.log.damage.toFixed(1)}`);
    T.note(`${v}: touched at ${speed.toFixed(0)} m/s sinking ${f.log.touch[0]?.vs.toFixed(1)}, stopped at x ${p.x.toFixed(0)}`);
  }
  // And off again without the vertical jets: lever up, pull at 80.
  const f = fly(NEWYORK, true).enter(V3(runway.x0 + 100, FIELD.elevation + SOLE, runway.z), V3(0, 0, 0), 0, -Math.PI / 2);
  f.run(2);
  f.keys.set("KeyW");
  const up = f.run(40, (t) => { if (t.airspeed > 80) f.point(90, 8); return t.agl > 15; });
  T.ok(up && !f.log.crash && f.ship.position.x < runway.x1, `takes off (x ${f.ship.position.x.toFixed(0)}, ${f.log.crash})`);
  T.note(`takeoff run ${(f.ship.position.x - runway.x0 - 100).toFixed(0)} m`);
});

test("runway, sloppy mouse", (T) => {
  // Lever wherever it was, nose pointed at the threshold, stick wandering: the flare still comes.
  const { runway } = FIELD;
  const f = fly(NEWYORK, true).enter(V3(runway.x0 - 1500, FIELD.elevation + SOLE + 95, runway.z), V3(100, -5.5, 0), 4);
  const done = f.run(90, (t) => { if (!f.log.touch.length) f.point(90 + 1.5 * Math.sin(f.t * 0.7), -3 + 1.5 * Math.sin(f.t)); return t.landed; });
  T.ok(done && !f.log.crash && f.log.damage < 5, `${f.log.crash} damage ${f.log.damage.toFixed(1)} v ${f.ship.tele.airspeed.toFixed(0)}`);
  T.note(`touched at ${f.log.touch[0]?.vs.toFixed(1)} m/s sink, stopped at x ${f.ship.position.x.toFixed(0)}, z ${(f.ship.position.z - runway.z).toFixed(0)} m off the centre line`);
});

test("slopes", (T) => {
  for (const deg of [8, 15]) {
    const k = Math.tan((deg * Math.PI) / 180);
    const w = { h: field((x, z) => 200 + x * k), s: solids([]) };
    for (const yaw of [0, Math.PI / 2]) {
      const f = fly(w, true).enter(V3(0, 200 + SOLE + 12, 0), V3(0, 0, 0), 0, yaw);
      f.keys.set("KeyC");
      f.run(40, (t) => { if (f.log.touch.length) f.keys.set(); return t.landed; });
      const p = f.ship.position.clone();
      f.run(5);
      T.ok(f.ship.tele.landed && !f.log.crash, `${deg}°/${yaw.toFixed(1)}: stands (${f.log.crash}, v ${f.ship.tele.airspeed.toFixed(2)}, bank ${f.ship.tele.bank.toFixed(0)})`);
      T.ok(p.distanceTo(f.ship.position) < 0.05 && f.log.damage < 20, `${deg}°: stays, damage ${f.log.damage.toFixed(0)}`);
    }
  }
});

test("splashdown", (T) => {
  const f = fly(SEA).enter(V3(0, 40, 0), V3(0, 0, 0), 0, 0);
  f.keys.set("KeyC");
  f.run(20, () => { if (f.log.touch.length) f.keys.set(); });
  T.ok(f.log.touch[0]?.kind === "water" && !f.log.crash && f.log.damage === 0, `gentle: ${JSON.stringify(f.log)}`);
  let lo = 99, hi = -99, tilt = 0;
  f.run(40, (t, s) => { lo = Math.min(lo, s.position.y); hi = Math.max(hi, s.position.y); tilt = Math.max(tilt, Math.abs(t.bank), Math.abs(t.pitch)); });
  T.ok(f.ship.tele.afloat && !f.ship.tele.landed, "afloat");
  T.ok(hi - lo > 0.1 && hi - lo < 4 && lo > 1 && tilt < 12, `bobs ${lo.toFixed(1)}..${hi.toFixed(1)} m, tilt ${tilt.toFixed(1)}°`);
  f.keys.set("Space"); f.run(6); f.keys.set();
  T.ok(f.ship.tele.agl > 10 && !f.ship.tele.afloat, `takes off again (${f.ship.tele.agl.toFixed(0)} m)`);
  // Skimming on at 85 m/s, and flying straight in.
  const skim = fly(SEA).enter(V3(0, 8, 0), V3(0, -1.5, -85), 5);
  skim.keys.set("KeyC", "KeyS"); skim.run(43);
  T.ok(!skim.log.crash && skim.ship.tele.airspeed < 4, `skims to a stop (${skim.log.crash}, ${skim.ship.tele.airspeed.toFixed(0)} m/s, damage ${skim.log.damage.toFixed(0)})`);
  const hard = fly(SEA).enter(V3(0, 60, 0), V3(0, -40, -150), 0);
  raw(hard); hard.run(4); // with the computer on, she pulls out
  T.ok(hard.log.crash, "hard one breaks up");
  T.note(`bobs ${(hi - lo).toFixed(1)} m, tilt ${tilt.toFixed(0)}°; skim damage ${skim.log.damage.toFixed(0)}`);
});

test("belly landing", (T) => {
  const f = fly(FLAT).enter(V3(0, 14 + 4.2 + 1, 0), V3(0, -1, 0), 0, 0);
  f.keys.set("KeyC");
  f.run(12, () => { if (f.log.touch.length) f.keys.set(); });
  T.ok(f.ship.tele.landed && !f.log.crash, `rests on its belly (${f.log.crash}, ${f.ship.tele.airspeed.toFixed(2)})`);
});

test("buildings", (T) => {
  const wall = { h: field(() => 5), s: solids([{ x: 0, z: -300, hx: 60, hz: 20, angle: 0.3, y0: 0, y1: 200 }]) };
  const side = { h: field(() => 5), s: solids([{ x: 0, z: -300, hx: 20, hz: 280, angle: 0.1, y0: 0, y1: 200 }]) };
  // Hitting things takes raw mode: with the computer on, the lookout is in the way (see "towers").
  const graze = fly(side).enter(V3(-66, 100, 0), V3(0, 0, -70), 3);
  const head = fly(wall).enter(V3(0, 100, 0), V3(0, 0, -120), 3);
  const slow = fly(wall).enter(V3(0, 100, -200), V3(0, 0, -8), 0);
  raw(head); raw(graze); slow.keys.set("KeyW");
  head.run(6); graze.run(8); slow.run(20);
  T.ok(head.log.crash === "Hit a building", `head-on: ${head.log.crash}`);
  T.ok(!slow.log.crash && slow.log.damage > 0 && slow.ship.position.z > -290, `nudge: ${slow.log.crash}, ${slow.log.damage.toFixed(0)} pts, z ${slow.ship.position.z.toFixed(0)}`);
  T.ok(!graze.log.crash && graze.log.damage > 0, `graze: ${graze.log.crash}, ${graze.log.damage.toFixed(0)} pts`);
  // A roof is a place to land.
  const roof = { h: field(() => 5), s: solids([{ x: 0, z: 0, hx: 45, hz: 45, angle: 0.4, y0: 0, y1: 120 }]) };
  const r = fly(roof, true).enter(V3(0, 160, 0), V3(0, 0, 0), 0, 0);
  r.keys.set("KeyC");
  r.run(60, (t) => { if (r.log.touch.length) r.keys.set(); return t.landed; });
  T.ok(r.ship.tele.landed && r.ship.tele.surface === "roof", `roof: ${r.ship.tele.surface} ${r.log.crash}`);
  T.note(`graze ${graze.log.damage.toFixed(0)} pts, nudge ${slow.log.damage.toFixed(0)} pts`);
});

test("approach autopilot", (T) => {
  const starts = {
    "ocean, 1 km": [V3(3000, 1000, 9000), V3(0, 0, -180)],
    "over Midtown": [V3(300, 620, -300), V3(60, 0, 60)],
    "up Sixth Avenue": [V3(fromGrid(2000, AVENUES[5].e).x, 75, fromGrid(2000, AVENUES[5].e).z), V3(-Math.sin(GRID_ANGLE), 0, -Math.cos(GRID_ANGLE)).multiplyScalar(35)],
    "in the Highlands": [V3(-6000, 2900, -13000), V3(0, 0, -150)],
    "9 km up, close": [V3(-1000, 9000, 3000), V3(-100, 0, -200)],
    "supersonic, 20 km": [V3(-8000, 20000, 45000), V3(0, -150, -900)],
    "west of the Hudson": [V3(-14000, cityHeight(-14000, 3000) + 180, 3000), V3(0, 0, 0)],
    "upriver, low": [V3(3300, 150, -8000), V3(0, 0, -140)],
  };
  for (const [name, [p, v]] of Object.entries(starts)) {
    const f = fly(NEWYORK).enter(p, v, 3, v.lengthSq() ? null : 0.5);
    f.ship.autopilot = "approach";
    let low = 1e9, peak = 0, next = 0;
    f.run(600, (t, s) => {
      const d = hyp(s.position.x - FIELD.pad.x, s.position.z - FIELD.pad.z);
      if (d > 1500 && f.t > 5) low = Math.min(low, t.agl);
      peak = Math.max(peak, t.g);
      if (TRACE && f.t >= next) { console.log(`   ${name} ${f.t.toFixed(0)}s d ${d.toFixed(0)} h ${t.asl.toFixed(0)} agl ${t.agl.toFixed(0)} v ${t.airspeed.toFixed(0)} vs ${t.vs.toFixed(0)} bank ${t.bank.toFixed(0)} hdg ${t.heading.toFixed(0)}`); next += 10; }
      return t.landed || !!f.log.crash;
    });
    const s = f.ship, d = hyp(s.position.x - FIELD.pad.x, s.position.z - FIELD.pad.z);
    T.ok(s.tele.landed && !f.log.crash && d < 10, `${name}: ${f.log.crash ?? ""} ${d.toFixed(0)} m off after ${f.t.toFixed(0)} s`);
    T.ok(f.log.damage < 1 && f.log.touch.at(-1)?.vs < 2, `${name}: damage ${f.log.damage.toFixed(0)}, vs ${f.log.touch.at(-1)?.vs}`);
    T.ok(low > 25, `${name}: clearance ${low.toFixed(0)}`);
    T.note(`${name}: ${f.t.toFixed(0)} s, ${d.toFixed(1)} m, min ${low.toFixed(0)} m`);
  }
});

test("hands-off safety", (T) => {
  // Pointing at the sea, at a hillside, at a street: she rounds out by herself, and never far below where she said she would.
  for (const [name, w, p, v, h, dive] of [["sea", SEA, V3(0, 1500, 0), V3(0, 0, -200), 0, -45], ["sea, fast", SEA, V3(0, 5000, 0), V3(0, 0, -330), 0, -60], ["the Highlands", NEWYORK, V3(-7000, 1100, -7000), V3(0, 0, -160), 0, 0], ["Queens", NEWYORK, V3(5000, 600, 1500), V3(0, 0, 80), 180, -40]]) {
    const f = fly(w).enter(p, v, 2);
    let low = 1e9, g = 0;
    f.point(h, dive);
    f.run(50, (t) => { low = Math.min(low, t.agl); g = Math.max(g, t.g); });
    T.ok(low > 9 && !f.log.crash, `${name}: ${low.toFixed(0)} m, ${f.log.crash}`);
    T.note(`${name}: lowest ${low.toFixed(0)} m, ${g.toFixed(1)} g`);
  }
});

// ---------------------------------------------------------------- point and fly
/** Turn the ring by `to` degrees at once and watch: time to stay within 1°, overshoot, height lost or gained. */
function settle(v, h, to, fps = 60, pitch = 0) {
  const f = fly(SEA);
  f.dt = 1 / fps;
  f.enter(V3(0, h, 0), V3(0, 0, -v), 2);
  if (v > 300) { f.keys.set("ShiftLeft"); f.run(0.5); f.keys.set(); }
  f.run(4);
  const y = f.ship.position.y, t0 = f.t, hover = v < 15;
  const now = () => (hover ? wrap(f.ship.tele.heading) : track(f.ship));
  let at = null, over = 0, hi = y, lo = y, flips = 0, last = 0, g = 0;
  f.point(to, pitch);
  f.run(45, (t, s) => {
    const e = wrap(to - now()), off = pitch ? Math.hypot(e, pitch - t.flightPath) : Math.abs(e);
    if (off > 1) at = null; else at ??= f.t - t0;
    over = Math.max(over, -e * Math.sign(to || 1));
    hi = Math.max(hi, s.position.y); lo = Math.min(lo, s.position.y); g = Math.max(g, t.g);
    // Wobble: the bank changing sides by more than a degree, once she is there.
    const side = Math.abs(t.bank) > 1 ? Math.sign(t.bank) : 0;
    if (side && side !== last) (last && flips++), (last = side);
  });
  return { f, at, over, rise: hi - y, sink: y - lo, flips, g, end: f.ship.position.clone(), bank: f.ship.tele.bank };
}
test("aim: 90° and settled", (T) => {
  for (const [v, h, most] of [[0, 200, 8], [30, 300, 10], [60, 300, 10], [90, 500, 12], [160, 1500, 15], [250, 3000, 18], [600, 14000, 32]]) {
    const r = settle(v, h, 90);
    T.ok(r.at !== null && r.at < most, `${v}: settled ${r.at?.toFixed(1)} s (at most ${most})`);
    T.ok(r.over < 2, `${v}: overshoot ${r.over.toFixed(2)}°`);
    T.ok(r.rise < 10 && r.sink < 10, `${v}: height +${r.rise.toFixed(1)} −${r.sink.toFixed(1)} m`);
    T.ok(r.flips <= 1 && Math.abs(r.bank) < 0.5, `${v}: ${r.flips} wobbles, bank ${r.bank.toFixed(2)}°`);
    T.note(`${v}: ${r.at?.toFixed(1)} s, over ${r.over.toFixed(1)}°, ±${Math.max(r.rise, r.sink).toFixed(0)} m, ${r.g.toFixed(1)} g`);
  }
});
test("aim: small, large, upwards", (T) => {
  for (const [v, h, to, pitch, most] of [[60, 300, 5, 0, 5], [250, 3000, 5, 0, 5], [250, 3000, -170, 0, 26], [80, 300, 178, 0, 22], [200, 3000, 40, 20, 12], [200, 5000, -30, -25, 12], [120, 500, 0, 10, 6]]) {
    const r = settle(v, h, to, 60, pitch);
    T.ok(r.at !== null && r.at < most && r.over < 2, `${v} m/s to ${to}°/${pitch}°: ${r.at?.toFixed(1)} s, over ${r.over.toFixed(1)}°`);
    T.note(`${to}/${pitch}° at ${v}: ${r.at?.toFixed(1)} s`);
  }
});
test("aim: tracks a moving ring", (T) => {
  // The ring wanders at up to 5°/s: she stays on its tail, smoothly.
  for (const v of [60, 120, 250]) {
    const f = fly(SEA).enter(V3(0, 2000, 0), V3(0, 0, -v), 2);
    let worst = 0, jerk = 0, w = 0;
    f.run(60, (t, s) => {
      f.point(20 * Math.sin(f.t / 4), 0);
      if (f.t > 6) worst = Math.max(worst, Math.abs(wrap(s.aim.yaw * D - track(s))));
      const r = s.angular.z; if (f.t > 1) jerk = Math.max(jerk, Math.abs(r - w) / f.dt); w = r;
    });
    T.ok(worst < 8, `${v}: ${worst.toFixed(1)}° behind`);
    T.note(`${v}: at most ${worst.toFixed(1)}° behind, roll ${jerk.toFixed(1)} rad/s²`);
  }
});
test("aim: still when still", (T) => {
  // Ring at rest: no hunting in roll, pitch or heading at any speed.
  for (const [v, h] of [[0, 100], [25, 100], [38, 100], [60, 200], [100, 500], [250, 3000], [600, 14000]]) {
    const r = settle(v, h, 12), f = r.f;
    let b = 0, hd = 0, y0 = f.ship.position.y, y = 0;
    f.run(20, (t, s) => { b = Math.max(b, Math.abs(t.bank)); hd = Math.max(hd, Math.abs(wrap(12 - (v < 15 ? t.heading : track(s))))); y = Math.max(y, Math.abs(s.position.y - y0)); });
    T.ok(b < 0.3 && hd < 0.3 && y < 1.5, `${v}: bank ${b.toFixed(2)}°, heading ${hd.toFixed(2)}°, height ${y.toFixed(2)} m`);
  }
});
test("aim: height keys", (T) => {
  for (const v of [60, 200]) {
    const f = fly(SEA).enter(V3(0, 800, 0), V3(0, 0, -v), 2);
    f.run(3); f.keys.set("Space"); f.run(5); f.keys.set(); f.run(6);
    const y = f.ship.position.y; f.run(15);
    T.ok(y > 840 && Math.abs(f.ship.position.y - y) < 3, `${v}: up to ${y.toFixed(0)}, then ${(f.ship.position.y - y).toFixed(1)} m`);
    T.note(`${v}: Space 5 s = +${(y - 800).toFixed(0)} m`);
  }
});

/** Closest the solid hull came to a tower (m), and whether it touched. */
const clearOf = (s, list) => { let m = 1e9; for (const b of list) { const p = s.position; if (p.y - 5 > b.y1 || p.y + 5 < b.y0) continue; const c = Math.cos(b.angle), n = Math.sin(b.angle), dx = p.x - b.x, dz = p.z - b.z; m = Math.min(m, hyp(Math.max(0, Math.abs(dx * c - dz * n) - b.hx), Math.max(0, Math.abs(dx * n + dz * c) - b.hz))); } return m; };
test("towers", (T) => {
  // One tower dead ahead, a wall too long to go round, a dead end; then the Empire State; then low across Manhattan.
  const box = (x, z, hx, hz, y1) => ({ x, z, hx, hz, angle: 0, y0: 0, y1 });
  const cases = [
    ["tower", [box(5, -900, 30, 30, 400)], 120], ["wall", [box(0, -1200, 1500, 20, 110)], 100],
    ["pocket", [box(0, -900, 300, 20, 500), box(-300, -600, 20, 320, 500), box(300, -600, 20, 320, 500)], 90],
  ];
  for (const [name, list, y] of cases) for (const v of [60, 90, 160, 250]) {
    if (name === "pocket" && v > 60) continue; // a dead end 560 m wide: faster than this there is no way to stop or turn in it
    const f = fly({ h: field(() => 5), s: solids(list) }).enter(V3(0, y, 1000), V3(0, 0, -v), 2);
    let near = 1e9;
    f.run(2600 / v, (t, s) => { near = Math.min(near, clearOf(s, list)); });
    T.ok(!f.log.crash && f.log.damage === 0, `${name} at ${v}: ${f.log.crash}, ${f.log.damage.toFixed(0)} pts`);
    if (name === "tower") T.ok(Math.abs(wrap(track(f.ship))) < 3, `${name} at ${v}: back on the ring (${track(f.ship).toFixed(0)}°)`);
    T.note(`${name} ${v}: ${near > 1e8 ? "over" : near.toFixed(0) + " m"}`);
  }
});
test("Manhattan, low", (T) => {
  let clean = 0, runs = 0, worst = 0, ms = 0;
  for (const v of [60, 75, 90]) for (const y of [70, 110, 160, 230]) for (const [s0, e0, head] of [[-300, -240, 29], [6200, 420, 209], [3400, -1300, 119], [2500, 1300, 299], [-200, 60, 40]]) {
    const p = fromGrid(s0, e0), h = head / D;
    const f = fly(NEWYORK).enter(V3(p.x, y, p.z), V3(Math.sin(h) * v, 0, -Math.cos(h) * v), 2);
    let g = 0;
    const t0 = performance.now();
    // A sightseer's hand: the ring wanders 25° either side.
    f.run(45, (t) => { f.point(head + 25 * Math.sin(f.t / 5), 0); g = Math.max(g, t.g); return !!f.log.crash; });
    ms = Math.max(ms, (performance.now() - t0) / (f.t * 60));
    runs++;
    worst = Math.max(worst, g);
    if (!f.log.crash && f.log.damage === 0) clean++;
    else T.ok(false, `${v} m/s, ${y} m, ${head}°: ${f.log.crash ?? f.log.damage.toFixed(0) + " pts"} at ${f.t.toFixed(0)} s ${f.ship.position.toArray().map((q) => q.toFixed(0))}`);
  }
  T.note(`${clean} of ${runs} flights untouched, most ${worst.toFixed(1)} g, ${ms.toFixed(2)} ms a frame`);
});
test("camera", (T) => {
  // Between the towers with the ring swung about: never in or behind a wall, never under the ground, never jerky, the ship and the ring in the picture.
  const d = V3(0, 0, 0), u = V3(0, 0, 0), q0 = new Quaternion(), box = [], ground = new Ground(NEWYORK.h, NEWYORK.s), hit = Ground.hit();
  for (const v of [25, 60, 90, 160]) {
    let blind = 0, buried = 0, frames = 0, spin = 0, jump = 0, lost = 0, off = 0, tilt = 0, near = 1e9;
    for (const [s0, e0, head] of [[-300, -240, 29], [6200, 420, 209], [3400, -1300, 119], [2500, 1300, 299]]) {
      const p = fromGrid(s0, e0), h = head / D, f = fly(NEWYORK).enter(V3(p.x, 120, p.z), V3(Math.sin(h) * v, 0, -Math.cos(h) * v), 2);
      const cam = new PerspectiveCamera(62, 16 / 9, 1, 1e5), chase = new ChaseCamera(cam), was = V3(0, 0, 0);
      chase.flatGround = (q) => ground.at(q.x, q.z, q.y, hit).y;
      f.run(50, (t, s) => {
        f.point(head + 70 * Math.sin(f.t / 4) * Math.min(1, f.t / 4), 0.1 * Math.sin(f.t / 3));
        chase.update(1 / 60, s);
        const c = cam.position;
        frames++;
        if (s.sight(s.position, c, 0) < 1) blind++;
        for (let i = 0, n = NEWYORK.s.query(c.x, c.z, 0.5, box); i < n; i++) if (c.y < box[i].y1 && c.y > box[i].y0) { const b = box[i], k = Math.cos(b.angle), g = Math.sin(b.angle), x = c.x - b.x, z = c.z - b.z; if (Math.abs(x * k - z * g) < b.hx && Math.abs(x * g + z * k) < b.hz) buried++; }
        if (c.y < cityHeight(c.x, c.z) + 1) buried++;
        near = Math.min(near, d.copy(c).sub(s.position).length());
        // On the screen: tangents from its middle, 1 at the edge.
        cam.updateMatrixWorld();
        const on = (w) => { w.project(cam); return w.z > 1 ? 9 : Math.max(Math.abs(w.x), Math.abs(w.y)); };
        if (on(d.copy(s.position)) > 1) lost++;
        if (on(s.aim.direction(d).multiplyScalar(5e4).add(c)) > 0.95) off++;
        tilt = Math.max(tilt, Math.abs(Math.asin(u.set(1, 0, 0).applyQuaternion(cam.quaternion).y)) * D);
        if (frames > 1 && f.t > 0.5) {
          spin = Math.max(spin, 2 * Math.acos(Math.min(1, Math.abs(q0.dot(cam.quaternion)))) * D * 60);
          jump = Math.max(jump, d.copy(c).sub(was).addScaledVector(s.velocity, -1 / 60).length());
        }
        q0.copy(cam.quaternion);
        was.copy(c);
        return !!f.log.crash;
      });
    }
    T.ok(blind / frames < 0.002 && buried === 0, `${v}: ${blind} frames behind a wall, ${buried} in one, of ${frames}`);
    T.ok(lost / frames < 0.01 && off / frames < 0.01, `${v}: ship out of the picture ${lost}, ring ${off}`);
    T.ok(tilt < 7 && spin < 90, `${v}: tilts ${tilt.toFixed(1)}°, turns ${spin.toFixed(0)}°/s`);
    T.note(`${v}: hidden ${blind}, ship lost ${lost}, ring lost ${off} of ${frames}, tilt ${tilt.toFixed(1)}°, ${spin.toFixed(0)}°/s, biggest step ${jump.toFixed(1)} m, nearest ${near.toFixed(0)} m`);
  }
});
test("bridges", (T) => {
  // At the cables of each one: over, or round. And under the Narrows Bridge, which is allowed.
  for (const b of BRIDGES) for (const v of [80, 200]) {
    const t = 0.5 * (b.at[0] + b.at[1]) + 0.08, x = b.a.x + (b.b.x - b.a.x) * t, z = b.a.z + (b.b.z - b.a.z) * t, l = hyp(b.b.x - b.a.x, b.b.z - b.a.z), nx = -(b.b.z - b.a.z) / l, nz = (b.b.x - b.a.x) / l;
    const f = fly({ h: field(() => -20), s: solids([]) }).enter(V3(x - nx * 1500, b.deck + 6, z - nz * 1500), V3(nx * v, 0, nz * v), 2);
    let hit = false;
    f.run(3000 / v, (tt, s) => { const q = bridges.bridgeAt(field(() => -20), s.position.x, s.position.z, 0, span); if (f.t > 3.5 && q && s.position.y - 4 < q.y1 && s.position.y + 4 > q.y0) hit = true; });
    T.ok(!hit, `${b.name} at ${v}: through it`);
  }
  const n = BRIDGES.at(-1), f = fly({ h: field(() => -20), s: solids([]) }).enter(V3(-3110, 24, 9000), V3(0, 0, -90), 2);
  let top = 0;
  f.run(40, (t, s) => { top = Math.max(top, s.position.y); });
  T.ok(top < 40 && f.ship.position.z < 6500, `under the ${n.name}: ${top.toFixed(0)} m`);
  T.note(`under the ${n.name} at ${top.toFixed(0)} m`);
});
test("insisting", (T) => {
  // Shoving the ring back at the wall lets go of the guard; C goes down whatever the floor says.
  const wall = { h: field(() => 5), s: solids([{ x: 0, z: -900, hx: 400, hz: 20, angle: 0, y0: 0, y1: 600 }]) };
  const f = fly(wall).enter(V3(0, 100, 0), V3(0, 0, -100), 2);
  f.run(30, () => { if (f.ship.tele.dodge) f.keys.look = { x: -f.ship.tele.dodge * 0.02, y: 0 }; if (f.log.toasts.includes("Guard off")) f.point(0, 0); return !!f.log.crash; });
  T.ok(f.log.toasts.includes("Guard off"), "lets go when shoved");
  const c = fly(FLAT).enter(V3(0, 60, 0), V3(0, 0, -30), 0);
  c.keys.set("KeyB"); c.run(0.1); c.keys.set("KeyC");
  const ok = c.run(60, (t) => t.landed);
  T.ok(ok && !c.log.crash && c.log.touch[0].vs < 1.6, `C lands: ${c.log.crash} ${c.log.touch[0]?.vs.toFixed(1)}`);
});
test("gear and landing here", (T) => {
  // Slow and low the gear comes by itself; P over a roof lands on the roof, over a street full of towers goes home.
  const roof = { h: field(() => 5), s: solids([{ x: 0, z: 0, hx: 45, hz: 45, angle: 0.4, y0: 0, y1: 120 }]) };
  for (const [name, w, at, kind] of [["roof", roof, V3(8, 160, -6), "roof"], ["field", FLAT, V3(0, 60, 0), "ground"]]) {
    const f = fly(w).enter(at, V3(0, 0, 0), 0, 0);
    f.run(2);
    T.ok(f.log.gear[0] === true && f.log.toasts.includes("Gear down"), `${name}: gear down by itself`);
    T.ok(f.ship.tele.touch?.ok, `${name}: ring under her`);
    const said = f.ship.land();
    f.run(60, (t) => t.landed || !!f.log.crash);
    T.ok(said.includes("here") && f.ship.tele.landed && f.ship.tele.surface === kind && f.log.damage === 0 && f.log.touch[0].vs < 1.6, `${name}: ${said}, ${f.ship.tele.surface}, ${f.log.crash}`);
    f.keys.set("Space"); f.run(4); f.keys.set("KeyW"); f.run(25);
    T.ok(f.log.gear.at(-1) === false, `${name}: and up again at ${f.ship.tele.airspeed.toFixed(0)} m/s`);
  }
  const sea = fly(SEA).enter(V3(0, 50, 0), V3(0, 0, 0), 0, 0);
  sea.run(2);
  T.ok(sea.ship.land().includes("Idlewild") && !sea.log.gear.length, "over water: home, gear up");
});

// ---------------------------------------------------------------- the mouse as the stick (what the game starts with)
const byStick = (world, gear) => { const f = fly(world, gear); f.ship.pointing = false; return f; };
const hold = (f, x, y = 0) => ((f.keys.stick.x = x), (f.keys.stick.y = -y));
test("bank keys: level coordinated turn", (T) => {
  for (const [key,side] of [["KeyQ",-1],["KeyE",1]]) {
    const f=byStick(SEA).enter(V3(0,1600,0),V3(0,0,-155),3);
    f.run(4);
    const y=f.ship.position.y;
    f.keys.set(key); f.run(10);
    T.near(side*f.ship.tele.bank,42,6,"bank");
    T.ok(side*track(f.ship)>22,"track follows bank");
    T.near(f.ship.position.y,y,7,"altitude");
    f.keys.set(); f.run(8);
    T.near(f.ship.tele.bank,0,2,"wings level on release");
  }
});

test("stick: default", (T) => {
  const s = new AirFlight(new Ground(SEA.h, SEA.s), SEA.s, feet, { touchdown() {}, crash() {}, damage() {}, toast() {}, boom() {} });
  T.ok(s.pointing === false && s.assist, "direct control, computer on");
  const f = byStick(SEA).enter(V3(0, 500, 0), V3(0, 0, -100), 2), modes = [];
  for (let i = 0; i < 3; i++) { f.keys.set("KeyT"); f.run(f.dt); f.keys.set(); modes.push(`${+f.ship.assist}${+f.ship.pointing}`); }
  T.ok(modes.join() === "11,00,10", `T goes round: ${modes}`);
  T.ok(!f.ship.tele.aim, "no ring on the stick");
});
test("stick: one flick", (T) => {
  // The mouse thrown to the rim once and left. The old stick gave 6°, 6° and 4° at 60, 90 and 250 m/s.
  for (const [v, h, least] of [[0, 200, 30], [30, 300, 15], [60, 300, 15], [90, 500, 20], [160, 1500, 20], [250, 3000, 14]]) {
    const f = byStick(SEA).enter(V3(0, h, 0), V3(0, 0, -v), 2), now = () => (v < 15 ? wrap(f.ship.tele.heading) : wrap(track(f.ship)));
    f.run(3);
    const y = f.ship.position.y;
    hold(f, 1);
    let top = 0, dip = 0;
    f.run(14, (t, s) => { top = Math.max(top, now()); dip = Math.max(dip, Math.abs(s.position.y - y)); });
    const end = now();
    f.run(6);
    T.ok(end > least, `${v}: turns ${end.toFixed(0)}° (at least ${least})`);
    T.ok(top - end < 1.5 && Math.abs(now() - end) < 0.5 && Math.abs(f.ship.tele.bank) < 0.5, `${v}: then flies straight (${top.toFixed(1)}, ${end.toFixed(1)}, ${now().toFixed(1)}, bank ${f.ship.tele.bank.toFixed(1)}°)`);
    T.ok(dip < 14, `${v}: height within ${dip.toFixed(1)} m`);
    T.note(`${v}: ${end.toFixed(0)}°`);
  }
});
test("stick: short mouse drag", (T) => {
  const turn = (amount) => {
    const f = byStick(SEA).enter(V3(0, 500, 0), V3(0, 0, -90), 2);
    f.run(3);
    hold(f, amount);
    f.run(10);
    return wrap(track(f.ship));
  };
  const dead = turn(.04), medium = turn(.45), full = turn(1);
  T.note(`4%, 45% and full drag: ${[dead, medium, full].map(n => n.toFixed(1)).join(", ")}°`);
  T.ok(Math.abs(dead) < .5 && medium > 18 && medium < 28 && medium < full, "jitter stays level and a short drag turns the flight path");
});
test("stick: held and centred", (T) => {
  // Over for 5 s, then centred at once: how soon it answers, how fast it goes round, how much more it turns.
  for (const [v, h] of [[0, 200], [30, 300], [60, 300], [90, 500], [160, 1500], [250, 3000]]) for (const k of [0.4, 1]) {
    const f = byStick(SEA).enter(V3(0, h, 0), V3(0, 0, -v), 2), now = () => (v < 15 ? wrap(f.ship.tele.heading) : wrap(track(f.ship)));
    f.run(3);
    let first = null, last = 0, rate = 0, back = 0, flips = 0, side = 0;
    const t0 = f.t;
    f.run(5, () => { hold(f, k); const a = now(); rate = (a - last) / f.dt; last = a; if (a > 1) first ??= f.t - t0; });
    const at = now();
    hold(f, 0);
    let top = at;
    f.run(8, (t) => { top = Math.max(top, now()); const b = Math.abs(t.bank) > 1 ? Math.sign(t.bank) : 0; if (b && side && b !== side) flips++; if (b) side = b; });
    back = top - now();
    T.ok(first < 1.6, `${v}/${k}: answers in ${first?.toFixed(1)} s`);
    T.ok(top - at < Math.max(4, rate * 1.9) && back < 1.5 && flips <= 1, `${v}/${k}: ${rate.toFixed(0)}°/s, ${(top - at).toFixed(0)}° more, ${back.toFixed(1)}° back, ${flips} wobbles`);
    T.note(`${v}/${k}: ${rate.toFixed(0)}°/s, +${(top - at).toFixed(0)}°`);
  }
});
test("stick: up and down", (T) => {
  for (const [v, h] of [[60, 1500], [120, 1500], [250, 4000]]) for (const k of [1, -1]) {
    const f = byStick(SEA).enter(V3(0, h, 0), V3(0, 0, -v), 2);
    f.keys.set("KeyW"); f.run(2);
    hold(f, 0, k); f.run(7);
    const a = f.ship.tele.flightPath;
    f.run(4);
    T.ok(a * k > (k > 0 ? 8 : 5) && a * k < 75, `${v}/${k}: ${a.toFixed(0)}°`);
    T.ok(Math.abs(f.ship.tele.flightPath - a) < 3 || v === 60, `${v}/${k}: stays there (${f.ship.tele.flightPath.toFixed(0)}°)`);
    T.note(`${v}: ${a.toFixed(0)}°`);
  }
  // On the jets it is up and down, and stops when let go.
  const f = byStick(FLAT).enter(V3(0, 100, 0), V3(0, 0, 0), 0, 0);
  f.run(1); f.run(3, () => hold(f, 0, 1)); const y = f.ship.position.y; hold(f, 0); f.run(4); const z = f.ship.position.y; f.run(6);
  T.ok(y > 112 && Math.abs(f.ship.position.y - z) < 1 && f.ship.tele.airspeed < 0.5, `hover: up ${(y - 100).toFixed(0)} m, then still (${(f.ship.position.y - z).toFixed(1)} m)`);
});
test("stick: never stalls", (T) => {
  // Hard over and hard back in every corner, engines idle: inside the limit, and flying again when let go.
  for (const [x, y] of [[0, 1], [1, 1], [-1, 1], [1, 0], [1, -1]]) for (const v of [60, 90, 200]) {
    const f = byStick(SEA).enter(V3(0, 3000, 0), V3(0, 0, -v), 3);
    let worst = 0, stall = 0;
    f.run(25, (t) => { hold(f, x, y); if (f.t > 1) f.keys.set("KeyS"); if (t.airspeed > 60) worst = Math.max(worst, t.aoa); stall = Math.max(stall, t.stall); });
    f.keys.set(); hold(f, 0); f.run(8);
    T.ok(worst < 22 && stall < 0.6, `${v} (${x},${y}): alpha ${worst.toFixed(0)}°, stall ${stall.toFixed(2)}`);
    T.ok(!f.log.crash && Math.abs(f.ship.tele.bank) < 5, `${v} (${x},${y}): ${f.log.crash}, bank ${f.ship.tele.bank.toFixed(0)}° afterwards`);
  }
});
test("stick: safe near the ground", (T) => {
  for (const [name, w, p, v] of [["sea", SEA, V3(0, 1500, 0), V3(0, 0, -200)], ["Queens", NEWYORK, V3(5000, 600, 1500), V3(0, 0, 80)]]) {
    const f = byStick(w).enter(p, v, 2);
    let low = 1e9;
    f.run(40, (t) => { hold(f, 0, -1); low = Math.min(low, t.agl); });
    T.ok(low > 9 && !f.log.crash, `${name}, held down: ${low.toFixed(0)} m, ${f.log.crash}`);
    T.note(`${name}: lowest ${low.toFixed(0)} m`);
  }
  // Down onto the runway on the stick alone, a hand that corrects what it sees; and off again.
  const { runway } = FIELD, f = byStick(NEWYORK, true).enter(V3(runway.x0 - 1500, FIELD.elevation + SOLE + 95, runway.z + 25), V3(85, -4.5, 0), 4);
  const done = f.run(90, (t, s) => {
    if (f.log.touch.length) return f.keys.set("KeyS"), hold(f, 0), t.landed;
    const want = Math.atan2(runway.z - s.position.z, 700) * D;
    hold(f, Math.max(-1, Math.min(1, wrap(90 + want - track(s)) / 12)), Math.max(-1, Math.min(1, (-3.4 - t.flightPath) / 8)));
  });
  T.ok(done && !f.log.crash && f.log.damage < 1 && Math.abs(f.ship.position.z - runway.z) < 15, `runway: ${f.log.crash}, ${f.log.damage.toFixed(0)} pts, ${(f.ship.position.z - runway.z).toFixed(0)} m off the line`);
  T.note(`touched at ${f.log.touch[0]?.vs.toFixed(1)} m/s`);
  const g = byStick(NEWYORK, true).enter(V3(runway.x0 + 100, FIELD.elevation + SOLE, runway.z), V3(0, 0, 0), 0, -Math.PI / 2);
  g.run(2); g.keys.set("KeyW");
  const up = g.run(40, (t) => { if (t.airspeed > 80 && t.agl < 15) hold(g, 0, 0.6); return t.agl > 25; });
  T.ok(up && !g.log.crash && g.ship.position.x < runway.x1, `takes off (x ${g.ship.position.x.toFixed(0)}, ${g.log.crash})`);
  // Shoved against a wall for a second or two, the guard lets go.
  const wall = { h: field(() => 5), s: solids([{ x: 0, z: -1500, hx: 400, hz: 20, angle: 0, y0: 0, y1: 600 }]) }, q = byStick(wall).enter(V3(0, 100, 0), V3(0, 0, -100), 2);
  q.run(20, () => { hold(q, q.ship.tele.dodge ? -q.ship.tele.dodge : 0); return q.log.toasts.includes("Guard off") || !!q.log.crash; });
  T.ok(q.log.toasts.includes("Guard off"), "guard lets go when held against");
});
// Blind hands weaving between the towers. Nothing can promise all of these: the ring, swung as widely, gets 97 in 100 through; without the guard it is 45 in 100 (60 m/s) and 22 (90).
for (const v of [60, 90])
  test(`stick: Manhattan, low, ${v}`, (T) => {
    let clean = 0, runs = 0;
    const lost = [];
    for (const y of [70, 110, 160, 230]) for (const [s0, e0, head] of [[-300, -240, 29], [6200, 420, 209], [3400, -1300, 119], [2500, 1300, 299], [-200, 60, 40]]) for (const [a, w] of [[0.35, 2.5], [0.7, 4]]) {
      const p = fromGrid(s0, e0), h = head / D, f = byStick(NEWYORK).enter(V3(p.x, y, p.z), V3(Math.sin(h) * v, 0, -Math.cos(h) * v), 2);
      f.run(35, () => { hold(f, a * Math.sin(f.t / w)); return !!f.log.crash; });
      runs++;
      if (!f.log.crash && f.log.damage === 0) clean++;
      else lost.push(`${y} m, ${head}°, ${a}: ${f.log.crash ?? f.log.damage.toFixed(0) + " pts"} at ${f.t.toFixed(0)} s`);
    }
    T.ok(clean / runs >= 0.95, lost.join("; "));
    T.note(`${clean} of ${runs} flights untouched`);
  });
/** The camera behind a ship flown by stick, watched every frame. */
function watch(f, { first = false, calm = false } = {}) {
  const cam = new PerspectiveCamera(62, 16 / 9, 1, 1e6), chase = new ChaseCamera(cam), ground = new Ground(f.world.h, f.world.s), hit = Ground.hit(), d = V3(0, 0, 0);
  chase.flatGround = (q) => ground.at(q.x, q.z, q.y, hit).y;
  chase.firstPerson = first;
  chase.calm = calm;
  return { cam, chase, step(dt = 1 / 60) {
    chase.update(dt, f.ship);
    d.set(0, 0, -1).applyQuaternion(cam.quaternion);
    return { yaw: Math.atan2(d.x, -d.z) * D, pitch: Math.asin(d.y) * D, tilt: Math.asin(V3(1, 0, 0).applyQuaternion(cam.quaternion).y) * D };
  } };
}
test("stick: view fixed to the ship", (T) => {
  // Mouse only, the ship held still: nothing in the picture may move. Both views.
  for (const first of [false, true]) {
    const f = byStick(SEA).enter(V3(0, 800, 0), V3(0, 0, -120), 2);
    f.world = SEA; f.run(3);
    const c = watch(f, { first });
    for (let i = 0; i < 200; i++) c.step();
    const q = c.cam.quaternion.clone(), p = c.cam.position.clone();
    for (let i = 0; i < 30; i++) (f.keys.stick.x = Math.sin(i)), (f.keys.stick.y = Math.cos(i)), (f.keys.look = { x: 0.2, y: 0.1 }), c.step();
    T.ok(q.angleTo(c.cam.quaternion) < 1e-4 && p.distanceTo(c.cam.position) < 0.02, `mouse alone moves the ${first ? "cockpit" : "chase"} view ${(q.angleTo(c.cam.quaternion) * D).toFixed(3)}°, ${p.distanceTo(c.cam.position).toFixed(3)} m`);
  }
  // Flying hard: the view stays with the nose, never ahead of it, and steps smoothly.
  for (const v of [0, 25, 60, 120, 250]) {
    const f = byStick(SEA).enter(V3(0, 2500, 0), V3(0, 0, -v), 2);
    f.world = SEA; f.run(3);
    const c = watch(f), in1 = watch(f, { first: true });
    let base = null, off = 0, ahead = 0, tilt = 0, jerk = 0, was = null, w = 0, seat = 0;
    f.run(50, (t, s) => {
      hold(f, Math.sign(Math.sin(f.t / 3)) * Math.min(1, f.t / 6), 0.5 * Math.sin(f.t / 5));
      const a = c.step(), b = in1.step(), spin = -s.angular.y;
      base ??= a.pitch - t.pitch;
      if (f.t < 5) return;
      const e = wrap(a.yaw - t.heading);
      off = Math.max(off, Math.abs(e));
      if (Math.abs(t.bank) < 20 && Math.abs(spin) > 0.05) ahead = Math.max(ahead, e * Math.sign(spin));
      tilt = Math.max(tilt, Math.abs(a.tilt));
      if (was !== null) { const k = wrap(a.yaw - was) / f.dt; if (f.t > 5.1) jerk = Math.max(jerk, Math.abs(k - w) / f.dt); w = k; }
      was = a.yaw;
      seat = Math.max(seat, Math.abs(in1.cam.quaternion.angleTo(s.quaternion)) * D);
    });
    T.ok(off < 14 && ahead < 3, `${v}: view ${off.toFixed(1)}° from the nose, ${ahead.toFixed(1)}° ahead of it`);
    T.ok(seat < 4, `${v}: cockpit view ${seat.toFixed(1)}° off the ship`);
    T.ok(tilt < 24, `${v}: tilts ${tilt.toFixed(0)}°`);
    T.note(`${v}: within ${off.toFixed(1)}°, tilt ${tilt.toFixed(0)}°, ${jerk.toFixed(0)}°/s²`);
  }
  // Alt looks round and comes back; reduced motion doesn't tilt.
  const f = byStick(SEA).enter(V3(0, 800, 0), V3(0, 0, -120), 2);
  f.world = SEA; f.run(3);
  for (const first of [false, true]) {
    const c = watch(f, { first });
    for (let i = 0; i < 200; i++) c.step();
    const a = c.step();
    for (let i = 0; i < 30; i++) c.chase.lookAround(0.03, 0), c.step();
    const b = c.step(), swung = Math.abs(wrap(b.yaw - a.yaw));
    for (let i = 0; i < 120; i++) c.step();
    const z = Math.abs(wrap(c.step().yaw - a.yaw));
    T.ok(swung > 30 && z < 1, `${first ? "cockpit" : "chase"}: Alt swings ${swung.toFixed(0)}°, back to ${z.toFixed(2)}°`);
  }
  const g = byStick(SEA).enter(V3(0, 2500, 0), V3(0, 0, -120), 2), c = watch(((g.world = SEA), g), { calm: true });
  let tilt = 0;
  g.run(12, () => { hold(g, 1); tilt = Math.max(tilt, Math.abs(c.step().tilt)); });
  T.ok(tilt < 0.5, `reduced motion: tilt ${tilt.toFixed(1)}°`);
});
test("stick: camera in the city", (T) => {
  const d = V3(0, 0, 0), box = [];
  for (const v of [25, 60, 90, 160]) {
    let blind = 0, buried = 0, frames = 0, lost = 0, spin = 0, near = 1e9;
    for (const [s0, e0, head] of [[-300, -240, 29], [6200, 420, 209], [3400, -1300, 119], [2500, 1300, 299]]) {
      const p = fromGrid(s0, e0), h = head / D, f = byStick(NEWYORK).enter(V3(p.x, 120, p.z), V3(Math.sin(h) * v, 0, -Math.cos(h) * v), 2), q0 = new Quaternion();
      f.world = NEWYORK;
      const c = watch(f), cam = c.cam;
      f.run(50, (t, s) => {
        hold(f, 0.6 * Math.sin(f.t / 3), 0.2 * Math.sin(f.t / 2));
        c.step();
        const at = cam.position;
        frames++;
        if (s.sight(s.position, at, 0) < 1) blind++;
        for (let i = 0, n = NEWYORK.s.query(at.x, at.z, 0.5, box); i < n; i++) if (at.y < box[i].y1 && at.y > box[i].y0) { const b = box[i], k = Math.cos(b.angle), g = Math.sin(b.angle), x = at.x - b.x, z = at.z - b.z; if (Math.abs(x * k - z * g) < b.hx && Math.abs(x * g + z * k) < b.hz) buried++; }
        if (at.y < cityHeight(at.x, at.z) + 1) buried++;
        near = Math.min(near, at.distanceTo(s.position));
        cam.updateMatrixWorld();
        d.copy(s.position).project(cam);
        if (d.z > 1 || Math.max(Math.abs(d.x), Math.abs(d.y)) > 1) lost++;
        if (f.t > 0.5) spin = Math.max(spin, q0.angleTo(cam.quaternion) * D * 60);
        q0.copy(cam.quaternion);
        return !!f.log.crash;
      });
      if (v < 160) T.ok(!f.log.crash, `${v}, ${head}°: ${f.log.crash}`); // that fast between towers nothing is promised (nor was it with the ring)
    }
    T.ok(blind / frames < 0.002 && buried === 0 && lost / frames < 0.01, `${v}: hidden ${blind}, buried ${buried}, ship lost ${lost} of ${frames}`);
    T.ok(spin < 120, `${v}: turns ${spin.toFixed(0)}°/s`);
    T.note(`${v}: hidden ${blind}, lost ${lost} of ${frames}, ${spin.toFixed(0)}°/s, nearest ${near.toFixed(0)} m`);
  }
});
test("stick: any frame rate", (T) => {
  const ends = [20, 30, 60, 144].map((fps) => {
    const f = byStick(SEA); f.dt = 1 / fps;
    f.enter(V3(0, 1000, 0), V3(0, 0, -120), 3);
    f.run(3, () => hold(f, 0.7)); hold(f, 0); f.run(4); f.run(2, () => hold(f, -1, 0.4)); hold(f, 0); f.run(8);
    return { fps, hd: track(f.ship), path: f.ship.tele.flightPath };
  });
  for (const e of ends) T.ok(Math.abs(wrap(e.hd - ends[2].hd)) < 5 && Math.abs(e.path - ends[2].path) < 2, `${e.fps}: ${e.hd.toFixed(1)}° / ${e.path.toFixed(1)}°`);
  T.note(ends.map((e) => `${e.fps}: ${e.hd.toFixed(1)}°`).join(", "));
});

test("edge of the world", (T) => {
  const f = fly(SEA).enter(V3(0, 5000, 108000), V3(0, 0, 230), 2);
  let far = 0;
  f.run(240, (t, s) => { far = Math.max(far, hyp(s.position.x, s.position.z)); });
  T.ok(f.log.toasts.includes("Turning back") && far < 125000 && f.ship.velocity.z < -50, `turned back (${far.toFixed(0)}, vz ${f.ship.velocity.z.toFixed(0)})`);
  T.note(`farthest ${(far / 1000).toFixed(0)} km`);
});

test("frame rates", (T) => {
  // The same flight at every frame rate: bank, pull, release, brake, stop, land.
  const ends = [20, 30, 60, 90, 144].map((fps) => {
    const f = fly(FLAT, true);
    f.dt = 1 / fps;
    f.enter(V3(0, 250, 0), V3(0, 0, -180), 3);
    f.point(70, 0); f.run(4);
    f.point(70, 12); f.run(1);
    f.run(5, () => f.keys.set());
    const mid = f.ship.position.clone();
    f.run(35, () => f.keys.set("KeyB"));
    f.run(90, (t) => { f.keys.set("KeyC"); return t.landed; });
    T.ok(f.ship.tele.landed && !f.log.crash && f.log.damage === 0, `${fps} fps: lands (${f.log.crash}, ${f.log.damage})`);
    return { fps, mid, end: f.ship.position.clone() };
  });
  const ref = ends[2];
  for (const e of ends) {
    T.ok(e.mid.distanceTo(ref.mid) < 45, `${e.fps}: in the air ${e.mid.distanceTo(ref.mid).toFixed(1)} m off`);
    T.ok(e.end.distanceTo(ref.end) < 90, `${e.fps}: landed ${e.end.distanceTo(ref.end).toFixed(1)} m off`);
  }
  T.note(ends.map((e) => `${e.fps}: ${e.mid.distanceTo(ref.mid).toFixed(0)}/${e.end.distanceTo(ref.end).toFixed(0)} m`).join(", "));
  // Hard contact at low frame rates never throws her into the sky.
  for (const fps of [20, 144]) for (const gear of [true, false]) {
    const f = fly(FLAT, gear);
    f.dt = 1 / fps;
    f.enter(V3(0, 80, 0), V3(0, -60, -120), 0);
    let hi = 0;
    f.keys.set("KeyT"); f.run(f.dt / 2); f.keys.set();
    f.run(2); f.run(10, (t, s) => { hi = Math.max(hi, s.position.y - 14); });
    T.ok(f.log.crash && hi < 60 && Number.isFinite(hi), `${fps}/${gear}: ${f.log.crash}, thrown ${hi.toFixed(0)} m`);
  }
});

test("bad ground data", (T) => {
  const nan = { h: { heightAt: () => NaN, normalAt: (x, z, o) => o.set(NaN, NaN, NaN) }, s: { query: () => undefined } };
  const f = fly(nan, true).enter(V3(0, 100, 0), V3(0, -5, -100), 2);
  f.run(20);
  const p = f.ship.position;
  T.ok(Number.isFinite(p.x + p.y + p.z) && Object.values(f.ship.tele).every((v) => typeof v !== "number" || Number.isFinite(v)), "stays finite");
});

test("cost", (T) => {
  const f = fly(NEWYORK, true).enter(V3(FIELD.pad.x, 60, FIELD.pad.z), V3(0, 0, 0), 0, 0);
  f.run(1);
  // Processor time, not the clock: other programs' share of the machine isn't hers.
  const t = process.cpuUsage();
  f.run(20);
  const us = process.cpuUsage(t).user / 1200;
  T.ok(us < 1500, `${us.toFixed(0)} µs a frame`);
  T.note(`${us.toFixed(0)} µs a frame near the ground (500 towers searched one by one)`);
});

console.log(`${failed ? failed + " FAILED" : "all passed"} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
