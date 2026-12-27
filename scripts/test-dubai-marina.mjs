// Dev-only. Sample the assembled terrain, building grid, gangways and shop approaches.
import assert from "node:assert/strict";
import {open} from "./chrome.mjs";
import {mkdirSync} from "node:fs";
const out=process.env.SHOTS,low=process.env.TEST_QUALITY==="low";
if(out)mkdirSync(out,{recursive:true});
const p=await open((process.env.GAME_URL||"http://127.0.0.1:5198")+"/earth-lab.html?only=light&fov=62&msaa=2"+(low?"&q=low":""),{width:1440,height:900,maxSeconds:180});
try{
  await p.until("window.__lab?.ready",90);
  const check=await p.ev('('+async function inspect(){
    const L=__lab,w=L.world;
    await w.prepareDubai();w.setDubai(true);
    const {marinaVisit,marinaWalks,quayX,QUAY}=await import("/src/earth/dubai/marinaLayout.ts");
    const {MARINA_SITES}=await import("/src/earth/dubai/marinaSites.ts");
    const {buildFrontage}=await import("/src/earth/dubai/marinaShops.ts");
    const {VenuePlot}=await import("/src/earth/dubai/venueKit.ts");
    const district=w.dubaiDistrict,boxes=[],fails={},vec=L.camera.position.clone();
    const hit={y:0,kind:"ground",normal:vec.clone()};
    let visited=0,checks=0;
    const probe=(x,z,y,name)=>{
      checks++;
      const q=w.ground.at(x,z,y+.32-2,hit);
      if(Math.abs(q.y-y)>.26||q.kind==="water")fails[name+" footing"]??=[x,z,y,q.y,q.kind];
      const n=w.gulfSolids.query(x,z,.26,boxes);
      for(let i=0;i<n;i++){
        const b=boxes[i],dx=x-b.x,dz=z-b.z,c=Math.cos(b.angle),s=Math.sin(b.angle);
        if(b.y1<y+.32||b.y0>y+1.76)continue;
        const u=Math.abs(dx*c-dz*s)-b.hx,v=Math.abs(dx*s+dz*c)-b.hz;
        if(Math.hypot(Math.max(u,0),Math.max(v,0))<.26)fails[name+" hit"]??=[x,z,b.x,b.z,b.hx,b.hz];
      }
    };
    for(const line of marinaWalks().walks)for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.2);
      for(let j=0;j<=n;j++)probe(a.x+(b.x-a.x)*j/n,a.z+(b.z-a.z)*j/n,QUAY,"paths");
    }
    for(const a of marinaWalks().gatherings)probe(a.x,a.z,a.y,"social");
    for(const s of MARINA_SITES){
      const n=w.gulfSolids.query(s.x,s.z,.3,boxes);
      if(!boxes.slice(0,n).some(b=>Math.abs(b.x-s.x)<.5&&Math.abs(b.z-s.z)<.5&&b.y0<7))fails[s.name]="missing podium";
    }
    for(const z of [6935,7010,7072])for(let u=.5;u<9;u+=.16)probe(quayX(z)+u,z,QUAY,"ramp "+z);
    for(let u=0;u<=74;u+=.2)probe(quayX(7010)+u,7010,QUAY+Math.max(0,Math.min(1,(u-29)/25))*(6.085-QUAY),"inland");
    const plot=new VenuePlot({add(){}},QUAY);
    for(const [a,b] of [[6750,7110],[7110,7570]])buildFrontage(plot,a,b);
    for(const a of plot.actions){
      const hand=vec.set(a.x,QUAY,a.z);
      if(!district.venues.prompt(hand)||!district.venues.use(hand))fails[a.label]="prompt missing";
      else visited++;
      const angle=Math.atan(quayX(a.z+.5)-quayX(a.z-.5));
      for(let u=0;u<=8.6;u+=.15)probe(a.x-u*Math.cos(angle),a.z+u*Math.sin(angle),QUAY,a.label);
    }
    return {checks,visited,fails,marinaVisit};
  }.toString()+')()');
  assert.ok(check?.marinaVisit,p.errors.join("\n").slice(-800)||"district load interrupted");
  console.log("Waterfront checks",check);
  const v=check.marinaVisit;
  for(const [id,cam,look] of [
    ["arrival",[v.x,4.17,v.z],[v.lookX,3.8,v.lookZ]],
    ["bridge",[-558,4.15,7010],[-601,4,7010]],
    ["terrace",[-546.5,4.2,7052],[-533,5,7049]],
    ["mall",[-544,4.18,7127],[-513,11,7112]],
    ["pier",[-535,4.18,7150],[-504,15,7179]],
    ["yachts",[-557,4.2,7054],[-591,4.5,7072]],
    ["walk",[-545,4.18,7091],[-532,4.6,7153]],
    ["skyline",[-557,4.18,7040],[-922,64,7100]],
    ["water",[-624,2.1,7060],[-524,12,7100]],
    ["crown",[-965,40,7739],[-1310,137,7872]],
    ["inland",[-490,7.75,7010],[-583,7.1,7010]],
    ["signal",[-434,8.3,7028],[-410,7.4,7043]],
    ["car",[-419,7.33,7036],[-409,7,7041]],
    ["junction",[-331,8.3,7185],[-315,7.8,7201]],
    ["counter",[-536.85,4.17,7051],[-528,4.2,7050]],
    ["above",[-698,171,6948],[-551,9,7098]],
    ["far",[2000,1700,2800],[0,0,0]],
  ]){
    const perf=await p.ev('(()=>{const L=__lab;L.view("'+cam+'","'+look+'");for(let i=0;i<10;i++)L.frame(.14);return L.bench(24)})()');
    console.log(id,perf.total,perf.triangles,perf.calls);
    if (id==="signal"){
      const fleet=await p.ev('(()=>{const scene=__lab.world.scene;const bodies=["Dubai occupied SUVs","Dubai occupied saloons"];const total=bodies.reduce((sum,name)=>sum+scene.getObjectByName(name).geometry.instanceCount,0);let windows=0;scene.traverse(m=>{if(m.name==="Dubai windshields")windows+=m.geometry.instanceCount});return {total,windows};})()');
      console.log("Near traffic",fleet);
      assert.ok(fleet.total>0&&fleet.total<=8&&fleet.windows===fleet.total);
    }
    assert.ok(perf.triangles>10000,id+" did not render the district");
    if(out)assert.ok(await p.shot(out+"/"+id+".png")>3,id+" returned a blank frame");
    if(id==="signal"&&out){
      await p.ev('('+function(){
        const L=__lab,scene=L.world.scene;
        const mesh=["Dubai occupied saloons","Dubai occupied SUVs"].map(name=>scene.getObjectByName(name)).find(m=>m.geometry.instanceCount);
        const pose=mesh.geometry.getAttribute("aPos"),x=pose.getX(0),z=pose.getZ(0),a=pose.getW(0),c=Math.cos(a),s=Math.sin(a);
        L.view([x+4*c-3.3*s,7.29,z-4*s-3.3*c].join(","),[x,7.02,z].join(","));
        L.frame(0);
      }.toString()+')()');
      assert.ok(await p.shot(out+"/cabin.png")>3);
    }
  }
  assert.equal(p.errors.length,0,p.errors.join("\n").slice(0,800));
  assert.equal(check.visited,20);
  assert.deepEqual(check.fails,{});
}finally{await p.close();}
