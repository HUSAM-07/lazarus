// Exercise both region switches in the real cockpit. Run the long descents at
// 60 Hz without drawing the intermediate frames. The controller still flies.
import assert from "node:assert/strict";
import {open,sleep} from "./chrome.mjs";

const url = (process.env.GAME_URL ?? "http://localhost:5198") + "/?mission=intercity";
const p = await open(url,{width:1280,height:800,maxSeconds:225});
const tap = async code => {
  await p.ev(`i.press("${code}")`); await sleep(140);
  await p.ev(`i.release("${code}")`); await sleep(80);
};
const route = async dubai => {
  await p.until('e.connection.phase==="cruise"',38);
  await sleep(500);
  assert.equal(await p.ev('document.querySelector(".route-chart").hidden'),false);
  await tap("KeyI");
  await p.until(`e.world.inDubai===${dubai} && e.air.autopilot==="approach"`,40);
  await sleep(900);
  const landing=await p.ev(`(()=>{
    let frames=0;
    while(!e.tele.landed && e.air.autopilot==='approach' && frames++ < 16000)e.air.update(1/60,i);
    return {down:e.tele.landed, miss:e.toField, frames, pos:e.air.position.toArray(), car:e.car.position.toArray()};
  })()`);
  assert.ok(landing.down && landing.miss<2,JSON.stringify(landing));
  assert.ok(Math.abs(landing.car[0]-(dubai?2355:6764))<1);
  await p.until('e.connection.phase==="idle" && e.tele.landed');
  assert.equal(await p.ev('e.world.scene.getObjectByName("Dubai landmarks").visible'),dubai);
  assert.equal(await p.ev('e.world.city.object.visible'),!dubai);
  console.log("PASS automatic arrival",dubai?"Dubai":"Idlewild",landing);
};
try {
  await p.until('window.__saad?.earthSide?.active',110);
  await p.ev('window.e=__saad.earthSide;window.i=__saad.input;true');
  await route(true);
  await tap("KeyG");
  await p.until('e.walk.state==="walking"',30);
  await p.until('document.querySelector(".player-map").textContent.includes("Airport GT")',4);
  await tap("KeyG");
  await p.until('!e.walk.active && e.cargo.flightReady',30);
  await sleep(2300);
  // Preserve a Gulf vehicle and field when the planet hands the player to
  // the orbital renderer. Repeat entry at the same spot to skip the coast.
  const reentry = await p.ev(`(()=>{
    const at={position:e.air.position.clone(),quaternion:e.air.quaternion.clone(),velocity:e.air.velocity.clone(),gear:true};
    e.leave(true);__saad.goDown(at);
    return [e.world.inDubai,e.car.position.x,e.world.ground.height.region];
  })()`);
  assert.deepEqual(reentry,[true,2355,"dubai"]);
  await p.until("e.tele.landed",7);
  await tap("KeyI");
  await route(false);
  await tap("KeyI");
  await p.until('e.connection.phase==="climb"',4);
  await tap("KeyI");
  assert.equal(await p.ev('e.connection.phase'),"idle");
  assert.deepEqual(p.errors,[]);
  console.log("PASS map, crew ramp, region after orbit handoff, return and climb cancellation");
} finally { await p.close(); }
