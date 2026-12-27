// Visual regression for all nine live rigs under the game's Earth lighting.
import {open} from "../chrome.mjs";
import {mkdirSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
const folder=process.argv[2];
mkdirSync(folder,{recursive:true});
const url=(process.env.GAME_URL||"http://127.0.0.1:5198")+"/person-lab.html?ui=0&live=0";
const p=await open(url,{width:1080,height:960,maxSeconds:170});
try{
  await p.until("window.__lab?.ready && !!__lab.person.root.getObjectByName('Scanned body 8')",40);
  await p.ev(`(async()=>{
    const {loadScannedBody}=await import("/src/person/fullScan.ts");
    const {bodyMotion}=await import("/src/earth/dubai/motion.ts");
    const {residentScale}=await import("/src/earth/dubai/face.ts");
    const L=__lab, r=L.person.root;
    const scans=await Promise.all(Array.from({length:8},(_,i)=>loadScannedBody(i,new AbortController().signal)));
    for(const s of scans)r.parent.add(s.mesh);
    const motion=bodyMotion(), d=new Float32Array(44);
    window.take=(ids,face,angle,act,phase,blink=0)=>{
      r.visible=ids[0]===8;
      for(const s of scans)s.mesh.visible=false;
      if(r.visible){
        L.pose({mode:act===2?'run':act?'walk':'idle',speed:act===2?4.4:act?1.6:0,phase,look:{yaw:0,pitch:0}},.35);
      }else ids.forEach((id,j)=>{
        const s=scans[id],walk=act<=2?act:0;
        d.fill(0);
        d.set([r.position.x-(j-(ids.length-1)/2)*.81,r.position.y,r.position.z,Math.PI/2+angle,phase,walk,.51,act===5?5:0,id,act===5?.8:0,0,.23,0,0,1,blink]);
        motion(d,16,{id,walk,stride:walk===2?1.71:1.42,phase:phase+j*.42},act===5?5:0,2,.5);
        s.resident(d,0,2,residentScale[id]);
      });
      const h=ids[0]===8?1.664:1.619*residentScale[ids[0]];
      if(face)L.shot(r.visible?angle:0,h+.014,.82,25,h-.016);
      else L.shot(r.visible?angle:0,1.16,ids.length>2?5.97:3.85,29,.928);
    };
  })()`);
  const shots={};
  for(const [id,name] of ["speech","omar","ravi","noor","salim","leila","asha","dani","pilot"].entries())
    shots[name]=[[id],true,0,id===0?5:0,0];
  Object.assign(shots,{downtown:[[0,1,2,3],false,0,0,0],marina:[[4,5,6,7],false,0,0,0],
    walk:[[0,1,2,3],false,-1.45,1,.15],run:[[4,5,6,7],false,1.47,2,.35],
    back:[[4,5,6,7],false,2.78,1,2.4],gesture:[[0,1,2,3],false,-.38,5,2.2],
    daniRun:[[7],false,1.6,2,1.43],salimRun:[[4],false,1.6,2,.35],leilaBack:[[5],false,3.1,1,2.82],
    mariamWalk:[[0],false,-1.45,1,.15],omarWalk:[[1],false,-1.45,1,.57],
    body:[[8],false,0,0,0],jog:[[8],false,1.38,2,2.6],pilotSide:[[8],true,.8,0,0],
    blink:[[5],true,0,0,0,1],profile:[[1],true,1.3,0,0],talk:[[4],true,.2,5,0]});
  for(const name of process.argv.length>3?process.argv.slice(3):Object.keys(shots)){
    await p.ev("take(..."+JSON.stringify(shots[name])+")");
    assert.deepEqual(p.errors,[]);
    assert.ok(await p.shot(join(folder,name+".png"))>5,name);
  }
  console.log("PASS scripted pose and shader checks");
}finally{await p.close()}
