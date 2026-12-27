import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer} from "vite";

const server=await createServer({
  configFile:false,
  optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,hmr:false,ws:false,watch:null},
});

try{
  const {figure}=await server.ssrLoadModule("/src/earth/dubai/figure.ts");
  const {residentScale,visitorScale}=await server.ssrLoadModule("/src/earth/dubai/face.ts");
  const {bodyMotion}=await server.ssrLoadModule("/src/earth/dubai/motion.ts");
  const {STRIDE}=await server.ssrLoadModule("/src/earth/street/body.ts");

  await test("the close figure includes an enclosed, indexed mouth and the distant figure omits it",()=>{
    for(const low of [true,false]){
      const geometry=figure(low);
      const position=geometry.getAttribute("position"),paint=geometry.getAttribute("aPaint");
      const index=geometry.getIndex(),inside=new Set(),shell=[];
      const vertex=i=>[position.getX(i),position.getY(i),position.getZ(i)];
      for(let i=0;i<index.count;i+=3){
        const triangle=[index.getX(i),index.getX(i+1),index.getX(i+2)];
        assert.ok(triangle.every(v=>v<position.count));
        const bone=paint.getW(triangle[0]);
        if(bone===5){
          const corners=triangle.map(vertex);
          if(corners.every(([x])=>x>0))shell.push(corners);
        }
        if(bone===11)triangle.forEach(v=>inside.add(v));
      }
      const materials=[...new Set([...inside].map(v=>paint.getX(v)))].sort();
      assert.deepEqual(materials,low?[]:[11,12,13]);
      assert.ok(position.array.every(Number.isFinite));
      for(const i of inside){
        const [x,y,z]=vertex(i);
        let surface=-Infinity;
        for(const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]] of shell){
          const dy=y-cy,dz=z-cz, aY=ay-cy,aZ=az-cz,bY=by-cy,bZ=bz-cz;
          const area=aY*bZ-bY*aZ;
          if(Math.abs(area)<1e-9)continue;
          const a=(dy*bZ-bY*dz)/area,b=(aY*dz-dy*aZ)/area,c=1-a-b;
          if(Math.min(a,b,c)>=-1e-6)surface=Math.max(surface,a*ax+b*bx+c*cx);
        }
        assert.ok(surface-x>=.001,`mouth material ${paint.getX(i)} breaks the resting skin at ${[x,y,z]}`);
      }
      geometry.dispose();
    }
  });

  await test("walking and jogging shoes reach their targets and stay supported through stance",()=>{
    const pose=new Float32Array(40),tau=2*Math.PI,segment=.417;
    for(const scales of [residentScale,visitorScale]){
      const animate=bodyMotion(scales);
      for(const walk of [0,.35,1,1.4,2])for(const [id,scale] of scales.entries()){
        for(let frame=-68;frame<=68;frame++){
          const phase=tau*frame/67,stride=STRIDE*scale*(1+.61*Math.max(0,walk-1));
          animate(pose,16,{id,phase,stride,walk},0,frame/60,1/60);
          assert.ok(pose.every(Number.isFinite));
          const support=.5-.11*Math.max(0,walk-1);
          for(let side=0;side<2;side++){
            const i=16+4*side,hip=pose[i],knee=pose[i+1],pitch=hip+knee+pose[i+2];
            const x=segment*(Math.sin(hip)+Math.sin(hip+knee));
            assert.ok(Math.abs(x-pose[i+3])<1e-5,"the posed shoe must meet its forward target");
            const cycle=((phase/tau+side*.5)%1+1)%1;
            if(cycle>support)continue;
            const clearance=Math.max(0,Math.sin(pitch)*(pitch<0?-.184:.082))-.076*(1-Math.cos(pitch));
            const height=.91-pose[32]-segment*(Math.cos(hip)+Math.cos(hip+knee));
            assert.ok(Math.abs(height-(.076+clearance))<1e-5,"the supported shoe must meet the ground");
          }
        }
      }
    }
  });
}finally{
  await server.close();
}
