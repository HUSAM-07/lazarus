import type { Group, Vector3 } from "three";
import type { EarthFrame } from "../types";
import { STRIDE } from "../street/body";
import { Crowd } from "../street/mesh";
import { DUBAI_PERSON, visitorScale } from "./face";
import { figure } from "./figure";
import { figureMaterial } from "./figureMaterial";
import { noise } from "./layout";
import { bodyMotion, motionLayout } from "./motion";
import type { Neighbours } from "./neighbours";
import { COURTS } from "./sites";

const tau = 2*Math.PI;
const wrap = (x:number, length:number) => (x%length+length)%length;
const limit = (x:number, lo:number, hi:number) => Math.max(lo,Math.min(hi,x));

const straight = 37;
const centre = 7.18;
type Visitor = {
  id: number; x: number; z: number; yaw: number; heading: number;
  radius: number; direction: number; distance: number; lateral: number;
  phase: number; speed: number; pace: number; stride: number; walk: number;
  seed: number; turn: number; pauseOffset: number; init: boolean;
};

function walkPath(person:Visitor) {
  const {radius,direction} = person;
  const half = straight+Math.PI*radius;
  const u = wrap(person.distance*direction,2*half);
  const sign = u<half ? 1 : -1;
  const along = u%half;
  const turn = Math.max(0,along-straight)/radius;
  person.heading = (sign===1 ? 0 : Math.PI)-turn+(direction<0 ? Math.PI : 0);
  const width = radius+person.lateral;
  person.x = sign*(Math.min(along,straight)-straight*.5+width*Math.sin(turn));
  person.z = centre-sign*width*Math.cos(turn);
}

export function courtVisitors(area:number, low:boolean) {
  const count = low ? 4 : 5;
  const people:Visitor[] = [];
  // Each continuous lane has an opposite flow. The wider side passes by
  // plantings. Turns stay clear of the four tables and the traffic bays.
  for (let lane=0; lane<2; lane++) {
    const radius = lane===0 ? 2.44 : 3.30;
    const lap = 2*(straight+Math.PI*radius);
    const direction = lane===0 ? 1 : -1;
    for (let i=0; i<count; i++) {
      const index=people.length, seed=noise(index,area+401);
      const id=(index*5+area*3)%8;
      const pace=.91+seed*.56;
      people.push({
        id, radius, direction, seed, pace, speed:pace, stride:(STRIDE+.18*(seed-.5))*visitorScale[id],
        distance:lap/count*(i+lane*.49+seed*.21), phase:seed*tau, lateral:0, walk:1,
        turn:0, pauseOffset:seed*29+i*11, x:0,z:0,yaw:0,heading:0,init:false,
      });
    }
  }
  for (const person of people) walkPath(person);
  return people;
}

export function stepVisitors(people:Visitor[], time:number, dt:number, focus:Pick<Vector3,"x"|"z">|undefined,
  site: {x:number;z:number}, neighbours:Neighbours) {
  for (const a of people) {
    const lap = 2*(straight+Math.PI*a.radius);
    let want = a.pace;
    const pause = wrap(time+a.pauseOffset, 42+a.seed*19);
    if (pause<4 && Math.abs(a.x)<14) want*=.28;
    // Keep headway on both lanes and brake for an occupied walkway.
    for (const other of people) {
      if (a===other || a.direction!==other.direction) continue;
      const gap = wrap(other.distance-a.distance,lap);
      if (gap<2.4) want=Math.min(want,Math.max(0,(gap-.86)*.96));
    }
    const c=Math.cos(a.heading),s=Math.sin(a.heading);
    const x=site.x+a.x,z=site.z+a.z;
    let sidestep = 0;
    if (focus) {
      const dx=focus.x-x,dz=focus.z-z;
      const ahead=dx*c-dz*s, side=dx*s+dz*c;
      if (ahead>-.32 && ahead<2.4 && Math.abs(side)<.84) {
        sidestep=(a.direction===1?-.23:.23)*(1-limit((ahead-.4)/2,0,1));
        want*=limit((ahead-.52)/1.62,0,1);
      }
    }
    for (const other of neighbours.actors) {
      if (!other.visible) continue;
      const dx=other.x-x,dz=other.z-z;
      const ahead=dx*c-dz*s, side=dx*s+dz*c;
      if (ahead>-.2 && ahead<1.53 && Math.abs(side)<.54) want*=limit((ahead-.53),0,1);
    }
    const before=a.speed;
    a.speed+=limit(want-before,-2.05*dt,1.22*dt);
    a.lateral+=(sidestep-a.lateral)*(1-Math.exp(-2.7*dt));
    const travel=(before+a.speed)*.5*dt;
    a.distance=wrap(a.distance+travel,lap);
    a.phase=wrap(a.phase+travel*tau/a.stride,tau);
    a.walk=limit(a.speed/.76,0,1);
    walkPath(a);
    const delta=wrap(a.heading-a.yaw+Math.PI,tau)-Math.PI;
    if (!a.init) a.yaw=a.heading;
    else a.yaw+=delta*(1-Math.exp(-9.5*dt));
    a.init=true;
    a.turn+=(limit(delta,-.28,.28)-a.turn)*(1-Math.exp(-5*dt));
  }
}

export function dubaiVisitors(group:Group, low:boolean, simplified:ReturnType<typeof figure>, neighbours:Neighbours, extraWalkers:number) {
  const near = low ? undefined : new Crowd(figure(false),figureMaterial(false,true),6,{...DUBAI_PERSON,...motionLayout},"Dubai visitors near");
  const mid = new Crowd(simplified,figureMaterial(true,true),low?18:24,{...DUBAI_PERSON,...motionLayout},"Dubai visitors");
  if (near) group.add(near.mesh);
  group.add(mid.mesh);
  const motion = bodyMotion(visitorScale,80+extraWalkers);
  // Track the actual path for the crossing and street walkers. Their speed
  // changes on corners, and their feet stop while the signal is red.
  const history = new Float32Array(extraWalkers*5);
  const courts = COURTS.map((_,area)=>courtVisitors(area,low));
  const passer = {id:0,walk:1,phase:0,stride:STRIDE};
  const cameraDot = new Float64Array(3);
  let frustumCos = .42;
  function open(f:EarthFrame) {
    near?.open();
    mid.open();
    const e=f.camera.matrixWorld.elements;
    cameraDot[0]=-e[8];cameraDot[1]=-e[9];cameraDot[2]=-e[10];
    const projection=f.camera.projectionMatrix.elements;
    frustumCos=1/Math.hypot(1,1/projection[0],1/projection[5]);
  }
  function add(f:EarthFrame,x:number,z:number,yaw:number,seed:number,gait:typeof passer,slot:number,turn=0,floor=6.131) {
    const cam=f.camera.position, dx=x-cam.x, dz=z-cam.z, dy=7-cam.y;
    const distance=dx*dx+dy*dy+dz*dz;
    if (distance>92**2) return false;
    // Do not animate instances behind the camera or well outside the screen.
    // The geometry has no uniform mesh offset, so frustum checks are per person.
    const ahead=dx*cameraDot[0]+dy*cameraDot[1]+dz*cameraDot[2];
    if (distance>30 && ahead<frustumCos*Math.sqrt(distance)-2.5) return true;
    let batch=near && distance<11**2 ? near : mid;
    if (batch.count===batch.most) batch=mid;
    const o=batch.next();
    if (o<0) return false;
    const d=batch.data;
    d[o]=x;d[o+1]=floor;d[o+2]=z;d[o+3]=yaw;
    d[o+4]=gait.phase;d[o+5]=gait.walk;d[o+6]=seed;d[o+7]=0;
    const blink=wrap(f.time+seed*19,3.5+seed*4.2);
    d[o+8]=gait.id;d[o+9]=0;d[o+10]=0;d[o+11]=.022;
    d[o+12]=turn+.10*Math.sin(f.time*.42+seed*39);
    d[o+13]=-.045+.022*Math.sin(f.time*.87+seed*22);
    d[o+14]=.3;d[o+15]=Math.max(0,1-Math.abs(blink-.084)/.084);
    motion(d,o+16,gait,gait.walk<.15 && seed<.34 ? 1 : 0,f.time,f.dt,slot);
    return true;
  }
  function aroundShops(f:EarthFrame, contact:(x:number,z:number,yaw:number,w:number,d:number)=>void) {
    const p=f.camera.position;
    for (let area=0; area<COURTS.length; area++) {
      const site=COURTS[area];
      if ((p.x-site.x)**2+(p.z-site.z)**2+(p.y-6.13)**2>139**2) continue;
      const focus=f.focus;
      const people=courts[area];
      stepVisitors(people,f.time,Math.min(.10,f.dt),Math.abs(focus.y-6.13)<1 ? focus : undefined,site,neighbours);
      for (let i=0; i<people.length; i++) {
        const a=people[i],x=site.x+a.x,z=site.z+a.z;
        if (add(f,x,z,a.yaw,a.seed,a,area*12+i,a.turn)) contact(x+.06,z+.05,a.yaw,.82,.51);
      }
      // People reading the shop displays stay out of the through lanes.
      for (let i=0; i<2; i++) {
        const x=site.x+(i===0 ? -10.2 : 10.3), z=site.z+1.15;
        passer.id=(area*3+i*5+1)%8;
        passer.walk=0;passer.phase=i*Math.PI;passer.stride=STRIDE;
        const seed=noise(i,570+area), yaw=Math.PI/2+Math.sin(f.time*.12+seed*6)*.20;
        if (add(f,x,z,yaw,seed,passer,area*12+10+i)) contact(x+.06,z+.05,yaw,.77,.48);
      }
    }
  }
  function passing(f:EarthFrame,x:number,z:number,yaw:number,seed:number,speed:number,slot:number) {
    passer.id=Math.min(7,Math.floor(seed*8));
    passer.stride=STRIDE*visitorScale[passer.id];
    passer.walk=limit(speed/.88,0,1);
    passer.phase=wrap((f.time*speed/passer.stride+seed)*tau,tau);
    return add(f,x,z,yaw,seed,passer,24+slot);
  }
  function street(f:EarthFrame,x:number,z:number,yaw:number,seed:number,slot:number,floor:number,moving:boolean) {
    const cam=f.camera.position;
    if ((cam.x-x)**2+(cam.z-z)**2+(cam.y-floor-1)**2>(low?22:36)**2) return false;
    const k=slot*5, elapsed=f.time-history[k+2];
    const dist=Math.hypot(x-history[k],z-history[k+1]);
    passer.id=Math.min(7,Math.floor(seed*8));
    passer.stride=STRIDE*visitorScale[passer.id];
    if (elapsed<0 || elapsed>.22 || dist>.79) {
      passer.phase=seed*tau;
      passer.walk=moving?1:0;
    } else {
      passer.phase=wrap(history[k+3]+dist*tau/passer.stride,tau);
      passer.walk=history[k+4]+((moving?1:0)-history[k+4])*(1-Math.exp(-elapsed*16));
    }
    history[k]=x;history[k+1]=z;history[k+2]=f.time;
    history[k+3]=passer.phase;history[k+4]=passer.walk;
    return add(f,x,z,yaw,seed,passer,80+slot,0,floor);
  }
  function flush() {
    near?.flush();
    mid.flush();
  }
  return {open,aroundShops,passing,street,flush,cap:(near?.most??0)+mid.most};
}
