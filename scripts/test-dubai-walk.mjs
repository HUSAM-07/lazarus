// Drive the actual player controller through each doorway. Stage the player
// beside moving people and car doors so timing is independent of display Hz.
import assert from "node:assert/strict";
import {open,sleep} from "./chrome.mjs";
import {join} from "node:path";
import {mkdirSync} from "node:fs";

const capture=process.env.SHOTS;
if(capture)mkdirSync(capture,{recursive:true});
for(const district of (process.argv[2]?[process.argv[2]]:["burj","marina"])){
  const area=district==="burj"?0:1;
  const p=await open((process.env.GAME_URL??"http://localhost:5198")+"/play/",{width:1280,height:800,maxSeconds:215});
  const snap=async name=>{if(capture)await p.shot(join(capture,district+"-"+name+".png"));};
  const tap=async code=>{
    await p.ev('i.press("'+code+'")');await sleep(125);
    await p.ev('i.release("'+code+'")');await sleep(115);
  };
  const portrait=async name=>{
    const normal=await p.ev('__saad.camera.fov');
    await p.ev('i.press("KeyP")');
    await sleep(265);
    const lens=await p.ev('__saad.camera.fov');
    assert.ok(lens<normal && lens>4,`portrait ${name} lens ${lens}, follow ${normal}`);
    await snap(name+"-portrait");
    await p.ev('i.release("KeyP")');
    await sleep(325);
  };
  const checkVoice=async(id,name)=>{
    await p.until("e.streetAudio?.voice?.buffer?.duration>20 && e.streetAudio.ctx.state==='running' && !!e.streetAudio.mouth",8);
    const result=await p.ev(`new Promise(resolve=>{
       const id=e.world.neighbours.speaker.id;
       const scans=Array.from({length:8},(_,i)=>e.world.scene.getObjectByName("Scanned body "+i));
       const speaker=scans[id], m=speaker.material.uniforms;
       const joints=speaker.geometry.getAttribute("joints");
       const frames=[];let peak=0,min=1,other=0,x0=1,x1=-1;
       requestAnimationFrame(function sample(t){
         frames.push(t);
         const mouth=m.expression.value.x,gaze=m.gaze.value.x;
         peak=Math.max(peak,mouth);min=Math.min(min,mouth);
         x0=Math.min(x0,gaze);x1=Math.max(x1,gaze);
         for(const body of scans)if(body?.visible && body!==speaker)
           other=Math.max(other,body.material.uniforms.expression.value.x);
         const elapsed=t-frames[0];
         if(elapsed<1400)requestAnimationFrame(sample);
         else resolve({id,peak,min,other,fixation:x1-x0,active:speaker.visible,
           face:m.face.value.image.width,cloth:m.cloth.value.image.width,vertices:joints.count,
           fps:Math.round(1000*(frames.length-1)/elapsed),cache:e.streetAudio.locals.size});
       });
     })`);
    console.log(name,result);
    assert.equal(result.id,id);
    assert.equal(result.active,true);
    assert.equal(result.face,512);
    assert.equal(result.cloth,process.env.LOW?768:1536);
    assert.ok(result.vertices>=15000 && result.vertices<40000);
    assert.ok(result.fixation>0 && result.fixation<=.65,"speaker has a bounded, changing gaze");
    assert.equal(await p.ev('e.world.scene.getObjectByName("Dubai regulars").material.uniforms.uWardrobeReady.value'),1);
    assert.ok(result.cache<=2 && result.peak-result.min>.16 && result.other<.09);
  };
  const words=()=>p.ev('document.querySelector(".street-dialogue").innerText');
  const report=()=>p.ev('[w.state,w.position.toArray(),w.prompt,document.querySelector(".player-map").innerText,e.car.vehicleId,document.querySelector(".street-dialogue").innerText]');
  try{
    await p.send("Emulation.setFocusEmulationEnabled",{enabled:true});
    await p.send("Page.bringToFront");
    await p.until("window.__saad && !document.querySelector('#menu').classList.contains('hidden')",70);
    if(process.env.LOW){
      await p.ev('localStorage.setItem("saad-in-space.v1",JSON.stringify({settings:{quality:"low"}}))');
      await p.send("Page.reload");
      await sleep(600);
      await p.until("window.__saad && !document.querySelector('#menu').classList.contains('hidden')",70);
    }
    await p.send("Runtime.evaluate",{expression:"document.querySelector('[data-action="+district+"]').click()",userGesture:true});
    await p.until('window.__saad?.earthSide?.walk.state==="walking"',110);
    await p.ev('window.e=__saad.earthSide;window.i=__saad.input;window.w=e.walk;window.n=e.world.neighbours;true');
    await sleep(3000);
    assert.equal(await p.ev('e.world.scene.getObjectByName("Dubai regulars").material.defines.LOW!==undefined'),!!process.env.LOW);
    assert.equal(await p.ev('e.car.fleetCars.length'),5);
    await p.until('Array.from({length:4},(_,j)=>e.world.scene.getObjectByName("Scanned body "+(j+'+(area*4)+'))?.visible).every(Boolean)',20);
    assert.equal(await p.ev('e.world.scene.getObjectByName("Dubai regulars").geometry.instanceCount'),0);
    assert.equal(await p.ev('e.world.scene.getObjectByName("Dubai hair strands")?.geometry.instanceCount??0'),0);
    const crowdReady = `(() => {
      const scene=e.world.scene;
      const near=scene.getObjectByName("Dubai visitors near"), mid=scene.getObjectByName("Dubai visitors");
      const crowds=[near,mid].filter(Boolean);
      const faces=new Set(), outfits=new Set();
      for (const {geometry,material} of crowds) {
        if (material.uniforms.uDubaiPortraitReady.value!==1) return false;
        const face=geometry.getAttribute("aExpression"), set=geometry.getAttribute("aSet");
        for(let j=0;j<geometry.instanceCount;j++) {
          faces.add(face.getX(j));outfits.add(set.getZ(j));
        }
      }
      return (!near || near.geometry.instanceCount<=6) && !!mid && mid.geometry.instanceCount<=24 &&
        faces.size>=3 && outfits.size>=3;
    })()`;
    await p.until(crowdReady,8);
    await snap("start");
    if(await p.ev("w.astro.firstPerson"))await tap("KeyV");
    await p.until('e.world.scene.getObjectByName("Scanned body 8")?.visible',10);
    await portrait("pilot");
    assert.equal(await p.ev("__saad.camera.fov"),50);
    const z=area?7009:273;
    for(let k=0;k<2;k++){
      const id=area*4+k*2;
      const [owner,visitor]=await p.ev('n.actors.slice('+id+','+(id+2)+').map(a=>a.name)');
      const x=(area?-438:0)+(k?7:-7);
      if(k)await p.ev('w.startAt('+x+','+(z+6)+','+x+','+z+')');
      await p.ev('i.press("KeyW")');
      await p.until('w.position.z<'+(z-4.4),14);
      await p.ev('i.release("KeyW")');await sleep(360);
      assert.ok(await p.ev('w.position.z>'+ (z-4.6)));
      assert.ok((await p.ev('w.prompt?.text'))?.includes(owner),JSON.stringify(await report()));
      await tap("KeyF");
      const intro=await words();
      assert.ok(intro.includes(owner),intro);
      await checkVoice(id,owner);
      await tap("Digit1");assert.notEqual(await words(),intro);
      await snap(owner);
      await portrait(owner);
      await tap("Digit2");assert.ok((await words()).includes("Carrying"));
      await tap("KeyF");
      await p.until('document.querySelector(".player-map").innerText.includes("'+visitor+'")',3);
      await p.ev('i.press("KeyS")');await p.until('w.position.z>'+(z+.6),8);await p.ev('i.release("KeyS")');
      const meet=async()=>{
        await p.until('n.actors['+(id+1)+'].z>'+(z+3),23);
        // Approach from the centre of the paving, clear of the bench row.
        await p.ev('(()=>{const a=n.actors['+(id+1)+']; const side=a.z>'+ (z+7) +'?-1:1; w.startAt(a.x,a.z+side*1.6,a.x,a.z)})()');
        await p.until('w.prompt?.text.includes("'+visitor+'")',3);
        await tap("KeyF");
      };
      await meet();
      assert.ok((await words()).includes(visitor),JSON.stringify(await report()));
      await checkVoice(id+1,visitor);
      const pos=await p.ev('n.actors['+(id+1)+'].x');
      await tap("Digit1");await snap(visitor);
      assert.equal(await p.ev('n.actors['+(id+1)+'].x'),pos);
      await tap("Digit2");assert.equal(await p.ev('n.delivery('+area+')'),-1);
      const delivered=await words();
      await tap("KeyF");await meet();
      assert.notEqual(await words(),delivered);
      assert.ok((await words()).includes("How did it go?"));
      // Leave mid-line without using the close key.
      await p.ev('w.startAt('+x+','+(z-2)+','+x+','+z+')');
      await p.until("!n.speaker && !e.streetAudio.voice && !e.streetAudio.mouth",3);
      console.log("PASS",district,owner,visitor,"enter, talk, collect, exit, deliver, return");
    }
    const id=area*2+1;
    await p.ev('(()=>{const v=e.car.fleetCars['+id+'];w.startAt(v.x+1.85,v.z,v.x,v.z)})()');
    await p.until('w.prompt?.key==="G"',4);
    await sleep(600);await snap("car");
    await tap("KeyG");await p.until('w.state==="driving"',12);
    assert.equal(await p.ev('e.car.vehicleId'),id);
    await p.ev('i.press("KeyW")');await sleep(1600);await p.ev('i.release("KeyW")');
    console.log("Drive",await report(),await p.ev('e.car.position.toArray()'));
    assert.ok(await p.ev("e.car.position.z>"+(z+20)));
    await snap("drive");
    assert.deepEqual(p.errors,[]);
  }catch(error){
    console.log(p.errors.slice(0,2),await report().catch(()=>null));await snap("error");throw error;
  }finally{await p.close();}
}
