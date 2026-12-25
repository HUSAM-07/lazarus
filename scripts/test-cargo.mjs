// Drive a real four-contact CarBody onto the lift; test both the active car and a retained fleet car.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const path = file => JSON.stringify(fileURLToPath(new URL("../" + file, import.meta.url)));
const bundle = await rolldown({
  input: "vehicle-lift-test", logLevel: "silent",
  plugins: [{
    name: "test-entry",
    resolveId(id) { return id === "vehicle-lift-test" ? "\0" + id : null; },
    load(id) {
      if (id === "\0vehicle-lift-test") return [
        ["VehicleBay, FREIGHT", "src/earth/cargo.ts"], ["Ground", "src/earth/ground.ts"],
        ["CarBody", "src/earth/car/physics.ts"], ["SPEC", "src/earth/car/spec.ts"],
        ["loadedInertia", "src/ship/cargoInertia.ts"], ["Group, Vector3, Quaternion", "node_modules/three/build/three.module.js"],
      ].map(([names, file]) => `export { ${names} } from ${path(file)};`).join("\n");
    },
  }],
});
const {output} = await bundle.generate({format:"esm"});
await bundle.close();
const {VehicleBay, FREIGHT, SPEC, Group, Ground, CarBody, Quaternion, Vector3, loadedInertia} =
  await import("data:text/javascript;base64," + Buffer.from(output[0].code).toString("base64"));
const x = 20000, z = FREIGHT.z;
let water = false, tilt = 0, obstruction = false;
let bay;
const solids = {
  deckAt: (x,z,y) => bay?.deckAt(x,z,y) ?? -Infinity,
  query(_x,_z,_r,out) {
    if (!obstruction) return 0;
    out[0] = { x, z, y0:13, y1:14, hx:1, hz:1, angle:0 };
    return 1;
  },
};
const ground = new Ground({
  heightAt: (cx) => water ? -1 : 10 + (cx-x)*tilt,
  normalAt: (_x,_z,out) => out.set(-tilt,1,0).normalize(),
},solids);
const ship = new Group(); ship.position.set(x,20,0);
const traffic = {near: () => 0};
const messages = [];
bay = new VehicleBay(ship,ground,solids,traffic,title=>messages.push(title),()=>{});
const body = new CarBody(ground,solids,{grip:()=>1,raise:()=>0},{bump(){},kerb(){},splash(){}},traffic);
body.place(x,z+7,10,0,-1);
const fleet = [{ id:0, get x(){return this.position.x;}, get z(){return this.position.z;}, position:new Vector3(),quaternion:new Quaternion(),damage:.38,suspended:false }];
const car = {
  ready:true, vehicleId:0,body,fleetCars:fleet,
  get position() { return body.position; }, get quaternion() { return body.quaternion; },
  get suspended() { return fleet[this.vehicleId]?.suspended ?? false; }, get canLeave() { return body.atRest && !body.tipped; },
  syncParkedPose(id,p,q,suspended) {
    const c = fleet[id]; c.position.copy(p); c.quaternion.copy(q); c.suspended=suspended;
    if (id === this.vehicleId) { body.position.copy(p); body.quaternion.copy(q); }
  },
  placeAt(x,z,y,dx,dz,keep) { assert.ok(keep); body.place(x,z,y,dx,dz); },
};
const walk = {state:"walking",position:new Vector3(x+4,10,z),prompt:null};
const input = { f:false, justPressed(code) { return code === "KeyF" && this.f; } };
function tick(f=false, landed=true) {
  walk.prompt=null; input.f=f; bay.update(1/60,walk,car,input,landed);
}
function run(seconds,landed=true) { for(let i=0;i<seconds*60;i++) tick(false,landed); }
function state(value) { assert.equal(bay.state,value,messages.at(-1)); }
for (const fail of ["wet", "slope", "overhead", "underfoot", "airborne"]) {
  water = fail==="wet"; tilt=fail==="slope"?.11:0; obstruction=fail==="overhead";
  walk.position.x=x+(fail==="underfoot"?0:4);
  tick(true,fail!=="airborne"); state("stowed");
}
water=false; tilt=0; obstruction=false; walk.position.x=x+4;
tick(true); state("lowering");
walk.position.x=x; run(8); state("lowering");
walk.position.x=x+4; run(7); state("down");
assert.ok(Math.abs(bay.deckAt(x,z,11)-10.045)<.001);
assert.equal(bay.deckAt(x+2,z,11),-Infinity);
assert.equal(bay.deckAt(x,z,8),-Infinity);

// Accelerate and brake across the actual lip, then let the suspension settle on the tray.
for(let i=0;i<600;i++) {
  const left=body.position.z-z;
  body.controls.go=left>0.52 && body.speed<Math.min(2,.8+left*.24)? .35 : 0;
  body.controls.handbrake=left<.52;
  body.update(1/60);
}
assert.ok(body.grounded===4 && body.speed<.2, 'the driver stopped with all four tyres on the deck');
assert.ok(Math.abs(body.position.z-z)<.6, String(body.position.z-z));
const originalYaw=body.quaternion.clone();
body.quaternion.setFromAxisAngle(new Vector3(0,1,0),Math.PI/2); tick(true); state("down");
body.quaternion.copy(originalYaw);
walk.position.x=x; tick(true); state("down");
walk.position.x=x+4; tick(true); state("raising"); assert.equal(bay.massKg,SPEC.mass);
run(7); state("stowed"); assert.ok(car.suspended);
const old=fleet[0].position.clone();
ship.position.x+=130; ship.rotation.y=Math.PI/2;
run(.1,false);
assert.ok(fleet[0].position.distanceTo(old)>100);
const nearDeck = () => bay.model.root.localToWorld(new Vector3(4,-10,0));
walk.position.copy(nearDeck()); tick(true); run(7); state("down"); assert.ok(!car.suspended); assert.equal(bay.massKg,0);
assert.ok(body.position.distanceTo(fleet[0].position)<.2);

// Load the hangar car again, pick up a different car, then unload at another heading without taking the other car over.
tick(true); run(7); state("stowed"); assert.equal(bay.vehicleId,0);
car.vehicleId=1; body.place(x+90,60,10,0,-1);
const second=body.position.clone();
ship.position.z+=45; ship.rotation.y=-Math.PI/3; run(.2,false);
walk.position.copy(nearDeck()); tick(true); run(7); state("down");
assert.ok(!fleet[0].suspended); assert.equal(fleet[0].damage,.38); assert.equal(car.vehicleId,1);
assert.ok(body.position.distanceTo(second)<.001);
assert.ok(Math.abs(fleet[0].position.z-ship.position.z)<13);
tick(true); state("down");
walk.state="aboard"; run(8); state("down");
fleet[0].position.x+=20; run(8); state("stowed");
const dry=loadedInertia(0,new Vector3()), loaded=loadedInertia(SPEC.mass,new Vector3());
assert.ok(loaded.x>dry.x && loaded.y>dry.y && loaded.z>dry.z);
console.log("PASS · realistic tyre contacts, level/dry/clear interlocks, walk clearance, wheel clamps, active and inactive transport, payload inertia");
