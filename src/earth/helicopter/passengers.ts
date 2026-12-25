import { Object3D, Sphere, Vector3 } from "three";
import { Ground } from "../ground";
import { body, peopleMaterial, PERSON, STRIDE } from "../street/body";
import { Crowd } from "../street/mesh";
import type { SolidBox, Solids } from "../types";

interface Cabin {
  object: Object3D;
  anchors: { passengers: Object3D[]; cabinDoors: Object3D[] };
  setDoors(open: number): void;
}
type State = "aboard" | "unloading" | "outside" | "boarding";

/** The same six people change from the cabin batch to the walking batch as they cross the sill. */
export class Passengers {
  state: State = "aboard";
  private cabin: Crowd;
  private outside: Crowd;
  private people = Array.from({length:6}, () => ({
    seat: new Vector3(), sill: new Vector3(), door: new Vector3(), at: new Vector3(), stand: new Vector3(),
  }));
  private hit = Ground.hit();
  private boxes: SolidBox[] = [];
  private sample = new Vector3();
  private time = 0;
  private duration = 0;

  constructor(private model: Cabin, world: Object3D, private ground: Ground, private solids: Solids, low: boolean) {
    const geometry = body(1).geometry(), mat = peopleMaterial(low);
    mat.defines.TRANSPORT_CREW = "";
    this.cabin = new Crowd(geometry,mat,6,PERSON,"Transport cabin crew");
    this.outside = new Crowd(geometry,mat,6,PERSON,"Transport ground crew");
    this.outside.mesh.geometry.boundingSphere = new Sphere(new Vector3(),17);
    model.object.add(this.cabin.mesh);
    world.add(this.outside.mesh);
    this.reset();
  }
  get moving() { return this.state === "unloading" || this.state === "boarding"; }

  reset() {
    this.state = "aboard"; this.time = 0;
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
    this.duration = 0;
    for (let i=0;i<this.people.length;i++) {
      const row=this.people[i], side=i%2 ? 1 : -1, anchor=this.model.anchors.cabinDoors[i%2];
      this.model.anchors.passengers[i].getWorldPosition(row.seat);
      anchor.getWorldPosition(row.door); row.door.y=deckY+.03;
      row.sill.copy(row.door); row.sill.y+=.76;
      if (!loading) {
        row.stand.copy(anchor.position); row.stand.x+=side*(2.6+.52*Math.floor(i/2)); row.stand.z+=(Math.floor(i/2)-1)*1.25;
        this.model.object.localToWorld(row.stand);
      } else if (row.at.distanceToSquared(row.door)>11**2) return "Land beside your passengers to collect them";
      if (!this.clear(row.door,row.stand,deckY)) return "The cabin doors need clear, supported footing on both sides";
      this.duration=Math.max(this.duration,2.95+Math.floor(i/2)*1.4+row.stand.distanceTo(row.door)/1.25);
    }
    this.time=0; this.state=loading ? "boarding" : "unloading";
    return loading ? "Passengers boarding" : "Passengers stepping out";
  }

  tick(dt: number) {
    if (!this.moving || dt<=0) return;
    this.time = Math.min(this.duration,this.time+dt);
    this.model.setDoors(Math.min(1,this.time/.65,(this.duration-this.time)/.65));
    this.draw();
    if (this.time>=this.duration) {
      this.state=this.state==="unloading" ? "outside" : "aboard"; this.draw();
    }
  }

  private draw() {
    this.cabin.open(); this.outside.open();
    for (let i=0;i<this.people.length;i++) {
      const row=this.people[i], seat=this.model.anchors.passengers[i];
      const length=row.door.distanceTo(row.stand);
      const travel = 1.15 + length/1.25;
      const t = Math.min(travel,Math.max(0,this.time-.7-Math.floor(i/2)*1.4));
      const progress = this.state==="boarding" ? travel-t : this.state==="outside" ? travel : t;
      const aboard = this.state==="aboard" || progress<=0;
      const batch = aboard ? this.cabin : this.outside;
      const o=batch.next(), a=batch.data;
      let at=seat.position, sit=1;
      const along = Math.min(1,Math.max(0,(progress-1.15)*1.25/Math.max(.01,length)));
      if (!aboard) {
        if (progress < .72) {
          at=row.at.lerpVectors(row.seat,row.sill,progress/.72);
          sit=1-progress/.72;
        } else if (progress < 1.15) {
          at=row.at.lerpVectors(row.sill,row.door,(progress-.72)/.43);
          sit=0;
        } else { at=row.at.lerpVectors(row.door,row.stand,along); sit=0; }
      }
      a[o]=at.x; a[o+1]=at.y; a[o+2]=at.z;
      a[o+3]=aboard ? seat.rotation.y+Math.PI/2 : Math.atan2(row.door.z-row.stand.z,row.stand.x-row.door.x)+(this.state==="boarding"?Math.PI:0);
      a[o+4]=progress*1.25*2*Math.PI/STRIDE;
      a[o+5]=this.moving && !aboard && t>0 && t<travel ? .9 : 0;
      a[o+6]=.124+i*.132; a[o+7]=sit;
    }
    this.cabin.flush(); this.outside.flush();
    // Crowd positions are world coordinates. Give Three the formation's actual bounds for cheap culling.
    const bounds=this.outside.mesh.geometry.boundingSphere!;
    bounds.center.copy(this.people[0].stand); bounds.radius=17;
    this.outside.mesh.frustumCulled=true;
  }
  detail(distance: number) {
    this.cabin.mesh.visible=distance<160 && this.cabin.mesh.geometry.instanceCount>0;
  }
  groundDetail(camera: Vector3) {
    const mesh=this.outside.mesh;
    mesh.visible=mesh.geometry.instanceCount>0 && camera.distanceToSquared(mesh.geometry.boundingSphere!.center)<180**2;
  }
}
