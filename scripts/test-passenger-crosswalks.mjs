// Real plan, signals, vehicle paths and journey phases. Stage one moving car to cover a turn which is already underway.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

const source = p => JSON.stringify(fileURLToPath(new URL("../src/earth/"+p, import.meta.url)));
const entry = `
  export { planStreets } from ${source("city/streets.ts")};
  export { Signals } from ${source("street/signals.ts")};
  export { Traffic } from ${source("street/traffic.ts")};
  export { Crosswalks } from ${source("street/crosswalks.ts")};
  export { buildNetwork } from ${source("street/network.ts")};
  export { BARISTA } from ${source("square/plan.ts")};
  export { Rooftop } from ${source("square/rooftop.ts")};
  export { PassengerJourney, makePassenger } from ${source("helicopter/journey.ts")};
`;
const bundle = await rolldown({input:"data",plugins:[{name:"fixture",resolveId:id=>id==="data"?id:null,load:id=>id==="data"?entry:null}]});
const code = (await bundle.generate({format:"esm"})).output[0].code;
const {planStreets,Signals,Traffic,Crosswalks,buildNetwork,BARISTA,Rooftop,PassengerJourney,makePassenger} =
  await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const breathe=async()=>{}, plan=await planStreets(breathe), signals=new Signals(plan), height={heightAt:()=>4};
const net=await buildNetwork(plan,signals,{height,breathe}), traffic=new Traffic(net,signals,plan.chains.length,4500);
let t=0;
const crossings=new Crosswalks(signals,traffic,height,()=>t,BARISTA);
const roof=new Rooftop();
roof.host={y1:110};roof.height=110;roof.center.y=roof.roofDoor.y=roof.roofApproach.y=110.14;roof.streetDoor.y=4.19;roof.reset();
const actors=Array.from({length:6},(_,i)=>makePassenger(i)), paths={streetY:()=>4.19,route:(_,to)=>[to.clone()]};
const journey=new PassengerJourney(roof,actors,paths,[],crossings);
const routes=journey.rows.map(r=>r.points.filter(p=>p.crossing).map(p=>p.crossing));
assert.deepEqual(routes.map(r=>r.length),[1,2,2,2,2,1]);
assert.deepEqual(new Set(routes.flatMap(route=>route.map(({zebra})=>plan.chains[zebra.id>>1].name))), new Set(["Broadway","46th Street","48th Street"]));

const leg=routes.flat().find(r=>r.zebra.phase===0 && net.zebra.includes(r.zebra.id));
assert.ok(leg,"an avenue crossing shared with a turning path");
const z=leg.zebra, pace=1.19;
const cycle=(u)=>{t=120-signals.offset[z.node]+u;};
cycle(5);
assert.equal(crossings.enter(0,leg,pace),false,"held at DON’T WALK");
cycle(35.5);
traffic.after[z.id]=t+1;
assert.equal(crossings.enter(0,leg,pace),false,"a previously reserved turn gets through");
traffic.after[z.id]=0;
// A vehicle in the marked crossing or about to enter must clear before anybody steps off.
traffic.near=(_x,_z,_r,out)=>{
  out[0]={x:z.x-z.tx*8,z:z.z-z.tz*8,y:4,angle:Math.atan2(-z.tz,z.tx),hx:2,hz:1,speed:7};
  return 1;
};
assert.equal(crossings.enter(0,leg,pace),false);
traffic.near=()=>0;
t+=.3;assert.ok(crossings.enter(0,leg,pace));
assert.ok(crossings.enter(0,leg,pace));
const sum=()=>traffic.crossing.reduce((a,b)=>a+b,0);
assert.equal(sum(),1,"reserve a walker once");
const turn=Array.from(net.zebra).findIndex(id=>id===z.id);
assert.ok(turn>=net.lanes);
const centre=leg.entry.clone().lerp(leg.exit,.5);
const movingLane=net.zebraAt[turn];
centre.x=z.x-z.tz*movingLane;centre.z=z.z+z.tx*movingLane;
crossings.move(0,centre);
assert.ok(traffic.walked(net.zebra[turn], movingLane),"a real turning vehicle sees this passenger across its lane");
crossings.leave(0);
assert.equal(sum(),0);
cycle(40.5);
assert.equal(crossings.enter(0,leg,1.04),false,"slow walkers wait if they would be in a running lane when green returns");

// All six leave the same street door and walk their actual stop sequence, spanning multiple signal cycles.
delete traffic.near;
await traffic.fill(breathe);
journey.departed=true;
for(const row of journey.rows) {
  row.stage="city";row.actor.phase="street";row.actor.position.copy(roof.streetDoor);
}
const starts=Array(6).fill(0), previous=Array(6).fill(false), nearby=[];
let waited=false, activeSlots=0;
for(let i=0;i<6000;i++,t+=.1){
  traffic.update(t,roof.streetDoor);
  journey.tick(.1,undefined,null);
  for(const a of actors) {
    const crossing=a.phase==="crossing";
    if(crossing&&!previous[a.id])starts[a.id]++;
    if(crossing){
      const count=traffic.near(a.position.x,a.position.z,2,nearby);
      for(let k=0;k<count;k++){
        const v=nearby[k],dx=a.position.x-v.x,dz=a.position.z-v.z,co=Math.cos(v.angle),sn=Math.sin(v.angle);
        const overlapping=Math.abs(dx*co-dz*sn)<v.hx+.18 && Math.abs(dx*sn+dz*co)<v.hz+.18 && Math.abs(a.position.y-v.y)<2;
        assert.ok(!overlapping,`Passenger ${a.id} entered the body of vehicle ${v.id}`);
      }
    }
    previous[a.id]=crossing;
    if(a.activity==="waiting for a safe walk signal")waited=true;
  }
  const expected=actors.filter(a=>a.phase==="crossing").length;
  assert.equal(sum(),expected);activeSlots=Math.max(activeSlots,expected);
  if(actors.every(a=>a.phase==="routine"))break;
}
assert.ok(waited && activeSlots>0);
assert.deepEqual(actors.map(a=>a.phase),Array(6).fill("routine"));
assert.deepEqual(starts,[1,2,2,2,2,1]);
traffic.near=()=>0;
cycle(35.3);assert.ok(crossings.enter(1,leg,1.35));
journey.dispose();assert.equal(sum(),0,"interrupting a trip releases its traffic reservation");
console.log("PASS six passengers, ten signalled street crossings, delayed turns, lane occupancy and reset");
