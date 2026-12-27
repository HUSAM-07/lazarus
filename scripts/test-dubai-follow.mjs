import assert from "node:assert/strict";
import {test} from "node:test";
import {Group, Vector3} from "three";
import {createServer} from "vite";

const server=await createServer({
  configFile:false,
  optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,hmr:false,ws:false,watch:null},
});

const previousDocument=globalThis.document;
const element=()=>({
  children:[],dataset:{},style:{setProperty(){}},textContent:"",
  append(...children){this.children.push(...children);},remove(){},
});
let hud;
globalThis.document={
  createElement:element,
  getElementById:id=>id==="hud"?hud:null,
  createElementNS:()=>({addEventListener(){},removeEventListener(){}}),
};

try{
  const {Workday}=await server.ssrLoadModule("/src/earth/dubai/workday.ts");
  const {Metro}=await server.ssrLoadModule("/src/earth/dubai/metro.ts");
  const {Service,arrival}=await server.ssrLoadModule("/src/earth/dubai/metroSchedule.ts");
  const {FLOOR,STOPS,nearestStation}=await server.ssrLoadModule("/src/earth/dubai/metroLine.ts");
  const {SECONDS_PER_MINUTE}=await server.ssrLoadModule("/src/earth/dubai/commutePlan.ts");
  const delta=1/60;
  const stub=()=>({group:new Group(),dispose(){}});

  // The controllers and timetable are real. Only the character physics, meshes
  // and DOM are replaced so these handoffs can run without WebGL or a browser.
  function fixture(t){
    const ui=element();
    hud=ui;
    const trains=[1,-1].map(direction=>({...stub(),service:new Service(direction)}));
    const metro=new Metro(stub(),trains,stub(),stub(),stub());
    const day=new Workday(metro,{...stub(),lots:[],casters:[]});
    const walk={
      state:"walking",position:new Vector3(),excursion:undefined,
      astro:{camHeading:new Vector3(1,0,0),camPitch:0,velocity:new Vector3()},
      startAt(x,z,_lookX,_lookZ,y=6.22){
        this.state="walking";
        this.position.set(x,y,z);
        this.astro.scripted=false;
      },
      boardExcursion(vehicle){
        vehicle.board();
        assert.ok(vehicle.aboard,"boarding must select a train with open doors");
        this.excursion=vehicle;
        this.state="excursion";
        this.position.copy(vehicle.position);
      },
    };
    t.after(()=>{day.dispose();metro.dispose();});
    day.begin(walk);
    const worker=day.target, trip=worker.trip;
    const controls=()=>ui.children[0].children[2].textContent;
    function seek(seconds){
      day.setTime((trip.start+seconds)/SECONDS_PER_MINUTE);
    }
    function platform(index=trip.from.station){
      metro.enter(walk,index);
      metro.select(trip.k,trip.to.station);
      return walk.position.clone();
    }
    function frame(key="",dt=delta){
      const input={
        look:{x:0,y:0},usePad(){},
        justPressed:code=>code===key,down:(...codes)=>codes.includes(key),
      };
      const ride=walk.excursion;
      metro.run(dt,walk.position);
      day.before(dt,walk,input,true);
      const steered=!!walk.astro.scripted;
      if(ride){
        const exit=ride.tick(dt,input);
        if(exit){
          walk.excursion=undefined;
          walk.startAt(exit.x,exit.z,exit.x,exit.z,exit.y);
        }else walk.position.copy(ride.position);
      }else if(walk.state==="walking")metro.interact(walk,input);
      day.after(walk,input);
      return steered;
    }
    return {metro,day,walk,worker,trip,controls,seek,platform,frame};
  }

  await test("Y hands off and resumes locally without pulling a remote player into the Metro",t=>{
    const {metro,walk,trip,controls,seek,frame}=fixture(t);
    assert.equal(frame("KeyY"),false);
    assert.match(controls(),/Y  Follow/);
    assert.equal(frame("KeyY"),true);
    assert.match(controls(),/Y  Walk yourself/);
    assert.equal(frame("KeyW"),false);
    assert.match(controls(),/Y  Follow/);

    seek(trip.up+1);
    walk.startAt(6100,6300,6100,6299);
    const far=walk.position.clone();
    assert.equal(frame("KeyY"),false);
    assert.match(controls(),/Catch up to follow/);
    assert.equal(metro.platform,-1);
    assert.deepEqual(walk.position.toArray(),far.toArray());
  });

  await test("U reverses the manually selected track and Y rejoins the worker's service",t=>{
    const {metro,walk,trip,controls,seek,platform,frame}=fixture(t);
    platform();
    seek(trip.board-1.5);
    frame();
    frame("KeyU");
    assert.equal(metro.service.direction,-trip.k);
    assert.match(controls(),/Y  Follow/);

    frame("KeyY");
    assert.equal(metro.service.direction,trip.k);
    assert.equal(metro.destination,trip.to.station);
    assert.match(controls(),/Y  Walk yourself/);

    seek(trip.board+1.32);
    frame();
    assert.equal(walk.excursion,metro);
    assert.ok(metro.aboard);
    assert.equal(metro.service.state.stop,trip.from.station);
  });

  await test("H leaves an unrelated platform intact and advances a valid guided platform",t=>{
    const {metro,day,walk,trip,seek,platform,frame}=fixture(t);
    const unrelated=trip.from.station+3;
    const before=platform(unrelated);
    seek(trip.up+1);
    const time=day.minute;
    frame("KeyH");
    assert.equal(metro.platform,unrelated);
    assert.equal(nearestStation(walk.position),unrelated);
    assert.deepEqual(walk.position.toArray(),before.toArray());
    assert.ok(day.minute>=time&&day.minute-time<.1,"an invalid skip must leave the timetable in place");

    platform();
    seek(trip.up+1);
    frame("KeyH");
    assert.equal(metro.platform,trip.from.station);
    assert.equal(nearestStation(walk.position),trip.from.station);
    assert.ok(day.target.t>=trip.board-1.55,"H should still advance a valid guided journey");
  });

  for(const drift of [-1.1,1.1])await test(`manual G and guided Y keep the commuter aboard across ${drift}s of dwell drift`,t=>{
    const {metro,walk,worker,trip,controls,seek,platform,frame}=fixture(t);
    platform();
    seek(trip.board+3.7);
    metro.service.seek(arrival(trip.from.station,trip.k)+3.7+drift);
    assert.ok(metro.service.ready(trip.from.station));
    assert.ok(Math.abs(metro.service.time-worker.trainTime-drift)<1e-8);

    frame("KeyG");
    assert.equal(walk.excursion,metro);
    assert.ok(metro.aboard&&worker.visible,"the worker remains visible when the player boards the same service");
    frame("KeyY");
    assert.match(controls(),/Y  Walk yourself/);

    frame("Space");
    frame("",2);
    assert.equal(metro.service.state.stop,-1);
    assert.equal(worker.stage,"train");
    assert.ok(worker.visible,"the worker must stay aboard as the train departs");
    assert.ok(walk.position.distanceTo(new Vector3(worker.x,worker.y,worker.z))<3.5,"the worker follows the ridden train");

    frame("KeyT");
    assert.equal(walk.excursion,undefined);
    assert.equal(walk.state,"walking");
    assert.equal(metro.platform,trip.to.station);
    assert.equal(nearestStation(walk.position),trip.to.station);
    assert.equal(walk.position.y,FLOOR);
  });
}finally{
  if(previousDocument===undefined)delete globalThis.document;
  else globalThis.document=previousDocument;
  await server.close();
}
