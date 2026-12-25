import { Euler, Quaternion, Vector3 } from "three";
import { atmosphere } from "../flight/air";
import { Ground } from "../ground";
import { EARTH } from "../layout";
import type { GroundKind, SolidBox, Solids } from "../types";
import { HELICOPTER_DIMENSIONS as DIM, NOMINAL_OMEGA, rotorClearOfHangar } from "./site";

export interface HelicopterInput {
  down(code: string): boolean;
  justPressed(code: string): boolean;
  readonly stick: { x: number; y: number };
  readonly freeLook: boolean;
}
// Game tuning for the commuter transport. Mass includes its regular passenger and fuel load.
const MASS = 4280, SHAFT_WATTS = 1160000;
const HOVER_BRAKING = 4.4;
// The governor leaves some power in reserve for a bank or a climb.
const TRIM_SPEED = 74;
const clamp = (x:number,lo:number,hi:number) => Math.max(lo,Math.min(hi,x));
const smooth = (rate:number,dt:number) => 1-Math.exp(-rate*dt);
const tau = 2*Math.PI;

/** Pose is at the wheel plane. Heading is clockwise from north; positive bank is right wing down. */
export class HelicopterFlight {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly quaternion = new Quaternion();
  rotor = 0;
  rotorAngle = 0;
  collective = 0;
  engineOn = false;
  grounded = true;
  assist = true;
  cruiseTrim = false;
  agl = 0;
  damage = 0;
  heading = 0;
  pitch = 0;
  bank = 0;
  surface: GroundKind = "ground";
  notice = "";
  private pitchRate = 0;
  private bankRate = 0;
  private yawRate = 0;
  private dollySpeed = 0;
  private holdingAltitude = 0;
  private pilotLift = false;
  private floor = Ground.hit();
  private tyre = Ground.hit();
  private wheel = new Vector3();
  private wheelFloors = new Float64Array(3);
  private nearRoof = false;
  supportedWheels = 3;
  private gradePitch = 0;
  private gradeBank = 0;
  /** The lift disk needs time to pitch back before it can arrest the translation. */
  get stoppingDistance() {
    const speed = Math.hypot(this.velocity.x,this.velocity.z);
    const braking=HOVER_BRAKING+.040*speed; // Conservative mean drag over the flare.
    return speed*1.15 + speed*speed/(2*braking);
  }
  private air = {density:1.225, temperature:288.15, sound:340};
  private direction = new Vector3();
  private hub = new Vector3();
  private tailHub = new Vector3();
  private tailAxis = new Vector3();
  private orient = new Euler(0,0,0,"YXZ");
  private boxes: SolidBox[] = [];
  private count = 0;
  private powerThrust = 0;

  constructor(private ground:Ground,private solids:Solids) {}

  get safeExit() { return this.grounded && this.supportedWheels === 3 && !this.engineOn && this.rotor<.065 && this.velocity.lengthSq()<.14; }

  place(position:Vector3,heading:number) {
    this.position.copy(position);
    this.velocity.set(0,0,0);
    this.heading=heading; this.pitch=this.bank=this.pitchRate=this.bankRate=this.yawRate=0;
    this.rotor=this.rotorAngle=this.collective=this.damage=this.dollySpeed=this.agl=0;
    this.engineOn=this.pilotLift=this.cruiseTrim=false; this.grounded=this.assist=true; this.notice="";
    const floor=this.ground.at(position.x,position.z,position.y-.7,this.floor);
    this.position.y=this.holdingAltitude=floor.y; this.surface=floor.kind;
    this.supportedWheels=3; this.gradePitch=this.gradeBank=0;
    this.attitude();
    const support=this.support();
    this.position.y=this.holdingAltitude=support.y; this.surface=support.kind;
  }

  private attitude() { this.quaternion.setFromEuler(this.orient.set(this.pitch,-this.heading,-this.bank)); }

  /** Horizontal squared distance from the point to a rotated building footprint. */
  private boxDistance(x:number,z:number,b:SolidBox) {
    const dx=x-b.x, dz=z-b.z, c=Math.cos(b.angle), s=Math.sin(b.angle);
    const ex=Math.max(0,Math.abs(dx*c-dz*s)-b.hx), ez=Math.max(0,Math.abs(dx*s+dz*c)-b.hz);
    return ex*ex+ez*ez;
  }

  private discClear() {
    const p=this.position;
    if (!rotorClearOfHangar(p)) return false;
    const hub=this.hub.set(0,DIM.hubHeight,DIM.mainHubZ).applyQuaternion(this.quaternion).add(p);
    const tail=this.tailHub.set(DIM.tailHubX,DIM.tailHubY,DIM.tailHubZ).applyQuaternion(this.quaternion).add(p);
    const axis=this.tailAxis.set(Math.cos(DIM.tailRotorTilt),Math.sin(DIM.tailRotorTilt),0).applyQuaternion(this.quaternion);
    const r=DIM.radius,tr=DIM.tailRotorRadius;
    const edge=r*Math.sqrt(1-(Math.cos(this.pitch)*Math.cos(this.bank))**2)+.16;
    for (let i=0;i<this.count;i++) {
      const b=this.boxes[i];
      if (b.y1>hub.y-edge && b.y0<hub.y+edge && this.boxDistance(hub.x,hub.z,b)<r*r) return false;
      const dy=Math.max(b.y0-tail.y,tail.y-b.y1,0);
      if (dy>=tr || this.boxDistance(tail.x,tail.z,b)+dy*dy>=tr*tr) continue;
      // The tail disk is nearly vertical. A parallel wall beside the disk must not trip its interlock.
      const c=Math.cos(b.angle),s=Math.sin(b.angle),halfY=(b.y1-b.y0)*.5;
      const thickness=.08+b.hx*Math.abs(axis.x*c-axis.z*s)+b.hz*Math.abs(axis.x*s+axis.z*c)+halfY*Math.abs(axis.y);
      const separation=(b.x-tail.x)*axis.x+((b.y0+halfY)-tail.y)*axis.y+(b.z-tail.z)*axis.z;
      if (Math.abs(separation)<thickness) return false;
    }
    if (this.agl < 8) {
      const floor = this.ground.height;
      if (Math.max(floor.heightAt(hub.x-r,hub.z),floor.heightAt(hub.x+r,hub.z),floor.heightAt(hub.x,hub.z-r),floor.heightAt(hub.x,hub.z+r)) > hub.y-edge ||
          floor.heightAt(tail.x,tail.z)>tail.y-tr) return false;
    }
    return true;
  }

  private support() {
    const p=this.position,g=this.ground.at(p.x,p.z,p.y-.9,this.floor);
    this.supportedWheels = 0;
    if (p.y>g.y+4 && !this.nearRoof) return g;
    // Sample the actual gear, not the cabin centre. A tail wheel hanging over a roof edge is unsupported.
    this.tyreHeight(0,-DIM.wheelTrack,DIM.mainWheelZ);
    this.tyreHeight(1,DIM.wheelTrack,DIM.mainWheelZ);
    this.tyreHeight(2,0,DIM.tailWheelZ);
    const floors=this.wheelFloors, best=Math.max(floors[0],floors[1],floors[2]);
    for(let i=0;i<3;i++) if (best-floors[i]<.30 && p.y-floors[i]<.35) this.supportedWheels++;
    // Each tyre has a little suspension travel. Let the hull settle parallel to a gentle grade.
    const cross=Math.atan2(floors[0]-floors[1],2*DIM.wheelTrack);
    const along=Math.atan2(.5*(floors[0]+floors[1])-floors[2],DIM.tailWheelZ-DIM.mainWheelZ);
    if (Math.abs(cross)<.26 && Math.abs(along)<.26) {
      this.gradeBank=clamp(this.bank+cross,-.20,.20);
      this.gradePitch=clamp(this.pitch+along,-.20,.20);
    } else { this.gradeBank=this.bank; this.gradePitch=this.pitch; }
    g.y=best;
    return g;
  }

  private tyreHeight(index:number, side:number, z:number) {
    const p=this.position;
    const offset=this.wheel.set(side,0,z).applyQuaternion(this.quaternion);
    const tyre=this.ground.at(p.x+offset.x,p.z+offset.z,p.y+offset.y-.9,this.tyre);
    this.wheelFloors[index]=tyre.y-offset.y;
    if (!index || this.wheelFloors[index]>=Math.max(this.wheelFloors[0],this.wheelFloors[index-1])) {
      this.floor.kind=tyre.kind;
      this.floor.normal.copy(tyre.normal);
    }
  }

  /** Three overlapping circles span the cabin, nose, and tail boom. The roof of a building can carry the wheels. */
  private hullClear() {
    const p=this.position, ex=Math.sin(this.heading), ez=-Math.cos(this.heading);
    for(let i=0;i<this.count;i++) {
      const b=this.boxes[i];
      if (b.y1 < p.y+.27 || b.y0 > p.y+3.25) continue;
      if (this.boxDistance(p.x,p.z,b)<DIM.halfWidth**2 ||
          this.boxDistance(p.x+ex*(DIM.nose-1),p.z+ez*(DIM.nose-1),b)<1 ||
          this.boxDistance(p.x-ex*(DIM.tail-1),p.z-ez*(DIM.tail-1),b)<1) return false;
    }
    return true;
  }

  update(dt:number,input:HelicopterInput|null) {
    if (!(dt>0)) return;
    const p=this.position;
    this.count=this.solids.query(p.x,p.z,Math.max(DIM.tail,DIM.radius)+1.5+this.velocity.length()*Math.min(dt,.15),this.boxes);
    this.nearRoof=false;
    for(let i=0;i<this.count;i++) if (Math.abs(p.y-this.boxes[i].y1)<5) { this.nearRoof=true; break; }
    if (input?.justPressed("KeyR")) {
      if (!this.grounded || this.supportedWheels!==3 || this.velocity.lengthSq()>.22) this.notice="Stop with all three wheels on firm ground";
      else if (this.engineOn) { this.engineOn=false; this.collective=0; this.pilotLift=false; this.notice="Engine off · wait for the rotor brake"; }
      else if (this.damage>=1 || this.surface==="water") this.notice="Aircraft disabled";
      else if (!this.discClear()) this.notice="Rotor clearance · tow outside with the arrow keys";
      else { this.engineOn=true; this.holdingAltitude=p.y; this.notice="Engine starting · hold Space at flight RPM"; }
    }
    if (input?.justPressed("KeyH")) {
      this.assist=!this.assist; this.cruiseTrim=false; this.holdingAltitude=p.y;
      this.notice=this.assist?"Hover assist on":"Manual collective";
    }
    if (input?.justPressed("KeyT") && this.assist && this.engineOn && !this.grounded) {
      this.cruiseTrim=!this.cruiseTrim;
      this.notice=this.cruiseTrim?"Forward cruise · steer with A/D or pedals":"Cruise released · braking to hover";
    }
    if (this.cruiseTrim && (input?.down("KeyS") || !this.engineOn || this.grounded)) this.cruiseTrim=false;
    const key=(code:string)=>input?.down(code)?1:0;
    const lift=key("Space")-key("KeyC"), yaw=key("KeyE")-key("KeyQ");
    const pitch=clamp(key("KeyS")-key("KeyW")-(input&&!input.freeLook?input.stick.y:0),-1,1);
    const bank=clamp(key("KeyD")-key("KeyA")+(input&&!input.freeLook?input.stick.x:0),-1,1);
    const tow=key("ArrowUp")-key("ArrowDown"), steer=key("ArrowRight")-key("ArrowLeft");
    const elapsed=Math.min(.15,dt), steps=Math.ceil(elapsed*90), h=elapsed/steps;
    const rho=atmosphere(p.y,this.air).density;
    // Momentum theory, T^(3/2)/sqrt(2 rho A) = useful rotor power. The turbine derates in thinner air.
    const power=SHAFT_WATTS*.72*Math.min(1,Math.pow(rho/1.1,.7))*(1-.42*this.damage);
    this.powerThrust=Math.cbrt(power*power*2*rho*Math.PI*DIM.radius**2);
    for(let i=0;i<steps;i++) {
      if (!this.engineOn && this.grounded && this.rotor<.06) {
        this.tow(h,tow,steer);
        if (this.rotor<.001) this.rotor=0;
      } else this.fly(h,lift,pitch,bank,yaw);
      // The governed turbine takes several seconds to bring the heavy rotor up to flight speed.
      const target=this.engineOn ? 1-.027*this.collective**3 : 0;
      this.rotor+=(target-this.rotor)*smooth(this.engineOn?.34:.45,h);
      this.rotorAngle=(this.rotorAngle+this.rotor*NOMINAL_OMEGA*h)%tau;
    }
  }

  private tow(h:number,input:number,steer:number) {
    const p=this.position,oldX=p.x,oldZ=p.z,oldY=p.y,oldHeading=this.heading;
    this.dollySpeed+=(input*2.6-this.dollySpeed)*smooth(input?1.9:3.5,h);
    this.heading+=steer*this.dollySpeed*.19*h;
    this.velocity.set(Math.sin(this.heading)*this.dollySpeed,0,-Math.cos(this.heading)*this.dollySpeed);
    p.addScaledVector(this.velocity,h);
    const g=this.support();
    if (g.kind==="water" || g.normal.y<.94 || Math.abs(g.y-oldY)>.32 || !this.hullClear()) {
      p.set(oldX,oldY,oldZ);this.heading=oldHeading;this.dollySpeed=0;this.velocity.set(0,0,0);
      this.support();
    } else {
      p.y=g.y; this.surface=g.kind;
      this.pitch+=(this.gradePitch-this.pitch)*smooth(8,h);
      this.bank+=(this.gradeBank-this.bank)*smooth(8,h);
    }
    this.holdingAltitude=p.y;this.agl=0;this.attitude();
  }

  private fly(h:number,lift:number,pitch:number,bank:number,yaw:number) {
    const p=this.position,v=this.velocity,oldX=p.x,oldZ=p.z;
    const sn=Math.sin(this.heading),cs=Math.cos(this.heading);
    const forward=v.x*sn-v.z*cs, lateral=v.x*cs+v.z*sn;
    const speed=Math.hypot(v.x,v.z);
    const translational=1+.072*Math.min(1,speed/16);
    const groundEffect=1+.08*Math.exp(-Math.max(0,this.agl)/3.4);
    const available=this.powerThrust*this.rotor**2*translational*groundEffect;
    if (lift>0 && this.engineOn && this.rotor>.79) this.pilotLift=true;
    if (this.grounded && lift<0) this.pilotLift=false;
    let target=0;
    // A few centimetres of suspension rebound after landing must not re-arm altitude hold.
    if (this.engineOn && (this.pilotLift || (!this.grounded && this.agl>.35))) {
      if (this.assist) {
        if (lift) this.holdingAltitude=p.y;
        const descent=Math.min(5.8+Math.min(3,speed*.07),.66+Math.sqrt(1.25*this.agl));
        const ascent=5+3*Math.min(1,this.agl/45);
        const climb=lift ? lift*(lift>0?ascent:descent) : clamp((this.holdingAltitude-p.y)*.75,-2.1,2.1);
        const demand=MASS*(EARTH.g+clamp((climb-v.y)*1.8,-4,5));
        target=clamp(demand/(Math.max(.7,Math.cos(this.pitch)*Math.cos(this.bank))*Math.max(available,1)),0,1);
      } else target=clamp(this.collective+lift*.24*h,0,1);
    }
    if (!this.assist && this.engineOn) this.collective=target;
    else this.collective+=(target-this.collective)*smooth(3.8,h);
    const level=this.assist?1:0, authority=clamp((this.rotor-.28)/.66,0,1);
    const slow=this.grounded?0:1;
    // Trim commands disc angle, never velocity. Drag feed-forward maintains speed through turns
    // and the speed-error term accelerates from hover or eases off when a bank is rolled out.
    const dragRate=.025+this.air.density/1.225*.00069*speed;
    // Limit the neutral braking angle before mixing the pilot's cyclic: a partial forward
    // mouse input must not continue asking for full aft pitch at cruise speed.
    const hoverPitch=level*clamp(.040*forward,-.59,.49);
    const hoverBank=level*clamp(-.045*lateral,-.51,.51);
    let pitchTarget=clamp(.57*pitch+(1-Math.abs(pitch))*hoverPitch,-.59,.49);
    if (this.cruiseTrim) {
      const speedTarget=TRIM_SPEED-pitch*10;
      const accel=forward*dragRate+(speedTarget-forward)*.24;
      pitchTarget=clamp(-Math.atan2(accel,EARTH.g),-.62,.44);
    }
    const wantPitch=this.grounded ? this.gradePitch : pitchTarget;
    const wantBank=this.grounded ? this.gradeBank : clamp(.47*bank+(1-Math.abs(bank))*hoverBank,-.51,.51);
    this.pitchRate+=((wantPitch-this.pitch)*8.5-this.pitchRate*4.5)*h*authority;
    this.bankRate+=((wantBank-this.bank)*9.7-this.bankRate*4.8)*h*authority;
    this.pitch+=this.pitchRate*h;this.bank+=this.bankRate*h;
    let pedalRate=1.13, bankTurn=Math.sin(this.bank)*Math.min(speed/18,1)*.26;
    if (this.cruiseTrim) {
      const turnSpeed=Math.max(14,forward);
      // Follow the curved flight path as the bank supplies the centripetal force. Pedals can
      // still point the nose off course, with finer travel per keypress as speed builds.
      bankTurn=(EARTH.g*Math.tan(this.bank)+.48*lateral)/turnSpeed;
      pedalRate=1.13/(1+Math.max(0,forward)*.030);
    }
    this.yawRate+=(yaw*pedalRate+slow*bankTurn-this.yawRate)*smooth(2.6,h)*authority;
    this.heading+=this.yawRate*h;this.attitude();
    this.direction.set(0,1,0).applyQuaternion(this.quaternion);
    const thrust=available*this.collective/MASS;
    v.addScaledVector(this.direction,thrust*h);
    v.y-=EARTH.g*h;
    // Wider broadside than nose-on. Parasite drag rises with dynamic pressure and falls in thinner air.
    const rho=this.air.density/1.225, drag=dragRate*h;
    const crosswind=lateral*(.042+rho*.0004*Math.abs(lateral))*h;
    v.x-=v.x*drag+cs*crosswind; v.z-=v.z*drag+sn*crosswind;
    v.y-=v.y*(.053+.003*Math.abs(v.y))*h;
    p.addScaledVector(v,h);
    let g=this.support();
    if (!this.hullClear()) {
      p.x=oldX;p.z=oldZ;this.damage=Math.min(1,this.damage+Math.max(0,speed-1.8)*.065);
      v.x=v.z=0;
      g=this.support();
      if (this.damage>=1 && this.engineOn) {
        this.engineOn=this.pilotLift=false;this.collective=0;this.notice="Airframe damaged · engine stopped";
      }
    }
    this.surface=g.kind;
    if (this.engineOn && this.rotor>.3 && !this.discClear()) {
      this.engineOn=this.pilotLift=false;this.damage=1;this.collective=0;this.notice="Rotor strike · engine stopped";
    }
    if (p.y<=g.y+.012 && v.y<=0) {
      const touchdown=!this.grounded;
      if (touchdown) {
        // The landing closes the previous takeoff request. Residual rotor lift must not pop us
        // back into hover when the pilot releases descent immediately after wheel contact.
        if (lift<=0) { this.pilotLift=false; this.holdingAltitude=g.y; }
        const hardSink=Math.max(0,-v.y-2.6);
        const sideLoad=Math.max(0,Math.abs(lateral)-4);
        const overrun=Math.max(0,speed-22);
        this.damage=Math.min(1,this.damage+hardSink*.14+sideLoad*.062+overrun*.024);
      }
      p.y=g.y; v.y=0;
      const friction=Math.exp(-3.3*h);
      v.x*=friction; v.z*=friction;
      this.grounded=true;
      if (g.kind==="water" || g.normal.y<.81 || this.damage>=1) {
        if (touchdown || this.engineOn) this.notice=g.kind==="water"?"Water landing · aircraft disabled":"Hard landing · aircraft disabled";
        this.engineOn=this.pilotLift=false;this.damage=1;this.collective=0;
      }
    } else if (p.y>g.y+.025) this.grounded=false;
    this.agl=Math.max(0,p.y-g.y);
  }
}
