import {Vector3} from "three";
import type {Input} from "../../engine/input";
import type {EarthCtx,EarthFrame} from "../types";
import type {EarthWalk} from "../walk";
import type {CitySolids} from "./city";
import type {Metro} from "./metro";
import {DWELL,FLOOR,STOPS,localPoint} from "./metroLine";
import {advanceDubaiMinute,dubaiTimeLabel,DUBAI_START_MINUTE} from "./routines";
import {buildCommuteSites} from "./commuteBuildings";
import {createCommutePeople} from "./commutePeople";
import {Worker,SHIFTS,SECONDS_PER_MINUTE as SCALE} from "./commutePlan";
import {LOT_FLOOR,type Point} from "./commuteSites";

const distance=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.z-q.z);
const clock=(seconds:number)=>dubaiTimeLabel(seconds/SCALE);
const station=(i:number)=>STOPS[i].code+" "+STOPS[i].name;

function activity(w:Worker){
  const j=w.trip,a=station(j.from.station),b=station(j.to.station);
  switch(w.stage){
    case "home":return (j.evening?"Back home":"At home")+" · "+w.profile.home.name;
    case "office":return "At work · "+w.profile.office.name;
    case "out":case "up":return "Walking to "+a;
    case "platform":return "Waiting for the train to "+b;
    case "board":return "Boarding for "+b;
    case "train":return "Red Line to "+b;
    case "alight":return "Getting off at "+b;
    case "exit":case "down":return b+" · Street lift";
    case "in":return "Walking to "+j.to.name;
  }
}

// The city owns these people, even without a guide. The player can take over
// on foot or board independently without moving the worker or pausing a train.
export class Workday {
  static async create(ctx:EarthCtx,grid:CitySolids,metro:Metro){
    const sites=await buildCommuteSites(ctx,grid);
    return new Workday(metro,sites);
  }
  minute=DUBAI_START_MINUTE;
  readonly workers=SHIFTS.map(p=>new Worker(p.id).sample(this.minute));
  private readonly people=createCommutePeople();
  private readonly gaze=new Vector3();
  private readonly hud=document.createElement("div");
  private readonly marker=document.createElement("div");
  private readonly screen=new Vector3();
  private readonly title=document.createElement("strong");
  private readonly caption=document.createElement("span");
  private readonly keys=document.createElement("small");
  private lag=new Worker(0);
  private guiding=false;
  private steering=false;
  private slowed=false;
  private platform=-1;
  private proximity?:Worker;
  target?:Worker;
  get group(){return this.sites.group;}
  get casters(){return this.sites.casters;}
  private constructor(private metro:Metro,private sites:Awaited<ReturnType<typeof buildCommuteSites>>){
    this.group.add(this.people.group);
    this.hud.className="workday";
    this.hud.hidden=true;
    this.hud.append(this.title,this.caption,this.keys);
    this.marker.hidden=true;
    this.marker.className="workday-marker";
    document.getElementById("hud")?.append(this.hud,this.marker);
  }
  reset(){
    this.guiding=this.slowed=this.steering=false;
    this.platform=-1;this.target=this.proximity=undefined;this.marker.hidden=this.hud.hidden=true;
    this.setTime(DUBAI_START_MINUTE);
  }
  private setTime(minute:number){
    this.minute=minute%1440;
    for(const w of this.workers)w.sample(this.minute);
  }
  private track(w:Worker){
    this.target=w;this.lag=new Worker(w.id);this.guiding=true;
    this.hud.style.setProperty("--bag","#"+w.colour.toString(16).padStart(6,"0"));
  }
  begin(walk:EarthWalk,id=0){
    const w=this.workers[id];
    this.track(w);
    this.setTime((w.profile.morning.start-6)/SCALE);
    this.metro.platform=this.platform=-1;
    this.place(walk,w);
  }
  private canJoin(walk:EarthWalk,w:Worker){
    const m=this.metro,j=w.trip;
    if(m.aboard)return m.service.direction===j.k&&Math.abs(w.trainTime-m.service.time)<.15;
    if(m.platform>=0){
      return m.platform===j.from.station&&w.t<j.board+13||
        m.platform===j.to.station&&w.t>=j.arrive&&w.t<j.down;
    }
    return walk.state==="walking"&&(distance(walk.position,w)<14&&Math.abs(walk.position.y-w.y)<3||
      (w.stage==="platform"||w.stage==="board")&&distance(walk.position,STOPS[j.from.station].entrance)<8);
  }
  // While a journey is visible, use real walking pace. Else use the normal
  // accelerated city clock, slowing just before the next scheduled departure.
  before(dt:number,walk:EarthWalk,input:Input,live:boolean){
    if(!live){this.marker.hidden=this.hud.hidden=true;return;}
    const walking=walk.state==="walking";
    if(input.justPressed("KeyO")||!walking&&walk.excursion!==this.metro){
      this.target=undefined;this.guiding=false;
    }
    if(walking&&this.target&&(input.justPressed("BracketLeft")||input.justPressed("BracketRight"))){
      this.begin(walk,(this.target.id+(input.justPressed("BracketLeft")?7:1))%8);
    }
    if(input.justPressed("KeyY")){
      if(this.target){
        this.guiding=!this.guiding&&this.canJoin(walk,this.target);
        const j=this.target.trip;
        if(this.guiding&&this.metro.platform===j.from.station)this.metro.select(j.k,j.to.station);
      }else if(this.proximity)this.track(this.proximity);
    }
    if(walking&&(input.down("KeyW","KeyA","KeyS","KeyD")||input.justPressed("KeyF")||input.justPressed("KeyG")))this.guiding=false;
    if(this.metro.active&&input.justPressed("KeyU"))this.guiding=false;
    if(this.metro.aboard&&["KeyA","KeyD","ArrowRight","ArrowLeft","Digit1","Digit2","Digit3","Digit4"].some(key=>input.justPressed(key)))this.guiding=false;
    if(this.metro.aboard&&input.justPressed("KeyG")&&this.metro.service.state.doors>.85)this.guiding=false;
    const slow=this.slowed||!!this.target?.moving;
    this.setTime(slow?this.minute+dt/SCALE:advanceDubaiMinute(this.minute,dt));
    if(this.guiding&&this.target&&walking)this.steer(walk,this.target,dt);
  }
  private vantage(w:Worker):Point{
    const {trip:j,t}=w,x=j.unit*4-6;
    const behind=this.lag.sample(this.minute-2.05/SCALE);
    if(w.stage==="home"||w.stage==="office"||w.stage==="out"&&t<6){
      const site=w.stage==="office"?w.profile.office:w.stage==="home"?w.profile.home:j.from;
      return site.world(x-.72,-6.78);
    }
    if(w.stage==="out"&&t<9){
      const p=j.from.local(behind);
      if(p.z< -5.45)return j.from.world(x-.72,Math.max(-6.78,p.z));
    }
    if(w.stage==="in"&&j.end-t<6.5){
      const p=j.to.local(behind);
      if(p.z< -5.45)return j.to.world(x-.72,Math.max(-6.78,p.z));
    }
    if(w.stage==="platform"||w.stage==="board"){
      if(behind.stage!=="platform")return localPoint(STOPS[j.from.station],-.78*j.k,-41.2*j.k);
      if((behind.walk<.1&&t>j.board-7)||t>=j.board)return localPoint(STOPS[j.from.station],.4*j.k,-6.6*j.k);
    }
    if(w.stage==="alight"||w.stage==="exit"&&behind.stage!=="exit")
      return localPoint(STOPS[j.to.station],1.36*j.k,-1.9*j.k);
    if(w.stage==="in"){
      if(behind.stage!=="in"||t-j.down<3)return j.to.world(-1.4,j.to.distance-1.2);
    }
    return behind;
  }
  private place(walk:EarthWalk,w:Worker){
    const p=this.vantage(w);
    walk.startAt(p.x,p.z,w.x,w.z,this.metro.platform>=0?FLOOR:LOT_FLOOR);
    walk.astro.firstPerson=true;
  }
  private steer(walk:EarthWalk,w:Worker,dt:number){
    const a=walk.astro,p=walk.position,d=distance(w,p);
    if(d>14||Math.abs(p.y-w.y)>3)return;
    const goal=this.vantage(w),speed=Math.min(4,2.45/Math.max(.01,distance(p,goal)));
    this.steering=a.scripted=true;a.firstPerson=true;
    a.velocity.x=(goal.x-p.x)*speed;a.velocity.z=(goal.z-p.z)*speed;
    if(d>.28){
      this.gaze.set(w.x-p.x,0,w.z-p.z).normalize();
      const alpha=1-Math.exp(-6*dt);
      a.camHeading.lerp(this.gaze,alpha).normalize();
      a.camPitch+=((w.sit>.3?.22:.145)-a.camPitch)*alpha;
    }
  }
  private match(walk:EarthWalk){
    const m=this.metro,p=walk.position;
    this.proximity=undefined;
    this.slowed=false;
    // A service on either track is materialised only in the player's
    // neighbourhood. Never retime the service the player is already riding.
    let north:Worker|undefined,south:Worker|undefined;
    for(const w of this.workers){
      const j=w.trip,d=distance(p,w),near=d<235||w===this.target;
      if(!near)continue;
      const start=w.stage==="office"?w.profile.evening.start:w.profile.morning.start;
      const dt=start-this.minute*SCALE;
      if(w.moving||dt>0&&dt<10)this.slowed=true;
      if(w.visible&&d<6&&Math.abs(p.y-w.y)<2&&(!this.proximity||distance(p,this.proximity)>d))this.proximity=w;
      if(w.t<j.up-8||w.t>j.exit||d>450&&m.platform!==j.from.station)continue;
      if(j.k===1){
        if(!south||w===this.target||south!==this.target&&distance(south,p)>d)south=w;
      }else if(!north||w===this.target||north!==this.target&&distance(north,p)>d)north=w;
    }
    for(const w of [north,south]){
      if(!w)continue;
      if(!m.align(w.trip.k,w.trainTime)&&w.aboard)w.visible=false;
      if(m.platform!==this.platform&&m.platform===w.trip.from.station&&w===this.target)m.select(w.trip.k,w.trip.to.station);
    }
    this.platform=m.platform;
  }
  private skip(walk:EarthWalk,w:Worker){
    const j=w.trip,t=w.t;
    if(!w.moving){
      const start=w.stage==="office"?w.profile.evening.start:w.profile.morning.start;
      // A wait at a desk or apartment never moves the player.
      this.setTime((start-(w.stage==="office"?3:0))/SCALE);return;
    }
    if(!this.guiding||this.metro.aboard||!this.canJoin(walk,w))return;
    const next=t<j.up?j.up+.2:t<j.board-2?j.board-1.5:
      t<j.off?0:t<j.down?j.down+.2:t<j.end-10?j.end-9.8:j.end+1.5;
    if(!next)return;
    this.setTime((j.start+next)/SCALE);
    this.transfer(walk,w,true);
    this.place(walk,w);
  }
  private transfer(walk:EarthWalk,w:Worker,skip=false){
    const m=this.metro,j=w.trip;
    if(w.stage==="platform"||w.stage==="board"){
      if(!m.active){
        if(!skip&&distance(walk.position,STOPS[j.from.station].entrance)>8){
          this.guiding=false;
          return;
        }
        m.enter(walk,j.from.station);
        m.select(j.k,j.to.station);this.place(walk,w);
      }
      if(!m.aboard&&m.platform===j.from.station){
        m.align(j.k,w.trainTime);
        if(w.t>=j.board+1.25&&m.service.direction===j.k&&m.service.ready(m.platform)){
          walk.boardExcursion(m,false);m.destination=j.to.station;
        }
      }
    }else if(w.stage==="alight"&&w.t>=j.arrive+1){
      if(m.aboard){m.exitWith(walk,j.to.station);walk.astro.firstPerson=true;}
    }else if(w.stage==="in"&&m.platform===j.to.station){
      m.leave(walk);this.place(walk,w);
    }
  }
  after(walk:EarthWalk,input:Input){
    if(this.steering){
      if(walk.state==="walking")walk.astro.scripted=false;
      this.steering=false;
    }
    const m=this.metro,w=this.target;
    if(this.slowed&&m.skipped>0)this.setTime(this.minute+m.skipped/SCALE);
    // G can wait for the next service before boarding. On a shared departure
    // adopt its precise dwell, without pulling someone onto a different run.
    if(w&&m.aboard&&m.service.direction===w.trip.k&&m.service.state.stop===w.trip.from.station){
      const drift=m.service.time-w.trainTime;
      if(Math.abs(drift)>.001&&Math.abs(drift)<DWELL)this.setTime(this.minute+drift/SCALE);
    }
    if(w){
      if(input.justPressed("KeyH")&&walk.state==="walking")this.skip(walk,w);
      if(this.guiding)this.transfer(walk,w);
      if(this.guiding&&w.stage==="train"&&!this.metro.aboard)this.guiding=false;
    }
    this.match(walk);
    this.display(walk);
  }
  private display(walk:EarthWalk){
    const w=this.target??this.proximity;
    if(this.hud.hidden===!!w)this.hud.hidden=!w;
    if(!w)return;
    const j=w.trip,desk=w.stage==="office";
    const wait=!w.moving&&walk.state==="walking"?"H  Wait until "+clock(desk?w.profile.evening.start:w.profile.morning.start):
      this.guiding&&!this.metro.aboard&&!(w.t>=j.board-2&&w.t<j.off)?"H  Skip ahead":"";
    const info=w.profile.name+"  ·  "+w.profile.role+"     "+dubaiTimeLabel(this.minute);
    const caption=activity(w);
    const follow=this.guiding?"Y  Walk yourself":this.canJoin(walk,w)?"Y  Follow":"Catch up to follow";
    const controls=this.target?[follow,wait,
      walk.state==="walking"?"[ ]  Switch":"", "O  End"].filter(Boolean).join("     "):"Y  Follow";
    if(this.title.textContent!==info)this.title.textContent=info;
    if(this.caption.textContent!==caption)this.caption.textContent=caption;
    if(this.keys.textContent!==controls)this.keys.textContent=controls;
    if(this.hud.dataset.stage!==w.stage)this.hud.dataset.stage=w.stage;
  }
  private mark(camera:EarthFrame["camera"]){
    const w=this.target;
    // With the camera unlocked, distinguish the worker in the crowd.
    if(w?.visible&&!this.guiding&&!this.hud.hidden&&distance(w,camera.position)<45){
      const p=this.screen.set(w.x,w.y+2.01-.43*w.sit,w.z).project(camera);
      if(p.z<1&&p.z>0&&Math.abs(p.x)<.98&&Math.abs(p.y)<.96){
        this.marker.hidden=false;
        this.marker.style.transform="translate("+((p.x+1)*50)+"vw,"+((1-p.y)*50)+"vh) rotate(45deg)";
        return;
      }
    }
    if(!this.marker.hidden)this.marker.hidden=true;
  }
  update(f:EarthFrame){
    this.mark(f.camera);
    for(const lot of this.sites.lots)lot.update(f.camera.position,this.workers,f.focus);
    if(this.workers.some(w=>w.visible&&distance(w,f.camera.position)<115))
      this.people.update(f.dt,f.camera,this.workers);
    else this.people.group.visible=false;
  }
  dispose(){
    this.hud.remove();this.marker.remove();this.people.dispose();this.sites.dispose();
  }
}
