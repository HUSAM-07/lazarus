import assert from "node:assert/strict";
import {CatmullRomCurve3, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3} from "three";
import {createServer} from "vite";

const server=await createServer({
  configFile:false,
  optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,hmr:false,ws:false,watch:null},
});

try {
  const {groundMesh}=await server.ssrLoadModule("/src/earth/dubai/gulf.ts");
  const {mainlandHeight}=await server.ssrLoadModule("/src/earth/dubai/layout.ts");
  const {DESERT_TRAIL}=await server.ssrLoadModule("/src/earth/dubai/desertPlan.ts");

  for(const z of [1580,1600,1610,1640]){
    for(let x=5200;x<=12630;x+=5)assert.equal(mainlandHeight(x,z),6);
  }

  const path=new CatmullRomCurve3(DESERT_TRAIL.map(([x,z])=>new Vector3(x,0,z)),false,"centripetal");
  let climb=0;
  for(let i=0;i<1200;i++){
    const a=path.getPointAt(i/1200),b=path.getPointAt((i+1)/1200);
    climb=Math.max(climb,Math.abs(mainlandHeight(a.x,a.z)-mainlandHeight(b.x,b.z))/a.distanceTo(b));
  }
  assert.ok(climb<.56,"signposted route slope should stay at or below 56%");

  for(const quality of ["high","low"]){
    const camera=new PerspectiveCamera(64,16/9);
    const {mesh,update}=await groundMesh({quality,camera,breathe:async()=>{}},new MeshBasicMaterial());
    const ray=new Raycaster();
    let error=0,relief=0;
    for(let i=0;i<24;i++){
      const x=12620+(i*.61803399%1)*5570,z=-1000+(i*.379112%1)*4900;
      const y=mainlandHeight(x,z),heading=i*2.39996;
      camera.position.set(x,y+2,z);
      camera.lookAt(x+10*Math.cos(heading),y+2,z+10*Math.sin(heading));
      update(camera.position);
      ray.set(new Vector3(x,190,z),new Vector3(0,-1,0));
      const hit=ray.intersectObject(mesh,false)[0];
      assert.ok(hit,"terrain under an off-road camera must remain drawable");
      relief=Math.max(relief,y-6);
      error=Math.max(error,Math.abs(hit.point.y-y));
    }
    assert.ok(relief>50,"terrain must include substantial dunes");
    assert.ok(error<.002,"triangulated contact surface must agree with the drawn mesh");

    camera.position.set(12620,8,1610);
    camera.lookAt(14800,20,1600);update(camera.position);
    const east=mesh.geometry.drawRange.count;
    camera.lookAt(11200,20,1600);update(camera.position);
    assert.notEqual(mesh.geometry.drawRange.count,east,"turning in place must refresh visible tiles");
    assert.ok(mesh.getObjectByName("Eastern Dubai dune field").visible);
    camera.position.set(0,9,0);update(camera.position);
    assert.equal(mesh.getObjectByName("Eastern Dubai dune field").visible,false);
    console.log("PASS",quality,"route grade",Math.round(climb*100)+"%","largest height difference",error.toFixed(6)+" m");
  }
}finally{
  await server.close();
}
