// Bake the reusable frontal surface from Infinite, 3D Head Scan (CC BY 3.0).
// Inputs, attribution and coordinate system in docs/earth/person.md.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { open } from "../chrome.mjs";

const dir = process.argv[2], load=name=>readFileSync(join(dir,name));
const glb=load("LeePerrySmith.glb");
assert.equal(createHash("sha256").update(glb).digest("hex"),"402b8a8ac9f03232e6d64b5962929703a069daf99d3c49ac8eb0e48bedc9c576");
const start=glb.byteOffset+28+glb.readUInt32LE(12);
const index=new Uint16Array(glb.buffer,start,53052);
const verts=new Float32Array(glb.buffer,start+106104,9279*3);
const uv=new Float32Array(glb.buffer,start+328800,9279*2);
const W=384,H=512,N=W*H;
const depth=new Float32Array(N),U=new Float32Array(N),V=new Float32Array(N);
const knots=[[-1,-160],[-.164,-108],[.431,-76],[.838,-47],[1.10,-37],[1.64,0],[2.10,24],[3.6,103]];
function height(y){
  for(let i=1;i<knots.length;i++){
    const [a,h]=knots[i-1], [b,k]=knots[i];
    if(y<=b)return h+(k-h)*(y-a)/(b-a);
  }
  return 125;
}
// Register scan to the neutral eye line, nose, lip closure and point of chin.
// Target coordinates span 160 mm by 213 1/3 mm at 2.4 samples per millimetre.
const points=Array.from({length:verts.length/3},(_,i)=>{
  const x=verts[3*i],y=verts[3*i+1],z=verts[3*i+2];
  return {x:192+2.4*(x+.112+.055*(y-1.64))*45.2,
          y:216-2.4*height(y),z:46*z+6*(y-1.64),u:uv[2*i],v:1-uv[2*i+1]};
});
// Orthographic depth pass; use the foremost triangle at overlaps around
// the nostrils and philtrum. Interpolate source UVs within each triangle.
for(let k=0;k<index.length;k+=3){
  const a=points[index[k]],b=points[index[k+1]],c=points[index[k+2]];
  if(Math.max(a.z,b.z,c.z)<12)continue;
  const x0=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x))),x1=Math.min(W-1,Math.floor(Math.max(a.x,b.x,c.x)));
  const y0=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y))),y1=Math.min(H-1,Math.floor(Math.max(a.y,b.y,c.y)));
  const den=(a.x-c.x)*(b.y-c.y)-(b.x-c.x)*(a.y-c.y);
  if(Math.abs(den)<1e-8)continue;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const r=((x-c.x)*(b.y-c.y)-(y-c.y)*(b.x-c.x))/den;
    const s=((y-c.y)*(a.x-c.x)-(x-c.x)*(a.y-c.y))/den,t=1-r-s;
    const i=x+y*W,z=r*a.z+s*b.z+t*c.z;
    if(Math.min(r,s,t)<-1e-6||z<=depth[i])continue;
    depth[i]=z; U[i]=r*a.u+s*b.u+t*c.u; V[i]=r*a.v+s*b.v+t*c.v;
  }
}
if(process.env.PROFILE){
  for(let y=70;y>=-120;y-=5)console.log(y,[0,10,15,20,30,40,50,60,65].map(x=>Math.round(depth[Math.round(216-y*2.4)*W+192+x*2.4])).join(" "));
  process.exit(0);
}

// The same triangle UVs sample the original measured relief and specular
// intensity. The output is a linear data texture, never displayed as colour.
/**
 * Light round a bend of skin (Penner's pre-integrated scattering): x = N·L, y = curvature (0..1/6 per mm).
 * d'Eon's six gaussians, integrated round a ring; what bleeds past the terminator is red.
 */
function makeScatter(d, stride, h) {
  const W = 64, H = 16, G = [[0.0064, [0.233, 0.455, 0.649]], [0.0484, [0.1, 0.336, 0.344]], [0.187, [0.118, 0.198, 0]], [0.567, [0.113, 0.007, 0.007]], [1.99, [0.358, 0.004, 0]], [7.41, [0.078, 0, 0]]];
  for (let j = 0; j < H; j++) {
    const r = 1 / Math.max(0.004, (j / (H - 1)) / 6);
    for (let i = 0; i < W; i++) {
      const th = Math.acos((i / (W - 1)) * 2 - 1), s = [0, 0, 0], w = [0, 0, 0];
      for (let k = -48; k <= 48; k++) {
        const x = (k / 48) * Math.PI * Math.min(1, 9 / r), dist = 2 * r * Math.sin(x / 2), l = Math.max(0, Math.cos(th + x));
        for (let c = 0; c < 3; c++) {
          let q = 0;
          for (const [v, a] of G) q += (a[c] * Math.exp((-dist * dist) / (2 * v))) / (2 * Math.PI * v);
          s[c] += q * l; w[c] += q;
        }
      }
      const k=((h+H-1-j)*stride+i)*4;
      for(let c=0;c<3;c++)d[k+c]=255*Math.sqrt(s[c]/w[c]);
      d[k+3]=255;
    }
  }
}
const p=await open("about:blank");
try {
  for(const [name,file] of [["relief","Infinite-Level_02_Disp_NoSmoothUV-4096.jpg"],["spec","Map-SPEC.jpg"]]){
    await p.ev(`(async()=>{
      const image=new Image(); image.src="data:image/jpeg;base64,${load(file).toString("base64")}";
      await image.decode();
      const ctx=document.createElement("canvas").getContext("2d");
      const n=image.width;
      ctx.canvas.width=n;ctx.canvas.height=n;
      ctx.drawImage(image,0,0);
      const d=ctx.getImageData(0,0,n,n).data;
      window.${name}=(u,v)=>d[(Math.floor(v*n)*n+Math.floor(u*n))*4];
      return n;
    })()`);
  }
  for(const [name,values] of Object.entries({depth,U,V})){
    await p.ev(`window.${name}=new Float32Array(Uint8Array.fromBase64("${Buffer.from(values.buffer).toString("base64")}").buffer);true`);
  }
  const png=await p.ev(`(()=>{
    const w=${W},h=${H},ctx=document.createElement('canvas').getContext('2d');
    ctx.canvas.width=w;ctx.canvas.height=h+16;
    const data=ctx.createImageData(w,h+16), d=data.data;
    for(let i=0;i<w*h;i++){
      d[i*4+3]=255;
      if(depth[i]<26)continue;
      const u=U[i],v=V[i],r=relief(u,v);
      let avg=0;
      for(let a=-4;a<=4;a+=2)for(let b=-4;b<=4;b+=2)avg+=relief(u+a/4096,v+b/4096);
      d[i*4]=(depth[i]-21)*2.5;
      d[i*4+1]=128+7*(r-avg/25)+.9*(r-128);
      d[i*4+2]=spec(u,v);
    }
    // Reuse this sampler for the skin scattering table, even on 16-slot GPUs.
    (${makeScatter.toString()})(d,w,h);
    ctx.putImageData(data,0,0);
    return ctx.canvas.toDataURL("image/png").split(",")[1];
  })()`);
  writeFileSync("public/earth/skin-relief.png",Buffer.from(png,"base64"));
} finally { await p.close(); }
