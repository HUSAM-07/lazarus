import {DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, Vector3, type Group, type MeshStandardMaterial} from "three";
import type {EarthFrame} from "../types";
import {STRIDE} from "../street/body";
import {Crowd} from "../street/mesh";
import {DUBAI_PERSON,visitorScale} from "./face";
import {figure} from "./figure";
import {figureMaterial} from "./figureMaterial";
import {bodyMotion,motionLayout} from "./motion";
import {noise} from "./layout";
import {Batch,silver,skin} from "./landmarkKit";
import type {GatePassenger} from "./gateHall";
import {DXB_GATE_HALL} from "./gatePlan";

const tau=Math.PI*2;
const clamp=(x:number)=>Math.min(1,Math.max(0,x));
function baggage(material:MeshStandardMaterial,count:number){
  const b=new Batch(),rubber=skin(0x242826),casework=skin(0x544952),seam=skin(0x897c7e);
  b.loft([[-.16,-.17],[.125,-.17],[.16,-.125],[.16,.125],[.125,.17],[-.125,.17],[-.16,.125],[-.16,-.125]],
    [[-.155,-.16],[.117,-.16],[.155,-.117],[.155,.117],[.117,.16],[-.117,.16],[-.155,.117],[-.155,-.117]],.057,.465,casework,casework);
  b.box(-.167,0,.015,.287,.118,.398,seam);
  b.box(.04,0,.07,.18,.462,.479,rubber);
  for(const side of [-1,1]){
    b.beam([-.129,.10,side*.113],[-.129,.802,side*.113],.012,silver,6);
    for(const x of [-.104,.10])b.beam([x,.041,side*.152],[x,.041,side*.176],.041,rubber,9);
  }
  b.beam([-.13,.802,-.117],[-.13,.802,.117],.020,rubber,7);
  const wheels=new InstancedMesh(b.mesh("Cabin rollaboard geometry",material).geometry,material,count);
  wheels.instanceMatrix.setUsage(DynamicDrawUsage);
  wheels.frustumCulled=false;
  wheels.count=0;
  wheels.name="Passenger rollaboards";
  return wheels;
}

export function airportPassengers(group:Group,visitors:GatePassenger[],material:MeshStandardMaterial,low:boolean){
  if(typeof document==="undefined")return;
  const shapes=low?[figure(true)]:[figure(true),figure(false)];
  const materials=shapes.map((_,i)=>figureMaterial(i===0,true));
  const crowd=shapes.map((g,i)=>new Crowd(g,materials[i],i===0?low?30:62:7,{...DUBAI_PERSON,...motionLayout},"DXB passengers"));
  const cases=baggage(material,low?22:42);
  group.add(...crowd.map(c=>c.mesh),cases);
  const path=visitors.map((v,i)=>{
    const id=(i*5+3)%8,seed=noise(i+193,46200),pace=.71+.56*seed;
    const way=v.way??[v.start];
    const dist=way.slice(1).map((p,k)=>Math.hypot(p[0]-way[k][0],p[1]-way[k][1]));
    const length=dist.reduce((sum,n)=>sum+n,0),duration=length/pace;
    return {v,i,id,seed,pace,dist,way,length,duration,x:v.start[0],z:v.start[1],yaw:v.face??0,phase:0,walk:0,q:Infinity,stride:STRIDE*visitorScale[id]};
  });
  const seen:typeof path=[];
  const pose=bodyMotion(visitorScale,path.length);
  const matrix=new Matrix4(),rotation=new Quaternion(),tilt=new Quaternion(),axis=new Vector3(0,1,0),crossAxis=new Vector3(0,0,1),pos=new Vector3(),scale=new Vector3(1,1,1);

  function update(f:EarthFrame){
    const camera=f.camera,p=camera.position,m=camera.matrixWorld.elements;
    for(const batch of crowd)batch.open();
    seen.length=0;
    const dt=Math.min(f.dt,.08),cos=1/Math.hypot(1,1/camera.projectionMatrix.elements[0],1/camera.projectionMatrix.elements[5]);
    for(const a of path){
      const ddx=p.x-a.x,ddz=p.z-a.z;
      if(ddx*ddx+ddz*ddz>181**2||Math.abs(p.y-DXB_GATE_HALL.floor)>43){
        const xd=p.x-a.v.start[0],zd=p.z-a.v.start[1];
        if(xd*xd+zd*zd>181**2||Math.abs(p.y-DXB_GATE_HALL.floor)>43)continue;
      }
      if(a.duration>0){
        const wait=2.4+a.seed*5.9,t=(f.time+a.seed*123.1)%(2*(a.duration+wait)),reverse=t>a.duration+wait;
        const elapsed=t-(reverse?a.duration+wait:0);
        const distance=Math.min(a.length,elapsed*a.pace);
        let u=reverse?a.length-distance:distance;
        let j=0;
        while(j<a.dist.length-1&&u>a.dist[j]){u-=a.dist[j];j++;}
        const from=a.way[j],to=a.way[j+1],v=clamp(u/Math.max(.1,a.dist[j]));
        const yaw=Math.atan2(from[1]-to[1],to[0]-from[0])+(reverse?Math.PI:0);
        a.x=from[0]+(to[0]-from[0])*v;a.z=from[1]+(to[1]-from[1])*v;
        const move=elapsed<a.duration?1:0;
        a.walk+=(move-a.walk)*(1-Math.exp(-dt*8.2));
        a.phase=((t%a.duration)*a.pace/a.stride*tau+a.seed*tau)%tau;
        a.yaw+=Math.atan2(Math.sin(yaw-a.yaw),Math.cos(yaw-a.yaw))*(1-Math.exp(-dt*6.7));
      }
      const dx=a.x-p.x,dy=DXB_GATE_HALL.floor+.9-p.y,dz=a.z-p.z;
      const q=dx*dx+dy*dy+dz*dz;
      if(q>118**2||(-dx*m[8]-dy*m[9]-dz*m[10]<Math.sqrt(q)*cos-3.0))continue;
      a.q=q;seen.push(a);
    }
    seen.sort((a,b)=>a.q-b.q);
    cases.count=0;
    for(const a of seen){
      const draw=a.q<14**2&&crowd[1]&&crowd[1].count<crowd[1].most?crowd[1]:crowd[0];
      const i=draw.next();
      if(i<0)break;
      const d=draw.data,t=f.time,sit=!!a.v.seated,phone=a.walk<.12&&a.seed>.6?1:0;
      const blink=(t+a.seed*25)%(3.8+a.seed*3.6);
      d[i]=a.x;d[i+1]=DXB_GATE_HALL.floor+.023;d[i+2]=a.z;d[i+3]=a.yaw;
      d[i+4]=a.phase;d[i+5]=a.walk;d[i+6]=a.seed;d[i+7]=phone;
      d[i+8]=a.id;d[i+9]=0;d[i+10]=0;d[i+11]=.04;
      d[i+12]=.11*Math.sin(t*.41+a.seed*21);d[i+13]=sit?-.12:0;
      d[i+14]=.42;d[i+15]=Math.max(0,1-Math.abs(blink-.082)/.082);
      pose(d,i+16,a,phone,t,dt,a.i);
      if(sit){
        for(const k of [i+16,i+20]){
          d[k]=1.32;d[k+1]=-1.57;d[k+2]=.23;
        }
        d[i+32]=.415;
      }
      if(a.v.case&&cases.count<cases.instanceMatrix.count){
        const side=a.seed>.5?1:-1,dx=Math.cos(a.yaw),dz=-Math.sin(a.yaw),haul=a.walk*.42;
        pos.set(a.x-dx*haul+dz*.47*side,DXB_GATE_HALL.floor+.03,a.z-dz*haul-dx*.47*side);
        rotation.setFromAxisAngle(axis,a.yaw);
        rotation.multiply(tilt.setFromAxisAngle(crossAxis,-a.walk*.19));
        matrix.compose(pos,rotation,scale);
        cases.setMatrixAt(cases.count++,matrix);
      }
    }
    cases.instanceMatrix.needsUpdate=true;
    for(const batch of crowd)batch.flush();
  }
  return {update,dispose(){
    for(const batch of crowd)batch.dispose();
    for(const g of shapes)g.dispose();
    for(const m of materials)m.dispose();
    cases.geometry.dispose();cases.dispose();
  }};
}
