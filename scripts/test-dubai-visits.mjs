// Exercise the same main menu, WebGL renderer, keyboard and vehicle UI in dev and production.
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {open,sleep} from "./chrome.mjs";
const out=process.env.SHOTS;
if(out)mkdirSync(out,{recursive:true});
const url=process.env.GAME_URL||"http://127.0.0.1:5198";
const ids=process.argv.length>2?process.argv.slice(2):["airliner","launch","fountain","mall","souk","jlt","royal","palm","dubai"];
const p=await open(url+"/play/",{width:1366,height:820,maxSeconds:ids.includes("workday")?600:300});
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
  if(process.env.CHECK_SCANS)await p.ev("performance.setResourceTimingBufferSize(2000)");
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
    if(id==="workday"){
      const panel='document.querySelector(".workday")';
      const full=!!process.env.WALK_ALL;
      const sample=async scene=>{
        const pace=await p.ev('new Promise(resolve=>{const start=performance.now(),times=[];let last=start;requestAnimationFrame(function frame(now){times.push(now-last);last=now;if(now-start<1900)return requestAnimationFrame(frame);times.sort((a,b)=>a-b);resolve({fps:Math.round(times.length*1000/(now-start)),p95:times[Math.floor(times.length*.95)]})})})');
        console.log(scene,pace);
      };
      const stage=async (s,timeout=15)=>{
        await p.until("!"+panel+".hidden&&"+panel+'.dataset.stage==="'+s+'"',timeout);
        const label=await p.ev(panel+".innerText");
        console.log(s,label.replaceAll("\n"," / "));
        return label;
      };
      async function switchWorker(){
        for(const type of ["keyDown","keyUp"]){
          await p.send("Input.dispatchKeyEvent",{type,code:"BracketRight",key:"]",windowsVirtualKeyCode:221});
          await sleep(140);
        }
      }
      await shot("morning");
      for(let i=0;i<(process.env.WORKER?Number(process.env.WORKER):8);i++)await switchWorker();
      const name=(await stage("home")).split("  ·")[0].trim();
      await key("Y");assert.match(await p.ev(panel+".innerText"),/Y  Follow/);
      await key("Y");assert.match(await p.ev(panel+".innerText"),/Y  Walk yourself/);
      for(const leg of ["morning","evening"]){
        await stage("out",12);await sleep(3550);await shot(leg+"-door");
        if(full){await sleep(9500);await shot(leg+"-street");}
        else await key("H");
        await stage("platform",52);await sample("Platform");await sleep(1480);await shot(leg+"-platform");
        if(process.env.MANUAL && leg==="morning"){
          const map='document.querySelector(".player-map").innerText';
          const before=await p.ev(map);await key("U");await sleep(400);
          assert.notEqual(await p.ev(map),before);
          assert.match(await p.ev(panel+".innerText"),/Y  Follow/);
          await key("Y");await sleep(400);
          assert.equal(await p.ev(map),before);
          await key("G");await p.until("!"+flight+".hidden",7);
          assert.match(await p.ev(panel+".innerText"),/Y  Follow/);
          await key("Y");
        }else if(!full)await key("H");
        await stage("board",75);await shot(leg+"-boarding");
        assert.ok(await p.ev("!"+flight+".hidden"));
        assert.ok((await stage("train")).includes(name));await sleep(1050);await shot(leg+"-seat");
        console.log("Train",await telemetry());
        for(const type of ["keyDown","keyUp"]){
          await p.send("Input.dispatchKeyEvent",{type,code:"Space",key:" ",windowsVirtualKeyCode:32});
          await sleep(130);
        }
        await sleep(1600);
        await sample("Rolling");
        assert.match(await telemetry(),/[1-9]\d* km\/h/);
        await shot(leg+"-rolling");
        await key("T");await stage("alight");await sleep(3100);await shot(leg+"-alight");
        assert.ok(await p.ev(flight+".hidden"));
        await stage("exit");await sleep(2600);await shot(leg+"-exit");
        if(!full)await key("H");
        await stage("in",66);
        if(full){await sleep(15400);await shot(leg+"-entrance");}
        else {await sleep(800);await key("H");}
        await sleep(3650);await shot(leg+"-lobby");
        const final=leg==="morning"?"office":"home";
        const text=await stage(final,40);assert.ok(text.includes(name));
        await sample(final);await shot(final);
        if(final==="office"){assert.match(text,/At work/);await key("H");}
        else assert.match(text,/Back home/);
      }
      await key("O");
      assert.doesNotMatch(await p.ev(panel+".innerText"),/Walk yourself/);
    }
    if(id==="metro"){
      const inCar="!"+flight+".hidden";
      const button=async(code,vk)=>{
        for(const type of ["keyDown","keyUp"]){
          await p.send("Input.dispatchKeyEvent",{type,code,key:code.startsWith("Digit")?code.at(-1):" ",windowsVirtualKeyCode:vk});
          await sleep(135);
        }
      };
      const stop=async code=>{
        await p.until(flight+'.innerText.includes("'+code+'  ")&&'+flight+'.innerText.includes("Alight")',6);
        console.log(await telemetry());
      };
      await shot("metro-platform");
      await key("G");await p.until(inCar,7);await stop("R13");
      await sleep(625);await shot("metro-car");
      await button("Space",32);await sleep(3050);
      assert.match(await telemetry(),/[1-9]\d* km\/h/);
      console.log("Rolling",await telemetry());
      await key("G");assert.ok(await p.ev(inCar),"moving train allowed exit");
      await key("V");await sleep(355);await shot("metro-outside");
      if(process.env.METRO_RUN){
        await p.until(flight+'.innerText.match(/(?:5|6|7)\\d km\\/h/)!==null',25);
        await shot("metro-viaduct");
      }
      await key("V");await sleep(380);await shot("metro-cab");
      await key("V");await sleep(340);await shot("metro-seats");
      await key("C");await sleep(340);
      assert.ok(await p.ev('!!document.querySelector("#hud.walkthrough") && !document.querySelector(".gulf-instruments").getClientRects().length'));
      await shot("metro-window");await key("C");
      const rolling=await p.ev(`new Promise(resolve=>{const t=performance.now(),frames=[];let prev=t;
        requestAnimationFrame(function sample(now){
          frames.push(now-prev);prev=now;
          if(now-t<2400)return requestAnimationFrame(sample);
          frames.sort((a,b)=>a-b);
          resolve({fps:Math.round(1000*frames.length/(now-t)),p95:frames[Math.floor(frames.length*.95)]});
        });})`);
      console.log("Passenger view in motion",rolling);
      if(process.env.METRO_RUN){
        await p.until(flight+'.innerText.includes("R14  ")&&'+flight+'.innerText.includes("Alight")',85);
        await stop("R14");await sleep(4400);await shot("metro-transfer");
      }else await key("U");
      await key("T");await stop("R15");
      await button("Digit3",51);await key("T");await stop("R25");
      await sleep(1100);await shot("metro-downtown");
      await key("G");await p.until(flight+".hidden",6);await sleep(450);
      await shot("metro-alight");await key("F");await sleep(670);
      await shot("metro-mall");assert.match(await p.ev("document.body.innerText"),/Metro · R25/);
      await key("F");await sleep(470);
      await key("U");await sleep(280);
      assert.match(await p.ev('document.querySelector(".player-map").textContent'),/Airport Terminal 3/);
      await key("U");await key("G");await p.until(inCar,6);
      await button("Digit4",52);await key("T");await stop("R37");
      await key("G");await p.until(flight+".hidden",6);
      await key("F");await sleep(560);await shot("metro-marina");
      assert.match(await p.ev("document.body.innerText"),/Metro · R37/);
      await key("F");await sleep(420);await key("G");await p.until(inCar,6);
      await button("Digit1",49);await key("T");await stop("R13");
      await key("G");await key("F");await sleep(580);
      assert.match(await p.ev("document.body.innerText"),/Metro · R13/);
    }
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
      await key(jet?"T":"W",jet?150:5100);
      await sleep(1500);
      console.log(await telemetry());
      assert.match(await telemetry(),/[1-9]\d* kt/);
    }
    if(id==="fountain"){
      await key("F");await p.until('document.body.innerText.toLowerCase().includes("fountain show is starting")',3);
      await sleep(3900);
    }
    await shot(id);
    if(id==="marina"){
      if(process.env.CHECK_SCANS){
        const expected=[4,5,6,7,8].flatMap(i=>[".bin","-cloth.webp","-face.webp"].map(s=>"/earth/cast/"+i+s));
        const loaded='[...new Set(performance.getEntriesByType("resource").filter(e=>e.decodedBodySize>0 && e.name.includes("/earth/cast/")).map(e=>new URL(e.name).pathname))]';
        await p.until(loaded+".length>="+expected.length,20);
        const assets=await p.ev(loaded);
        assert.deepEqual(assets.sort(),expected.sort());
        console.log("PASS Marina residents and pilot only",assets.length,"body and texture assets");
      }
      const closeup=async label=>{
        const portrait={code:"KeyP",key:"p",windowsVirtualKeyCode:80};
        await p.send("Input.dispatchKeyEvent",{...portrait,type:"keyDown"});
        await sleep(450);
        const pace=await p.ev(`new Promise(resolve=>{
          const times=[];let start,last;
          requestAnimationFrame(function frame(now){
            if(!start)start=now;else times.push(now-last);
            last=now;
            if(now-start<1800)return requestAnimationFrame(frame);
            times.sort((a,b)=>a-b);
            resolve({fps:Math.round(times.length*1000/(now-start)),p95:times[Math.floor(times.length*.95)],over34:times.filter(x=>x>34).length});
          });
        })`);
        console.log(label,pace);
        await shot(label);
        await p.send("Input.dispatchKeyEvent",{...portrait,type:"keyUp"});
        await sleep(300);
      };
      await closeup("pilot");
      const forward={code:"KeyW",key:"w",windowsVirtualKeyCode:87};
      await p.send("Input.dispatchKeyEvent",{...forward,type:"keyDown"});
      await p.until('document.body.innerText.includes("Talk to Salim")',16);
      await p.send("Input.dispatchKeyEvent",{...forward,type:"keyUp"});
      await sleep(290);
      await key("F");
      const dialog='document.querySelector(".street-dialogue").innerText';
      await p.until(dialog+'.includes("Salim")',5);
      await sleep(500);
      const before=await p.ev(dialog);
      await shot("salim");
      const reply={code:"Digit1",key:"1",windowsVirtualKeyCode:49};
      await p.send("Input.dispatchKeyEvent",{...reply,type:"keyDown"});
      await sleep(180);
      await p.send("Input.dispatchKeyEvent",{...reply,type:"keyUp"});
      await closeup("salim-portrait");
      const next=await p.ev(dialog);
      assert.notEqual(next,before);assert.match(next,/Salim/);
      await shot("salim-response");console.log("Response",next.slice(0,105));
      await key("F");
    }
    if(id==="waterfront"){
      await key("U");await sleep(400);
      assert.match(await p.ev('document.querySelector(".player-map").innerText'),/Marina Mall terrace/);
      await shot("marina-map");
      await key("C");await sleep(650);
      assert.ok(await p.ev('!!document.querySelector("#hud.walkthrough") && !document.querySelector(".hud-keys").getClientRects().length'));
      await shot("marina-cinema");
      const w={code:"KeyW",key:"w",windowsVirtualKeyCode:87};
      await p.send("Input.dispatchKeyEvent",{type:"keyDown",...w});
      const walk=await p.ev('new Promise(resolve=>{let last=0,start=0;const times=[];requestAnimationFrame(function frame(now){if(!last)start=now;else times.push(now-last);last=now;if(now-start<4800)return requestAnimationFrame(frame);times.sort((a,b)=>a-b);resolve({fps:Math.round(times.length*1000/(now-start)),p95:times[Math.floor(times.length*.95)],over34:times.filter(x=>x>34).length})})})');
      await p.send("Input.dispatchKeyEvent",{type:"keyUp",...w});
      console.log("Promenade moving",walk);
      await shot("marina-stroll");await key("C");
      assert.ok(await p.ev('!document.querySelector("#hud.walkthrough")'));
    }
    if(id==="safa"){
      await key("C");await sleep(600);
      assert.ok(await p.ev('!!document.querySelector("#hud.walkthrough") && !document.querySelector(".hud-keys").getClientRects().length'));
      await shot("safa-cinema");await key("W",3850);await shot("safa-path");
      await key("C");assert.ok(await p.ev('!document.querySelector("#hud.walkthrough")'));
    }
    if(id==="mall"||id==="souk"){await key("W",3000);await shot(id+"-inside");}
    if(jet||boat){
      await key("V");await sleep(850);await shot(id+"-view");
      if(boat)assert.doesNotMatch(await telemetry(),/obstruction/);
    }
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
