import {noise} from "./layout";
import type {Stop} from "./venueKit";

export interface MarinaStop {
  x:number;
  y:number;
  z:number;
  wait?:number;
}

export interface MarinaGathering {
  x:number;
  y:number;
  z:number;
  /** Zero faces +X and +π/2 faces −Z. */
  face:number;
  kind?:"chat"|"view"|"coffee";
  count?:2|3|4;
}

export interface MarinaPeoplePlan {
  walks:readonly (readonly MarinaStop[])[];
  staff?:readonly Stop[][];
  counterHeight?:number;
  gatherings:readonly MarinaGathering[];
}

export interface MarinaGesture {
  kind:"chat"|"view"|"coffee"|"couple";
  seed:number;
  member:number;
  count:number;
}

export interface MarinaActor {
  x:number;
  z:number;
  stops:(Stop&{y:number})[];
  seed:number;
  pace:number;
  start:number;
  jog:number;
  gesture?:MarinaGesture;
}

export const marinaCapacity=30;
const tau=2*Math.PI;
const walkSpan=84;

function runs(route:readonly MarinaStop[]){
  const parts:MarinaStop[][]=[];
  if(route.length<2)return parts;
  let stretch=[route[0]], distance=0;
  for(let i=1;i<route.length;i++){
    let a=route[i-1];
    const b=route[i];
    let len=Math.hypot(b.x-a.x,b.z-a.z);
    if(!len)continue;
    if(distance>walkSpan-.001){
      parts.push(stretch);stretch=[a];distance=0;
    }
    while(distance+len>walkSpan){
      const t=(walkSpan-distance)/len;
      const end={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t};
      stretch.push(end);
      parts.push(stretch);
      stretch=[end];distance=0;a=end;
      len=Math.hypot(b.x-a.x,b.z-a.z);
    }
    stretch.push(b);distance+=len;
  }
  if(distance>=8)parts.push(stretch);
  return parts;
}

function offsetWalk(path:readonly MarinaStop[],side:number,rest:number){
  return path.map((p,i)=>{
    const a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)];
    const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)||1;
    const endpoint=i===0||i===path.length-1;
    return {
      x:p.x-dz/d*side,y:p.y,z:p.z+dx/d*side,
      wait:p.wait??(endpoint?rest:undefined),
    };
  });
}

export function marinaPeople(plan:MarinaPeoplePlan,low:boolean):MarinaActor[]{
  const result:MarinaActor[]=[];
  for(const [i,g] of plan.gatherings.entries()){
    const kind=g.kind??"chat",count=g.count??(kind==="view"?2:3);
    const seed=noise(Math.round(g.x),Math.round(g.z),721+i);
    const scale=count===2?.61:count===3?.76:.91;
    for(let j=0;j<count;j++){
      const a=g.face+(count===2?Math.PI*.5:seed*.64)+j*tau/count;
      const along=(j-(count-1)*.5)*.83;
      const x=g.x+(kind==="view"?Math.sin(g.face)*along:Math.cos(a)*scale);
      const z=g.z+(kind==="view"?Math.cos(g.face)*along:Math.sin(a)*scale);
      const face=kind==="view"?g.face+(j-count*.5+.5)*.14:Math.atan2(z-g.z,g.x-x);
      const personSeed=noise(i+163,Math.round(g.x),41+j*9);
      result.push({x:g.x,z:g.z,stops:[{x,y:g.y,z,face,wait:18,pose:0}],seed:personSeed,pace:0,start:0,jog:0,
        gesture:{kind,seed,member:j,count}});
    }
  }

  for(const [i,route] of (plan.staff??[]).entries()){
    const {x,z}=route[0],seed=noise(i,731);
    result.push({x,z,stops:route.map(p=>({...p,y:plan.counterHeight??0})),seed,pace:.81,start:seed,jog:0});
  }
  const paths=plan.walks.flatMap(runs);
  let i=0;
  for(const path of paths){
    const p=path[Math.floor(path.length/2)],k=i++;
    const seed=noise(Math.round(p.x),Math.round(p.z),309+k);
    const pace=.91+.20*seed,start=(.13+k*.217+seed*.11)%1;
    for(let j=0;j<2;j++){
      const shoulder=j===0?-.47:.47;
      result.push({x:p.x,z:p.z,stops:offsetWalk(path,shoulder,2.3+seed*.61),seed:noise(k+81,j,839),pace,start,jog:0,
        gesture:{kind:"couple",seed,member:j,count:2}});
    }
  }
  const count=Math.ceil(paths.length/(low?4:3));
  for(let j=0;j<count;j++){
    const path=paths[Math.floor(j*paths.length/count)];
    const p=path[Math.floor(path.length/2)],seed=noise(Math.round(p.x),Math.round(p.z),749+j);
    const jog=j%3!==2,pace=jog?2.05+.49*seed:1.04+.36*seed;
    result.push({x:p.x,z:p.z,stops:offsetWalk(path,j%2?-.89:.89,jog?.42:3.25),seed,pace,start:(.47+j*.161+seed*.25)%1,
      jog:jog?.58+.26*seed:0});
  }
  return result;
}
