// Headless tests of the ship in air: node scripts/flight-test.mjs [filter] [--trace]
// Bundles src/earth/flight with the rolldown that ships inside vite, and flies it over an analytic Port Halden.
import { rolldown } from "rolldown";

const root = new URL("..", import.meta.url).pathname;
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
          ? `export { AirFlight } from "${root}src/earth/flight/index.ts";
             export * as air from "${root}src/earth/flight/air.ts";
             export { Ground } from "${root}src/earth/ground.ts";
             export * as layout from "${root}src/earth/layout.ts";
             export { Vector3, Quaternion } from "${root}node_modules/three/build/three.module.js";`
          : null,
    },
  ],
});
const { output } = await bundle.generate({ format: "esm" });
const { AirFlight, air, Ground, layout, Vector3, Quaternion } = await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
const { FIELD, EARTH, CITY, inland, graded, gradedHeight, mountain, riverDistance } = layout;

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
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 500; i++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * CITY.radius * 0.85, x = CITY.x + Math.cos(a) * d, z = CITY.z + Math.sin(a) * d;
    if (inland(x, z) < 40) continue;
    const y0 = cityHeight(x, z), h = d < CITY.core ? 60 + rnd() * 240 : 10 + rnd() * 30;
    towers.push({ x, z, hx: 14 + rnd() * 12, hz: 14 + rnd() * 12, angle: rnd(), y0: y0 - 2, y1: y0 + h });
  }
}
/** Boxes in 200 m cells, as a real city would keep them. */
const solids = (boxes) => ({
  cells: boxes.length > 9 ? boxes.reduce((m, b) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = (Math.round(b.x / 200) + i) * 1e4 + Math.round(b.z / 200) + j; m.set(k, [...(m.get(k) ?? []), b]); } return m; }, new Map()) : null,
  query(x, z, r, out) {
    let n = 0;
    const list = this.cells && r < 90 ? this.cells.get(Math.round(x / 200) * 1e4 + Math.round(z / 200)) ?? [] : boxes;
    for (const b of list) if (hyp(b.x - x, b.z - z) < r + hyp(b.hx, b.hz)) out[n++] = b;
    return n;
  },
});
const HALDEN = { h: field(cityHeight), s: solids(towers) };
const SEA = { h: field(() => -50), s: solids([]) };
const FLAT = { h: field(() => 14), s: solids([]) };
const feet = [V3(-3.96, -10.08, -27.6), V3(3.96, -10.08, -27.6), V3(-7.2, -10.08, 18.6), V3(7.2, -10.08, 18.6)];
const SOLE = 10.08;

class Keys {
  keys = new Set(); fresh = new Set(); stick = { x: 0, y: 0 }; look = { x: 0, y: 0 };
  down(...c) { return c.some((k) => this.keys.has(k)); }
  justPressed(c) { return this.fresh.has(c); }
  set(...c) { for (const k of c) if (!this.keys.has(k)) this.fresh.add(k); this.keys = new Set(c); }
}

/** A flight: the ship, its keys, and everything it reported. */
function fly(world = HALDEN, gear = false) {
  const log = { touch: [], crash: null, damage: 0, toasts: [], booms: 0 };
  const ship = new AirFlight(new Ground(world.h, world.s), world.s, feet.map((f) => f.clone()), {
    touchdown: (vs, kind) => log.touch.push({ vs, kind }),
    crash: (r) => (log.crash = r),
    damage: (p) => (log.damage += p),
    toast: (t) => log.toasts.push(t),
    boom: () => log.booms++,
  });
  ship.gearDown = gear;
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
    run(seconds, each) {
      const end = f.t + seconds;
      while (f.t < end - 1e-9) {
        ship.update(f.dt, keys);
        keys.fresh.clear();
        f.t += f.dt;
        if (each && each(ship.tele, ship, f) === true) return true;
      }
      return false;
    },
  };
  return f;
}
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
  f.run(120, (t) => { f.keys.set(...(t.flightPath > -84 ? ["ArrowDown", "KeyS"] : [])); return t.asl < 3500; });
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
  f.keys.set("ArrowUp", "KeyS");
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
  for (const [v, h] of [[200, 2000], [130, 1000]]) {
    const f = fly(SEA).enter(V3(0, h, 0), V3(0, 0, -v), 3);
    f.keys.stick.x = 0.9;
    f.run(6);
    let n = 0, V = 0, W = 0, bank = 0;
    const y = f.ship.position.y;
    let hd = Math.atan2(f.ship.velocity.x, -f.ship.velocity.z);
    f.run(6, (t, s) => {
      const k = Math.atan2(s.velocity.x, -s.velocity.z);
      let d = k - hd; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      hd = k; W += d / f.dt; V += t.airspeed; bank += t.bank; n++;
    });
    V /= n; W /= n; bank /= n;
    const R = V / W, theory = (V * V) / (G * Math.tan((bank * Math.PI) / 180));
    T.near(R / theory, 1, 0.08, "R / theory");
    T.near(f.ship.position.y, y, 40, "level turn");
    T.note(`${V.toFixed(0)} m/s bank ${bank.toFixed(0)}° R ${R.toFixed(0)} m`);
  }
});

test("g limits", (T) => {
  const f = fly(SEA).enter(V3(0, 5000, 0), V3(0, 0, -260), 2);
  let hi = 0, lo = 9;
  f.keys.set("ArrowUp"); f.run(3, (t) => { hi = Math.max(hi, t.g); });
  f.keys.set("ArrowDown"); f.run(3, (t) => { lo = Math.min(lo, t.g); });
  T.ok(hi > 4 && hi < 6.6, `pull ${hi.toFixed(1)}`);
  T.ok(lo < -1 && lo > -2.8, `push ${lo.toFixed(1)}`);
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

function entry(pitchDeg, speed, keysAt) {
  const from = V3(-8000, 30000, 75000), to = V3(FIELD.pad.x - from.x, 0, FIELD.pad.z - from.z).normalize();
  const v = to.clone().setY(Math.tan((pitchDeg * Math.PI) / 180)).normalize().multiplyScalar(speed);
  const f = fly(HALDEN).enter(from, v, 20);
  const r = { peakG: 0, peakT: 0, sub: null, level: null, rows: [], out: null };
  let next = 0;
  f.run(400, (t, s) => {
    keysAt?.(f, t);
    if (f.t > 1.5) r.peakG = Math.max(r.peakG, t.g);
    r.peakT = Math.max(r.peakT, t.skin);
    if (f.t >= next) { r.rows.push([f.t, t.asl / 1000, t.mach, t.airspeed, t.g, t.heat, t.skin, t.flightPath, t.aoa, t.airbrake, (s.position.z - 900) / 1000, t.assist]); next += 10; }
    if (!r.sub && t.mach < 1) r.sub = { t: f.t, h: t.asl, coast: s.position.z - 900 };
    if (s.position.y > 32000) { r.out = "space"; return true; }
    if (f.log.crash) { r.out = "crash"; return true; }
    if (!r.level && r.sub && t.assist === "Flight" && t.flightPath > -2) { r.level = { t: f.t, v: t.airspeed, coast: s.position.z - 900 }; r.out = "down"; return !keysAt; }
  });
  return { f, ...r };
}
const table = (rows) => rows.map((r) => `        ${r[0].toFixed(0).padStart(4)} s ${r[1].toFixed(1).padStart(5)} km  M ${r[2].toFixed(2)}  ${r[3].toFixed(0).padStart(4)} m/s  ${r[4].toFixed(1)} g  heat ${r[5].toFixed(2)}  ${r[6].toFixed(0).padStart(4)} K  γ ${r[7].toFixed(0).padStart(3)}°  α ${r[8].toFixed(0).padStart(2)}°  brake ${r[9].toFixed(1)}  coast ${r[10].toFixed(1)} km  ${r[11]}`).join("\n");

test("entry, hands off", (T) => {
  for (const speed of [1500, 1700, 1900]) {
    const e = entry(-4.3, speed);
    if (speed === 1700 || TRACE) console.log(table(e.rows));
    T.ok(e.peakG >= 2.4 && e.peakG <= 4.2, `${speed}: peak ${e.peakG.toFixed(1)} g`);
    T.ok(e.sub && e.sub.h > 7000 && e.sub.h < 13500 && e.sub.coast > 8000 && e.sub.coast < 25000, `${speed}: subsonic ${JSON.stringify(e.sub)}`);
    T.ok(e.level && e.level.t > 85 && e.level.t < 160, `${speed}: down ${JSON.stringify(e.level)}`);
    T.ok(e.f.log.damage === 0, `${speed}: damage ${e.f.log.damage}`);
    T.ok(e.peakT > 1300, `skin ${e.peakT.toFixed(0)}`);
    if (e.sub && e.level) T.note(`${speed}: ${e.peakG.toFixed(1)} g, ${e.peakT.toFixed(0)} K, M1 at ${(e.sub.h / 1000).toFixed(1)} km / ${(e.sub.coast / 1000).toFixed(0)} km out, level at ${e.level.t.toFixed(0)} s ${e.level.v.toFixed(0)} m/s`);
  }
});

test("entry, steep and shallow", (T) => {
  const steep = entry(-4.3, 1700, (f, t) => f.keys.set(...(t.flightPath > -55 && f.t < 14 ? ["ArrowDown"] : [])));
  if (TRACE) console.log(table(steep.rows));
  T.ok(steep.f.log.damage > 5, `steep overheats: ${steep.f.log.damage.toFixed(0)} pts, ${steep.peakT.toFixed(0)} K, ${steep.peakG.toFixed(1)} g`);
  const skip = entry(-4.3, 1700, (f, t) => f.keys.set(...(t.flightPath < 25 ? ["ArrowUp"] : [])));
  T.ok(skip.out === "space", `pull up skips out (${skip.out})`);
  // One short pull to −3°, then nothing for a while: the long way down.
  const glide = entry(-4.3, 1700, (f, t) => f.keys.set(...(f.t < 60 && t.flightPath < -3 ? ["ArrowUp"] : [])));
  T.note(`steep ${steep.f.log.damage.toFixed(0)} pts ${steep.peakT.toFixed(0)} K ${steep.peakG.toFixed(1)} g; skip ${skip.f.t.toFixed(0)} s; shallow M1 at ${glide.sub?.t.toFixed(0)} s`);
});

test("entry, steered by mouse", (T) => {
  // A real hand: swings left and right with the stick never quite level, and lets go in between.
  const e = entry(-4.3, 1700, (f) => {
    const s = Math.sin(f.t / 7) * Math.sin(f.t / 3.1);
    f.keys.stick.x = s * 0.7;
    f.keys.stick.y = 0.12 * Math.sin(f.t * 1.7);
    return false;
  });
  const s = e.f.ship;
  T.ok(!e.f.log.crash && e.f.log.damage === 0 && e.peakG < 5, `${e.f.log.crash} damage ${e.f.log.damage.toFixed(0)} peak ${e.peakG.toFixed(1)} g`);
  T.ok(e.sub && e.sub.t < 95 && s.position.y > 60, `subsonic ${JSON.stringify(e.sub)}, height at the end ${s.position.y.toFixed(0)}`);
  T.note(`peak ${e.peakG.toFixed(1)} g, M1 at ${(e.sub?.h / 1000).toFixed(1)} km, still flying after ${e.f.t.toFixed(0)} s at ${s.position.y.toFixed(0)} m`);
});

test("climb to space", (T) => {
  const f = fly(HALDEN).enter(V3(-3000, 300, 2000), V3(0, 0, 150), 3);
  f.keys.set("ShiftLeft", "KeyW", "ArrowUp");
  const up = f.run(200, (t, s) => { f.keys.set("ShiftLeft", "KeyW", ...(t.flightPath < 60 && f.t < 25 ? ["ArrowUp"] : [])); return s.position.y > 32000; });
  T.ok(up && f.ship.velocity.y > 100, `reached (${f.ship.position.y.toFixed(0)} m)`);
  T.ok(f.t < 130, `in ${f.t.toFixed(0)} s`);
  T.note(`${f.t.toFixed(0)} s, ${f.ship.velocity.length().toFixed(0)} m/s at the top`);
});

test("transition and hover", (T) => {
  const f = fly(FLAT, true).enter(V3(0, 300, 0), V3(0, 0, -160), 4);
  f.keys.set("KeyB");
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
  f.keys.stick.x = 1; f.run(5); f.keys.stick.x = 0; f.run(3);
  T.note(`5 s of stick turns ${f.ship.tele.heading.toFixed(0)}°`);
  T.ok(f.ship.tele.heading > 60 && f.ship.tele.heading < 130, "yaws right in the hover");
});

/** Straight down at `vs` onto whatever is under (x, z), jets off for the last instant. */
function drop(world, x, z, y, vs, gear = true, vx = 0) {
  const f = fly(world, gear);
  f.enter(V3(x, y, z), V3(vx, -vs, 0), 0, vx ? -Math.PI / 2 : 0);
  return f;
}
test("pad landing 1/2/3/5/8 m/s", (T) => {
  for (const vs of [1, 2, 3, 5, 8]) {
    const f = drop(HALDEN, FIELD.pad.x, FIELD.pad.z, FIELD.elevation + SOLE + 0.4 + 0.02 * vs, vs);
    f.keys.set("KeyC");
    f.run(0.5); f.keys.set();
    let peak = -99;
    f.run(8, (t, s) => { if (f.t > 1.2) peak = Math.max(peak, s.position.y); });
    const t = f.ship.tele, sunk = f.ship.position.y - FIELD.elevation - SOLE;
    if (vs === 8) T.ok(!!f.log.crash, "8 m/s crashes");
    else {
      T.ok(!f.log.crash, `${vs}: ${f.log.crash}`);
      T.ok(t.landed, `${vs}: landed`);
      T.ok(f.log.touch.length === 1 && Math.abs(f.log.touch[0].vs - vs) < 0.6, `${vs}: touchdown ${JSON.stringify(f.log.touch)}`);
      T.ok(vs < 4.5 ? f.log.damage === 0 : f.log.damage > 3 && f.log.damage < 40, `${vs}: damage ${f.log.damage.toFixed(1)}`);
      T.near(sunk, 0, 0.04, `${vs}: soles on the pad`);
      T.ok(peak - FIELD.elevation - SOLE < 1, `${vs}: bounce ${peak.toFixed(2)}`);
    }
    T.note(`${vs}: ${f.log.crash ? "crash" : f.log.damage.toFixed(0) + " pts"}`);
  }
});

test("land by hand, lift off", (T) => {
  const f = fly(HALDEN, true).enter(V3(FIELD.pad.x, 150, FIELD.pad.z), V3(0, 0, 0), 0, 0);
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
    const f = fly(HALDEN, true).enter(V3(runway.x0 - 900, FIELD.elevation + SOLE + 60, runway.z), V3(v, -v * 0.055, 0), 5);
    // Lever at the hover detent (90 m/s) or under; stick alone until the wheels are down.
    let speed = 0;
    const done = f.run(90, (t) => {
      if (f.log.touch.length && !speed) speed = t.airspeed;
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
  const f = fly(HALDEN, true).enter(V3(runway.x0 + 100, FIELD.elevation + SOLE, runway.z), V3(0, 0, 0), 0, -Math.PI / 2);
  f.run(2);
  f.keys.set("KeyW");
  const up = f.run(40, (t) => { f.keys.set("KeyW", ...(t.airspeed > 80 ? ["ArrowUp"] : [])); return t.agl > 15; });
  T.ok(up && !f.log.crash && f.ship.position.x < runway.x1, `takes off (x ${f.ship.position.x.toFixed(0)}, ${f.log.crash})`);
  T.note(`takeoff run ${(f.ship.position.x - runway.x0 - 100).toFixed(0)} m`);
});

test("runway, sloppy mouse", (T) => {
  // Lever wherever it was, nose pointed at the threshold, stick wandering: the flare still comes.
  const { runway } = FIELD;
  const f = fly(HALDEN, true).enter(V3(runway.x0 - 1500, FIELD.elevation + SOLE + 95, runway.z), V3(100, -5.5, 0), 4);
  const done = f.run(90, (t) => { f.keys.stick.y = 0.1 * Math.sin(f.t); f.keys.stick.x = 0.06 * Math.sin(f.t * 0.7); return t.landed; });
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
  skim.keys.set("KeyC", "KeyS"); skim.run(3); skim.keys.set("KeyS"); skim.run(40);
  T.ok(!skim.log.crash && skim.ship.tele.airspeed < 4, `skims to a stop (${skim.log.crash}, ${skim.ship.tele.airspeed.toFixed(0)} m/s, damage ${skim.log.damage.toFixed(0)})`);
  const hard = fly(SEA).enter(V3(0, 60, 0), V3(0, -40, -150), 0);
  hard.keys.set("ArrowDown"); hard.run(4);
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
  const graze = fly(side).enter(V3(-66, 100, 0), V3(0, 0, -70), 3);
  const head = fly(wall).enter(V3(0, 100, 0), V3(0, 0, -120), 3);
  const slow = fly(wall).enter(V3(0, 100, -200), V3(0, 0, -8), 0);
  slow.keys.set("KeyW");
  head.run(6); graze.run(8); slow.run(8);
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
    "bay, 1 km": [V3(3000, 1000, 6000), V3(0, 0, -180)],
    "over the city": [V3(500, 450, -900), V3(60, 0, 60)],
    "behind the range": [V3(-6000, 2900, -11000), V3(0, 0, -150)],
    "9 km up, close": [V3(-3000, 9000, 3000), V3(-100, 0, -200)],
    "supersonic, 20 km": [V3(-8000, 20000, 45000), V3(0, -150, -900)],
    "hover at sea": [V3(-20000, 60, 15000), V3(0, 0, 0)],
    "past the field, low": [V3(-9000, 200, -900), V3(-140, 0, 0)],
  };
  for (const [name, [p, v]] of Object.entries(starts)) {
    const f = fly(HALDEN).enter(p, v, 3, v.lengthSq() ? null : 0.5);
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
  // Diving at the sea and let go: she levels. Gear down over a runway: she flares.
  const f = fly(HALDEN).enter(V3(0, 1500, 9000), V3(0, -90, -180), 2);
  let low = 1e9;
  f.run(25, (t) => { low = Math.min(low, t.agl); });
  T.ok(low > 30 && !f.log.crash, `levels at ${low.toFixed(0)} m`);
  T.note(`lowest ${low.toFixed(0)} m`);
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
    f.run(4, () => f.keys.set("ArrowRight"));
    f.run(1, () => f.keys.set("ArrowUp"));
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
    f.keys.set("ArrowDown");
    let hi = 0;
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
  const f = fly(HALDEN, true).enter(V3(FIELD.pad.x, 60, FIELD.pad.z), V3(0, 0, 0), 0, 0);
  f.run(1);
  const t = performance.now();
  f.run(20);
  const us = ((performance.now() - t) / 1200) * 1000;
  T.ok(us < 1500, `${us.toFixed(0)} µs a frame`);
  T.note(`${us.toFixed(0)} µs a frame near the ground (500 towers searched one by one)`);
});

console.log(`${failed ? failed + " FAILED" : "all passed"} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
