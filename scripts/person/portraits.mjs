// Render the actual game shaders and poses with the camera at eye level.
import { open } from "../chrome.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
const dir=process.argv[2];
assert.ok(dir,"Give an output directory");
mkdirSync(dir,{recursive:true});
const p=await open((process.env.GAME_URL||"http://127.0.0.1:5198")+"/person-lab.html?ui=0&live=0",{width:840,height:920,maxSeconds:120});
try {
  await p.until("window.__lab?.ready",60);
  await p.ev(`(async()=>{
    const [{Crowd},{figure},{figureMaterial},{DUBAI_PERSON,residentScale,visitorScale},{motionLayout,bodyMotion}]=
      await Promise.all(["street/mesh","dubai/figure","dubai/figureMaterial","dubai/face","dubai/motion"]
        .map(m=>import("/src/earth/"+m+".ts")));
    const {closeHair}=await import("/src/earth/dubai/faceMesh.ts");
    const L=window.__lab,r=L.person.root;
    const groups=[[false,false],[false,true],[true,true],[true,false]].map(([low,visitor])=>{
      const c=new Crowd(figure(low),figureMaterial(low,visitor,true),1,{...DUBAI_PERSON,...motionLayout},"Portrait");
      const scales=visitor?visitorScale:residentScale;
      r.parent.add(c.mesh);c.mesh.visible=false;
      return {c,scales,move:bodyMotion(scales)};
    });
    const hair=new Crowd(closeHair(),groups[0].c.mesh.material,1,{...DUBAI_PERSON,...motionLayout},"Close strands");
    r.parent.add(hair.mesh);hair.mesh.visible=false;
    window.materials=groups.map(g=>g.c.mesh.material.uniforms);
    L.shade=true;
    L.pose({mode:'idle',look:{yaw:.051,pitch:0}},.6);
    window.still=(id,yaw=0,blink=0,speak=0,group=0)=>{
      const {c,scales,move}=groups[group];
      groups.forEach(g=>g.c.mesh.visible=false);
      hair.mesh.visible=false;
      r.visible=id<0;
      if(id<0){L.shot(yaw,1.64,.79,26,1.62);return;}
      const d=c.data;
      c.open();c.next();
      d.set([r.position.x,r.position.y,r.position.z,Math.PI/2,0,0,.38,5,id,speak,.16*speak,.25+.22*speak,0,0,1,blink]);
      move(d,16,{id,walk:0,stride:1.4,phase:0},5,2,.5);
      if(group===0){hair.open();hair.copy(d,0,1);hair.flush();}
      c.flush(); c.mesh.visible=true;
      const h=1.624*scales[id];
      L.shot(yaw,h+.019,.79,26,h);
      return c.mesh.geometry.index.count/3;
    };
  })()`);
  await p.until("materials.every(u=>u.uWardrobeReady.value && u.uDubaiPortraitReady.value && u.uScanReady.value)",15);
  const shots={curls:[3,-1.6],behind:[0,-2.42,0,0,1],hair:[3,.15],rear:[3,2.26],side:[5,1.65,0,0,1],bun:[0,.49,0,0,1],pilot:[-1],pilotSide:[-1,.84],leila:[5],salim:[4,.46],noor:[3,-.62],profile:[1,1.38],blink:[5,0,1],speech:[0,.07,0,.86],asha:[6],dani:[7],ravi:[2],omar:[1],visitor:[2,-.33,0,0,1],visitorLow:[5,.55,0,0,2],low:[4,.11,0,.7,3]};
  const counts=new Set();
  for(const name of process.argv.length>3?process.argv.slice(3):Object.keys(shots)){
    const tris=await p.ev("still(..."+JSON.stringify(shots[name])+")");
    if(tris)counts.add(tris);
    assert.deepEqual(p.errors,[]);
    assert.ok(await p.shot(join(dir,name+".png"))>8,name);
  }
  console.log("PASS close-up render, triangle counts",...counts);
}finally{await p.close();}
