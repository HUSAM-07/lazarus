import type { Group } from "three";
import type { EarthFrame } from "../types";
import { STRIDE } from "../street/body";
import { Crowd } from "../street/mesh";
import { DUBAI_PERSON, visitorScale } from "./face";
import { figure } from "./figure";
import { figureMaterial } from "./figureMaterial";
import { noise } from "./layout";
import { bodyMotion, motionLayout } from "./motion";
import {crescentPoint,ROYAL_THETA} from "./landmarkIslands";
import type { Stop } from "./venueKit";
import type {ParkWalk} from "./parkWalks";

const tau=2*Math.PI;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const turn=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));

type RouteStop=Stop&{y?:number};
const parkCell=128,parkLimit=13;

interface Leg {
  a:RouteStop;
  b:RouteStop;
  walk:number;
  distance:number;
  along:number;
  heading:number;
  wait:number;
}
function makeRoute(route:RouteStop[],pace:number) {
  const vertices:RouteStop[]=route.length<2?route:[...route,...route.slice(1,-1).reverse().map(({x,z,y})=>({x,z,y}))];
  let duration=0,length=0;
  const legs:Leg[]=vertices.map((a,i)=>{
    const b=vertices[(i+1)%vertices.length];
    const distance=Math.hypot(b.x-a.x,b.z-a.z);
    const walk=distance/pace;
    const wait=a.wait??0;
    const leg={a,b,distance,walk,wait,along:length,heading:Math.atan2(a.z-b.z,b.x-a.x)};
    duration+=wait+walk;
    length+=distance;
    return leg;
  });
  return {legs,duration,length};
}

export function venuePeople(group:Group,routes:Stop[][],floor:number,low:boolean) {
  if(typeof document==="undefined")return;
  const nearBase=low?undefined:figure(false);
  const midBase=figure(true);
  const nearMaterial=nearBase?figureMaterial(false,true):undefined;
  const midMaterial=figureMaterial(true,true);
  const near=nearBase&&nearMaterial?new Crowd(nearBase,nearMaterial,7,{...DUBAI_PERSON,...motionLayout},"Mall and souk visitors near"):undefined;
  const mid=new Crowd(midBase,midMaterial,low?18:24,{...DUBAI_PERSON,...motionLayout},"Mall and souk visitors");
  // Share the existing two crowd draws across the resorts and the mall.
  // These runs stay on the seaward promenade, clear of pillars and jetty rails.
  const heights=routes.map(()=>floor);
  for(let i=0;i<8;i++){
    const side=i%2?1:-1,z=side*(8+6*i);
    const x=-3411+(i%4)*1.18;
    routes.push([{x,z:4700+z,wait:3+i,face:Math.PI,pose:1},{x,z:4700-side*63,wait:4,face:0,pose:5}]);
    heights.push(4.78);
    const walk:Stop[]=[];
    for(let j=0;j<=9;j++){
      const point=crescentPoint(ROYAL_THETA+side*(j-2)*.017,28.8+i%4*1.17);
      walk.push({x:point.x,z:point.z,wait:j===9?6:0,pose:1});
    }
    routes.push(walk);heights.push(4.805);
  }
  for(let j=0;j<4;j++){
    routes.push([{x:83,z:7222+j,wait:2},{x:113,z:7222+j},{x:126,z:7218+j,wait:9,pose:1}]);
    heights.push(6.05);
  }
  const motion=bodyMotion(visitorScale,routes.length+parkLimit);
  if(near)group.add(near.mesh);
  group.add(mid.mesh);
  function visitor(route:RouteStop[],slot:number,height:number,seed=noise(slot,49200)) {
    const pace=.85+.39*seed,id=slot<routes.length?(slot*5+3)%8:Math.floor(seed*8);
    const path=makeRoute(route,pace);
    return {slot,id,seed,pace,path,floor:height,stride:STRIDE*visitorScale[id],x:route[0].x,z:route[0].z,
      yaw:route[0].face??0,clock:seed*path.duration,travel:0,phase:0,walk:0,pose:0,distance:0};
  }
  const people=routes.map((route,slot)=>visitor(route,slot,heights[slot]));
  const visible:typeof people=[];
  const parkTiles=new Map<number,ParkWalk[]>();
  const parkPeople=new Map<ParkWalk,ReturnType<typeof visitor>>();
  const parkCandidates:{route:ParkWalk;d:number}[]=[];
  let lastX=Infinity,lastZ=Infinity;

  function addParkWalks(walks:readonly ParkWalk[]) {
    parkPeople.clear();parkTiles.clear();
    for(const walk of walks){
      const k=Math.floor(walk.x/parkCell)*4096+Math.floor(walk.z/parkCell);
      const tile=parkTiles.get(k);
      if(tile)tile.push(walk);else parkTiles.set(k,[walk]);
    }
    lastX=lastZ=Infinity;
  }

  function parkNear(x:number,y:number,z:number) {
    if(y>87||!parkTiles.size)return false;
    if((x-lastX)**2+(z-lastZ)**2<26**2)return true;
    lastX=x;lastZ=z;parkCandidates.length=0;
    const range=167;
    for(let i=Math.floor((x-range)/parkCell);i<=Math.floor((x+range)/parkCell);i++)
      for(let j=Math.floor((z-range)/parkCell);j<=Math.floor((z+range)/parkCell);j++){
        const tile=parkTiles.get(i*4096+j);
        if(!tile)continue;
        for(const a of tile){
          const d=(a.x-x)**2+(a.z-z)**2;
          if(d<range**2)parkCandidates.push({route:a,d});
        }
      }
    parkCandidates.sort((a,b)=>a.d-b.d);
    parkCandidates.length=Math.min(parkCandidates.length,low?8:parkLimit);
    const selected=new Set(parkCandidates.map(a=>a.route));
    for(const route of parkPeople.keys())if(!selected.has(route))parkPeople.delete(route);
    const taken=new Set(Array.from(parkPeople.values(),person=>person.slot));
    let slot=people.length;
    for(const {route} of parkCandidates){
      if(parkPeople.has(route))continue;
      while(taken.has(slot))slot++;
      parkPeople.set(route,visitor(route.stops,slot++,route.stops[0].y,route.seed));
    }
    return true;
  }

  function update(frame:EarthFrame) {
    near?.open();
    mid.open();
    visible.length=0;
    const camera=frame.camera, p=camera.position, m=camera.matrixWorld.elements;
    const projection=camera.projectionMatrix.elements;
    const screenCos=1/Math.hypot(1,1/projection[0],1/projection[5]);
    const dt=Math.min(frame.dt,.14),hasPark=parkNear(p.x,p.y,p.z);
    const headingBlend=1-Math.exp(-dt*7.3),gaitBlend=1-Math.exp(-dt*7);
    function advance(person:ReturnType<typeof visitor>) {
      const {path,pace,seed,floor}=person;
      const previousX=person.x,previousZ=person.z;
      const isNear=(previousX-p.x)**2+(previousZ-p.z)**2<147**2&&Math.abs(p.y-floor)<83;
      if(!isNear){
        const first=path.legs[0].a;
        if((first.x-p.x)**2+(first.z-p.z)**2>157**2||Math.abs(p.y-floor)>83)return;
      }
      const dx=frame.focus.x-previousX,dz=frame.focus.z-previousZ;
      let step=dt;
      if(dx*dx+dz*dz<2.45&&Math.abs(frame.focus.y-floor)<.85){
        const c=Math.cos(person.yaw),s=Math.sin(person.yaw);
        const ahead=dx*c-dz*s,side=dx*s+dz*c;
        if(ahead>-.26&&ahead<1.4&&Math.abs(side)<.64)step*=clamp((ahead-.37)/.81);
      }
      person.clock=(person.clock+step)%path.duration;
      let t=person.clock,leg=path.legs[0];
      for (const l of path.legs) {
        leg=l;
        if(t<=leg.wait+leg.walk)break;
        t-=leg.wait+leg.walk;
      }
      const u=leg.walk>0?clamp((t-leg.wait)/leg.walk):0;
      const still=t<leg.wait;
      person.x=leg.a.x+(leg.b.x-leg.a.x)*u;
      person.z=leg.a.z+(leg.b.z-leg.a.z)*u;
      if(leg.a.y!==undefined&&leg.b.y!==undefined)person.floor=leg.a.y+(leg.b.y-leg.a.y)*u;
      const target=still?(leg.a.face??leg.heading):leg.heading;
      person.yaw+=turn(person.yaw,target)*headingBlend;
      const dist=leg.along+leg.distance*u;
      const moved=path.length>0?((dist-person.travel)%path.length+path.length)%path.length:0;
      if(moved<1)person.phase=(person.phase+moved*tau/person.stride)%tau;
      person.travel=dist;
      const walk=still?0:clamp(pace*step/Math.max(.001,dt)/.92);
      person.walk+=(walk-person.walk)*gaitBlend;
      person.pose=still?(leg.a.pose??0):0;

      const vx=person.x-p.x,vy=person.floor+.87-p.y,vz=person.z-p.z;
      const ds=vx*vx+vy*vy+vz*vz;
      if(ds>102**2||(-vx*m[8]-vy*m[9]-vz*m[10]<Math.sqrt(ds)*screenCos-3.0))return;
      person.distance=ds+seed*.07;
      visible.push(person);
    }
    for(const person of people)advance(person);
    if(hasPark)for(const person of parkPeople.values())advance(person);
    visible.sort((a,b)=>a.distance-b.distance);
    for (const a of visible) {
      const batch=near&&a.distance<12**2&&near.count<near.most?near:mid;
      const i=batch.next();
      if(i<0)break;
      const d=batch.data,t=frame.time;
      const blink=(t+a.seed*24)%(3.8+a.seed*3.6);
      d[i]=a.x;d[i+1]=a.floor+.023;d[i+2]=a.z;d[i+3]=a.yaw;
      d[i+4]=a.phase;d[i+5]=a.walk;d[i+6]=a.seed;d[i+7]=a.pose;
      d[i+8]=a.id;d[i+9]=a.pose===5?.39:0;d[i+10]=0;d[i+11]=.08;
      d[i+12]=.09*Math.sin(t*.43+a.seed*21);
      d[i+13]=a.pose===3?-.09:.028*Math.sin(t*.79+a.seed*37);
      d[i+14]=.42;d[i+15]=Math.max(0,1-Math.abs(blink-.082)/.082);
      motion(d,i+16,a,a.pose,t,frame.dt,a.slot);
    }
    near?.flush();
    mid.flush();
  }
  return {update,addParkWalks,dispose(){
    parkPeople.clear();parkTiles.clear();
    nearMaterial?.dispose();
    midMaterial.dispose();
    near?.dispose();mid.dispose();
    nearBase?.dispose();midBase.dispose();
  }};
}
