import {Group,Mesh,Vector3,type BufferGeometry} from "three";
import {Batch} from "./landmarkKit";
import {
  black,chrome,coat,leather,rectZ,RoverDecals,roverGlass,roverPaint,wheelArt,wheelRing,
} from "./roverArt";
import {BUGGY_AXLES,BUGGY_EYE,BUGGY_HELM,BUGGY_SEAT,BUGGY_WHEEL_RADIUS,buggyShell} from "./roverBuggy";
import {PATROL_AXLES,PATROL_EYE,PATROL_HELM,PATROL_SEAT,PATROL_WHEEL_RADIUS,patrolShell} from "./roverPatrol";

export type RoverKind="patrol"|"buggy";

/** Ground at y=0, nose toward -Z. Wheel groups move independently around their axle centres. */
export function roverModel(kind:RoverKind){
  const buggy=kind==="buggy",group=new Group(),steering=new Group();
  const body=new Batch(),details=new Batch(),frontGlass=new Batch(),sideGlass=new Batch(),steeringBatch=new Batch();
  const decals=new RoverDecals(),material=roverPaint(),windshield=roverGlass(buggy?.15:.22),window=roverGlass(.58);
  const position=buggy?BUGGY_SEAT:PATROL_SEAT,eye=new Vector3(...(buggy?BUGGY_EYE:PATROL_EYE)),seat=new Vector3(...position);
  const helm=buggy?BUGGY_HELM:PATROL_HELM,axles=buggy?BUGGY_AXLES:PATROL_AXLES,track=buggy?.815:.865;
  const wheelRadius=buggy?BUGGY_WHEEL_RADIUS:PATROL_WHEEL_RADIUS,tyreHalf=buggy?.183:.143,radius=buggy?2.14:2.85;

  group.name=buggy?"Dune Explorer 07":"Nissan Patrol Y63";
  if(buggy)buggyShell(body,details,frontGlass,decals);
  else patrolShell(body,details,frontGlass,sideGlass,decals);

  const geometry=new Set<BufferGeometry>();
  const add=(batch:Batch,name:string,mat=material,order=0)=>{
    const m=batch.mesh(name,mat);
    m.matrixAutoUpdate=false;m.renderOrder=order;
    geometry.add(m.geometry);group.add(m);
  };
  add(body,"Painted shell and cockpit");
  add(details,"Exterior and cockpit fittings");
  const wind=frontGlass.mesh(buggy?"Clear wind deflector":"Curved windshield",windshield);
  wind.renderOrder=11;
  geometry.add(wind.geometry);group.add(wind);
  if(!buggy){
    const tint=sideGlass.mesh("Tinted side and rear windows",window);
    tint.renderOrder=10;
    geometry.add(tint.geometry);group.add(tint);
  }

  const left=wheelArt(wheelRadius,tyreHalf,-1,buggy,material),right=wheelArt(wheelRadius,tyreHalf,1,buggy,material);
  const wheels=[left,right,left.clone(true),right.clone(true)];
  for(let i=0;i<4;i++){
    const w=wheels[i];
    w.name=["Front left","Front right","Rear left","Rear right"][i];
    const axleTrack=!buggy&&i>=2?.8625:track;
    w.position.set(i%2===0?-axleTrack:axleTrack,wheelRadius,axles[i>>1]);
    w.traverse(o=>{if(o instanceof Mesh)geometry.add(o.geometry);});
    group.add(w);
  }
  // The wheel is steered in its own raked plane so the driver's grip can track the rim.
  const steerMount=new Group();
  steerMount.position.set(helm.x,helm.y,helm.z);
  steerMount.rotation.x=-helm.rake;
  wheelRing(steeringBatch,"z",[0,0,0],helm.radius,buggy?.022:.019,leather(0x2a2e2d),32,buggy?.88:1);
  for(const side of [-1,1]){
    steeringBatch.beam([side*.132,.069,0],[side*.038,.027,-.014],.021,black,8);
    steeringBatch.beam([side*.142,.071,.011],[side*.058,.036,.013],.008,chrome,6);
  }
  steeringBatch.beam([0,-.154,.001],[0,-.029,-.005],.026,black,9);
  steeringBatch.face(rectZ(0,-.013,.024,.132,.107),black,[0,0,1]);
  steeringBatch.face(rectZ(0,-.012,.029,.043,.035),buggy?coat(0xb9734d):chrome,[0,0,1]);
  if(buggy)steeringBatch.beam([-.022,.138,.016],[.022,.138,.016],.009,coat(0xda8c50),6);
  const wheel=steeringBatch.mesh("Steering wheel",material);
  geometry.add(wheel.geometry);
  steering.add(wheel);
  steerMount.add(steering);
  group.add(steerMount);
  const labels=decals.mesh();
  if(labels)group.add(labels.mesh);

  const steeringWheel={
    x:helm.x-seat.x,y:helm.y-seat.y,z:helm.z-seat.z,rake:helm.rake,radius:helm.radius,
  };
  return {group,wheels,seat,eye,radius,wheelRadius,steering,steeringWheel,dispose(){
    group.removeFromParent();
    for(const g of geometry)g.dispose();
    labels?.dispose();
    material.dispose();windshield.dispose();window.dispose();
    group.clear();
  }};
}
