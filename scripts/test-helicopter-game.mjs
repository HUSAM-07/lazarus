// Fly the transport in M-11 using its player controls. Skip the walk across the airfield to repeat the test.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { open, sleep } from "./chrome.mjs";

const out = process.env.TEST_OUT ?? join(tmpdir(), "lazarus-helicopter");
mkdirSync(out, {recursive:true});
const page = await open((process.env.GAME_URL ?? "http://localhost:5198") + "/?bench&mission=m11", {width:1440,height:900,maxSeconds:320});
const press = code => page.ev(`__saad.input.press("${code}")`);
const release = code => page.ev(`__saad.input.release("${code}")`);
const tap = async code => { await press(code); await sleep(150); await release(code); };
try {
  await page.until("window.__saad?.earthSide?.tele.landed",140);
  await page.ev("window.e=__saad.earthSide;window.h=e.helicopter;window.f=h.flight;window.w=e.walk;window.squad=h.passengers;");
  await tap("KeyG"); await page.until('w.state==="walking"',35);
  await page.ev(`(()=>{const at=h.door(f.position.clone()); at.addScaledVector(f.position.clone().set(1,0,0).applyQuaternion(f.quaternion),.8);
    at.y+=1e7+.04; const look=f.position.clone();look.y=at.y;w.astro.place(at,look); w.astro.firstPerson=true;})()`);
  await page.until('w.prompt?.text.includes("Black Hawk")',10);
  await page.shot(join(out,"h4-hangar.png"));
  await tap("KeyG"); await page.until('w.state==="helicopter" && h.inside',6);
  await tap("KeyR"); assert.equal(await page.ev("f.engineOn"),false,"roof interlock");
  const start=await page.ev("f.position.x");
  await press("ArrowUp"); await page.until(`f.position.x>${start+34}`,40); await release("ArrowUp");
  await page.until('f.safeExit',6);
  await tap("KeyY"); await page.until('squad.state==="outside"',14);
  assert.equal(await page.ev('squad.outside.mesh.geometry.instanceCount'),6);
  assert.equal(await page.ev('squad.cabin.mesh.geometry.instanceCount'),0);
  await page.shot(join(out,"passengers-on-apron.png"));
  await tap("KeyY"); await page.until('squad.state==="aboard"',14);
  assert.equal(await page.ev('squad.cabin.mesh.geometry.instanceCount'),6);
  await tap("KeyR");
  await page.until("f.engineOn && f.rotor>.86",22);
  await press("Space"); await page.until("f.agl>13",22); await release("Space");
  await tap("KeyG"); assert.equal(await page.ev("w.state"),"helicopter","airborne exit interlock");
  await tap("KeyY"); assert.equal(await page.ev("squad.state"),"aboard");
  await press("KeyX"); await page.until('e.world.scene.getObjectByName("Earth nose pulses").count>0',4); await release("KeyX");
  await tap("KeyV"); await page.until("!h.inside",5);
  await press("KeyW"); await press("KeyE");
  await page.until("Math.abs(f.pitch)>.10 && Math.hypot(f.velocity.x,f.velocity.z)>1.5",8);
  await release("KeyW"); await release("KeyE");
  await sleep(800); await page.shot(join(out,"h4-flight.png"));
  const flight = await page.ev("({agl:f.agl, rotor:f.rotor, heading:f.heading,speed:f.velocity.length(), damage:f.damage})");
  assert.ok(flight.damage===0 && flight.agl>7);
  await tap("KeyV"); await page.shot(join(out,"h4-cockpit.png"));
  await press("KeyC"); await page.until("f.grounded",28); await release("KeyC");
  await page.until("f.velocity.lengthSq()<.14",8); await tap("KeyR"); await page.until("f.safeExit",22);
  // A parked obstacle tightly alongside the door must keep the traveller inside until the exit is clear.
  await page.ev(`(() => {
    const p=h.door(f.position.clone()).addScaledVector(f.position.clone().set(1,0,0).applyQuaternion(f.quaternion),.7);
    const box={x:p.x,z:p.z,hx:.48,hz:1.2,angle:-f.heading,y0:p.y-.05,y1:p.y+2.5};
    window.blockHelicopterDoor=true;
    e.world.solids.add({query(x,z,r,out) {
      if(!window.blockHelicopterDoor || Math.hypot(x-p.x,z-p.z)>r+1.4) return 0;
      out[0]=box; return 1;
    }});
  })()`);
  await tap("KeyG");
  assert.equal(await page.ev("w.state"),"helicopter","obstructed pilot door retains the seated pilot");
  await page.ev("window.blockHelicopterDoor=false");
  await tap("KeyG"); await page.until('w.state==="walking" && w.prompt?.text.includes("Black Hawk")',10);
  assert.equal(await page.ev("f.damage"),0); assert.deepEqual(page.errors,[]);
  console.log("PASS transport passengers, arcade pulse, M-11 hangar boarding, dolly, rotor interlock, takeoff, cyclic, pedals, both cameras, soft touchdown, shutdown and exit",flight,out);
} catch (error) {
  console.error(await page.ev('typeof f==="undefined"?document.body.innerText.slice(-400):({walk:w.state,prompt:w.prompt,position:f.position.toArray(),rpm:f.rotor,rotorOn:f.engineOn,damage:f.damage,agl:f.agl,notice:f.notice,grounded:f.grounded})'));
  await page.shot(join(out,"failed.png"));
  throw error;
} finally { await page.close(); }
