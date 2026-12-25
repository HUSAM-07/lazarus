// Exercise callers at the other landing and a destroyed host using the real roof, lift and world solids.
import assert from "node:assert/strict";
import { open } from "./chrome.mjs";

const origin=process.env.GAME_URL??"http://localhost:5198";
const page=await open(origin+"/earth-lab.html?only=light,terrain,city,square,street",{width:1100,height:720,maxSeconds:180});
try {
  await page.until("window.__lab?.ready",120);
  await page.ev(`(async()=>{
    const world=__lab.world, roof=world.square.rooftop;
    const {HELIPAD}=await import('/src/earth/square/rooftop.ts');
    const {createHelicopterModel}=await import('/src/earth/helicopter/model.ts');
    const {Passengers}=await import('/src/earth/helicopter/passengers.ts');
    const craft=createHelicopterModel();world.scene.add(craft.object);
    const q=craft.object.quaternion.set(0,Math.sin(-HELIPAD.heading/2),0,Math.cos(-HELIPAD.heading/2));
    craft.update(0,{x:roof.center.x,y:roof.center.y,z:roof.center.z,quaternion:q,rpm:0,groundSpeed:0});
    const crew=new Passengers(craft,world.scene,world.ground,world.solids,false);
    crew.setDestination(roof);
    window.rig={roof,crew,land:()=>{
      crew.reset();roof.reset();crew.toggle(true,roof.center.y);
      for(let i=0;i<170;i++)crew.tick(.1);
    },advance:(p,done,limit=650)=>{
      for(let i=0;i<limit;i++){const dy=roof.advance(.1,p);if(p)p.y+=dy;crew.tick(.1,p);if(done())return true;}return false;
    }};
  })()`);
  const emptyCall=await page.ev(`(()=>{
    const {land,advance,roof,crew}=rig;land();
    const before=crew.actors.map(a=>a.position.clone()),street=roof.streetDoor.clone(),top=roof.roofDoor.clone();
    return crew.actors.every(a=>a.phase==="roof")&&roof.operate(street)&&advance(street,()=>roof.gateOpen("street"))&&
      crew.actors.every((a,i)=>before[i].equals(a.position))&&roof.operate(top)&&advance(top,()=>roof.gateOpen("roof"));
  })()`);
  assert.ok(emptyCall,"The street caller must be able to fetch and return an empty lift while the crew remains on the roof.");

  const partial=await page.ev(`(()=>{
    const {land,advance,roof,crew}=rig;land();
    const player=roof.cabin.clone(),street=roof.streetDoor.clone(),roofDoor=roof.roofDoor.clone();
    const phase=p=>crew.actors.filter(a=>a.phase===p).length;
    const split=advance(player,()=>phase("in lift")>0&&phase("boarding lift")>0);
    const call=roof.operate(street);
    const arrived=advance(street,()=>roof.gateOpen("street")&&!phase("in lift")&&!crew.actors.some(a=>a.activity==="leaving the lift"));
    const left=phase("waiting"),inCity=crew.actors.filter(a=>a.position.y<roof.streetDoor.y+2).length;
    const recall=roof.operate(roofDoor)&&advance(roofDoor,()=>roof.gateOpen("roof"));
    const joined=advance(player,()=>phase("in lift")===left);
    const secondTrip=roof.operate(player)&&advance(player,()=>roof.gateOpen("street")&&crew.actors.every(a=>a.phase==="street"||a.phase==="routine"));
    return {split,call,arrived,left,inCity,recall,joined,secondTrip};
  })()`);
  assert.ok(partial.split&&partial.call&&partial.arrived&&partial.inCity>0&&partial.left>0&&partial.left+partial.inCity===6,JSON.stringify(partial));
  assert.ok(partial.recall&&partial.joined&&partial.secondTrip,JSON.stringify(partial));

  const damage=await page.ev(`(()=>{
    const {land,advance,roof,crew}=rig;land();
    const player=roof.cabin.clone(),street=roof.streetDoor.clone();
    advance(player,()=>crew.actors.some(a=>a.phase==="in lift")&&crew.actors.some(a=>a.phase==="boarding lift"));
    roof.operate(street);
    advance(street,()=>roof.gateOpen("street")&&!crew.actors.some(a=>a.phase==="in lift"||a.activity==="leaving the lift"));
    const residents=crew.actors.filter(a=>a.position.y<roof.streetDoor.y+2);
    const positions=residents.map(a=>a.position.clone());
    const oldHeight=roof.host.y1;roof.host.y1-=10;
    advance(street,()=>residents.every((a,i)=>a.position.distanceTo(positions[i])>2),200);
    const result={haveResidents:residents.length,dispersed:residents.every((a,i)=>a.position.distanceTo(positions[i])>2),
      retired:crew.actors.filter(a=>a.phase==="unavailable").length,visible:crew.outside.mesh.geometry.instanceCount};
    roof.host.y1=oldHeight;return result;
  })()`);
  assert.ok(damage.haveResidents>0&&damage.dispersed&&damage.retired+damage.haveResidents===6&&damage.visible===damage.haveResidents,JSON.stringify(damage));
  const earlyLoss=await page.ev(`(()=>{
    const {roof,crew}=rig;crew.reset();roof.reset();
    const signal=crew.signal();crew.tick(.425);
    const raised=crew.actors.map((_,i)=>crew.cabin.data[i*8+7]>1.4);
    crew.toggle(true,roof.center.y);crew.tick(2.2);
    const outsideSignal=crew.signal(),height=roof.host.y1;
    roof.host.y1-=10;crew.tick(.1);
    const cleared=crew.actors.every(a=>a.phase==="unavailable")&&crew.outside.mesh.geometry.instanceCount===0;
    roof.host.y1=height;return {signal,raised,outsideSignal,cleared};
  })()`);
  assert.deepEqual(earlyLoss,{signal:true,raised:[false,false,false,true,false,true],outsideSignal:false,cleared:true});
  assert.deepEqual(page.errors,[]);
  console.log("PASS abandoned roof, remote call during boarding, two occupied trips and destroyed host",partial,damage);
} finally {await page.close();}
