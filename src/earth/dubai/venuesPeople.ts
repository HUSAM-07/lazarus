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
import {marinaCapacity,marinaPeople,type MarinaActor,type MarinaGesture,type MarinaPeoplePlan} from "./marinaPeople";
import {marinaCrowdShade} from "./marinaCrowdShade";

const tau=2*Math.PI;
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const turn=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));

type RouteStop=Stop&{y?:number};
const routeCell=128,parkLimit=13;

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
  const motion=bodyMotion(visitorScale,routes.length+parkLimit+marinaCapacity);
  if(near)group.add(near.mesh);
  group.add(mid.mesh);
  function visitor(route:RouteStop[],slot:number,height:number,seed=noise(slot,49200),pace=.85+.39*seed,
    start=seed,jog=0,gesture?:MarinaGesture){
    const id=slot<routes.length?(slot*5+3)%8:Math.floor(seed*8);
    const path=makeRoute(route,pace);
    return {slot,id,seed,pace,path,floor:height,stride:STRIDE*visitorScale[id]*(1+jog*.61),x:route[0].x,z:route[0].z,
      yaw:route[0].face??0,clock:start*path.duration,travel:0,phase:slot>=routes.length+parkLimit?seed*tau:0,
      walk:0,pose:0,distance:0,jog,gesture};
  }
  const people=routes.map((route,slot)=>visitor(route,slot,heights[slot]));
  const visible:typeof people=[];
  type LocalWalk=ParkWalk|MarinaActor;
  function localVisitors(capacity:number,baseSlot:number,range:number){
    const tiles=new Map<number,LocalWalk[]>(),active=new Map<LocalWalk,ReturnType<typeof visitor>>();
    const candidates:{route:LocalWalk;d:number}[]=[];
    let lastX=Infinity,lastZ=Infinity;
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    function setWalks(walks:readonly LocalWalk[]){
      active.clear();tiles.clear();
      minX=minZ=Infinity;maxX=maxZ=-Infinity;
      for(const w of walks){
        minX=Math.min(minX,w.x);maxX=Math.max(maxX,w.x);minZ=Math.min(minZ,w.z);maxZ=Math.max(maxZ,w.z);
        const k=Math.floor(w.x/routeCell)*4096+Math.floor(w.z/routeCell);
        const list=tiles.get(k);
        if(list)list.push(w);else tiles.set(k,[w]);
      }
      lastX=lastZ=Infinity;
    }
    function update(x:number,y:number,z:number){
      if(y>87||x<minX-range||x>maxX+range||z<minZ-range||z>maxZ+range)return;
      if((x-lastX)**2+(z-lastZ)**2<26**2)return active;
      lastX=x;lastZ=z;candidates.length=0;
      for(let i=Math.floor((x-range)/routeCell);i<=Math.floor((x+range)/routeCell);i++)
        for(let j=Math.floor((z-range)/routeCell);j<=Math.floor((z+range)/routeCell);j++){
          const tile=tiles.get(i*4096+j);
          if(!tile)continue;
          for(const route of tile){
            const d=(route.x-x)**2+(route.z-z)**2;
            if(d<range**2)candidates.push({route,d});
          }
        }
      candidates.sort((a,b)=>a.d-b.d);
      candidates.length=Math.min(candidates.length,capacity);
      const selected=new Set(candidates.map(a=>a.route));
      for(const r of active.keys())if(!selected.has(r))active.delete(r);
      const taken=new Set(Array.from(active.values(),p=>p.slot));
      let slot=baseSlot;
      for(const {route} of candidates){
        if(active.has(route))continue;
        while(taken.has(slot))slot++;
        const v="pace" in route
          ? visitor(route.stops,slot++,route.stops[0].y,route.seed,route.pace||1,route.start,route.jog,route.gesture)
          : visitor(route.stops,slot++,route.stops[0].y,route.seed);
        active.set(route,v);
      }
      return active;
    }
    return {update,setWalks,clear(){active.clear();tiles.clear();candidates.length=0;}};
  }
  const parks=localVisitors(low?8:parkLimit,people.length,167);
  const marina=localVisitors(low?18:marinaCapacity,people.length+parkLimit,149);
  let marinaShade:ReturnType<typeof marinaCrowdShade>|undefined;
  function addParkWalks(walks:readonly ParkWalk[]){parks.setWalks(walks);}
  function addMarinaPeople(plan:MarinaPeoplePlan){
    const walks=marinaPeople(plan,low);
    marina.setWalks(walks);
    if(walks.length&&!marinaShade){
      marinaShade=marinaCrowdShade(low?18:marinaCapacity,low);
      group.add(marinaShade.mesh);
    }
  }

  function update(frame:EarthFrame) {
    near?.open();
    mid.open();
    marinaShade?.open();
    visible.length=0;
    const camera=frame.camera, p=camera.position, m=camera.matrixWorld.elements;
    const projection=camera.projectionMatrix.elements;
    const screenCos=1/Math.hypot(1,1/projection[0],1/projection[5]);
    const dt=Math.min(frame.dt,.14);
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
      const speed=pace*step/Math.max(.001,dt);
      const walk=still?0:clamp(speed/.92)+(person.jog?person.jog*clamp((speed-.96)/Math.max(.1,pace-.96)):0);
      person.walk+=(walk-person.walk)*gaitBlend;
      person.pose=still?(leg.a.pose??0):0;

      const vx=person.x-p.x,vy=person.floor+.87-p.y,vz=person.z-p.z;
      const ds=vx*vx+vy*vy+vz*vz;
      if(ds>102**2||(-vx*m[8]-vy*m[9]-vz*m[10]<Math.sqrt(ds)*screenCos-3.0))return;
      person.distance=ds+seed*.07;
      visible.push(person);
    }
    for(const person of people)advance(person);
    const parkVisitors=parks.update(p.x,p.y,p.z),marinaVisitors=marina.update(p.x,p.y,p.z);
    if(parkVisitors)for(const person of parkVisitors.values())advance(person);
    if(marinaVisitors)for(const person of marinaVisitors.values())advance(person);
    visible.sort((a,b)=>a.distance-b.distance);
    for (const a of visible) {
      const batch=near&&a.distance<12**2&&near.count<near.most?near:mid;
      const i=batch.next();
      if(i<0)break;
      const d=batch.data,t=frame.time;
      const blink=(t+a.seed*24)%(3.8+a.seed*3.6);
      let pose=a.pose,voice=pose===5?.39:0,glance=.09*Math.sin(t*.43+a.seed*21);
      let nod=pose===3?-.09:.028*Math.sin(t*.79+a.seed*37),attention=.42;
      if(a.gesture){
        const {kind,seed,member,count}=a.gesture;
        const elapsed=(t+49*seed)%(count*4.35),beat=elapsed%4.35;
        const speaking=Math.floor(elapsed/4.35)===member&&beat<3.15;
        const breath=clamp((3.15-beat)*3)*clamp(beat*4);
        if(speaking){
          voice=breath*(.13+.43*(.5+.5*Math.sin(t*12.9+member*2.39))*Math.sin(t*4.4+seed*19)**2);
          if(a.walk<.28)pose=kind==="view"?3:5;
        }else if(a.walk<.23&&kind!=="view"&&beat>1.34&&beat<1.83){
          nod-=.072*Math.sin((beat-1.34)*6.4);
        }
        if(kind==="couple")glance+=(member===0?.27:-.27)*(a.travel<a.path.length*.5?1:-1)*breath*Math.sin(elapsed*.358+seed*3.1)**2;
        if(kind==="view")glance+=.19*Math.sin(t*.22+member*.61);
        attention=speaking?.70:.61;
      }
      d[i]=a.x;d[i+1]=a.floor+.023;d[i+2]=a.z;d[i+3]=a.yaw;
      d[i+4]=a.phase;d[i+5]=a.walk;d[i+6]=a.seed;d[i+7]=pose;
      d[i+8]=a.id;d[i+9]=voice;d[i+10]=a.gesture?voice*.33:0;d[i+11]=.08+(a.gesture?voice*.055:0);
      d[i+12]=glance;d[i+13]=nod;
      d[i+14]=attention;d[i+15]=Math.max(0,1-Math.abs(blink-.082)/.082);
      motion(d,i+16,a,pose,t,frame.dt,a.slot);
      // Use the very same foot phase and stride offsets as the drawn figure.
      if(a.slot>=people.length+parkLimit&&a.distance<(low?39:53)**2)
        marinaShade?.cast(a.x,a.floor,a.z,a.yaw,visitorScale[a.id],a.phase,a.walk,d[i+19],d[i+23]);
    }
    near?.flush();
    mid.flush();
    marinaShade?.flush();
  }
  return {update,addParkWalks,addMarinaPeople,dispose(){
    parks.clear();marina.clear();marinaShade?.dispose();
    nearMaterial?.dispose();
    midMaterial.dispose();
    near?.dispose();mid.dispose();
    nearBase?.dispose();midBase.dispose();
  }};
}
