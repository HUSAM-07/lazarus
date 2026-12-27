import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";
import {Raycaster,Vector3} from "three";

const files = ["commutePlan", "commuteSites", "commuteHome", "commuteOffice", "venueKit", "metroLine", "metroSchedule", "metroTrain"];
const entry = files.map(file =>
  "export * from " + JSON.stringify(resolve("src/earth/dubai", file + ".ts")) + ";"
).join("\n");
const bundle = await rolldown({
  input: "commute-test",
  logLevel: "silent",
  plugins: [{
    name: "commute-test",
    resolveId: id => id === "commute-test" ? id : null,
    load: id => id === "commute-test" ? entry : null,
  }],
});
const code = (await bundle.generate({format: "esm"})).output[0].code;
await bundle.close();
const {
  Worker, SHIFTS, SECONDS_PER_MINUTE, DISTRICTS, LOT_FLOOR, FLOOR, STOPS, DWELL, HEADWAY,
  carPose, railY, arrival, motion, buildHome, buildOffice, VenuePlot, createMetroTrain,
} = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const doors = [-6, -2, 2, 6];
const stages = ["out", "up", "platform", "board", "train", "alight", "exit", "down", "in"];
const within = (actual, expected, label, margin = 1e-7) =>
  assert.ok(Math.abs(actual - expected) <= margin, `${label}: ${actual} vs. ${expected}`);
const at = (worker, trip, seconds) => worker.sample((trip.start + seconds) / SECONDS_PER_MINUTE);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const train = createMetroTrain();
const seatRay = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, .54);
const snapshot = w => ({
  id: w.id, stage: w.stage, x: w.x, y: w.y, z: w.z, yaw: w.yaw, phase: w.phase,
  walk: w.walk, sit: w.sit, working: w.working, visible: w.visible,
});

function carLocal(p, m, direction) {
  const angle = m.angle + (direction === 1 ? 0 : Math.PI);
  const dx = p.x - m.x, dz = p.z - m.z;
  const c = Math.cos(angle), s = Math.sin(angle);
  return {x: c * dx - s * dz, z: s * dx + c * dz};
}

function contains(b, x, y, z, pad = 0) {
  const dx = x - b.x, dz = z - b.z, s = Math.sin(b.angle), c = Math.cos(b.angle);
  return y > b.y0 && y < b.y1 &&
    Math.abs(dx * c - dz * s) < b.hx + pad && Math.abs(dx * s + dz * c) < b.hz + pad;
}

const buildings = new Map();
for (const [variant, district] of DISTRICTS.entries()) for (const [kind, site] of Object.entries(district)) {
  const boxes = [];
  const plot = new VenuePlot({add: box => boxes.push(box)});
  const build = kind === "home" ? buildHome : buildOffice;
  build(plot, site.name, site.arabic, variant);
  buildings.set(site, boxes);
  for (const x of [-1.65, 0, 1.65]) {
    assert.ok(!boxes.some(b => contains(b, x, LOT_FLOOR + 1.1, -.18, .02)), site.name + " entrance");
  }
  if (kind === "home") {
    assert.deepEqual(plot.signs.filter(p => /^0[1-4]$/.test(p.en)).map(p => p.x), doors);
    for (const x of doors) for (const dx of [-.64, 0, .64]) {
      assert.ok(!boxes.some(b => contains(b, x + dx, LOT_FLOOR + 1.1, -9.09, .015)), site.name + " apartment door");
    }
  }
}

const obstructions = [];
function checkStreet(route, site, label) {
  // Test the swept waist line rather than the worker's feet on the floor.
  // The animated leaves open on approach and the static building boxes
  // should permit the whole path, including entry to the office chair.
  const boxes = buildings.get(site);
  for (let i = 1; i < route.points.length; i++) {
    const a = site.local(route.points[i - 1]), b = site.local(route.points[i]);
    const count = Math.ceil(distance(a, b) / .065);
    for (let step = 0; step <= count; step++) {
      const t = step / count, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const hit = boxes.find(box => contains(box, x, LOT_FLOOR + .82, z, .12));
      if (hit) {
        obstructions.push([label, site.name, +x.toFixed(2), +z.toFixed(2), +hit.x.toFixed(2), +hit.z.toFixed(2)]);
        return;
      }
    }
  }
}

function checkPath(path, label) {
  assert.equal(path.points.length, path.distances.length);
  assert.equal(path.distances[0], 0);
  within(path.distances.at(-1), path.length, label + " total");
  for (let i = 1; i < path.points.length; i++) {
    const run = distance(path.points[i], path.points[i - 1]);
    assert.ok(run > 0, label + " zero-length leg");
    within(path.distances[i] - path.distances[i - 1], run, label + " leg length");
  }
}

function checkEndpoint(site, point, x, z, label) {
  const p = site.local(point);
  within(p.x, x, label + " local x");
  within(p.z, z, label + " local z");
}

function checkPlatform(point, stop, direction, label) {
  const p = carLocal(point, carPose(STOPS[stop].s, direction), direction);
  within(p.x, -3.15, label + " platform offset from the train door");
  within(p.z, -4.5, label + " longitudinal alignment with the train door");
}

function checkTrip(worker, trip, context) {
  const {k, from, to, board, arrive, off, endStreet, up, end, exit, down} = trip;
  assert.equal(k, Math.sign(to.station - from.station), context + " travel direction");
  within(trip.time, arrival(from.station, k), context + " departure schedule");
  within(trip.time + arrive - board, arrival(to.station, k), context + " arrival schedule");
  assert.ok(0 < endStreet && endStreet < up && up < board, context + " reaches the platform before the train");
  assert.ok(board < arrive && arrive < off && off < exit && exit < down && down < end, context + " ordered stops and stages");
  assert.ok(up + trip.inPlatform.length / 1.42 < board, context + " finishes its platform walk while waiting");

  for (const [label, path] of Object.entries({
    streetOut: trip.streetOut, streetIn: trip.streetIn, platformIn: trip.inPlatform, platformOut: trip.outPlatform,
  })) checkPath(path, context + " " + label);

  const entranceOut = STOPS[from.station].entrance, entranceIn = STOPS[to.station].entrance;
  within(distance(trip.streetOut.points.at(-1), {x: entranceOut.x, z: entranceOut.z + 2.36}), 0, context + " departing entrance");
  within(distance(trip.streetIn.points[0], {x: entranceIn.x, z: entranceIn.z + 2.36}), 0, context + " arriving entrance");
  checkPlatform(trip.inPlatform.points.at(-1), from.station, k, context + " boarding");
  checkPlatform(trip.outPlatform.points[0], to.station, k, context + " alighting");
  checkStreet(trip.streetOut, from, context + " departure");
  checkStreet(trip.streetIn, to, context + " arrival");

  const visited = new Set();
  let last = null, sat = false;
  const crossed = {board: false, alight: false};
  const step = 1 / 20;
  for (let time = 0; time < end; time += step) {
    const w = at(worker, trip, time), p = snapshot(w);
    visited.add(p.stage);
    assert.ok([p.x, p.y, p.z, p.yaw, p.phase].every(Number.isFinite), context + " finite pose");
    assert.equal(w.trip, trip);
    assert.equal(p.visible, p.stage !== "up" && p.stage !== "down", context + " lift visibility");
    assert.ok(p.walk >= 0 && p.walk <= 1 && p.sit >= 0 && p.sit <= 1);
    if (last?.visible && p.visible) {
      const speed = w.aboard || last.aboard ? 24.8 : 1.85;
      const delta = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
      assert.ok(delta < speed * step + .006, `${context} discontinuity ${last.stage} → ${p.stage}: ${delta}`);
    }
    if (w.aboard) {
      const state = motion(w.trainTime, k), car = carPose(state.s, k), local = carLocal(w, car, k);
      within(p.y, railY(state.s), context + " feet on the car floor");
      assert.ok(Math.abs(local.z) <= 4.51, context + " remains in the correct carriage");
      if (local.x < -1.47) {
        const platform = p.stage === "alight" ? to.station : from.station;
        assert.equal(state.stop, platform, context + " crosses at the intended stop");
        assert.equal(state.speed, 0, context + " never crosses onto a moving train");
        assert.ok(state.doors > .85 && state.dwell < DWELL - 1, context + " crosses during the open door dwell");
        within(local.z, -4.5, context + " crosses inside the left door opening", .02);
        if (p.stage === "board" || p.stage === "alight") crossed[p.stage] = true;
      }
      if (p.stage === "train" && p.sit > .99) {
        assert.ok(local.x >= -1.38 && local.x <= -.96, context + " sits within the window bench");
        assert.ok(local.z >= -2.69 && local.z <= -.71, context + " sits at the right bench segment");
        assert.equal(p.working, false);
        if (!sat) {
          seatRay.ray.origin.set(local.x, .89, local.z);
          const seat = seatRay.intersectObject(train.cars[2], true)[0];
          assert.ok(seat && seat.point.y >= .43 && seat.point.y <= .50, context + " sits on the actual carriage cushion");
        }
        sat = true;
      }
    } else if (p.stage === "platform" || p.stage === "exit") within(p.y, FLOOR, context + " platform floor");
    else if (p.stage === "out" || p.stage === "in") within(p.y, LOT_FLOOR, context + " street floor");
    last = {...p, aboard: w.aboard};
  }
  assert.deepEqual([...visited], stages, context + " visits all stages in order");
  assert.deepEqual(crossed, {board: true, alight: true}, context + " crosses both doors");
  assert.ok(sat, context + " sits in the carriage");
  const independent = at(new Worker(worker.id), trip, board + (arrive - board) * .45);
  const same = at(worker, trip, board + (arrive - board) * .45);
  assert.deepEqual(snapshot(same), snapshot(independent), context + " same pose after an out-of-order seek");
}

assert.equal(SHIFTS.length, 8);
assert.equal(new Set(SHIFTS.map(s => s.name)).size, 8);
assert.equal(new Set(SHIFTS.map(s => s.role)).size, 8);
assert.equal(new Set(SHIFTS.map(s => s.colour)).size, 8);
const directions = new Set();
for (const [i, shift] of SHIFTS.entries()) {
  const worker = new Worker(i), {home, office, morning, evening} = shift, x = doors[shift.unit];
  assert.equal(worker.profile, shift);
  assert.equal(worker.id, i);
  assert.equal(worker.colour, shift.colour);
  assert.ok(worker.stride > 0);
  if (i % 4) {
    within(morning.start - SHIFTS[i - 1].morning.start, HEADWAY, "staggered morning departures");
    within(evening.start - SHIFTS[i - 1].evening.start, HEADWAY, "staggered evening departures");
  }
  assert.ok(morning.start > 0 && morning.start + morning.end < evening.start && evening.start + evening.end < 1440 * SECONDS_PER_MINUTE);
  assert.equal(morning.from, home); assert.equal(morning.to, office);
  assert.equal(evening.from, office); assert.equal(evening.to, home);
  assert.equal(morning.k, -evening.k);
  directions.add(morning.k); directions.add(evening.k);
  for (const [trip, context] of [[morning, "morning"], [evening, "evening"]]) {
    checkTrip(worker, trip, shift.name + " " + context);
  }

  const before = at(worker, morning, -1);
  assert.equal(before.stage, "home");
  assert.equal(before.sit, 0);
  assert.equal(before.working, false);
  checkEndpoint(home, before, x, -11.3, shift.name + " home unit");

  const atDesk = at(worker, morning, morning.end + 4);
  assert.equal(atDesk.stage, "office");
  assert.equal(atDesk.sit, 1);
  assert.equal(atDesk.working, true);
  assert.equal(atDesk.walk, 0);
  checkEndpoint(office, atDesk, x, -9.5, shift.name + " workstation");
  const chair = buildings.get(office).some(b => contains(b, x, LOT_FLOOR + .43, -9.5));
  const desk = buildings.get(office).some(b => contains(b, x, LOT_FLOOR + .72, -10.17));
  assert.ok(chair && desk, shift.name + " assigned a real chair and desk");
  within(Math.cos(atDesk.yaw - office.angle - Math.PI / 2), 1, shift.name + " faces the desk");

  const eveningStand = at(worker, evening, 2.5);
  assert.ok(eveningStand.sit < .2 && !eveningStand.working, shift.name + " leaves the desk before the evening walk");
  const last = snapshot(worker.sample(1440 - 1e-4));
  assert.equal(last.stage, "home");
  assert.equal(last.working, false);
  assert.equal(last.sit, 0);
  assert.equal(last.walk, 0);
  checkEndpoint(home, last, x, -11.3, shift.name + " returns to its own unit");
  const first = snapshot(worker.sample(0));
  for (const field of ["x", "y", "z", "yaw"]) within(first[field], last[field], shift.name + " midnight wrap " + field);
  for (const field of ["id", "stage", "sit", "walk", "visible", "working"]) assert.equal(first[field], last[field]);
  assert.equal(worker.profile, shift, shift.name + " persists across midnight");
}

assert.deepEqual([...directions].sort(), [-1, 1]);
assert.deepEqual(obstructions, [], "Swept route obstructed by building geometry [worker, site, walker x, walker z, fixture x, fixture z]");
train.dispose();
console.log("PASS eight stable workers, 16 continuous trips, both rail directions, open doors, assigned seats and desks, evening return and midnight wrap");
