// Exercise the same main menu, WebGL renderer, keyboard and vehicle UI in dev and production.
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {open,sleep} from "./chrome.mjs";
const out=process.env.SHOTS;
if(out)mkdirSync(out,{recursive:true});
const url=process.env.GAME_URL||"http://127.0.0.1:5198";
const ids=process.argv.length>2?process.argv.slice(2):["airliner","launch","fountain","mall","souk","jlt","royal","palm","dubai"];
const p=await open(url+"/play/",{width:1366,height:820,maxSeconds:300});
const shot=async id=>{if(out)assert.ok(await p.shot(out+"/"+id+".png")>3,"blank "+id);};
const click=async sel=>{
  const [x,y]=await p.ev(`(()=>{const b=document.querySelector('${sel}');b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return [r.x+r.width*.5,r.y+r.height*.5];})()`);
  await sleep(75);
  for(const type of ["mousePressed","mouseReleased"])await p.send("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1});
};
const key=async (c,hold=130)=>{
  for(const type of ["keyDown","keyUp"]){
    await p.send("Input.dispatchKeyEvent",{type,code:"Key"+c,key:c.toLowerCase(),windowsVirtualKeyCode:c.charCodeAt(0)});
    await sleep(type==="keyDown"?hold:120);
  }
};
const shown=id=>`document.querySelector("#${id}")&&!document.querySelector("#${id}").classList.contains("hidden")`;
const flight='document.querySelector(".gulf-instruments")';
try{
  await p.send("Emulation.setFocusEmulationEnabled",{enabled:true});
  await p.send("Page.bringToFront");
  await p.until(shown("menu"),60);await sleep(750);
  await shot("menu");
  for(const id of ids){
    const jet=id==="airliner",boat=id==="launch",road=["patrol","e11","buggy"].includes(id),start=Date.now();
    await click('#menu [data-action="'+id+'"]');
    await p.until(`${shown("hud")} && document.querySelector(".gulf-credit")?.hidden===false && ${id==="dubai"?"true":jet||boat||road?"!"+flight+".hidden":'document.querySelector("#hud").classList.contains("away")'}`,95);
    await sleep(2700);
    assert.equal(await p.ev(shown("pause")),false);
    const telemetry=()=>p.ev(flight+".innerText");
    const fps=await p.ev(`new Promise(resolve=>{const t=performance.now();let frames=0;
      requestAnimationFrame(function sample(now){frames++;
        if(now-t<1150)requestAnimationFrame(sample);else resolve(Math.round(frames*1000/(now-t)));});})`);
    console.log(id,Date.now()-start,"ms incl. settle/sample",fps,"fps",await p.ev('document.querySelector(".player-map")?.innerText'));
    if(road){
      const buggy=id==="buggy";
      assert.match(await telemetry(),buggy?/Dune buggy/:/Nissan Patrol/);
      await shot(id+"-start");
      await key("G");await p.until(flight+".hidden",6);
      await sleep(540);await shot(id+"-outside");
      await key("G");await p.until("!"+flight+".hidden",6);
      if(!buggy){
        if(id==="patrol"){
          await key("U");await sleep(220);
          assert.match(await p.ev('document.querySelector(".player-map").textContent'),/Dune buggy/);
        }
        await key("T");await sleep(2300);
        assert.match(await telemetry(),/Cruise/);
      }else await key("W",4600);
      console.log(await telemetry());
      const rolling=await p.ev(`new Promise(resolve=>{const t=performance.now();let n=0;
        requestAnimationFrame(function measure(now){n++;
          if(now-t>1400)resolve(Math.round(n*1000/(now-t)));else requestAnimationFrame(measure);
        });
      })`);
      console.log(id,"in motion",rolling,"fps");
      assert.match(await telemetry(),/[1-9]\d* km\/h/);
      await shot(id+"-moving");await key("V");await sleep(530);await shot(id+"-driver");
      await key("R");await sleep(400);
      assert.match(await telemetry(),/ 0 km\/h/);
    }
    if(id==="gates"){
      await shot("gates-inside");
      const label=()=>p.ev('document.querySelector(".player-map").textContent');
      for(const stop of ["A4","Exit","A1","A2","Gate A3"]){
        await key("U");await sleep(75);
        assert.ok((await label()).includes(stop),stop+" missing from terminal plan");
      }
      const down=type=>p.send("Input.dispatchKeyEvent",{type,code:"KeyW",key:"w",windowsVirtualKeyCode:87});
      await p.send("Input.dispatchKeyEvent",{type:"keyDown",code:"ShiftLeft",key:"Shift",windowsVirtualKeyCode:16});
      await down("keyDown");
      try{await p.until('document.body.innerText.includes("Board the Emirates A380")',34);}
      finally{
        await down("keyUp");
        await p.send("Input.dispatchKeyEvent",{type:"keyUp",code:"ShiftLeft",key:"Shift",windowsVirtualKeyCode:16});
      }
      await sleep(250);await shot("gates-a3");
      await key("F");await p.until("!"+flight+".hidden",6);
      assert.match(await telemetry(),/A380/);
      await sleep(500);
    }
    if(jet||boat){
      console.log(await telemetry());
      assert.match(await telemetry(),jet?/A380/:/Mina 07/);
      if(boat){
        const label=()=>p.ev('document.querySelector(".player-map").textContent');
        assert.match(await label(),/Atlantis, The Palm/);
        await key("U");await sleep(260);assert.match(await label(),/Atlantis The Royal/);
      }
      await key("G");
      await p.until(flight+".hidden",9);
      await sleep(700);await shot(id+"-outside");
      await key("G");await p.until("!"+flight+".hidden",6);
      await key(jet?"T":"W",jet?150:2200);
      await sleep(1500);
      console.log(await telemetry());
      assert.match(await telemetry(),/[1-9]\d* kt/);
    }
    if(id==="fountain"){
      await key("F");await p.until('document.body.innerText.toLowerCase().includes("fountain show is starting")',3);
      await sleep(3900);
    }
    await shot(id);
    if(id==="mall"||id==="souk"){await key("W",3000);await shot(id+"-inside");}
    if(jet||boat){await key("V");await sleep(850);await shot(id+"-view");}
    if(jet && process.env.FLY){
      await p.until(flight+'.innerText.includes("GEAR UP")',70);
      await sleep(2100);console.log("Airborne",await telemetry());await shot("airborne");
      await key("L");await sleep(700);console.log("Approach",await telemetry());
    }
    assert.equal(p.errors.length,0,p.errors.join("\n").slice(0,600));
    await p.ev("document.exitPointerLock()");await p.until(shown("pause"),6);
    await click('#pause [data-action="abort"]');await p.until(shown("menu"),10);await sleep(520);
  }
  console.log("PASS",url,ids);
}catch(e){
  console.log("Browser errors",p.errors.slice(0,4),await p.ev("document.body.innerText.slice(-900)"));
  await shot("visits-fail");throw e;
}finally{await p.close();}
