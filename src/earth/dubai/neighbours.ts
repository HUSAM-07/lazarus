import type { Vector3 } from "three";
import type { EarthWalk } from "../walk";
import type { StreetDialogue } from "../square/dialogue";
import type { StreetAudio } from "../../audio/street";
import type { Input } from "../../engine/input";
import { STRIDE } from "../street/body";
import { COURTS, STORES } from "./sites";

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

type Stop = [x:number,z:number,wait:number,pose:number,activity:string];
function resident(id:number) {
  const i=id>>1, vendor=id%2===0, shop=STORES[i], person=locals[i], side=i%2?1:-1;
  const route:Stop[]=vendor ? [
    [0,-6.58,6+i,4,"At the till"],[1.65,-6.6,3+i,4,"Checking stock"],
    [.2,-6.58,8,2,"Serving"],[-1.6,-6.7,3,4,"Packing an order"]
  ] : [
    [-side*2,5,6+i,1,["Sketching","Taking a photo","Reading the tide table","Checking pace"][i]],
    [-side*10,5,2,2,"Looking in the window"],[-side*18,5,3,1,"Checking messages"],
    [-side*18,9,1,0,"Turning back"],[side*4,9,5+i,2,"Taking a break"],
    [.78,3,1,0,"Heading inside"],[.78,-1,0,0,"Inside"],[2.2,-3.6,4,5,"At the counter"],[.78,-1,0,0,"Leaving the shop"],[.78,2,0,0,"Leaving the shop"]
  ];
  // The neighbouring shopper uses a parallel lane across the court.
  if(!vendor && side===1) for(let j=0;j<5;j++) route[j][1]+=j<3?1.5:1;
  const [x,z,wait]=route[0];
  return {id,i,vendor,route,x:shop.x+x,z:shop.z+z,y:6.15,stop:0,wait,
    name:vendor?person.owner:person.visitor, visible:true, yaw:vendor?-Math.PI/2:Math.PI/2,
    phase:id*.91,walk:0,role:person.roles[id%2],seed:.129+id*.107,met:false,known:false,
    speed:vendor?.8:i===3?1.88:1.12+.06*i};
}
export type Local=ReturnType<typeof resident>;

export class Neighbours {
  readonly actors=Array.from({length:8},(_,i)=>resident(i));
  private progress=[0,0,0,0];
  private talking?:Local;
  get speaker(){ return this.talking; }
  private panel?:StreetDialogue;
  crowdLevel=0;
  private clock=0;
  private indoors=-1;

  delivery(area:number){
    return this.progress.findIndex((state,i)=>state===1 && (i>>1)===area);
  }

  close(){
    if(this.talking)this.panel?.close();
    this.talking=undefined;
  }
  reset(){
    this.close(); this.progress.fill(0); this.clock=0; this.indoors=-1;
    this.actors.forEach((a,i)=>Object.assign(a,resident(i)));
  }

  private move(a:Local,dt:number,p:Vector3|undefined,step:(x:number,z:number,d:number)=>void){
    const s=STORES[a.i], point=a.route[a.stop];
    let yaw=a.yaw, moving=0;
    const givingWay=p && !a.vendor && Math.abs(p.y-a.y)<1.8 &&
      (p.x-a.x)**2+(p.z-a.z)**2<.85**2 && (p.x-a.x)*(s.x+point[0]-a.x)+(p.z-a.z)*(s.z+point[1]-a.z)>0;
    if((this.talking===a || givingWay) && p)yaw=Math.atan2(a.z-p.z,p.x-a.x);
    else if(a.wait>0){
      a.wait-=dt;
      yaw=a.vendor?-Math.PI/2:a.stop===7?Math.PI/2:a.stop===4?-Math.PI/2:Math.PI*.65;
      if(a.wait<=0)a.stop=(a.stop+1)%a.route.length;
    } else {
      const dx=s.x+point[0]-a.x,dz=s.z+point[1]-a.z,len=Math.hypot(dx,dz);
      yaw=Math.atan2(-dz,dx);
      const travel=Math.min(len,dt*a.speed);
      if(len>0){
        a.x+=dx*travel/len;a.z+=dz*travel/len;
        const last=Math.floor(a.phase/Math.PI);
        a.phase+=travel*2*Math.PI/STRIDE;
        moving=Math.min(1,a.speed/1.25);
        if(p && last!==Math.floor(a.phase/Math.PI)){
          const d=Math.hypot(a.x-p.x,a.z-p.z);
          if(d<9)step(a.x,a.z,d);
        }
      }
      if(len<=travel){
        a.wait=point[2];
        if(!a.wait)a.stop=(a.stop+1)%a.route.length;
      }
    }
    a.walk+=(moving-a.walk)*(1-Math.exp(-dt*14));
    a.yaw+=Math.atan2(Math.sin(yaw-a.yaw),Math.cos(yaw-a.yaw))*(1-Math.exp(-dt*9));
  }

  private say(a:Local,choice:number,audio?:StreetAudio){
    const i=a.i,l=locals[i],state=this.progress[i];
    let line=a.met?(state===2?(a.vendor?l.thanks:l.again):a.vendor?"Welcome back. What can I get you?":"Good to see you again."):a.vendor?l.hello:l.intro;
    a.met=true;
    if(choice===1){
      line=a.vendor?l.answer:l.detail;
      a.known=true;
    }
    if(choice===2){
      if(state===2)line=a.vendor?l.thanks:l.again;
      else if(a.vendor){
        if(state===0){this.progress[i]=1;audio?.coffee();}
        line=l.receive;
      }else if(state===1){
        this.progress[i]=2;
        line=l.finish;
      }else line=l.hint;
    }
    const done=this.progress[i]===2;
    const topic=a.vendor?l.question:l.ask;
    const task=done?"How did it go?":a.vendor?(this.progress[i]===1?"Who’s this for?":l.request):this.progress[i]===1?l.give:l.wish;
    const role=a.vendor?STORES[i].name:l.job;
    this.panel!.local(a.name+" · "+role,line,a,[a.known?"Tell me again":topic,task],this.progress[i]===1?STORES[i].item+" for "+l.visitor:"");
  }

  tick(dt:number,walk:EarthWalk,input:Input,dialogue:StreetDialogue,audio:StreetAudio|undefined,step:(x:number,z:number,d:number)=>void){
    const p=walk.state==="walking"&&!walk.astro.swimming?walk.position:undefined;
    this.panel=dialogue;
    this.crowdLevel=0;
    this.clock+=dt;
    const slow=this.clock>=.25?this.clock:0;
    if(slow)this.clock=0;
    for(const a of this.actors){
      const c=COURTS[a.i>>1];
      const near=p && Math.abs(c.x-p.x)<110 && Math.abs(c.z-p.z)<110;
      if(near||slow)this.move(a,near?dt:slow,near?p:undefined,step);
      if(near)this.crowdLevel+=.28*Math.max(0,1-Math.hypot(p.x-a.x,p.z-a.z)/34);
    }
    if(!p){this.indoors=-1;this.close();return;}
    const room=STORES.findIndex(s=>Math.abs(s.x-p.x)<6.8&&p.z<s.z && p.z>s.z-10 && p.y<10.8);
    if(room!==this.indoors){
      if(room>=0)audio?.doorbell();
      this.indoors=room;
    }
    const held=this.talking;
    let best=Infinity,nearby:Local|undefined;
    for(const a of this.actors){
      if(held && a!==held)continue;
      const dx=a.x-p.x,dz=a.z-p.z,d=Math.hypot(dx,dz);
      if(d>(held?3.65:2.85)||Math.abs(p.y-a.y)>1.24)continue;
      const inside=a.z<STORES[a.i].z;
      if(inside?room!==a.i:room>=0)continue;
      const h=walk.astro.camHeading,facing=(h.x*dx+h.z*dz)/Math.max(.01,d);
      if(!held && facing<.12 && d>1.35)continue;
      const score=d-facing*1.65-(room>=0 && a.vendor && facing>.7 ? 1.25 : 0);
      if(score<best){best=score;nearby=a;}
    }
    if(!nearby || walk.prompt?.key==="G"){this.close();return;}
    walk.prompt={key:"F",text:held?"Say goodbye":"Talk to "+nearby.name};
    if(input.justPressed("KeyF")){
      if(held){this.close();return;}
      this.talking=nearby;
      this.say(nearby,0,audio);
    }else if(held){
      if(input.justPressed("Digit1"))this.say(held,1,audio);
      else if(input.justPressed("Digit2"))this.say(held,2,audio);
    }
  }

  pose(a:Local){return a.role*8+(this.talking===a?5:a.wait>0?a.route[a.stop][3]:0);}
}
