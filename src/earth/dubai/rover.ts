import {Group,InstancedMesh,PlaneGeometry,Object3D,Vector3,type PerspectiveCamera} from "three";
import {HIPS_UP,type Person,type PersonPose,type Wheel} from "../../person";
import type {Input} from "../../engine/input";
import type {EarthCtx,SolidBox} from "../types";
import type {Excursion} from "./excursion";
import {BUGGY_BAY} from "./desertPlan";
import {clamp} from "./layout";
import {roverModel} from "./roverModel";
import {closestStation,highwayById,station,routeAt} from "./corridors";
import {DriveRoute} from "./driveRoute";
import {footprints} from "./groundShade";
import {SandTrail} from "./sandTrail";

const ease=(rate:number,dt:number)=>1-Math.exp(-rate*dt);
const limit=(v:number,n=1)=>clamp(v,-n,n);
const wrap=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));

export class Rover implements Excursion {
  readonly group=new Group();
  readonly position=new Vector3();
  readonly velocity=new Vector3();
  readonly route=new DriveRoute();
  readonly model:ReturnType<typeof roverModel>;
  private trail=new SandTrail();
  private tyreShade=new InstancedMesh(new PlaneGeometry(),footprints(true),1);
  private parkingFrame=new Object3D();
  private wheelY:number[];
  private contact=[0,0,0,0];
  private boxes:SolidBox[]=[];
  private bounds:SolidBox={x:0,z:0,hx:1,hz:2.6,angle:0,y0:0,y1:0};
  parked(x:number,z:number,r:number,out:SolidBox[],n:number){
    const p=this.position;
    if(this.occupied||Math.abs(p.x-x)>r+3||Math.abs(p.z-z)>r+3)return n;
    const b=this.bounds;
    b.x=p.x;b.z=p.z;b.hz=this.buggy?1.87:2.6;b.y0=p.y;b.y1=p.y+1.9;b.angle=-this.heading;
    out[n]=b;
    return n+1;
  }
  private speed=0;
  private side=0;
  private climb=0;
  private steer=0;
  private pitch=0;
  private bank=0;
  private yawRate=0;
  private look=0;
  private camYaw=0;
  private camHeight=0;
  private inside=false;
  private onHighway=false;
  private eye=new Vector3();
  private target=new Vector3();
  private passenger?:{person:Person;wheel:Wheel;visible:boolean};
  private pose:PersonPose={mode:"drive",speed:0,phase:0,turn:0,steer:0,look:{yaw:0,pitch:0}};
  private notice="";
  private hold=0;
  private get buggy(){return this.kind==="buggy";}
  get shadowCaster(){return this.model.group;}
  get name(){return this.buggy?"Dune buggy":"Nissan Patrol";}
  occupied=false;
  heading=0;
  agl=0;
  throttle=0;
  constructor(private ctx:EarthCtx,readonly kind:"patrol"|"buggy"){
    this.model=roverModel(kind);
    this.wheelY=this.model.wheels.map(w=>w.position.y);
    this.group.add(this.model.group,this.trail.mesh,this.tyreShade);
    this.tyreShade.frustumCulled=false;
    this.group.name=this.name;
    this.reset();
  }
  get status(){
    const p=this.position;
    const road=routeAt(p.x,p.z,p.y)|| (p.x>12570?"Dunes":p.z< -4300&&p.x<4200?"DXB":"Dubai");
    const speed=Math.round(Math.abs(this.speed)*3.6);
    const state=this.hold>0?this.notice:this.agl>.26?"Airborne":this.route.active?"Cruise to "+this.route.name:this.inside?"Driver":"Chase";
    const trip=this.buggy?"":"   ·   T  Cruise   ·   U  Route";
    return `${this.name}   ·   ${road}   ·   ${this.speed<-.5?"R  ":""}${speed} km/h   ·   ${state}\nW S  Drive   ·   A D  Steer   ·   Space  Brake${trip}   ·   V  View   ·   G  Exit   ·   R  Reset`;
  }
  prompt(p:Vector3){
    return !this.occupied&&p.distanceToSquared(this.position)<4.3**2?"Drive "+this.name:"";
  }
  board(quick:boolean){
    if(quick)this.reset();
    this.occupied=true;this.camYaw=this.heading;this.camHeight=this.position.y;
  }
  takePilot(person:Person){
    this.passenger={person,wheel:{...person.wheel},visible:person.root.visible};
    this.model.group.add(person.root);
    person.root.position.copy(this.model.seat);person.root.position.y-=HIPS_UP;
    person.root.quaternion.identity();person.root.visible=true;
    Object.assign(person.wheel,this.model.steeringWheel);
    person.setHeadVisible(!this.inside);person.setArms(true);person.reset();this.align(0);
  }
  private release(){
    if(this.passenger){
      const {person,wheel,visible}=this.passenger;
      person.root.removeFromParent();person.root.visible=visible;
      Object.assign(person.wheel,wheel);person.setHeadVisible(true);person.setArms(true);person.reset();
      this.passenger=undefined;
    }
    this.occupied=false;
  }
  private shade(){
    const t=this.parkingFrame;
    t.position.copy(this.position);t.position.y+=.048;
    const [fl,fr,rl,rr]=this.contact;
    t.rotation.set(-Math.atan2(fr+rr-fl-rl,3.36),-this.heading+Math.PI*.5,Math.atan2(fl+fr-rl-rr,this.buggy?5.52:6.15),"YXZ");
    t.scale.set(this.buggy?4.07:5.52,1,2.18);t.updateMatrix();
    this.tyreShade.setMatrixAt(0,t.matrix);this.tyreShade.instanceMatrix.needsUpdate=true;
    this.tyreShade.visible=this.agl<.15;
  }
  reset(){this.release();this.onHighway=false;this.place();}
  startHighway(){this.onHighway=true;this.place();}
  private place(){
    if(this.buggy){
      this.position.set(BUGGY_BAY.x,6,BUGGY_BAY.z);this.heading=Math.PI/2+.17;
    }else{
      const r=highwayById(this.onHighway?"E11":"D89");
      const a=station(r,this.onHighway?closestStation(r,-450,-880).s:6,2.825);
      this.position.set(a.x,a.y,a.z);this.heading=Math.atan2(a.nz,a.nx);
    }
    this.velocity.set(0,0,0);this.agl=this.climb=this.pitch=this.bank=this.speed=this.side=this.throttle=this.steer=this.yawRate=0;
    this.hold=this.look=0;this.inside=false;this.camYaw=this.heading;
    this.passenger?.person.setHeadVisible(true);
    this.route.select(this.position,0);
    this.trail.clear();
    this.position.y=this.surface(this.position.x,this.position.z);
    this.camHeight=this.position.y;this.contact.fill(this.position.y);
    this.align(0);this.shade();
  }
  private surface(x:number,z:number){
    return Math.max(this.ctx.height.heightAt(x,z),this.ctx.solids.deckAt?.(x,z,this.position.y+1.3)??-Infinity);
  }
  private blocked(x:number,z:number,y:number,r:number,front=0){
    const n=this.ctx.solids.query(x,z,r+front,this.boxes),s=Math.sin(this.heading),c=Math.cos(this.heading);
    for(let i=0;i<n;i++){
      const b=this.boxes[i];if(b.y1<y+.41||b.y0>y+1.75)continue;
      const co=Math.cos(b.angle),si=Math.sin(b.angle);
      for(let j=front?-1:0;j<=(front?1:0);j++){
        const dx=x-b.x+j*s*front,dz=z-b.z-j*c*front;
        const u=Math.max(0,Math.abs(dx*co-dz*si)-b.hx),v=Math.max(0,Math.abs(dx*si+dz*co)-b.hz);
        if(u*u+v*v<r*r)return true;
      }
    }
    return false;
  }
  private message(text:string){this.notice=text;this.hold=2.2;}
  private park(){
    if(Math.abs(this.speed)>1.1||this.agl>.22){this.message("Stop before getting out");return;}
    for(const offset of [-1.95,1.95,-2.7,2.7]){
      const x=this.position.x+Math.cos(this.heading)*offset,z=this.position.z+Math.sin(this.heading)*offset;
      const y=this.surface(x,z);
      if(Math.abs(y-this.position.y)>1.1||this.blocked(x,z,y,.4))continue;
      this.route.active=false;this.speed=this.side=this.throttle=0;this.velocity.set(0,0,0);
      this.release();this.shade();this.trail.clear();this.inside=false;
      return new Vector3(x,y,z);
    }
    this.message("Move clear of the edge to exit");
  }
  tick(dt:number,input:Input){
    if(!this.occupied||dt<=0)return;
    input.usePad();
    this.hold-=dt;
    if(input.justPressed("KeyR"))this.place();
    if(input.justPressed("KeyG"))return this.park();
    if(input.justPressed("KeyV")){
      this.inside=!this.inside;this.passenger?.person.setHeadVisible(!this.inside);
      this.look=0;this.camYaw=this.heading;
    }
    if(input.freeLook)this.look=limit(this.look+input.look.x,this.inside?1.45:Math.PI);
    else this.look*=Math.exp(-5*dt);
    const brake=input.down("Space"),drive=Number(input.down("KeyW","ArrowUp"))-Number(input.down("KeyS","ArrowDown"));
    const turn=Number(input.down("KeyD","ArrowRight"))-Number(input.down("KeyA","ArrowLeft"))||(input.freeLook?0:input.pad.x);
    if(!this.buggy&&input.justPressed("KeyT")){
      if(this.route.active)this.route.active=false;
      else if(this.route.locate(this.position,true)<16)this.route.active=true;
      else this.message("Return to the highlighted route");
    }
    if(brake||drive||Math.abs(turn)>.08)this.route.active=false;
    let t=Math.min(dt,.13);
    while(t>0){const h=Math.min(t,1/90);this.step(h,drive,turn,brake);t-=h;}
    this.align(dt);this.shade();
    this.trail.update(dt,this.position,this.heading,this.speed,this.position.x>12598&&this.agl<.13,this.ctx.height);
    return undefined;
  }
  private step(dt:number,drive:number,turn:number,brake:boolean){
    const p=this.position,buggy=this.buggy,sand=p.x>12604;
    const grounded=this.agl<.09,grip=sand?(buggy?.8:.57):1;
    const wheelbase=buggy?2.76:3.075;
    const speed=Math.abs(this.speed),maxCurvature=Math.min(.225,9*grip/(speed*speed+.01));
    if(this.route.active){
      if(this.route.locate(p)>14){this.route.active=false;this.message("Off route");}
      else {
        const {curvature,wanted}=this.route.command(p,this.heading,speed);
        turn=limit(curvature/maxCurvature);drive=clamp((wanted-speed)*.8);
        brake=speed>wanted+.8||wanted<.6;
        if(speed<.25&&wanted<.6){this.speed=0;this.route.active=false;this.message("Arrived");}
      }
    }
    this.steer+=(turn-this.steer)*ease(speed>20?9:6,dt);
    this.throttle=brake?0:Math.abs(drive);
    const accel=buggy?8.1:5.85,drag=(buggy?.0039:.00165)+(sand?.0024:0);
    const last=this.speed;
    if(grounded){
      const stopping=brake||drive*this.speed<-.25;
      const force=stopping?0:drive<0&&this.speed< -10?0:drive*accel*grip;
      this.speed+=(force-9.81*Math.sin(this.pitch))*dt;
      const decel=(stopping?10*grip:drag*speed*speed+(sand?1.35:.36))*dt;
      this.speed-=Math.sign(this.speed)*Math.min(Math.abs(this.speed),decel);
      if(brake&&speed<.2 || !drive&&speed<.2&&Math.abs(this.pitch)<.12)this.speed=0;
      this.yawRate+=(this.steer*this.speed*maxCurvature-this.yawRate)*ease(12*grip,dt);
      this.side-=(this.speed*this.yawRate+9.81*Math.sin(this.bank))*dt;
      this.side*=Math.exp(-dt*grip*(brake?3:9));
    }
    this.heading=wrap(this.heading+this.yawRate*dt);
    const s=Math.sin(this.heading),c=Math.cos(this.heading);
    this.velocity.set(s*this.speed+c*this.side,this.climb,-c*this.speed+s*this.side);
    const x=p.x+this.velocity.x*dt,z=p.z+this.velocity.z*dt;
    const floor=this.surface(x,z);
    if(floor<.3||floor<p.y-1.3&&p.x<12580||floor>p.y+.65||this.blocked(x,z,p.y,.96,buggy?1:1.61)){
      this.speed=-last*.15;this.side=this.yawRate=0;this.velocity.set(0,0,0);
      this.route.active=false;this.message("Obstruction   ·   Reverse or reset");return;
    }
    p.x=x;p.z=z;
    let total=0;
    for(let i=0;i<4;i++){
      const w=this.model.wheels[i].position;
      total+=this.contact[i]=this.surface(x+c*w.x-s*w.z,z+s*w.x+c*w.z);
    }
    // Contact plane at four tyres. A crest can take the load off all four.
    const [fl,fr,rl,rr]=this.contact;
    const height=Math.max(floor-.08,total*.25);
    const pitch=Math.atan2(fl+fr-rl-rr,2*wheelbase),bank=Math.atan2(fr+rr-fl-rl,3.36);
    this.climb-=9.81*dt;
    const next=p.y+this.climb*dt;
    if(next<=height||(!sand&&next<height+.17)){
      this.climb=limit((height-p.y)/dt,10);p.y=height;
    }else p.y=next;
    this.agl=Math.max(0,p.y-height);
    const loaded=this.agl<.12;
    this.pitch+=(loaded?pitch+limit((this.speed-last)/dt,9)*.0036-this.pitch:-.21)*ease(loaded?13:1.5,dt);
    this.bank+=(bank+this.yawRate*this.speed*.0065-this.bank)*ease(loaded?10:2,dt);
  }
  private align(dt:number){
    const m=this.model;
    m.group.position.copy(this.position);m.group.rotation.set(this.pitch,-this.heading,this.bank,"YXZ");
    m.steering.rotation.z=-this.steer*1.85;
    for(let i=0;i<4;i++){
      const w=m.wheels[i];
      w.rotation.order="YXZ";w.rotation.x-=this.speed*dt/m.wheelRadius;w.rotation.y=i<2?-this.steer*.47:0;
      w.position.y=this.wheelY[i]+limit(this.contact[i]-this.position.y+w.position.z*Math.sin(this.pitch)-w.position.x*Math.sin(this.bank),.15);
    }
    if(this.passenger){
      this.pose.speed=Math.abs(this.speed);this.pose.steer=this.steer*1.85;this.pose.turn=-this.yawRate;
      this.pose.look.yaw=-this.look;this.passenger.person.pose(this.pose,dt);
    }
  }
  camera(cam:PerspectiveCamera,dt:number){
    const p=this.position;
    this.camYaw=wrap(this.camYaw+wrap(this.heading-this.camYaw)*ease(6,dt));
    this.camHeight+=(p.y-this.camHeight)*ease(9,dt);
    const angle=(this.inside?this.heading:this.camYaw)+this.look,s=Math.sin(angle),c=Math.cos(angle);
    if(this.inside){
      this.eye.copy(this.model.eye).applyQuaternion(this.model.group.quaternion).add(p);
      this.target.set(s,Math.sin(this.pitch)*.87-.056,-c).add(this.eye);
    }else{
      const back=(this.buggy?6.2:8.1)+Math.abs(this.speed)*.048;
      this.eye.set(p.x-s*back,this.camHeight+(this.buggy?2.6:3.15)-this.pitch*back*.7,p.z+c*back);
      this.eye.y=Math.max(this.eye.y,this.ctx.height.heightAt(this.eye.x,this.eye.z)+1.3);
      this.target.set(p.x+s*3,p.y+1.12+this.pitch*2.5,p.z-c*3);
      for(let k=1;k<=10;k++){
        const t=k/10,x=this.target.x+(this.eye.x-this.target.x)*t,z=this.target.z+(this.eye.z-this.target.z)*t;
        if(this.blocked(x,z,this.target.y+(this.eye.y-this.target.y)*t-.55,.15)){
          this.eye.lerp(this.target,1-(k-1)*.1);break;
        }
      }
    }
    cam.position.copy(this.eye);cam.up.set(0,1,0);cam.lookAt(this.target);
    const near=this.inside?.035:.17,fov=this.inside?74:58;
    if(cam.near!==near||cam.fov!==fov){cam.near=near;cam.fov=fov;cam.updateProjectionMatrix();}
  }
  dispose(){this.release();this.tyreShade.dispose();this.tyreShade.geometry.dispose();this.tyreShade.material.dispose();this.model.dispose();this.trail.dispose();this.group.removeFromParent();}
}
