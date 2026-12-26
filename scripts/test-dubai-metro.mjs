import assert from "node:assert/strict";
import {resolve} from "node:path";
import {rolldown} from "rolldown";
const files=["dubai/metroLine","dubai/metroSchedule","dubai/layout","dubai/corridors","dubai/landmarkAirport","dubai/landmarkKit","city/solids"];
const entry=files.map(f=>"export * from "+JSON.stringify(resolve("src/earth",f+".ts"))+";").join("\n");
const b=await rolldown({input:"rail",logLevel:"silent",plugins:[{name:"metro",resolveId:id=>id==="rail"?id:null,load:id=>id==="rail"?entry:null}]});
const source=(await b.generate({format:"esm"})).output[0].code;
await b.close();
const {STOPS,LAST,PITCH,FLOOR,DWELL,tracks,railY,sampleRail,carPose,coupledCar,Service,arrival,endOfRun,mainlandHeight,airfield,Batch,SolidGrid,expressDeck}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const airport=new SolidGrid(),boxes=[];
airfield(new Batch(),new Batch(),airport);airport.build();
assert.equal(STOPS.length,22);
const hits=[];
function check(x,z,y,pad,what){
  for(let i=0,n=airport.query(x,z,pad,boxes);i<n;i++){
    const b=boxes[i],dx=x-b.x,dz=z-b.z,c=Math.cos(b.angle),s=Math.sin(b.angle);
    if(b.y0>y+4||b.y1<y-2.55)continue;
    if(Math.abs(dx*c-dz*s)<b.hx+pad&&Math.abs(dx*s+dz*c)<b.hz+pad)hits.push([what,x,z,b.x,b.z]);
  }
}
let radius=Infinity,worst,overlap=0;
for(let i=1;i<tracks.length;i++){
  const p=tracks[i],a=tracks[i-1],r=(p.s-a.s)/Math.hypot(a.dx-p.dx,a.dz-p.dz);
  if(r<radius){radius=r;worst=[p.x,p.z];}
  const y=railY(p.s);
  check(p.x,p.z,y,8,"deck");
  if(p.s>60&&p.s<tracks.at(-1).s-60)for(const k of [-1,1]){
    const m=carPose(p.s,k),n=coupledCar(m,k,1);
    assert(Math.abs(Math.hypot(n.x-m.x,n.z-m.z)-PITCH)<.003);
  }
  assert(y-expressDeck(p.x,p.z,Infinity)>7.5);
  for(let j=0;j<i&&tracks[j].s<p.s-80;j++){
    const q=tracks[j];
    if((p.x-q.x)**2+(p.z-q.z)**2<18**2){
      assert(Math.abs(y-railY(q.s))>7.4,"track crossing");
      overlap++;
    }
  }
}
console.log("Line length",Math.round(STOPS[LAST].s-STOPS[0].s),"m, run",endOfRun,"s, min radius",radius,"at",worst,"crossing",overlap);
for(const [i,a] of STOPS.entries()){
  const e=a.entrance,y=mainlandHeight(e.x,e.z);
  assert(y>=5.95&&expressDeck(e.x,e.z,Infinity)<=6,"entrance clearance "+a.name);
  check(e.x,e.z,6.2,2,a.name);
  for(let n=-2;n<=2;n++){
    const offset=n*PITCH,p=sampleRail(a.s+offset);
    assert(Math.hypot(p.x-a.x-offset*a.dx,p.z-a.z-offset*a.dz)<1e-6,"door mismatch at "+a.code);
    assert.equal(railY(a.s+offset),FLOOR);
  }
  for(const direction of [1,-1]){
    const t=arrival(i,direction),s=new Service(direction);
    s.seek(t+.1);assert(!s.ready(i));s.seek(t+1.1);assert(s.ready(i));
    s.seek(t+DWELL-.1);assert(!s.ready(i));s.advance(s.wait(i)+1.3,i,false);assert(s.ready(i));
  }
}
for(const k of [1,-1]){
  const s=new Service(k),visits=new Set();let distance=0;
  for(let i=0;i<endOfRun*30-1;i++){
    const before=s.state;
    s.advance(1/30,0,true);
    const {stop,doors,speed}=s.state,d=(s.state.s-before.s)*k;
    assert(d>=-1e-8&&d<=22.21/30);
    assert(Math.abs(speed-before.speed)*30<1.1);
    if(doors>0){assert.equal(speed,0);visits.add(stop);}
    distance+=d;
  }
  assert.equal(visits.size,STOPS.length);
  assert(Math.abs(distance-STOPS[LAST].s+STOPS[0].s)<1e-5);
}
assert.deepEqual(hits.slice(0,8),[]);
console.log("PASS both directions, doors and dwell, acceleration, stops, grade separation and DXB clearance");
