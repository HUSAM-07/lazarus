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
  const p=await open((process.env.GAME_URL??"http://localhost:5198")+"/?mission="+district,{width:1280,height:800,maxSeconds:215});
  const snap=async name=>{if(capture)await p.shot(join(capture,district+"-"+name+".png"));};
  const tap=async code=>{
    await p.ev('i.press("'+code+'")');await sleep(125);
    await p.ev('i.release("'+code+'")');await sleep(115);
  };
  const words=()=>p.ev('document.querySelector(".street-dialogue").innerText');
  const report=()=>p.ev('[w.state,w.position.toArray(),w.prompt,document.querySelector(".player-map").innerText,e.car.vehicleId,document.querySelector(".street-dialogue").innerText]');
  try{
    await p.until('window.__saad?.earthSide?.walk.state==="walking"',110);
    await p.ev('window.e=__saad.earthSide;window.i=__saad.input;window.w=e.walk;window.n=e.world.neighbours;true');
    await sleep(3000);
    assert.equal(await p.ev('e.car.fleetCars.length'),5);
    assert.equal(await p.ev('e.world.scene.getObjectByName("Dubai regulars").geometry.instanceCount'),4);
    await snap("start");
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
      await tap("Digit1");assert.notEqual(await words(),intro);
      await snap(owner);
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
      const pos=await p.ev('n.actors['+(id+1)+'].x');
      await tap("Digit1");await snap(visitor);
      assert.equal(await p.ev('n.actors['+(id+1)+'].x'),pos);
      await tap("Digit2");assert.equal(await p.ev('n.delivery('+area+')'),-1);
      const delivered=await words();
      await tap("KeyF");await meet();
      assert.notEqual(await words(),delivered);
      assert.ok((await words()).includes("How did it go?"));
      await tap("KeyF");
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
