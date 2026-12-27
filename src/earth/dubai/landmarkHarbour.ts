import {DynamicDrawUsage,InstancedMesh,Object3D,type MeshStandardMaterial} from "three";
import type {SolidGrid} from "../city/solids";
import type {EarthFrame} from "../types";
import {passage} from "./channel";
import {solid} from "./landmarkBuildings";
import type {Point} from "./landmarkIslands";
import {Batch,bright,rectangle,silver,skin,type Tint} from "./landmarkKit";
import {LAUNCH_DOCKS} from "./launchDocks";
import {mainlandHeight,shoreDistance,waterways} from "./layout";
import {yacht,type CraftKind,type Yacht} from "./marinaFleet";
import {QUAY,quayX} from "./marinaLayout";

interface BerthRun {z:number;bank:-1|1;slots:readonly number[];quay?:boolean;}
const rows:BerthRun[]=[
  {z:6758,bank:-1,slots:[-25,-13,0,13,25]},
  {z:6935,bank:1,slots:[-24,-12,12,24],quay:true},
  {z:7072,bank:1,slots:[-24,-12,12,24],quay:true},
  {z:7082,bank:-1,slots:[-24,-12,0,12,24]},
  {z:7330,bank:1,slots:[-24,-12,0,12,24]},
  {z:7510,bank:1,slots:[-24,-12,0,12,24]},
  {z:7600,bank:-1,slots:[-24,-12,0,12,24]},
];
const deck=.93,wharfHalf=1.46;
const timber=skin(0xb89a77),plank=skin(0x7b654e),fascia=skin(0x56676a),float=skin(0x384b50),
  rubber=skin(0x263337),beacon=skin(0xd7a560),rope=skin(0xb3a391),cream=skin(0xe8e0cb),
  aqua=skin(0x2e6770),red=skin(0xd8613c),wet=skin(0x466d6f),posts=skin(0x7f8e90,2);
const [marina]=LAUNCH_DOCKS;
const channel=[marina.berth,...passage(marina.berth,1)].filter(p=>p.z<7080&&p.z>6500);

function waterLane(x:number,z:number,pad:number){
  for(let i=1;i<channel.length;i++){
    const a=channel[i-1],b=channel[i],dx=b.x-a.x,dz=b.z-a.z,q=dx*dx+dz*dz;
    if(!q)continue;
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/q));
    if(Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<pad)return true;
  }
  return false;
}

function frame(z:number,side:number){
  const nodes=waterways[1];let i=1;
  while(i<nodes.length-1&&z>nodes[i][1])i++;
  const a=nodes[i-1],b=nodes[i],t=(z-a[1])/(b[1]-a[1]),center=a[0]+(b[0]-a[0])*t;
  let left=0,right=145;
  for(let i=0;i<13;i++){
    const guess=(left+right)/2;
    if(shoreDistance(center+side*guess,z)<-19.5)left=guess;else right=guess;
  }
  return {x:center+side*left,z};
}
function runPoint(z:number,b:BerthRun){
  const a=frame(z-1.5,b.bank),p=frame(z,b.bank),c=frame(z+1.5,b.bank);
  const len=Math.hypot(c.x-a.x,c.z-a.z),tx=(c.x-a.x)/len,tz=(c.z-a.z)/len;
  return {...p,tx,tz,nx:-b.bank*tz,nz:b.bank*tx};
}
function waterBox(b:Batch,x:number,z:number,w:number,d:number,y0:number,y1:number,t:Tint,angle:number,top=t){
  b.box(x,z,w,d,y0,y1,t,angle,top);
}

function bollard(b:Batch,x:number,z:number,y:number,a:number){
  b.cylinder(x,z,.086,.073,y,y+.131,silver,8);
  b.box(x,z,.334,.12,y+.105,y+.160,posts,a);
  b.box(x,z,.281,.075,y+.148,y+.176,silver,a);
}

function ring(b:Batch,x:number,z:number,a:number){
  b.cylinder(x,z,.055,.056,deck,deck+1.287,posts,8);
  const at=(t:number,r:number):Point=>[x+Math.cos(a)*r*Math.cos(t),deck+1.15+r*Math.sin(t),z-Math.sin(a)*r*Math.cos(t)];
  for(let i=0;i<20;i++){
    b.beam(at(i*Math.PI/10,.234),at((i+1)*Math.PI/10,.234),.054,Math.floor(i/2)%3===0?cream:red,8);
  }
  for(let i=0;i<9;i++){
    const t=i*Math.PI/9;
    b.beam(at(t,.306),at(t+Math.PI/9,.306),.012,rope,5);
  }
}

function cubeBetween(b:Batch,a:Point,q:Point,half:number,t:Tint){
  const dx=q[0]-a[0],dz=q[2]-a[2],l=Math.hypot(dx,dz),nx=-dz/l*half,nz=dx/l*half;
  b.face([[a[0]+nx,a[1],a[2]+nz],[q[0]+nx,q[1],q[2]+nz],
    [q[0]-nx,q[1],q[2]-nz],[a[0]-nx,a[1],a[2]-nz]],t,[0,1,0]);
  for(const k of [-1,1])b.face([[a[0]+k*nx,a[1]-.17,a[2]+k*nz],[q[0]+k*nx,q[1]-.17,q[2]+k*nz],
    [q[0]+k*nx,q[1],q[2]+k*nz],[a[0]+k*nx,a[1],a[2]+k*nz]],fascia,[k*nx,0,k*nz]);
}

function gangway(main:Batch,detail:Batch,grid:SolidGrid,dock:BerthRun){
  const z=dock.z,p=runPoint(z,dock),land=quayX(z)+.067;
  if(land-p.x<5)return;
  const a:Point=[land,QUAY+.011,z],q:Point=[p.x+.86,deck+.046,z],half=1.26;
  cubeBetween(main,a,q,half,timber);
  grid.addDeck([{x:a[0],y:a[1],z},{x:q[0],y:q[1],z}],half);
  const l=a[0]-q[0],sections=Math.ceil(l/2.3),at=(t:number,o:number,h:number):Point=>
    [a[0]+(q[0]-a[0])*t,a[1]+(q[1]-a[1])*t+h,z+o];
  for(let i=0;i<=sections;i++)for(const side of [-1,1]){
    const t=i/sections,edge=side*(half-.07);
    if(i<sections){
      detail.beam(at(t,edge,1.034),at((i+1)/sections,edge,1.034),.036,silver,7);
      detail.beam(at(t,edge,.554),at((i+1)/sections,edge,.554),.019,posts,6);
      const [x,y]=at((i+.5)/sections,edge,0);
      solid(grid,x,z+edge,l/sections+.02,.055,y+.36,.72);
    }
    detail.beam(at(t,edge,.008),at(t,edge,1.035),.038,posts,7);
  }
  for(let i=1;i<Math.floor(l/.315);i++){
    const t=i*.315/l,[x,y]=at(t,0,0);
    detail.top(rectangle(x,z,.016,2.45),y+.008,plank);
  }
  for(const side of [-1,1]){
    detail.box(q[0]+.14,z+side*1.387,.279,.13,deck,deck+1.31,aqua);
    detail.box(q[0]+.14,z+side*1.387,.201,.135,deck+1.224,deck+1.269,beacon);
  }
}

function pier(main:Batch,detail:Batch,grid:SolidGrid,row:BerthRun){
  const low=row.z-30,hi=row.z+30;
  for(let z=low;z<hi;z+=6){
    const a=runPoint(z,row),b=runPoint(z+6,row),mid=runPoint(z+3,row);
    const angle=Math.atan2(b.x-a.x,b.z-a.z),len=Math.hypot(b.x-a.x,b.z-a.z);
    waterBox(main,mid.x,mid.z,wharfHalf*2,len+.048,-.48,.655,float,angle);
    waterBox(main,mid.x,mid.z,wharfHalf*2+.10,len+.048,.653,deck,fascia,angle,timber);
    solid(grid,mid.x,mid.z,wharfHalf*2+.1,len+.07,-.51,deck,angle);
    for(const k of [-1,1]){
      waterBox(detail,mid.x+mid.nx*k*(wharfHalf-.11),mid.z+mid.nz*k*(wharfHalf-.11),.11,len+.015,deck,deck+.025,posts,angle);
      waterBox(detail,mid.x+mid.nx*k*(wharfHalf+.072),mid.z+mid.nz*k*(wharfHalf+.072),.137,len-.075,.28,.68,rubber,angle);
      waterBox(detail,mid.x+mid.nx*k*(wharfHalf+.092),mid.z+mid.nz*k*(wharfHalf+.092),.033,len-.15,.105,.135,wet,angle);
    }
    for(let i=1;i<15;i++){
      const p=runPoint(z+i*.40,row);
      detail.top(rectangle(p.x,p.z,wharfHalf*2-.20,.015,angle),deck+.007,plank);
    }
    if(z===low||z===hi-6||(z-low)%18===0){
      for(const k of [-1,1]){
        const x=mid.x+k*mid.nx*(wharfHalf-.16),z=mid.z+k*mid.nz*(wharfHalf-.16),bed=mainlandHeight(x,z);
        main.cylinder(x,z,.152,.150,Math.min(-1.2,bed-.3),deck+1.445,posts,10);
        detail.cylinder(x,z,.205,.217,deck-.10,deck+.24,rubber,10);
        detail.cylinder(x,z,.157,.116,deck+1.42,deck+1.55,beacon,9);
        solid(grid,x,z,.36,.36,Math.min(-1.2,bed),deck+1.55-Math.min(-1.2,bed));
      }
    }
  }
  for(const n of [-23.3,22.9]){
    const p=runPoint(row.z+n,row),angle=Math.atan2(-p.nz,p.nx);
    ring(detail,p.x-p.nx*.62,p.z-p.nz*.62,angle);
  }
}

function finger(main:Batch,detail:Batch,grid:SolidGrid,row:BerthRun,z:number,length:number){
  const p=runPoint(z,row),angle=Math.atan2(-p.nz,p.nx),at=(t:number)=>[p.x+p.nx*t,p.z+p.nz*t] as const;
  const [x,q]=at(length*.5+.75);
  main.box(x,q,length,1.61,-.42,.624,float,angle);
  main.box(x,q,length+.078,1.69,.62,deck-.062,fascia,angle,timber);
  solid(grid,x,q,length+.09,1.72,-.44,deck-.062,angle);
  for(let i=0;i<Math.floor(length/.38);i++){
    const [x,z]=at(1+i*.38);
    detail.top(rectangle(x,z,.013,1.571,angle),deck-.057,plank);
  }
  for(const w of [1.3,length*.59,length+.26]){
    const [u,v]=at(w);
    bollard(detail,u,v,deck-.063,angle);
  }
  const [endX,endZ]=at(length+.17);
  detail.box(endX,endZ,.49,.34,deck-.06,deck+.118,aqua,angle);
  detail.box(endX,endZ,.31,.222,deck+.115,deck+.152,bright,angle);
}

function cable(b:Batch,a:Point,d:Point,tint=rope){
  let p=a;
  const sag=Math.min(.28,Math.hypot(a[0]-d[0],a[2]-d[2])*.071);
  for(let i=1;i<=5;i++){
    const t=i/5,q:Point=[a[0]+(d[0]-a[0])*t,a[1]+(d[1]-a[1])*t-4*t*(1-t)*sag,a[2]+(d[2]-a[2])*t];
    b.beam(p,q,.018,tint,5);p=q;
  }
}

function berthed(b:Batch,near:Batch,grid:SolidGrid,row:BerthRun,slot:number,index:number){
  const p=runPoint(row.z+slot,row),angle=Math.atan2(-p.nz,p.nx),small=index%11===7,
    kinds:CraftKind[]=["flybridge","sport","flybridge","sail","sport","flybridge","sport"],
    length=small?6.8:[15.2,13.6,20.3,14.9,15.5,18.3,12.8][index%7],
    beam=small?2.79:Math.min(5.2,3.34+length*.104);
  const start=small?2.12:2.86,x=p.x+p.nx*start,z=p.z+p.nz*start;
  for(const t of [0,.2,.45,.7,1]){
    const width=beam*.47*(t>.8?.24:1);
    const bx=x+t*length*p.nx,bz=z+t*length*p.nz;
    if(waterLane(bx,bz,width+8.1)||mainlandHeight(bx,bz)>-.87)return;
  }
  const design:Yacht={x,z,angle,length,beam,kind:small?"tender":kinds[index%kinds.length],livery:index};
  yacht(b,near,design);
  // Four overlapping waterline boxes follow the hull instead of blocking the full bounding rectangle.
  for(const [from,to,wide] of [[-.10,.21,.88],[.206,.55,1.01],[.546,.79,.82],[.786,.97,.47]]){
    const station=(from+to)/2*length;
    solid(grid,x+p.nx*station,z+p.nz*station,(to-from)*length,beam*wide,-.77,
      small?2.03:2.18+length*.108,angle);
  }
  const c=Math.cos(angle),s=Math.sin(angle),at=(u:number,v:number,y:number):Point=>[x+u*c+v*s,y,z-u*s+v*c];
  for(const k of [-1,1]){
    const tie=at(.09*length,k*beam*.351,(small?.69:1.08+length*.022)+.12),
      x0=p.x+p.tx*k*beam*.753+p.nx*.99,z0=p.z+p.tz*k*beam*.753+p.nz*.99;
    bollard(near,x0,z0,deck,angle);cable(near,tie,[x0,deck+.153,z0]);
  }
  const fz=row.z+slot+5.85,fp=runPoint(fz,row);
  if(!waterLane(fp.x+fp.nx*(length*.73+1.6),fz+fp.nz*(length*.73+1.6),6.05)){
    finger(b,near,grid,row,fz,length*.77);
    const f:Point=[fp.x+fp.nx*(length*.53),deck+.071,fz+fp.nz*(length*.53)];
    cable(near,at(length*.505,row.bank*beam*.443,small?.785:1.37+length*.026),f);
  }
}

/** Floating berth fingers follow the banks. The marked launch channel and all public landings stay open. */
export function harbour(main:Batch,near:Batch,grid:SolidGrid){
  let index=0;
  for(const row of rows){
    pier(main,near,grid,row);
    if(row.quay)gangway(main,near,grid,row);
    for(const slot of row.slots)berthed(main,near,grid,row,slot,index++);
  }
}

/** A few small craft ride the marina chop with their berth positions held by short mooring lines. */
export function createMarinaTenders(material:MeshStandardMaterial,grid:SolidGrid){
  const boats=[
    {x:quayX(7032)-18.65,z:7032,angle:Math.PI*.825},
    {x:quayX(7124)-18.40,z:7124,angle:Math.PI*.926},
    {x:frame(6978,-1).x+2.74,z:6978,angle:-.237},
  ];
  const length=6.4,beam=2.58,b=new Batch();
  yacht(b,b,{x:0,z:0,length,beam,angle:0,kind:"tender",livery:3});
  const shape=b.mesh("",material).geometry;
  const mesh=new InstancedMesh(shape,material,boats.length),pose=new Object3D();
  mesh.name="Marina service tenders";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  for(const {x,z,angle} of boats)solid(grid,x+length*.47*Math.cos(angle),z-length*.47*Math.sin(angle),length+.42,beam+.49,-.65,2.04,angle);
  function animate(t:number){
    for(const [i,a] of boats.entries()){
      const wave=t*.93+i*1.83,roll=t*1.67+i*.94;
      pose.position.set(a.x,.043*Math.sin(wave)+.015*Math.sin(roll),a.z);
      pose.rotation.set(.018*Math.sin(roll),a.angle+.007*Math.sin(wave*.57),.009*Math.sin(wave+.65),"YXZ");
      pose.updateMatrix();
      mesh.setMatrixAt(i,pose.matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  }
  animate(0);mesh.computeBoundingSphere();mesh.boundingSphere!.radius+=.28;
  return {mesh,update({camera,time}:EarthFrame){
    const p=camera.position;
    mesh.visible=Math.hypot(p.x+638,p.z-7050,p.y*.63)<950;
    if(mesh.visible)animate(time);
  },dispose(){mesh.removeFromParent();shape.dispose();mesh.dispose();}};
}
