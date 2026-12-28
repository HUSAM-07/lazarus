// Cold menu-to-play timings on a fresh browser profile. Works against a release build.
import {open,sleep} from "./chrome.mjs";
import {mkdirSync,writeFileSync} from "node:fs";
import assert from "node:assert/strict";
const [id="burj",dir]=process.argv.slice(2);
const drive=id==='m11',ny=drive||id==='rooftop'||id==='intercity';
if(dir)mkdirSync(dir,{recursive:true});
const p=await open("about:blank",{width:1366,height:820,maxSeconds:230});
const shot=async name=>{if(dir){const b=await p.shot(dir+"/"+name+".png");if(name==="street")assert.ok(b>4,name);}};
try{
  if(process.env.RETINA)await p.send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:2,mobile:false});
  await p.send("Emulation.setFocusEmulationEnabled",{enabled:true});
  await p.send("Page.bringToFront");
  await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    performance.setResourceTimingBufferSize(2000);
    window.longTasks=[];
    new PerformanceObserver(list=>list.getEntries().forEach(e=>longTasks.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({type:'longtask'});
  `});
  if(process.env.BURST)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const loadOriginal=window.fetch;
    window.fetch=async(resource,options)=>{
      if(/cast[/]|person[.]bin|marina-(stone|relief)|dubai-(visitors|wardrobe|faces)/.test(String(resource))){
        const response=await loadOriginal(resource,options);
        while(!window.drawn||performance.now()<window.start+window.drawn+1700)await new Promise(r=>setTimeout(r,15));
        return response;
      }
      return loadOriginal(resource,options);
    };
  `});
  if(process.env.DELAY_PILOT)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const early=window.fetch;
    window.fetch=async (resource,options)=>{
      if(/cast[/]8|person[.]bin/.test(String(resource)))await new Promise(r=>setTimeout(r,${Number(process.env.DELAY_PILOT)}));
      return early(resource,options);
    };
  `});
  if(process.env.DELAY_MAP)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const fast=window.fetch;
    window.fetch=async (resource,options)=>{
      if(String(resource).includes("dubai-survey-")&&!window.delayedMap){
        window.delayedMap=true;
        await new Promise(r=>setTimeout(r,${Number(process.env.DELAY_MAP)}));
      }
      return fast(resource,options);
    };
  `});
  if(process.env.TRICKLE)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const original=window.fetch;
    window.fetch=(resource,options)=>{
      if(!String(resource).includes("dubai-survey-") || window.trickle)return original(resource,options);
      window.trickle=performance.now();
      const bytes=new ReadableStream({start(controller){
        const interval=setInterval(()=>controller.enqueue(Uint8Array.of(1)),200);
        options.signal.addEventListener("abort",()=>{
          window.limit=performance.now()-window.trickle;
          clearInterval(interval);
          controller.error(options.signal.reason);
        },{once:true});
      }});
      return Promise.resolve(new Response(bytes));
    };`});
  if(process.env.STALL_MAP)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const nativeMap=window.fetch;
    window.fetch=(resource,options)=>{
      if(!String(resource).includes("dubai-survey-") || window.stalledMap)return nativeMap(resource,options);
      window.stalledMap=true;
      return new Promise((_,reject)=>options.signal.addEventListener("abort",()=>{
        window.retriedMap=true;
        reject(options.signal.reason);
      },{once:true}));
    };
  `});
  if(process.env.NO_LANDMARK_WORKER)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const WorkerBase=window.Worker;
    window.Worker=class extends WorkerBase {
      constructor(url,options){
        if(String(url).includes("landmarks.worker"))throw Error("Landmark worker disabled for test");
        super(url,options);
      }
    };
  `});
  if(process.env.FALLBACK)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`
    const nativeFetch=window.fetch;
    window.fetch=(resource,options)=>String(resource).includes("dubai-survey-")
      ?Promise.resolve(new Response("",{status:404})):nativeFetch(resource,options);
    const Native=window.Worker;
    window.Worker=class extends Native {
      constructor(url,options){
        if(String(url).includes("coast.worker"))throw Error("Terrain worker disabled for test");
        super(url,options);
      }
    };
  `});
  if(process.env.RETURNING)await p.send("Page.addScriptToEvaluateOnNewDocument",{source:`localStorage.setItem("lazarus.last-region","${ny?"new-york":"dubai"}")`});
  await p.send("Page.navigate",{url:(process.env.GAME_URL??"http://127.0.0.1:4178")+"/play/"+(process.env.BENCH?"?bench":"")});
  await p.until('document.querySelector("#menu") && !document.querySelector("#menu").classList.contains("hidden")',70);
  const menu=Math.round(await p.ev('performance.getEntriesByName("menu:interactive")[0]?.startTime??performance.now()'));
  const center=selector=>p.ev(`(()=>{const b=document.querySelector('${selector}');b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  if(drive){
    for(const target of ['#menu [data-action="missions"]','#mission-list [data-mission="m11"]']){
      await p.until(`!!document.querySelector('${target}')?.getClientRects().length`,10);
      const [x,y]=await center(target);
      await sleep(130);
      for(const type of ["mousePressed","mouseReleased"])await p.send("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1});
    }
    await p.until('document.querySelector("#b-code").textContent==="M-11"',10);
  }
  const selector=drive?'#briefing [data-action="launch"]':'#menu [data-action="'+id+'"]';
  // The briefing sheet moves during its entrance. Click the actual Launch
  // button even on a zero-dwell run, while the previous sheet is fading.
  if(drive)await p.until(`(()=>{const b=document.querySelector('${selector}'),r=b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,5);
  const [x,y]=await center(selector);
  if(process.env.HOVER){
    await sleep(500); // allow menu animation to settle before moving the mouse
    await p.send("Input.dispatchMouseEvent",{type:"mouseMoved",x,y});
    await p.until(`document.querySelector('${selector}').matches(':hover')`,2);
  }
  await sleep(Number(process.env.DWELL??180));
  if(process.env.PROFILE){await p.send("Profiler.enable");await p.send("Profiler.start");}
  const click=await p.ev(`(()=>{
    window.start=performance.now();window.frames=[];window.seen=0;window.drawn=0;
    requestAnimationFrame(function tick(){
      frames.push(performance.now()-start);
      if(!seen && (${ny} || document.querySelector(".gulf-credit")?.hidden===false) && !document.querySelector("#hud").classList.contains("hidden"))seen=performance.now()-start;
      if(seen&&!drawn && performance.getEntriesByName("earth:first-render").length &&
          !document.querySelector(".cut").getAnimations().length && (!${drive}||document.body.innerText.includes("step outside")) && (${ny} || document.querySelector(".player-map")?.hidden===false) &&
          (${id!=="rooftop"} || document.querySelector("#hud").classList.contains("away")) &&
          (!["burj","marina","waterfront"].includes(${JSON.stringify(id)}) || document.querySelector("#hud").classList.contains("away"))){
        drawn=performance.now()-start;
        window.drawnFrame=frames.length;
      }
      if(frames.length<12000)requestAnimationFrame(tick);
    });
    return Math.round(start);
  })()`);
  for(const type of ["mousePressed","mouseReleased"])await p.send("Input.dispatchMouseEvent",{type,x,y,button:"left",clickCount:1});
  console.log(id,"menu ms",menu,"click",click);
  await p.until("window.seen>0 || document.body.innerText.includes('Dubai unavailable')",125);
  assert.ok(await p.ev("seen"),id+" startup failed");
  await p.until("window.drawn>0",15);
  console.log("Click to city HUD and first scene update (ms)",await p.ev("[Math.round(seen),Math.round(drawn)]"));
  if(ny&&process.env.BENCH)console.log(await p.ev("window.__saad?.earthSide?.world.timings"));
  if(drive){
    for(const type of ["keyDown","keyUp"]){
      await p.send("Input.dispatchKeyEvent",{type,code:"KeyG",key:"g",windowsVirtualKeyCode:71});
      await sleep(90);
    }
  }
  if(!process.env.IMMEDIATE_SHOT)await sleep(400);
  if (!process.env.TIMING_ONLY) await shot("arrival");
  if(process.env.PROFILE && dir && !process.env.FULL_PROFILE)writeFileSync(dir+"/cpu.cpuprofile",JSON.stringify((await p.send("Profiler.stop")).result.profile));
  await sleep(900);
  if (!process.env.TIMING_ONLY) await shot("one-second");
  await sleep(5200);
  if(ny)await p.until('performance.getEntriesByName("earth:shadows").length>0',80);
  if(ny)await sleep(1200);
  if(drive)await p.until('document.querySelector("#hud").classList.contains("away") && document.body.innerText.includes("hangar")',18);
  if(process.env.DELAY_MAP||process.env.STALL_MAP||process.env.CHECK_DETAIL)await p.until('performance.getEntriesByName("dubai:detail").length>0',95);
  const report=await p.ev(`(()=>{
    const entries=performance.getEntriesByType('resource').map(e=>[e.name.split('/').at(-1),Math.round(e.startTime-start),Math.round(e.responseEnd-start),e.encodedBodySize,e.decodedBodySize]);
    // Include every frame interval after the first scene, even the
    // ones immediately following the transition from the menu.
    const times=frames.slice(window.drawnFrame).map((t,i)=>t-frames[window.drawnFrame+i-1]).sort((a,b)=>a-b);
    const canvas=document.getElementById("game");
    return {menu:${menu},click:${click},size:[canvas.width,canvas.height],dpr:devicePixelRatio,entries,marks:performance.getEntriesByType("mark").map(e=>[e.name,Math.round(e.startTime-start)]),boot:longTasks.filter(x=>x[0]<start),heavy:longTasks.filter(x=>x[0]>start-200).map(x=>[Math.round(x[0]-start),x[1]]),seen,drawn,frames,
      stats:{fps:Math.round(times.length*1000/times.reduce((a,b)=>a+b,0)),p95:times[Math.floor(times.length*.95)],stalls:times.filter(v=>v>34).length,max:Math.max(...times)}}})()`);
  if(process.env.PROFILE && dir && process.env.FULL_PROFILE)writeFileSync(dir+"/cpu.cpuprofile",JSON.stringify((await p.send("Profiler.stop")).result.profile));
  await shot("street");
  if(dir)writeFileSync(dir+"/profile.json",JSON.stringify(report));
  console.log(report.marks.filter(([key])=>key.startsWith("dubai:")||key.startsWith("earth:")));
  if(process.env.STALL_MAP)assert.ok(await p.ev("window.retriedMap"),"Stalled survey was not cancelled");
  if(process.env.DELAY_MAP||process.env.STALL_MAP){
    assert.ok(report.marks.some(([key])=>key==="dubai:skyline"));
    assert.ok(report.drawn<Math.max(...report.entries.filter(([file])=>file.startsWith("dubai-survey-")).map(e=>e[2])),"Waited for late map");
  }
  if(process.env.PROFILE)console.log(report.marks,report.entries.filter(e=>e[3]>80000||e[2]-e[1]>500));
  console.log(report.heavy.slice(0,16),report.stats);
  const fetched=name=>report.entries.some(([file])=>file===name);
  const required=report.entries.filter(([file])=>/^(session|dubai|landmarks)-[^.]+\.js$/.test(file));
  const detail=report.entries.filter(([file])=>file.startsWith("dubai-survey-")||file==="dubai-parks.json"||file==="dubai-land.bin");
  if(required.length&&detail.length)assert.ok(Math.min(...detail.map(e=>e[1]))>=Math.max(...required.map(e=>e[2]))-1,"Survey competing with game code");
  if(process.env.DELAY_PILOT){
    const scan=report.entries.find(([file])=>file==="8.bin");
    assert.ok(scan&&scan[1]>report.drawn+1300&&scan[3]>0,"Expected full pilot after arrival");
  }
  if(process.env.BURST){
    assert.ok(fetched("8.bin")&&fetched("person.bin"),"Pilot assets were not fetched");
    const ids=id==="burj"?[0,1,2,3]:[4,5,6,7];
    for(const i of ids)for(const suffix of [".bin","-face.webp","-cloth.webp"])assert.ok(fetched(i+suffix),"Missing resident "+i+suffix);
    assert.ok(report.stats.max<100,"At least one 100ms hitch while streaming");
  }
  if(process.env.FALLBACK)assert.ok(fetched("dubai-atlas.bin"),"Missing map fallback");
  if(process.env.CHECK_DETAIL){
    const pieces=new Map();
    for(const [file,,,size] of detail)if(file.startsWith("dubai-survey-")&&size>0)pieces.set(file.split("?")[0],size);
    assert.ok(pieces.size>1&&[...pieces.values()].reduce((a,b)=>a+b,0)>2000000,"Full survey missing");
    if(process.env.TRICKLE){
      const limit=await p.ev("window.limit");
      assert.ok(limit>4000&&limit<6000,"A trickle kept the download alive");
      assert.ok(detail.some(([file])=>file.includes("recovery=1")),"No independent retry");
    }
  }
  if(ny){
    assert.ok(!report.entries.some(([file])=>file.startsWith("dubai-survey-")),"Unrequested Dubai survey");
    assert.ok(report.marks.some(([name])=>name==="earth:street"));
  }
  if(id==="burj"){
    assert.ok(!fetched("marina-stone.jpg")&&!fetched("marina-relief.jpg"));
    for(let i=4;i<8;i++)assert.ok(!fetched(i+".bin"),"Unnecessary Marina scan");
  }
  if(id==="waterfront"||id==="marina")assert.ok(fetched("marina-stone.jpg")&&fetched("marina-relief.jpg"));
  assert.ok(await p.ev('document.querySelector("#pause").classList.contains("hidden")'),"Paused on arrival");
  if(process.env.HOVER||process.env.RETURNING)assert.ok(report.entries.some(e=>e[0].startsWith(ny?"session-":"dubai-")&&e[1]<0),"No city warmup");
  assert.deepEqual(p.errors,[]);
  if(process.env.NO_LANDMARK_WORKER)assert.ok(!report.marks.some(([k])=>k==="dubai:landmarks-worker"));
  if(process.env.SLA_MS)assert.ok(report.drawn<Number(process.env.SLA_MS),id+" arrival took "+Math.round(report.drawn)+" ms");
} catch(e){
  if(dir)writeFileSync(dir+"/failed-resources.json",JSON.stringify(await p.ev('performance.getEntriesByType("resource").map(r=>[r.name.split("/").at(-1),r.startTime,r.responseEnd,r.encodedBodySize])')));
  await shot("error");console.log(await p.ev("document.body.innerText.slice(-530)"));throw e;}
finally{await p.close()}
