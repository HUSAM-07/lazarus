import {DWELL,LAST,STOPS,tracks,type Direction} from "./metroLine";

// Use one clock for both tracks and all doors. A train's position is an
// analytic function of running time so a skipped wait never drifts a car
// out of register with the platform screens.
const ACCEL=1.09, VMAX=22.2;
export const HEADWAY=190;
function leg(start:number,end:number){
  const distance=end-start;
  // Cap lateral acceleration at 1.15 m/s² on the tightest curve of this leg.
  let peak=Math.min(VMAX,Math.sqrt(distance*ACCEL));
  for(let i=1;i<tracks.length;i++){
    const a=tracks[i-1],b=tracks[i];
    if(a.s<start||b.s>end)continue;
    const curvature=Math.hypot(a.dx-b.dx,a.dz-b.dz)/(b.s-a.s);
    peak=Math.min(peak,Math.sqrt(1.15/curvature));
  }
  const ramp=peak/ACCEL;
  return {peak,ramp,duration:ramp+distance/peak,distance};
}
const legs=STOPS.slice(1).map((b,i)=>leg(STOPS[i].s,b.s));
const times=[0];
for(const l of legs)times.push(times.at(-1)!+DWELL+l.duration);
export function arrival(i:number,direction:Direction){
  return direction===1?times[i]:times[LAST]-times[i];
}
export const endOfRun=times[LAST]+DWELL;
export function motion(t:number,direction:Direction){
  const first=direction===1?0:LAST,last=LAST-first;
  let from=first;
  while(from!==last&&t>=arrival(from+direction,direction))from+=direction;
  const dwell=t-arrival(from,direction),next=from===last?last:from+direction;
  const open=dwell>=0&&dwell<DWELL;
  if(open){
    const u=Math.min(1,dwell,DWELL-dwell);
    return {s:STOPS[from].s,speed:0,stop:from,next,doors:u*u*(3-2*u),dwell};
  }
  // Stabling tracks beyond both ends. The passenger leaves at the terminus.
  if(t<0||t>=endOfRun){
    const dt=t<0?t:t-endOfRun;
    const v=Math.min(VMAX,Math.abs(dt)*ACCEL);
    const s=STOPS[from].s+direction*Math.sign(dt)*v*(Math.abs(dt)-v/(2*ACCEL));
    return {s,speed:v,stop:-1,next:from,doors:0,dwell:0};
  }
  const {duration,ramp,peak,distance}=legs[Math.min(from,next)],run=dwell-DWELL;
  const left=duration-run,speed=ACCEL*Math.min(run,ramp,left);
  const d=run<ramp?ACCEL*run*run*.5:left<ramp?distance-ACCEL*left*left*.5:peak*(run-ramp*.5);
  return {s:STOPS[from].s+direction*d,speed,stop:-1,next,doors:0,dwell:0};
}

/** Only materialise the nearest active service on each track. */
export class Service {
  time=0;
  state:ReturnType<typeof motion>;
  constructor(readonly direction:Direction){this.state=motion(0,direction);}
  get terminal(){return this.direction===1?LAST:0;}
  seek(t:number){
    this.time=t;this.state=motion(t,this.direction);
  }
  advance(dt:number,station:number,aboard:boolean){
    let t=this.time+dt;
    if(!aboard){
      const target=arrival(station,this.direction)+DWELL*.5;
      t+=Math.round((target-t)/HEADWAY)*HEADWAY;
    }
    this.seek(t);
  }
  ready(i:number){
    return this.state.stop===i&&this.state.doors>.85&&this.state.dwell<DWELL-1;
  }
  wait(i:number){
    const t=arrival(i,this.direction)-this.time;
    return t<=1-DWELL?t+HEADWAY:t;
  }
}
