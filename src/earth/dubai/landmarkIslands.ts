import {ShapeUtils,Vector2} from "three";
import islets from "./islets.json";
export {islets};
// Each ribbon carries its own cross-section. The same triangles are used for visual sand and footing.
export type Point = [number,number,number];
export interface Strand { x:number; z:number; half:number }
export interface IslandStrip { path:Strand[]; kind:"trunk"|"frond"|"crescent"|"hotel"; top:number; }
export const islandStrips:IslandStrip[]=[];
export const DUBAI_PALM_ATLANTIS={x:-3384,z:4700};
export const ROYAL_THETA=-.96;

/** Plan position and outward normal along the Palm breakwater. */
export function crescentPoint(theta:number,offset=0) {
  const x=-2190-1195*Math.cos(theta),z=4700+944*Math.sin(theta);
  const dx=1195*Math.sin(theta),dz=944*Math.cos(theta),length=Math.hypot(dx,dz);
  const nx=-dz/length,nz=dx/length;
  return {x:x+nx*offset,z:z+nz*offset,nx,nz,angle:-Math.atan2(dz,dx)};
}
export const DUBAI_ROYAL=crescentPoint(ROYAL_THETA);
const trunk:Strand[]=[];
for(let i=0;i<=18;i++){
  const t=i/18;
  trunk.push({x:-1360-1630*t,z:4700,half:24+54*Math.sin(Math.PI*t)**.9});
}
islandStrips.push({path:trunk,kind:"trunk",top:4.2});
for(let n=0;n<8;n++)for(const sign of [-1,1]){
  const path:Strand[]=[],start=-1890-n*133;
  // Leave a navigable lagoon between every villa tip and the crescent breakwater.
  const farX=start-312,edge=832*Math.sqrt(Math.max(0,1-((farX+2190)/1080)**2));
  const length=Math.min(330+465*Math.sin((n+.75)/9*Math.PI),edge-32);
  for(let i=0;i<=12;i++){
    const t=i/12;
    path.push({x:start-152*t-160*t*t,z:4700+sign*(32+length*t),half:4+34*(1-t**2.3)});
  }
  islandStrips.push({path,kind:"frond",top:4.05});
}
for(const [a,b] of [[-1.72,-.63],[-.57,.57],[.63,1.72]]){
  const path:Strand[]=[];
  for(let i=0;i<=28;i++){
    const t=i/28,theta=a+(b-a)*t;
    const p=crescentPoint(theta);
    path.push({x:p.x,z:p.z,half:39+7*Math.sin(t*Math.PI)});
  }
  islandStrips.push({path,kind:"crescent",top:4.7});
}
islandStrips.push({kind:"hotel",top:5.1,path:[
  {x:-1798,z:2770,half:3},{x:-1789,z:2770,half:36},{x:-1763,z:2770,half:68},{x:-1728,z:2770,half:76},
  {x:-1691,z:2770,half:69},{x:-1661,z:2770,half:49},{x:-1637,z:2770,half:7},
]});

export function shorePoint(path:Strand[],i:number,side:number,beach:boolean,top:number):Point{
  const p=path[i],a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)];
  const dx=b.x-a.x,dz=b.z-a.z,l=Math.hypot(dx,dz),w=(p.half+(beach?11:0))*side;
  return [p.x-dz/l*w,beach?-1.05:top,p.z+dx/l*w];
}

interface Triangle { a:Point; ux:number; uz:number; vx:number; vz:number; dy1:number; dy2:number; inv:number }
const cells=new Map<number,Triangle[]>();
function key(x:number,z:number){return (Math.floor(x/80)+512)*2048+Math.floor(z/80);}
function add(a:Point,b:Point,c:Point){
  const ux=b[0]-a[0],uz=b[2]-a[2],vx=c[0]-a[0],vz=c[2]-a[2],det=ux*vz-vx*uz;
  if(Math.abs(det)<.001)return;
  const tri:Triangle={a,ux,uz,vx,vz,dy1:b[1]-a[1],dy2:c[1]-a[1],inv:1/det};
  const x0=Math.floor(Math.min(a[0],b[0],c[0])/80),x1=Math.floor(Math.max(a[0],b[0],c[0])/80);
  const z0=Math.floor(Math.min(a[2],b[2],c[2])/80),z1=Math.floor(Math.max(a[2],b[2],c[2])/80);
  for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){const k=key(i*80,j*80),list=cells.get(k);if(list)list.push(tri);else cells.set(k,[tri]);}
}
for(const {path,top} of islandStrips)for(let i=1;i<path.length;i++){
  const row=(i:number)=>[shorePoint(path,i,-1,true,top),shorePoint(path,i,-1,false,top),shorePoint(path,i,1,false,top),shorePoint(path,i,1,true,top)];
  const a=row(i-1),b=row(i);
  for(let j=0;j<3;j++){add(a[j],b[j],b[j+1]);add(a[j],b[j+1],a[j+1]);}
}
// Triangulate each surveyed island once, sharing the exact sandbank
// geometry among the depth test, swimmer, boat and visible shore.
export const isletFaces:{a:Point;b:Point;c:Point;bank:boolean}[]=[];
for(const ring of islets){
  const contour=ring.map(([x,z])=>new Vector2(x,z));
  const centre=contour.reduce((p,q)=>p.add(q),new Vector2()).divideScalar(contour.length);
  const top=contour.map(p=>[p.x,2.4,p.y] as Point);
  const beach=contour.map(p=>{
    const q=p.clone().sub(centre).normalize().multiplyScalar(5).add(p);
    return [q.x,-2,q.y] as Point;
  });
  const face=(a:Point,b:Point,c:Point,bank:boolean)=>{
    add(a,b,c);isletFaces.push({a,b,c,bank});
  };
  for(const [a,b,c] of ShapeUtils.triangulateShape(contour,[]))face(top[a],top[b],top[c],false);
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    face(top[j],top[i],beach[j],true);face(top[i],beach[i],beach[j],true);
  }
}
export function dubaiIslandHeight(x:number,z:number):number{
  if(x< -7800||x> -1330||z< -300||z>5720)return -Infinity;
  const list=cells.get(key(x,z));if(!list)return -Infinity;
  let h=-Infinity;
  for(const t of list){
    const dx=x-t.a[0],dz=z-t.a[2],u=(dx*t.vz-dz*t.vx)*t.inv,v=(t.ux*dz-t.uz*dx)*t.inv;
    if(u>=-1e-7&&v>=-1e-7&&u+v<=1.0000001)h=Math.max(h,t.a[1]+u*t.dy1+v*t.dy2);
  }
  return h;
}
