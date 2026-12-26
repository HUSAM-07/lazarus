// The shared facade rows, attached trim, CPU bounds and persistent rubble use the same stage and reset.
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {InstancedBufferAttribute,InstancedBufferGeometry,Matrix4,Vector3} from "three";
import {rolldown} from "rolldown";

const bundle = await rolldown({input:"damage",plugins:[{name:"damage",resolveId:id=>id==="damage"?id:null,
  load:id=>id==="damage"?`export {BuildingDamage} from ${JSON.stringify(resolve("src/earth/city/damage.ts"))};export {Rubble} from ${JSON.stringify(resolve("src/earth/city/rubble.ts"))}`:null}]});
const code=(await bundle.generate({format:"esm"})).output[0].code;
await bundle.close();
const {BuildingDamage,Rubble}=await import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const attr=values=>new InstancedBufferAttribute(new Float32Array(values),4);
const damage=new BuildingDamage(), rubble=new Rubble();
function geometry(facade, y, height) {
  const g=new InstancedBufferGeometry();
  g.setAttribute("aPos", attr([100,y,80,.2]));g.setAttribute("aSize",attr([7,height,5,facade ? .125 : 3]));
  g.setAttribute("aTint",attr([.5,.4,.3,facade?139:12.375]));
  if(facade)g.setAttribute("aStyle",attr([1,0,0,0]));
  damage.register(g,new Int32Array([9]));return g;
}
const walls=geometry(true,12,50), upper=geometry(true,62,15), kit=geometry(false,62,2);
const bounds=[{building:9,x:100,z:80,angle:.2,hx:7,hz:5,y0:10,y1:62},
  {building:9,x:100,z:80,angle:.2,hx:4,hz:3,y0:62,y1:77},
  {building:10,x:102,z:80,angle:0,hx:5,hz:3,y0:12,y1:30}];
const snapshot=g=>["aPos","aSize","aTint"].flatMap(k=>Array.from(g.getAttribute(k).array));
const original=[walls,upper,kit].map(snapshot),power=[], births=[];
damage.onPower=(id,on)=>power.push([id,on]);
damage.onRubble=(id,boxes)=>{births.push(id);rubble.add(id,boxes);};
const hit=(burst=true)=>damage.strike(9,12,65,bounds,bounds.length,burst);
const eq=(a,b)=>assert.ok(Math.abs(a-b)<.0001,`${a} vs ${b}`);
const settle=(ticks)=>{
  for(let i=0;i<ticks;i++){
    damage.update(1/60);
    for(const [index,g] of [walls,upper].entries())eq(g.getAttribute("aPos").getY(0)+g.getAttribute("aSize").getY(0),bounds[index].y1);
  }
};
assert.equal(hit(),false);settle(60);
assert.equal(damage.stage(9),1);eq(bounds[1].y1,77);eq(walls.getAttribute("aTint").getW(0),139.25);
assert.ok(walls.getAttribute("aTint").getX(0)<.5);
assert.equal(hit(),false);settle(10);
const intermediate=bounds[1].y1;assert.ok(intermediate<77&&intermediate>51);
damage.update(0);eq(bounds[1].y1,intermediate);
settle(60);eq(bounds[1].y1,51);eq(kit.getAttribute("aSize").getW(0),3.2);
assert.equal(damage.stage(9),2);assert.deepEqual(power,[[9,false]]);
assert.equal(hit(),true);assert.equal(hit(),false);settle(95);
assert.equal(damage.stage(9),3);eq(bounds[1].y1,14.1);eq(bounds[2].y1,30);
assert.deepEqual(births,[9]);
const mesh=rubble.object.children[0], out=[];
assert.equal(mesh.count,9);
assert.equal(rubble.append(100,80,20,out,0),9);
const m=new Matrix4(), v=new Vector3();
for(let i=0;i<mesh.count;i++){
  mesh.getMatrixAt(i,m);
  const p=v.setFromMatrixPosition(m),b=out.find(q=>Math.abs(q.x-p.x)<.0001&&Math.abs(q.z-p.z)<.0001);
  assert.ok(b && b.building===9);eq(b.y0,p.y);eq(b.y1,p.y+m.elements[5]);
}
damage.reset();rubble.reset();
assert.deepEqual([walls,upper,kit].map(snapshot),original);
assert.deepEqual(power,[[9,false],[9,true]]);eq(bounds[1].y1,77);
assert.equal(rubble.append(100,80,20,out,0),0);assert.equal(damage.stage(9),0);
for(let i=0;i<3;i++)hit();
damage.update(.4);damage.reset();rubble.reset();settle(180);
assert.deepEqual(births,[9],"reset during collapse cancels deferred debris");
while(damage.stage(9)<3)hit(false);
settle(300);assert.equal(births.length,2);
rubble.reset();
const boundary = [{...bounds[0],x:255.8,z:256.3,y0:0,y1:1.8}];
rubble.add(2,boundary);
const scattered=[];
assert.equal(rubble.append(256,256,20,scattered,0),9);
assert.equal(new Set(scattered).size,9,"multi-cell query returns each slab once");
const overhang=scattered.find(b=>b.x>=256 && b.z<256);
assert.ok(overhang,"slabs extend from the original parcel into a neighbour");
assert.ok(rubble.append(overhang.x,overhang.z,.05,[],0)>0);
rubble.add(44,[{...boundary[0],x:2990,z:-1250}]);
assert.equal(rubble.append(1450,400,5,[],0),0,"empty neighbourhood is clear");
assert.equal(rubble.append(2990,-1250,24,[],0),9);
rubble.dispose();
console.log("PASS three arcade stages, partial settling and pause, shared bounds/materials, power, nine rendered solid slabs, frequent hits and complete reset");
