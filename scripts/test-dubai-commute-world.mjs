// DEV-only. Check the real Workday paths against the active Dubai solids and height field.
import assert from "node:assert/strict";
import {open} from "./chrome.mjs";

const base = process.env.GAME_URL ?? "http://127.0.0.1:5198";
const quality = process.env.TEST_QUALITY === "low" ? "&q=low" : "";
const p = await open(base + "/earth-lab.html?only=light&msaa=2" + quality, {
  width: 1120, height: 720, maxSeconds: 150,
});

try {
  await p.until("window.__lab?.ready", 90);
  const report = await p.ev(`(async () => {
    const w = __lab.world;
    await w.prepareDubai();
    w.setDubai(true);
    const {SHIFTS,Worker,SECONDS_PER_MINUTE} = await import("/src/earth/dubai/commutePlan.ts");
    const {LOT_FLOOR} = await import("/src/earth/dubai/commuteSites.ts");
    const {FLOOR,STOPS} = await import("/src/earth/dubai/metroLine.ts");
    if (!w.dubaiDistrict?.workday || !w.dubaiDistrict?.metro)
      throw new Error("Workday and Metro must be loaded before the commute probe");

    const boxes = [], hit = {y:0,kind:"ground",normal:__lab.camera.position.clone()};
    const radius = .28, step = .32, sampleSpacing = .16, head = 1.73;
    const grouped = new Map(), routes = new Map(), seenPlaces = new Set();
    const round = n => Math.round(n * 100) / 100;
    function record(info, type, location, body, key = "", at = "") {
      const id = [info.site,type,key].join("|");
      let violation = grouped.get(id);
      if (!violation) {
        violation = {site:info.site,kind:type,at,location,body,people:new Set(),journeys:new Set(),n:0};
        grouped.set(id,violation);
      }
      violation.people.add(info.worker);
      violation.journeys.add(info.period + " " + info.leg);
      violation.n++;
    }
    function probe(x, z, y, info, at, pose) {
      const location = [x, y, z].map(round);
      const ground = w.ground.at(x, z, y + step - 2, hit);
      if (ground.kind === "water" || Math.abs(ground.y - y) > .31 || ground.normal.y < .78) {
        const kind = ground.kind === "water" ? "water" : ground.normal.y < .78 ? "steep surface" : "footing offset";
        const body = {surface:ground.kind,y:round(ground.y),normalY:round(ground.normal.y)};
        // Cell-level grouping keeps adjacent samples and multiple workers readable.
        record(info,kind,location,body,[Math.floor(x / 2),Math.floor(z / 2)].join(","),at);
      }
      const count = w.gulfSolids.query(x, z, radius, boxes);
      for (let i = 0; i < count; i++) {
        const b = boxes[i];
        const height = head - .39 * (pose?.sit ?? 0);
        if (b.y1 <= y + step || b.y0 >= y + height) continue;
        const dx = x - b.x, dz = z - b.z, c = Math.cos(b.angle), s = Math.sin(b.angle);
        const ex = Math.max(0, Math.abs(dx * c - dz * s) - b.hx);
        const ez = Math.max(0, Math.abs(dx * s + dz * c) - b.hz);
        if (Math.hypot(ex, ez) >= radius) continue;
        const numbers = [b.x,b.z,b.hx,b.hz,b.y0,b.y1,b.angle].map(round);
        const local = info.office?.local(b);
        const chair = local && Math.abs(local.x - (info.unit * 4 - 6)) < .35 &&
          Math.abs(local.z + 9.50) < .5 && Math.max(b.hx,b.hz) < .40 && b.y1 < y + 1.2;
        if (chair && pose) {
          const person = info.office.local({x,z});
          const plantedAtSeat = Math.abs(person.x - (info.unit * 4 - 6)) < .035 &&
            Math.abs(person.z + 9.50) < .035 && pose.walk < .02;
          // The scripted sit/stand pose occupies the seat. Contact while walking
          // with the seat ahead or alongside is a separate regression.
          if (plantedAtSeat || pose.sit > .35) continue;
          record(info,"standing chair transition",location,
            {box:numbers,local:[person.x,person.z].map(round),sit:round(pose.sit),walk:round(pose.walk),time:round(pose.t)},
            numbers.join(","),at);
        } else record(info,"solid",location,numbers,numbers.join(","),at);
      }
    }
    function countRoute(path, info) {
      const summary = routes.get(info.site) ?? {samples:0,meters:0,legs:0};
      routes.set(info.site,summary);
      summary.meters += path.length;
      summary.legs++;
      seenPlaces.add(info.site);
      return summary;
    }
    function route(path, y, info) {
      const summary = countRoute(path,info);
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1], b = path.points[i];
        const length = Math.hypot(b.x-a.x, b.z-a.z);
        const segments = Math.max(1, Math.ceil(length / sampleSpacing));
        for (let j = i === 1 ? 0 : 1; j <= segments; j++) {
          const t = j / segments;
          probe(a.x + (b.x-a.x)*t,a.z + (b.z-a.z)*t,y,info,"segment " + i);
          summary.samples++;
        }
      }
    }
    function officeRoute(path, info, worker, trip, from, to) {
      const summary = countRoute(path,info);
      const count = Math.max(1,Math.ceil((to-from)/.095));
      for (let i = 0; i <= count; i++) {
        const t = from+(to-from)*i/count;
        const pose = worker.sample((trip.start+t)/SECONDS_PER_MINUTE);
        if (!pose.visible) continue;
        probe(pose.x,pose.z,pose.y,info,pose.stage,pose);
        summary.samples++;
      }
    }

    let profiles = 0;
    for (const shift of SHIFTS) {
      const worker = new Worker(shift.id);
      profiles++;
      for (const period of ["morning","evening"]) {
        const trip = shift[period];
        const info = {worker:shift.name,period,unit:shift.unit};
        const out = {...info,site:trip.from.name,leg:"street out"};
        const incoming = {...info,site:trip.to.name,leg:"street in"};
        if (trip.from===shift.office)
          officeRoute(trip.streetOut,{...out,office:trip.from},worker,trip,0,trip.endStreet);
        else route(trip.streetOut,LOT_FLOOR,out);
        if (trip.to===shift.office)
          officeRoute(trip.streetIn,{...incoming,office:trip.to},worker,trip,trip.down,trip.end+1);
        else route(trip.streetIn,LOT_FLOOR,incoming);
        route(trip.inPlatform,FLOOR,{...info,site:STOPS[trip.from.station].code+" platform",leg:"platform out"});
        route(trip.outPlatform,FLOOR,{...info,site:STOPS[trip.to.station].code+" platform",leg:"platform in"});
        // Sample the actual worker at the platform-to-car boundary. A short route
        // still uses the same seat anchor and floor; it must not snap across a gap.
        const takeoff = (trip.start + trip.board + 2.2) / SECONDS_PER_MINUTE;
        const near = worker.sample(takeoff - .003);
        const before = [near.x,near.y,near.z];
        const after = worker.sample(takeoff + .003);
        const distance = Math.hypot(after.x-before[0],after.y-before[1],after.z-before[2]);
        if (distance > .36)
          record({...info,site:STOPS[trip.from.station].code+" platform",leg:"board"},"boarding pose jump",
            before.map(round),{distance:round(distance),after:[after.x,after.y,after.z].map(round)},shift.name,"train threshold");
      }
    }
    return {
      profiles,places:seenPlaces.size,
      routes:Object.fromEntries([...routes].map(([name,s]) => [name,{...s,meters:round(s.meters)}])),
      issues:[...grouped.values()].map(a => ({...a,people:[...a.people],journeys:[...a.journeys]})),
    };
  })()`);

  assert.equal(report.profiles, 8, "all persistent workers loaded");
  assert.equal(report.places, 8, "four offices/residences and four platforms");
  for (const [name, route] of Object.entries(report.routes))
    console.log(`${name}: ${route.legs} legs, ${route.meters} m, ${route.samples} samples`);
  for (const issue of report.issues) console.error(JSON.stringify(issue));
  assert.deepEqual(p.errors, [], "browser errors");
  assert.equal(report.issues.length, 0, `${report.issues.length} groups of blocked or unsupported commute samples`);
  console.log("PASS all loaded Dubai worker street journeys, station platforms and boarding thresholds");
} finally {
  await p.close();
}
