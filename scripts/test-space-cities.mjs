// Coming in from space: both cities on the globe, U to choose, down to either, and back out over the one you were in.
import assert from "node:assert/strict";
import {join} from "node:path";
import {open,sleep} from "./chrome.mjs";

const p = await open((process.env.GAME_URL ?? "http://localhost:5198")+"/?mission=free",{width:1440,height:900,maxSeconds:200}), out = process.env.OUT;
const tap = async code => { await p.ev(`i.press("${code}")`); await sleep(140); await p.ev(`i.release("${code}")`); await sleep(260); };
const shot = async name => { if(out) await p.shot(join(out,"space-"+name+".png")); };
const marks = () => p.ev('[...document.querySelectorAll(".city-mark")].map(e=>({name:e.textContent,seen:!e.hidden,on:e.classList.contains("on")}))');
const prompt = () => p.ev('document.querySelector(".hud-prompt").innerText');
/** Put her `alt` m over a point between the cities (0 New York .. 1 Dubai), nose to the globe, falling at `speed`. */
const over = (k,alt,speed) => p.ev(`(()=>{const e=s.earth,V=e.landing.constructor,d=e.landing.clone().multiplyScalar(1-${k}).addScaledVector(e.gulf,${k}).normalize();
  s.flight.reset(e.center.clone().addScaledVector(d,e.radius+${alt}),e.center.clone(),d.clone().multiplyScalar(-${speed}));
  s.camera.position.set(0,24,106).applyQuaternion(s.flight.quaternion).add(s.flight.position);return true})()`);
try {
  await p.until('window.__saad?.craft && !document.getElementById("hud").classList.contains("hidden")',40);
  await p.ev('window.s=__saad;window.i=s.input;true');
  await sleep(1500);
  assert.ok((await marks()).every(m=>!m.seen),"no city names out by the Moon");
  await over(.45,24000,20);
  await sleep(1200);
  let m = await marks();
  assert.ok(m.every(x=>x.seen),"both cities in sight: "+JSON.stringify(m));
  assert.equal(m.find(x=>x.on).name,"New York","the nearer one, unless told");
  assert.match(await prompt(),/Go to Dubai instead/);
  await shot("1-globe");
  await tap("KeyU");
  assert.equal((await marks()).find(x=>x.on).name,"Dubai");
  assert.match(await prompt(),/Go to New York instead/);
  await shot("2-dubai-chosen");
  console.log("PASS both cities on the globe, U chooses");

  // Dive from where she is: the choice counts, not the nearest city.
  await over(.2,9000,600);
  await p.until('s.earthSide?.active',90);
  assert.ok(await p.ev('s.earthSide.world.inDubai'));
  await p.ev('window.e=s.earthSide;true');
  assert.deepEqual(await p.ev('[e.connection.phase,e.connection.leg]'),["cruise","down"]);
  await p.until('e.fx.whiteout===0',12);
  await sleep(1500); await shot("3-fire");
  await p.until('e.air.position.y<9000',60); await shot("4-coast");
  const down = await p.ev(`(()=>{let n=0;while(e.connection.phase==="cruise"&&n++<4000)e.connection.tick(1/60,i);return {phase:e.connection.phase,auto:e.air.autopilot,pos:e.air.position.toArray(),bars:document.getElementById("hud").classList.contains("crossing")}})()`);
  assert.equal(down.phase,"approach"); assert.equal(down.auto,"approach"); assert.equal(down.bars,false);
  await sleep(1500);
  const light = out && await p.shot(join(out,"space-5-dubai.png"));
  if(out) assert.ok(light>40,"daylight over Dubai: "+light);
  console.log("PASS down to Dubai from space",down.pos.map(Math.round));

  // Out again: over Dubai, and from there to New York.
  await p.ev('e.air.autopilot="off";e.air.position.y=32500;e.air.velocity.set(0,300,0);true');
  await p.until('!e.active',15);
  await sleep(500);
  const near = await p.ev('(()=>{const d=s.flight.position.clone().sub(s.earth.center).normalize();return [d.angleTo(s.earth.landing),d.angleTo(s.earth.gulf)]})()');
  console.log("back out",near);
  assert.ok(near[1]<.1,"out over Dubai");
  await over(.9,20000,10); await sleep(900);
  assert.match(await prompt(),/Go to New York instead/);
  await tap("KeyU"); await over(.6,9000,600);
  await p.until('e.active',60);
  assert.equal(await p.ev('e.world.inDubai'),false);
  assert.equal(await p.ev('e.connection.phase'),"idle");
  await sleep(2500); await shot("6-new-york");
  assert.ok(await p.ev('e.world.city.object.visible && !e.world.scene.getObjectByName("Dubai landmarks").visible'));
  assert.deepEqual(p.errors,[]);
  console.log("PASS back to space and down to New York");
} catch(error) { console.error("FAIL",error, await prompt().catch(()=>"")); await shot("fail"); process.exitCode=1; }
finally { await p.close(); }
