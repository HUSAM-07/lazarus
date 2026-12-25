// Isolate conversation and group travel by staging the parked aircraft on the Times Square pad.
// The full flight from Idlewild is covered by test-rooftop-trip.mjs.
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";

const out=process.env.TEST_OUT ?? join(tmpdir(),"lazarus-passenger-stories");
mkdirSync(out,{recursive:true});
const page=await open((process.env.GAME_URL??"http://localhost:5198")+"/?bench&warp=12",{width:1920,height:1080,maxSeconds:300});
const tap=async key=>{
  await page.ev("__saad.input.press("+JSON.stringify(key)+")");
  await sleep(100);
  await page.ev("__saad.input.release("+JSON.stringify(key)+")");
};
const names=["Nell","Tomas","June","Ellis","Priya","Rafa"];
const lineContains=fragment=>page.until("!document.querySelector('.street-dialogue').hidden && document.querySelector('.street-dialogue').textContent.includes("+JSON.stringify(fragment)+")",8);
try {
  await page.send("Emulation.setFocusEmulationEnabled",{enabled:true});
  await page.send("Page.bringToFront");
  await page.until("window.__saad && !document.querySelector('#menu').classList.contains('hidden')",90);
  // The game and dev module graph otherwise fill Chrome's small default Resource Timing buffer before the first voice loads.
  await page.ev("performance.setResourceTimingBufferSize(8192); performance.clearResourceTimings()");
  // Activate the same menu action without racing its slide-in animation.
  await page.send("Runtime.evaluate",{expression:"document.querySelector('[data-action=rooftop]').click()",userGesture:true});
  await page.until("__saad.earthSide?.walk.state==='helicopter'",120);
  await page.ev(`window.e=__saad.earthSide;window.w=e.walk;window.h=e.helicopter;window.pad=e.world.square.rooftop;
    window.group=h.passengers;h.flight.place(pad.center,pad.heading??-1.0328800388);h.pose(0);
    window.faceActor=id=>{
      const a=group.actors[id],v=a.position.clone().sub(h.flight.position).setY(0).normalize(),p=a.position.clone().addScaledVector(v,1.06);
      p.y=a.position.y+1e7+.03;const target=a.position.clone().setY(p.y);w.astro.place(p,target);w.astro.firstPerson=true;w.astro.camPitch=.14;
    };
    window.stageAt=at=>{const p=at.clone();p.y+=1e7+.04;w.astro.place(p,p.clone().addScalar(1));w.astro.firstPerson=true};`);
  await tap("KeyY");await page.until("group.actors.every(a=>a.phase==='roof')",18);
  await tap("KeyG");await page.until("w.state==='walking'",8);
  for (const [i,name] of names.entries()) {
    await page.ev("faceActor("+i+")");await page.until("(w.prompt?.secondary?.text??w.prompt?.text)?.includes('Talk to "+name+"')",8);
    await tap("KeyE");await lineContains(name);await tap("Digit1");
    await page.until("e.dialogue.asked.has("+i+") && e.streetAudio.voice?.buffer?.duration>25",8);
    const stable=await page.ev("group.actors["+i+"].position.toArray()");await sleep(120);
    assert.deepEqual(await page.ev("group.actors["+i+"].position.toArray()"),stable);
    if (!i) await page.shot(join(out,"conversation-on-roof.png"));
    await tap("Digit2");await tap("KeyE");await page.until("!e.dialogue.active",3);
  }
  const mapNames = new Set();
  for (let i=0;i<22 && mapNames.size<names.length;i++) {
    await tap("KeyU");
    const label=await page.ev("document.querySelector('.player-map span').textContent.split(' · ')[0]");
    if (names.includes(label)) mapNames.add(label);
  }
  assert.equal(mapNames.size,6,"all six can be selected as walking-map destinations");
  // Follow the crew across the bridge and board as in the full-flight regression.
  await page.ev("stageAt(pad.roofApproach)");
  await page.until("group.journey.started",8);
  await page.ev("stageAt(pad.cabin)");
  await page.until("group.actors.every(a=>a.phase==='in lift') && pad.prompt(w.position)?.text==='Ride to Seventh Avenue'",32);
  await tap("KeyF");
  await page.until("pad.cabin.y<pad.center.y-12 && pad.cabin.y>pad.streetDoor.y+18",12);
  assert.ok(await page.ev("group.actors.every(a=>Math.abs(a.position.y-pad.cabin.y)<.15) && Math.abs(w.position.y-pad.cabin.y)<.55"));
  await page.ev("w.astro.camHeading.copy(group.actors[4].position).sub(w.position).setY(0).normalize(); w.astro.camPitch=.13");
  await sleep(120);
  const eyeHeight=await page.ev("e.host.camera.position.y-pad.cabin.y");
  assert.ok(eyeHeight>1.2 && eyeHeight<2.1,"camera rides with the lift at eye height: "+eyeHeight);
  await page.shot(join(out,"crew-riding-lift.png"));
  await page.until("pad.gateOpen('street')",18);
  await page.ev("stageAt(pad.streetDoor)");
  await page.until("group.actors.every(a=>a.phase==='routine')",85);
  for (const [i,name] of names.entries()) {
    await page.ev("faceActor("+i+")");await page.until("(w.prompt?.secondary?.text??w.prompt?.text)?.includes('Talk to "+name+"')",8);
    await tap("KeyE");await lineContains(name);
    assert.equal(await page.ev("document.querySelectorAll('.street-topics kbd').length"),3);
    await tap("Digit3");await page.until("e.streetAudio.voice?.buffer?.duration>25",6);
    if (i===5) await page.shot(join(out,"conversation-on-street.png"));
    await tap("KeyE");
  }
  const recordings=await page.ev("performance.getEntriesByType('resource').filter(r=>r.name.includes('/voices/crew-')).map(r=>r.name.split('/').pop())");
  assert.deepEqual([...new Set(recordings)].sort(),names.map(name=>"crew-"+name.toLowerCase()+".m4a").sort());
  const perf=await page.ev("__bench(90)");
  console.log("Street frame time with six active passengers",perf.total,perf.px);
  assert.deepEqual(page.errors,[]);
  console.log("PASS all six rooftop conversations and decoded voice recordings, shared moving cabin, six city routines and six street follow-ups",out);
} catch(error) {
  console.error(await page.ev("({hud:document.body.innerText.slice(-700),actors:window.group?.actors.map(a=>[a.id,a.phase,a.activity]),prompt:window.w?.prompt})"));
  await page.shot(join(out,"failed.png"));throw error;
} finally {await page.close();}
