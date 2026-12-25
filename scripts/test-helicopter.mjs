// Utility transport flight envelope: start interlock, roll-out, governor, hover hold, coordinated controls and return to the wheels.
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
console.log("PASS transport hangar tow, rotor clearance, spool, powered takeoff, hover braking, cyclic, anti-torque, manual collective, landing and rotor strike at 24/60/120 Hz",results.map(n=>n.toFixed(2)));

function transportEnvelope(hz) {
  const box={x:7300,z:2100,hx:22,hz:18,y0:8,y1:124,angle:0};
  let beam;
  const solids={query(x,z,r,out){
    let n=0;
    if(Math.abs(x-box.x)<=box.hx+r && Math.abs(z-box.z)<=box.hz+r)out[n++]=box;
    if(beam && Math.abs(x-beam.x)<=r+beam.hx && Math.abs(z-beam.z)<=r+beam.hz)out[n++]=beam;
    return n;
  }};
  const floor=new Ground({heightAt:()=>8,normalAt:(_x,_z,v)=>v.set(0,1,0)},solids);
  const h=new HelicopterFlight(floor,solids);
  const keys=new Set();
  let edge="";
  const input={down:k=>keys.has(k),justPressed:k=>edge===k,stick:{x:0,y:0},freeLook:false};
  const step=(sec,...buttons)=>{keys.clear();for(const k of buttons)keys.add(k);for(let i=0;i<Math.round(sec*hz);i++){h.update(1/hz,input);edge="";}};
  h.place(new Vector3(box.x,box.y1,box.z+box.hz-2),0);
  step(.3);assert.equal(h.supportedWheels,2,"tail wheel has no roof beneath it");
  assert.ok(!h.safeExit,"two wheels cannot approve a pilot exit");
  edge="KeyR";step(.12);assert.ok(!h.engineOn);
  h.place(new Vector3(box.x,box.y1,box.z),0);
  step(.5);assert.equal(h.supportedWheels,3);assert.ok(h.safeExit);
  beam={x:box.x+.39,z:box.z+9.89,hx:.15,hz:.12,y0:box.y1+4,y1:box.y1+4.2,angle:0};
  edge="KeyR";step(.12);assert.ok(!h.engineOn && h.notice.includes("clearance"),"tail rotor catches the beam beyond the main disk");
  beam.x+=.83;
  edge="KeyR";step(.12);assert.ok(h.engineOn,"a nearby beam parallel to the tail disk remains clear");
  beam=undefined;
  h.place(new Vector3(box.x,box.y1,box.z),0);
  // A power-off hard landing must register impact even when the gear hits the roof first.
  h.position.y+=7;h.grounded=false;h.velocity.y=-9;step(2);
  assert.ok(h.grounded && h.damage===1 && h.notice.includes("Hard landing"));
  h.place(new Vector3(box.x,box.y1,box.z),0);
  edge="KeyR";step(12);step(4,"Space");
  for(let n=0;n<hz*20 && !h.grounded;n++)step(1/hz,"KeyC");
  assert.ok(h.grounded && h.supportedWheels===3);
  step(1);edge="KeyR";step(10);
  assert.ok(h.safeExit && h.agl<.02,"releasing descent on the contact tick leaves all wheels planted during shutdown");
  h.place(new Vector3(site.apronX,8,site.apronZ),site.heading);
  edge="KeyR";step(12);step(30,"Space");step(100,"KeyW");
  const cruise=Math.hypot(h.velocity.x,h.velocity.z),predicted=h.stoppingDistance;
  const brakingStart=h.position.clone();step(25);
  const braking=h.position.distanceTo(brakingStart);
  assert.ok(cruise>68 && cruise<100,"sustained fictional transport cruise");
  assert.ok(braking>60 && braking<=predicted,"hover assist stops within the displayed approach distance");
  assert.ok(Math.hypot(h.velocity.x,h.velocity.z)<.1);
  const cruiseHeight=h.position.y;
  edge="KeyT";step(11);
  assert.ok(h.cruiseTrim && h.velocity.x>39,"trim accelerates from hover without sustained cyclic");
  step(65);assert.ok(Math.abs(h.velocity.x-74)<1 && Math.abs(h.position.y-cruiseHeight)<.45);
  const heading=h.heading;
  step(8,"KeyD");
  const lateral=h.velocity.x*Math.cos(h.heading)+h.velocity.z*Math.sin(h.heading);
  assert.ok(h.heading-heading>.40 && Math.abs(lateral)<2.5,"bank turns the nose with the flight path");
  assert.ok(Math.abs(h.position.y-cruiseHeight)<1.5,"collective supports the banking transport");
  step(12);
  const trimStart=h.position.clone(),trimPrediction=h.stoppingDistance;
  const startSpeed=h.velocity.length();edge="KeyT";step(1/hz);
  assert.ok(!h.cruiseTrim && Math.abs(h.velocity.length()-startSpeed)<.20,"trim release preserves momentum");
  step(32);
  const trimStop=h.position.distanceTo(trimStart);
  assert.ok(h.velocity.length()<.1 && trimStop<=trimPrediction && Math.abs(h.position.y-cruiseHeight)<.7,"centering the controls flares to a level hover");
  edge="KeyT";step(45);edge="KeyT";input.stick.y=.75;step(3);
  assert.ok(h.pitch<-.24,"partial forward mouse cyclic retains forward pitch at speed");
  input.stick.y=0;step(30);
  edge="KeyT";step(2);step(.16,"KeyS");assert.ok(!h.cruiseTrim,"aft cyclic cancels cruise");
  edge="KeyT";step(2);edge="KeyH";step(.10);assert.ok(!h.cruiseTrim && !h.assist);
  edge="KeyT";step(.1);assert.ok(!h.cruiseTrim,"manual collective cannot accidentally arm cruise");
  const slope=new Ground({heightAt:(_x,z)=>8+.075*(z-site.apronZ),normalAt:(_x,_z,v)=>v.set(0,1,-.075).normalize()},solids);
  const graded=new HelicopterFlight(slope,solids);
  graded.place(new Vector3(site.apronX,8,site.apronZ),0);
  for(let n=0;n<hz*2;n++)graded.update(1/hz,null);
  assert.ok(graded.safeExit && Math.abs(graded.pitch+Math.atan(.075))<.005,"gear settles on a gentle incline");
  return {hz,cruise:cruise.toFixed(1),braking:braking.toFixed(1),predicted:predicted.toFixed(1),trimBrake:trimStop.toFixed(1)};
}
console.log("PASS transport cruise, braking estimate, three-wheel roof support and hard impact", [24,60,120].map(transportEnvelope));
