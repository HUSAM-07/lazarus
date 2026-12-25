// Stage a walker on the city roof, then take the real bridge/lift/sidewalk route in both directions using player controls.
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {open,sleep} from "./chrome.mjs";

const out=process.env.TEST_OUT ?? join(tmpdir(),"meridian-roof");mkdirSync(out,{recursive:true});
const page=await open((process.env.GAME_URL??"http://localhost:5198")+"/?bench&mission=m11",{width:1100,height:720,maxSeconds:260});
const tap=async key=>{await page.ev(`__saad.input.press("${key}")`);await sleep(140);await page.ev(`__saad.input.release("${key}")`);};
const until=(q,t=20)=>page.until(q,t);
const walkTo=async(name)=>{
  await page.ev(`(()=>{const target=r.${name}.clone(),v=w.position.clone(),i=__saad.input;
    window.pathDone=false;window.__devTick=()=>{v.subVectors(target,w.position).setY(0);
      if(v.length()<.23){i.release("KeyW");window.pathDone=true;window.__devTick=null;return;}
      w.astro.camHeading.copy(v.normalize());i.press("KeyW");
    }})()`);
  await until("window.pathDone",17);
};
try {
  await until('window.__saad?.earthSide?.tele.landed && __saad.earthSide.world.square.rooftop.available',100);
  await page.ev("window.e=__saad.earthSide;window.w=e.walk;window.r=e.world.square.rooftop");
  await tap("KeyG");await until('w.state==="walking"',32);
  await page.ev(`(()=>{const p=r.center.clone();p.y+=1e7+.04;const to=r.roofApproach.clone();to.y=p.y;
    w.astro.place(p,to);w.astro.firstPerson=true;w.astro.camPitch=.06;})()`);
  await until("Math.abs(w.position.y-r.center.y)<.15");
  const host=await page.ev("({pad:r.center.toArray(),street:r.streetDoor.toArray(),radius:r.radius,travel:r.center.y-r.streetDoor.y})");
  assert.ok(host.travel>110 && host.travel<124);
  await walkTo("roofApproach");await walkTo("roofDoor");await walkTo("cabin");
  await until('w.prompt?.text==="Ride to Seventh Avenue"');
  await page.shot(join(out,"roof-lift.png"));await tap("KeyF");
  await until("r.cabin.y<r.center.y-18",20);
  assert.ok(await page.ev("Math.abs(w.position.y-r.cabin.y)<.2"));
  await until('w.prompt?.text==="Ride to the helipad"',50);
  await walkTo("streetDoor");assert.ok(await page.ev("Math.abs(w.position.y-r.streetDoor.y)<.32"));
  await page.shot(join(out,"seventh-avenue.png"));
  await walkTo("cabin");await until('w.prompt?.text==="Ride to the helipad"');await tap("KeyF");
  await until('w.prompt?.text==="Ride to Seventh Avenue"',55);
  await walkTo("roofDoor");await walkTo("roofApproach");await walkTo("center");
  assert.ok(await page.ev("Math.abs(w.position.y-r.center.y)<.2"));
  // Inspect the actual fitted touchdown surface, including all three real tyre positions.
  assert.ok(await page.ev(`(()=>{const p=r.center.clone(),hit={kind:"paved",normal:p.clone(),y:0};
    for(const [x,z] of [[0,0],[-1.71,-1.18],[1.71,-1.18],[0,6.65]]){
      const g=e.world.ground.at(p.x+x,p.z+z,p.y-.5,hit);if(Math.abs(g.y-p.y)>.025)return false;
    }return true;})()`));
  await page.shot(join(out,"helipad.png"));assert.deepEqual(page.errors,[]);
  console.log("PASS marked city roof, real bridge footing, F lift, rider height, Seventh Avenue sidewalk and roof return",host,out);
} catch(error){
  console.error(await page.ev('typeof r==="undefined"?{}:({p:w.position.toArray(),roof:r.center.toArray(),cab:r.cabin.toArray(),state:w.state,prompt:w.prompt,phase:r.phase,stop:r.stop,available:r.available,doors:r.doorOpen})'));
  await page.shot(join(out,"failed.png"));throw error;
} finally {await page.close();}
