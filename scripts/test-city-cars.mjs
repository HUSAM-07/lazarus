// Use M11's normal boarding controls; move the walker between distant neighbourhoods to skip the commute.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, sleep } from "./chrome.mjs";

const out = process.env.TEST_OUT ?? join(tmpdir(), "lazarus-city-cars");
mkdirSync(out, { recursive: true });
const page = await open((process.env.GAME_URL ?? "http://localhost:5198") + "/play/?bench&mission=m11", { width: 1280, height: 800, maxSeconds: 180 });
const earth = "__saad.earthSide", car = earth + ".car", walk = earth + ".walk";
const tap = async key => {
  await page.ev(`__saad.input.press("${key}")`);
  await sleep(130);
  await page.ev(`__saad.input.release("${key}")`);
};
const approach = id => page.ev(`(() => {
  const e = ${earth}, c = e.car.fleetCars[${id}], at = c.position.clone().set(-1.85,0,.22).applyQuaternion(c.quaternion).add(c.position);
  at.y = e.world.terrain.heightAt(at.x,at.z) + 1e7 + .28;
  const look = c.position.clone(); look.y = at.y;
  e.walk.astro.place(at,look); e.walk.astro.firstPerson=true; e.walk.astro.camPitch=.34;
})()`);
const parkedBoxes = id => page.ev(`(() => {
  const e=${earth}, c=e.car.fleetCars[${id}], boxes=[], n=e.world.street.solids.query(c.x,c.z,.1,boxes);
  return boxes.slice(0,n).filter(b=>b.parkedCar!==undefined && Math.hypot(c.x-b.x,c.z-b.z)<.4).length;
})()`);
try {
  await page.until("window.__saad?.earthSide?.tele.landed && __saad.earthSide.ready && __saad.earthSide.car?.ready", 90);
  const fleet = await page.ev(`${car}.fleetCars.map(c=>({id:c.id,name:c.name,x:c.x,z:c.z}))`);
  console.log("Reserved curb locations", fleet);
  const square = fleet.find(c=>c.name==="Times Square GT"), first = fleet.find(c=>c.name==="Grand Central GT");
  assert.ok(square && first && fleet.length >= 9);
  assert.equal(await parkedBoxes(first.id), 1, "one car at each reserved curb");
  assert.equal(await parkedBoxes(0), 0, "active hangar car has no duplicate parked collider");
  await tap("KeyG"); await page.until(`${walk}.state === "walking"`, 35);
  await page.ev(`${earth}.world.street.damageParked(-2-${first.id},.16)`);
  await approach(first.id);
  await page.until(`${car}.pickupNear(${walk}.position) === ${first.id} && ${walk}.prompt?.key === 'G'`, 12);
  await page.until(`__saad.camera.position.distanceTo(${walk}.position)<4`, 15);
  assert.ok(await page.shot(join(out,"curb.png")) > 9);
  const cost = await page.ev(`(() => {const m=${earth}.world.scene.getObjectByName("Driveable curb cars");return {draws:m.count ? 1 : 0, visible:m.count, tris:m.geometry.index.count/3}})()`);
  assert.equal(cost.draws,1); console.log("Parked fleet render batch",cost);
  await tap("KeyG"); await page.until(`${walk}.state === "driving" && ${car}.vehicleId===${first.id}`, 20);
  assert.ok(await page.ev(`Math.abs(${car}.body.damage-.16)<.001`));
  assert.equal(await parkedBoxes(first.id),0,"own collider sleeps while driving");
  assert.equal(await parkedBoxes(0),1,"hangar car is left in place");
  assert.ok(await page.shot(join(out,"driving.png")) > 9);
  await page.ev('__saad.input.press("KeyW")'); await sleep(1050); await page.ev('__saad.input.release("KeyW"); __saad.input.press("Space")');
  await page.until(`${car}.canLeave`,15); await tap("KeyG"); await page.until(`${walk}.state === "walking"`,20);
  await page.ev('__saad.input.release("Space")');
  const left = await page.ev(`({x:${car}.position.x,z:${car}.position.z,damage:${car}.body.damage,dents:Array.from(${car}.body.dents)})`);
  assert.ok(Math.hypot(left.x-first.x,left.z-first.z)>.2,"city coupe moves on its tyres");
  await approach(square.id);
  await page.until(`${car}.pickupNear(${walk}.position) === ${square.id} && ${walk}.prompt?.key === 'G'`, 12);
  await tap("KeyG"); await page.until(`${walk}.state === "driving" && ${car}.vehicleId===${square.id}`,20);
  assert.equal(await parkedBoxes(first.id),1); assert.equal(await parkedBoxes(square.id),0);
  const mission = await page.ev(`(() => { const s=__saad, target=s.craft.position.clone();
    return {objective:s.runner.stage?.objective, state:s.runner.state, marked:s.runner.waypoint(target,s.earthSide.walk.position), x:target.x,z:target.z}; })()`);
  assert.equal(mission.state,"active"); assert.ok(mission.objective.includes("hangar") && mission.marked);
  assert.ok(Math.hypot(mission.x-fleet[0].x,mission.z-fleet[0].z)<.01,"mission still guides the player to the original coupe");
  const retained = await page.ev(`(() => { const c=${car}.fleetCars[${first.id}]; return {x:c.x,z:c.z,damage:c.damage,dents:Array.from(c.dents)} })()`);
  assert.ok(Math.hypot(retained.x-left.x,retained.z-left.z)<.1);
  assert.deepEqual(retained.dents,left.dents); assert.equal(retained.damage,left.damage);
  assert.ok(await page.ev(`Math.hypot(${car}.fleetCars[0].x - ${fleet[0].x}, ${car}.fleetCars[0].z - ${fleet[0].z}) < .01`));
  const parked=await page.ev(`(() => {
    const c=${car}, street=${earth}.world.street, slot=c.fleetCars[${first.id}], p=slot.position.clone(), q=slot.quaternion.clone();
    const before=street.traffic.parked.includes(slot.box);
    c.syncParkedPose(slot.id,p,q,true);
    const hidden=!street.traffic.parked.includes(slot.box) && c.pickupNear(p)===null;
    c.syncParkedPose(slot.id,p,q,false);
    const visible=street.traffic.parked.includes(slot.box) && c.pickupNear(p)===slot.id;
    const far=${earth}.world.scene.getObjectByName("Distant curb cars");
    return {before,hidden,visible,selected:c.vehicleId,tris:far.geometry.index.count/3};
  })()`);
  assert.ok(parked.before && parked.hidden && parked.visible && parked.selected===square.id,"secured cargo stops blocking traffic and releases as the same car");
  assert.ok(parked.tris<cost.tris/3); console.log("Distant coupe LOD",parked.tris,"triangles");
  await tap("KeyG"); await page.until(`${walk}.state==="walking"`,20);
  await approach(0); await page.until(`${car}.pickupNear(${walk}.position)===0 && ${walk}.prompt?.key==="G"`,12);
  await tap("KeyG"); await page.until(`${car}.vehicleId===0 && ${walk}.state==="driving" && __saad.runner.stage?.objective.includes("follow the blue line")`,20);
  // Skip only the cross-borough commute. The mission runner still receives its normal per-frame state.
  await page.ev(`(() => {
    const e=${earth}, c=e.car, anchor=c.fleetCars[${square.id}], p=c.position.clone().set(-6,0,0).applyQuaternion(anchor.quaternion).add(anchor.position);
    c.placeAt(p.x,p.z,anchor.y,1,0,true);
  })()`);
  await page.until('__saad.runner.state==="complete"',10);
  assert.deepEqual(page.errors,[]);
  console.log("PASS curb pickup, G door entry, drive, G exit, swap, single collider, persistent damage, M11 wayfinding and original-car mission completion",out);
} finally { await page.close(); }
