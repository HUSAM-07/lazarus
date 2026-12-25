// Headless shoreline and buoyancy regressions using the game's controller and full human skeleton.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const entry = "\0swim-test";
const path = file => JSON.stringify(fileURLToPath(new URL("../" + file, import.meta.url)));
const bundle = await rolldown({
  input: entry,
  transform: { define: { "import.meta.env.BASE_URL": '"/"' } },
  plugins: [{
    name: "swimming",
    resolveId(id) { return id.endsWith(".css") ? "\0empty-style" : id === entry ? entry : null; },
    load(id) {
      if (id === "\0empty-style") return "";
      if (id !== entry) return null;
      return `export { Astronaut, EARTH_GAIT } from ${path("src/eva/astronaut.ts")};
        export { EarthWalk } from ${path("src/earth/walk.ts")};
        export { Ground } from ${path("src/earth/ground.ts")};
        export { Mover } from ${path("src/person/gait.ts")};
        export { DIMS } from ${path("src/person/rig.ts")};
        export { createBones } from ${path("src/person/skeleton.ts")};
        export { Group, Scene, Vector3 } from ${path("node_modules/three/build/three.module.js")};`;
    },
  }],
});
const { output } = await bundle.generate({ format: "esm" });
const { Astronaut, EARTH_GAIT, EarthWalk, Ground, Mover, DIMS, createBones, Group, Scene, Vector3 } =
  await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
await bundle.close();

const R = 1e7;
function swimmer(fps, floor, water, y = floor(0)) {
  const root = new Group(), bones = createBones(root), mover = new Mover(root, bones);
  const log = { mode: "", entries: 0, strokes: 0, steps: 0 };
  const person = {
    root, bones, dims: DIMS, rest() {}, setGround(get) { mover.ground = get; },
    pose(p, dt) { log.mode = p.mode; mover.update(p, dt); },
  };
  const world = {
    obstacles: () => [],
    groundRadius: p => Math.hypot(p.x, floor(p.z) + R, p.z),
    waterRadius: (p, t) => Math.hypot(p.x, water(t) + R, p.z),
  };
  const a = new Astronaut(person, world, {
    footstep() { log.steps++; }, land() {}, flagThud() {},
    waterStroke(s, entered) { if (entered) log.entries++; else log.strokes++; },
  }, EARTH_GAIT);
  const at = new Vector3(0, R + y, 0);
  a.place(at, at.clone().add(new Vector3(0, 0, -1)));
  let time = 0;
  function run(seconds, keys = [], check) {
    const input = { look: { x: 0, y: 0 }, down: (...codes) => codes.some(k => keys.includes(k)), justPressed: () => false };
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      time += 1 / fps;
      a.update(1 / fps, input, time);
      check?.(time);
    }
  }
  return { a, run, log, bones };
}

for (const fps of [20, 60, 144]) {
  const beach = z => Math.max(-6, 0.32 * z + 0.75);
  const { a, run, log, bones } = swimmer(fps, beach, () => 0);
  run(10, ["KeyW", "ShiftLeft"]);
  assert.equal(a.swimming, true);
  assert.equal(log.mode, "swim");
  assert.equal(log.entries, 1, "one transition from wading into deep water");
  assert.ok(log.strokes > 2);
  assert.ok(Math.abs(a.velocity.z + 1.65) < 0.03);
  const feetBeforeRest = log.steps;
  run(5, [], () => assert.ok(a.position.y - R > -1.48));
  assert.ok(a.velocity.length() < 0.003, "glide damps at rest");
  assert.ok(Math.abs(a.position.y - R + 1.39) < 0.01, "treading at shoulder depth");
  assert.equal(log.steps, feetBeforeRest, "water emits no pavement footsteps");
  const eye = bones.eyeL.getWorldPosition(new Vector3()).y - R;
  assert.ok(eye > 0.12 && eye < 0.45, "eyes clear the water");
  run(22, ["KeyS"]);
  assert.equal(a.swimming, false);
  assert.equal(a.onGround, true);
  assert.equal(log.entries, 1, "shore transition has hysteresis");
  assert.ok(a.position.y - R > 0, "walks back up dry beach");
  console.log("PASS", fps, "Hz beach entry, sprint, float, stroke audio, head height, shore exit");

  const sea = t => 0.32 * Math.sin(t * 0.8);
  const jump = swimmer(fps, () => -12, sea, 3);
  jump.a.onGround = false;
  jump.run(6);
  assert.equal(jump.log.entries, 1);
  jump.run(4, [], t => assert.ok(Math.abs(jump.a.position.y - R - sea(t) + 1.39) < 0.14, "tracks a rising swell"));
  console.log("PASS", fps, "Hz deep-water drop and wave tracking");
}
const quay = swimmer(60, z => z < -3 ? 4 : -8, () => 0, -1.4);
quay.run(12, ["KeyW"]);
assert.ok(quay.a.position.z >= -3);
assert.ok(quay.a.position.y - R < -1);
const bridge = swimmer(60, () => 4, () => 0);
bridge.run(2, ["KeyW"]);
assert.equal(bridge.log.entries, 0);
assert.equal(bridge.a.onGround, true);
console.log("PASS quay wall and walking on deck above water");

{
  const scene = new Scene(), ship = new Group(), root = new Group(), bones = createBones(root);
  const mover = new Mover(root, bones), noop = () => {};
  const person = {
    root, bones, dims: DIMS, wheel: mover.wheel, rest: noop, setHeadVisible: noop,
    setGround(get) { mover.ground = get; }, pose(p, dt) { mover.update(p, dt); },
  };
  const solids = { query: () => 0 }, ground = new Ground({ heightAt: () => -25, normalAt: (_x, _z, out) => out.set(0, 1, 0) }, solids);
  const belly = { rampTarget: 0, ramp: 0, feet: [], rampHeight: () => null };
  let aboard = false;
  ship.position.set(5000, 3.2, 14000);
  scene.add(ship);
  const walk = new EarthWalk(scene, ground, solids, ship, belly, person, {
    toast: noop, seat() { aboard = true; }, sound: { rampMotor: noop, landThud: noop, footstep: noop },
  });
  let time = 0;
  const tick = (keys = [], press = "") => {
    time += 1 / 60;
    walk.update(1 / 60, { down: (...k) => k.some(key => keys.includes(key)), justPressed: k => k === press, look: { x: 0, y: 0 } }, time);
  };
  walk.exit(true);
  for (let i = 0; i < 420; i++) tick();
  assert.ok(walk.astro.swimming && walk.onFoot && walk.prompt?.key === "G");
  for (let i = 0; i < 240; i++) tick(["KeyS"]);
  assert.equal(walk.prompt, null);
  for (let i = 0; i < 360 && !walk.prompt; i++) tick(["KeyW"]);
  assert.ok(walk.prompt);
  tick([], "KeyG");
  for (let i = 0; i < 360; i++) tick();
  assert.ok(aboard && !walk.active && belly.rampTarget === 0);
  assert.ok(!ship.getObjectByName("Water recovery ladder"));
  console.log("PASS full EarthWalk side-ladder exit, swim away, return, reboard and stow");
}
