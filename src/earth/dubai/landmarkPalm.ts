import type {SolidGrid} from "../city/solids";
import {dubaiIslandHeight,islandStrips,shorePoint,type IslandStrip,type Point} from "./landmarkIslands";
import {Batch,asphalt,glass,grass,limestone,pool,sand,skin,type P2} from "./landmarkKit";
import {solid} from "./landmarkBuildings";

const shingles=[skin(0xbc8365),skin(0xb98f73),skin(0xc4a37c)],render=[skin(0xe2d5bc),skin(0xe8d1b2),skin(0xd6c9af)];
export function island(strip:IslandStrip,b:Batch,detail:Batch,grid:SolidGrid){
  const {path,top,kind}=strip;
  const row=(i:number)=>[shorePoint(path,i,-1,true,top),shorePoint(path,i,-1,false,top),shorePoint(path,i,1,false,top),shorePoint(path,i,1,true,top)];
  let previous=row(0);
  for(let i=1;i<path.length;i++){
    const next=row(i);
    for(let j=0;j<3;j++){
      const tint=j===1?(kind==="frond"?skin(0xd8c394):sand):skin(0xe8cc9c);
      b.face([previous[j],next[j],next[j+1]],tint,[0,1,0]);b.face([previous[j],next[j+1],previous[j+1]],tint,[0,1,0]);
    }
    previous=next;
  }
  if(kind==="hotel")return;
  const road=kind==="trunk"?13:kind==="crescent"?7:3.7;
  for(let i=1;i<path.length;i++){
    const a=path[i-1],c=path[i],u:P2=[a.x,a.z],v:P2=[c.x,c.z];
    b.strip(u,v,road+.9,top+.08,limestone);b.strip(u,v,road,top+.14,asphalt);
    if(kind==="trunk")b.strip(u,v,.95,top+.19,grass);
    const dx=c.x-a.x,dz=c.z-a.z,d=Math.hypot(dx,dz),nx=-dz/d,nz=dx/d;
    const style=i%3;
    if(kind==="frond" && i<path.length-2 && i>1){
      for(const s of [-1,1]){
        const t=s>0?.55:.71,half=c.half*.56*s;
        const x=a.x+dx*t+nx*half,z=a.z+dz*t+nz*half,angle=-Math.atan2(dz,dx);
        const y=dubaiIslandHeight(x,z);if(y<3.5)continue;
        const w=12+i%4,d=7.4+i%3,h=5.2+i%2;
        b.box(x,z,w,d,y,y+h,render[style],angle,shingles[style]);
        b.box(x+dx*.026,z+dz*.026,w*.52,d*.85,y+h,y+h+2.6,render[style],angle,shingles[style]);
        solid(grid,x,z,w,d,y,y+h,angle);
        solid(grid,x+dx*.026,z+dz*.026,w*.52,d*.85,y+h,y+h+2.6,angle);
        const bx=x+s*nx*(d*.5+2.7),bz=z+s*nz*(d*.5+2.7);
        detail.box(bx,bz,6.5,2.8,y+.05,y+.13,pool,angle);
        detail.palm(x-dx*.14,z-dz*.14,y,5.3+i%3,i+s*4.1);
      }
    }
    if(kind==="trunk" && i>2 && i<path.length-3){
      for(const side of [-1,1]){
        const x=c.x+side*nx*(road+19),z=c.z+side*nz*(road+19),y=dubaiIslandHeight(x,z);
        if(y<3.5)continue;
        const h=12+(i%3)*3.8;
        b.box(x,z,30,15,y,y+h,render[style],.12,limestone);
        b.box(x,z,18,16,y+5,y+h-.7,glass,.12,limestone);
        solid(grid,x,z,30,15,y,y+h,.12);
        detail.palm(c.x+side*nx*16,c.z+side*nz*16,top,7.2,i);
      }
    }
    if(kind==="crescent" && i%4===1 && Math.abs(c.z-4700)>115){
      const x=c.x+nx*17,z=c.z+nz*17;
      b.box(x,z,30,12,top,top+7,limestone,-Math.atan2(dz,dx),skin(0xb89575));
      solid(grid,x,z,30,12,top,top+7,-Math.atan2(dz,dx));
      detail.palm(c.x-nx*14,c.z-nz*14,top,8,i);
    }
  }
}

/** A salmon-coloured twin-wing resort faces the trunk from the outer crescent. */
export function crescentResort(b:Batch,detail:Batch,grid:SolidGrid){
  const x=-3384,z=4700,y=4.7,pink=skin(0xca9882),trim=skin(0xe8c4a3),copper=skin(0x5e9786,2);
  for(const side of [-1,1]){
    const cz=z+side*51;
    b.box(x,cz,25,79,y,y+42,pink,0,trim);
    solid(grid,x,cz,25,79,y,y+42);
    for(let k=0;k<3;k++){
      const pz=z+side*(19+32*k),height=50+(2-k)*5;
      b.box(x,pz,29,14,y,y+height,pink,0,trim);solid(grid,x,pz,29,14,y,y+height);
      b.cylinder(x,pz,9.4,7.1,y+height,y+height+5,trim,8);
      b.cylinder(x,pz,7.6,.6,y+height+5,y+height+19,copper,8);
      for(let i=0;i<8;i++)detail.box(x+12.62,pz,1,11.8,y+4+i*4.2,y+4.5+i*4.2,trim);
    }
  }
  // A pointed open passage connects the two wings without a phantom wall across the water-facing courtyard.
  for(const side of [-1,1])for(const px of [x-9,x+9]){
    const a:Point=[px,y+26,z+side*13],c:Point=[px,y+41,z];
    b.beam(a,c,2,pink,7);
  }
  b.box(x,z,22,26,y+39,y+47,pink,0,trim);solid(grid,x,z,22,26,y+39,y+47);
}
export {islandStrips};
