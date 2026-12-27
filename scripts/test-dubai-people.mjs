import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {Group,Texture} from "three";
import {createServer} from "vite";

const server=await createServer({
  configFile:false,
  optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,hmr:false,ws:false,watch:null},
});

try{
  const {figure}=await server.ssrLoadModule("/src/earth/dubai/figure.ts");
  const {residentScale,visitorScale,dubaiSpeech,residentExpressions}=await server.ssrLoadModule("/src/earth/dubai/face.ts");
  const {bodyMotion}=await server.ssrLoadModule("/src/earth/dubai/motion.ts");
  const {STRIDE}=await server.ssrLoadModule("/src/earth/street/body.ts");
  const {capture,TRACKS}=await server.ssrLoadModule("/src/person/capture.ts");
  const {closeHair}=await server.ssrLoadModule("/src/earth/dubai/faceMesh.ts");
  const {makeScannedBody,decodeScan}=await server.ssrLoadModule("/src/person/fullScan.ts");
  const {createBones}=await server.ssrLoadModule("/src/person/skeleton.ts");
  const {Mover}=await server.ssrLoadModule("/src/person/gait.ts");

  await test("nine distinct scanned bodies have normalized weights, bounded draws and complete atlases",()=>{
    const hashes=new Set();
    for(let i=0;i<9;i++){
      const base="public/earth/cast/"+i;
      const bytes=readFileSync(base+".bin");
      const data=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
      const {geometry:g,meta}=decodeScan(data);
      assert.ok(meta.every(Number.isFinite));
      const {position,joints,influence}=g.attributes;
      assert.ok(position.count<40000 && g.index.count/3<=37000);
      assert.ok(g.index.array.every(index=>index<position.count));
      assert.ok(joints.array.every(b=>b<15));
      for(let j=0;j<influence.array.length;j+=4){
        const a=influence.array;
        assert.equal(a[j]+a[j+1]+a[j+2]+a[j+3],255);
      }
      hashes.add(createHash("sha256").update(new Uint8Array(position.array.buffer,position.array.byteOffset,position.array.byteLength)).digest("hex"));
      for(const suffix of ["-cloth.webp","-face.webp"]){
        const f=readFileSync(base+suffix);
        assert.equal(f.toString("ascii",8,12),"WEBP");
        assert.ok(f.length<1000000);
        hashes.add(createHash("sha256").update(f).digest("hex"));
      }
      assert.throws(()=>decodeScan(data.slice(0,-2)));
      g.dispose();
    }
    assert.equal(hashes.size,27);
  });

  await test("all nine palettes animate and unload with the original gait and pilot controllers",()=>{
    const move=bodyMotion(),d=new Float32Array(44);
    for(let i=0;i<9;i++){
      const root=new Group(),bones=createBones(root),mover=new Mover(root,bones);
      const b=readFileSync("public/earth/cast/"+i+".bin");
      const scan=makeScannedBody(i,b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),new Texture(),new Texture());
      root.add(scan.mesh);
      const palette=scan.mesh.material.uniforms.palette.value;
      let prev;
      for(let frame=0;frame<64;frame++){
        const phase=frame*Math.PI/16;
        if(i<8){
          d[8]=i;d[4]=phase;d[5]=1;d[9]=.5;
          move(d,16,{id:i,walk:1,stride:1.42,phase},0,frame/60,1/60);
          scan.resident(d,0,frame/60,residentScale[i]);
          assert.equal(scan.expression.x,.5);
        }else{
          mover.update({mode:"walk",speed:1.5,phase,turn:0,steer:0,look:{yaw:0,pitch:0}},1/60);
          scan.pilot(bones,mover.blink,0,frame/60);
        }
        assert.ok(palette.every(matrix=>matrix.elements.every(Number.isFinite)));
        if(frame===16)prev=palette[10].clone();
        if(frame===29)assert.ok(!prev.equals(palette[10]));
      }
      scan.dispose();
      assert.equal(scan.mesh.parent,null);
    }
  });

  await test("capture tracks loop in both directions and blend between walking and running",()=>{
    const sample=(phase,brisk=0,run=0)=>{
      const out=new Float32Array(TRACKS);
      capture(out,phase,brisk,run);
      assert.ok(out.every(Number.isFinite));
      return out;
    };
    const heel=sample(0);
    assert.ok(Math.abs(heel[6]+.2015)<1e-5 && Math.abs(heel[10]-.3066)<1e-5);
    for(const [brisk,run] of [[0,0],[1,0],[0,1],[.34,.57]]){
      assert.deepEqual(sample(-.125,brisk,run),sample(.875,brisk,run));
      const frames=Array.from({length:128},(_,i)=>sample(i/128,brisk,run));
      for(const ch of [6,9,10,13]){
        const values=frames.map(v=>v[ch]);
        assert.ok(Math.max(...values)-Math.min(...values)>.04);
        assert.ok(Math.abs(values[0]-values.at(-1))<.08);
      }
    }
    const a=sample(.44), b=sample(.44,1), r=sample(.44,0,1);
    assert.ok(sample(.44,.5,.5).every((v,i)=>Math.abs(v-(a[i]+b[i]+2*r[i])/4)<1e-6));
  });

  await test("close hair is deterministic and stays within the near mesh budget",()=>{
    const g=closeHair(), again=closeHair();
    const p=g.getAttribute("position");
    assert.ok(p.array.every(Number.isFinite));
    assert.deepEqual(p.array,again.getAttribute("position").array);
    assert.ok(g.index.count>0 && g.index.count/3<=14000);
    assert.ok(g.index.array.every(i=>i<p.count));
    g.dispose();again.dispose();
  });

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

  await test("eye motion leads the head, lids close and only the speaker articulates",()=>{
    const animate=bodyMotion(),express=residentExpressions(),row=new Float32Array(44);
    const actor={id:0,walk:0,phase:0,stride:1.4};
    for(const hz of [30,60,120]){
      dubaiSpeech(0,.8,.5,.6);
      let first=0,steady=0,blinks=0;
      for(let i=0;i<6*hz;i++){
        const time=i/hz;
        for(const id of [0,1]){
          express(row,8,id,time,1/hz,time>=1?.43:0,.07,id===0,.5,.2);
          animate(row,16,actor,5,time,1/hz,id);
          assert.ok(row.every(Number.isFinite));
          assert.ok(Math.abs(row[40])<=.321 && Math.abs(row[41])<=.251);
          if(id===1)assert.equal(row[9],0);
          else {
            if(i>hz)assert.ok(row[9]>.79);
            if(time>=1&&time<1.3)first=Math.max(first,row[40]);
            if(time>=3)steady=Math.max(steady,row[40]);
            if(row[15]>.98)blinks++;
          }
        }
      }
      assert.ok(blinks>0);
      assert.ok(first>steady,"gaze settles after a turn");
    }
    dubaiSpeech(-1,0,0,0);
  });

  await test("walking and jogging shoes reach their targets and stay supported through stance",()=>{
    const pose=new Float32Array(44),tau=2*Math.PI,segment=.417;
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
