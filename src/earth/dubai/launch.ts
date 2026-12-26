import {Group,Vector3,type PerspectiveCamera} from "three";
import type {Input} from "../../engine/input";
import {HIPS_UP,type Person,type PersonPose,type Wheel} from "../../person";
import type {EarthCtx,SolidBox} from "../types";
import type {Excursion} from "./excursion";
import {passage,ports} from "./channel";
import {LAUNCH_DOCKS,type LaunchDock} from "./launchDocks";
import {createLaunchModel,HELM_EYE,HELM_SEAT,HELM_WHEEL} from "./launchModel";
import {LaunchWake} from "./launchWake";
import {clamp} from "./layout";

const HOME=LAUNCH_DOCKS[0],CRUISE=29.5,MAX_STEER=.88,DOCK_RANGE=17,DOCK_SPEED=3.2;
const UP=new Vector3(0,1,0);
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
const ease=(rate:number,dt:number)=>1-Math.exp(-rate*dt);
// Discs from bow to stern, tapered around the stem and bathing platform.
const HULL=[[-5.7,.52],[-4.35,1.39],[-2.5,1.81],[-.3,1.96],[2.05,1.9],[4.15,1.59],[4.87,1.35]] as const;

interface Berthing {
  dock:LaunchDock;
  x:number;
  z:number;
  yaw:number;
  turn:number;
  time:number;
}

export class Launch implements Excursion {
  readonly group=new Group();
  readonly position=new Vector3();
  readonly velocity=new Vector3();
  readonly agl=0;
  heading=0;

  private model=createLaunchModel();
  private wake=new LaunchWake();
  private boxes:SolidBox[]=[];
  private cameraBoxes:SolidBox[]=[];
  private eye=new Vector3();
  private viewTarget=new Vector3();
  private target=new Vector3();
  private cameraAnchor=new Vector3();
  private step=new Vector3();
  private home:LaunchDock=HOME;
  private occupied=false;
  private speed=0;
  private rudder=0;
  private yawRate=0;
  private clock=0;
  private cooldown=0;
  private notice="";
  private noticeLeft=0;
  private mooring?:Berthing;
  private helm=false;
  private camYaw=0;
  private camFresh=true;
  private camClear=1;
  private lookYaw=0;
  private lookPitch=0;
  private passenger?:{person:Person;wheel:Wheel;visible:boolean};
  private drivingPose:PersonPose={mode:"drive",speed:0,phase:0,turn:0,steer:0,look:{yaw:0,pitch:0}};

  constructor(private ctx:EarthCtx){
    this.group.name="Dubai launch";
    this.group.add(this.model.group,this.wake.mesh);
    this.reset();
  }

  get underway(){return this.occupied;}
  get nextPort(){return (LAUNCH_DOCKS.indexOf(this.home)+1)%ports.length;}
  readonly ports=ports;
  passage(index:number){return passage(this.position,index);}

  get shadowCaster(){return this.model.surface;}

  get status(){
    const p=this.position,nearest=this.nearest(),distance=Math.round(Math.hypot(nearest.berth.x-p.x,nearest.berth.z-p.z));
    const clearToMoor=distance<=DOCK_RANGE && this.waterSide(nearest);
    const state=this.mooring?`Mooring at ${this.mooring.dock.name}`
      :this.noticeLeft>0?this.notice
      :clearToMoor?Math.abs(this.speed)<=DOCK_SPEED?`G  Moor at ${nearest.name} and step ashore`:`Slow to 6 knots to moor at ${nearest.name}`
      :`${nearest.name}  ·  ${distance>=1000?(distance/1000).toFixed(1)+" km":distance+" m"}`;
    const speed=Math.round(Math.abs(this.speed)*1.94384);
    return `Mina 07  ·  ${speed} kt${this.speed<-.35?" astern":""}  ·  ${this.helm?"Helm":"Chase"}  |  ${state}`;
  }

  prompt(p:Vector3){
    return !this.occupied && Math.hypot(p.x-this.home.pier.x,p.z-this.home.pier.z)<4.6
      && Math.abs(p.y-this.home.pier.y)<1.1?"Board the Mina 07 launch":"";
  }

  board(quickStart:boolean){
    if(quickStart)this.reset();
    this.occupied=true;
    this.cooldown=.42;
    this.camFresh=true;
    this.camClear=1;
    this.noticeLeft=0;
  }

  takePilot(person:Person){
    if(!this.occupied)return;
    this.releasePilot();
    this.passenger={person,wheel:{...person.wheel},visible:person.root.visible};
    this.model.group.add(person.root);
    person.root.position.set(HELM_SEAT[0],HELM_SEAT[1]-HIPS_UP,HELM_SEAT[2]);
    person.root.quaternion.identity();
    person.root.visible=true;
    Object.assign(person.wheel,{
      ...HELM_WHEEL,x:HELM_WHEEL.x-HELM_SEAT[0],y:HELM_WHEEL.y-HELM_SEAT[1],z:HELM_WHEEL.z-HELM_SEAT[2],
    });
    person.setHeadVisible(!this.helm);person.setArms(true);person.reset();
    this.pose();
  }

  private releasePilot(){
    if(!this.passenger)return;
    const {person,visible,wheel}=this.passenger;
    if(person.root.parent===this.model.group)person.root.removeFromParent();
    person.root.visible=visible;
    Object.assign(person.wheel,wheel);
    person.setHeadVisible(true);person.setArms(true);person.reset();
    this.passenger=undefined;
  }

  reset(){
    this.releasePilot();
    this.occupied=false;
    this.home=HOME;this.mooring=undefined;
    this.clock=this.speed=this.rudder=this.yawRate=this.noticeLeft=0;
    this.helm=false;
    this.lookYaw=this.lookPitch=0;
    this.position.set(HOME.berth.x,0,HOME.berth.z);
    this.velocity.set(0,0,0);
    this.heading=HOME.yaw;
    this.wake.clear();
    this.pose();
  }

  tick(dt:number,input:Input):Vector3|undefined {
    if(!this.occupied || dt<=0)return;
    input.usePad();
    this.clock+=dt;
    this.cooldown=Math.max(0,this.cooldown-dt);
    this.noticeLeft=Math.max(0,this.noticeLeft-dt);
    if(input.justPressed("KeyV")){
      this.helm=!this.helm;
      this.passenger?.person.setHeadVisible(!this.helm);
      this.lookYaw=this.lookPitch=0;
      this.camFresh=true;
    }
    if(input.freeLook){
      this.lookYaw=clamp(this.lookYaw+input.look.x,-2.8,2.8);
      this.lookPitch=clamp(this.lookPitch-input.look.y,-.53,.62);
    }else{
      this.lookYaw*=Math.exp(-4.1*dt);
      this.lookPitch*=Math.exp(-4.1*dt);
    }
    if(input.justPressed("KeyG") && !this.mooring && this.cooldown===0)this.startBerth();
    let exit:Vector3|undefined;
    if(this.mooring)exit=this.berth(dt);
    else{
      const throttle=Number(input.down("KeyW","ArrowUp"))-Number(input.down("KeyS","ArrowDown"));
      const key=Number(input.down("KeyD","ArrowRight"))-Number(input.down("KeyA","ArrowLeft"));
      const steer=key || (input.freeLook?0:input.pad.x);
      let remaining=Math.min(dt,.15);
      while(remaining>1e-5){
        const step=Math.min(remaining,1/45);
        this.drive(step,throttle,steer,input.down("Space"));
        remaining-=step;
      }
    }
    this.pose(dt);
    if(this.occupied)this.wake.update(this.position.x,this.position.z,this.heading,this.speed,this.clock);
    return exit;
  }

  private drive(dt:number,throttle:number,steer:number,brake:boolean){
    const demand=brake?0:throttle>0?CRUISE:throttle<0?-5.8:0;
    const response=brake?2.1:throttle>0&&this.speed>=0?.22:throttle===0?.13+Math.abs(this.speed)*.015:.75;
    this.speed+=(demand-this.speed)*ease(response,dt);
    if(!throttle && Math.abs(this.speed)<.055)this.speed=0;
    this.rudder+=(steer-this.rudder)*ease(5.3,dt);
    const waterOverRudder=clamp(Math.abs(this.speed)/3.5),atSpeed=clamp(Math.abs(this.speed)/CRUISE);
    const turn=this.rudder*MAX_STEER*waterOverRudder*(1-.45*atSpeed)*(this.speed<0?-1:1);
    this.yawRate+=(turn-this.yawRate)*ease(5.1,dt);
    const h=wrap(this.heading+this.yawRate*dt);
    const x=this.position.x,z=this.position.z,dx=Math.sin(h)*this.speed*dt,dz=-Math.cos(h)*this.speed*dt;
    if(Math.abs(dx)+Math.abs(dz)+Math.abs(this.yawRate)<1e-5){
      this.velocity.set(0,0,0);return;
    }
    if(this.navigable(x+dx,z+dz,h)){
      this.position.x+=dx;this.position.z+=dz;this.heading=h;
      this.velocity.set(dx/dt,0,dz/dt);
      return;
    }
    if(this.navigable(x,z,h))this.heading=h;
    this.speed*=Math.exp(-16*dt);
    this.velocity.set(0,0,0);
    if(this.noticeLeft===0)this.setNotice("Shallow water or obstruction · reverse to clear");
  }

  private navigable(x:number,z:number,h:number){
    if(Math.abs(z)>30500||x< -24000||x>6000)return false;
    const fx=Math.sin(h),fz=-Math.cos(h),rx=-fz,rz=fx;
    const count=this.ctx.solids.query(x,z,7.5,this.boxes);
    for(const [station,radius] of HULL){
      const px=x-fx*station,pz=z-fz*station;
      for(const side of [-1,0,1]){
        if(this.ctx.height.heightAt(px+rx*radius*side,pz+rz*radius*side)>-1.18)return false;
      }
      for(let i=0;i<count;i++){
        const b=this.boxes[i];
        if(b.y0>4.35||b.y1<-.72)continue;
        const dx=px-b.x,dz=pz-b.z,c=Math.cos(b.angle),s=Math.sin(b.angle);
        const a=Math.max(0,Math.abs(dx*c-dz*s)-b.hx),d=Math.max(0,Math.abs(dx*s+dz*c)-b.hz);
        if(a*a+d*d<radius*radius)return false;
      }
    }
    return true;
  }

  private nearest(){
    let best=HOME,distance=Infinity;
    for(const dock of LAUNCH_DOCKS){
      const d=(this.position.x-dock.berth.x)**2+(this.position.z-dock.berth.z)**2;
      if(d<distance){distance=d;best=dock;}
    }
    return best;
  }

  private waterSide(d:LaunchDock){
    return (this.position.x-d.pier.x)*d.nx+(this.position.z-d.pier.z)*d.nz>2;
  }

  private setNotice(message:string){this.notice=message;this.noticeLeft=2.1;}

  private startBerth(){
    const dock=this.nearest(),{x,z}=this.position;
    if(Math.hypot(x-dock.berth.x,z-dock.berth.z)>DOCK_RANGE || !this.waterSide(dock)){
      this.setNotice("Approach the outer side of a marked dock to step ashore");return;
    }
    if(Math.abs(this.speed)>DOCK_SPEED){
      this.setNotice("Slow to 6 knots before mooring");return;
    }
    const yaw=this.heading,turn=wrap(dock.yaw-yaw);
    for(let i=1;i<=6;i++){
      const f=i/6;
      if(!this.navigable(x+(dock.berth.x-x)*f,z+(dock.berth.z-z)*f,yaw+turn*f)){
        this.setNotice("Leave room to turn alongside the pier");return;
      }
    }
    this.mooring={dock,x,z,yaw,turn,time:0};
    this.speed=this.rudder=this.yawRate=0;
    this.velocity.set(0,0,0);
  }

  private berth(dt:number){
    const m=this.mooring!,d=m.dock;
    m.time+=dt;
    const f=clamp(m.time/1.08),u=f*f*(3-2*f);
    this.position.set(m.x+(d.berth.x-m.x)*u,0,m.z+(d.berth.z-m.z)*u);
    this.heading=wrap(m.yaw+m.turn*u);
    if(f<1)return;
    this.home=d;this.mooring=undefined;this.occupied=false;
    this.wake.clear();
    this.releasePilot();
    return this.step.set(d.pier.x,d.pier.y,d.pier.z);
  }

  private pose(dt=0){
    const p=this.position,t=this.clock,planing=clamp(this.speed/CRUISE);
    this.model.group.position.set(p.x,.05*Math.sin(t*1.2+p.z*.06)+.03*Math.sin(t*.8+p.x*.093)+planing*.11,p.z);
    this.model.group.rotation.set(.024*Math.sin(t*1.7+p.x*.087)+planing*.055,-this.heading,
      .021*Math.sin(t*1.22+p.z*.062)+this.yawRate*planing*.16,"YXZ");
    this.model.wheel.rotation.z=-this.rudder*1.9;
    if(this.passenger){
      const pose=this.drivingPose;
      pose.speed=Math.abs(this.speed);
      pose.turn=-this.yawRate;
      pose.steer=this.rudder*1.9;
      pose.look.yaw=-this.lookYaw;
      pose.look.pitch=this.lookPitch;
      this.passenger.person.pose(pose,dt);
    }
  }

  camera(camera:PerspectiveCamera,dt:number){
    if(this.camFresh){this.camYaw=this.heading;this.camFresh=false;}
    else this.camYaw+=wrap(this.heading-this.camYaw)*ease(6.5,dt);
    const yaw=this.camYaw+this.lookYaw,p=this.position;
    if(this.helm){
      this.model.group.updateMatrixWorld(true);
      this.model.group.localToWorld(this.eye.set(...HELM_EYE));
      this.target.set(Math.sin(yaw),Math.sin(this.lookPitch+.017),-Math.cos(yaw)).multiplyScalar(100).add(this.eye);
    }else{
      const speed=Math.abs(this.speed),distance=13.4+speed*.16,angle=.329+this.lookPitch*.45;
      const horizontal=distance*Math.cos(angle);
      this.cameraAnchor.set(p.x,2.38,p.z);
      this.eye.set(p.x-Math.sin(yaw)*horizontal,2.38+Math.sin(angle)*distance,p.z+Math.cos(yaw)*horizontal);
      const clear=this.clearCamera(this.cameraAnchor,this.eye);
      this.camClear=clear<this.camClear?clear:this.camClear+(clear-this.camClear)*ease(6,dt);
      this.eye.lerpVectors(this.cameraAnchor,this.eye,this.camClear);
      this.target.set(p.x+Math.sin(yaw)*5.7,1.52,p.z-Math.cos(yaw)*5.7);
    }
    camera.position.copy(this.eye);
    camera.up.copy(UP);
    camera.lookAt(this.target);
    const near=this.helm?.14:.6,fov=this.helm?62:54;
    if(camera.near!==near||camera.fov!==fov){camera.near=near;camera.fov=fov;camera.updateProjectionMatrix();}
  }

  private clearCamera(from:Vector3,to:Vector3){
    const count=this.ctx.solids.query(from.x,from.z,from.distanceTo(to)+.26,this.cameraBoxes);
    for(let i=1;i<=18;i++){
      const p=this.viewTarget.lerpVectors(from,to,i/18);
      if(p.y<Math.max(.26,this.ctx.height.heightAt(p.x,p.z)+.28))return (i-.9)/18;
      for(let j=0;j<count;j++){
        const b=this.cameraBoxes[j];
        if(p.y<b.y0-.24||p.y>b.y1+.24)continue;
        const x=p.x-b.x,z=p.z-b.z,c=Math.cos(b.angle),s=Math.sin(b.angle);
        if(Math.abs(x*c-z*s)<b.hx+.24&&Math.abs(x*s+z*c)<b.hz+.24)return (i-.9)/18;
      }
    }
    return 1;
  }

  dispose(){
    this.releasePilot();
    this.wake.dispose();this.model.dispose();this.group.removeFromParent();
  }
}
