import type { Vector3 } from "three";
import type { EarthWalk } from "../walk";
import type { StreetDialogue } from "../square/dialogue";
import type { StreetAudio } from "../../audio/street";
import type { Input } from "../../engine/input";
import { speakLocal } from "./speech";
import { dubaiSpeech, residentScale } from "./face";
import { STRIDE } from "../street/body";
import { COURTS, STORES } from "./sites";
import { advanceDubaiMinute, DUBAI_START_MINUTE, onTheWay, pathBetween, routineAt } from "./routines";

// Each regular has a connection with the person behind the counter.
// The player can carry one thing for each of them and get a different story afterwards.
export const locals = [
  {
    owner:"Mariam", visitor:"Omar", job:"Architect", roles:[2,1],
    hello:"I’ve got a pot of gahwa on. My brother Omar counts the floors of that tower every morning. Same answer every time.",
    question:"What’s in the pot?", answer:"Green coffee and cardamom. My mother bruises the pods with a rolling pin. She says the grinder wakes the neighbours.",
    request:"Take Omar’s coffee", receive:"No sugar for Omar. He’ll be sketching outside, between here and the bookshop.",
    thanks:"He brought the cup back this time. That’s a first.",
    intro:"I drew that whole skyline yesterday. Then I spilled coffee right where the tower should be.",
    ask:"What are you drawing?", detail:"The shadows on these paving stones. Come back an hour later and the whole pattern has moved.",
    wish:"Did you see Mariam?", hint:"My sister runs Saffron House. If she’s still got my coffee, could you bring it out?",
    give:"Hand over the coffee", finish:"Oh, you remembered. I’m going to put this one on the ground, well away from the sketchbook.",
    again:"I saved the drawing. That coffee stain makes a surprisingly good sunset."
  },{
    owner:"Ravi", visitor:"Noor", job:"Photographer", roles:[1,4],
    hello:"Come in. I’ve just put out the old postcards. You can see the creek before the towers went up.",
    question:"Which one is yours?", answer:"The one with the blue boat. See that little boy on the bow? My father let me steer for all of five seconds.",
    request:"Pick up Noor’s print", receive:"Keep it flat. Noor’s outside looking for the place where the light hits the glass twice.",
    thanks:"Noor found the very same boat. Look out for a new edition next week.",
    intro:"Could you stand still a moment? Your reflection lines up perfectly with the tower. There, got it.",
    ask:"What’s the project?", detail:"Pairs of photographs, same spot fifty years apart. My grandmother recognises the old ones by the washing on the balconies.",
    wish:"Missing a picture?", hint:"Ravi has the original at Paper Sun. Mind asking him for my print?",
    give:"Give her the postcard", finish:"That’s the boat! Look at the dent in the bow. It’s still tied up by the spice market.",
    again:"I’m taking Ravi down to the creek tomorrow. I want him in the new picture too."
  },{
    owner:"Salim", visitor:"Leila", job:"Skipper", roles:[5,3],
    hello:"Mind the little sailboats. Each one’s a copy of a boat I’ve worked on. Even the crooked mast is right.",
    question:"Do you still sail?", answer:"On Thursdays. The rest of the week my daughter has the helm. I’m only allowed aboard if I bring lunch.",
    request:"Collect Leila’s chart", receive:"I marked our old mooring in red. Leila’s out on the promenade checking the breeze.",
    thanks:"She found the mooring. I could hear her laughing all the way up here.",
    intro:"I used to know every boat on this stretch by its engine. These new electric ones keep sneaking up on me.",
    ask:"Where’s your boat?", detail:"Down past the bend. Green hull, two brass lamps and a cat who thinks he owns the wheel.",
    wish:"Ready to leave?", hint:"Almost. Salim’s got my chart at Tide & Timber. Would you pick it up while I check the lines?",
    give:"Pass her the chart", finish:"He’s drawn the cat on it! Right on our berth. I’m keeping this one in the cabin.",
    again:"The cat has a reading spot now. Right on top of Salim’s chart."
  },{
    owner:"Asha", visitor:"Dani", job:"Runner", roles:[3,5],
    hello:"Try a bit of mint. I grow it in a tea tin on the windowsill. It’s taking over the whole kitchen.",
    question:"What’s good today?", answer:"Lime, mint and a pinch of salt. I learned that last part after trying to keep up with Dani on the morning run.",
    request:"Take Dani’s drink", receive:"Cold lime and mint. Catch Dani on the promenade before the ice melts.",
    thanks:"That’s my last lime gone. Tomorrow I’m trying pomegranate.",
    intro:"If you see me checking my watch, it’s because I’m trying to beat the water taxi to the bridge.",
    ask:"Do you ever win?", detail:"Once. It stopped to pick up twelve people and a double buggy. I still count it.",
    wish:"Taking a break?", hint:"I could use my usual from Lemon Leaf. Asha knows the recipe. Can you grab it for me?",
    give:"Offer the lime and mint", finish:"That hits the spot. Tell Asha the salt was a good call. I might even manage another lap.",
    again:"You should join us on Friday. We stop for lime juice halfway round."
  },
];

function roomAt(x:number,z:number) {
  return STORES.findIndex(s=>Math.abs(s.x-x)<6.8 && z<s.z && z>s.z-10);
}

function resident(id:number,minute:number) {
  const i=id>>1, vendor=id%2===0, court=COURTS[i>>1], person=locals[i];
  const routine=routineAt(id,minute), visit=routine.minute>minute ? routine.visits.length-1 : 0;
  const first=routine.visits[visit];
  return {id,i,vendor,eyeHeight:1.638*residentScale[id],warmth:0,routine,visit,path:[] as ReturnType<typeof pathBetween>,station:first.place,
    x:court.x+first.place.x,z:court.z+first.place.z,y:6.15,wait:first.hold,activity:first.activity,
    name:vendor?person.owner:person.visitor, visible:first.place.home===undefined, yaw:first.yaw,
    phase:id*.91,walk:0,stride:STRIDE*residentScale[id],role:person.roles[id%2],seed:.129+id*.107,met:false,known:false,
    speed:vendor?1.18:i===3?1.48:1.18+.06*i};
}
export type Local=ReturnType<typeof resident>;

export class Neighbours {
  readonly actors:Local[];
  private progress=[0,0,0,0];
  private prepared = -1;
  private talking?:Local;
  get speaker(){ return this.talking; }
  private panel?:StreetDialogue;
  crowdLevel=0;
  private minute:number;
  get minuteOfDay(){ return this.minute; }
  private indoors=-1;

  constructor(private readonly startMinute=DUBAI_START_MINUTE) {
    this.minute=startMinute;
    this.actors=Array.from({length:8},(_,i)=>resident(i,this.minute));
  }

  delivery(area:number){
    return this.progress.findIndex((state,i)=>state===1 && (i>>1)===area);
  }

  close(){
    if(this.talking)this.panel?.close();
    this.talking=undefined;
  }
  reset(){
    this.close(); this.progress.fill(0); this.minute=this.startMinute; this.indoors=-1;
    this.actors.forEach((a,i)=>Object.assign(a,resident(i,this.minute)));
  }

  private arrive(a:Local) {
    const visit=a.routine.visits[a.visit];
    a.station=visit.place;
    a.wait=visit.hold;
    a.activity=visit.activity;
    a.visible=visit.place.home===undefined || this.awaitingDelivery(a);
  }

  private plan(a:Local) {
    const visit=a.routine.visits[a.visit];
    a.path=pathBetween(a.station,visit.place);
    if(a.path.length){
      a.visible=true;
      a.activity=onTheWay(a.station,visit,a.i>>1);
    }
    else this.arrive(a);
  }

  private awaitingDelivery(a:Local) {
    return !a.vendor && this.progress[a.i]===1;
  }

  private advance(a:Local,dt:number) {
    // Finish the current path before switching tasks. This keeps late arrivals,
    // pauses at doors, and conversations from cutting across fixtures.
    if(a.path.length)return;
    const routine=routineAt(a.id,this.minute,this.awaitingDelivery(a));
    if(routine!==a.routine){
      a.routine=routine;
      a.visit=0;
      this.plan(a);
    }else if(a.visit+1<routine.visits.length){
      a.wait-=dt;
      if(a.wait<=0){
        a.visit++;
        this.plan(a);
      }
    }
  }

  private move(a:Local,dt:number,p:Vector3|undefined,step:(x:number,z:number,d:number)=>void){
    let yaw=a.yaw, moving=0;
    if(this.talking===a && p){
      yaw=Math.atan2(a.z-p.z,p.x-a.x);
    }else{
      this.advance(a,dt);
      const visit=a.routine.visits[a.visit], point=a.path[0], court=COURTS[a.i>>1];
      yaw=visit.yaw;
      if(point){
        const dx=court.x+point.x-a.x,dz=court.z+point.z-a.z,len=Math.hypot(dx,dz);
        const px=p ? p.x-a.x : Infinity, pz=p ? p.z-a.z : Infinity;
        const givingWay=p && Math.abs(p.y-a.y)<1.8 && px*px+pz*pz<.84**2 && px*dx+pz*dz>0;
        if(givingWay){
          yaw=Math.atan2(-pz,px);
        }else{
          const pace=a.station.home===undefined ? visit.pace??1 : 1.25;
          const speed=a.speed*pace;
          const travel=Math.min(len,dt*speed);
          if(travel>0){
            yaw=Math.atan2(-dz,dx);
            a.x+=dx*travel/len;a.z+=dz*travel/len;
            const last=Math.floor(a.phase/Math.PI);
            const run=Math.min(1,Math.max(0,(speed-1.65)/.66));
            a.stride=(STRIDE+.29*run)*residentScale[a.id];
            a.phase=(a.phase+travel*2*Math.PI/a.stride)%(Math.PI*2);
            moving=1+run;
            if(p && last!==Math.floor(a.phase/Math.PI)){
              const d=Math.hypot(a.x-p.x,a.z-p.z);
              if(d<9)step(a.x,a.z,d);
            }
          }
          if(len<=travel){
            a.path.shift();
            if(!a.path.length)this.arrive(a);
          }
        }
      }
    }
    a.walk+=(moving-a.walk)*(1-Math.exp(-dt*14));
    if(moving===0 && a.walk<.001)a.walk=0;
    a.yaw+=Math.atan2(Math.sin(yaw-a.yaw),Math.cos(yaw-a.yaw))*(1-Math.exp(-dt*9));
  }

  private say(a:Local,choice:number,audio?:StreetAudio){
    const i=a.i,l=locals[i],state=this.progress[i];
    // Each resident's recording follows this order, including return visits.
    const lines = a.vendor
      ? [l.hello, l.answer, l.receive, l.thanks, "Welcome back. What can I get you?"]
      : [l.intro, l.detail, l.hint, l.finish, l.again, "Good to see you again."];
    const afterDelivery = a.vendor ? 3 : 4;
    let slot = a.met ? (state === 2 ? afterDelivery : lines.length - 1) : 0;
    a.met = true;
    if (choice === 1) {
      slot = 1;
      a.known = true;
    } else if (choice === 2) {
      if (state === 2) slot = afterDelivery;
      else if (a.vendor) {
        if (state === 0) { this.progress[i] = 1; audio?.coffee(); }
        slot = 2;
      } else if (state === 1) {
        this.progress[i] = 2;
        slot = 3;
      } else slot = 2;
    }
    // A smile of recognition on a return visit, a broader one after the favour.
    a.warmth = this.progress[i] === 2 ? .45 : slot === 2 ? .06 : slot === 1 ? .14 : .26;
    const line = lines[slot];
    if (audio) speakLocal(audio, a.id, slot);
    const done=this.progress[i]===2;
    const topic=a.vendor?l.question:l.ask;
    const task=done?"How did it go?":a.vendor?(this.progress[i]===1?"Who’s this for?":l.request):this.progress[i]===1?l.give:l.wish;
    const role=a.vendor?STORES[i].name:l.job;
    this.panel!.local(a.name+" · "+role,line,a,[a.known?"Tell me again":topic,task],this.progress[i]===1?STORES[i].item+" for "+l.visitor:"");
  }

  tick(dt:number,walk:EarthWalk,input:Input,dialogue:StreetDialogue,audio:StreetAudio|undefined,step:(x:number,z:number,d:number)=>void,minute?:number){
    const p=walk.state==="walking"&&!walk.astro.swimming?walk.position:undefined;
    this.panel=dialogue;
    // The audio clock writes a fresh pose after tick when a source is active.
    dubaiSpeech(-1,0,0,0);
    this.crowdLevel=0;
    this.minute=minute??advanceDubaiMinute(this.minute,dt);
    for(const a of this.actors){
      const c=COURTS[a.i>>1];
      const near=p && Math.abs(c.x-p.x)<110 && Math.abs(c.z-p.z)<110;
      this.move(a,dt,near?p:undefined,step);
      if(near && a.visible)this.crowdLevel+=.28*Math.max(0,1-Math.hypot(p.x-a.x,p.z-a.z)/34);
    }
    if(!p){this.indoors=-1;this.close();return;}
    const room=p.y<10.8 ? roomAt(p.x,p.z) : -1;
    if(room!==this.indoors){
      if(room>=0)audio?.doorbell();
      this.indoors=room;
    }
    const held=this.talking;
    let best=Infinity,nearby:Local|undefined;
    for(const a of this.actors){
      if(!a.visible)continue;
      if(held && a!==held)continue;
      const dx=a.x-p.x,dz=a.z-p.z,d=Math.hypot(dx,dz);
      if(d>(held?3.65:2.85)||Math.abs(p.y-a.y)>1.24)continue;
      if(room!==roomAt(a.x,a.z))continue;
      const h=walk.astro.camHeading,facing=(h.x*dx+h.z*dz)/Math.max(.01,d);
      if(!held && facing<.12 && d>1.35)continue;
      const score=d-facing*1.65-(room>=0 && a.vendor && facing>.7 ? 1.25 : 0);
      if(score<best){best=score;nearby=a;}
    }
    if(!nearby || walk.prompt?.key==="G"){this.close();return;}
    if (audio && !held && this.prepared!==nearby.id) {
      this.prepared=nearby.id;
      audio.prepareLocal(nearby.id);
    }
    walk.prompt={key:"F",text:held?"Say goodbye":"Talk to "+nearby.name+" · "+nearby.activity};
    if(input.justPressed("KeyF")){
      if(held){this.close();return;}
      this.talking=nearby;
      this.say(nearby,0,audio);
    }else if(held){
      if(input.justPressed("Digit1"))this.say(held,1,audio);
      else if(input.justPressed("Digit2"))this.say(held,2,audio);
    }
  }

  pose(a:Local){return a.role*8+(this.talking===a?5:a.path.length?0:a.routine.visits[a.visit].pose);}
}
