import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

const modules = {
  "dubai/airliner": ["Airliner", "AIRLINER_BOARDING", "AIRLINER_RUNWAY"],
  "dubai/landmarkAirport": ["airfield"],
  "dubai/landmarkFlights": ["DubaiFlights"],
  "dubai/landmarkKit": ["Batch", "landmarkMaterial"],
  "dubai/layout": ["mainlandHeight"],
  "city/solids": ["SolidGrid"],
};
const entry = Object.entries(modules).map(([file, symbols]) =>
  `export { ${symbols.join(", ")} } from ${JSON.stringify(resolve("src/earth", file + ".ts"))};`
).join("\n");
const bundle = await rolldown({
  input: "dxb-flight",
  logLevel: "silent",
  plugins: [{name: "dxb-flight", resolveId: id => id === "dxb-flight" ? id : null, load: id => id === "dxb-flight" ? entry : null}],
});
const {output: [{code}]} = await bundle.generate({format: "esm"});
await bundle.close();
const {Airliner, AIRLINER_BOARDING, AIRLINER_RUNWAY, DubaiFlights, Batch, SolidGrid, airfield, landmarkMaterial, mainlandHeight} =
  await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const solids = new SolidGrid();
airfield(new Batch(), new Batch(), solids);
const trafficMaterial = landmarkMaterial();
const traffic = new DubaiFlights(trafficMaterial, solids);
solids.build();
assert.equal(solids.deckAt(780, AIRLINER_RUNWAY.z, 20), AIRLINER_RUNWAY.y);
assert.equal(solids.deckAt(780, -5210, 20), AIRLINER_RUNWAY.y);
const phases = traffic.operations.jets.map(() => new Set());
for (let i = 0; i < 1000; i++) {
  traffic.update(.2, AIRLINER_BOARDING);
  traffic.operations.jets.forEach((jet, index) => phases[index].add(jet.phase));
}
assert.ok(phases[0].has("takeoff") && phases[0].has("climb"));
assert.ok(phases[1].has("approach") && phases[1].has("landing") && phases[1].has("taxi in"));
traffic.dispose();
trafficMaterial.dispose();

const height = {
  region: "dubai",
  heightAt: mainlandHeight,
  normalAt: (x, z, out) => out.set(0, 1, 0),
};
const input = {
  held: [],
  pressed: [],
  pad: {x: 0, y: 0},
  down(...keys) { return keys.some(key => this.held.includes(key)); },
  justPressed(key) { return this.pressed.includes(key); },
  usePad() {},
};
function advance(airliner, seconds, held = [], pressed = [], stop) {
  input.held = held;
  for (let i = 0; i < seconds * 60; i++) {
    input.pressed = i === 0 ? pressed : [];
    const left = airliner.tick(1 / 60, input);
    if (left || stop?.()) return left;
  }
}

const jet = new Airliner({solids, height, quality: "high"});
const atBoarding = jet.position.clone().set(AIRLINER_BOARDING.x, AIRLINER_BOARDING.y, AIRLINER_BOARDING.z);
assert.match(jet.prompt(atBoarding), /A380/);
jet.board(false);
assert.ok(advance(jet, .5, [], ["KeyG"]), "Can step out on the ground");
jet.board(true);
advance(jet, 35, [], ["KeyT"]);
assert.ok(jet.agl > 85);
assert.match(jet.status, /GEAR UP/);
assert.equal(advance(jet, .5, [], ["KeyG"]), undefined, "Cannot step out in flight");
advance(jet, 170, [], ["KeyL"], () => jet.status.includes("Landed"));
assert.match(jet.status, /Landed/);
assert.ok(jet.position.x > AIRLINER_RUNWAY.x0 && jet.position.x < AIRLINER_RUNWAY.x1);
assert.ok(Math.abs(jet.position.z - AIRLINER_RUNWAY.z) < 8);
assert.ok(Math.abs(jet.position.y - AIRLINER_RUNWAY.y) < .05);
assert.ok(advance(jet, .5, [], ["KeyG"]), "Exit after rollout");
console.log("PASS DXB traffic, A380 boarding, assisted takeoff and approach, rollout and exit");

jet.board(true);
advance(jet, 2, ["KeyW"]);
advance(jet, 26, ["ArrowDown"]);
assert.ok(jet.agl > 70, "Manual rotation works");
const hdg = jet.heading;
advance(jet, 4, ["ArrowLeft"]);
assert.ok(jet.heading < hdg - .2, "Manual bank turns the aircraft");
advance(jet, 1, [], ["KeyK"]);
assert.match(jet.status, /GEAR UP/);
advance(jet, .5, [], ["KeyR"]);
assert.ok(jet.position.distanceTo(jet.position.clone().set(780, 6.15, -5495)) < .03, "Reset restores runway start");
jet.dispose();
console.log("PASS manual rotation, bank, gear and reset");
