// Exercise real instancing, joint poses and materials under Earth lighting.
import { open } from "../chrome.mjs";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir=process.argv[2];
assert.ok(dir,"Give an output directory");
mkdirSync(dir,{recursive:true});
const p=await open("http://localhost:5198/person-lab.html?ui=0&live=0",{width:1664,height:1024,maxSeconds:120});
try{
  await p.until("window.__lab?.ready",60);
  await p.ev(`(async()=>{
    const [{Crowd},{figure},{figureMaterial},{DUBAI_PERSON,residentExpressions},{motionLayout,bodyMotion},{Neighbours}]=
      await Promise.all(["street/mesh","dubai/figure","dubai/figureMaterial","dubai/face","dubai/motion","dubai/neighbours"]
        .map(m=>import("/src/earth/"+m+".ts")));
    const L=window.__lab,r=L.person.root,people=new Neighbours();
    const mat=figureMaterial(false,false,true);
    const crowd=new Crowd(figure(false),mat,8,{...DUBAI_PERSON,...motionLayout},"Cast");
    const expressions=residentExpressions(),move=bodyMotion();
    window.clothes=mat.uniforms;
    r.parent.add(crowd.mesh);r.visible=false;L.shade=true;
    window.arrange=(ids,angle,activity,phase,cam,spacing)=>{
      crowd.open();
      const d=crowd.data;
      ids.forEach((id,index)=>{
        const a=people.actors[id],o=crowd.next();
        a.walk=activity===6?1:activity===7?2:0;
        a.phase=phase+index*.36;
        if(activity===7)a.stride=1.71;
        d[o]=r.position.x-(index-(ids.length-1)*.5)*spacing;
        d[o+1]=r.position.y;d[o+2]=r.position.z;
        d[o+3]=Math.PI/2+angle;
        d[o+4]=a.phase;d[o+5]=a.walk;d[o+6]=a.seed;d[o+7]=activity;
        expressions(d,o+8,id,2,.5,0,0,activity===5,0,.2);
        move(d,o+16,a,activity,2,.7);
      });
      crowd.flush();L.shot(...cam);
      return [crowd.mesh.geometry.instanceCount,crowd.mesh.geometry.index.count/3];
    };
  })()`);
  await p.until("clothes.uWardrobeReady.value && clothes.uDubaiPortraitReady.value && clothes.uScanReady.value",10);
  const shot=async(name,ids,yaw=0,action=0,phase=0,distance=4.2,height=.92,spacing=.76)=>{
    const args=[ids,yaw,action,phase,[0,1.19,distance,28,height],spacing];
    const [count,triangles]=await p.ev("window.arrange(..."+JSON.stringify(args)+")");
    assert.equal(count,ids.length);
    assert.ok(triangles<18000);
    assert.ok(await p.shot(join(dir,name+".png"))>12);
    assert.deepEqual(p.errors,[]);
  };
  await shot("downtown",[0,1,2,3]);
  await shot("marina",[4,5,6,7]);
  await shot("back",[0,2,3,5],Math.PI-.32);
  await shot("walk",[3,1,4,6],-1.55,6,.3);
  await shot("run",[7,7,7,7],1.55,7,2.2);
  await shot("hands",[5],-.67,5,0,1.84,.926);
  await shot("sleeves",[1],.67,4,0,1.85,1.24);
  console.log("PASS Dubai eight-person wardrobe and motion review");
} finally {await p.close();}
