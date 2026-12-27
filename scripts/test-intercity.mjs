// Both ways between the cities, in the real game. The long stretches run at
// 60 Hz without drawing the intermediate frames. The controllers still fly.
import assert from "node:assert/strict";
import {open,sleep} from "./chrome.mjs";

const direct = process.argv.includes("--from-dubai");
const url = (process.env.GAME_URL ?? "http://localhost:5198") + "/play/?mission=" + (direct ? "dubai" : "intercity");
const p = await open(url,{width:1280,height:800,maxSeconds:225});
const tap = async code => {
  await p.ev(`i.press("${code}")`); await sleep(140);
  await p.ev(`i.release("${code}")`); await sleep(80);
};
const route = async dubai => {
  await p.until('e.connection.phase==="cruise"',60);
  await sleep(500);
  assert.equal(await p.ev('document.querySelector(".route").hidden'),false);
  // The whole way at 60 Hz without drawing: no step may be anything but the speed she flies at, no camera cut, no jerk of the nose.
  const way=await p.ev(`(()=>{
    const c=e.connection,cuts=e.air.view.cuts,V=e.air.position.constructor,was=new V(),nose=new V(),old=new V();
    let frames=0,slip=0,turn=0,swaps=0,pull=0,top=0,city=e.world.inDubai;const speed=new V();
    was.copy(e.air.position);old.set(0,0,-1).applyQuaternion(e.air.quaternion);speed.copy(e.air.velocity);
    while(c.phase==='cruise'&&frames++<14000){
      const held=c.leg==='over';
      c.tick(1/60,i);
      nose.set(0,0,-1).applyQuaternion(e.air.quaternion);
      if(e.world.inDubai!==city){city=e.world.inDubai;swaps++;}
      else if(!held)slip=Math.max(slip,e.air.position.distanceTo(was.addScaledVector(e.air.velocity,1/60)));
      turn=Math.max(turn,nose.angleTo(old)*60);pull=Math.max(pull,speed.distanceTo(e.air.velocity)*60);top=Math.max(top,e.air.position.y);
      was.copy(e.air.position);old.copy(nose);speed.copy(e.air.velocity);
    }
    return {seconds:frames/60,slip,turn,pull,top,swaps,cuts:e.air.view.cuts-cuts,phase:c.phase,fade:e.world.clouds.fade,film:__saad.chase.film.weight,hidden:document.querySelector('.route').hidden};
  })()`);
  console.log("flight",way);
  assert.equal(way.phase,"approach");
  assert.equal(way.cuts,0);assert.equal(way.swaps,1);
  assert.ok(way.slip<3&&way.turn<0.5,JSON.stringify(way));
  assert.ok(way.top<34000&&way.fade===1&&way.film===0&&way.hidden);
  await p.until(`e.world.inDubai===${dubai} && e.air.autopilot==="approach"`,10);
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
  if (direct) {
    assert.deepEqual(await p.ev("[e.world.inDubai,e.world.ready]"),[true,false]);
    await tap("KeyI");
    await route(false);
    assert.ok(await p.ev("e.ready && e.world.street.object.visible"));
    assert.deepEqual(p.errors,[]);
    console.log("PASS first visit to New York starting with only Dubai loaded");
  } else {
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
    console.log("PASS unbroken flight, crew ramp, region after orbit handoff, return and climb cancellation");
  }
} finally { await p.close(); }
