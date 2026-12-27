import assert from "node:assert/strict";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {rolldown} from "rolldown";

const files = ["dubai/city", "dubai/atlas", "dubai/layout", "dubai/streets", "dubai/trafficSignals",
  "dubai/trafficMotion", "dubai/trafficSignalArt", "dubai/life", "dubai/neighbours"];
const entry = files.map(file => "export * from " + JSON.stringify(resolve("src/earth", file + ".ts")) + ";").join("\n") +
  '\nexport {PerspectiveCamera, Texture, TextureLoader, Vector3} from "three";';
const bundle = await rolldown({input: "signals", logLevel: "silent", plugins: [{
  name: "signals", resolveId: id => id === "signals" ? id : null, load: id => id === "signals" ? entry : null,
}]});
const code = (await bundle.generate({format: "esm"})).output[0].code;
await bundle.close();
const temporary = mkdtempSync(join(tmpdir(), "dubai-signals-"));
const entryFile = join(temporary, "signals.mjs");
writeFileSync(entryFile, code.replaceAll("import.meta.env.BASE_URL", '"/"'));
const api = await import(pathToFileURL(entryFile)).finally(() => rmSync(temporary, {recursive: true}));
const {DubaiSignals, SIGNAL_CYCLE, WALK_START, pedestrianLamp, vehicleLamp, along, forRoads, connector, streetX, streetZ,
  createLocalTrafficPath, placeLocalCar, advanceLocalCar, localTrafficAt, createSignalArt, streetLife, Neighbours, Streets, ROAD,
  PerspectiveCamera, Texture, TextureLoader, Vector3} = api;

const worldRoads = [];
forRoads(road => { if (connector(road)) worldRoads.push(road); });
const signals = new DubaiSignals(worldRoads);
const roads = new Streets(worldRoads);
const marina = signals.sites.find(site => site.midblock);
assert(marina, "Rendered Marina shops road has its own signal");
assert.equal(marina.z, streetZ(45));
assert(signals.sites.length >= 10, "Downtown, Marina and other districts have signal sites");
const paths = [];
const stamps = new Set(worldRoads.map(r => [r.ax, r.az, r.bx, r.bz].map(Math.round).join(",")));
const has = (x, z, xx, zz) => stamps.has([x, z, xx, zz].map(Math.round).join(","));
for (let j = -66; j < 67; j++) for (let i = -9; i < 21; i++) {
  const a = streetZ(j), b = streetZ(j + 1), x = streetX(i, a), xx = streetX(i, b);
  if (has(x, a, xx, b) && has(x + 174, a, xx + 174, b) &&
    has(x, a, x + 174, a) && has(xx, b, xx + 174, b)) paths.push(createLocalTrafficPath(i, j, signals));
}
const inbound = paths.flatMap(path => path.segments.flatMap((stops, segment) => stops.map(stop => ({path, stop, segment}))));
assert(inbound.some(s => s.stop.approach.signal === marina), "A car can naturally reach the shops crossing");
assert(inbound.some(s => !s.stop.approach.signal.midblock), "Cars can reach vehicle phases at intersections");

for (const site of signals.sites) {
  assert(site.approaches.every(a => !a.road.bridge && !a.road.express && worldRoads.includes(a.road)),
    "Signals only on rendered local roads");
  for (let i = 0; i < SIGNAL_CYCLE * 4; i++) {
    const t = i / 4 - site.offset;
    const phases = new Set(site.approaches.filter(a => vehicleLamp(a, t) !== "red").map(a => a.axis));
    assert(phases.size <= 1, "Cross traffic never receives green or amber concurrently");
    if (pedestrianLamp(site, t) !== "wait") assert.equal(phases.size, 0, "Pedestrians have an all-red clearance window");
  }
  for (const leg of site.approaches) {
    const q = along(leg, leg.zebra, leg.road.wide - .36);
    assert.equal(roads.level(q.x, q.z), ROAD, "Zebra marks lie on actual road asphalt");
  }
}

const dt = 1 / 60;
const out = new Float64Array(3);
for (const {path, stop, segment} of inbound) {
  const site = stop.approach.signal;
  const start = WALK_START - site.offset;
  const car = placeLocalCar(path, segment + stop.at - .084, start);
  car.speed = .05;
  let stopped = false, resumed = false;
  for (let i = 0; i < 85 * 60; i++) {
    const t = start + i * dt;
    const old = car.phase;
    advanceLocalCar(path, car, .055, .9, 1, dt, t);
    if (car.phase > segment + stop.at + .00001 || car.phase < old) {
      assert(stopped && vehicleLamp(stop.approach, t) === "green", "A car only restarts on its own green");
      resumed = true;
      break;
    }
    if (car.speed === 0 && Math.abs(car.phase - segment - stop.at) < .00001) {
      stopped = true;
      localTrafficAt(path.points, car.phase, out);
      const leg = stop.approach;
      const ray = (out[0] - leg.x) * leg.dx + (out[1] - leg.z) * leg.dz;
      assert(Math.abs(ray - leg.stopLine - 2.44) < .04, "The stopped bumper is at the rendered white line");
    }
  }
  assert(stopped && resumed, "Approaching cars come to a full stop and clear on green");
}

const crossing = inbound.find(s => s.stop.approach.signal === marina);
const {path, stop, segment} = crossing;
const amber = 43.03 - marina.offset;
const committed = {phase: segment + stop.at - .012, speed: .052};
for (let i = 0; i < 30; i++) advanceLocalCar(path, committed, .052, .9, 1, dt, amber + i * dt);
assert(committed.phase > segment + stop.at, "A vehicle too close to brake can clear on amber");
const cautious = {phase: segment + stop.at - .092, speed: .052};
for (let i = 0; i < 6 * 60; i++) advanceLocalCar(path, cautious, .052, .9, 1, dt, amber + i * dt);
assert.equal(cautious.speed, 0, "Amber alerts approaching vehicles early enough to brake");

const art = createSignalArt(signals);
const camera = {x: -434, z: marina.z - 15};
art.update(49.1 - marina.offset, camera);
const walking = art.group.getObjectByName("Lit walking symbols");
const lamps = art.group.getObjectByName("Active traffic lenses");
assert(walking.count > 0 && lamps.count > 0, "Crossing symbols and vehicle heads light together");
const fixtures = art.group.children.filter(m => m.name === "Signal posts, lenses and zebra markings");
const tris = fixtures.reduce((n, m) => n + m.geometry.getIndex().count / 3, 0);
assert(tris < 52000, "Bounded static signal geometry");
for (const site of signals.sites) {
  const posts = [];
  art.query(site.x, site.z, 40, posts);
  for (const [i, p] of posts.entries()) {
    assert.equal(roads.level(p.x, p.z), 6.14, "Posts stay on sidewalks and out of traffic");
    for (const q of posts.slice(i + 1)) assert(Math.hypot(p.x - q.x, p.z - q.z) > .29, "Post bases do not overlap");
  }
}
for (const m of fixtures) {
  assert(m.geometry.getAttribute("position").array.every(Number.isFinite), "Signal geometry is finite");
}
art.dispose();

// Step the whole street scene through two cycles with a stub that skips only GPU drawing.
const renderer = {getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
  getClearAlpha: () => 1, setRenderTarget() {}, setClearAlpha() {}, clear() {}, render() {}};
const loadTexture = TextureLoader.prototype.load;
let scene;
try {
  TextureLoader.prototype.load = () => new Texture();
  scene = streetLife({quality: "low", renderer}, worldRoads, new Neighbours());
} finally {
  TextureLoader.prototype.load = loadTexture;
}
const streetCamera = new PerspectiveCamera(62, 16 / 9, .08, 25000), focus = new Vector3(0, 30, 0);
streetCamera.position.set(camera.x, 8.3, camera.z);
streetCamera.lookAt(marina.x, 7.4, marina.z);
streetCamera.updateMatrixWorld();
const near = [], westbound = marina.approaches.find(leg => leg.dx > 0);
const expectedX = marina.x + westbound.stopLine + 2.44, laneZ = marina.z - 2.9;
let stoppedFrames = 0, released = false, hadStopped = false;
for (let i = 0; i < 140 * 30; i++) {
  const time = i / 30;
  scene.update({camera: streetCamera, focus, dt: 1 / 30, time, width: 1280, height: 720});
  const count = scene.query(expectedX, laneZ, 16, near);
  for (const body of near.slice(0, count)) {
    if (body.hx < 2 || Math.abs(body.z - laneZ) > .065) continue;
    const stoppedAtLine = Math.abs(body.x - expectedX) < .025;
    if (stoppedAtLine && vehicleLamp(westbound, time) === "red") stoppedFrames++;
    if (stoppedFrames >= 25) hadStopped = true;
    if (hadStopped && body.x < expectedX - 2 && body.x > expectedX - 8 && vehicleLamp(westbound, time) === "green") released = true;
  }
}
scene.dispose();
assert(hadStopped && released, "Actual instanced cars and collision bodies stop and resume at the Marina crossing");

console.log("PASS " + signals.sites.length + " Dubai signal sites, " + inbound.length +
  " natural inbound traffic paths, full brake / green release, amber clearance, pedestrian phases and " + tris + " static triangles.");
console.log("Marina camera", camera, "crossing", {x: marina.x, z: marina.z},
  "nearest junctions", signals.sites.filter(s => !s.midblock && Math.hypot(s.x - marina.x, s.z - marina.z) < 350)
    .map(s => [Math.round(s.x), s.z]));
