import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";

const app = await rolldown({input:"routes",plugins:[{
  name:"routes",resolveId:id=>id==="routes"?id:null,
  load:id=>id==="routes"?`export * from ${JSON.stringify(resolve("src/earth/dubai/navigation.ts"))};
    export * from ${JSON.stringify(resolve("src/earth/dubai/sites.ts"))};`:null,
}]});
const code=(await app.generate({format:"esm"})).output[0].code;
await app.close();
const {DubaiNavigation,DXB_CAR,DUBAI_SITES,COURTS} = await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
for (const mapped of [false,true]) {
const roads = new DubaiNavigation(mapped ? {} : undefined), path = [];
for(const goal of [...DUBAI_SITES.slice(0,-1),...COURTS]) {
  const d = roads.route(DXB_CAR,goal,path);
  assert.ok(d>0 && d<21000, goal.name+" must be reachable from the car bay");
  assert.ok(path.length>16);
  const last = {x:path.at(-2),z:path.at(-1)};
  const remaining = Math.hypot(last.x-goal.x,last.z-goal.z);
  console.log(goal.name,"route",Math.round(d),"m, drop-off",Math.round(remaining),"m from centre");
  if(COURTS.includes(goal)){
    assert.ok(remaining<=18.1);
    assert.ok(Math.hypot(path.at(-4)-last.x,path.at(-3)-last.z)<20, "short exit onto boulevard");
  }
  assert.ok(remaining < (goal.x===0?308:200));
  const back = roads.route(last,DUBAI_SITES.at(-1),path);
  assert.ok(back>0 && back<21000 && Math.abs(path.at(-1)-DXB_CAR.z)<1,goal.name+" return");
}
assert.equal(roads.route({x:-7000,z:100},DUBAI_SITES[1],path),-1);
assert.equal(path.length,0);
console.log("PASS seven street routes from DXB and back, clear off-network");
}
