import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

const files=["dubai/rover","dubai/motorways","dubai/corridors","dubai/layout","dubai/landmarkAirport","dubai/landmarkKit","city/solids","dubai/city","dubai/streets"];
const entry=files.map(f=>"export * from "+JSON.stringify(resolve("src/earth",f+".ts"))+";").join("\n");
const b=await rolldown({input:"trip",logLevel:"silent",plugins:[{name:"drive",resolveId:id=>id==="trip"?id:null,load:id=>id==="trip"?entry:null}]});
const source=(await b.generate({format:"esm"})).output[0].code;
await b.close();
const {Rover,motorways,corridors,expressDeck,mainlandHeight,airfield,Batch,SolidGrid,forRoads,Streets,station}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const land=new SolidGrid(),roads=[];
airfield(new Batch(),new Batch(),land);
land.build();forRoads(r=>roads.push(r));
const streets=new Streets(roads);
const heightAt=(x,z)=>Math.max(mainlandHeight(x,z),streets.level(x,z));
const traffic=await motorways({quality:"low",breathe:async()=>{}});
const ctx={height:{heightAt},solids:{
  deckAt:(x,z,y)=>Math.max(land.deckAt(x,z,y),expressDeck(x,z,y)),
  query:(...a)=>traffic.query(...a,land.query(...a)),
}};
const buttons=new Set(),presses=new Set();
const input={down:(...keys)=>keys.some(k=>buttons.has(k)),justPressed:k=>presses.delete(k),usePad(){},pad:{x:0}};
for(const r of corridors){
  let grade=0;
  for(let i=1;i<r.path.length;i++){
    const a=r.path[i-1],b=r.path[i];
    grade=Math.max(grade,Math.abs(b.y-a.y)/(b.s-a.s));
    for(const d of [-1,1]){
      const p=station(r,(a.s+b.s)/2,d*(r.width-2));
      const y=expressDeck(p.x,p.z,p.y+.5);
      assert(y>=p.y-.12,r.id+" gap at "+p.x+" "+p.z);
    }
  }
  console.log(r.id,Math.round(r.length),"m",Math.round(grade*100),"%");
  assert(grade<.105,"too steep");
}

const patrol=new Rover(ctx,"patrol");
for(const start of ["airport","highway","dunes"]){
  patrol.board(true);
  if(start==="highway")patrol.startHighway();
  if(start==="dunes")patrol.route.select(patrol.position,1);
  presses.add("KeyT");
  let peak=0,seconds=0;
  for(let i=0;i<30*900;i++){
    if(i%5===0)traffic.update({camera:{position:patrol.position},time:i/30+375});
    patrol.tick(1/30,input);
    peak=Math.max(peak,patrol.velocity.length());seconds=i/30;
    if(!patrol.route.active)break;
  }
  const p=patrol.position,r=patrol.route;
  console.log(start,Math.round(seconds),"s",Math.round(peak*3.6),"km/h",p.toArray(),r.index,Math.round(r.remaining),patrol.status);
  assert(r.remaining<9&&peak>25&&!r.active,start+" cruise failed");
  presses.add("KeyG");
  const exit=patrol.tick(1/30,input);
  assert(exit&&patrol.prompt(exit).includes("Nissan Patrol"));
  patrol.board(false);
  assert(patrol.position.distanceTo(exit)<3);
}
const buggy=new Rover(ctx,"buggy");
buggy.board(true);buttons.add("KeyW");
let maxAir=0,maxHeight=0;
for(let i=0;i<60*75;i++){
  buggy.tick(1/60,input);
  maxAir=Math.max(maxAir,buggy.agl);maxHeight=Math.max(maxHeight,buggy.position.y);
  assert(buggy.position.y>=heightAt(buggy.position.x,buggy.position.z)-.09);
}
console.log("Dune crossing",buggy.position.toArray(),"highest",maxHeight,"air",maxAir);
assert(buggy.position.x>13900&&maxHeight>23&&maxAir<7);
buttons.clear();buttons.add("Space");
for(let i=0;i<250;i++)buggy.tick(1/60,input);
assert(buggy.velocity.length()<1);
presses.add("KeyG");const exit=buggy.tick(1/60,input);
assert(exit&&buggy.prompt(exit).includes("buggy"));
buggy.dispose();patrol.dispose();traffic.dispose();
console.log("PASS grades, deck continuity, departures, sand, braking, exit & return");
