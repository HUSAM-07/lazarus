import {Group,Mesh,Vector3,type PerspectiveCamera} from "three";
import type {Input} from "../../engine/input";
import {Ground} from "../ground";
import type {EarthCtx} from "../types";
import type {Excursion} from "./excursion";
import {A380,dubaiJetTitles,makeDubaiJet} from "./jetModel";
import {landmarkMaterial} from "./landmarkKit";
import {AIRLINER_RUNWAY,AIRLINER_START} from "./airportRunways";

export {AIRLINER_RUNWAY,AIRLINER_START,AIRLINER_BOARDING} from "./airportRunways";

const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const approach=(v:number,t:number,k:number,dt:number)=>v+(t-v)*(1-Math.exp(-k*dt));
const pi2=Math.PI*2,wrap=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v));
const positive=(v:number)=>((v%pi2)+pi2)%pi2;
const turnForce=9.81*1.85;
const V_ROTATE=76,V_FLARE=68;
type XZ={x:number;z:number};
type Landing={direction:number;touchdown:number;gate:XZ;points:XZ[];next:number;phase:"join"|"final"|"rollout"};

/** Equal-radius tangent arcs join the runway's extended centreline from any initial bearing. */
function trafficPattern(from:XZ,h:number,to:XZ,final:number){
  const radius=840;
  const center=(p:XZ,a:number,sign:number)=>({x:p.x-sign*radius*Math.sin(a),z:p.z+sign*radius*Math.cos(a)});
  const options=[[-1,-1],[-1,1],[1,-1],[1,1]].flatMap(([first,last])=>{
    const a=center(from,h,first),b=center(to,final,last);
    const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz),offset=(first-last)*radius;
    if(length<=Math.abs(offset))return [];
    const straight=Math.atan2(dz,dx)+Math.asin(offset/length);
    const turnIn=positive(first*(straight-h)),turnOut=positive(last*(final-straight));
    return [{first,last,a,b,straight,turnIn,turnOut,distance:Math.sqrt(length*length-offset*offset)+radius*(turnIn+turnOut)}];
  });
  const r=options.sort((a,b)=>a.distance-b.distance)[0];
  const points:XZ[]=[{x:from.x,z:from.z}];
  if(!r)return [points[0],to];
  const arc=(c:XZ,start:number,total:number,sign:number)=>{
    const n=Math.max(1,Math.ceil(total*radius/91));
    for(let i=1;i<=n;i++){
      const h=start+sign*total*i/n;
      points.push({x:c.x+Math.sin(h)*radius*sign,z:c.z-Math.cos(h)*radius*sign});
    }
  };
  arc(r.a,h,r.turnIn,r.first);
  const p=points[points.length-1],q={x:r.b.x+Math.sin(r.straight)*radius*r.last,z:r.b.z-Math.cos(r.straight)*radius*r.last};
  const n=Math.max(1,Math.ceil(Math.hypot(p.x-q.x,p.z-q.z)/110));
  for(let i=1;i<=n;i++)points.push({x:p.x+(q.x-p.x)*i/n,z:p.z+(q.z-p.z)*i/n});
  arc(r.b,r.straight,r.turnOut,r.last);
  points.push({x:to.x+420*Math.cos(final),z:to.z+420*Math.sin(final)});
  return points;
}

/** Widebody flight at DXB, with a main-bogie pivot for rotation and flare. */
export class Airliner implements Excursion {
  readonly group=new Group();
  readonly position=new Vector3();
  readonly velocity=new Vector3();
  heading=Math.PI/2;
  agl=0;
  private readonly aircraft=new Group();
  private readonly material=landmarkMaterial();
  private readonly title=dubaiJetTitles();
  private readonly model;
  private readonly ground:Ground;
  private readonly hit=Ground.hit();
  private readonly eye=new Vector3();
  private readonly target=new Vector3();
  private readonly up=new Vector3(0,1,0);
  private readonly stepOut=new Vector3();
  private readonly exitAnchor=new Vector3(15,0,38);
  private readonly gear;
  private grounded=true;
  private speed=0;
  throttle=0;
  private lift=0;
  private pitch=0;
  private bank=0;
  private gearDown=true;
  private gearTravel=1;
  private braking=false;
  private departure=false;
  private landing?:Landing;
  private notice="";
  private active=false;
  private view=0;
  private fresh=true;

  constructor(ctx:EarthCtx){
    this.ground=new Ground(ctx.height,ctx.solids);
    this.model=makeDubaiJet(A380,ctx.quality==="low",true);
    const hull=this.model.body.mesh("A380 fuselage and wing",this.material);
    this.gear=this.model.gear.mesh("A380 retractable gear",this.material);
    this.aircraft.add(hull,this.gear,this.model.lights.mesh("A380 navigation lights",this.material));
    if(this.title){
      const titles=new Mesh(this.model.titles,this.title);
      titles.name="Emirates bilingual titles";
      this.aircraft.add(titles);
    }
    this.aircraft.position.x=A380.gear.main;
    this.group.name="Emirates A380";
    this.group.rotation.order="YZX";
    this.group.add(this.aircraft);
    this.reset();
  }

  private pose(dt:number){
    this.group.position.copy(this.position);
    this.group.rotation.set(this.bank,Math.PI/2-this.heading,this.pitch,"YZX");
    this.gearTravel=approach(this.gearTravel,this.gearDown?1:0,2.15,dt);
    this.gear.visible=this.gearTravel>.06;
    this.gear.position.y=(1-this.gearTravel)*(A380.axis-.55);
  }

  private groundAt(x:number,y:number,z:number){
    return this.ground.at(x,z,y,this.hit).y;
  }

  private home(){
    this.position.set(AIRLINER_START.x,AIRLINER_START.y,AIRLINER_START.z);
    this.velocity.set(0,0,0);this.heading=Math.PI/2;this.agl=this.speed=this.throttle=this.pitch=this.bank=this.lift=0;
    this.braking=this.departure=false;this.landing=undefined;this.gearDown=this.grounded=true;this.gearTravel=1;
    this.fresh=true;this.notice="12L • Hold W, then pull at 148 kt";this.view=0;
    this.pose(0);
  }

  prompt(p:Vector3){
    if(this.active||!this.grounded||this.speed>2)return "";
    this.exitPosition(this.stepOut);
    return p.distanceToSquared(this.stepOut)<18**2?"Board the Emirates A380":"";
  }

  board(quickStart:boolean){
    if(quickStart)this.home();
    this.active=true;this.fresh=true;
  }

  private exitPosition(out:Vector3){
    out.copy(this.exitAnchor).applyAxisAngle(this.up,Math.PI/2-this.heading).add(this.position);
    out.y=this.groundAt(out.x,out.y,out.z);
    return out;
  }

  private beginApproach(){
    const {position:p,heading}=this,runway=AIRLINER_RUNWAY;
    const direction=p.x>(runway.x0+runway.x1)*.5?-1:1;
    const threshold=direction===1?runway.x0:runway.x1;
    const touchdown=threshold+direction*510,gate={x:threshold-direction*1610,z:runway.z};
    const b=heading-Math.PI/2,a=direction===1?0:Math.PI;
    this.departure=false;
    const aligned=Math.abs(wrap(b-a))<.4&&Math.abs(p.z-runway.z)<180&&(touchdown-p.x)*direction>460;
    this.landing={direction,touchdown,gate,points:aligned?[]:trafficPattern(p,b,gate,a),next:0,phase:aligned?"final":"join"};
    this.notice="";
  }

  private joinTarget(l:Landing,look:number){
    const p=this.position,s=l.points;
    let i=l.next,best=Infinity,along=0;
    for(let j=l.next;j+1<s.length&&j<l.next+9;j++){
      const a=s[j],b=s[j+1],dx=b.x-a.x,dz=b.z-a.z;
      const u=clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);
      const dist=(p.x-a.x-u*dx)**2+(p.z-a.z-u*dz)**2;
      if(dist<best){best=dist;along=u;i=j;}
    }
    l.next=i;
    for(;i+1<s.length;i++){
      const a=s[i],b=s[i+1],seg=Math.hypot(b.x-a.x,b.z-a.z),remain=seg*(1-along);
      if(look<=remain){const f=along+look/seg;return {x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f};}
      look-=remain;along=0;
    }
    return s[s.length-1];
  }

  private landingControl(dt:number){
    const l=this.landing!,p=this.position;
    const along=(l.touchdown-p.x)*l.direction,localizer=p.z-AIRLINER_RUNWAY.z;
    if(l.phase==="join"&&Math.abs(p.x-l.gate.x)<290&&Math.abs(localizer)<180&&l.next>l.points.length-9)l.phase="final";
    if(l.phase==="rollout"){
      this.throttle=0;this.braking=true;
      const wanted=l.direction===1?Math.PI*.5:Math.PI*1.5;
      this.heading+=clamp(wrap(wanted-this.heading),-.25,.25)*dt;
      return {pitch:0,bank:0,vertical:null};
    }
    if(l.phase==="final"&&along<160&&(Math.abs(localizer)>26||this.agl>33)){
      this.beginApproach();
      if(this.landing!.phase==="final")this.landing!.phase="join";
      this.notice="Missed approach • Rejoining the pattern";
      return {pitch:.14,bank:0,vertical:6};
    }
    const final=l.phase==="final",aim=final?
      {x:p.x+l.direction*Math.max(120,Math.min(570,along*.67)),z:AIRLINER_RUNWAY.z}:this.joinTarget(l,Math.max(275,this.speed*3));
    const course=Math.atan2(aim.z-p.z,aim.x-p.x)+Math.PI/2;
    const err=wrap(course-this.heading),radius=Math.max(final?205:290,this.speed*3);
    const bank=clamp(Math.atan(2*Math.sin(err)*this.speed*this.speed/(radius*turnForce)),final?-.28:-.71,final?.28:.71);
    const flare=final&&this.agl<9,flareBlend=flare?clamp(1-this.agl/9,0,1):0;
    const wantSpeed=final?clamp(68+along*.008,68,89):103;
    const targetThrottle=(wantSpeed-48)/215+.10+clamp((wantSpeed-this.speed)*.028,-.42,.65);
    this.throttle=approach(this.throttle,clamp(targetThrottle,.035,.87),2,dt);
    this.gearDown=final&&along<3400;
    const targetHeight=final?AIRLINER_RUNWAY.y+Math.max(0,along)*.049:AIRLINER_RUNWAY.y+126;
    const vertical=final?(-.049*this.speed)*(1-flareBlend)+clamp((targetHeight-p.y)*.52,-7,7)* (1-.92*flareBlend)-flareBlend*.55:clamp((targetHeight-p.y)*.23,-7,9);
    return {pitch:.051+vertical/Math.max(75,this.speed)+flareBlend*.092,bank,vertical};
  }

  private onRunway(x=this.position.x,z=this.position.z){
    const r=AIRLINER_RUNWAY;
    return x>=r.x0+8&&x<=r.x1-8&&Math.abs(z-r.z)<r.half-2;
  }

  private move(dt:number,input:Input){
    const steer=clamp(Number(input.down("ArrowRight","KeyD"))-Number(input.down("ArrowLeft","KeyA"))+input.pad.x,-1,1);
    const elevator=clamp(Number(input.down("ArrowDown","Space"))-Number(input.down("ArrowUp","KeyC"))+input.pad.y,-1,1);
    const rudder=Number(input.down("KeyE"))-Number(input.down("KeyQ"));
    const thrust=Number(input.down("KeyW"))-Number(input.down("KeyS"));
    const wasGround=this.grounded;
    let pitch=.056+elevator*.21,bank=steer*.67,vertical:number|null=null;
    this.braking=input.down("KeyB");
    if(this.landing){
      ({pitch,bank,vertical}=this.landingControl(dt));
    }else if(this.departure){
      this.throttle=this.grounded?1:.81;
      pitch=this.speed>V_ROTATE?.15:0;bank=steer*.42;
      this.gearDown=this.agl<44;
      if(this.agl>120){this.departure=false;this.throttle=.61;this.notice="Climb complete • L for approach assist";}
    }else this.throttle=clamp(this.throttle+thrust*dt*.72,0,1);

    const p=this.position;
    const ground=this.groundAt(p.x,p.y,p.z),rolling=this.grounded;
    if(rolling){
      bank=0;
      pitch=this.speed>V_ROTATE*.9?Math.max(0,pitch):0;
      const turnRate=.29*clamp(this.speed/6,0,1)/(1+this.speed*.052);
      this.heading+=dt*turnRate*clamp(steer+rudder,-1,1);
      const traction=this.braking?6.6:.17;
      this.speed=Math.max(0,this.speed+dt*(this.throttle*4.17-traction-.000102*this.speed*this.speed));
      this.lift=0;
      p.y=ground;
      if(this.speed>=V_ROTATE&&this.pitch>.089){
        this.grounded=false;this.notice="Airborne • K gear  ·  L approach";
      }
    }else{
      this.heading+=dt*(Math.tan(this.bank)*turnForce/Math.max(58,this.speed)+rudder*.026);
      const drag=.000095*this.speed*this.speed+(this.gearDown?.43:0)+.26;
      this.speed=clamp(this.speed+dt*(this.throttle*4.15-drag-this.lift*.066-(this.braking?.96:0)),36,235);
      const stall=Math.max(0,V_FLARE-this.speed)*.69;
      const wanted=vertical??this.speed*Math.sin(this.pitch-.055)*(stall>.5?.35:1);
      this.lift=approach(this.lift,clamp(wanted-stall,-32,33),1.65,dt);
    }
    this.heading=positive(this.heading);
    this.pitch=approach(this.pitch,pitch,wasGround?3.4:2.35,dt);
    this.bank=approach(this.bank,bank,2.5,dt);
    this.velocity.set(Math.sin(this.heading)*this.speed,this.lift,-Math.cos(this.heading)*this.speed);
    p.addScaledVector(this.velocity,dt);
    const surface=this.groundAt(p.x,p.y,p.z);
    if(!this.grounded&&p.y<=surface+.028&&this.lift<0){
      const onRunway=this.onRunway();
      const safe=this.gearTravel>.78&&this.hit.kind!=="water"&&Math.abs(this.bank)<.28&&Math.abs(this.pitch)<.27&&this.lift>-8.25&&(onRunway||this.speed<47);
      if(!safe){
        const reason=!this.gearDown?"Gear-up landing":this.hit.kind==="water"?"Water contact":onRunway?"Hard landing":"Off runway";
        this.home();
        this.notice=reason+" • Reset to 12L";
        return;
      }
      this.grounded=true;this.departure=false;this.lift=this.velocity.y=0;
      if(this.landing){this.landing.phase="rollout";this.throttle=0;}
      this.notice="Touchdown • Hold B to brake";
    }
    if(this.grounded){
      p.y=surface;
      if(!this.onRunway()&&this.speed>46){
        this.throttle=0;this.departure=false;this.notice="Runway edge • Hold B to stop";
      }
      if(this.landing?.phase==="rollout"&&this.speed<1){
        this.landing=undefined;this.notice="Landed • G to step out or R to reset";
      }
    }
    this.agl=Math.max(0,p.y-surface);
    this.pose(dt);
  }

  tick(dt:number,input:Input){
    if(!this.active||dt<=0)return;
    input.usePad();
    if(input.justPressed("KeyR"))this.home();
    if(input.justPressed("KeyV")){this.view=(this.view+1)%3;this.fresh=true;}
    if(input.justPressed("KeyG")){
      if(this.grounded&&this.speed<1.5){
        this.active=false;this.throttle=0;
        return this.exitPosition(this.stepOut);
      }
      this.notice="Bring the aircraft to a stop before exiting";
    }
    if(input.justPressed("KeyK")&&!this.grounded){
      this.landing=undefined;this.departure=false;this.gearDown=!this.gearDown;
    }
    if(input.justPressed("KeyL")){
      if(!this.grounded){if(this.landing){this.landing=undefined;this.notice="Manual control";}else this.beginApproach();}
      else this.notice="Approach assist is available after takeoff";
    }
    if(input.justPressed("KeyT")&&this.grounded&&this.onRunway()){
      this.departure=!this.departure;this.throttle=this.departure?1:0;
      this.notice=this.departure?"Takeoff assist • Hold the centreline":"Takeoff assist off";
    }
    if(input.down("KeyS")&&this.departure){this.departure=false;this.throttle=0;}
    const step=Math.min(.15,dt);
    const substeps=Math.ceil(step*90);
    for(let i=0;i<substeps;i++)this.move(step/substeps,input);
    return undefined;
  }

  camera(camera:PerspectiveCamera,dt:number){
    const p=this.position,angle=Math.PI/2-this.heading;
    if(this.view===2){
      this.eye.set(A380.gear.main-2,A380.axis+4.15,0);
      this.target.set(A380.gear.main+145,A380.axis+2.7,0);
      this.group.localToWorld(this.eye);this.group.localToWorld(this.target);
    }else{
      const chase=this.view===0;
      this.eye.set(chase?-102:50,chase?32:20,chase?48:-114).applyAxisAngle(this.up,angle).add(p);
      this.eye.y=Math.max(this.eye.y,this.groundAt(this.eye.x,this.eye.y,this.eye.z)+5);
      this.target.set(chase?17:7,chase?7:8,0).applyAxisAngle(this.up,angle).add(p);
    }
    camera.position.lerp(this.eye,this.fresh||this.view===2?1:1-Math.exp(-4.8*dt));
    camera.up.copy(this.up);camera.lookAt(this.target);this.fresh=false;
    if(camera.near!==.55){camera.near=.55;camera.updateProjectionMatrix();}
  }

  get status(){
    const ias=Math.round(this.speed*1.94384),height=Math.round(this.agl*3.28084);
    const l=this.landing;
    const mode=l?l.phase==="join"?"APPROACH  ·  JOINING":l.phase==="final"?"FINAL  ·  "+(l.direction===1?"12L":"30R"):"ROLLOUT":
      this.departure?"TAKEOFF ASSIST":this.grounded?"DXB  ·  RWY 12L / 30R":this.speed<V_FLARE?"LOW SPEED":"MANUAL FLIGHT";
    const hdg=(Math.round(positive(this.heading+.5236)*180/Math.PI)%360||360).toString().padStart(3,"0");
    const controls=this.grounded?"W/S throttle  ·  ↓ rotate  ·  ←/→ steer  ·  T takeoff assist  ·  B brake  ·  G exit":
      "↑/↓ pitch  ·  ←/→ bank  ·  W/S throttle  ·  K gear  ·  L approach assist";
    return `EMIRATES A380  ·  ${mode}\n${ias} kt   ${height.toLocaleString("en")} ft AGL   HDG ${hdg}°   THR ${Math.round(this.throttle*100)}%   GEAR ${this.gearDown?"DOWN":"UP"}\n${controls}  ·  V ${this.view===0?"chase":this.view===1?"wing":"nose"} camera  ·  R reset${this.notice?"\n"+this.notice:""}`;
  }

  reset(){
    this.active=false;this.home();
  }

  dispose(){
    this.group.removeFromParent();
    for(const child of this.aircraft.children)if(child instanceof Mesh)child.geometry.dispose();
    if(!this.title)this.model.titles.dispose();
    this.title?.map?.dispose();this.title?.dispose();this.material.dispose();
    this.aircraft.clear();this.group.clear();
  }
}
