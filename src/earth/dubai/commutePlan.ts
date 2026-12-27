import {STRIDE} from "../street/body";
import {visitorScale} from "./face";
import {FLOOR,STOPS,carPose,localPoint,railY,type Direction} from "./metroLine";
import {arrival,HEADWAY,motion} from "./metroSchedule";
import {DISTRICTS,LOT_FLOOR,type Point,type Site} from "./commuteSites";
import type {WorkerPose} from "./commutePeople";

// Near a commute, one timetable second is a quarter of a Dubai minute.
// The spacing is exactly one service, so each shift catches its own train.
export const SECONDS_PER_MINUTE=4;
const employees=[
  ["Maya Nasser","Architect",0xf29936],["Saeed Ali","Surveyor",0x1c969b],
  ["Daniel Costa","Lighting designer",0x417cc1],["Noura Saif","Producer",0xbd3f74],
  ["Ravi Shah","Systems engineer",0x96673a],["Elena Cruz","Product designer",0x719936],
  ["Anika Das","Developer",0xe3563b],["Omar Haddad","Analyst",0x7152a1],
] as const;
const ease=(t:number)=>t<=0?0:t>=1?1:t*t*(3-2*t);
const bearing=(a:Point,b:Point)=>Math.atan2(a.z-b.z,b.x-a.x);
function path(points:Point[]){
  const distances=[0];
  for(let i=1;i<points.length;i++)distances.push(distances[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z));
  return {points,distances,length:distances.at(-1)!};
}
function street(a:Site,unit:number,home:boolean){
  const x=unit*4-6;
  return [
    a.world(x,home?-11.3:-9.5),
    ...(home?[a.world(x,-6)]:[a.world(x+.64,-9.5),a.world(x+.64,-7.7)]),
    a.world(x,-5.45),
    a.world(0,-5.45),a.world(0,-1),a.world(0,3),a.world(0,a.distance-3.4),
    a.world(0,a.distance),{x:STOPS[a.station].entrance.x,z:STOPS[a.station].entrance.z+2.36}
  ];
}
const cabin=path([{x:-3.15,z:-4.5},{x:-1.52,z:-4.5},{x:-.29,z:-4.5},{x:-.29,z:-2.15},{x:-1.13,z:-2.15}]);
const cabinExit=path([...cabin.points].reverse());

function journey(start:number,home:Site,office:Site,unit:number,evening:boolean){
  const from=evening?office:home,to=evening?home:office;
  const k:Direction=from.station<to.station?1:-1;
  const time=arrival(from.station,k),travel=arrival(to.station,k)-time;
  const streetOut=path(street(from,unit,!evening)),streetIn=path(street(to,unit,evening).reverse());
  function platform(site:Site){
    return [[.34,-43.02],[1.68,-39.5],[1.68,-7],[2.50,-4.5]]
      .map(([x,z])=>localPoint(STOPS[site.station],x*k,z*k));
  }
  const inPlatform=path(platform(from)),outPlatform=path(platform(to).reverse());
  const endStreet=2+streetOut.length/1.39,up=endStreet+2.5;
  const board=67,arrive=board+travel,off=arrive+6.5;
  const exit=off+outPlatform.length/1.38,down=exit+2.5,end=down+streetIn.length/1.35;
  return {from,to,unit,evening,k,time,start,streetOut,streetIn,inPlatform,outPlatform,endStreet,up,board,arrive,off,exit,down,end};
}
export type Trip=ReturnType<typeof journey>;
export const SHIFTS=employees.map(([name,role,colour],id)=>{
  const {home,office}=DISTRICTS[id>>2],slot=id%4,unit=[1,3,0,2][slot];
  const dawn=(450+18*(id>>2))*SECONDS_PER_MINUTE+slot*HEADWAY;
  return {name,id,role,colour,unit,home,office,
    morning:journey(dawn,home,office,unit,false),
    evening:journey(dawn+(545+10*(id>>2))*SECONDS_PER_MINUTE,home,office,unit,true)};
});
type Stage="home"|"out"|"up"|"platform"|"board"|"train"|"alight"|"exit"|"down"|"in"|"office";
export class Worker implements WorkerPose{
  readonly profile;
  readonly stride;
  readonly colour;
  x=0;y=LOT_FLOOR;z=0;yaw=0;phase=0;walk=0;sit=0;working=false;visible=true;
  trip:Trip;
  stage:Stage="home";
  t=0;
  get aboard(){return this.stage==="train"||this.stage==="board"||this.stage==="alight";}
  get moving(){return this.stage!=="home"&&this.stage!=="office";}
  get trainTime(){return this.trip.time+this.t-this.trip.board;}
  constructor(readonly id:number){
    this.profile=SHIFTS[id];this.colour=this.profile.colour;
    this.stride=STRIDE*visitorScale[id];this.trip=this.profile.morning;
  }
  private travel(route:ReturnType<typeof path>,distance:number){
    const {points,distances,length}=route,d=Math.min(length,Math.max(0,distance));
    let i=1;
    while(i<points.length-1&&d>distances[i])i++;
    const a=points[i-1],b=points[i],s=(d-distances[i-1])/(distances[i]-distances[i-1]);
    this.x=a.x+(b.x-a.x)*s;this.z=a.z+(b.z-a.z)*s;
    this.yaw=bearing(a,b);this.phase=2*Math.PI*d/this.stride;
    this.walk=ease(d/.32)*ease((length-d)/.32);
  }
  /** A pure timetable sample. The same ID survives culling, a skipped stop,
   * a late player and the change between world, platform and car frames. */
  sample(minute:number){
    const now=minute*SECONDS_PER_MINUTE;
    const {morning,evening}=this.profile;
    const j=this.trip=now>=evening.start?evening:morning;
    const t=this.t=now-j.start;
    this.visible=true;this.working=false;this.y=LOT_FLOOR;this.sit=0;
    if(t<0||t>=j.end){
      const home=t<0||j.evening;
      this.stage=home?"home":"office";
      if(t<0)this.travel(j.streetOut,0);
      else this.travel(j.streetIn,j.streetIn.length);
      this.sit=home?0:1;
      this.working=!home;
      this.yaw=(home?this.profile.home:this.profile.office).angle+(home?-1:1)*Math.PI*.5;
    }else if(t<j.endStreet){
      this.stage="out";
      const distance=(t-2)*1.39;
      this.travel(j.streetOut,distance);
      if(j.evening&&distance<.87){
        // Rise sideways into the clear aisle before turning away from the desk.
        this.sit=ease((.87-distance)/.78);
        this.working=t<2;
        this.yaw=j.from.angle+Math.PI*(.5-ease((distance-.35)/.52));
      }
    }else if(t<j.up){
      this.stage="up";this.travel(j.streetOut,j.streetOut.length);this.visible=false;
    }else if(t<j.board+2.2){
      this.stage="platform";this.y=FLOOR;this.travel(j.inPlatform,(t-j.up)*1.42);
      if(t>j.board-3)this.yaw=STOPS[j.from.station].angle+(j.k===1?0:Math.PI);
    }else if(t<j.off){
      const s=motion(this.trainTime,j.k).s,car=carPose(s,j.k);
      const angle=car.angle+(j.k===1?0:Math.PI);
      const entering=t<j.arrive;
      this.stage=t<j.board+8?"board":entering?"train":"alight";
      if(entering){
        this.travel(cabin,(t-j.board-2.2)*1.30);
        this.sit=ease((t-j.board-6.45)/.78);
      }else{
        this.travel(cabinExit,(t-j.arrive-1.55)*1.30);
        this.sit=1-ease((t-j.arrive-.55)/.86);
      }
      if(this.sit>.05)this.yaw=0;
      const x=this.x,z=this.z;
      this.x=car.x+Math.cos(angle)*x+Math.sin(angle)*z;
      this.z=car.z-Math.sin(angle)*x+Math.cos(angle)*z;
      this.y=railY(s);this.yaw+=angle;
    }else if(t<j.exit){
      this.stage="exit";this.y=FLOOR;this.travel(j.outPlatform,(t-j.off)*1.38);
    }else if(t<j.down){
      this.stage="down";this.y=FLOOR;this.travel(j.outPlatform,j.outPlatform.length);this.visible=false;
    }else{
      this.stage="in";this.travel(j.streetIn,(t-j.down)*1.35);
      const left=(j.end-t)*1.35;
      if(!j.evening&&left<.87){
        this.yaw=j.to.angle+Math.PI*.5;
        this.sit=ease((.87-left)/.78);
      }
    }
    return this;
  }
}
