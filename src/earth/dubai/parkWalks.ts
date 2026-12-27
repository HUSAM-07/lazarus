import type {P2} from "./landmarkKit";
import {mainlandHeight,noise} from "./layout";
import type {Stop} from "./venueKit";

export type ParkSection={a:P2;b:P2;w:number};
export type ParkStop=Stop&{y:number};
export interface ParkWalk {
  x:number;
  z:number;
  seed:number;
  stops:ParkStop[];
}

const gap=(a:P2,b:P2)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const safa:P2=[-662,1018.5];
interface Stretch {points:P2[];w:number;length:number;x:number;z:number;safa:number}

/** Turn connected, collision-checked path sections into short local walks. */
export function parkWalks(sections:readonly ParkSection[]):ParkWalk[]{
  const stretches:Stretch[]=[];
  let points:P2[]=[],length=0,width=Infinity;
  function finish(){
    if(length<15||points.length<2)return;
    const middle=points[Math.floor(points.length/2)];
    stretches.push({points,w:width,length,x:middle[0],z:middle[1],safa:Math.min(...points.map(p=>gap(p,safa)))});
  }
  for(const {a,b,w} of sections){
    const distance=gap(a,b);
    if(distance<.07||w<1.15)continue;
    if(!points.length||gap(points[points.length-1],a)>.025||length>64){
      finish();
      points=[a];length=0;width=Infinity;
    }
    points.push(b);length+=distance;width=Math.min(width,w);
  }
  finish();
  if(!stretches.length)return [];
  const priority=stretches.some(a=>a.safa<165);
  stretches.sort((a,b)=>priority?a.safa-b.safa:b.length-a.length);
  const chosen:Stretch[]=[];
  const amount=priority?4:stretches.length>=3?2:1;
  for(const a of stretches){
    if(priority&&a.safa>190)continue;
    if(chosen.some(b=>Math.hypot(b.x-a.x,b.z-a.z)<18))continue;
    chosen.push(a);
    if(chosen.length===amount)break;
  }

  const routes:ParkWalk[]=[];
  for(const {points,w,x,z} of chosen){
    const xx=Math.round(x),zz=Math.round(z);
    const count=(priority||w>2.35)&&points.length>4?2:1;
    for(let lane=0;lane<count;lane++){
      const seed=noise(xx,zz,641+lane);
      const lateral=(lane===0?1:-1)*Math.min(w*.20,.43);
      const way=lane===1?points.slice().reverse():points;
      const stops=way.map(([x,z],i):ParkStop=>{
        const p=way[Math.max(0,i-1)],q=way[Math.min(way.length-1,i+1)];
        const dx=q[0]-p[0],dz=q[1]-p[1],span=Math.hypot(dx,dz)||1;
        const edge=i===0||i===way.length-1;
        const offset=lateral*(edge?.8:1)*(lane===1?-1:1);
        const px=x-dz/span*offset,pz=z+dx/span*offset;
        return {x:px,z:pz,y:mainlandHeight(px,pz)+.057,wait:edge?.58+3.25*seed:undefined,
          pose:edge&&seed>.56?1:undefined};
      });
      routes.push({x,z,seed,stops});
    }
  }
  return routes;
}
