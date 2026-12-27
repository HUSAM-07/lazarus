import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";
import {Group, PerspectiveCamera} from "three";

const modules = {
  launch: ["Launch"],
  launchDocks: ["LAUNCH_DOCKS"],
  landmarkIslands: ["dubaiIslandHeight"],
  landmarks: ["createDubaiLandmarks"],
  layout: ["mainlandHeight"],
};
const entry = Object.entries(modules).map(([file, symbols]) =>
  `export { ${symbols.join(", ")} } from ${JSON.stringify(resolve("src/earth/dubai", file + ".ts"))};`
).join("\n");
const bundle = await rolldown({
  input: "launch-test",
  logLevel: "silent",
  plugins: [{
    name: "launch-test",
    resolveId: id => id === "launch-test" ? id : null,
    load: id => id === "launch-test" ? entry : null,
  }],
});
const {output: [{code}]} = await bundle.generate({format: "esm"});
await bundle.close();
const {Launch, LAUNCH_DOCKS, dubaiIslandHeight, createDubaiLandmarks, mainlandHeight} =
  await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const landmarks = createDubaiLandmarks();
await landmarks.init({quality: "low", breathe: async () => {}});
const solids = landmarks.solids;
const heightAt = (x, z) => Math.max(mainlandHeight(x, z), dubaiIslandHeight(x, z));
const launch = new Launch({solids, height: {heightAt}});
const home = LAUNCH_DOCKS[0];
for (let i=1;i<4;i++){
  let a=home.berth;
  for(const b of launch.passage(i)){
    const dx=b.x-a.x,dz=b.z-a.z,n=Math.ceil(Math.hypot(dx,dz)/4);
    for(let j=0;j<n;j++){
      const x=a.x+dx*j/n,z=a.z+dz*j/n;
      assert.ok(launch.navigable(x,z,Math.atan2(dx,-dz)), "blocked channel "+[x,z]);
    }
    a=b;
  }
  assert.equal(a,LAUNCH_DOCKS[i].berth);
}
const camera = new PerspectiveCamera();
const wheel = {x: 0, y: .39, z: -.41, rake: .38, radius: .178};
const pilot = {
  root: new Group(),
  wheel: {...wheel},
  reset() {},
  pose(value) { this.lastPose = value.mode; },
  setHeadVisible(value) { this.headVisible = value; },
  setArms() {},
};
const input = {
  held: [],
  pressed: [],
  pad: {x: 0, y: 0},
  freeLook: false,
  down(...keys) { return keys.some(key => this.held.includes(key)); },
  justPressed(key) { return this.pressed.includes(key); },
  usePad() {},
};
function advance(frames, held = [], pressed = []) {
  input.held = held;
  for (let i = 0; i < frames; i++) {
    input.pressed = i === 0 ? pressed : [];
    const exit = launch.tick(1 / 60, input);
    if (exit) return exit;
  }
}

for (const {name, land, pier, berth, yaw} of LAUNCH_DOCKS) {
  let previous = land.y;
  const samples = 64, run = Math.hypot(pier.x - land.x, pier.z - land.z);
  for (let i = 0; i <= samples; i++) {
    const t = i / samples, x = land.x + (pier.x - land.x) * t, z = land.z + (pier.z - land.z) * t;
    const deck = solids.deckAt(x, z, 8);
    assert.ok(deck >= heightAt(x, z), name + " gangway clears the shore");
    assert.ok(Math.abs(previous - deck) / (run / samples) < .25, name + " gangway has a walkable grade");
    previous = deck;
  }
  assert.ok(launch.navigable(berth.x, berth.z, yaw), name + " berth has hull clearance");
  assert.equal(launch.navigable(land.x, land.z, yaw), false, name + " bank stops the launch");
}

launch.board(true);
advance(390, ["KeyW"]);
assert.ok(launch.position.z<home.berth.z-65 && launch.position.x<home.berth.x-30, "Hold ahead to clear the finger pontoons");
assert.doesNotMatch(launch.status,/obstruction/);
launch.reset();
assert.match(launch.prompt(launch.position.clone().set(home.pier.x, home.pier.y, home.pier.z)), /Board/);
launch.board(false);
launch.takePilot(pilot);
assert.ok(pilot.root.parent && pilot.headVisible);
assert.equal(pilot.lastPose, "drive");
advance(48, ["KeyW"]);
assert.ok(launch.position.z < home.berth.z - 1 && launch.velocity.length() > 2, "Launch accelerates away from the Marina pier");
assert.equal(launch.group.getObjectByName("Curving launch wake").visible, true);
assert.equal(advance(1, ["KeyW"], ["KeyG"]), undefined, "A moving launch cannot dock");
assert.match(launch.status, /Slow to 6 knots/);
advance(116, ["Space"]);
assert.ok(launch.velocity.length() < .25);
launch.camera(camera, 1 / 60);
assert.equal(camera.near, .6);
advance(1, [], ["KeyV"]);
launch.camera(camera, 1 / 60);
assert.equal(camera.near, .14);
assert.match(launch.status, /Helm/);
assert.equal(pilot.headVisible, false);
const exit = advance(90, [], ["KeyG"]);
assert.ok(exit && Math.hypot(exit.x - home.pier.x, exit.z - home.pier.z) < .001, "Brake, dock, and walk out at the Marina");
assert.equal(launch.group.getObjectByName("Curving launch wake").visible, false);
assert.ok(!pilot.root.parent && pilot.headVisible);
assert.deepEqual(pilot.wheel, wheel);

for (const {name, berth, pier, nx, nz, yaw} of LAUNCH_DOCKS.slice(1)) {
  launch.board(false);
  launch.position.set(berth.x + nx * 4, 0, berth.z + nz * 4);
  launch.heading = yaw;
  advance(30);
  const exit = advance(90, [], ["KeyG"]);
  assert.ok(exit && Math.hypot(exit.x - pier.x, exit.z - pier.z) < .001, name + " accepts an approach from the water");
  assert.equal(exit.y, pier.y);
  assert.match(launch.prompt(exit), /Board/);
}

launch.board(true);
assert.equal(launch.position.x, home.berth.x);
assert.equal(launch.position.z, home.berth.z);
launch.dispose();
landmarks.dispose();
console.log("PASS Launch handling, wake, camera, gangway footing and mooring at all four Dubai docks");
