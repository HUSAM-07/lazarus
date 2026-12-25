import { Vector3 } from "three";
import { HALF } from "../city/streets";
import type { P2 } from "../layout";
import type { HeightField } from "../types";
import { lanesOf, ROAD_Y, WALK_Y, ZEBRA } from "./lanes";
import { Lamp, type Signals } from "./signals";
import { slotOf, type NearCar, type Traffic } from "./traffic";

interface Zebra {
  id: number; node: number; phase: number;
  x: number; z: number; tx: number; tz: number; half: number;
  checked: number; blocked: boolean;
}
export interface CrossingLeg {
  entry: Vector3;
  exit: Vector3;
  way: number;
  zebra: Zebra;
}

/** Named pedestrians use the same painted crossings, walk signal and occupied strips as the pavement crowd. */
export class Crosswalks {
  private zebras: Zebra[] = [];
  private cars: NearCar[] = [];
  private walkers = new Map<number, {leg: CrossingLeg; slot: number}>();

  constructor(private signals: Signals, private traffic: Traffic, private height: HeightField, private time: () => number, focus: P2) {
    const plan = signals.plan;
    for (const [index, c] of plan.chains.entries()) {
      for (const end of [0, 1] as const) {
        const node = end ? c.b : c.a, junction = plan.nodes[node], id = index * 2 + end;
        if (junction.chains.length < 3 || signals.shut[id] || Math.hypot(junction.x-focus.x, junction.z-focus.z) > 160) continue;
        const points = c.pts;
        if (lanesOf(c.road, points[0], points[points.length-1]).closed) continue;
        const distance = (ZEBRA[0] + ZEBRA[1]) / 2;
        let left = end ? c.length - c.setB - distance : c.setA + distance;
        if (left < 0 || left > c.length) continue;
        for (let i=1; i<points.length; i++) {
          const a = points[i-1], b = points[i], dx = b.x-a.x, dz = b.z-a.z, len = Math.hypot(dx,dz);
          if (left > len || len === 0) { left -= len; continue; }
          const tx = dx/len, tz = dz/len;
          this.zebras.push({id, node, phase: signals.phase[id], x:a.x+tx*left, z:a.z+tz*left, tx, tz, half:HALF[c.road], checked:-Infinity, blocked:false});
          break;
        }
      }
    }
  }

  /** Replace a near-junction crossing of a road with its marked kerb-to-kerb line. */
  between(from: P2, to: P2, person: number): CrossingLeg | undefined {
    let best: Zebra | undefined, closest = 14, way = 0;
    for (const z of this.zebras) {
      const ax=from.x-z.x, az=from.z-z.z, bx=to.x-z.x, bz=to.z-z.z;
      const a=az*z.tx-ax*z.tz, b=bz*z.tx-bx*z.tz;
      if (a*b >= 0 || Math.min(Math.abs(a),Math.abs(b)) < z.half-.5) continue;
      const t=a/(a-b), offset=Math.abs((ax+(bx-ax)*t)*z.tx+(az+(bz-az)*t)*z.tz);
      if (offset < closest) { closest=offset; best=z; way=Math.sign(b-a); }
    }
    if (!best) return;
    const z=best, spread=((person%3)-1)*.68;
    const kerb = (side: number) => {
      const lateral = side*(z.half+.64);
      const x=z.x+spread*z.tx-lateral*z.tz, pz=z.z+spread*z.tz+lateral*z.tx;
      return new Vector3(x, this.height.heightAt(x,pz)+WALK_Y, pz);
    };
    return {entry:kerb(-way), exit:kerb(way), way, zebra:z};
  }

  enter(person: number, leg: CrossingLeg, pace: number) {
    if (this.walkers.get(person)?.leg === leg) return true;
    const z = leg.zebra, t = this.time();
    if (t < this.traffic.after[z.id]) return false;
    if (this.signals.has(z.node)) {
      const arrival=t+leg.entry.distanceTo(leg.exit)/pace+1;
      if(!this.signals.walk(z.node,z.phase,t) || this.signals.lamp(z.node,z.phase,arrival)!==Lamp.Red)return false;
    }
    // Cars already turning when WALK appears must be able to clear the paint. Share the local query among waiting walkers.
    if (t < z.checked || t-z.checked >= .18) {
      z.checked=t; z.blocked=this.hasVehicle(z);
    }
    if (z.blocked) return false;
    this.leave(person);
    const slot=slotOf(z.id,leg.way,-leg.way*z.half);
    this.traffic.crossing[slot]++;
    this.walkers.set(person,{leg,slot});
    return true;
  }

  private hasVehicle(z: Zebra) {
    const n=this.traffic.near(z.x,z.z,z.half+24,this.cars), floor=this.height.heightAt(z.x,z.z);
    for(let i=0;i<n;i++) {
      const car=this.cars[i];
      if(Math.abs(car.y-floor)>3)continue;
      const dx=car.x-z.x,dz=car.z-z.z,along=dx*z.tx+dz*z.tz,side=dz*z.tx-dx*z.tz;
      const fx=Math.cos(car.angle),fz=-Math.sin(car.angle),ft=fx*z.tx+fz*z.tz,fn=fz*z.tx-fx*z.tz;
      const tail=Math.abs(ft)*car.hx+Math.abs(fn)*car.hz, width=Math.abs(fn)*car.hx+Math.abs(ft)*car.hz;
      const forward=Math.max(0,car.speed)*1.4;
      const nextAlong=along+ft*forward,nextSide=side+fn*forward;
      // Painted strip lengthwise, running lanes across it. A car stopped behind its line leaves the kerb open.
      if(Math.min(along,nextAlong) < tail+1.25 && Math.max(along,nextAlong) > -tail-1.25 &&
         Math.min(side,nextSide) < z.half+width && Math.max(side,nextSide) > -z.half-width)return true;
    }
    return false;
  }

  move(person: number, at: Vector3) {
    const row=this.walkers.get(person);
    if(!row)return;
    const {zebra:z,way}=row.leg;
    const side=(at.z-z.z)*z.tx-(at.x-z.x)*z.tz;
    const slot=slotOf(z.id,way,side);
    if(slot!==row.slot) {
      this.traffic.crossing[row.slot]--; this.traffic.crossing[slot]++; row.slot=slot;
    }
    const kerb=Math.min(1,Math.max(0,(Math.abs(side)-z.half+.24)/.85));
    at.y=this.height.heightAt(at.x,at.z)+ROAD_Y+(WALK_Y-ROAD_Y)*kerb;
  }

  leave(person: number) {
    const row=this.walkers.get(person);
    if(row){this.traffic.crossing[row.slot]--;this.walkers.delete(person);}
  }
}
