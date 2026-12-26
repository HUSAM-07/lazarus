import {BufferGeometry,CanvasTexture,DoubleSide,Float32BufferAttribute,Mesh,MeshBasicMaterial} from "three";
import {EARTH} from "../layout";
import {withEarthLight} from "../light";
import type {SolidBox} from "../types";
import {dubaiIslandHeight} from "./landmarkIslands";
import type {P2} from "./landmarkKit";
import {mainlandHeight} from "./layout";

const awayX=-EARTH.sun.x/EARTH.sun.y,awayZ=-EARTH.sun.z/EARTH.sun.y;
const zones=[
  {x:0,z:0,hx:115,hz:115,y:6},{x:-1720,z:2770,hx:100,hz:80,y:5.1},
  {x:810,z:-2320,hx:80,hz:60,y:6},{x:2300,z:-4850,hx:1870,hz:390,y:6},
];
function silhouette(box:SolidBox,floor:number):P2[]{
  const c=Math.cos(box.angle),s=Math.sin(box.angle),p:P2[]=[];
  for(const y of [box.y0,box.y1])for(const u of [-box.hx,box.hx])for(const v of [-box.hz,box.hz]){
    const h=Math.max(0,y-floor);
    p.push([box.x+u*c+v*s+awayX*h,box.z-u*s+v*c+awayZ*h]);
  }
  p.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const half=(points:P2[])=>{
    const hull:P2[]=[];
    for(const q of points){
      while(hull.length>1){
        const a=hull[hull.length-2],b=hull[hull.length-1];
        if((b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0])>0)break;
        hull.pop();
      }
      hull.push(q);
    }
    hull.pop();return hull;
  };
  return [...half(p),...half(p.reverse())];
}

/** A single static coverage atlas from the buildings' stepped collision solids. */
export async function landmarkShadows(boxes:SolidBox[],breathe:()=>Promise<void>){
  if(typeof document==="undefined")return;
  const atlas=document.createElement("canvas");atlas.width=1024;atlas.height=512;
  const ctx=atlas.getContext("2d");if(!ctx)return;
  const positions:number[]=[],uv:number[]=[],indices:number[]=[];
  for(const [zone,site] of zones.entries()){
    const footprints:P2[][]=[];let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(const b of boxes){
      if(Math.abs(b.x-site.x)>site.hx||Math.abs(b.z-site.z)>site.hz||b.y1<site.y+2)continue;
      const hull=silhouette(b,site.y);footprints.push(hull);
      for(const [x,z] of hull){x0=Math.min(x0,x);z0=Math.min(z0,z);x1=Math.max(x1,x);z1=Math.max(z1,z);}
    }
    if(!footprints.length)continue;
    x0-=6;x1+=6;z0-=6;z1+=6;
    const width=x1-x0,depth=z1-z0,pad=4,sx=(1024-2*pad)/width,sz=(128-2*pad)/depth,y0=zone*128;
    const path=new Path2D();
    for(const polygon of footprints){
      for(let i=0;i<polygon.length;i++){
        const px=(polygon[i][0]-x0)*sx+pad,py=(polygon[i][1]-z0)*sz+y0+pad;
        if(i)path.lineTo(px,py);else path.moveTo(px,py);
      }
      path.closePath();
    }
    ctx.fillStyle="#243445";ctx.filter="blur(0.55px)";ctx.fill(path);
    const nx=Math.ceil(width/45),nz=Math.ceil(depth/45),start=positions.length/3;
    for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
      const u=i/nx,v=j/nz,x=x0+u*width,z=z0+v*depth;
      const ground=Math.max(0,mainlandHeight(x,z),dubaiIslandHeight(x,z));
      positions.push(x,ground+.34,z);
      uv.push((pad+u*(1024-2*pad))/1024,1-(y0+pad+v*(128-2*pad))/512);
      if(i&&j){const n=start+j*(nx+1)+i;indices.push(n-nx-2,n-1,n,n-nx-2,n,n-nx-1);}
    }
    await breathe();
  }
  const map=new CanvasTexture(atlas),mat=withEarthLight(new MeshBasicMaterial({map,color:0x71818a,transparent:true,opacity:.30,side:DoubleSide,depthWrite:false}),{unlit:true});
  const g=new BufferGeometry();g.setAttribute("position",new Float32BufferAttribute(positions,3));g.setAttribute("uv",new Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeBoundingSphere();
  const mesh=new Mesh(g,mat);mesh.name="Dubai landmark ground shadows";mesh.matrixAutoUpdate=false;mesh.renderOrder=1;
  return {mesh,dispose(){g.dispose();mat.dispose();map.dispose();}};
}
