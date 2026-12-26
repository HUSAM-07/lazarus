// See each operator from outside their window and exercise the real passenger transfers on the apron.
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {open} from "./chrome.mjs";

const out=process.env.TEST_OUT??join(tmpdir(),"lazarus-operator-stations");
const low=process.env.TEST_QUALITY==="low";
mkdirSync(out,{recursive:true});
const page=await open((process.env.GAME_URL??"http://localhost:5198")+"/earth-lab.html?only=light,terrain,airport&fov=46&msaa=2"+(low?"&q=low":""),
  {width:1280,height:800,maxSeconds:120});
try {
  await page.until("window.__lab?.ready",90);
  await page.ev(`(async()=>{
    const {createHelicopterModel}=await import('/src/earth/helicopter/model.ts');
    const {Passengers}=await import('/src/earth/helicopter/passengers.ts');
    const h=createHelicopterModel(${low}), world=__lab.world;
    const q=h.object.quaternion.clone().identity();
    const pose={x:6826,y:8.08,z:2436,quaternion:q,rpm:0,grounded:true,groundSpeed:0};
    world.scene.add(h.object);h.update(0,pose);
    const passengers=new Passengers(h,world.scene,world.ground,world.solids,false);
    window.rig={h,pose,passengers,crew:h.pulseCrew,update:(t)=>{h.update(t,pose);__lab.frame(.016);}};
    __lab.view("6829.65,10.40,2436.55","6827.02,9.82,2434.95");rig.update(.02);
  })()`);
  const shadowProbe=await page.ev(`(async()=>{
    const {ShipShadow}=await import('/src/earth/light/shadows.ts');
    const {earthUniforms}=await import('/src/earth/light/glsl.ts');
    const {h}=rig, origin=earthUniforms.eShipPos.value.clone(), shadow=new ShipShadow(__lab.renderer,origin);
    const caster=h.shadowCaster, old=caster.onBeforeRender;
    let draws=0;
    caster.onBeforeRender=()=>{draws++;};
    try {
      shadow.update(caster,10,0);
      const initial=origin.clone();
      h.object.position.x+=10;
      shadow.update(caster,10,5);
      const delta=origin.x-initial.x, translated=draws;
      h.object.rotation.y+=.1;
      shadow.update(caster,10,5.01);
      return {translated,turned:draws,delta};
    } finally {
      caster.onBeforeRender=old;shadow.dispose();h.update(0,rig.pose);
    }
  })()`);
  assert.deepEqual(shadowProbe,{translated:1,turned:2,delta:10});
  await page.shot(join(out,"operator-window.png"));
  const identities=await page.ev(`(()=>{const {h,crew}=rig;return [h.anchors.passengers.length,
    crew.object.getObjectByName("Dedicated port and starboard operators").geometry.instanceCount,
    crew.muzzles.map(a=>a.position.toArray()),crew.muzzles.map(a=>a.getWorldDirection(a.position.clone()).toArray())]})()`);
  assert.equal(identities[0],6);assert.equal(identities[1],2);
  assert.equal(identities[2][0][0],-identities[2][1][0]);
  assert.ok(identities[3].every(v=>v[2]<-.999));
  assert.equal(await page.ev('Object.hasOwn(rig.crew.object.getObjectByName("Dedicated port and starboard operators").material.defines,"LOW")'),low);
  await page.ev("rig.pose.rpm=.95;rig.pose.grounded=false;rig.update(1);rig.crew.fire(1)");
  assert.deepEqual(await page.ev("rig.crew.muzzles.map(m=>m.children[0].visible)"),[false,true]);
  await page.ev("rig.update(.068)");
  assert.deepEqual(await page.ev("rig.crew.muzzles.map(m=>m.children[0].visible)"),[false,true]);
  assert.ok(await page.ev('!rig.h.object.getObjectByName("Retracting operator windows").visible'));
  await page.shot(join(out,"starboard-pulse.png"));
  await page.ev(`__lab.view("6822.30,10.37,2436.62","6824.98,9.82,2434.95");
    rig.update(.39);rig.crew.fire(0);rig.update(.09)`);
  assert.deepEqual(await page.ev("rig.crew.muzzles.map(m=>m.children[0].visible)"),[true,false]);
  await page.shot(join(out,"port-pulse.png"));
  await page.ev("rig.pose.rpm=0;rig.pose.grounded=true;rig.update(1)");
  const transfer=await page.ev(`(()=>{const {h,passengers:p,crew,pose}=rig;
    p.toggle(true,pose.y);p.tick(18);
    const left=p.outside.mesh.geometry.instanceCount,remain=crew.object.getObjectByName("Dedicated port and starboard operators").geometry.instanceCount;
    crew.fire(0);crew.fire(1);rig.update(.06);
    const active=crew.muzzles.every(m=>m.children[0].visible);
    p.toggle(true,pose.y);p.tick(18);crew.reset();pose.cameraDistance=350;rig.update(.3);
    return {left,remain,active,back:p.cabin.mesh.geometry.instanceCount,
      hidden:crew.object.children.every(k=>k.isMesh?!k.visible:k.children.every(s=>!s.visible))};
  })()`);
  assert.deepEqual(transfer,{left:6,remain:2,active:true,back:6,hidden:true});
  assert.deepEqual(page.errors,[]);
  console.log("PASS separate port/starboard poses and lights, six-passenger transfer, moving windows, culling",out);
} finally {await page.close();}
