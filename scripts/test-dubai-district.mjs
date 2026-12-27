// Load the same regional modules as the flight, check driveable surfaces and measure two views with GPU readback.
import assert from "node:assert/strict";
import {open} from "./chrome.mjs";

const low=process.env.TEST_QUALITY==="low";
const url=(process.env.GAME_URL??"http://localhost:5198")+"/earth-lab.html?only=light&fov=57&msaa=2"+(low?"&q=low":"");
const p=await open(url,{width:1280,height:800,maxSeconds:130});
try{
  await p.until("window.__lab?.ready",90);
  const ground=await p.ev(`(async()=>{const w=__lab.world;await w.prepareDubai();w.setDubai(true);
    const field=w.ground.height,hit={kind:"ground",y:0,normal:__lab.camera.position.clone()};
    return {sea:field.heightAt(-5000,4800),island:field.heightAt(-2300,4700),apron:field.heightAt(2355,-4590),
      bridge:w.ground.at(-830,158*41-67,6.5,hit).y,foot:w.ground.footing(-830,158*41-67,0,hit),
      city:w.scene.getObjectByName("Dubai districts").userData,chart:w.dubaiMap.width};
  })()`);
  assert.ok(ground.sea<0 && ground.island>3 && ground.apron===6);
  assert.ok(ground.bridge>6.1&&ground.foot<3,"walk over or swim below the Marina bridge");
  assert.ok(ground.city.buildings>2300&&ground.chart>=1024);
  const moving=await p.ev(`(()=>{const L=__lab;L.view("-424,8.1,240","-421,10,82");
    for(let i=0;i<4;i++)L.frame(.1);const fleet=L.world.scene.getObjectByName("Dubai moving taxis and saloons");
    const initial=fleet.instanceMatrix.array.slice();for(let i=0;i<10;i++)L.frame(.1);
    const x=fleet.instanceMatrix.array[12],z=fleet.instanceMatrix.array[14],hits=[];
    const n=L.world.solids.query(x,z,.2,hits);
    const found=hits.slice(0,n).some(b=>(Math.abs(b.hx-2.38)<.01||Math.abs(b.hx-2.44)<.01)&&b.hz<1);
    return {cars:fleet.count,moving:fleet.instanceMatrix.array.some((v,i)=>Math.abs(v-initial[i])>.1),solid:found,
      pedestrians:L.world.scene.getObjectByName("People on Dubai pavements").geometry.instanceCount,
      streets:fleet.parent.userData};
  })()`);
  assert.ok(moving.cars>4&&moving.moving&&moving.solid&&moving.pedestrians>0);
  const street=await p.ev("__lab.bench(32)");
  await p.ev(`__lab.view("-2100,85,3050","0,100,1200");__lab.frame(.28);__lab.frame(.28)`);
  assert.equal(await p.ev('__lab.world.scene.getObjectByName("Arabian Gulf and inland water").material.uniforms.hasMirror.value'),1);
  const coast=await p.ev("__lab.bench(32)");
  assert.deepEqual(p.errors,[]);
  console.log("PASS Dubai region, moving traffic, pedestrian batches, coast reflections, bridge deck and GPU samples",JSON.stringify({ground,moving,street,coast,low}));
}finally{await p.close();}
