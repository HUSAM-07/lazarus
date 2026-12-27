// Idlewild to Times Square with the pilot's dolly, turbine, cyclic, pedals and collective controls.
// Launch the same rooftop flight offered on the main menu. No player or aircraft coordinates are staged.
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {open,sleep} from "./chrome.mjs";

const out=process.env.TEST_OUT??join(tmpdir(),"lazarus-rooftop-trip");
mkdirSync(out,{recursive:true});
const warp=Number(process.env.GAME_WARP??8);
const page=await open((process.env.GAME_URL??"http://localhost:5198")+"/play/?bench&warp="+warp,{width:1440,height:900,maxSeconds:warp===1?730:320});
const tap=async k=>{await page.ev('__saad.input.press('+JSON.stringify(k)+')');await sleep(110);await page.ev('__saad.input.release('+JSON.stringify(k)+')');};
const shot=name=>page.shot(join(out,name+".png"));
const until=(expr,sec=25)=>page.until(expr,sec);
function fly() {
  const i=window.__saad.input,f=window.f,center=window.pad.center;
  const trip=window.trip={phase:"climb",time:0,peakSpeed:0,leg:0,yaw:f.heading,lastSink:0,trimEngaged:false,flareStarted:false,hoverCaptured:false};
  const sx=f.position.x,sz=f.position.z, routeHeading=Math.atan2(center.x-sx,sz-center.z);
  const horizontal=Math.hypot(center.x-sx,center.z-sz);
  trip.altitude=window.h.cruiseAltitude;trip.routeLength=horizontal;
  const wrap=x=>Math.atan2(Math.sin(x),Math.cos(x));
  const key=(k,on)=>on?i.press(k):i.release(k);
  const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
  const cyclic=(target,trim,scale)=>target>=trim?clamp((target-trim)/Math.max(.001,scale-trim),0,1):-clamp((trim-target)/Math.max(.001,scale+trim),0,1);
  window.__devTick=dt=>{
    trip.time+=dt;
    let dx=center.x-f.position.x,dz=center.z-f.position.z;
    const dist=Math.hypot(dx,dz),speed=Math.hypot(f.velocity.x,f.velocity.z);
    if(trip.phase==="climb" && f.position.y>=trip.altitude-1.4)trip.phase="cruise";
    if(trip.phase==="cruise" && dist<.55 && speed<.34)trip.phase="descent";
    if(trip.phase==="descent" && f.grounded)trip.phase="landed";
    trip.leg=horizontal-dist;trip.peakSpeed=Math.max(trip.peakSpeed,speed);
    if(trip.phase==="landed") {
      i.release("KeyC","KeyE","KeyQ","Space");i.stick.x=i.stick.y=0;
      window.__devTick=undefined;return;
    }
    if(trip.phase==="climb"){dx=sx-f.position.x;dz=sz-f.position.z;}
    i.release("KeyT");
    if(trip.phase==="cruise" && !trip.trimEngaged && f.agl>10) {
      i.press("KeyT");trip.trimEngaged=true;
    } else if(f.cruiseTrim && !trip.flareStarted && dist<=f.stoppingDistance+60) {
      i.press("KeyT");trip.flareStarted=true;trip.releaseSpeed=speed;
    }
    if(trip.flareStarted && speed<.6)trip.hoverCaptured=true;
    const d=Math.hypot(dx,dz),wanted=Math.min(73,Math.sqrt(2*2.6*d),d*.35);
    const vx=d?dx/d*wanted:0,vz=d?dz/d*wanted:0;
    const sn=Math.sin(f.heading),cs=Math.cos(f.heading);
    const vf=f.velocity.x*sn-f.velocity.z*cs,vr=f.velocity.x*cs+f.velocity.z*sn;
    const drag=.025+.00069*speed;
    const af=clamp(.55*(vx*sn-vz*cs-vf)+vf*drag,-4.3,6.3);
    const ar=clamp(.55*(vx*cs+vz*sn-vr)+vr*(drag+.042+.0004*Math.abs(vr)),-4.5,4.5);
    const px=cyclic(Math.atan2(ar,9.81),clamp(-.045*vr,-.51,.51),.47),py=-cyclic(-Math.atan2(af,9.81),clamp(.04*vf,-.59,.49),.57);
    const stick=Math.max(1,Math.hypot(px,py));i.stick.x=px/stick;i.stick.y=py/stick;
    if(f.cruiseTrim || trip.trimEngaged && !trip.flareStarted)i.stick.y=0;
    if(trip.flareStarted && !trip.hoverCaptured)i.stick.x=i.stick.y=0;
    const goal=dist<130?-1.0328800388:routeHeading;
    const yawCommand=wrap(goal-f.heading)-.38*wrap(f.heading-trip.yaw)/Math.max(.001,dt);
    trip.yaw=f.heading;key("KeyE",yawCommand>.015);key("KeyQ",yawCommand<-.015);
    const airHeight=f.position.y+f.velocity.y*.7;
    key("Space",trip.phase!=="descent" && airHeight<trip.altitude-.45);
    key("KeyC",trip.phase==="descent" || airHeight>trip.altitude+.45);
    if(trip.phase==="descent" && f.agl<1 && f.velocity.y<0)trip.lastSink=-f.velocity.y;
  };
}
function walkTo(target) {
  const i=window.__saad.input,w=window.w;
  window.walkGoalReached=false;
  window.__devTick=()=>{
    const dx=target.x-w.position.x,dz=target.z-w.position.z;
    if(Math.hypot(dx,dz)<.30){
      i.release("KeyW");window.__devTick=undefined;window.walkGoalReached=true;return;
    }
    const aim=Math.atan2(dx,-dz)-Math.atan2(w.astro.camHeading.x,-w.astro.camHeading.z);
    i.look.x=Math.atan2(Math.sin(aim),Math.cos(aim));i.press("KeyW");
  };
}
try {
  await until("window.__saad && !document.querySelector('#menu').classList.contains('hidden')",100);
  await page.send("Emulation.setFocusEmulationEnabled",{enabled:true});
  await page.send("Page.bringToFront");
  const button=await page.ev("(()=>{const b=document.querySelector('[data-action=rooftop]').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()");
  for(const type of ["mousePressed","mouseReleased"])await page.send("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,...button});
  await until("window.__saad.earthSide?.walk.state==='helicopter'",145);
  await page.ev("Object.assign(window,{e:__saad.earthSide,h:__saad.earthSide.helicopter,w:__saad.earthSide.walk});window.f=h.flight;window.pad=e.world.square.rooftop");
  // The flight controls must work while downtown is still streaming.
  await page.ev("__saad.input.press('ArrowUp')");await until("f.position.x>6825");await page.ev("__saad.input.release('ArrowUp')");
  await until("f.safeExit");await tap("KeyR");await until("f.rotor>.89");
  await until("pad.available && pad.center.y>100 && h.cruiseAltitude>100",60);
  await shot("idlewild-cockpit");await page.ev("("+fly.toString()+")()");
  const start=Date.now(),wallLimit=warp===1?590:165;
  let samples,skyline=false;
  while(Date.now()-start<wallLimit*1000){
    const state=await page.ev("({phase:trip.phase,time:Math.round(trip.time),xy:[Math.round(f.position.x),Math.round(f.position.z)],alt:Math.round(f.position.y),distance:Math.round(trip.leg),damage:f.damage})");
    if(state.damage)throw Error("Damaged during the approach "+JSON.stringify(state));
    if(state.phase==="cruise" && state.distance>500 && !samples)samples={cruise:await page.ev("__bench(45)")};
    if(state.phase==="descent" && !skyline){await shot("times-square-approach");skyline=true;}
    if(state.phase==="landed")break;
    await sleep(800);
  }
  const landing=await page.ev("({...trip,feet:f.supportedWheels,offset:Math.hypot(f.position.x-pad.center.x,f.position.z-pad.center.z),height:f.position.y,deck:pad.center.y,damage:f.damage,surface:f.surface})");
  assert.equal(landing.phase,"landed",JSON.stringify(landing));assert.equal(landing.feet,3);assert.equal(landing.damage,0);
  assert.ok(landing.offset<1 && Math.abs(landing.height-landing.deck)<.30 && landing.lastSink<2.6);
  assert.ok(landing.trimEngaged && landing.releaseSpeed>68 && landing.hoverCaptured,"T cruise and hands-off capture of the approach hover");
  assert.ok(landing.peakSpeed>60 && landing.routeLength>6500 && landing.surface==="roof");
  assert.equal(await page.ev("e.map.span"),192,"final approach map shows 96 metres across");
  await until("f.velocity.lengthSq()<.14");await tap("KeyR");await until("f.safeExit");
  assert.ok(samples?.cruise,'captured an airborne frame benchmark');
  samples.rooftop=await page.ev("__bench(45)");
  await shot("times-square-touchdown");
  await tap("KeyY");await until("h.passengers.state==='outside' && h.passengers.outside.mesh.geometry.instanceCount===6");
  await tap("KeyG");await until("w.state==='walking' && Math.abs(w.position.y-pad.center.y)<1");
  const walk=async expr=>{await page.ev("("+walkTo.toString()+")("+expr+")");await until("window.walkGoalReached",25);};
  await walk("pad.roofApproach");await walk("pad.roofDoor");await walk("pad.cabin");
  await until("w.prompt?.text==='Ride to Seventh Avenue'");await tap("KeyF");
  await until("Math.abs(pad.cabin.y-pad.streetDoor.y)<.01 && w.prompt?.text==='Ride to the helipad'",warp===1?60:32);
  await walk("pad.streetDoor");samples.street=await page.ev("__bench(45)");await shot("seventh-avenue");
  assert.ok(await page.ev("Math.abs(w.position.y-pad.streetDoor.y)<.7 && pad.center.y-w.position.y>90"));
  assert.deepEqual(page.errors,[]);
  const renderer=await page.ev("(()=>{const gl=__saad.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);})()");
  console.log("PASS Idlewild dolly, takeoff, cross-city flight, three-wheel rooftop touchdown, exit, working roof lift and public sidewalk.",JSON.stringify({landing,renderer,gpuFenceBenchmark:samples,out},null,2));
} catch(error) {
  console.error(await page.ev("typeof f==='undefined'?document.body.innerText.slice(-580):({walk:w.state,prompt:w.prompt,walker:w.position.toArray(),helicopter:f.position.toArray(),airspeed:f.velocity.toArray(),trip:window.trip,damage:f.damage,wheels:f.supportedWheels,agl:f.agl,engine:f.engineOn,grounded:f.grounded,rotor:f.rotor,notice:f.notice,cabin:pad?.cabin?.toArray(),errors:undefined})"));
  if(page.errors.length)console.error(page.errors);await shot("failed");throw error;
} finally {await page.close();}
