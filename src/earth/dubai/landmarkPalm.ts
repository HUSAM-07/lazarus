import type {SolidGrid} from "../city/solids";
import {crescentPoint,DUBAI_PALM_ATLANTIS,DUBAI_ROYAL,dubaiIslandHeight,islandStrips,ROYAL_THETA,shorePoint,type IslandStrip,type Point} from "./landmarkIslands";
import {Batch,asphalt,bright,glass,grass,limestone,pool,sand,silver,skin,type P2} from "./landmarkKit";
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
        for(const face of [-1,1]){
          const k=face*(d*.5+.03);
          detail.box(x+nx*k,z+nz*k,w*.77,.09,y+.38,y+2.42,glass,angle);
          detail.box(x+nx*k,z+nz*k,w*.77,.09,y+3.44,y+5.03,glass,angle);
          detail.box(x+nx*k,z+nz*k,w*.89,.97,y+3.08,y+3.29,limestone,angle);
        }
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
    if(kind==="crescent" && i%4===1 && Math.abs(c.z-4700)>115 && Math.hypot(c.x-DUBAI_ROYAL.x,c.z-DUBAI_ROYAL.z)>258){
      const x=c.x+nx*17,z=c.z+nz*17;
      b.box(x,z,30,12,top,top+7,limestone,-Math.atan2(dz,dx),skin(0xb89575));
      solid(grid,x,z,30,12,top,top+7,-Math.atan2(dz,dx));
      detail.palm(c.x-nx*14,c.z-nz*14,top,8,i);
    }
  }
}

/** A salmon-coloured twin-wing resort faces the trunk from the outer crescent. */
export function crescentResort(b:Batch,detail:Batch,grid:SolidGrid){
  const {x,z}=DUBAI_PALM_ATLANTIS,y=4.7,pink=skin(0xca9882),trim=skin(0xe8c4a3),copper=skin(0x5e9786,2);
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
  // Recessed windows, verandas, colonnades and the stepped outer wings.
  for(const side of [-1,1])for(const face of [-1,1]){
    const wall=x+face*12.5;
    for(let j=0;j<16;j++){
      const dz=13.9+j*4.82,pz=z+side*dz;
      const tower=[19,51,83].some(t=>Math.abs(t-dz)<7.9);
      const px=wall+face*(tower?2.09:.09);
      const floors=tower?11:9;
      for(let i=0;i<floors;i++){
        const yp=y+4.2+i*4.08;
        detail.box(px,pz,.22,3.48,yp,yp+2.83,tinted);
        detail.box(px+face*.62,pz,1.6,4.58,yp-.19,yp+.06,trim);
        detail.box(px+face*1.35,pz,.11,4.45,yp+.23,yp+1.08,glazing);
        detail.box(px+face*1.35,pz,.15,4.45,yp+1.06,yp+1.18,trim);
      }
      detail.box(px,pz,.26,4.45,y+.02,y+3.9,tinted);
      detail.cylinder(wall+face*4.2,pz,.36,.3,y,y+3.52,limestone,8);
      detail.box(wall+face*4.2,pz,1,1,y+3.52,y+3.92,trim);
      detail.box(wall+face*2.4,pz,5.05,4.82,y+3.92,y+4.2,pink,0,trim);
      solid(grid,wall+face*4.2,pz,.68,.68,y,y+3.9);
    }
    const along=x+face*20;
    detail.box(along,z+side*51,5.44,78,y,y+.057,limestone);
    for(let i=0;i<12;i++){
      const zz=z+side*(14+6.46*i);
      detail.box(along,zz,5.47,.089,y+.057,y+.064,copper);
    }
  }
  // A pointed open passage connects the two wings without a phantom wall across the water-facing courtyard.
  for(const side of [-1,1])for(const px of [x-9,x+9]){
    const a:Point=[px,y+26,z+side*13],c:Point=[px,y+41,z];
    b.beam(a,c,2,pink,7);
  }
  b.box(x,z,22,26,y+39,y+47,pink,0,trim);solid(grid,x,z,22,26,y+39,y+47);
  b.box(x-27,z,9,166,y,y+.08,limestone);
  for(let i=-8;i<=8;i++){
    const zz=z+9.8*i;
    detail.box(x-27,zz,9,.06,y+.08,y+.091,copper);
    if(!i)continue;
    detail.cylinder(x-30,zz,.12,.094,y+.07,y+2.9,copper,8);
    detail.cylinder(x-30,zz,.26,.2,y+2.9,y+3.44,bright,8);
    detail.cylinder(x-30,zz,.29,.06,y+3.44,y+3.7,copper,8);
  }
  for(let i=-4;i<=4;i++){
    if(!i)continue;
    detail.palm(x-32,z+i*16,y,6.9+(i%2)*.9,i);
    detail.box(x-23,z+i*20,1.12,5.5,y+.08,y+.56,trim);
  }
  for(const side of [-1,1]){
    b.box(x+28,z+side*66,14,29,y,y+.16,trim);
    b.box(x+28,z+side*66,11.8,26.8,y+.12,y+.2,pool);
    for(let i=0;i<5;i++)detail.palm(x+37,z+side*(28+i*14),y,6.8+i%3,i*1.7);
  }
}
export {islandStrips};

const ivory=skin(0xe7dac4),champagne=skin(0xd6c3a6),glazing=skin(0x5f8999,1),
  tinted=skin(0x345b68,1),leaves=skin(0x56754b,7),soffit=skin(0xa28c73);

function roundedPlan(x:number,z:number,w:number,d:number,r:number,angle:number):P2[]{
  const c=Math.cos(angle),s=Math.sin(angle),points:P2[]=[];
  for(let corner=0;corner<4;corner++){
    const cx=(corner===0||corner===3?1:-1)*(w*.5-r),cz=(corner<2?1:-1)*(d*.5-r);
    for(let i=0;i<=3;i++){
      const a=corner*Math.PI/2+i*Math.PI/6,u=cx+Math.cos(a)*r,v=cz+Math.sin(a)*r;
      points.push([x+u*c+v*s,z-u*s+v*c]);
    }
  }
  return points;
}

/** Terraced wings step down toward the sky bridge, leaving sightlines through each wing. */
export function royalResort(b:Batch,detail:Batch,grid:SolidGrid){
  const y=4.7;
  const wings=[
    {t:-.152,width:55,offset:0,levels:[51,78,109,139,173]},
    {t:-.097,width:55,offset:3,levels:[51,75,102,134]},
    {t:-.045,width:49,offset:0,levels:[45,69,102]},
    {t:.048,width:48,offset:-5,levels:[43,72,101]},
    {t:.103,width:56,offset:0,levels:[47,70,101,139]},
    {t:.156,width:56,offset:3,levels:[50,80,111,147,163]},
  ];
  for(const [index,wing] of wings.entries()){
    const t=ROYAL_THETA+wing.t,core=crescentPoint(t,wing.offset-3),roof=wing.levels[wing.levels.length-1];
    b.box(core.x,core.z,21,24,y,roof-1,tinted,core.angle,champagne);
    solid(grid,core.x,core.z,21,24,y,roof-1,core.angle);
    for(const [level,top] of wing.levels.entries()){
      const side=index<3?1:-1;
      const p=crescentPoint(t+side*((level%3)-1)*.008,wing.offset+[0,-5,5,-3,1][level]);
      const w=wing.width+[0,6,-4,4,-11][level],d=[37,35,31,30,27][level];
      const bottom=level===0?y:wing.levels[level-1]+3.2;
      const plan=roundedPlan(p.x,p.z,w,d,3.8,p.angle),inner=roundedPlan(p.x,p.z,w-1.7,d-1.7,3,p.angle);
      b.loft(plan,plan,bottom,bottom+1.5,soffit);
      b.loft(inner,inner,bottom+1.3,top-1.3,level%2===0?glazing:tinted);
      b.loft(plan,plan,top-1.35,top,ivory,champagne);
      solid(grid,p.x,p.z,w-.9,d-.9,bottom,top,p.angle);
      // Broad balcony slabs read from the water. The glazing adds its own mullions.
      for(let f=bottom+4.2;f<top-1.8;f+=3.76){
        detail.loft(plan,plan,f-.24,f,ivory);
        detail.loft(inner,inner,f+.06,f+.56,glazing);
      }
      for(const end of [-1,1]){
        const along=end*(w*.5-2.8),c=Math.cos(p.angle),s=Math.sin(p.angle);
        const qx=p.x+along*c+p.nx*4,qz=p.z-along*s+p.nz*4;
        b.box(qx,qz,2.2,d-11,bottom,top,ivory,p.angle);
      }
      if(level===wing.levels.length-1 || level===1 || level===3){
        const px=p.x+p.nx*(d*.5-4.4),pz=p.z+p.nz*(d*.5-4.4);
        detail.box(px,pz,w*.54,6.5,top,top+.48,ivory,p.angle);
        detail.box(px,pz,w*.50,5.9,top+.48,top+.54,pool,p.angle);
        for(const end of [-1,1]){
          const qx=px+end*w*.37*Math.cos(p.angle),qz=pz-end*w*.37*Math.sin(p.angle);
          detail.box(qx,qz,4.6,3.2,top,top+.66,leaves,p.angle);
        }
      }
    }
  }

  // The Cloud 22 pool floats over the central arch.
  const arch=crescentPoint(ROYAL_THETA);
  b.box(arch.x,arch.z,109,31,77,81.8,ivory,arch.angle);
  b.box(arch.x,arch.z,107,29,81.8,84.8,tinted,arch.angle,champagne);
  b.box(arch.x,arch.z,109,31,84.8,85.65,ivory,arch.angle);
  solid(grid,arch.x,arch.z,109,31,77,85.65,arch.angle);
  const sky=crescentPoint(ROYAL_THETA,7);
  b.box(sky.x,sky.z,83,12.2,85.65,86.28,champagne,arch.angle);
  b.box(sky.x,sky.z,81.2,10.7,86.28,86.47,pool,arch.angle);
  const edge=crescentPoint(ROYAL_THETA,13.2);
  b.box(edge.x,edge.z,84,.22,85.67,87.35,glazing,arch.angle,silver);
  const strip=crescentPoint(ROYAL_THETA,15.57);
  detail.box(strip.x,strip.z,104,.19,78.6,78.82,bright,arch.angle);

  // The outer path follows the crescent and meets the gangway under the arch.
  let path=crescentPoint(ROYAL_THETA-.191,31);
  for(let i=1;i<=24;i++){
    const t=ROYAL_THETA-.191+i*.0158,p=crescentPoint(t,31);
    b.strip([path.x,path.z],[p.x,p.z],4.7,y+.105,champagne);
    path=p;
    if(Math.abs(t-ROYAL_THETA)<.026)continue;
    const kerb=crescentPoint(t,25.7);
    detail.box(kerb.x,kerb.z,16,1.12,y,y+.22,ivory,p.angle);
    detail.box(kerb.x,kerb.z,15.6,.85,y+.22,y+.73,leaves,p.angle);
    const canopy=crescentPoint(t,21);
    detail.box(canopy.x,canopy.z,17.5,5.6,y+5.1,y+5.45,ivory,p.angle);
    detail.cylinder(canopy.x,canopy.z,.27,.218,y,y+5.1,champagne,10);
    solid(grid,canopy.x,canopy.z,.48,.48,y,y+5.1);
    if(i%2===0){
      const q=crescentPoint(t,24);
      detail.box(q.x,q.z,7.8,4.4,y,y+.44,leaves,q.angle);
      detail.palm(q.x,q.z,y+.44,7.2+(i%3),i*1.36);
    }
    const p2=crescentPoint(t,34.9);
    detail.cylinder(p2.x,p2.z,.13,.10,y+.10,y+1.05,soffit,8);
    detail.cylinder(p2.x,p2.z,.105,.07,y+1.05,y+1.22,bright,8);
  }
  for(const side of [-1,1]){
    const p=crescentPoint(ROYAL_THETA+side*.023,24);
    b.box(p.x,p.z,27,6.4,y,y+.2,ivory,p.angle);
    b.box(p.x,p.z,25.2,5.25,y+.2,y+.24,pool,p.angle);
  }
}
