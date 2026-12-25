// Exercise every scheduled service and hold/go-around with the same simulation used by EarthSession.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { rolldown } from "rolldown";
const bundle = await rolldown({
  input: "airport-test",
  plugins: [{
    name: "airport-test-entry",
    resolveId(id) { if (id === "airport-test") return "\0airport-test"; },
    load(id) {
      const source = name => JSON.stringify(resolve("src/earth/airport", name));
      if (id === "\0airport-test") return `export {AirfieldOperations} from ${source("operations.ts")};
        export {paved} from ${source("paving.ts")};`;
    }
  }],
  logLevel: "silent",
});
const {output} = await bundle.generate({format:"esm"});
const {AirfieldOperations, paved} = await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
await bundle.close();

const clear = {x: 6900, y: 20, z: 2440};
const t = new AirfieldOperations(), seen = t.jets.map(() => new Set()), parked = new Set();
const apronY = t.jets[2].y;
const start = performance.now();
let closestJets = Infinity, peakBank = 0, yMax = 0, peakSpeed = 0;
for (let i=0; i<7200*4; i++) {
  const old = t.jets.map(j=>[j.x,j.y,j.z]);
  t.advance(.25,clear);
  let runway = 0;
  for (const [k,j] of t.jets.entries()) {
    seen[k].add(j.phase);
    if (seen[k].has("taxi in") && j.phase === "parked") parked.add(k);
    assert.ok(Math.hypot(j.x-old[k][0],j.y-old[k][1],j.z-old[k][2])<29, "continuous flight path");
    assert.ok(j.y >= apronY - 1e-5 && j.gear >= 0 && j.gear <= 1, JSON.stringify({y:j.y,gear:j.gear,phase:j.phase}));
    if (j.phase === "circuit") assert.ok(j.gear < .01 && j.bank >= -.001);
    if (j.phase === "taxi in" || j.phase === "taxi out" || j.phase === "pushback") {
      assert.ok(j.gear === 1 && j.speed < 10);
      assert.ok(paved(j.x,j.z), `${j.kind} ${j.phase} off pavement at ${j.x}, ${j.z}`);
    }
    for (const b of j.boxes) assert.ok(Number.isFinite(b.x+b.z+b.y0+b.y1));
    if (j.y < 55 && Math.abs(j.z-2820) < 65 && j.x > 5390 && j.x < 8610) runway++;
    yMax = Math.max(yMax,j.y); peakBank=Math.max(peakBank,Math.abs(j.bank)); peakSpeed=Math.max(peakSpeed,j.speed);
    for (let l=k+1;l<t.jets.length;l++) {
      const b=t.jets[l]; closestJets=Math.min(closestJets,Math.hypot(j.x-b.x,j.y-b.y,j.z-b.z));
    }
  }
  assert.ok(runway <= 1, "shared runway clearance");
}
assert.equal(parked.size, 3, "every aircraft completes stand–runway–circuit–stand");
assert.ok(closestJets > 65, "positive separation across wingspans");
for (const phases of seen) for (const phase of ["takeoff","climb","circuit","approach","landing","taxi in","parked","pushback","taxi out"]) assert.ok(phases.has(phase),phase);
console.log("PASS all three complete full cycles", {closestJets,peakBankDeg:peakBank*180/Math.PI,peakSpeed,yMax,msPerSimStep:(performance.now()-start)/(7200*4)});

const blocked = new AirfieldOperations(), player = {x:6800,y:19,z:2820};
let goAround=false, held=false;
for (let i=0;i<750*4;i++) {
  blocked.advance(.25,player);
  goAround ||= blocked.jets.some(j=>j.phase==="go-around");
  held ||= blocked.jets.some(j=>j.phase==="holding short");
}
assert.ok(goAround && held, "blocked runway diverts the arrival and holds departures short");
const hold = blocked.jets.find(j=>j.phase==="holding short");
assert.ok(hold); const x=hold.x,z=hold.z;
blocked.advance(6,player); assert.equal(x,hold.x); assert.equal(z,hold.z);
blocked.advance(5,clear); assert.ok(Math.hypot(hold.x-x,hold.z-z)>1);
console.log("PASS runway incursion, go-around, hold and release");

const feet = blocked.jets.map(j=>[j.x,j.z,j.pitch,j.gear]);
blocked.advance(0,clear);
assert.deepEqual(feet,blocked.jets.map(j=>[j.x,j.z,j.pitch,j.gear]));
const hit=[];
const b=blocked.jets[0].boxes[0];
assert.ok(blocked.query(b.x,b.z,1,hit,0)>0 && hit.includes(b));
assert.equal(blocked.query(-4e5,4e5,10,hit,0),0);
blocked.reset(); assert.equal(blocked.jets[0].phase,"takeoff"); assert.equal(blocked.jets[1].phase,"approach");
console.log("PASS pause, moving collision and mission restart");
