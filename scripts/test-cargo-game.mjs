// Real M11 interactions. Stage the approach and second touchdown to skip the commute and orbit waits.
import assert from "node:assert/strict";
import { open, sleep } from "./chrome.mjs";

const page = await open((process.env.GAME_URL ?? "http://localhost:5198") + "/?bench&mission=m11", {width:960,height:640,maxSeconds:300});
const tap = async key => {
  await page.ev(`__saad.input.press("${key}")`); await sleep(160);
  await page.ev(`__saad.input.release("${key}")`);
};
const wait = (expr,time=35) => page.until(expr,time);
const local = (x,z) => page.ev(`(()=>{const p=bay.model.root.localToWorld(w.position.clone().set(${x},0,${z}));
  p.y=e.world.terrain.heightAt(p.x,p.z)+1e7+.18; const to=bay.model.root.getWorldPosition(w.position.clone()); to.y=p.y; w.astro.place(p,to);})()`);
const approach = id => page.ev(`(()=>{const v=c.fleetCars[${id}]; const p=c.position.clone().set(-1.75,.12,.2).applyQuaternion(v.quaternion).add(v.position);
  p.y+=1e7; const to=v.position.clone(); to.y=p.y; w.astro.place(p,to);})()`);
try {
  await wait("window.__saad?.earthSide?.tele.landed && __saad.earthSide.car?.ready",100);
  await page.ev("Object.assign(window,{e:__saad.earthSide,w:__saad.earthSide.walk,c:__saad.earthSide.car,bay:__saad.earthSide.cargo})");
  await tap("KeyG"); await wait('w.state==="walking"',30);
  await local(4,0); await wait('w.prompt?.text==="Lower vehicle lift"'); await tap("KeyF");
  await wait('bay.state==="down"',17); console.log("PASS original M11 touchdown permits the vehicle lift");
  await page.ev(`(()=>{const p=bay.model.root.localToWorld(c.position.clone().set(0,0,7));
    const d=c.position.clone().set(0,0,-1).applyQuaternion(bay.model.root.getWorldQuaternion(c.quaternion.clone()));
    c.placeAt(p.x,p.z,e.world.terrain.heightAt(p.x,p.z),d.x,d.z);
    c.body.damage=.24; c.body.dents[2]=.19;})()`);
  await approach(0); await wait("w.prompt?.key==='G'"); await tap("KeyG"); await wait('w.state==="driving"');
  await page.ev(`(()=>{ const input=__saad.input; const p=c.position.clone();
    window.__devTick=()=>{const left=bay.model.root.worldToLocal(p.copy(c.position)).z;
      if(left<.52) {input.release("KeyW");input.press("Space");window.__devTick=null;}
      else if(c.body.speed<Math.min(2,.8+left*.24)) input.press("KeyW"); else input.release("KeyW");};
  })()`);
  await wait('c.canLeave && w.prompt?.text==="Park and step clear of the striped deck"',26);
  await tap("KeyG"); await wait('w.state==="walking"'); await page.ev('__saad.input.release("Space")');
  await local(3.5,0); await wait('w.prompt?.text==="Clamp wheels and raise car"'); await tap("KeyF");
  await wait('bay.flightReady && bay.attached && c.suspended',18); assert.equal(await page.ev("e.air.payloadKg"),1720);
  console.log("PASS drove hangar car over lip, parked, stepped clear, restrained 1,720 kg");
  await wait('e.ready',90);
  assert.ok(await page.ev('c.suspended && bay.attached && Math.abs(c.body.damage-.24)<.01'), "car stays on lift when streets finish");
  const other=await page.ev('c.fleetCars.find(v=>v.name==="Grand Central GT").id');
  await approach(other); await wait(`c.pickupNear(w.position)===${other} && w.prompt?.key==='G'`); await tap("KeyG");
  await wait(`w.state==="driving" && c.vehicleId===${other}`); await tap("KeyG"); await wait('w.state==="walking"');
  const second = await page.ev("c.position.toArray()");
  // Exercise the same leave/enter paths used by the atmosphere handoff, turning the returning craft.
  await page.ev(`(()=>{ const p=e.air.position.clone(), q=e.air.quaternion.clone();
    q.premultiply(q.clone().setFromAxisAngle(p.clone().set(0,1,0),.24));
    e.leave(true); e.enter({position:p,quaternion:q,velocity:p.clone().set(0,0,0),gear:true}); })()`);
  await wait('e.tele.landed && w.state==="aboard" && bay.attached',20);
  await tap("KeyG"); await wait('w.state==="walking"',30); await local(4,0); await wait('w.prompt?.text==="Unload secured car"');
  await tap("KeyF"); await wait('bay.state==="down" && !bay.attached',18);
  assert.equal(await page.ev("c.vehicleId"),other);
  assert.ok(await page.ev(`c.position.distanceTo(c.position.clone().fromArray(${JSON.stringify(second)}))<.12`));
  assert.ok(await page.ev("Math.abs(c.fleetCars[0].damage-.24)<.01 && Math.abs(c.fleetCars[0].dents[2]-.19)<.01"));
  await approach(0); await wait("c.pickupNear(w.position)===0"); await tap("KeyG"); await wait('w.state==="driving" && c.vehicleId===0');
  assert.ok(await page.ev("Math.abs(c.body.damage-.24)<.01 && Math.abs(c.body.dents[2]-.19)<.01"));
  await page.ev('__saad.input.press("KeyW")'); await wait("Math.abs(bay.model.root.worldToLocal(c.position.clone()).z)>4",10);
  await page.ev('__saad.input.release("KeyW")');
  assert.deepEqual(page.errors,[]); console.log("PASS picked up a street car, returned from space, unloaded intact hangar car and drove off");
} catch(error) {
  console.error(await page.ev(`typeof bay==="undefined"?{}:({state:bay.state,vehicle:bay.vehicleId,prompt:w.prompt,walk:w.state,car:c.vehicleId,landed:e.tele.landed,local:bay.model.root.worldToLocal(c.position.clone()).toArray(),foot:bay.model.root.worldToLocal(w.position.clone()).toArray(),damage:c.body.damage,speed:c.body.speed,wheels:c.body.grounded,t:w.t,site:document.querySelector(".toast")?.innerText,errors:window.__lastCrash})`));
  throw error;
} finally { await page.close(); }
