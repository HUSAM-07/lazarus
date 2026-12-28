import { Quaternion, Vector3 } from "three";
import { fromGrid } from "../layout";
import type { SolidBox, Solids } from "../types";
import { SPEC } from "./spec";

export interface CurbSpace { x: number; y: number; z: number; angle: number }
export interface ParkingStreet {
  takeCurb(x: number, z: number, r: number): CurbSpace | undefined;
  carPark: CityParking | null;
}

const stops = [
  ["Times Square", 3743, -294], ["Theatre District", 3850, -452], ["Bryant Park", 3480, -160],
  ["Grand Central", 3571, 165], ["Hudson Yards", 3055, -880], ["Central Park South", 4302, -320],
  ["East Village", 1680, 530], ["Washington Square", 1765, 0], ["Flatiron", 2624, 26],
  ["Financial District", 440, 30], ["World Trade Center", 690, -250], ["Upper East Side", 5300, 100],
  ["Upper West Side", 5600, -560], ["Harlem", 7220, -160], ["Brooklyn Bridge", 380, 1680],
  ["Queens Plaza", 4330, 1720],
] as const;
const paints = [
  [0.027, .08, .106], [.27, .038, .025], [.19, .21, .22], [.034, .095, .057],
  [.24, .13, .046], [.074, .092, .18], [.35, .33, .28], [.075, .058, .06],
] as const;
export const parkedKey = (id: number) => -2 - id;

export class FleetCar {
  readonly position = new Vector3();
  readonly quaternion = new Quaternion();
  readonly dents = new Float32Array(4);
  readonly box: SolidBox = { x: 0, z: 0, hx: SPEC.length / 2, hz: SPEC.width / 2, angle: 0, y0: 0, y1: 0 };
  readonly paint;
  revision = 0;
  damage = 0;
  suspended = false;
  enclosed = false;
  get x() { return this.position.x; }
  get y() { return this.position.y; }
  get z() { return this.position.z; }

  constructor(readonly id: number, readonly name: string, readonly home: CurbSpace) {
    this.paint = paints[id % paints.length];
    this.box.parkedCar = parkedKey(id);
    this.reset();
  }
  reset() {
    const {x, y, z, angle} = this.home;
    this.position.set(x,y,z);
    this.quaternion.setFromAxisAngle(UP, angle - Math.PI / 2);
    this.damage = 0; this.dents.fill(0); this.suspended = this.enclosed = false;
    this.syncBox();
  }
  syncBox() {
    forward.set(0, 0, -1).applyQuaternion(this.quaternion);
    this.box.x = this.x;
    this.box.z = this.z;
    this.box.y0 = this.y - .08;
    this.box.y1 = this.y + SPEC.height;
    this.box.angle = Math.atan2(-forward.z, forward.x);
    this.revision++;

  }
}

const UP = new Vector3(0, 1, 0), forward = new Vector3();

/** Only these reserved curb spaces use the driveable coupe. The rest stay in the existing street batches. */
export class CityParking implements Solids {
  static readonly capacity = stops.length + 1;
  readonly cars: FleetCar[] = [];
  readonly moved: SolidBox[] = [];
  active = 0;

  /** The normal parked row already clears traffic. Drivers need to see the cars left elsewhere. */
  updateObstacles() {
    this.moved.length = 0;
    for (const c of this.cars) {
      if (c.id === this.active || c.suspended) continue;
      if ((c.x - c.home.x)**2 + (c.z - c.home.z)**2 > .16 || Math.abs(Math.sin(c.box.angle-c.home.angle)) > .15)
        this.moved.push(c.box);
    }
  }

  init(street: ParkingStreet | undefined, hangar: CurbSpace) {
    this.cars[0] ??= new FleetCar(0, "Hangar GT", hangar);
    if (!street) return;
    for (const [name, s, e] of stops) {
      const near = fromGrid(s, e), curb = street.takeCurb(near.x, near.z, 240);
      if (curb) this.cars.push(new FleetCar(this.cars.length, name + " GT", curb));
    }
    street.carPark = this;
  }
  reset() {
    this.active = 0;
    for (const car of this.cars) car.reset();
    this.moved.length = 0;
  }
  /** The selected car already has a rigid body; only the others contribute parked colliders. */
  query(x: number, z: number, r: number, out: SolidBox[]) {
    let n = 0;
    const reach = (r + SPEC.length * .6) ** 2;
    for (const c of this.cars) {
      if (c.id !== this.active && !c.suspended && (c.x-x)**2 + (c.z-z)**2 <= reach) out[n++] = c.box;
    }
    return n;
  }
  damageParked(key: number, power: number) {
    const c = this.cars[-2 - key];
    if (!c || c.id === this.active || c.suspended || c.damage >= 1 || !Number.isFinite(power) || power <= 0) return false;
    c.revision++;
    c.damage = Math.min(1, c.damage + power);
    c.dents[0] = Math.min(1, c.dents[0] + power);
    return c.damage >= 1;
  }
  nearest(p: { x: number; z: number }, doors = false, y = 0) {
    let best: FleetCar | undefined, closest = Infinity;
    for (const c of this.cars) {
      if (c.id === this.active || c.suspended || (!doors && c.id === 0)) continue;
      const dx = p.x - c.x, dz = p.z - c.z, ds = dx * dx + dz * dz;
      if (ds >= closest) continue;
      if (doors) {
        if (ds > 22 || Math.abs(y - c.y) >= 1.2) continue;
        const angle = c.box.angle, co = Math.cos(angle), si = Math.sin(angle);
        if (Math.abs(dx * co - dz * si) >= SPEC.length / 2 + 1.8 || Math.abs(dx * si + dz * co) >= SPEC.width / 2 + 1.8) continue;
      }
      closest = ds; best = c;
    }
    return best;
  }
}
