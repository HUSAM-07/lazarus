// Test the fictional colours, scenery, and cooldowns on a single anonymous procedural lot in a fresh local game.
import assert from "node:assert/strict";
import {open} from "./chrome.mjs";

const page=await open((process.env.GAME_URL??"http://localhost:5198")+"/?bench&mission=rooftop",{width:1000,height:700,maxSeconds:150});
function run(){
  const api=window.__saad,e=api.earthSide,f=e.helicopter.flight,i=api.input;
  const city=e.world.city,ground=e.world.ground,mesh=e.world.scene.getObjectByName("Earth nose pulses");
  const require=(v,message)=>{if(!v)throw Error(message);};
  let time=0;
  const step=(ticks,live=true)=>{for(let j=0;j<ticks;j++){e.tick(1/60,time+=1/60,i,live,100);i.endFrame(1/60);}};
  const tap=(code,live=true)=>{i.press(code);step(1,live);i.release(code);};
  const colours=()=>Array.from({length:mesh.count},(_,n)=>Array.from(mesh.instanceColor.array.slice(n*3,n*3+3)));
  const blue=c=>c[2]>c[1] && c[1]>c[0],violet=c=>c[0]>c[1]*2 && c[2]>c[1]*2;
  tap("KeyZ");require(mesh.count===0,"a grounded transport emitted a burst");
  // A single cast wall, in a quiet outer procedural block. No landmarks or mission objects are used.
  const list=city.plan.buildings,near=[],hit={normal:f.position.clone(),y:0,kind:"ground"};
  let part,pad,box;
  for(let n=list.length-1;n>=0;n--){
    const b=list[n],p=b.parts[0];
    if(b.height<10 || b.height>27 || !p.solid || p.y0!==0 || p.hx<4 || p.hz<3 || p.y1<9 || p.round || p.taper<.99)continue;
    const radius=Math.hypot(p.hx,p.hz),z=p.z+radius+34;
    const y=e.world.terrain.heightAt(p.x,z);
    if(Math.abs(y-p.foot)>1.2 || Math.abs(p.x)<850 && Math.abs(p.z)<850)continue;
    let count=e.world.solids.query(p.x,z,15,near);
    if(near.slice(0,count).some(v=>v.y1>y+.3 && Math.hypot(v.x-p.x,v.z-z)<Math.hypot(v.hx,v.hz)+11))continue;
    const path=e.world.solids.query(p.x,(z+p.z)/2,(z-p.z)/2+2,near);
    if(near.slice(0,path).some(v=>v.building!==n && v.y1>y+5 && Math.abs(v.x-p.x)<Math.hypot(v.hx,v.hz)+1 && v.z>=p.z && v.z<z))continue;
    count=city.solids.query(p.x,p.z,.5,near);
    const b0=near.slice(0,count).find(v=>v.building===n && Math.abs(v.y1-p.foot-p.y1)<.05);
    if(!b0)continue;
    part=p;pad=f.position.clone().set(p.x,y+.04,z);box=b0;break;
  }
  require(part,"no isolated single-facade fixture");
  // Capture a real GPU row shared by the building's LOD meshes and its paired collision box.
  let row;
  city.object.traverse(mesh=>{
    if(row)return;
    const geom=mesh.geometry, pos=geom?.getAttribute("aPos"),size=geom?.getAttribute("aSize"),tint=geom?.getAttribute("aTint");
    if(!pos||!size||!tint)return;
    for(let n=0;n<pos.count;n++)if(Math.abs(pos.getX(n)-part.x)<.002 && Math.abs(pos.getZ(n)-part.z)<.002 && Math.abs(size.getY(n)-part.y1)<.002){
      row={pos,size,tint,n};return;
    }
  });
  require(row,"no corresponding instanced draw geometry");
  const visibleTop=()=>row.pos.getY(row.n)+row.size.getY(row.n);
  const visual=visibleTop(),solid=box.y1,tint=row.tint.getX(row.n),revision=city.damageRevision;
  f.place(pad,0);tap("KeyR");step(720);require(f.engineOn && f.rotor>.9,"turbine failed at isolated fixture");
  i.press("Space");for(let t=0;t<360 && f.agl<5.5;t++)step(1);i.release("Space");step(260);
  require(!f.grounded && f.agl>3 && f.damage===0,"fixture failed to reach a stable hover");
  i.press("AltLeft");tap("KeyZ");i.release("AltLeft");tap("KeyZ",false);
  require(mesh.count===0,"pause or free-look admitted a burst");
  // Interpose a temporary strip of raised test terrain between the emitters and the real building.
  // Only the effect samples this mock terrain. Vehicle flight and building collision use the real world.
  const fx=e.pulses,realGround=fx.ground;
  fx.ground={height:{heightAt(x,z){return Math.abs(z-(pad.z-25))<3 ? f.position.y+10 : realGround.height.heightAt(x,z);}},waterAt:(x,z)=>realGround.waterAt(x,z)};
  tap("KeyX");require(colours().some(blue),"X did not emit a cyan instance");
  tap("KeyZ");require(colours().some(violet),"Z did not emit a violet instance");
  const regularRemaining=fx.cooldown;
  tap("KeyX");require(regularRemaining>1/60 && !colours().some(blue),"burst reset the normal X cooldown");
  step(35);
  require(city.damageRevision===revision && mesh.count===0,"effect crossed blocking terrain");
  fx.ground=realGround;
  tap("KeyZ");require(mesh.count===0,"repeat Z ignored its cooldown");
  step(70);tap("KeyZ");require(colours().some(violet),"Z failed to recharge");
  const frozen=mesh.instanceMatrix.array.slice(0,16);step(70,false);
  require(mesh.count===1 && frozen.every((v,k)=>v===mesh.instanceMatrix.array[k]) && city.damageRevision===revision,"effect advanced or damaged scenery while paused");
  step(65);require(city.damageRevision===revision+1 && visibleTop()>part.foot+5 && row.tint.getX(row.n)<tint,"first burst did not mark the wall");
  step(45);tap("KeyZ");step(30);
  require(city.damageRevision===revision+2 && e.explosions.smoke.mesh.geometry.instanceCount>=24,"second burst did not send collapse dust to the existing particle pool");
  const settling=box.y1;step(16,false);require(box.y1===settling,"collapse advanced while paused");
  step(100);
  const rubble=visibleTop()-part.foot,collision=box.y1-part.foot;
  require(rubble>.1 && rubble<=2.101 && Math.abs(rubble-collision)<.003,"visible and collision rubble do not match");
  const roof=ground.at(part.x,part.z,solid+1,hit);require(roof.y<solid-4 && roof.y>=box.y1-.02,"footing still uses the old wall");
  e.leave();
  require(Math.abs(visibleTop()-visual)<.0001 && box.y1===solid && row.tint.getX(row.n)===tint && !mesh.visible && !e.explosions.smoke.mesh.geometry.instanceCount,"session reset did not restore the lot/effect pools");
  return {rubble,collision,damageEvents:2};
}
try{
  await page.until("window.__saad?.earthSide?.walk.state==='helicopter'",100);
  const result=await page.ev("("+run.toString()+")()");
  assert.deepEqual(page.errors,[]);console.log("PASS X and Z colours, terrain occlusion, pause, independent cooldowns, procedural collapse, dust, drawn/collision rubble and full reset",result);
}finally{await page.close();}
