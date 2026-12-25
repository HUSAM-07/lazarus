// Flight envelope for the H4: start interlock, roll-out, governor, hover hold, coordinated controls and return to the wheels.
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {rolldown} from "rolldown";
const path=f=>JSON.stringify(fileURLToPath(new URL("../"+f,import.meta.url)));
const bundle=await rolldown({input:"heli-test",logLevel:"silent",plugins:[{
  name:"entry",resolveId:id=>id==="heli-test"?"\0heli-test":null,
  load:id=>id==="\0heli-test"?`export {HelicopterFlight} from ${path("src/earth/helicopter/flight.ts")};
    export {Ground} from ${path("src/earth/ground.ts")};
    export {HELICOPTER_SITE} from ${path("src/earth/helicopter/site.ts")};
    export {Vector3} from ${path("node_modules/three/build/three.module.js")};`:null,
}]});
const {output}=await bundle.generate({format:"esm"}); await bundle.close();
const {HelicopterFlight,Ground,HELICOPTER_SITE:site,Vector3}=await import("data:text/javascript;base64,"+Buffer.from(output[0].code).toString("base64"));
function test(fps) {
  let wall=false;
  const solids={query(x,z,r,out) {
    if(!wall)return 0;out[0]={x:site.apronX+2,z:site.apronZ,hx:.3,hz:10,y0:15,y1:80,angle:0};return 1;
  }};
  const ground=new Ground({heightAt:()=>8,normalAt:(_x,_z,out)=>out.set(0,1,0)},solids);
  const h=new HelicopterFlight(ground,solids);
  const keys=new Set(),pressed=new Set();
  const input={down:k=>keys.has(k),justPressed:k=>pressed.has(k),stick:{x:0,y:0},freeLook:false};
  const run=(seconds,...codes)=>{keys.clear(); for(const k of codes) keys.add(k);
    for(let i=0;i<Math.round(seconds*fps);i++){h.update(1/fps,input);pressed.clear();}};
  const tap=k=>{pressed.add(k);run(1/fps);};
  h.place(new Vector3(site.x,8,site.z),site.heading);
  assert.ok(h.safeExit);tap("KeyR");assert.ok(!h.engineOn && h.notice.includes("clearance"));
  run(14.0,"ArrowUp");run(2);assert.ok(h.position.x>site.apronX-1.5);
  const start=h.position.clone();
  tap("KeyR");assert.ok(h.engineOn);run(2);assert.ok(h.rotor>.38&&h.rotor<.55 && h.grounded);
  run(11);assert.ok(h.rotor>.97 && h.grounded && !h.safeExit);
  run(4,"Space");assert.ok(h.agl>11&&h.agl<21 && h.velocity.y>3.5,`climb ${h.agl}`);
  tap("KeyR");assert.ok(h.engineOn);
  run(14);const altitude=h.agl;assert.ok(Math.abs(h.velocity.y)<.07);
  run(3.5,"KeyW");assert.ok(h.position.x-start.x>10 && h.pitch<-.3,"cyclic moves the machine forward");
  run(13);assert.ok(Math.abs(h.velocity.x)<.6 && Math.abs(h.agl-altitude)<.6,"stable hover");
  const heading=h.heading;run(2,"KeyE");assert.ok(h.heading-heading>1);
  run(2,"KeyD");assert.ok(h.bank>.39);
  tap("KeyH");assert.ok(!h.assist);
  const c=h.collective;run(.25,"KeyC");assert.ok(h.collective<c-.042,"manual collective falls");
  tap("KeyH");run(4);run(18,"KeyC");assert.ok(h.grounded && h.damage<.03,`landing ${h.agl}m; damage ${h.damage}`);
  tap("KeyR");assert.ok(!h.engineOn && !h.safeExit);
  run(8);assert.ok(h.safeExit && h.rotor<.04);
  // A notional steel crossbeam crossing the main disk in flight cuts the engine.
  h.place(new Vector3(site.apronX,8,site.apronZ),site.heading);tap("KeyR");run(12);run(3,"Space");wall=true;
  run(.3);assert.ok(!h.engineOn && h.damage===1 && h.notice.includes("Rotor strike"));
  return altitude;
}
const results=[24,60,120].map(test);
assert.ok(Math.max(...results)-Math.min(...results)<.65);
console.log("PASS H4 hangar tow, rotor clearance, spool, powered takeoff, hover braking, cyclic, anti-torque, manual collective, landing and rotor strike at 24/60/120 Hz",results.map(n=>n.toFixed(2)));
