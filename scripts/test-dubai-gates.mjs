import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

const modules = {
  "dubai/gates": ["gateBoardingPrompt", "DXB_A380_GATE", "DXB_GATES_SPAWN", "createDubaiGates"],
  "dubai/gatePlan": ["DXB_GATE_HALL", "DXB_GATE_PLAN"],
  "dubai/gateHall": ["buildGateHall"],
  "dubai/landmarkAirport": ["airfield"],
  "dubai/landmarkKit": ["Batch"],
  "city/solids": ["SolidGrid"],
};
const entry = Object.entries(modules).map(([file, symbols]) =>
  `export { ${symbols.join(", ")} } from ${JSON.stringify(resolve("src/earth", file + ".ts"))};`
).join("\n");
const bundle = await rolldown({
  input: "dxb-gate-test",
  logLevel: "silent",
  plugins: [{name: "dxb-gate-test", resolveId: id => id === "dxb-gate-test" ? id : null, load: id => id === "dxb-gate-test" ? entry : null}],
});
const {output: [{code}]} = await bundle.generate({format: "esm"});
await bundle.close();
const {gateBoardingPrompt, DXB_A380_GATE, DXB_GATES_SPAWN, DXB_GATE_HALL, DXB_GATE_PLAN, createDubaiGates, buildGateHall, airfield, Batch, SolidGrid} =
  await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

const solids = new SolidGrid();
airfield(new Batch(), new Batch(), solids);
const gates = createDubaiGates({quality: "high"}, solids);
solids.build();
assert.equal(solids.deckAt(DXB_GATES_SPAWN.x, DXB_GATES_SPAWN.z, 9), DXB_GATE_HALL.floor);
assert.equal(solids.deckAt(DXB_A380_GATE.x, DXB_A380_GATE.z, 9), DXB_GATE_HALL.floor);
assert.equal(gateBoardingPrompt(DXB_GATES_SPAWN), "");
assert.match(gateBoardingPrompt(DXB_A380_GATE), /Emirates A380 at Gate A3/);
assert.equal(gateBoardingPrompt({...DXB_A380_GATE,y:15}), "");
assert.equal(gateBoardingPrompt({...DXB_A380_GATE,z:DXB_A380_GATE.z - 8}), "");

const {floor} = DXB_GATE_HALL;
const boxes = [];
function walkObstruction(x, z, r = .38) {
  const count = solids.query(x, z, r, boxes);
  for (let i = 0; i < count; i++) {
    const b = boxes[i];
    if (b.y1 <= floor + .33 || b.y0 >= floor + 1.73) continue;
    const dx=x-b.x,dz=z-b.z,c=Math.cos(b.angle),s=Math.sin(b.angle);
    const hx=Math.max(0,Math.abs(dx*c-dz*s)-b.hx),hz=Math.max(0,Math.abs(dx*s+dz*c)-b.hz);
    if (Math.hypot(hx,hz)<r)return b;
  }
  return null;
}
function clearWalk(from, to) {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / .25);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
    assert.equal(walkObstruction(x,z), null, `Walking route at ${x.toFixed(2)}, ${z.toFixed(2)}`);
  }
}
const hallEntry={x:DXB_GATE_HALL.entrance,z:DXB_GATES_SPAWN.z};
clearWalk({x:DXB_GATE_HALL.entrance,z:-4621}, hallEntry);
clearWalk(hallEntry, DXB_GATES_SPAWN);
clearWalk(DXB_GATES_SPAWN, DXB_A380_GATE);
assert.ok(walkObstruction(DXB_A380_GATE.x, DXB_GATE_HALL.north), "The apron window has collision.");
assert.ok(walkObstruction(2623 + 10.7, -4708.2), "The seating has collision.");
assert.equal(walkObstruction(2393,-4585,1.5), null);
clearWalk({x:2355,z:-4590},{x:2355,z:-4410});

const layout = buildGateHall(new SolidGrid());
assert.ok(layout.passengers.length >= 65);
assert.ok(layout.passengers.some(p => p.seated));
assert.ok(layout.passengers.some(p => p.way?.length >= 2 && p.case));
for (const [i, gate] of DXB_GATE_PLAN.entries()) {
  for (const panel of ["gate","flight","apron"]) {
    assert.ok(layout.displays.some(d => d.gate === i && d.panel === panel), `${gate.id} ${panel}`);
  }
}
const bus = gates.group.getObjectByName("DXB apron transfer bus");
assert.ok(bus);
const start = bus.position.clone();
gates.update({time:5,camera:{position:DXB_GATES_SPAWN}});
assert.ok(bus.position.distanceTo(start) > 10);
gates.dispose();
assert.equal(gates.group.children.length, 0);
console.log("PASS DXB entrance and direct Gate A3 walk, boarding range, fixtures, aircraft apron windows, ramp traffic and P1 access");
