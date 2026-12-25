import { Euler, Quaternion, Vector3 } from "three";
import { atmosphere } from "../flight/air";
import { Ground } from "../ground";
import { EARTH } from "../layout";
import type { GroundKind, SolidBox, Solids } from "../types";
import { HELICOPTER_DIMENSIONS as DIM, rotorClearOfHangar } from "./site";

export interface HelicopterInput {
  down(code: string): boolean;
  justPressed(code: string): boolean;
  readonly stick: { x: number; y: number };
  readonly freeLook: boolean;
}
const MASS = 2240, SHAFT_WATTS = 495000, NOMINAL_OMEGA = 38.2;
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
  private air = {density:1.225, temperature:288.15, sound:340};
  private direction = new Vector3();
  private orient = new Euler(0,0,0,"YXZ");
  private boxes: SolidBox[] = [];
  private count = 0;
  private powerThrust = 0;

  constructor(private ground:Ground,private solids:Solids) {}

  get safeExit() { return this.grounded && !this.engineOn && this.rotor<.065 && this.velocity.lengthSq()<.14; }

  place(position:Vector3,heading:number) {
    this.position.copy(position);
    this.velocity.set(0,0,0);
    this.heading=heading; this.pitch=this.bank=this.pitchRate=this.bankRate=this.yawRate=0;
    this.rotor=this.rotorAngle=this.collective=this.damage=this.dollySpeed=this.agl=0;
    this.engineOn=this.pilotLift=false; this.grounded=this.assist=true; this.notice="";
    const floor=this.ground.at(position.x,position.z,position.y-.7,this.floor);
    this.position.y=this.holdingAltitude=floor.y; this.surface=floor.kind;
    this.attitude();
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
    const r=DIM.radius, y=p.y+DIM.hubHeight, edge=r*Math.sin(Math.max(Math.abs(this.pitch),Math.abs(this.bank)))+.25;
    for (let i=0;i<this.count;i++) {
      const b=this.boxes[i];
      if (b.y1>y-edge && b.y0<y+edge && this.boxDistance(p.x,p.z,b)<r*r) return false;
    }
    if (this.agl < 8) {
      // The edge can reach a steep bank while all three tyres are still over open ground.
      const floor = this.ground.height;
      if (Math.max(floor.heightAt(p.x-r,p.z),floor.heightAt(p.x+r,p.z),floor.heightAt(p.x,p.z-r),floor.heightAt(p.x,p.z+r)) > y-edge) return false;
    }
    return true;
  }

  private support() {
    const p=this.position,g=this.ground.at(p.x,p.z,p.y-.9,this.floor);
    if (p.y > g.y+3.5) return g;
    const ex=Math.sin(this.heading), ez=-Math.cos(this.heading);
    this.tyreHeight(ex,ez,2.1,0);
    this.tyreHeight(ex,ez,-1.1,-DIM.wheelTrack);
    this.tyreHeight(ex,ez,-1.1,DIM.wheelTrack);
    return g;
  }

  private tyreHeight(ex:number,ez:number,fore:number,side:number) {
    const p=this.position, g=this.floor;
    const tyre=this.ground.at(p.x+ex*fore-ez*side,p.z+ez*fore+ex*side,p.y-.9,this.tyre);
    if (tyre.y>g.y) { g.y=tyre.y; g.normal.copy(tyre.normal); g.kind=tyre.kind; }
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
    this.count=this.solids.query(p.x,p.z,11+this.velocity.length()*Math.min(dt,.15),this.boxes);
    if (input?.justPressed("KeyR")) {
      if (!this.grounded || this.velocity.lengthSq()>.22) this.notice="Come to a full stop on firm ground";
      else if (this.engineOn) { this.engineOn=false; this.collective=0; this.pilotLift=false; this.notice="Engine off · wait for the rotor brake"; }
      else if (this.damage>=1 || this.surface==="water") this.notice="Aircraft disabled";
      else if (!this.discClear()) this.notice="Rotor clearance · tow outside with the arrow keys";
      else { this.engineOn=true; this.holdingAltitude=p.y; this.notice="Engine starting · hold Space at flight RPM"; }
    }
    if (input?.justPressed("KeyH")) {
      this.assist=!this.assist; this.holdingAltitude=p.y;
      this.notice=this.assist?"Hover assist on":"Manual collective";
    }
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
    } else { p.y=g.y; this.surface=g.kind; }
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
    if (this.engineOn && (!this.grounded || this.pilotLift)) {
      if (this.assist) {
        if (lift) this.holdingAltitude=p.y;
        const descent=Math.min(3,.65+.65*this.agl);
        const climb=lift ? lift*(lift>0?5:descent) : clamp((this.holdingAltitude-p.y)*.75,-2.1,2.1);
        const demand=MASS*(EARTH.g+clamp((climb-v.y)*1.8,-4,5));
        target=clamp(demand/(Math.max(.7,Math.cos(this.pitch)*Math.cos(this.bank))*Math.max(available,1)),0,1);
      } else target=clamp(this.collective+lift*.24*h,0,1);
    }
    if (!this.assist && this.engineOn) this.collective=target;
    else this.collective+=(target-this.collective)*smooth(3.8,h);
    const level=this.assist?1:0, authority=clamp((this.rotor-.28)/.66,0,1);
    const slow=this.grounded?0:1;
    const wantPitch=slow*clamp(.44*pitch+level*(1-Math.abs(pitch))*.034*forward,-.48,.48);
    const wantBank=slow*clamp(.46*bank-level*(1-Math.abs(bank))*.038*lateral,-.5,.5);
    this.pitchRate+=((wantPitch-this.pitch)*8.5-this.pitchRate*4.5)*h*authority;
    this.bankRate+=((wantBank-this.bank)*9.7-this.bankRate*4.8)*h*authority;
    this.pitch+=this.pitchRate*h;this.bank+=this.bankRate*h;
    this.yawRate+=(yaw*1.13+slow*Math.sin(this.bank)*Math.min(speed/18,1)*.26-this.yawRate)*smooth(2.6,h)*authority;
    this.heading+=this.yawRate*h;this.attitude();
    this.direction.set(0,1,0).applyQuaternion(this.quaternion);
    const thrust=available*this.collective/MASS;
    v.addScaledVector(this.direction,thrust*h);
    v.y-=EARTH.g*h;
    const drag=(.055+.00081*speed)*h;
    v.x-=v.x*drag;v.z-=v.z*drag;v.y-=v.y*(.053+.003*Math.abs(v.y))*h;
    p.addScaledVector(v,h);
    const g=this.support();
    this.surface=g.kind;
    if (!this.hullClear()) {
      p.x=oldX;p.z=oldZ;this.damage=Math.min(1,this.damage+Math.max(0,speed-1.8)*.065);
      v.x=v.z=0;
      if (this.damage>=1 && this.engineOn) {
        this.engineOn=this.pilotLift=false;this.collective=0;this.notice="Airframe damaged · engine stopped";
      }
    }
    if (this.engineOn && this.rotor>.3 && !this.discClear()) {
      this.engineOn=this.pilotLift=false;this.damage=1;this.collective=0;this.notice="Rotor strike · engine stopped";
    }
    if (p.y<=g.y+.012 && v.y<=0) {
      const touchdown=!this.grounded;
      const impact=Math.max(0,-v.y-2.6);
      if (!this.grounded && impact>0) this.damage=Math.min(1,this.damage+impact*.14+.012*speed);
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
