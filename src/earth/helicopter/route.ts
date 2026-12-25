import { Vector3 } from "three";
import type { Ground } from "../ground";
import { HELIPAD } from "../square/rooftop";
import type { SolidBox, Solids } from "../types";
import type { HelicopterFlight } from "./flight";
import { HELICOPTER_SITE } from "./site";

const departure = HELICOPTER_SITE;
const target = HELIPAD;
const degrees = 180/Math.PI;
const heading = (radians: number) => ((Math.round(radians*degrees)%360)+360)%360;
const wrap = (d: number) => ((d+540)%360)-180;

/** Survey the loaded game city once. Allow for rotor width and drift on either side of the marked leg. */
export function cruiseAltitude(ground: Ground, solids: Solids, roofY: number) {
  const dx=target.x-departure.apronX, dz=target.z-departure.apronZ;
  const segments=Math.ceil(Math.hypot(dx,dz)/32);
  const nearby: SolidBox[]=[];
  let high=roofY;
  for (let j=0;j<=segments;j++) {
    const x=departure.apronX+dx*j/segments, z=departure.apronZ+dz*j/segments;
    high=Math.max(high,ground.height.heightAt(x,z));
    const count=solids.query(x,z,45,nearby);
    for (let n=0;n<count;n++) {
      const b=nearby[n], ox=x-b.x, oz=z-b.z, c=Math.cos(b.angle), s=Math.sin(b.angle);
      if (Math.hypot(Math.max(0,Math.abs(ox*c-oz*s)-b.hx),Math.max(0,Math.abs(ox*s+oz*c)-b.hz))<=45)
        high=Math.max(high,b.y1);
    }
  }
  return Math.max(275,Math.ceil((high+36)/10)*10);
}

export function approachCue(f: HelicopterFlight, roof: Vector3, cruise: number) {
  const dx=roof.x-f.position.x, dz=roof.z-f.position.z, distance=Math.hypot(dx,dz);
  const clearance=f.position.y-roof.y, speed=Math.hypot(f.velocity.x,f.velocity.z);
  const turn=wrap(heading(Math.atan2(dx,-dz))-heading(f.heading));
  if (distance < HELIPAD.radius && Math.abs(clearance)<1 && f.grounded)
    return f.engineOn ? "On the pad · R shut down" : f.safeExit ? "On the pad · Y passengers · G exit to the lift" : "On the pad · wait for the rotor to stop";
  if (distance < HELIPAD.radius && clearance>=-1) {
    const align=wrap(heading(HELIPAD.heading)-heading(f.heading));
    if (speed>1.8) return f.cruiseTrim ? "Over the H · T to brake to hover" : "Over the H · release cyclic to settle lateral drift";
    if (distance>2.5) return `Pad centre ${distance.toFixed(1)} m away · centre the map arrow inside the H before descent`;
    if (Math.abs(align)>12) return `Over the H · ${align>0?"E right":"Q left"} to align with the deck arrow`;
    return `Over the H · ${Math.round(clearance)} m above deck · C lower collective`;
  }
  if (Math.hypot(f.position.x-departure.apronX,f.position.z-departure.apronZ)<105 && f.position.y<cruise-8)
    return `Rooftop departure · climb over the apron to ${cruise} m MSL`;
  if (distance<100 && clearance<-1)
    return `Roof ${Math.ceil(-clearance)} m above you · climb clear of the tower before approaching the H`;
  const bearing=String(heading(Math.atan2(dx,-dz))).padStart(3,"0");
  const toward=(f.velocity.x*dx+f.velocity.z*dz)/Math.max(1,distance);
  const braking=toward>0 && distance<Math.max(38,f.stoppingDistance+28);
  const course=braking ? (f.cruiseTrim ? "T · brake to hover" : "Slow to a hover") : Math.abs(turn)>10 ? (turn>0?"Turn right":"Turn left") : "On course";
  return `Rooftop ${distance>=1000?(distance/1000).toFixed(1)+" km":Math.round(distance)+" m"} · ${bearing}° · ${course} · ${cruise} m MSL until overhead`;
}
