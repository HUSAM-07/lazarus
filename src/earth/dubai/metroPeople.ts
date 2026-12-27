import {
  Color, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Quaternion, Vector3,
  type PerspectiveCamera,
} from "three";
import { STRIDE } from "../street/body";
import { Crowd } from "../street/mesh";
import { DUBAI_PERSON, visitorScale } from "./face";
import { figure } from "./figure";
import { figureMaterial } from "./figureMaterial";
import { Batch, landmarkMaterial, skin, type P2 } from "./landmarkKit";
import { noise } from "./layout";
import { LAST, PITCH } from "./metroLine";
import { bodyMotion, motionLayout } from "./motion";

export interface MetroPeopleTrain {
  cars: Group[];
  direction: 1 | -1;
  /** Station index, or -1 between stations. */
  stop: number;
  /** Seconds since arriving at the station. */
  dwell: number;
  /** Fractional door opening. */
  doors: number;
}

const tau = 2 * Math.PI;
const maxPeople = 54;
const armSlots = 512;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => { const t=clamp(value); return t*t*(3-2*t); };
const angleTo = (a: number, b: number) => Math.atan2(Math.sin(b-a),Math.cos(b-a));

type Point = readonly [x:number,z:number];
type Spot = { p: Point; face: number; seat: boolean };
const spots: Spot[] = [
  // The left-hand seat at z = -2.15 is reserved for a scheduled worker.
  { p:[-1.13,2.75], face:0, seat:true },
  { p:[1.13,-2.07], face:Math.PI, seat:true },
  { p:[-1.13,1.82], face:0, seat:true },
  { p:[1.13,2.09], face:Math.PI, seat:true },
  { p:[-1.13,-1.14], face:0, seat:true },
  { p:[1.13,-1.13], face:Math.PI, seat:true },
  { p:[.68,-5.40], face:.14, seat:false },
  { p:[.67,5.67], face:-.19, seat:false },
];

interface Person {
  readonly serial: number;
  readonly id: number;
  readonly seed: number;
  readonly stride: number;
  readonly bag: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  turn: number;
  phase: number;
  walk: number;
  seated: number;
  holding: number;
  pose: number;
  distance: number;
}

interface Journey {
  readonly way: Point[];
  readonly legs: number[];
  readonly length: number;
  readonly speed: number;
  readonly duration: number;
}
function journey(way:Point[],speed:number): Journey {
  const legs=way.slice(1).map((p,i)=>Math.hypot(p[0]-way[i][0],p[1]-way[i][1]));
  const length=legs.reduce((a,b)=>a+b,0);
  return {way,legs,length,speed,duration:length/speed};
}

interface Trip {
  person: Person;
  destination: number;
  spot: Spot;
}
interface Boarding {
  trip: Trip;
  path: Journey;
  start: number;
  yaw: number;
  /** Stop beside the closed door if the platform edge is still blocked. */
  threshold: number;
  waiting?: Queue;
  settling?: { elapsed: number; since: number };
}
interface Leaving {
  trip: Trip;
  path: Journey;
  start: number;
  threshold: number;
  posted: boolean;
}
interface CarFlow {
  seats: (Trip|undefined)[];
  boards: Boarding[];
  leaves: Leaving[];
}
interface TrainFlow {
  cars: CarFlow[];
  stop: number;
  dwell: number;
  visits: number;
}

interface Queue {
  person: Person;
  side: 1 | -1;
  door: number;
  car: number;
  p: Point;
  path: Journey;
  start: number;
  used: boolean;
}
interface StationWalk {
  person: Person;
  path: Journey;
  start: number;
  /** Commuters leaving a train go to a lift once. */
  repeat: boolean;
}
interface Station {
  index: number;
  group: Group;
  age: number;
  queues: Queue[];
  walks: StationWalk[];
}


function bagGeometry() {
  const b=new Batch(), fabric=skin(0xb8b4ad),side=skin(0x79746c),trim=skin(0x4b4843);
  const foot:P2[]=[[-.253,-.14],[-.227,-.182],[-.096,-.182],[-.052,-.137],[-.052,.137],[-.096,.182],[-.227,.182],[-.253,.140]];
  const middle:P2[]=foot.map(([x,z])=>[x*1.045,z*1.04]);
  const lid:P2[]=foot.map(([x,z])=>[x*.937-.01,z*.72]);
  b.loft(foot,middle,.855,1.145,fabric);
  b.loft(middle,lid,1.145,1.365,fabric,side);
  b.box(-.25,0,.073,.247,.916,1.092,side);
  b.beam([-.286,1.081,-.114],[-.286,1.081,.114],.009,trim,4);
  b.box(-.292,.074,.02,.023,1.05,1.085,skin(0xb1ad98,2));
  for(const v of [-1,1]){
    b.beam([-.101,1.329,v*.099],[.074,1.329,v*.137],.025,trim,5);
    b.beam([.074,1.329,v*.137],[.109,1.207,v*.152],.025,trim,5);
    b.beam([.109,1.207,v*.152],[.075,1.04,v*.161],.025,trim,5);
  }
  return b;
}

export function createMetroPeople() {
  const group=new Group();
  group.name="Dubai Metro commuters";
  // Server-side tests can inspect the API without loading portrait or wardrobe textures.
  if(typeof document==="undefined")return {group,update:(_dt:number,_platform:Group|undefined,_stationIndex:number,_trains:readonly MetroPeopleTrain[],_riding:number,_camera?:PerspectiveCamera)=>{},dispose(){}};
  const high=figure(false), simple=figure(true);
  const hiMaterial=figureMaterial(false,true), lowMaterial=figureMaterial(true,true);
  const layout={...DUBAI_PERSON,...motionLayout};
  const near=new Crowd(high,hiMaterial,8,layout,"Metro commuters around the player");
  const mid=new Crowd(simple,lowMaterial,maxPeople,layout,"Metro platform and carriage commuters");
  const bagMaterial=landmarkMaterial();
  const bagMesh=bagGeometry().mesh("Metro backpack geometry",bagMaterial);
  const bags=new InstancedMesh(bagMesh.geometry,bagMaterial,26);
  bags.instanceMatrix.setUsage(DynamicDrawUsage);
  bags.name="Commuter work bags";
  bags.count=0;
  bags.frustumCulled=false;
  group.add(near.mesh,mid.mesh,bags);
  const motion=bodyMotion(visitorScale,armSlots);
  const trainFlows:TrainFlow[]=[];
  const visible:Person[]=[];
  const inverse=new Matrix4(),propMatrix=new Matrix4();
  const tmp=new Vector3(), propPosition=new Vector3(), propScale=new Vector3();
  const up=new Vector3(0,1,0), propRotation=new Quaternion();
  const packDyes=[0x818991,0x9494a1,0xa5947e,0x829a90,0x9b887d].map(c=>new Color(c));
  let station:Station|undefined,clock=0,serial=0,hour=9;
  // Choose an itinerary just once at boarding. Rush hour sends commuters
  // towards the office districts in the morning and residential stops later.
  const offices=[6,9,10,11,13,18,19,21],homes=[2,3,4,7,8,15,17,20,21],shops=[1,5,6,9,12,16,20,21];
  function destination(stop:number,direction:1|-1,seed:number){
    const hubs=hour>=6&&hour<11?offices:hour>=16&&hour<20?homes:shops;
    const ahead=hubs.filter(s=>(s-stop)*direction>0&&(s-stop)*direction<=10);
    if(seed<.64&&ahead.length)return ahead[Math.floor(seed/.64*ahead.length)];
    return Math.max(0,Math.min(LAST,stop+direction*(1+Math.floor(seed*7))));
  }
  let elapsed=0,viewCamera:PerspectiveCamera|undefined;
  const eye=new Vector3(), forward=new Vector3();
  let fov=0, range=0;

  function person(seedBase:number,variation:number):Person {
    const seed=noise(seedBase,variation,499);
    const id=(seedBase*5+variation*3)%8;
    return {
      serial:serial++,id,seed,stride:(STRIDE+.13*(seed-.5))*visitorScale[id],
      bag:seed>.59?Math.floor(noise(seedBase,variation,500)*packDyes.length):-1,
      x:0,y:0,z:0,yaw:NaN,turn:0,phase:seed*tau,walk:0,seated:0,holding:0,pose:0,distance:Infinity,
    };
  }

  function initialiseTrain(train:MetroPeopleTrain,index:number):TrainFlow {
    const origin=train.stop<0?(train.direction===1?0:LAST):train.stop;
    return {stop:-1,dwell:0,visits:0,cars:train.cars.map((_,car)=>{
      const seats=spots.map((spot,j)=>{
        const seed=noise(index*27+car,j,123);
        if(j>3&&seed>.40)return undefined;
        return {person:person(913+car*29+j*5,index*3),destination:destination(origin,train.direction,seed),spot};
      });
      return {seats,boards:[],leaves:[]};
    })};
  }

  function queueFor(s: Station, side:1|-1, car:number, door:number, generation:number, initial:boolean) {
    const a=person(881+s.index*1109+car*39+door*5,generation*17+(side===1?4:11));
    const z=side*((car-2)*PITCH+door*4.5)+(a.seed-.5)*1.16;
    const exit=z<0?-1:1;
    const lane=side*(.83+.46*a.seed);
    const p:Point=[side*(2.71+.58*a.seed),z];
    const path=journey([[lane,exit*43.7],[lane,exit*39.3],[lane,z+exit*.83],p],1.12+.28*a.seed);
    const start=initial&&a.seed<.78?-path.duration-2:s.age-(initial?path.duration*a.seed:0);
    return {person:a,side,car,door,p,path,start,used:false};
  }

  function stationFor(platform:Group,index:number):Station {
    const s:Station={group:platform,index,age:0,queues:[],walks:[]};
    for(const side of [1,-1] as const){
      if(index===0&&side<0||index===LAST&&side>0)continue;
      for(let car=0;car<5;car++)for(const door of [-1,1])s.queues.push(queueFor(s,side,car,door,0,true));
    }
    for(let i=0;i<5;i++){
      const a=person(528+index*147+i*12,7),sign=i%2?1:-1,lane=(i-2)*.31;
      const path=journey([[lane*.66,-43.8*sign],[lane,-37*sign],[lane,36.6*sign],[lane*.4,43.8*sign]],.99+.48*a.seed);
      s.walks.push({person:a,path,start:-path.duration*(.10+i*.18),repeat:true});
    }
    return s;
  }

  function toCar(p:Point,platform:Group,car:Group):Point {
    tmp.set(p[0],0,p[1]).applyMatrix4(platform.matrixWorld);
    inverse.copy(car.matrixWorld).invert();
    tmp.applyMatrix4(inverse);
    return [tmp.x,tmp.z];
  }

  function schedule(train:MetroPeopleTrain,run:TrainFlow,here:Station|undefined,index:number) {
    const hub=train.stop===0||train.stop===1||train.stop===5||train.stop===6||train.stop===9||
      train.stop===12||train.stop===16||train.stop===20||train.stop===LAST;
    const originating=train.stop===(train.direction===1?0:LAST);
    const terminating=train.stop===(train.direction===1?LAST:0);
    run.visits++;
    for(let i=0;i<run.cars.length;i++){
      const c=run.cars[i], car=train.cars[i];
      c.boards.length=c.leaves.length=0;
      if(!car)continue;
      // Players can enter after the train has already arrived at its origin.
      // Model the people who took seats before the time jump into that scene.
      if(originating)for(let j=0;j<(i===2?6:4);j++){
        const traveler=c.seats[j]?.person??person(1234+run.visits*91+i*37+j*23,index*13+train.stop);
        c.seats[j]={person:traveler,spot:spots[j],destination:destination(train.stop,train.direction,traveler.seed)};
      }
      // On a time skip, refill seats vacated at intermediate stations.
      // Keep everyone still heading to their stop on the same train.
      if(!originating&&!terminating)for(let j=0;j<c.seats.length;j++){
        const trip=c.seats[j];
        if(!trip||(trip.destination-train.stop)*train.direction>=0)continue;
        const rider=person(1701+train.stop*47+i*27+j*13,run.visits+index);
        c.seats[j]={person:rider,spot:spots[j],destination:destination(train.stop,train.direction,rider.seed)};
      }
      const wantsOff=(trip:Trip)=>terminating||!originating&&trip.destination===train.stop;
      const off=c.seats.filter((t):t is Trip=>!!t&&wantsOff(t));
      if(!originating&&!off.length&&(i===2&&hub||i===run.visits%5)){
        const t=c.seats.find((t):t is Trip=>!!t&&t.spot.seat&&t.person.seed<.8);
        if(t)off.push(t);
      }

      const release=[.9,.9];
      for(const t of off){
        const spot=c.seats.indexOf(t);
        const door=t.spot.p[1]<0?-1:1, di=door>0?1:0, z=door*4.5-.27;
        const pace=1.21+.23*t.person.seed;
        const path=journey([t.spot.p,[.22,t.spot.p[1]],[.22,z],[-1.10,z],[-2.87,z]],pace);
        const threshold=path.duration-1.77/pace;
        const start=Math.max(.29,release[di]-threshold+.31);
        c.leaves.push({trip:t,path,start,threshold,posted:false});
        release[di]=start+path.duration;
        c.seats[spot]=undefined;
      }
      if(terminating)continue;

      // Start from the clear side of each doorway so alighting passengers pass first.
      const boarded=[0,0];
      const desired=(hub?7:5)+(hour>=6&&hour<11||hour>=16&&hour<20?1:hour<6?-2:0);
      let load=c.seats.filter(Boolean).length;
      for(let j=0;j<c.seats.length&&load<desired;j++){
        if(c.seats[j])continue;
        const spot=spots[j], door=spot.p[1]<0?-1:1, di=door>0?1:0;
        const wait=here?.queues.find(q=>q.side===train.direction&&q.car===i&&q.door===door&&!q.used&&q.start+q.path.duration<=here.age);
        if(here&&!wait){
          if(boarded[di]||release[di]>9.5)continue;
          // A quiet platform occasionally sends one person from further down the waiting area.
          if(noise(run.visits,i*27+j,index)>.24)continue;
        }
        if(boarded[di]>=1)continue;
        const commuter=wait?.person??person(2869+run.visits*56+i*33+j*17+index*149,train.stop+8);
        const z=door*4.5+.31;
        const from=wait&&here?toCar(wait.p,here.group,car):[-2.7,z+.32] as const;
        const pace=1.20+.21*commuter.seed;
        const boardWay:Point[]=[from,[-1.94,z],[-1.24,z],[-.36,z],[-.36,spot.p[1]],spot.p];
        const path=journey(boardWay,pace);
        const earliest=Math.max(2.1,release[di]+.45)+commuter.seed*.8;
        const start=Math.min(earliest,14.82-path.duration);
        if(start<release[di]-.50||start<1.32)continue;
        if(wait)wait.used=true;
        const trip:Trip={person:commuter,spot,destination:destination(train.stop,train.direction,commuter.seed)};
        boarded[di]++;
        load++;
        c.seats[j]=trip;
        c.boards.push({trip,path,start,waiting:wait,yaw:Math.atan2(from[1]-z,-1.94-from[0]),
          threshold:path.legs[0]/pace});
      }
    }
  }

  function render(a:Person,space:Group,x:number,z:number,yaw:number,walk:number,phase:number,sit:number,hold:number,pose:number) {
    const m=space.matrixWorld.elements;
    a.x=m[0]*x+m[8]*z+m[12];a.y=m[1]*x+m[9]*z+m[13]+.02;a.z=m[2]*x+m[10]*z+m[14];
    const dx=a.x-eye.x,dz=a.z-eye.z,dy=a.y+.83-eye.y,d=dx*dx+dy*dy+dz*dz;
    if(d>range*range)return;
    if(viewCamera&&d>2.2**2&&forward.x*dx+forward.y*dy+forward.z*dz<Math.sqrt(d)*fov-2.6)return;
    const lx=Math.cos(yaw),lz=-Math.sin(yaw);
    const face=Math.atan2(-(m[2]*lx+m[10]*lz),m[0]*lx+m[8]*lz);
    if(!Number.isFinite(a.yaw))a.yaw=face;
    const deviation=angleTo(a.yaw,face);
    a.yaw+=deviation*(1-Math.exp(-elapsed*9.3));
    a.turn+=(Math.max(-.35,Math.min(.35,deviation))-a.turn)*(1-Math.exp(-elapsed*7));
    a.walk+=(walk-a.walk)*(1-Math.exp(-elapsed*13.2));
    a.phase=phase;
    a.seated=sit;a.holding+=(hold-a.holding)*(1-Math.exp(-elapsed*4.2));a.pose=pose;a.distance=d;
    visible.push(a);
  }

  function onPath(a:Person,space:Group,path:Journey,t:number,endingFace:number,seatIn=0,seatOut=0) {
    const walked=clamp(t/path.duration)*path.length;
    let remaining=walked, j=0;
    while(j<path.legs.length-1&&remaining>path.legs[j]){remaining-=path.legs[j];j++;}
    const start=path.way[j],end=path.way[j+1],u=clamp(remaining/Math.max(.001,path.legs[j]));
    const x=start[0]+(end[0]-start[0])*u,z=start[1]+(end[1]-start[1])*u;
    const direction=Math.atan2(start[1]-end[1],end[0]-start[0]);
    const blend=ease((t-path.duration+.42)/.45);
    const yaw=direction+angleTo(direction,endingFace)*blend;
    const gait=clamp(path.speed/.93)*ease(t/.28)*ease((path.duration-t)/.24);
    render(a,space,x,z,yaw,gait,(walked/a.stride+a.seed)*tau,seatIn+seatOut,0,0);
  }

  function sendToLift(t:Leaving,car:Group,s:Station,time:number) {
    t.posted=true;
    const p=t.path.way[t.path.way.length-1];
    tmp.set(p[0],0,p[1]).applyMatrix4(car.matrixWorld);
    inverse.copy(s.group.matrixWorld).invert();
    tmp.applyMatrix4(inverse);
    const from:Point=[tmp.x,tmp.z];
    const direction=tmp.z>0?1:-1, side=tmp.x>0?1:-1;
    const lane=side*(.72+t.trip.person.seed*.64);
    const path=journey([from,[lane,from[1]+direction*.91],[lane,39.5*direction],[lane*.37,43.8*direction]],1.12+t.trip.person.seed*.23);
    s.walks.push({person:t.trip.person,path,start:s.age-Math.max(0,time-t.path.duration),repeat:false});
  }

  function depart(train:MetroPeopleTrain,run:TrainFlow,here:Station|undefined) {
    const terminating=run.stop===(train.direction===1?LAST:0);
    for(const [i,c] of run.cars.entries()){
      for(let j=c.boards.length-1;j>=0;j--){
        const b=c.boards[j],t=run.dwell-b.start;
        if(t<b.threshold+.58/b.path.speed){
          const seat=c.seats.indexOf(b.trip);
          if(seat>=0)c.seats[seat]=undefined;
          if(b.waiting)b.waiting.used=false;
          c.boards.splice(j,1);
        }else if(t<b.path.duration+.55)b.settling={elapsed:t,since:clock};
      }
      for(const e of c.leaves){
        if(e.posted)continue;
        const spent=run.dwell-e.start-(e.trip.spot.seat?.56:0);
        if(terminating||spent>=e.threshold+.56/e.path.speed){
          if(here&&train.cars[i])sendToLift(e,train.cars[i],here,spent);
          continue;
        }
        const was=spots.indexOf(e.trip.spot);
        const to=c.seats[was]?c.seats.indexOf(undefined):was;
        if(to>=0)c.seats[to]={...e.trip,spot:spots[to]};
      }
      c.leaves.length=0;
    }
  }

  function renderTrain(train:MetroPeopleTrain,run:TrainFlow,here:Station|undefined,riding:boolean) {
    for(let i=0;i<run.cars.length;i++){
      const c=run.cars[i],car=train.cars[i];
      if(!car)continue;
      const m=car.matrixWorld.elements, dx=m[12]-eye.x,dy=m[13]-eye.y,dz=m[14]-eye.z;
      if(dx*dx+dy*dy+dz*dz>(range+12)**2)continue;
      const stopped=train.stop!==-1;
      const active=stopped&&run.stop===train.stop;
      const bouncy=stopped?.79:.93+.07*Math.sin(clock*3.2+i*.7);
      for(const t of c.seats){
        if(!t)continue;
        const b=c.boards.find(b=>b.trip===t&&(active||b.settling));
        const p=t.person,{spot}=t;
        if(b){
          let t0=b.settling?b.settling.elapsed+clock-b.settling.since:train.dwell-b.start;
          if(train.doors<.73&&train.dwell<2)t0=Math.min(t0,b.threshold);
          if(t0<=0){
            const start=b.path.way[0];
            render(p,car,start[0],start[1],b.yaw,0,p.phase,0,0,p.seed>.69?1:0);
            continue;
          }
          if(t0<b.path.duration+.58){
            onPath(p,car,b.path,t0,spot.face,spot.seat?ease((t0-b.path.duration+.14)/.64):0);
            continue;
          }
        }
        const phone=p.seed>.64&&Math.sin(clock*.26+p.seed*28)>-.45;
        render(p,car,spot.p[0],spot.p[1],spot.face,0,p.phase,Number(spot.seat),
          !spot.seat?bouncy:0,phone?1:0);
      }
      if(active)for(const e of c.leaves){
        let t=train.dwell-e.start;
        const p=e.trip.person;
        if(e.posted)continue;
        if(train.doors<.73&&train.dwell<2)t=Math.min(t,e.threshold);
        const unseat=e.trip.spot.seat?.56:0;
        if(t<0){
          const {p:seat,face}=e.trip.spot;
          render(p,car,seat[0],seat[1],face,0,p.phase,e.trip.spot.seat?1:0,0,0);
        }else if(t<e.path.duration+unseat){
          const tail=e.path.way.at(-1)!;
          onPath(p,car,e.path,t-unseat,tail[1]<0?Math.PI-.2:Math.PI+.2,0,
            e.trip.spot.seat?1-ease(t/unseat):0);
        }else if(here)sendToLift(e,car,here,t-unseat);
        else if(riding&&t<e.path.duration+unseat+2.6){
          const tail=e.path.way.at(-1)!;
          render(p,car,tail[0]-.31*(t-e.path.duration-unseat),tail[1],Math.PI,.41,p.phase,0,0,0);
        }
      }
    }
  }

  function renderStation(s:Station,trains:readonly MetroPeopleTrain[]) {
    for(let i=0;i<s.queues.length;i++){
      const q=s.queues[i], active=trains.some(t=>t.stop===s.index&&t.direction===q.side);
      if(q.used&&!active){
        s.queues[i]=queueFor(s,q.side,q.car,q.door,q.person.serial+1,false);
        continue;
      }
      if(q.used)continue;
      const t=s.age-q.start;
      const a=q.person, face=q.side===1?0:Math.PI;
      if(t<q.path.duration)onPath(a,s.group,q.path,t,face);
      else {
        const check=a.seed>.48&&Math.sin(clock*.39+q.car*7+a.seed*11)>.14;
        const inspect=(.05+.3*a.seed)*Math.sin(clock*.62+a.seed*24);
        render(a,s.group,q.p[0],q.p[1],face+inspect,0,a.phase,0,0,check?1:0);
      }
    }

    for(let i=s.walks.length-1;i>=0;i--){
      const walk=s.walks[i];
      let t=s.age-walk.start;
      if(walk.repeat)t%=walk.path.duration+6.7;
      else if(t>walk.path.duration){s.walks.splice(i,1);continue;}
      if(t>=0&&t<walk.path.duration){
        const end=walk.path.way.at(-1)!;
        onPath(walk.person,s.group,walk.path,t,end[1]>0?-Math.PI/2:Math.PI/2);
      }
    }
  }

  function draw() {
    visible.sort((a,b)=>a.distance-b.distance);
    near.open();mid.open();bags.count=0;
    for(const a of visible){
      if(near.count+mid.count>=maxPeople)break;
      const batch=a.distance<11.3**2&&near.count<near.most?near:mid;
      const i=batch.next();
      if(i<0)break;
      const d=batch.data,t=clock+34*a.seed;
      const blink=(t+a.seed*19)%(3.9+a.seed*4.3);
      d[i]=a.x;d[i+1]=a.y;d[i+2]=a.z;d[i+3]=a.yaw;
      d[i+4]=a.phase%tau;d[i+5]=a.walk;d[i+6]=a.seed;d[i+7]=a.pose;
      d[i+8]=a.id;d[i+9]=0;d[i+10]=0;d[i+11]=.035+a.seed*.07;
      d[i+12]=a.turn*.64+(.071+.03*a.seed)*Math.sin(t*.71);
      d[i+13]=-.048*a.seated+.022*Math.sin(t*.91);
      d[i+14]=.31+a.holding*.17;d[i+15]=Math.max(0,1-Math.abs(blink-.082)/.082);
      motion(d,i+16,a,a.pose,clock,elapsed,a.serial%armSlots);
      if(a.seated){
        const sit=a.seated;
        for(const k of [i+16,i+20]){
          d[k]+=sit*(1.34-d[k]);d[k+1]+=sit*(-1.56-d[k+1]);d[k+2]+=sit*(.21-d[k+2]);
        }
        d[i+32]+=sit*(.415-d[i+32]);
        d[i+35]+=sit*(.06+.015*Math.sin(t*1.2)-d[i+35]);
        if(!a.pose)for(const k of [i+24,i+28]){
          d[k]+=.44*sit;d[k+1]+=.24*sit;d[k+2]+=.043*sit;
        }
      }
      if(a.holding){
        const k=i+(a.seed>.48?24:28), grip=a.holding;
        d[k]+=grip*(1.70+.025*Math.sin(t*3.1)-d[k]);
        d[k+1]+=grip*(.53-d[k+1]);d[k+2]+=grip*(.07-d[k+2]);d[k+3]+=grip*(.13-d[k+3]);
        d[i+35]+=.027*Math.sin(t*2.2)*grip;
      }
      if(a.bag>=0&&a.distance<28**2&&bags.count<bags.instanceMatrix.count){
        const scale=visitorScale[a.id];
        const lap=.46*a.seated;
        propPosition.set(a.x+lap*Math.cos(a.yaw),a.y-.016-.096*a.seated+.016*Math.sin(a.phase)*a.walk,a.z-lap*Math.sin(a.yaw));
        propRotation.setFromAxisAngle(up,a.yaw);
        propScale.setScalar(scale*(1-.22*a.seated));
        propMatrix.compose(propPosition,propRotation,propScale);
        bags.setMatrixAt(bags.count,propMatrix);
        bags.setColorAt(bags.count,packDyes[a.bag]);
        bags.count++;
      }
    }
    if(bags.count)bags.instanceMatrix.needsUpdate=true;
    if(bags.instanceColor&&bags.count)bags.instanceColor.needsUpdate=true;
    bags.visible=bags.count>0;
    near.flush();
    mid.flush();
  }

  function update(dt:number,platform:Group|undefined,stationIndex:number,trains:readonly MetroPeopleTrain[],riding:number,camera?:PerspectiveCamera,minute=540) {
    hour=minute/60;
    const step=Number.isFinite(dt)?Math.max(0,dt):0;
    elapsed=Math.min(.095,step);
    clock+=step;
    if(platform&&stationIndex>=0){
      platform.updateWorldMatrix(true,false);
      if(station?.group!==platform||station.index!==stationIndex)station=stationFor(platform,stationIndex);
      station.age+=step;
    }else station=undefined;

    visible.length=0;
    viewCamera=camera;
    const riddenCar=riding>=0?trains[riding]?.cars[2]:undefined;
    let anchor=riddenCar??platform;
    if(camera){
      camera.updateWorldMatrix(true,false);
      eye.setFromMatrixPosition(camera.matrixWorld);
      camera.getWorldDirection(forward);
      const lens=camera.projectionMatrix.elements;
      fov=1/Math.hypot(1,1/lens[0],1/lens[5]);
      if(!anchor){
        let distance=85**2;
        for(const train of trains){
          const car=train.cars[2];
          if(!car||car.parent?.visible===false)continue;
          car.updateWorldMatrix(true,false);
          const d=tmp.setFromMatrixPosition(car.matrixWorld).distanceToSquared(eye);
          if(d<distance){distance=d;anchor=car;}
        }
      }
    }else if(anchor){
      anchor.updateWorldMatrix(true,false);
      eye.setFromMatrixPosition(anchor.matrixWorld);
    }
    group.visible=!!anchor;
    range=station?92:riddenCar?31:65;

    for(const [index,train] of trains.entries()){
      let run=trainFlows[index];
      if(!run||run.cars.length!==train.cars.length)run=trainFlows[index]=initialiseTrain(train,index);
      const here=station?.index===train.stop?station:undefined;
      const justArrived=train.stop>=0&&(run.stop!==train.stop||run.dwell>train.dwell+.9);
      if(anchor||justArrived)for(const car of train.cars)car.updateWorldMatrix(true,false);
      if(run.stop>=0&&run.stop!==train.stop)depart(train,run,station?.index===run.stop?station:undefined);
      if(justArrived)schedule(train,run,here,index);
      run.stop=train.stop;
      run.dwell=train.dwell;
      if(anchor&&train.cars[2]?.parent?.visible!==false)renderTrain(train,run,here,riding===index);
    }
    if(station)renderStation(station,trains);
    if(anchor)draw();
  }

  return {group,update,dispose(){
    near.dispose();mid.dispose();high.dispose();simple.dispose();
    hiMaterial.dispose();lowMaterial.dispose();
    bags.geometry.dispose();bags.dispose();bagMaterial.dispose();
    group.removeFromParent();group.clear();
  }};
}
