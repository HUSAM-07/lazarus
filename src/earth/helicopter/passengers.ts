import { Object3D, Quaternion, Sphere, Vector3 } from "three";
import { Ground } from "../ground";
import { body, peopleMaterial, PERSON, STRIDE } from "../street/body";
import { Crowd } from "../street/mesh";
import type { SolidBox, Solids } from "../types";
import type { Rooftop } from "../square/rooftop";
import type { Crosswalks } from "../street/crosswalks";
import { Footpaths } from "./footpaths";
import { makePassenger, PassengerJourney } from "./journey";

interface Cabin {
  object: Object3D;
  anchors: { passengers: Object3D[]; cabinDoors: Object3D[] };
  setDoors(open: number): void;
}
type State = "aboard" | "unloading" | "outside" | "boarding";

/** The same six people change from the cabin batch to the walking batch as they cross the sill. */
export class Passengers {
  state: State = "aboard";
  readonly actors=Array.from({length:6},(_,i)=>makePassenger(i));
  private roof?:Rooftop;
  private crosswalks?:Crosswalks|null;
  private journey?:PassengerJourney;
  private roofTransfer=false;
  private paths:Footpaths;
  private held:number|null=null;
  private look=new Vector3();
  private signalTime=0;
  private poseDirty=false;
  private seatOrigin=new Vector3(Infinity,0,0);
  private seatRotation=new Quaternion();
  private cabin: Crowd;
  private outside: Crowd;
  private people = Array.from({length:6}, () => ({
    seat: new Vector3(), aisle: new Vector3(), edge: new Vector3(), step: new Vector3(), door: new Vector3(),
    at: new Vector3(), stand: new Vector3(), lengths:new Float64Array(5), travel:0,
  }));
  private hit = Ground.hit();
  private boxes: SolidBox[] = [];
  private sample = new Vector3();
  private time = 0;
  private duration = 0;

  constructor(private model: Cabin, world: Object3D, private ground: Ground, private solids: Solids, low: boolean) {
    this.paths=new Footpaths(ground,solids);
    const geometry = body(low ? 1 : 0, true).geometry(), mat = peopleMaterial(low);
    mat.defines.TRANSPORT_CREW = "";
    this.cabin = new Crowd(geometry,mat,6,PERSON,"Transport cabin crew");
    this.outside = new Crowd(geometry,mat,6,PERSON,"Transport ground crew");
    this.outside.mesh.geometry.boundingSphere = new Sphere(new Vector3(),17);
    model.object.add(this.cabin.mesh);
    world.add(this.outside.mesh);
    this.reset();
  }
  get moving() { return this.state === "unloading" || this.state === "boarding"; }
  setDestination(roof:Rooftop,crosswalks?:Crosswalks|null){this.roof=roof;this.crosswalks=crosswalks;}
  pauseConversation(id:number|null,player?:Vector3){
    if(this.held!==id||(id!==null&&player&&this.look.distanceToSquared(player)>.001))this.poseDirty=true;
    this.held=id;if(player)this.look.copy(player);
  }
  signal(){
    if(this.state!=="aboard")return false;
    this.signalTime=.85;return true;
  }
  private onPad(y:number){
    const r=this.roof;if(!r?.available||Math.abs(y-r.center.y)>.65)return false;
    const p=this.model.object.position;
    return (p.x-r.center.x)**2+(p.z-r.center.z)**2<(r.radius+1)**2;
  }
  private outline(){
    const obj=this.model.object,e=obj.matrixWorld.elements, angle=Math.atan2(e[8],e[10]);
    return [[0,-.27,1.83,3.71],[0,5.76,.50,2.70]].map(([x,z,hx,hz])=>{
      const p=obj.localToWorld(new Vector3(x,0,z));
      return {x:p.x,z:p.z,hx,hz,angle,y0:p.y+.35,y1:p.y+3};
    });
  }

  reset() {
    this.state = "aboard"; this.time = 0;
    this.journey?.dispose();this.journey=undefined;this.held=null;this.signalTime=0;
    this.roof?.holdForCrew(null);
    this.seatOrigin.x=Infinity;this.poseDirty=false;this.roofTransfer=false;
    this.model.setDoors(0);
    this.draw();
  }

  private clear(from: Vector3, to: Vector3, deckY: number) {
    // Check intermediate boot positions too, so a kerbside wall or parapet blocks the whole exit.
    for (let j=0;j<=8;j++) {
      const p = this.sample.lerpVectors(from,to,j/8);
      const g = this.ground.at(p.x,p.z,deckY-.65,this.hit);
      if (g.kind === "water" || Math.abs(g.y-deckY)>.55 || g.normal.y<.85) return false;
      const n = this.solids.query(p.x,p.z,.3,this.boxes);
      for (let i=0;i<n;i++) {
        const b = this.boxes[i];
        if (b.y0>g.y+1.65 || b.y1<g.y+.27) continue;
        const dx=p.x-b.x, dz=p.z-b.z, c=Math.cos(b.angle), s=Math.sin(b.angle);
        if (Math.abs(c*dx-s*dz)<b.hx+.23 && Math.abs(s*dx+c*dz)<b.hz+.23) return false;
      }
    }
    to.y = this.hit.y+.025;
    return true;
  }

  toggle(parked: boolean, deckY: number) {
    if (this.moving) return "Wait for the cabin doors to close";
    if (!parked) return "Stop on level ground and shut down the rotor";
    const loading = this.state === "outside";
    if(loading&&this.actors.every(a=>a.phase==="unavailable"))return "The rooftop landing is out of service";
    if(loading&&this.journey?.started)return "Your passengers are visiting Times Square";
    this.duration = 0;
    for (let i=0;i<this.people.length;i++) {
      const row=this.people[i], chair=this.model.anchors.passengers[i];
      // Window seats use their nearest door. Centre passengers take alternating sides.
      const side=chair.position.x===0?(i%2?1:-1):Math.sign(chair.position.x);
      const anchor=this.model.anchors.cabinDoors[side>0?1:0];
      chair.getWorldPosition(row.seat);
      anchor.getWorldPosition(row.door); row.door.y=deckY+.03;
      row.aisle.copy(chair.position);row.aisle.y=.79;row.aisle.z-=.56;
      row.edge.set(side*1.23,.79,row.aisle.z);
      row.step.set(side*1.45,.50,anchor.position.z);
      for(const v of [row.aisle,row.edge,row.step])this.model.object.localToWorld(v);
      if (!loading) {
        row.stand.copy(anchor.position); row.stand.x+=side*(2.6+.52*Math.floor(i/2)); row.stand.z+=(Math.floor(i/2)-1)*1.25;
        this.model.object.localToWorld(row.stand);
      } else if (row.at.distanceToSquared(row.door)>11**2) return "Land beside your passengers to collect them";
      if (!this.clear(row.door,row.stand,deckY)) return "The cabin doors need clear, supported footing on both sides";
      const points=[row.seat,row.aisle,row.edge,row.step,row.door,row.stand];
      row.travel=0;
      for(let j=0;j<5;j++){
        row.travel+=points[j].distanceTo(points[j+1])/(j===0?.91:j===3?.96:1.25);
        row.lengths[j]=row.travel;
      }
      this.duration=Math.max(this.duration,1.40+Math.floor(i/2)*1.65+row.travel);
    }
    if(loading){this.journey?.dispose();this.journey=undefined;}
    this.roofTransfer=this.onPad(deckY);
    if(!loading&&this.roofTransfer)this.roof!.holdForCrew("roof");
    this.time=0;this.signalTime=0;this.state=loading ? "boarding" : "unloading";
    return loading ? "Passengers boarding" : "Passengers stepping out";
  }

  tick(dt: number,player?:Vector3) {
    if(dt<=0)return;
    if(this.state==="outside"&&this.journey){
      const moving=this.journey.tick(dt,player,this.held);
      if(moving||this.poseDirty){this.draw();this.poseDirty=false;}
      return;
    }
    if(!this.moving){
      if(this.signalTime>0){this.signalTime=Math.max(0,this.signalTime-dt);this.draw();}
      if(this.state==="outside"&&this.poseDirty){this.draw();this.poseDirty=false;}
      const obj=this.model.object;
      if(this.state==="aboard" && (!this.seatOrigin.equals(obj.position)||!this.seatRotation.equals(obj.quaternion))){
        this.seatOrigin.copy(obj.position);this.seatRotation.copy(obj.quaternion);
        obj.updateWorldMatrix(true,false);
        for(const a of this.actors)a.position.copy(this.model.anchors.passengers[a.id].position).applyMatrix4(obj.matrixWorld);
      }
      return;
    }
    const lostDeck=this.roofTransfer&&!this.roof?.available;
    this.time=lostDeck?this.duration:Math.min(this.duration,this.time+dt);
    this.model.setDoors(Math.min(1,this.time/.65,(this.duration-this.time)/.65));
    this.draw();
    if (this.time>=this.duration) {
      this.state=lostDeck||this.state==="unloading" ? "outside" : "aboard"; this.draw();
      if(this.state==="outside"&&this.roofTransfer){
        this.journey=new PassengerJourney(this.roof!,this.actors,this.paths,this.outline(),this.crosswalks);
        if(lostDeck){this.journey.tick(dt,undefined,null);this.draw();}
      }
      this.roofTransfer=false;
    }
  }

  private draw() {
    this.cabin.open(); this.outside.open();
    for (let i=0;i<this.people.length;i++) {
      const row=this.people[i], seat=this.model.anchors.passengers[i];
      const actor=this.actors[i],city=this.state==="outside"&&this.journey;
      if(city&&actor.phase==="unavailable")continue;
      const travel=row.travel;
      const t=Math.min(travel,Math.max(0,this.time-.7-Math.floor(i/2)*1.65));
      const progress = this.state==="boarding" ? travel-t : this.state==="outside" ? travel : t;
      const aboard = this.state==="aboard" || progress<=0;
      const batch = aboard ? this.cabin : this.outside;
      const o=batch.next(), a=batch.data;
      let at=seat.position, sit=1;
      let pathYaw=actor.facing;
      if(city){at=actor.position;sit=0;}
      else if (!aboard) {
        const points=[row.seat,row.aisle,row.edge,row.step,row.door,row.stand];
        let leg=0;while(leg<4&&progress>row.lengths[leg])leg++;
        const before=leg?row.lengths[leg-1]:0,u=(progress-before)/Math.max(.001,row.lengths[leg]-before);
        const from=points[leg],to=points[leg+1];
        at=row.at.lerpVectors(from,to,u);sit=leg===0?1-u:0;
        pathYaw=Math.atan2(from.z-to.z,to.x-from.x)+(this.state==="boarding"?Math.PI:0);
      }
      const signal=aboard&&this.signalTime>0&&(i===3||i===5)?Math.sin(Math.PI*this.signalTime/.85):0;
      if(!city){
        if(aboard)seat.getWorldPosition(actor.position);else actor.position.copy(at);
        actor.phase=this.state;actor.activity=aboard?"seated in the cabin":this.moving?"at the cabin door":"beside the helicopter";
        actor.facing=aboard?seat.rotation.y+Math.PI/2:pathYaw;
        actor.stride=progress*1.25*2*Math.PI/STRIDE;actor.walk=this.moving&&!aboard&&t>0&&t<travel?.9:0;
      }
      if(!aboard&&this.held===i){actor.facing=Math.atan2(actor.position.z-this.look.z,this.look.x-actor.position.x);actor.walk=0;}
      a[o]=at.x;a[o+1]=at.y;a[o+2]=at.z;
      a[o+3]=actor.facing+signal*(i===3?-.47:.47);a[o+4]=actor.stride;a[o+5]=actor.walk;
      a[o+6]=.124+i*.132;
      // Negative poses keep the hand prop and conversation gesture on the same crowd instance.
      const talking=this.held===i && !aboard;
      a[o+7]=actor.phase==="routine" ? (talking ? -2 : -1) : talking ? -3 : sit+signal;
    }
    this.cabin.flush(); this.outside.flush();
    // Crowd positions are world coordinates. Give Three the formation's actual bounds for cheap culling.
    const bounds=this.outside.mesh.geometry.boundingSphere!;
    bounds.makeEmpty();
    for(const actor of this.actors)if(actor.phase!=="aboard"&&actor.phase!=="unavailable")bounds.expandByPoint(actor.position);
    bounds.radius+=2;
    this.outside.mesh.frustumCulled=true;
  }
  detail(distance: number) {
    this.cabin.mesh.visible=distance<160 && this.cabin.mesh.geometry.instanceCount>0;
  }
  setRegionVisible(visible: boolean) {
    this.outside.mesh.visible = visible && this.outside.mesh.geometry.instanceCount > 0;
  }
  groundDetail(camera: Vector3) {
    const mesh=this.outside.mesh;
    const b=mesh.geometry.boundingSphere!;
    mesh.visible=mesh.geometry.instanceCount>0 && camera.distanceToSquared(b.center)<(180+b.radius)**2;
  }
}
