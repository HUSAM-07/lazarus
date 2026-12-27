// Inspect regional streaming, underwater footing, venue actions and the distant skyline.
import assert from "node:assert/strict";
import {open} from "./chrome.mjs";
import {mkdirSync} from "node:fs";
const out=process.env.SHOTS,low=process.env.TEST_QUALITY==="low";
if(out)mkdirSync(out,{recursive:true});
const p=await open((process.env.GAME_URL||"http://127.0.0.1:5198")+"/earth-lab.html?only=light&fov=55&msaa=2"+(low?"&q=low":""),{width:1440,height:900,maxSeconds:150});
try{
  await p.until("window.__lab?.ready",90);
  const meta=await p.ev(`(async()=>{const w=__lab.world;await w.prepareDubai();w.setDubai(true);
    const d=w.dubaiDistrict;
    const use=(x,z)=>d.venues.use(__lab.camera.position.clone().set(x,6.22,z));
    return {...d.survey.group.userData,west:d.heightAt(107,7350),east:d.heightAt(60,7130),allure:d.heightAt(51,6550),
      spice:use(-312.1,-7141),fountain:use(171,-88),dry:d.heightAt(118,7223)};
  })()`);
  console.log("Atlas:",meta);
  assert.ok(meta.roads>240000 && meta.houses>125000 && meta.tiles>100);
  assert.ok(meta.west<0 && meta.east<0 && meta.allure<0 && meta.dry>=6);
  assert.match(meta.spice,/saffron/);assert.match(meta.fountain,/show/);
  for(const destination of [0,1]){
    const result=await p.ev(`(()=>{
      const r=__lab.world.dubaiDistrict.patrol;
      r.board(true);r.route.select(r.position,${destination});
      r.route.active=true;
      const input={usePad(){},down(){return false},justPressed(){return false},pad:{x:0}};
      for(let i=0;i<14000&&r.route.active;i++)r.tick(.06,input);
      const report={x:r.position.x,z:r.position.z,remaining:r.route.remaining,status:r.status.split("\\n")[0]};
      r.reset();return report;
    })()`);
    console.log("Full city cruise",result);
    assert(result.remaining<10);
  }
  // Read back only in the lab. A valid shader alone cannot catch a blank
  // mirror, a partial cube swap or a stale district after fast travel.
  const mirror=await p.ev('('+function(){
    const L=__lab,gl=L.renderer.getContext();
    let u;
    L.world.dubaiDistrict.object.traverse(m=>{if(m.material?.uniforms?.dMirror)u=m.material.uniforms});
    const step=n=>{for(let i=0;i<n;i++)L.frame(1/60)};
    L.view("-662,7.7,1018.5","-625,7,1008");step(8);
    const first=u.dMirror.value;
    L.view("-637,7.8,7210","-554,32,6740");step(3);
    const held=u.dMirror.value===first&&u.dWeight.value===0;
    step(4);
    const tex=u.dMirror.value;
    const active=tex!==first&&u.dWeight.value===1;
    const w=tex.image[0].width,px=new Uint8Array(w*w*4);
    const old=gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),fb=gl.createFramebuffer();
    let hits=0,faces=0;
    try{
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,fb);
      for(let face=0;face<6;face++){
        const count=hits;
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_CUBE_MAP_POSITIVE_X+face,L.renderer.properties.get(tex).__webglTexture,0);
        gl.readPixels(0,0,w,w,gl.RGBA,gl.UNSIGNED_BYTE,px);
        for(let i=3;i<px.length;i+=4)if(px[i]&&px[i-2])hits++;
        if(hits>count)faces++;
      }
    }finally{gl.bindFramebuffer(gl.READ_FRAMEBUFFER,old);gl.deleteFramebuffer(fb)}
    L.view("5100,2520,1250","1670,0,-3280");step(1);
    return {held,active,hits,faces,w,highOff:u.dWeight.value===0};
  }.toString()+')()');
  console.log("Glass reflection",mirror);
  assert.ok(mirror.held&&mirror.active&&mirror.highOff&&mirror.hits>100&&mirror.faces>=2);
  assert.equal(mirror.w,low?64:128);
  for(const [name,cam,look] of [
    ["safa","-662,7.7,1018.5","-625,7,1008"],["waterfront","-637,7.8,7210","-554,32,6740"],
    ["street","-568,7.7,1413","-539,12,1405"],
    ["patrol-front","2391,7.65,-4572","2394,7.35,-4579"],["buggy-front","12663,7.5,1605","12656,7,1600"],
    ["interchange","6840,149,-360","6480,0,-255"],["e11-bridge","-498,63,743","-181,10,900"],
    ["dunes","14444,126,2424","13000,25,1651"],["camp","13268,54,2812","13247,46,2806"],
    ["east","6240,1350,-1800","-1300,0,1100"],["jlt-aerial","570,341,7550","-234,95,6890"],
    ["dxb","1470,410,-4120","2270,17,-5000"],["creek","-560,100,-7290","-280,15,-7075"],
    ["skybridge","-3090,103,3740","-2875,65,3927"],["marina-water","-637,4.2,7210","-554,32,6740"],
    ["downtown","-358,320,402","115,85,-80"],["arrival","5100,2520,1250","1670,0,-3280"],
    ["palm-coast","-4320,1310,4420","-2240,0,4760"],["lake","100,9,7220","59,21,7086"],
  ]){
    const perf=await p.ev(`(()=>{const L=__lab;L.view("${cam}","${look}");for(let i=0;i<3;i++)L.frame(.25);
      return L.bench(24)})()`);
    console.log(name,perf.total,perf.triangles,perf.calls);
    if(out)await p.shot(out+"/"+name+".png");
  }
  assert.deepEqual(p.errors,[]);
}finally{await p.close();}
