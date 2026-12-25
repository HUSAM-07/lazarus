import { Vector3 } from "three";
import { fromGrid } from "../layout";
import { PLAZAS } from "../square/plan";
import type { Rooftop } from "../square/rooftop";
import type { CrossingLeg, Crosswalks } from "../street/crosswalks";
import type { SolidBox } from "../types";
import { Footpaths } from "./footpaths";

export type PassengerPhase="aboard"|"unloading"|"outside"|"roof"|"waiting"|"boarding lift"|"in lift"|"street"|"routine"|"boarding"|"unavailable"|"crossing";
export interface PassengerActor {
  id:number;position:Vector3;phase:PassengerPhase;activity:string;facing:number;stride:number;walk:number;
}
type CrewWalk={
  actor:PassengerActor;stage:"meet"|"bridge"|"queue"|"wait"|"board"|"ride"|"exit"|"city"|"unavailable";
  bridge:Vector3;queue:Vector3;car:Vector3;exit:Vector3;
  path:Vector3[];index:number;leg:number;rest:number;retry:number;points:Stop[];speed:number;
};
interface Stop {at:Vector3;activity:string;pause:number;crossing?:CrossingLeg;}
const assignments=[
  ["finding a view of the façades","sketching the façades"],
  ["walking to the newsstand","checking the evening edition"],
  ["walking to the flower stall","choosing a bunch of flowers"],
  ["walking to a listening spot","listening to the city"],
  ["looking for the stage entrance","checking the theatre entrance"],
  ["walking to Café Meridian","taking a coffee break"],
];
const speed=[1.19,1.35,1.26,1.04,1.42,1.23];
const interest=[
  fromGrid(PLAZAS[1].s,-349),fromGrid(PLAZAS[0].s,PLAZAS[0].e),fromGrid(PLAZAS[2].s,PLAZAS[2].e),
  fromGrid(3808,-319),fromGrid(3855,-293),fromGrid(PLAZAS[1].s,PLAZAS[1].e),
];
const angle=(from:Vector3,to:Vector3)=>Math.atan2(from.z-to.z,to.x-from.x);
export const makePassenger=(id:number):PassengerActor=>({id,position:new Vector3(),phase:"aboard",activity:"seated in the cabin",facing:0,stride:id*.8,walk:0});

/** Six independent clocks and standing spots. Cross Seventh at a cross-street, then follow the avenue-side pavement. */
function cityRoute(id:number,paths:Footpaths,crosswalks?:Crosswalks|null){
  const stops:Stop[]=[];
  const add=(s:number,e:number,activity="",pause=0)=>{
    const p=fromGrid(s,e), at=new Vector3(p.x,paths.streetY(p.x,p.z),p.z);
    const previous=stops.at(-1), leg=previous && crosswalks?.between(previous.at,at,id);
    if(leg) {
      // Move the approach waypoint onto its painted crossing, with room across the stripe for the group.
      if(previous && previous.at.distanceToSquared(leg.entry)<8**2 && !previous.crossing)stops.pop();
      stops.push({at:leg.entry,activity:"waiting at the crossing",pause:.3+id*.14});
      stops.push({at:leg.exit,activity:"crossing the street",pause:0,crossing:leg});
      if(at.distanceToSquared(leg.exit)<8**2 && !pause)return;
    }
    stops.push({at,activity,pause});
  };
  const north=id===2||id===3||id===4, crossing=north?3777.5:3708.5;
  const [travel,task]=assignments[id], side=-331.8-(id%3)*.29;
  // The bridge exits on the west sidewalk at s≈3735.
  add(3735+(north?2:-2),side,travel);
  add(crossing,side,"waiting at the crossing",1.4+id*.31);
  add(crossing,-307.5,"crossing Seventh Avenue");
  // Stay in the paved strip in front of the kiosks; each window has a distinct stopping place.
  const s=id===1?PLAZAS[0].s:id===2?PLAZAS[2].s:id===3?3806:id===4?3853:PLAZAS[1].s;
  const acrossStreet=id===1?3692:north?3793:3710;
  add(acrossStreet,-302.2,travel);
  add(s+(north?-6:6),-299.9,travel);
  if(id===0||id===3){
    add(s+(id===0?2:-2),-299.2,task,id===0?18:14);
    add(s+(id===0?8:4),-298.7,id===0?"checking the perspective":"listening for the next bus",11);
  }else if(id===4){
    add(s+2,-299.6,task,16);add(s+8,-299.4,"looking over the call sheet",19);
  }else{
    add(s+(id===1?-1.08:id===2?1.12:-.78),-295.65,task,18+id);
    add(s+(id===1?-6.5:id===2?8.7:5.7),-298.2,id===1?"reading the paper":id===2?"checking the stems":"watching the plaza with a coffee",13+id);
  }
  return {stops,loop:stops.length-2};
}

/** Boot paths, gates and lift displacement all use the same world coordinates as the walker. */
export class PassengerJourney {
  private rows:CrewWalk[];
  private paths:Footpaths;
  private departed=false;
  private holdTime=0;
  private loops:number[]=[];
  constructor(private roof:Rooftop,actors:PassengerActor[],paths:Footpaths,private aircraft:SolidBox[],private crosswalks?:Crosswalks|null){
    this.paths=paths;
    this.rows=actors.map(actor=>{
      const route=cityRoute(actor.id,paths,crosswalks);this.loops.push(route.loop);
      actor.phase="roof";actor.activity="waiting on the helipad";actor.walk=0;
      const spot=(type:"bridge"|"queue"|"car"|"exit")=>roof.passengerPoint(actor.id,type);
      const car=spot("car");car.y=roof.center.y;
      return {actor,stage:"meet",bridge:spot("bridge"),queue:spot("queue"),car,exit:spot("exit"),
        path:[],index:0,leg:0,rest:0,retry:0,points:route.stops,speed:speed[actor.id]};
    });
    roof.holdForCrew("roof");
  }
  dispose(){
    this.roof.holdForCrew(null);
    for(const r of this.rows)this.crosswalks?.leave(r.actor.id);
  }
  get started(){return this.departed;}
  private travel(row:CrewWalk,destination:Vector3,dt:number,roof:boolean){
    const a=row.actor;
    if(!row.path.length){
      if(row.retry>0){row.retry-=dt;return false;}
      row.path=this.paths.route(a.position,destination,roof?this.roof:undefined,roof?this.aircraft:undefined);row.index=0;
      if(!row.path.length){row.retry=1;return false;}
    }
    let move=dt*row.speed, walked=0;
    while(move>0&&row.index<row.path.length){
      const target=row.path[row.index],distance=a.position.distanceTo(target),d=Math.min(move,distance);
      if(distance>.001){
        const heading=angle(a.position,target),turn=Math.atan2(Math.sin(heading-a.facing),Math.cos(heading-a.facing));
        a.facing+=Math.sign(turn)*Math.min(Math.abs(turn),dt*6.5);
        a.position.lerp(target,d/distance);walked+=d;
      }
      move-=d;
      if(d>=distance-.001)row.index++;else break;
    }
    a.walk=walked/Math.max(.001,dt);a.stride+=walked*2*Math.PI/1.42;
    if(row.index<row.path.length)return false;
    row.path=[];row.index=0;return true;
  }
  tick(dt:number,player:Vector3|undefined,held:number|null){
    const roof=this.roof;
    let posesChanged=false;
    if(!roof.available){
      roof.holdForCrew(null);
      for(const row of this.rows){
        if(row.stage==="city"||row.stage==="unavailable")continue;
        row.stage="unavailable";row.actor.phase="unavailable";row.actor.activity="";row.actor.walk=0;
        posesChanged=true;
      }
      if(this.rows.every(row=>row.stage==="unavailable"))return posesChanged;
    }
    this.holdTime+=dt;
    // The crew stays within conversation reach until the player leads the way towards the bridge.
    let playerAtGate=false;
    if(roof.available&&player&&this.holdTime>2.5&&Math.abs(player.y-roof.center.y)<2.0){
      if(player.distanceToSquared(roof.roofApproach)<17 || player.distanceToSquared(roof.roofDoor)<33 || player.distanceToSquared(roof.cabin)<8)this.departed=true;
      playerAtGate=player.distanceToSquared(roof.roofDoor)<17||player.distanceToSquared(roof.cabin)<8;
    }
    if(!this.departed)return posesChanged;
    for(const row of this.rows){
      const a=row.actor,i=a.id;a.walk=0;
      if(row.stage==="unavailable")continue;
      if(row.stage==="ride"){
        a.position.y=roof.cabin.y+.025;
        if(!roof.gateOpen("street"))continue;
        row.stage="exit";a.phase="street";a.activity="leaving the lift";
      }
      if(i===held && a.phase!=="crossing")continue;
      if(row.rest>0){row.rest=Math.max(0,row.rest-dt);continue;}
      switch(row.stage){
        case "meet":
          row.stage="bridge";row.rest=Math.floor(i/2)*.72;a.activity="walking to the roof lift";break;
        case "bridge":
          if(this.travel(row,row.bridge,dt,true))row.stage="queue";break;
        case "queue":
          if(this.travel(row,row.queue,dt,true)){row.stage="wait";a.phase="waiting";a.activity="waiting at the roof gate";}
          break;
        case "wait":
          if(playerAtGate&&roof.gateOpen("roof")&&(i<2||this.rows[i-2].stage==="ride"||this.rows[i-2].stage==="city")){
            row.stage="board";a.phase="boarding lift";a.activity="boarding the lift";
          }
          break;
        case "board":
          if(!roof.gateOpen("roof"))break;
          if(this.travel(row,row.car,dt,true)){
            row.stage="ride";a.phase="in lift";a.activity="riding with the crew";
          }
          break;
        case "exit":
          if(!roof.gateOpen("street") || (i>=2&&this.rows[i-2].stage==="exit"))break;
          if(this.travel(row,row.exit,dt,false)){
            row.stage="city";row.rest=.30*i;a.activity=assignments[i][0];
          }
          break;
        case "city":{
          const stop=row.points[row.leg];
          if(stop.crossing && !row.path.length && this.crosswalks) {
            if(!this.crosswalks.enter(i,stop.crossing,row.speed)){a.activity="waiting for a safe walk signal";break;}
            a.phase="crossing";a.activity="crossing the street";
            row.path=[stop.at];row.index=0;
          }
          const arrived=this.travel(row,stop.at,dt,false);
          if(stop.crossing)this.crosswalks?.move(i,a.position);
          if(arrived){
            if(stop.crossing)this.crosswalks?.leave(i);
            a.phase=row.leg>=this.loops[i]?"routine":"street";
            a.activity=stop.pause?stop.activity:assignments[i][0];
            row.rest=stop.pause;row.leg++;
            if(row.leg===row.points.length)row.leg=this.loops[i];
            if(row.rest){
              const look=a.phase==="routine"?interest[i]:row.points[row.leg].at;
              a.facing=Math.atan2(a.position.z-look.z,look.x-a.position.x);
            }
          } else if(a.walk>.05 && !stop.crossing)a.activity=assignments[i][0];
          break;
        }
      }
    }
    const boarding=this.rows.some(r=>r.stage==="board"),exiting=this.rows.some(r=>r.stage==="exit");
    const waiting=this.rows.some(r=>r.stage==="meet"||r.stage==="bridge"||r.stage==="queue"||r.stage==="wait");
    if(exiting)roof.holdForCrew("street",true);
    else if(boarding||waiting)roof.holdForCrew("roof",boarding);
    else roof.holdForCrew(null);
    return true;
  }
}
