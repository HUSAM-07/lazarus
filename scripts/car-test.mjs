// Headless tests of the car: node scripts/car-test.mjs [filter] [--trace]
// Bundles src/earth/car's physics with the rolldown that ships inside vite, and drives it on plain test ground.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const root = fileURLToPath(new URL("..", import.meta.url)), ENTRY = "\0car-entry";
const source = (file) => JSON.stringify(join(root, file));
const bundle = await rolldown({
  input: ENTRY,
  logLevel: "silent",
  plugins: [{
    name: "entry",
    resolveId: (id) => (id === ENTRY ? id : null),
    load: (id) => id === ENTRY ? `export { CarBody, STEP } from ${source("src/earth/car/physics.ts")};
      export { CLOSE } from ${source("src/earth/street/closeup.ts")};
      export { Shape } from ${source("src/earth/street/mesh.ts")};
      export { Skin } from ${source("src/earth/street/coach.ts")};
      export { Scatter } from ${source("src/earth/street/scatter.ts")};
      export { Traffic } from ${source("src/earth/street/traffic.ts")};
      export { boxFraction, crashDamage } from ${source("src/earth/car/damage.ts")};
      export { SPEC, SEAT } from ${source("src/earth/car/spec.ts")};
      export { Roads, TIMES_SQUARE } from ${source("src/earth/car/roads.ts")};
      export { roomFor } from ${source("src/earth/car/room.ts")};
      export { Ground } from ${source("src/earth/ground.ts")};
      export * as layout from ${source("src/earth/layout.ts")};
      export { Vector3, Quaternion } from ${source("node_modules/three/build/three.module.js")};` : null,
  }],
});
const { output } = await bundle.generate({ format: "esm" });
const { CarBody, Traffic, Scatter, CLOSE, Shape, Skin, boxFraction, crashDamage, SPEC, SEAT, Roads, TIMES_SQUARE, roomFor, Ground, layout, Vector3 } = await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
const { BRIDGES, bridgeDeck, HIGHWAY, GATE_ROAD, CAR_BAY, fromGrid } = layout;

const args = process.argv.slice(2), TRACE = args.includes("--trace"), only = args.find((a) => !a.startsWith("--"));
const KMH = 3.6, hyp = Math.hypot;

// ---------------------------------------------------------------- test ground
/** heightAt, boxes, decks and kerbs as given; dry unless the ground is below 0. Far from any river. */
function world({ h = () => 10, boxes = [], deck = null, raise = () => 0, grip = () => 1, traffic = null } = {}) {
  const field = {
    heightAt: h,
    normalAt(x, z, out) {
      const e = 1;
      return out.set(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize();
    },
  };
  const solids = {
    query(x, z, r, out) {
      let n = 0;
      for (const b of boxes) if (hyp(b.x - x, b.z - z) < r + hyp(b.hx, b.hz)) out[n++] = b;
      return n;
    },
    ...(deck ? { deckAt: deck } : {}),
  };
  return { field, solids, surface: { raise, grip }, traffic };
}
/** A drive: `keys(t, car)` returns the controls. Starts at (X0, Z0) facing north (−z). */
const X0 = 20000, Z0 = 0;
function drive(w, seconds, keys, { fps = 60, x = X0, z = Z0, y = 11, dx = 0, dz = -1, each } = {}) {
  const log = { bumps: [], kerbs: 0, splash: 0 };
  const car = new CarBody(new Ground(w.field, w.solids), w.solids, w.surface, { bump: (v) => log.bumps.push(v), kerb: () => log.kerbs++, splash: () => log.splash++ }, w.traffic);
  car.place(x, z, y, dx, dz);
  car.log = log;
  const dt = 1 / fps;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const t = i * dt;
    Object.assign(car.controls, { steer: 0, go: 0, back: 0, handbrake: false }, keys(t, car));
    car.update(dt);
    if (TRACE && i % Math.round(fps / 2) === 0) console.log(`   ${t.toFixed(1)}s v ${(car.forward * KMH).toFixed(0)} g${car.gear} ${car.rpm.toFixed(0)}rpm y ${car.position.y.toFixed(2)} gx ${car.gx.toFixed(2)} gy ${car.gy.toFixed(2)} st ${car.steer.toFixed(2)} sl ${car.slide.toFixed(2)} x ${(car.position.x - x).toFixed(1)} z ${(car.position.z - z).toFixed(1)}`);
    if (each && each(t + dt, car) === true) break;
  }
  return car;
}
const upOf = (car) => new Vector3(0, 1, 0).applyQuaternion(car.quaternion).y;

let failed = 0;
function test(name, fn) {
  if (only && !name.includes(only)) return;
  const t = performance.now(), notes = [];
  let ok = true;
  const check = (label, v, lo, hi) => {
    const good = v >= lo && v <= hi;
    ok &&= good;
    notes.push(`${good ? "" : "!! "}${label} ${typeof v === "number" ? +v.toFixed(3) : v}${good ? "" : ` (want ${lo}..${hi})`}`);
  };
  try {
    fn(check);
  } catch (e) {
    ok = false;
    notes.push(String(e.stack ?? e));
  }
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${notes.join(" · ")}  [${(performance.now() - t).toFixed(0)} ms]`);
}

// ---------------------------------------------------------------- the tests
const flat = world();
test("traffic cabin seats", (check) => {
  const expected = [4, 4, 2, 2, 10];
  for (const [model, pieces] of CLOSE.entries()) {
    const shell = new Shape(), seats = new Map();
    for (const add of pieces) add(shell);
    for (let i = 0; i < shell.size; i++) {
      if (shell.kind[i] !== Skin.Face || shell.uv[2 * i] < 0) continue;
      const seat = Math.floor(shell.uv[2 * i + 1] / 2);
      seats.set(seat, shell.pos[3 * i + 2]);
    }
    check(`model ${model} faces`, seats.size, expected[model], expected[model]);
    check(`model ${model} driver on left`, +(seats.get(0) < 0), 1, 1);
    if (model < 2) check("fare on curb side", +(seats.get(2) > 0), 1, 1);
    if (model === 4) check("exit door clear", +!seats.has(6), 1, 1);
  }
});
test("stands still", (check) => {
  const car = drive(flat, 4, () => ({}));
  check("moved (mm)", hyp(car.position.x - X0, car.position.z - Z0) * 1000, 0, 2);
  check("ride height off (mm)", Math.abs(car.position.y - 10) * 1000, 0, 4);
});
test("holds on a 15 % hill", (check) => {
  const car = drive(world({ h: (x, z) => 200 - z * 0.15 }), 6, () => ({}), { y: 201 });
  check("crept (mm)", hyp(car.position.x - X0, car.position.z - Z0) * 1000, 0, 40);
});
test("0-100 km/h", (check) => {
  let t60 = 0, t100 = 0, t200 = 0;
  const car = drive(flat, 25, () => ({ go: 1 }), { each: (t, c) => { const v = c.forward * KMH; if (!t60 && v > 60) t60 = t; if (!t100 && v > 100) t100 = t; if (!t200 && v > 200) t200 = t; } });
  check("0-60 (s)", t60, 1.5, 2.4);
  check("0-100 (s)", t100, 3.5, 4.1);
  check("0-200 (s)", t200, 9, 14);
  check("top (km/h)", car.forward * KMH, 244, 252);
  check("drift off line (m)", Math.abs(car.position.x - X0), 0, 0.5);
});
test("braking from 100 km/h", (check) => {
  let z0 = null, t0 = 0, stop = 0;
  const car = drive(flat, 14, (t, c) => (z0 === null && c.forward * KMH < 100 ? { go: 1 } : ((z0 ??= c.position.z), (t0 ||= t), { back: stop ? 0 : 1 })), { each: (t, c) => { if (z0 !== null && !stop && c.forward < 0.3) return (stop = t), true; } });
  check("distance (m)", z0 - car.position.z, 31, 39);
  check("seconds", stop - t0, 2.2, 3.2);
  check("yaw (rad)", Math.abs(car.quaternion.y), 0, 0.02);
});
test("cornering", (check) => {
  // Full lock held at a steady 80 km/h.
  let g = 0, n = 0, slip = 0;
  const car = drive(flat, 12, (t, c) => ({ go: c.forward * KMH < 80 ? 0.8 : 0, steer: t > 5 ? 1 : 0 }), { each: (t, c) => { if (t > 8) (g += Math.abs(c.gy)), n++, (slip = Math.max(slip, Math.abs(Math.atan2(c.sideways, c.forward)))); } });
  check("lateral g", g / n, 0.92, 1.2);
  check("body slip (deg)", (slip * 180) / Math.PI, 0, 9);
  check("upright", upOf(car), 0.98, 1);
  // To the right means right.
  check("turned right", car.spin.y, -3, -0.2);
});
test("lane change at 160 km/h", (check) => {
  let worst = 0;
  const car = drive(flat, 22, (t, c) => ({ go: c.forward * KMH < 160 ? 1 : 0, steer: t < 10 ? 0 : t < 10.45 ? 1 : t < 11.2 ? -1 : t < 11.5 ? 1 : 0 }), { each: (t, c) => { if (t > 10) worst = Math.max(worst, Math.abs(Math.atan2(c.sideways, c.forward))); } });
  check("worst slip (deg)", (worst * 180) / Math.PI, 0, 9);
  check("still at speed (km/h)", car.forward * KMH, 120, 175);
});
test("handbrake slide", (check) => {
  let worst = 0;
  const car = drive(flat, 12, (t, c) => ({ go: t < 4 ? 0.7 : t > 5 && t < 7 ? 0.8 : 0, steer: t > 4 && t < 5.2 ? 1 : 0, handbrake: t > 4.15 && t < 4.9 }), { each: (t, c) => { if (t > 4) worst = Math.max(worst, Math.abs(Math.atan2(c.sideways, Math.abs(c.forward)))); } });
  check("tail out (deg)", (worst * 180) / Math.PI, 18, 80);
  check("caught again (deg)", Math.abs(Math.atan2(car.sideways, Math.max(1, car.forward)) * 180) / Math.PI, 0, 4);
});
test("reverse", (check) => {
  const car = drive(flat, 5, () => ({ back: 1 }));
  check("km/h", car.forward * KMH, -42, -25);
  check("gear", car.gear, -1, -1);
});
test("kerb at 40 km/h", (check) => {
  // The road ends in a 12 cm step 40 m on.
  const w = world({ raise: (x, z) => (z < -40 ? 0.17 : 0.05) });
  let kick = 0, top = 0;
  const car = drive(w, 9, (t, c) => ({ go: c.forward * KMH < 40 ? 0.6 : 0 }), { each: (t, c) => { if (c.position.z < -30 && c.position.z > -60) (kick = Math.max(kick, Math.abs(c.velocity.y))), (top = Math.max(top, c.position.y)); } });
  check("felt (events)", car.log.kerbs, 2, 12);
  check("vertical kick (m/s)", kick, 0.15, 1.6);
  check("height gained (m)", car.position.y - 10, 0.15, 0.19);
  check("peak (m)", top - 10, 0.15, 0.3);
  check("still rolling (km/h)", car.forward * KMH, 15, 45);
});
test("wall head-on at 200 km/h", (check) => {
  const wall = { x: X0, z: -900, hx: 60, hz: 0.1, angle: 0, y0: 5, y1: 40 };
  let far = 0;
  const car = drive(world({ boxes: [wall] }), 24, () => ({ go: 1 }), { fps: 20, each: (t, c) => { far = Math.min(far, c.position.z); } });
  check("nose never past it (m)", -900 - (far + SPEC.nose), -3, 0.02);
  check("wrecked", car.damage, 1, 1);
  check("crumpled nose", car.dents[0], 0.95, 1);
  check("drive disabled", car.rpm, 0, 0);
  check("met at (km/h)", Math.max(...car.log.bumps) * KMH, 180, 252);
  check("upright", upOf(car), 0.95, 1);
  car.place(X0, Z0, 11, 0, -1);
  check("repaired", car.damage + car.dents[0], 0, 0);
  car.controls.go = 1;
  for (let i = 0; i < 60; i++) car.update(1 / 60);
  check("driving again (m/s)", car.forward, 2, 20);
});
test("scraping along a wall", (check) => {
  // Into it at a shallow angle, and hold the wheel into it.
  const wall = { x: X0 + 8, z: -300, hx: 0.5, hz: 300, angle: 0, y0: 5, y1: 40 };
  let into = -99;
  const car = drive(world({ boxes: [wall] }), 8, (t, c) => ({ go: 0.6, steer: t > 2 && t < 2.35 ? 0.6 : 0 }), { each: (t, c) => { into = Math.max(into, c.position.x - (X0 + 7.5)); } });
  check("went through (m)", into, -9, -0.5);
  check("keeps moving (km/h)", car.velocity.length() * KMH, 20, 200);
  const from = car.position.x;
  for (let i = 0; i < 240; i++) (Object.assign(car.controls, { go: 0.5, steer: -1 }), car.update(1 / 60));
  check("comes free (m)", from - car.position.x, 2, 400);
});
test("a wall at an angle, all angles", (check) => {
  let worst = Infinity, stuck = Infinity, survivors = 0;
  for (let a = 0; a < 3.14; a += 0.2) {
    const box = { x: X0, z: -120, hx: 9, hz: 4, angle: a, y0: 5, y1: 30 };
    const car = drive(world({ boxes: [box] }), 14, (_t, c) => ({ go: c.forward < 12 ? 0.65 : 0 }), { fps: 30, each: (t, c) => {
      const co = Math.cos(a), s = Math.sin(a), dx = c.position.x - box.x, dz = c.position.z - box.z;
      worst = Math.min(worst, Math.max(Math.abs(dx * co - dz * s) - box.hx, Math.abs(dx * s + dz * co) - box.hz));
    } });
    if (car.damage >= 1) continue; // The dedicated head-on test checks recovery for wrecks.
    survivors++;
    const p = car.position.clone();
    for (let i = 0; i < 240; i++) (Object.assign(car.controls, { go: 0, back: 1, steer: 0.4 }), car.update(1 / 60));
    stuck = Math.min(stuck, p.distanceTo(car.position));
  }
  check("closest the middle came (m)", worst, 0.6, 100);
  check("survivable angles", survivors, 1, 16);
  check("backs away (m)", stuck, 1.5, 400);
});
test("vehicle damage and finite projectile traces", (check) => {
  check("parking nudge", crashDamage(2), 0, 0);
  check("moderate impact", crashDamage(14), 0.2, 0.4);
  check("finite ray misses", Number.isFinite(boxFraction(0, 0, 3, 0, 0, -1, 1, 1, 1)) ? 1 : 0, 0, 0);
  check("starting inside", boxFraction(0, 0, 0, 0, 0, -1, 1, 1, 1), 0, 0);
  const fleet = new Traffic({ count: 0, lanes: 0, node: [], crossings: 0 }, {}, 0, 3);
  fleet.count = 3;
  fleet.x.set([22, 16, 16]);
  fleet.y.set([0, 0, 12]);
  fleet.yaw.fill(Math.PI / 2);
  const from = { x: 0, y: 1, z: 0 }, to = { x: 40, y: 1, z: 0 };
  const hit = fleet.traceShot(from, to);
  check("nearest vehicle on this level", hit?.id ?? -1, 1, 1);
  check("rotated fender contact", hit.t * 40, 15.07, 15.09);
  fleet.v[1] = 10;
  fleet.now = 0.35;
  const ahead = fleet.traceShot({ x: 0, y: 1, z: -5 }, { x: 40, y: 1, z: -5 });
  check("matches extrapolated drawing", ahead?.id ?? -1, 1, 1);
  fleet.hit(1, 5, 14);
  check("traffic collision damage", fleet.damage[1], 0.2, 0.4);
  check("wreck transition", +fleet.damageBy(1, 0.8), 1, 1);
  check("repeat strikes on wreck", +fleet.damageBy(1, 0.8), 0, 0);
  check("disabled traffic", fleet.damage[1], 1, 1);
  check("stationary", fleet.v[1], 0, 0);
  check("both hazard lamps", fleet.lamps[1], 6, 6);
  fleet.resetDamage();
  check("visit reset", fleet.damage[1] + fleet.lamps[1], 0, 0);
});
if (!only || "parked car damage".includes(only)) {
  let drawn = -1;
  const scatter = new Scatter([
    { name: "post", levels: [], solid: [0.1, 0.1, 2] },
    { name: "parked", parked: true, levels: [], range: 100, solid: [2.4, 0.93, 1.5], draw: (a, o) => { drawn = a[o + 7]; } },
  ], null, 1);
  scatter.add(0, 180, 1, 24, 0);
  scatter.add(1, 9, 1, 13, 0, 0.2, 2);
  await scatter.build(async () => {});
  test("parked car damage", (check) => {
    const boxes = [], cam = { x: 2, y: 2, z: 13 };
    const draw = () => scatter.gather(cam, 1, 0, 0, -1, 1);
    scatter.query(9, 13, 5, boxes);
    const box = boxes[0];
    check("van uses full height", box.y1, 3.55, 3.55);
    check("parked instance is hittable", box.parkedCar, 0, 0);
    draw();
    check("intact on first draw", drawn, 0, 0);
    check("damaged once", +scatter.damageParked(box.parkedCar, 0.38), 0, 0);
    check("refreshes while stationary", +scatter.due(cam, 1, 0, 0, 1, 2), 1, 1);
    draw();
    check("damage reaches fleet", drawn, 0.379, 0.381);
    check("wreck transition", +scatter.damageParked(box.parkedCar, 0.7), 1, 1);
    check("repeat strike", +scatter.damageParked(box.parkedCar, 0.7), 0, 0);
    scatter.resetDamage();
    draw();
    check("reset clears wreck", drawn, 0, 0);
    scatter.query(180, 24, 2, boxes);
    check("street pole cannot be a car", +(boxes[0].parkedCar !== undefined), 0, 0);
  });
}
test("a taxi from behind", (check) => {
  const cab = { id: 7, x: X0, z: 40, y: 10, angle: Math.PI / 2, hx: 2.4, hz: 0.95, height: 1.5, speed: 12 };
  const w = world({ traffic: { near: (x, z, r, out) => ((out[0] = cab), hyp(cab.x - x, cab.z - z) < r + 3 ? 1 : 0) } });
  const car = drive(w, 4, (t) => ((cab.z -= cab.speed / 60), t > 3.4 ? (cab.speed = 0) : 0, {}));
  check("bumps", car.log.bumps.length, 1, 40);
  check("shoved (m)", Z0 - car.position.z, 0.5, 40);
});
test("bridge ramp and back", (check) => {
  const b = BRIDGES[0], len = hyp(b.b.x - b.a.x, b.b.z - b.a.z), dx = (b.a.x - b.b.x) / len, dz = (b.a.z - b.b.z) / len;
  const at = (x, z) => ((x - b.a.x) * (b.b.x - b.a.x) + (z - b.a.z) * (b.b.z - b.a.z)) / (len * len);
  const deck = (x, z, y) => {
    const t = at(x, z), px = b.a.x + (b.b.x - b.a.x) * t, pz = b.a.z + (b.b.z - b.a.z) * t;
    if (t < 0 || t > 1 || hyp(x - px, z - pz) > b.half) return -Infinity;
    const h = bridgeDeck(b, t, 6, 6);
    return h <= y ? h : -Infinity;
  };
  let top = 0, air = 0, n = 0, bad = 0;
  const car = drive(world({ h: () => 6, deck }), 60, (t, c) => ({ go: c.forward * KMH < 100 ? 0.7 : 0 }), {
    x: b.b.x - dx * 40, z: b.b.z - dz * 40, y: 7, dx, dz,
    each: (t, c) => { const u = at(c.position.x, c.position.z); top = Math.max(top, c.position.y); if (u > 0 && u < 1) (n++, (air += c.grounded === 0), (bad = Math.max(bad, bridgeDeck(b, u, 6, 6) - c.position.y))); return u < -0.03; },
  });
  check("crest (m)", top, 24, 25.7);
  check("sunk into the deck (m)", bad, -1, 0.12);
  check("in the air (%)", (air / n) * 100, 0, 2);
  check("over it", at(car.position.x, car.position.z), -0.2, 0);
});
test("under a viaduct", (check) => {
  // The deck is 7.5 m up; a car on the street below stays below, a car on it stays on it.
  const w = world({ deck: (x, z, y) => (Math.abs(z + 60) < 11 && 17.5 <= y ? 17.5 : -Infinity) });
  const below = drive(w, 8, () => ({ go: 0.5 }));
  check("below: height (m)", below.position.y, 9.95, 10.05);
  const above = drive(w, 1, () => ({}), { z: -60, y: 18, dx: 1, dz: 0 });
  check("above: height (m)", above.position.y, 17.45, 17.55);
});
test("into the water", (check) => {
  const car = drive(world({ h: (x, z) => (z < -60 ? -12 : 2) }), 14, () => ({ go: 0.8 }), { y: 3 });
  check("stopped (km/h)", car.velocity.length() * KMH, 0, 4);
  check("splash", car.log.splash, 1, 6);
  check("drowned", +car.drowned, 1, 1);
});
test("on its roof", (check) => {
  const car = drive(flat, 0.1, () => ({}));
  car.q.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
  car.c.y += 1;
  for (let i = 0; i < 300; i++) car.update(1 / 60);
  check("lies still (m/s)", car.velocity.length(), 0, 0.3);
  check("tipped", +car.tipped, 1, 1);
  check("above ground (m)", car.c.y - 10, 0.3, 1.3);
});
test("the same at 20, 60 and 144 fps", (check) => {
  const run = (fps) => drive(world({ raise: (x, z) => (Math.sin(z / 30) > 0.8 ? 0.12 : 0), h: (x, z) => 10 + Math.sin(z / 90) * 2 }), 12, (t) => ({ go: t < 5 ? 1 : t < 7 ? 0.3 : 0.7, back: t > 9 && t < 10 ? 1 : 0, steer: t > 3 && t < 4 ? 0.7 : t > 6 && t < 7 ? -1 : 0 }), { fps, y: 13 });
  const a = run(60), b = run(20), c = run(144);
  const path = hyp(a.position.x - X0, a.position.z - Z0);
  console.log("     60 fps ended", (a.position.x - X0).toFixed(1), a.position.z.toFixed(1), "20:", (b.position.x - X0).toFixed(1), b.position.z.toFixed(1), "144:", (c.position.x - X0).toFixed(1), c.position.z.toFixed(1));
  check("20 vs 60 (% of the way)", (a.position.distanceTo(b.position) / path) * 100, 0, 1.5);
  check("144 vs 60 (%)", (a.position.distanceTo(c.position) / path) * 100, 0, 1.5);
});
test("route to Times Square", (check) => {
  const roads = new Roads(null), out = [];
  const left = roads.route(CAR_BAY.x - 10, CAR_BAY.z, -1, 0, true, out);
  console.log("     without a plan the way ends at the bridge:", left.toFixed(0), "m,", out.length / 2, "points; Times Square at", TIMES_SQUARE.x.toFixed(0), TIMES_SQUARE.z.toFixed(0));
  check("found", +(left > 5000), 1, 1);
  const p = fromGrid(3400, -320), v = { x: layout.GRID.sin, z: -layout.GRID.cos };
  const names = [roads.street(p.x, p.z, v.x, v.z, false), roads.street(p.x, p.z, v.z, -v.x, false), roads.street(HIGHWAY[3].x, HIGHWAY[3].z, 1, 0, true), roads.street(HIGHWAY[3].x, HIGHWAY[3].z, 1, 0, false), roads.street(GATE_ROAD[1].x, GATE_ROAD[1].z, 1, 0, false)];
  console.log("     names:", names.join(" | "));
  check("names", new Set(names).size, 5, 5);
});
test("recovery points the way", (check) => {
  // Every 7 m from the hangar to the bridge, facing eight ways: the way back on is the way to Times Square, beside the line.
  const roads = new Roads(null), line = [];
  const total = roads.route(CAR_BAY.x - 10, CAR_BAY.z, -1, 0, true, line, 4000);
  let worst = 1, off = 0, tried = 0, further = 0;
  for (let k = 2; k + 3 < line.length; k += 2) {
    const ex = line[k + 2] - line[k], ez = line[k + 3] - line[k + 1], l = Math.hypot(ex, ez);
    // The last 12 m are the place itself: any heading will do.
    for (let d = 0.5; d < l - (k + 5 > line.length ? 12 : 0); d += 7) for (let a = 0; a < 8; a++) {
      const x = line[k] + (ex * d) / l, z = line[k + 1] + (ez * d) / l, at = roads.lane(x, z, Math.cos(a * 0.785), Math.sin(a * 0.785), true);
      if (!at) { off = 99; continue; }
      tried++;
      worst = Math.min(worst, (at.dx * ex + at.dz * ez) / l);
      off = Math.max(off, Math.hypot(at.x - x, at.z - z));
      const go = roads.route(at.x + at.dx * 3, at.z + at.dz * 3, at.dx, at.dz, true, []), was = roads.route(at.x, at.z, at.dx, at.dz, true, []);
      if (go > was + 0.01) further++;
    }
  }
  console.log("     tried", tried, "over", total.toFixed(0), "m");
  check("tried", tried, 3000, 1e6);
  check("along the way (cos)", worst, 0.9, 1);
  check("from the line (m)", off, 0, 6);
  check("sent the wrong way", further, 0, 0);
});
test("room for a car", (check) => {
  // 4,000 boxes thrown about a car, against counting points: where one says "free" and the car's own outline is in the box, it lied.
  let seed = 7, lied = 0, shy = 0, free = 0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), L = SPEC.length / 2, W = SPEC.width / 2;
  for (let i = 0; i < 4000; i++) {
    const h = rnd() * 6.283, dx = Math.cos(h), dz = Math.sin(h), b = { x: X0 + rnd() * 10 - 5, z: rnd() * 10 - 5, hx: 0.1 + rnd() * 3, hz: 0.1 + rnd(), angle: rnd() * 6.283, y0: 9, y1: 12 }, c = Math.cos(b.angle), s = Math.sin(b.angle);
    const inside = (grow) => {
      for (let u = -1; u <= 1.001; u += 0.05) for (let v = -1; v <= 1.001; v += 0.1) {
        const x = X0 + dx * u * (L + grow) - dz * v * (W + grow) - b.x, z = dz * u * (L + grow) + dx * v * (W + grow) - b.z;
        if (Math.abs(x * c - z * s) < b.hx && Math.abs(x * s + z * c) < b.hz) return true;
      }
      return false;
    };
    const ok = roomFor(X0, 0, 10, dx, dz, world({ boxes: [b] }).solids, null);
    if (ok) free++;
    if (ok && inside(0)) lied++;
    if (!ok && !inside(0.45)) shy++;
  }
  const kerb = { x: X0, z: 0, hx: 9, hz: 9, angle: 0, y0: 9, y1: 10.17 }, roof = { ...kerb, y0: 13, y1: 20 }, taxi = { near: (_x, _z, _r, out) => ((out[0] = { id: 1, x: X0, y: 10, z: -2, angle: 0.4, hx: 2.4, hz: 0.95, height: 1.5, speed: 0 }), 1) };
  check("free", free, 800, 3600);
  check("said free, was not", lied, 0, 0);
  check("said full, was free (%)", (shy / 4000) * 100, 0, 1.5);
  check("kerbs and roofs", +roomFor(X0, 0, 10, 1, 0, world({ boxes: [kerb, roof] }).solids, null), 1, 1);
  check("in a taxi", +roomFor(X0, 0, 10, 1, 0, world().solids, taxi), 0, 0);
});
test("cost", (check) => {
  const car = drive(flat, 1, () => ({ go: 1 })), t = performance.now();
  for (let i = 0; i < 3000; i++) (car.controls.go = 1), (car.controls.steer = Math.sin(i / 40)), car.update(1 / 60);
  check("ms a frame", (performance.now() - t) / 3000, 0, 0.12);
});
// The hands on the wheel, skin against rim, in the pose the game puts him in.
{
  const HANDS = "\0hands", made = await rolldown({ input: HANDS, logLevel: "silent", transform: { define: { "import.meta.env.BASE_URL": '""' } }, plugins: [{ name: "entry", resolveId: (id) => (id === HANDS ? id : null), load: (id) => id === HANDS ? `export { Mover } from ${source("src/person/gait.ts")};
    export { BodySkeleton, createBones } from ${source("src/person/skeleton.ts")};
    export { PersonAsset } from ${source("src/person/asset.ts")};
    export { BONES, DIMS } from ${source("src/person/rig.ts")};
    export { helmRim } from ${source("src/earth/car/build.ts")};
    export { HandsAsset } from ${source("src/station/hands/asset.ts")};
    export { Group, Matrix4, Vector3 as V } from ${source("node_modules/three/build/three.module.js")};` : null }] });
  const H = await import("data:text/javascript;base64," + Buffer.from((await made.generate({ format: "esm" })).output[0].code).toString("base64"));
  globalThis.fetch = async (url) => new Response(readFileSync(`${root}public/${url}`));
  const asset = await H.PersonAsset.load(), pos = asset.points("skin.pos"), bi = asset.bytes("skin.bi"), bw = asset.bytes("skin.bw"), names = H.BONES.map((b) => b[0]);
  test("hands on the wheel", (check) => {
    const body = new H.Group(), bones = H.createBones(body), skel = new H.BodySkeleton(bones), mover = new H.Mover(body, bones), { wheel: w, hip } = SEAT, v = new H.V();
    Object.assign(mover.wheel, { x: w.x - hip.x, y: w.y - hip.y, z: w.z - hip.z, rake: w.tilt, radius: w.radius });
    let deep = 0, loose = 0, side = 0;
    for (const deg of [-109, -90, -45, 0, 45, 90, 109]) {
      const steer = deg / 57.2958, near = {};
      for (let k = 0; k < 40; k++) mover.update({ mode: "drive", speed: 0, phase: NaN, turn: 0, steer, look: { yaw: 0, pitch: 0 } }, 1 / 30);
      skel.update();
      const M = skel.boneMatrices, inv = new H.Matrix4().makeTranslation(mover.wheel.x, H.DIMS.pelvis - 0.03 + mover.wheel.y, mover.wheel.z).multiply(new H.Matrix4().makeRotationX(-w.tilt)).multiply(new H.Matrix4().makeRotationZ(-steer)).invert();
      for (let i = 0; i < pos.length / 3; i++) {
        const [x, y, z] = pos.subarray(i * 3, i * 3 + 3), p = [0, 0, 0];
        let top = 0, sum = 0;
        for (let e = 0; e < 4; e++) {
          const g = bw[i * 4 + e], o = bi[i * 4 + e] * 16;
          if (g > bw[i * 4 + top]) top = e;
          sum += g;
          for (let k = 0; k < 3; k++) p[k] += g * (M[o + k] * x + M[o + 4 + k] * y + M[o + 8 + k] * z + M[o + 12 + k]);
        }
        const n = names[bi[i * 4 + top]];
        if (!/^(thb|idx|mid|rng|lit|wrist)/.test(n)) continue;
        v.set(p[0] / sum, p[1] / sum, p[2] / sum).applyMatrix4(inv);
        near[n] = Math.min(near[n] ?? 9, H.helmRim(v.x, v.y, v.z));
      }
      for (const n in near) (deep = Math.max(deep, -near[n])), /3[LR]$/.test(n) && (loose = Math.max(loose, near[n]));
      for (const c of ["L", "R"]) { const q = bones[`wrist${c}`].quaternion, l = hyp(q.y, q.w); side = Math.max(side, 2 * Math.acos(Math.min(1, l)) * 57.3); }
    }
    check("deepest skin in the rim (mm)", deep * 1000, 0, 3.6);
    check("fingertip furthest off it (mm)", loose * 1000, 0, 4);
    check("wrist bent (deg)", side, 0, 60);
  });
  // The ones he sees himself (car/hands.ts): sculpted for the station, on the same bones, so they must fit the same grip.
  const own = await H.HandsAsset.load().catch(() => null);
  if (!own) console.log("     no public/hands.bin: he keeps his plain hands");
  else test("the sculpted hands on the wheel", (check) => {
    const body = new H.Group(), bones = H.createBones(body), mover = new H.Mover(body, bones), { wheel: w, hip } = SEAT, h = own.head, unit = 1 - Math.cos(h.ref / 2), fingers = ["thb", "idx", "mid", "rng", "lit"], c = ["c1", "c2"].map((k) => own.entry("skin", k).scale ?? 0);
    Object.assign(mover.wheel, { x: w.x - hip.x, y: w.y - hip.y, z: w.z - hip.z, rake: w.tilt, radius: w.radius });
    const rest = (j) => { const o = new H.V(); for (; j !== body; j = j.parent) if (j.name !== "pelvis") o.add(j.position); return o; };
    const arms = ["L", "R"].map((s) => { const g = own.geometry("skin", s === "L"), at = rest(bones[`wrist${s}`]), get = (k) => g.getAttribute(k); return { s, P: get("position"), c: [get("c1"), get("c2")], cj: get("cj"), si: get("skinIndex"), sw: get("skinWeight"), joints: h.bones.map((n) => [bones[n + s], at.clone().sub(rest(bones[n + s]))]) }; });
    let deep = 0, loose = 0;
    for (const deg of [-109, -45, 0, 45, 109]) {
      const steer = deg / 57.2958;
      for (let k = 0; k < 40; k++) mover.update({ mode: "drive", speed: 0, phase: NaN, turn: 0, steer, look: { yaw: 0, pitch: 0 } }, 1 / 30);
      body.updateMatrixWorld(true);
      const inv = new H.Matrix4().makeTranslation(mover.wheel.x, H.DIMS.pelvis - 0.03 + mover.wheel.y, mover.wheel.z).multiply(new H.Matrix4().makeRotationX(-w.tilt)).multiply(new H.Matrix4().makeRotationZ(-steer)).invert();
      for (const a of arms) {
        const flex = h.hinges.map(([f, j]) => (f + j === 0 ? 0 : (1 - Math.cos(bones[`${fingers[f]}${j + 1}${a.s}`].rotation.z / 2)) / unit)), near = {};
        const mats = a.joints.map(([j, o]) => new H.Matrix4().multiplyMatrices(inv, j.matrixWorld).multiply(new H.Matrix4().makeTranslation(o.x, o.y, o.z)).elements);
        for (let i = 0; i < a.P.count; i++) {
          const p = [0, 1, 2].map((k) => a.P.getComponent(i, k) + a.c.reduce((q, at, e) => q + at.getComponent(i, k) * c[e] * flex[a.cj.getComponent(i, e)], 0)), o = [0, 0, 0];
          let sum = 0, best = 0, name = "";
          for (let e = 0; e < 4; e++) {
            const g = a.sw.getComponent(i, e), m = mats[a.si.getComponent(i, e)];
            if (!g) continue;
            if (g > best) (best = g), (name = h.bones[a.si.getComponent(i, e)]);
            sum += g;
            for (let k = 0; k < 3; k++) o[k] += g * (m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]);
          }
          if (/^(thb|idx|mid|rng|lit|wrist)/.test(name)) near[name] = Math.min(near[name] ?? 9, H.helmRim(o[0] / sum, o[1] / sum, o[2] / sum));
        }
        for (const n in near) (deep = Math.max(deep, -near[n])), n.endsWith("3") && (loose = Math.max(loose, near[n]));
      }
    }
    check("deepest skin in the rim (mm)", deep * 1000, 0, 3.6);
    check("fingertip furthest off it (mm)", loose * 1000, 0, 4);
  });
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
