// Game geometry and controls, flat host roof: verify interlocks, empty calls, damage and both moving supports without WebGL.
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
import {rolldown} from "rolldown";
const source=JSON.stringify(fileURLToPath(new URL("../src/earth/square/rooftop.ts",import.meta.url)));
const bundle=await rolldown({input:"roof-test",logLevel:"silent",plugins:[{
  name:"roof-fixture",
  resolveId:id=>id==="roof-test"?"\0roof-test":id==="../light"?"\0no-gpu":null,
  load:id=>id==="\0roof-test"?`export {Rooftop,HELIPAD} from ${source};`:id==="\0no-gpu"?"export const withEarthLight = m => m":null,
}]});
const {output}=await bundle.generate({format:"esm"});await bundle.close();
const {Rooftop,HELIPAD}=await import("data:text/javascript;base64,"+Buffer.from(output[0].code).toString("base64"));
globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},strokeRect(){},fillText(){}})})};
const structure={building:12,x:HELIPAD.x,z:HELIPAD.z,hx:15.2,hz:11.5,y0:48,y1:126,angle:-HELIPAD.heading};
const r=new Rooftop();
r.init({solids:{query(_x,_z,_d,out){out[0]=structure;return 1;}},height:{heightAt:()=>8}});
const level=r.center.y, street=r.streetDoor.y, gate=r.roofDoor.clone().lerp(r.cabin,.37);
const tick=(p,seconds,rate=60)=>{let max=0;for(let i=0;i<Math.ceil(seconds*rate);i++){const dy=r.advance(1/rate,p);if(p)p.y+=dy;max=Math.max(max,Math.abs(dy)*rate);}return max;};
assert.equal(r.prompt(r.roofDoor).text,"Enter the roof lift");
assert.equal(r.operate(r.roofDoor),false);
assert.ok(r.operate(r.cabin.clone()));
tick(gate,2.5);
assert.equal(r.cabin.y,level,"a straddled threshold must reopen at the same landing");
assert.equal(r.prompt(r.cabin).text,"Ride to Seventh Avenue");
assert.ok(r.operate(r.streetDoor),"call the empty lift from street level");
tick(undefined,8);assert.ok(r.cabin.y<level-5 && r.cabin.y>street+5);
assert.equal(r.advance(0),0);tick(undefined,30);assert.equal(r.cabin.y,street);
const rider=r.cabin.clone();
assert.ok(r.operate(rider));const peak=tick(rider,34,30);
assert.ok(peak>6&&peak<6.25 && Math.abs(rider.y-level)<1e-6);
const boxes=[];
r.query(r.cabin.x,r.cabin.z,.1,boxes);
assert.ok(boxes.some(b=>Math.abs(b.y1-r.cabin.y)<.001 && b.hx>1),"cabin carries an actual wheel/boot support");
assert.equal(r.prompt(rider).text,"Ride to Seventh Avenue");
structure.y1-=8;
assert.equal(r.available,false);assert.equal(r.query(r.center.x,r.center.z,8,boxes),0);assert.equal(r.prompt(rider),null);
structure.y1+=8;r.reset();assert.equal(r.available,true);assert.equal(r.cabin.y,level);
r.dispose();
console.log("PASS empty car calls, obstruction reversal, bounded acceleration, supported rider, disabled host and mission reset");
