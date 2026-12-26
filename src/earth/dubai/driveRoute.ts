import {closestStation,highwayById,station,type RouteID} from "./corridors";
type Point={x:number;z:number};
const distance=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.z-a.z);

/** Driving line for the airport departures. Stay in the inside through lane,
 * slowing before a fork. Manual control remains available off this line. */
function tour(dunes:boolean){
  const line:Point[]=[];
  function leg(id:RouteID,from?:number[],to?:number[]){
    const r=highwayById(id);
    const start=from?closestStation(r,from[0],from[1]).s:0;
    const end=to?closestStation(r,to[0],to[1]).s:r.length-10;
    for(let s=start;s<end;s+=6){
      const q=station(r,s,2.825);
      if(!line.length||distance(line.at(-1)!,q)>2)line.push(q);
    }
  }
  leg("D89");
  leg("E11",[997,-3010],dunes?[-383,-1690]:[-110,6020]);
  if(dunes){leg("Al Ain exit");leg("E66",[150,-1120]);}
  else leg("Marina exit");
  return line;
}
const trips=[tour(false),tour(true)];
export class DriveRoute {
  index=0;
  active=false;
  target=0;
  get points(){return trips[this.target];}
  get goal(){return this.points.at(-1)!;}
  get name(){return this.target?"Dune buggy":"Marina • E11";}
  get remaining(){return distance(this.points[this.index],this.goal);}
  locate(p:Point,all=false){
    const points=this.points;
    let best=Infinity;
    const end=all?points.length:Math.min(points.length,this.index+12);
    for(let i=all?0:Math.max(0,this.index-11);i<end;i++){
      const d=(points[i].x-p.x)**2+(points[i].z-p.z)**2;
      if(d<best){best=d;this.index=i;}
    }
    return Math.sqrt(best);
  }
  select(p:Point,target:number){
    this.active=false;this.target=target;this.locate(p,true);
  }
  command(p:Point,heading:number,speed:number){
    const i=this.index,line=this.points;
    const target=line[Math.min(i+Math.round(2+speed*.07),line.length-1)];
    const dx=target.x-p.x,dz=target.z-p.z;
    const angle=Math.atan2(dx*Math.cos(heading)+dz*Math.sin(heading),dx*Math.sin(heading)-dz*Math.cos(heading));
    // Pure pursuit. Limit the requested speed from curvature well before the bend.
    let wanted=i<92||this.remaining<365?17:34;
    for(let j=i+3;j<Math.min(i+20,line.length-3);j+=2){
      const a=line[j-3],b=line[j],c=line[j+3];
      const turn=Math.abs((b.x-a.x)*(c.z-b.z)-(b.z-a.z)*(c.x-b.x));
      const k=2*turn/(distance(a,b)*distance(b,c)*distance(a,c)||1);
      wanted=Math.min(wanted,Math.sqrt(4.7/Math.max(.001,k)+6*(j-i-3)*6));
    }
    wanted=Math.min(wanted,Math.sqrt(7*Math.max(0,this.remaining-4)));
    const curvature=2*Math.sin(angle)/Math.max(2,Math.hypot(dx,dz));
    return {curvature,wanted};
  }
}
