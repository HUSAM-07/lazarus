// DEV-only structural and streaming tests against the loaded Dubai map.
import {open} from "./chrome.mjs";
import {mkdirSync} from "node:fs";
import assert from "node:assert/strict";
const out=process.env.SHOTS;
if(out)mkdirSync(out,{recursive:true});
const p=await open((process.env.GAME_URL||"http://127.0.0.1:5198")+"/earth-lab.html?only=light&fov=55&msaa=2"+(process.env.TEST_QUALITY==="low"?"&q=low":""),{width:1440,height:900,maxSeconds:150});
try{
  await p.until("window.__lab?.ready",90);
  const report=await p.ev(`(async()=>{
    const w=__lab.world;await w.prepareDubai();w.setDubai(true);
    const {STOPS,tracks,FLOOR,OFFSET,railY,localPoint}=await import("/src/earth/dubai/metroLine.ts");
    const s=w.gulfSolids,d=w.dubaiDistrict,boxes=[];
    const hits=new Set(),roads=[];
    function probe(x,z,y,r,id){
      for(let i=0,n=s.query(x,z,r,boxes);i<n;i++){
        const b=boxes[i],dx=x-b.x,dz=z-b.z,c=Math.cos(b.angle),si=Math.sin(b.angle);
        if(b.y0>y+1.8||b.y1<y+.38)continue;
        if(Math.abs(dx*c-dz*si)<b.hx+r&&Math.abs(dx*si+dz*c)<b.hz+r)
          hits.add(id+" • "+[b.x,b.z,b.hx,b.hz,b.y0,b.y1].map(n=>n.toFixed(1)).join(","));
      }
    }
    for(const a of STOPS){
      const e=a.entrance;
      for(let dist=2.7;dist<5.5;dist+=.5)probe(e.x,e.z+dist*Math.cos(e.turn),6.21,.34,a.code+" street");
      if(d.survey.onRoad(e.x,e.z,1.8)||d.survey.onRoad(e.x,e.z+4*Math.cos(e.turn),.45))roads.push(a.code);
      for(const side of [-1,1])for(let z=-42;z<=42;z+=2){
        const q=localPoint(a,side*2.1,z);
        probe(q.x,q.z,FLOOR,.4,a.code+" platform");
      }
    }
    for(const a of tracks)for(const side of [-1,1]){
      probe(a.x-side*OFFSET*a.dz,a.z+side*OFFSET*a.dx,railY(a.s),1.42,"rail");
    }
    // Read actual packed animation poses in the render buffers, across
    // one departure, an intermediate station exchange and a full unload.
    const m=d.metro,camera=__lab.camera.clone(),v=camera.position.clone();
    const key=k=>({usePad(){},justPressed:c=>k===c,look:{x:0,y:0}});
    let seated=0,crossing=0,atSpeed=0,terminal=-1,peak=0,closed=0;
    const passengerFrame=(dt)=>{
      m.camera(camera);m.update({dt,camera},540);
      const t=m.trains[0],car=t.cars[2];car.updateWorldMatrix(true,false);
      const inv=car.matrixWorld.clone().invert();
      let total=0,inside=0,sitting=0;
      for(const mesh of m.people.group.children){
        const geo=mesh.geometry,positions=geo?.attributes.aPos;
        if(!positions||!mesh.visible)continue;
        total+=geo.instanceCount;
        for(let i=0;i<geo.instanceCount;i++){
          v.fromBufferAttribute(positions,i).applyMatrix4(inv);
          if(Math.abs(v.z)>8.4)continue;
          if(Math.abs(v.x)<1.48){
            inside++;
            if(geo.attributes.aSpine.getX(i)>.37)sitting++;
          }
          if(Math.abs(v.x+1.52)<.12&&Math.abs(Math.abs(v.z)-4.5)<.94){
            crossing++;
            if(t.doors<.5)closed++;
          }
        }
      }
      peak=Math.max(peak,total);
      return {sitting,inside};
    };
    const walk={startAt(){},position:v};
    m.enter(walk,0);m.board();
    seated=passengerFrame(.016).sitting;
    m.tick(.016,key("Space"));m.tick(7,key(""));atSpeed=passengerFrame(.016).inside;
    for(const destination of [1,12,21]){
      m.destination=destination;m.tick(.016,key("KeyT"));
      for(let i=0;i<132;i++){
        const snapshot=passengerFrame(.1);
        if(destination===21)terminal=snapshot.inside;
        m.tick(.1,key(""));
      }
    }
    m.reset();
    return {hits:[...hits].slice(0,20),roads,total:STOPS.length,seated,crossing,atSpeed,terminal,peak,closed};
  })()`);
  console.log(report);
  for(const [name,cam,look] of [
    ["metro-station","2584,43,-4505","2551,28,-4578"],
    ["metro-street","2551,7.95,-4632","2551,8.2,-4624"],
    ["metro-crossing","132,92,-4624","0,15,-4510"],
    ["metro-lift","-411,7.68,7014","-415,8.3,7006"],
  ]){
    const perf=await p.ev(`(()=>{const L=__lab;L.view("${cam}","${look}");for(let i=0;i<3;i++)L.frame(.25);return L.bench(16)})()`);
    console.log(name,perf.total,perf.triangles,perf.calls);
    if(out)await p.shot(out+"/"+name+".png");
  }
  assert.deepEqual(report.hits,[]);
  assert.deepEqual(report.roads,[]);
  assert(report.seated>=3&&report.atSpeed>=3&&report.peak<=54);
  assert(report.crossing>0&&report.closed===0&&report.terminal===0);
  assert.deepEqual(p.errors,[]);
}finally{await p.close();}
