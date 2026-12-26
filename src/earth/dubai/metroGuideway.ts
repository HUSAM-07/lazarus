import {Group} from "three";
import type {CitySolids,Road} from "./city";
import type {Survey} from "./atlas";
import {highwayClearance} from "./corridors";
import {FLOOR,OFFSET,STOPS,localPoint,railY,tracks} from "./metroLine";
import {Batch,concrete,glass,gold,landmarkMaterial,silver,skin,type Tint} from "./landmarkKit";

type Section=typeof tracks[number];
type XYZ=[number,number,number];
function edge(p:Section,x:number,y:number):XYZ{return [p.x-p.dz*x,railY(p.s)+y,p.z+p.dx*x];}
const ballast=skin(0x766f66),trim=skin(0xd4c6aa);
function viaduct(b:Batch,a:Section,c:Section){
  function band(x:number,y:number,x2:number,y2:number,colour:Tint){
    b.face([edge(a,x,y),edge(c,x,y),edge(c,x2,y2),edge(a,x2,y2)],colour);
  }
  // Extrude a continuous section so bends and the flyover have no seams.
  band(-8,-1.3,8,-1.3,ballast);
  band(6,-2.55,-6,-2.55,concrete);
  for(const k of [1,-1]){
    band(6*k,-2.55,8*k,-1.7,concrete);
    band(8*k,-1.7,8*k,-.38,trim);
    band(8*k,-.38,7.73*k,-.38,silver);
    band(7.73*k,-.38,7.73*k,-1.3,concrete);
    for(const r of [OFFSET+.72,OFFSET-.72]){
      band((r-.064)*k,-1.1,(r+.064)*k,-1.1,silver);
      band((r+.064)*k,-1.1,(r+.064)*k,-1.3,ballast);
    }
  }
}
function roadsNear(roads:Road[],survey?:Survey){
  // Index only actual connector roads. Airport access also has hand-built aprons.
  const cells=new Map<number,Road[]>();
  for(const r of roads){
    for(let i=Math.floor((Math.min(r.ax,r.bx)-25)/128);i<=Math.floor((Math.max(r.ax,r.bx)+25)/128);i++)
      for(let j=Math.floor((Math.min(r.az,r.bz)-25)/128);j<=Math.floor((Math.max(r.az,r.bz)+25)/128);j++){
        const k=i*4096+j,list=cells.get(k)??[];list.push(r);cells.set(k,list);
      }
  }
  return (x:number,z:number)=>{
    if(highwayClearance(x,z,3)||survey?.onRoad(x,z,3))return true;
    if(z< -4300&&x>400&&x<3300){
      if(x>2140&&x<2455||Math.abs(z+4468)<9||Math.abs(x-2551)<9)return true;
    }
    for(const r of cells.get(Math.floor(x/128)*4096+Math.floor(z/128))??[]){
      const dx=r.bx-r.ax,dz=r.bz-r.az,u=x-r.ax,v=z-r.az;
      const t=Math.min(1,Math.max(0,(u*dx+v*dz)/(dx*dx+dz*dz)));
      if((u-t*dx)**2+(v-t*dz)**2<(r.wide+3)**2)return true;
    }
    return false;
  };
}
export async function guideway(grid:CitySolids,roads:Road[],survey:Survey|undefined,breathe:()=>Promise<void>){
  const group=new Group(),material=landmarkMaterial(),nearRoad=roadsNear(roads,survey);
  group.name="Red Line · viaduct";
  let b=new Batch(),last=0,pier=-40;
  for(let i=1;i<tracks.length;i++){
    const p=tracks[i],a=tracks[i-1],{x,z,angle,s}=p,h=railY(s);
    viaduct(b,a,p);
    // Leave the street beneath the span open to cars. The slab is solid
    // for aircraft and walkers at deck height, including over the flyover.
    const top=.5*(h+railY(a.s));
    grid.add({x:(a.x+x)*.5,z:(a.z+z)*.5,angle:Math.atan2(a.x-x,a.z-z),hx:8,hz:(s-a.s)/2+.1,y0:top-2.55,y1:top-1.1});
    if(s-pier>37&&!nearRoad(x,z)&&!(Math.abs(x)<90&&Math.abs(z+4520)<32)&&
       !STOPS.some(t=>Math.hypot(t.entrance.x-x,t.entrance.z-z)<7)){
      b.box(x,z,2.1,2.8,-7,h-4.25,concrete,angle);
      b.box(x,z,6,3.05,h-5,h-3.7,trim,angle);
      b.box(x,z,11.5,3.2,h-3.8,h-2.43,concrete,angle);
      grid.add({x,z,angle,hx:1.05,hz:1.4,y0:-7,y1:h-3});
      pier=s;
    }
    if(s-last>790||i===tracks.length-1){
      group.add(b.mesh("Red Line • deck",material));b=new Batch();last=s;await breathe();
    }
  }
  const shell=new Batch();
  shell.box(0,0,18,102,-1.5,3.8,glass);
  for(let i=-7;i<7;i++){
    const point=(t:number,z:number):XYZ=>[10*Math.sin(t*.223),3.8+5.4*Math.cos(t*.223),z];
    shell.face([point(i,-54),point(i+1,-54),point(i+1,54),point(i,54)],gold,[0,1,0]);
  }
  const proxy=shell.mesh("Dubai Metro • station",material);
  const stations=STOPS.map(a=>{
    const m=proxy.clone();m.position.set(a.x,FLOOR,a.z);m.rotation.y=a.angle;group.add(m);
    const solid=(x:number,z:number,hx:number,hz:number,y0:number,y1:number)=>
      grid.add({...localPoint(a,x,z),angle:a.angle,hx,hz,y0,y1});
    solid(0,0,4.15,52,FLOOR-1.4,FLOOR);
    solid(0,0,9.5,51,FLOOR+6,FLOOR+8.5);
    for(const s of [-1,1]){
      solid(s*4,0,.12,52,FLOOR,FLOOR+3.3);
      solid(0,s*51.7,4,.28,FLOOR,FLOOR+3.3);
      solid(0,s*45,1.34,1.6,FLOOR,FLOOR+3.3);
    }
    const e=a.entrance;
    grid.add({x:e.x,z:e.z,angle:e.turn,hx:1.86,hz:1.88,y0:5.95,y1:10});
    return m;
  });
  return {group,stations};
}
