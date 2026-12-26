import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Quaternion, Vector3, type Object3D } from "three";
import type { Input } from "../engine/input";
import { BAY_Z, BAY_FLOOR } from "../ship/cargoInertia";
import { Kit } from "../ship/parts";
import type { Car } from "./car";
import { SPEC } from "./car/spec";
import { roomFor } from "./car/room";
import type { Traffic } from "./car/physics";
import { Ground } from "./ground";
import type { Solids } from "./types";
import type { EarthWalk } from "./walk";

// All dimensions are metres in the Lazarus root frame. The lift is separate from the steeper crew ramp.
export const FREIGHT = { z: BAY_Z, top: BAY_FLOOR, halfX: 1.78, halfZ: 3.16, speed: 1.15 } as const;
type LiftState = "stowed" | "lowering" | "down" | "raising";
const DOWN = { key: "F", text: "Lower vehicle lift" };
const UNLOAD = { key: "F", text: "Unload secured car" };
const LOAD = { key: "F", text: "Clamp wheels and raise car" };
const CLOSE = { key: "F", text: "Raise empty lift" };
const EXIT = { key: "G", text: "Park and step clear of the striped deck" };
const LINE = { key: "↕", text: "Align all four wheels inside the lift markings" };
const CLEAR = { key: "↔", text: "Stand clear of the striped platform" };
const OCCUPIED = { key: "G", text: "Drive the parked car off the lift" };
const WAIT = { key: "…", text: "Vehicle lift in motion" };
const FIX = { key: "G", text: "Enter the disabled car · R to recover" };
const up = new Vector3(0, 1, 0);

function bayModel() {
  const root = new Group(), deck = new Group(), guides = new Group(), locks = new Group();
  root.name = "Lazarus vehicle bay"; root.position.z = FREIGHT.z;
  const hull = new MeshStandardMaterial({ color: 0x383e48, metalness: .68, roughness: .53 });
  const steel = new MeshStandardMaterial({ color: 0x727978, metalness: .78, roughness: .39 });
  const yellow = new MeshStandardMaterial({ color: 0xe7ab37, roughness: .57 });
  const kit = new Kit();
  const box = (x: number,y: number,z: number,w: number,h: number,d: number) =>
    kit.add(new BoxGeometry(w,h,d),[x,y,z]);
  const {halfX: x, halfZ: z, top} = FREIGHT;
  // The parked car fits in this enclosed ventral pod; the lift itself closes its underside.
  for (const side of [-1,1]) {
    box(side*(x+.09), top+1.23, 0, .18, 2.50, 2*z+.38);
    box(0, top+1.23, side*(z+.10), x*2+.35, 2.50, .19);
  }
  box(0,top+2.44,0,x*2,.13,z*2);
  root.add(new Mesh(kit.bake(),hull));
  box(0,-.085,0,x*2,.17,z*2);
  for (const side of [-1,1]) box(side*(x-.09),-.14,0,.15,.22,z*2-.2);
  deck.add(new Mesh(kit.bake(),steel));
  for (const side of [-1,1]) {
    box(side*(x-.12),.004,0,.075,.008,2*z-.18);
    for (let i=-4;i<=4;i++) box(side*(x-.28),.01,i*.62,.24,.012,.12);
    box(0,.004,side*(z-.14),1.72,.008,.07);
  }
  deck.add(new Mesh(kit.bake(),yellow));
  for (const side of [-1,1]) for (const end of [-1,1])
    box(side*(x-.05),.5,end*(z-.16),.09,1,.09);
  guides.add(new Mesh(kit.bake(),steel));
  for (const side of [-1,1]) for (const axle of [SPEC.front,SPEC.rear]) {
    // Opposed jaws trap each tyre fore and aft. All eight share a mesh.
    for (const end of [-1,1])
      box(side*SPEC.trackF,.105,axle+end*.32,.29,.21,.17);
  }
  locks.add(new Mesh(kit.bake(),yellow));
  locks.visible = false; deck.add(locks); root.add(deck,guides);
  deck.position.y = top; guides.visible = false;
  return { root, deck, guides, locks };
}

export class VehicleBay {
  readonly model = bayModel();
  state: LiftState = "stowed";
  vehicleId: number | null = null;
  private at = new Vector3();
  private axis = new Vector3();
  private planeNormal = new Vector3();
  private deckCentre = new Vector3();
  private liftAxis = new Quaternion();
  private relative = new Quaternion();
  private cargoOffset = new Vector3();
  private cargoRotation = new Quaternion();
  private probe = Ground.hit();
  private bottom: number = FREIGHT.top;
  private travel = 0;
  private delay = 0;

  constructor(ship: Object3D, private ground: Ground, private solids: Solids, private traffic: Traffic,
    private notify: (title: string, text?: string) => void, private motor: (seconds: number) => void) {
    ship.add(this.model.root);
  }

  get massKg() { return this.vehicleId === null ? 0 : SPEC.mass; }
  get flightReady() { return this.state === "stowed"; }
  get attached() { return this.vehicleId !== null; }
  get moving() { return this.state === "lowering" || this.state === "raising"; }

  /** The lowered tray is a driveable surface for the same four wheel contacts used on city streets. */
  deckAt(x: number, z: number, ceiling: number) {
    if (this.state !== "down") return -Infinity;
    const c = this.deckCentre, n = this.planeNormal, dx = x-c.x, dz = z-c.z;
    if (Math.abs(dx)>4 || Math.abs(dz)>4) return -Infinity;
    const y = c.y - (n.x*dx+n.z*dz)/n.y;
    if (y > ceiling) return -Infinity;
    const p = this.at.set(dx,y-c.y,dz).applyQuaternion(this.relative);
    return Math.abs(p.x) <= FREIGHT.halfX && Math.abs(p.z) <= FREIGHT.halfZ ? y : -Infinity;
  }

  private local(p: Vector3) { return this.model.root.worldToLocal(this.at.copy(p)); }
  private over(p: Vector3, hx: number, hz: number) {
    const local = this.local(p);
    return Math.abs(local.x) < hx && Math.abs(local.z) < hz;
  }
  private carOver(p: Vector3, q: Quaternion) {
    const local=this.local(p), x=Math.abs(local.x), z=Math.abs(local.z);
    if (x>5 || z>6 || local.y+SPEC.height<this.bottom-.20 || local.y>FREIGHT.top+.20) return false;
    this.model.root.getWorldQuaternion(this.liftAxis).invert();
    this.axis.set(0,0,-1).applyQuaternion(q).applyQuaternion(this.liftAxis);
    const side=Math.abs(this.axis.x), nose=Math.abs(this.axis.z);
    return x < FREIGHT.halfX+(SPEC.width*nose+SPEC.length*side)*.5 &&
      z < FREIGHT.halfZ+(SPEC.length*nose+SPEC.width*side)*.5;
  }
  private parkedOver(car: Car) {
    for (const c of car.fleetCars) {
      if (c.id === car.vehicleId || c.suspended || Math.abs(c.x-this.deckCentre.x)>7 || Math.abs(c.z-this.deckCentre.z)>7) continue;
      if (this.carOver(c.position,c.quaternion)) return true;
    }
    return false;
  }
  private fits(car: Car) {
    if (car.body.speed > .2 || car.body.grounded !== 4 || !car.canLeave) return false;
    const p = this.local(car.position), x = p.x, z = p.z, y = p.y;
    this.model.root.getWorldQuaternion(this.liftAxis);
    this.axis.set(0,0,-1).applyQuaternion(car.quaternion).applyQuaternion(this.liftAxis.invert());
    const nx = Math.abs(this.axis.x), nz = Math.abs(this.axis.z);
    return nz > .97 && Math.abs(y-this.bottom) < .28 &&
      Math.abs(x)+SPEC.width*.5*nz+SPEC.length*.5*nx < FREIGHT.halfX-.06 &&
      Math.abs(z)+SPEC.length*.5*nz+SPEC.width*.5*nx < FREIGHT.halfZ-.06;
  }

  /** Test all four landing corners for clearance, grade and water before lowering into a new spot. */
  private landing() {
    const root = this.model.root;
    root.getWorldQuaternion(this.liftAxis);
    this.planeNormal.copy(up).applyQuaternion(this.liftAxis);
    if (this.planeNormal.y < Math.cos(6*Math.PI/180)) return false;
    this.axis.set(0,0,-1).applyQuaternion(this.liftAxis).setY(0).normalize();
    let high = -Infinity, low = Infinity;
    for (const x of [-FREIGHT.halfX,0,FREIGHT.halfX]) for (const z of [-FREIGHT.halfZ,0,FREIGHT.halfZ]) {
      const p = root.localToWorld(this.at.set(x,FREIGHT.top,z));
      const floor = this.ground.at(p.x,p.z,p.y-1.9,this.probe);
      if (floor.kind === "water" || floor.normal.y < .985) return false;
      p.y = floor.y;
      const height = root.worldToLocal(p).y;
      low = Math.min(low,height); high = Math.max(high,height);
    }
    if (high-low > .20 || high > FREIGHT.top-2.0 || high < FREIGHT.top-8) return false;
    this.bottom = high+.045;
    // Several overlapping vehicle footprints cover both ends and edges of the moving platform.
    for (const x of [-.54,.54]) for (const z of [-.53,.53]) {
      for (let y=this.bottom; y<FREIGHT.top; y+=1) {
        const p = root.localToWorld(this.at.set(x,y,z));
        // Dubai traffic is already in the local solids. The traffic list belongs to New York.
        if (!roomFor(p.x,p.z,p.y,this.axis.x,this.axis.z,this.solids,this.ground.height.region==="dubai"?null:this.traffic)) return false;
      }
    }
    return true;
  }

  private move(lower: boolean) {
    this.state = lower ? "lowering" : "raising";
    this.delay = this.attached && !lower ? .7 : 0;
    this.motor((FREIGHT.top-this.bottom)/FREIGHT.speed + this.delay);
  }

  private showDeck() {
    const {deck,guides,root} = this.model;
    // Smooth starts and stops on the hydraulic rams, in both directions.
    const eased = this.travel - Math.sin(2*Math.PI*this.travel)/(2*Math.PI);
    deck.position.y = FREIGHT.top + (this.bottom-FREIGHT.top)*eased;
    guides.position.y = deck.position.y;
    guides.scale.y = Math.max(.001,FREIGHT.top-deck.position.y);
    guides.visible = this.travel > .002;
    root.getWorldQuaternion(this.liftAxis);
    this.relative.copy(this.liftAxis).invert();
    this.planeNormal.copy(up).applyQuaternion(this.liftAxis);
    root.localToWorld(this.deckCentre.set(0,deck.position.y,0));
  }

  private poseCargo(car: Car) {
    if (this.vehicleId === null) return;
    const p = this.model.deck.localToWorld(this.at.copy(this.cargoOffset));
    const q = this.model.root.getWorldQuaternion(this.liftAxis).multiply(this.cargoRotation);
    car.syncParkedPose(this.vehicleId,p,q,true,this.state === "stowed");
  }

  private secure(car: Car) {
    this.vehicleId = car.vehicleId;
    this.model.deck.worldToLocal(this.cargoOffset.copy(car.position)).y = 0;
    this.model.root.getWorldQuaternion(this.cargoRotation).invert().multiply(car.quaternion);
    const {locks} = this.model;
    locks.position.copy(this.cargoOffset); locks.quaternion.copy(this.cargoRotation); locks.visible = true;
    this.poseCargo(car);
    this.move(false);
    this.notify("Wheel restraints locked", "Stand clear while the carriage rises");
  }

  private release(car: Car) {
    const id = this.vehicleId!;
    const p = this.model.deck.localToWorld(this.at.copy(this.cargoOffset)), x = p.x, y = p.y, z = p.z;
    const q = this.model.root.getWorldQuaternion(this.liftAxis).multiply(this.cargoRotation);
    this.axis.set(0,0,-1).applyQuaternion(q);
    car.syncParkedPose(id,p,q,false);
    // An inactive fleet car keeps its identity, paint and damage in its own parking record.
    if (id === car.vehicleId) car.placeAt(x,z,y,this.axis.x,this.axis.z,true);
    this.vehicleId = null;
    this.model.locks.visible = false;
    this.notify("Wheel restraints released", "Walk to the door · G to drive off");
  }

  reset() {
    this.vehicleId = null; this.state = "stowed"; this.travel = this.delay = 0;
    this.model.locks.visible = false; this.showDeck();
  }

  update(dt: number, walk: EarthWalk, car: Car, input: Input, landed: boolean) {
    if (!car.ready || dt <= 0) return;
    const foot = walk.state === "walking", driving = walk.state === "driving";
    const nearby = (foot || driving) && this.over(walk.position,14,16) && Math.abs(this.at.y-FREIGHT.top)<10;
    if (this.moving) {
      const obstructed = this.parkedOver(car) || (foot && this.over(walk.position,FREIGHT.halfX+.38,FREIGHT.halfZ+.38)) ||
        (!car.suspended && this.carOver(car.position,car.quaternion));
      if (!obstructed) {
        this.delay = Math.max(0,this.delay-dt);
        if (!this.delay) this.travel = Math.max(0,Math.min(1,this.travel+(this.state==="lowering"?1:-1)*FREIGHT.speed*dt/(FREIGHT.top-this.bottom)));
      }
      this.showDeck();
      if (this.attached) this.poseCargo(car);
      if (this.travel === 1 && this.state === "lowering") {
        this.state = "down";
        if (this.attached) this.release(car);
      } else if (!this.travel && this.state === "raising" && !this.delay) {
        this.state = "stowed";
        this.notify(this.attached?"Vehicle secured for flight":"Vehicle lift sealed");
      } else if (nearby) walk.prompt = obstructed ? CLEAR : WAIT;
      return;
    }
    if (this.attached) this.poseCargo(car);
    if (!landed) return;
    if (!nearby) {
      if (walk.state === "aboard" && this.state === "down" && (!this.carOver(car.position,car.quaternion) || car.suspended) && !this.parkedOver(car)) this.move(false);
      return;
    }
    if (walk.prompt?.key === "G" && foot && this.state === "stowed" && !this.over(walk.position,5,6)) return;
    const personOver = foot && this.over(walk.position,FREIGHT.halfX+.32,FREIGHT.halfZ+.32);
    if (this.state === "stowed") {
      if (this.attached && driving) return;
      walk.prompt = this.attached ? UNLOAD : DOWN;
      if (!input.justPressed("KeyF")) return;
      if (personOver || !this.landing() || (!car.suspended && this.carOver(car.position,car.quaternion))) {
        this.notify("Lift needs a clear landing", "Stand and park clear of the stripes · use a level dry site");
        return;
      }
      this.move(true);
      return;
    }
    if (this.parkedOver(car)) {
      if (!walk.prompt) walk.prompt = OCCUPIED;
      return;
    }
    const carOver = !car.suspended && this.carOver(car.position,car.quaternion);
    if (driving && carOver) {
      walk.prompt = this.fits(car) ? EXIT : LINE; return;
    }
    if (foot && carOver) {
      if (personOver && walk.prompt?.key === "G") return;
      walk.prompt = personOver ? CLEAR : car.body.damage >= 1 ? FIX : this.fits(car) ? LOAD : LINE;
      if (walk.prompt === LOAD && input.justPressed("KeyF")) this.secure(car);
    } else if (!driving) {
      if (walk.prompt?.key === "G") return;
      walk.prompt = personOver ? CLEAR : CLOSE;
      if (!personOver && input.justPressed("KeyF")) this.move(false);
    }
  }
}
