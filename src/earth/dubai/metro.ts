import {Group,Vector3,type PerspectiveCamera} from "three";
import type {Input} from "../../engine/input";
import type {EarthCtx,EarthFrame} from "../types";
import type {EarthWalk} from "../walk";
import type {CitySolids,Road} from "./city";
import type {Survey} from "./atlas";
import type {Excursion} from "./excursion";
import {DWELL,FLOOR,LAST,STOPS,carPose,coupledCar,localPoint,nearestStation,paintMetro,railY,tracks,type Direction} from "./metroLine";
import {Service,arrival} from "./metroSchedule";
import {guideway} from "./metroGuideway";
import {createMetroStation,createMetroEntrance} from "./metroStation";
import {createMetroTrain,prepareMetroTrain} from "./metroTrain";
import {createMetroPeople} from "./metroPeople";

const name=(i:number)=>STOPS[i].code+"  "+STOPS[i].name;
function train(direction:Direction){
  const model=createMetroTrain(direction),service=new Service(direction);
  return {...model,service,direction,get stop(){return service.state.stop;},
    get doors(){return service.state.doors;},get dwell(){return service.state.dwell;}};
}

export class Metro implements Excursion {
  readonly kind="metro";
  readonly group=new Group();
  readonly position=new Vector3();
  readonly velocity=new Vector3();
  readonly agl=0;
  heading=0;
  static async create(ctx:EarthCtx,grid:CitySolids,roads:Road[],survey?:Survey){
    const guide=await guideway(grid,roads,survey,ctx.breathe);
    await prepareMetroTrain(ctx.breathe);
    const trains=[train(1),train(-1)];await ctx.breathe();
    const a=STOPS[0],station=createMetroStation(a.name,a.arabic,a.code);await ctx.breathe();
    const entry=createMetroEntrance(a.name,a.arabic,a.code);await ctx.breathe();
    return new Metro(guide,trains,station,entry,createMetroPeople());
  }
  get reflectionSources(){return [this.station.group,this.entry.group];}
  get casters(){return this.guide.group.children;}
  private detailed=-1;
  private street=-1;
  private riding=-1;
  private side=0;
  private look=0;
  private pitch=0;
  private view=0;
  private readonly target=new Vector3();
  platform=-1;
  destination=0;
  get aboard(){return this.riding>=0;}
  get active(){return this.aboard||this.platform>=0;}
  get shadowCaster(){return this.trains[this.side].cars[2];}
  get service(){return this.trains[this.side].service;}
  get doorPosition(){return this.service.state.doors;}
  get warning(){return this.service.state.dwell>=DWELL-2.4;}
  private constructor(
    private readonly guide:Awaited<ReturnType<typeof guideway>>,
    private readonly trains:ReturnType<typeof train>[],
    private readonly station:ReturnType<typeof createMetroStation>,
    private readonly entry:ReturnType<typeof createMetroEntrance>,
    private readonly people:ReturnType<typeof createMetroPeople>,
  ){
    this.group.name="Dubai Metro";
    this.group.add(this.guide.group,this.entry.group,this.station.group,this.people.group);
    for(const t of this.trains)this.group.add(t.group);
    this.reset();
  }
  skipped=0;
  // The scheduled worker and the visible train share the same rail clock.
  align(direction:Direction,time:number){
    const service=this.trains[direction===1?0:1].service;
    if(!this.aboard||service!==this.service)service.seek(time);
    return Math.abs(service.time-time)<.12;
  }
  select(direction:Direction,destination:number){
    this.side=direction===1?0:1;
    this.destination=destination;
  }
  reset(){
    this.platform=this.riding=-1;this.side=0;this.velocity.setScalar(0);
    this.trains[0].service.seek(0);this.trains[1].service.seek(75);
  }
  enter(walk:EarthWalk,i:number){
    this.platform=i;this.side=i===LAST?1:0;
    // Compress the lift ride and wait for an arriving service.
    for(const t of this.trains)t.service.seek(arrival(i,t.direction)+(t.service===this.service?1.3:-8));
    const a=STOPS[i],p=localPoint(a,.2*this.service.direction,8.6),q=localPoint(a,4*this.service.direction,3.1);
    walk.startAt(p.x,p.z,q.x,q.z,FLOOR);
    this.destination=i+this.service.direction;
  }
  leave(walk:EarthWalk){
    const e=STOPS[this.platform].entrance,d=Math.cos(e.turn);
    this.platform=-1;
    walk.startAt(e.x,e.z+4*d,e.x,e.z+10*d);
  }
  private switchSide(){
    if(this.platform>0&&this.platform<LAST)this.side=1-this.side;
    this.destination=this.platform+this.service.direction;
  }
  private advance(dt:number,index:number){
    for(let i=0;i<2;i++)this.trains[i].service.advance(dt,index,this.riding===i);
  }
  /** Advance even when unoccupied. The session calls only on live frames. */
  run(dt:number,p:Vector3){
    this.skipped=0;
    if(!this.aboard)this.advance(dt,this.platform>=0?this.platform:nearestStation(p));
  }
  readonly paint=paintMetro;
  closestEntrance(p:{x:number;z:number}){
    const a=STOPS[nearestStation(p,true)];
    return {...a.entrance,mark:"M",name:"Metro · "+a.name};
  }
  prompt(p:Vector3){
    if(this.platform>=0){
      const s=this.service,i=this.platform;
      const change=i>0&&i<LAST?"  ·  U  Reverse":"";
      const action=s.ready(i)?"Board":"Wait for";
      return action+" "+STOPS[s.terminal].name+change+"  ·  F  Lift to street";
    }
    const i=nearestStation(p,true),a=STOPS[i],e=a.entrance;
    return Math.abs(p.y-6)<2&&Math.hypot(p.x-e.x,p.z-e.z)<6?"Metro · "+name(i):"";
  }
  interact(walk:EarthWalk,input:Input){
    if(this.platform>=0){
      if(input.justPressed("KeyF")){this.leave(walk);walk.prompt=null;return;}
      if(input.justPressed("KeyU"))this.switchSide();
      walk.prompt={key:"G",text:this.prompt(walk.position)};
      if(input.justPressed("KeyG")){
        // Waiting speeds up the timetable, it never boards a moving train.
        if(!this.service.ready(this.platform)){
          this.skipped=Math.max(0,this.service.wait(this.platform)+1.3);
          this.advance(this.skipped,this.platform);
        }
        if(this.service.ready(this.platform))walk.boardExcursion(this,false);
      }
    }else{
      const text=this.prompt(walk.position);
      if(text){
        walk.prompt={key:"F",text};
        if(input.justPressed("KeyF")){this.enter(walk,nearestStation(walk.position,true));walk.prompt=null;}
      }
    }
  }
  board(){
    if(!this.service.ready(this.platform))return;
    this.riding=this.side;this.platform=-1;
    this.view=0;this.look=-.17;this.pitch=-.08;
    this.pose();
  }
  private pose(){
    const {direction:k,state:{s,speed}}=this.service,p=carPose(s,k);
    this.position.set(p.x,railY(s),p.z);
    this.heading=Math.atan2(k*p.dx,-k*p.dz);
    this.velocity.set(k*p.dx*speed,0,k*p.dz*speed);
  }
  private alight(i:number){
    const p=localPoint(STOPS[i],this.service.direction*2.1,4.5*this.service.direction);
    this.riding=-1;this.platform=i;
    if(i===this.service.terminal)this.side=1-this.side;
    this.destination=i+this.service.direction;
    return new Vector3(p.x,FLOOR,p.z);
  }
  exitWith(walk:EarthWalk,i:number){
    if(!this.aboard||!this.service.ready(i))return;
    const k=this.service.direction;
    this.alight(i);
    walk.excursion=undefined;
    const p=localPoint(STOPS[i],1.4*k,-1.9*k),q=localPoint(STOPS[i],4*k,-4.5*k);
    walk.startAt(p.x,p.z,q.x,q.z,FLOOR);
  }
  tick(dt:number,input:Input){
    const step=dt;
    input.usePad();
    const service=this.service,k=service.direction,{stop,next,dwell}=service.state;
    const end=stop===service.terminal;
    if(stop!==-1&&((input.justPressed("KeyG")&&service.state.doors>.85)||(end&&dwell>=DWELL-1.2)))return this.alight(stop);
    if(input.justPressed("KeyV")){this.view=(this.view+1)%3;this.look=this.view===0?-.17:0;this.pitch=-.08;}
    this.look+=input.look.x;
    this.pitch=Math.min(1,Math.max(-1.1,this.pitch-input.look.y));
    if(!end){
      if((this.destination-next)*k<0)this.destination=next;
      if(input.justPressed("KeyU")||input.justPressed("ArrowRight")||input.justPressed("KeyD"))
        this.destination=this.destination===service.terminal?next:this.destination+k;
      if(input.justPressed("ArrowLeft")||input.justPressed("KeyA"))
        this.destination=this.destination===next?service.terminal:this.destination-k;
      for(const [index,i] of [0,5,12,LAST].entries())
        if(input.justPressed("Digit"+(index+1))&&(i-next)*k>=0)this.destination=i;
      if(input.justPressed("KeyT")||input.justPressed("KeyB"))dt=Math.max(dt,arrival(this.destination,k)-service.time+1.1);
      else if(stop>=0&&input.justPressed("Space"))dt=Math.max(dt,DWELL-1.1-dwell);
    }
    this.skipped=dt-step;
    this.advance(dt,nearestStation(this.position));
    this.pose();
  }
  camera(cam:PerspectiveCamera){
    const {x,y,z}=this.position,s=Math.sin(this.heading),c=Math.cos(this.heading);
    const u=this.heading+this.look;
    if(this.view===2){
      // Driverless front window. The lead cab has its own tangent on curves.
      const k=this.service.direction,m=carPose(this.service.state.s,k);
      const p=coupledCar(coupledCar(m,k,1),k,1),a=Math.atan2(k*p.dx,-k*p.dz)+this.look;
      cam.position.set(p.x+k*p.dx*6.93,railY(p.s+6.93*k)+1.62,p.z+k*p.dz*6.93);
      this.target.set(Math.sin(a),Math.tan(this.pitch),-Math.cos(a)).add(cam.position);
    }else if(this.view===1){
      const station=STOPS[nearestStation(this.position)];
      // As the train enters the shell, cut to an unobstructed platform view.
      if(Math.abs(station.s-this.service.state.s)<75){
        cam.position.set(x-6*c-6*s,y+1.66,z-6*s+6*c);this.target.set(x+s*4,y+1.24,z-c*4);
      }else{
        const angle=u+.84;
        cam.position.set(x+19*Math.cos(angle),y+6+this.pitch*5,z+19*Math.sin(angle));
        this.target.set(x+7*s,y+1,z-7*c);
      }
    }else{
      const v=this.service.state.speed/22,roll=.025*v*Math.sin(this.service.time*2.8);
      cam.position.set(x+c*roll,y+1.63+.009*v*Math.sin(this.service.time*5),z+s*roll);
      this.target.set(Math.sin(u),Math.tan(this.pitch),-Math.cos(u)).add(cam.position);
    }
    cam.up.set(0,1,0);cam.lookAt(this.target);
    const near=this.view===1?.15:.034,fov=this.view===1?63:76;
    if(cam.near!==near||cam.fov!==fov){cam.near=near;cam.fov=fov;cam.updateProjectionMatrix();}
  }
  get status(){
    const {terminal,state:{stop,next,speed,dwell,doors}}=this.service;
    const line="Red Line   /   "+STOPS[terminal].name+"    ·    ";
    const exit=doors>.85?"G  Alight":dwell>1?"Doors closing":"Doors opening";
    const travel=stop>=0?name(stop)+"    ·    "+exit:Math.round(speed*3.6)+" km/h    ·    Next  "+name(next);
    if(stop===terminal)return line+travel+"\nLast stop   ·   Transfer to the platform";
    const keys=(dwell>0&&this.service.direction===1&&stop===0)?"\n2  Union / Souk    ·    3  Dubai Mall    ·    4  DMCC / Marina":this.service.direction===-1&&dwell>0?"\n1  DXB Terminal 3":"";
    return line+travel+"\n"+(stop>=0?"Space  Depart   ·   ":"")+"U  Choose stop   ·   T  Skip to "+STOPS[this.destination].code+"   ·   V  View   ·   C  Cinematic"+keys;
  }
  update(f:EarthFrame,minute:number){
    const p=f.camera.position;
    const i=nearestStation(p),a=STOPS[i],j=nearestStation(p,true),e=STOPS[j].entrance;
    const onStage=Math.hypot(p.x-a.x,p.z-a.z,p.y-FLOOR)<310;
    this.station.group.visible=onStage;
    if(onStage&&this.detailed!==i){
      if(this.detailed>=0)this.guide.stations[this.detailed].visible=true;
      this.detailed=i;this.guide.stations[i].visible=false;
      this.station.group.position.set(a.x,FLOOR,a.z);this.station.group.rotation.y=a.angle;
      this.station.setStop(a.name,a.arabic,a.code);
    }else if(!onStage&&this.detailed>=0){
      this.guide.stations[this.detailed].visible=true;this.detailed=-1;
    }
    this.entry.group.visible=Math.hypot(p.x-e.x,p.z-e.z,p.y-6)<210;
    if(this.entry.group.visible&&this.street!==j){
      this.street=j;this.entry.group.position.set(e.x,j===0?6.21:6.14,e.z);this.entry.group.rotation.y=e.turn;
      this.entry.setStop(STOPS[j].name,STOPS[j].arabic,STOPS[j].code);
    }
    let near=false;
    for(const t of this.trains){
      const {s,stop,doors}=t.service.state,k=t.direction;
      if(onStage)this.station.setDoors(k,stop===i?doors:0);
      t.group.visible=s>=45&&s<=tracks.at(-1)!.s-45;
      if(!t.group.visible)continue;
      const m=carPose(s,k),d=(m.x-p.x)**2+(m.z-p.z)**2+(p.y-FLOOR)**2;
      if(d>650**2){t.group.visible=false;continue;}
      if(d<135**2)near=true;
      t.setDoors(doors);
      const front=coupledCar(m,k,1),back=coupledCar(m,k,-1);
      const poses=[coupledCar(front,k,1),front,m,back,coupledCar(back,k,-1)];
      for(let n=0;n<5;n++){
        const b=poses[n],at=b.s,car=t.cars[n];
        car.position.set(b.x,railY(at),b.z);
        const slope=Math.atan((railY(at+1)-railY(at-1))*.5*k);
        car.rotation.set(slope,b.angle+(k===1?0:Math.PI),0,"YXZ");
      }
    }
    const platform=onStage&&Math.hypot(p.x-a.x,p.z-a.z,p.y-FLOOR)<115?this.station.group:undefined;
    this.people.group.visible=!!platform||near;
    if(this.people.group.visible)this.people.update(f.dt,platform,platform?i:-1,this.trains,this.riding,f.camera,minute);
  }
  dispose(){
    this.station.dispose();this.entry.dispose();this.people.dispose();
    for(const t of this.trains)t.dispose();
  }
}
