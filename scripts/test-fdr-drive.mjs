// Run against a local Vite game. Only the starting position is staged; the player drives through the underpass.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, sleep } from "./chrome.mjs";

const url = process.env.GAME_URL ?? "http://localhost:5198";
const page = await open(url + "/?bench&mission=m11", { width: 1080, height: 720, maxSeconds: 190 });
const tap = async key => {
  await page.ev(`__saad.input.press("${key}")`);
  await sleep(140);
  await page.ev(`__saad.input.release("${key}")`);
};

// The real loaded terrain, bridge collision grid, upper driving deck and traffic lanes.
async function inspect() {
  const { BRIDGES } = await import("/src/earth/layout.ts");
  const { HALF } = await import("/src/earth/city/streets.ts");
  const terrain = e.world.terrain, boxes = [], results = [];
  const fdr = e.world.city.plan.chains.filter(c => c.name === "FDR Drive");
  const net = e.world.street.traffic.net;
  for (const bridge of BRIDGES) {
    const { a, b } = bridge, bx = b.x - a.x, bz = b.z - a.z;
    for (const chain of fdr) for (let i = 1; i < chain.pts.length; i++) {
      const p = chain.pts[i - 1], q = chain.pts[i];
      const rx = q.x - p.x, rz = q.z - p.z, det = bx * rz - bz * rx;
      if (Math.abs(det) < .001) continue;
      const t = ((p.x - a.x) * rz - (p.z - a.z) * rx) / det;
      const u = ((p.x - a.x) * bz - (p.z - a.z) * bx) / det;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const x = a.x + bx * t, z = a.z + bz * t, len = Math.hypot(rx, rz), dx = rx / len, dz = rz / len;
      const deck = e.world.city.solids.deckAt(x, z, 100);
      const lower = terrain.heightAt(x, z), directions = new Set();
      let clearance = Infinity;
      for (let along = -32; along <= 32; along++) {
        for (let side = -HALF[chain.road] + .25; side < HALF[chain.road]; side += .5) {
          const sx = x + dx * along - dz * side, sz = z + dz * along + dx * side;
          const road = terrain.heightAt(sx, sz);
          const n = e.world.landmarks.solids.query(sx, sz, .5, boxes);
          for (let j = 0; j < n; j++) {
            const box = boxes[j], vx = sx - box.x, vz = sz - box.z;
            const co = Math.cos(box.angle), sn = Math.sin(box.angle);
            if (Math.abs(vx * co - vz * sn) >= box.hx || Math.abs(vx * sn + vz * co) >= box.hz || box.y1 <= road + .15) continue;
            clearance = Math.min(clearance, box.y0 - road);
          }
        }
      }
      // Confirm the traffic planner actually sends vehicles past this point at both elevations.
      for (let lane = 0; lane < net.lanes; lane++) {
        if (net.bike[lane]) continue;
        for (let k = net.from[lane] + 1; k < net.from[lane + 1]; k++) {
          const j = k * 6, i = j - 6, pts = net.points;
          const vx = pts[j] - pts[i], vz = pts[j+2] - pts[i+2], length2 = vx*vx + vz*vz;
          if (length2 < .01) continue;
          const f = ((x - pts[i]) * vx + (z - pts[i+2]) * vz) / length2;
          if (f < 0 || f > 1 || Math.hypot(pts[i] + f*vx - x, pts[i+2] + f*vz - z) > 8) continue;
          const y = pts[i+1] + (pts[j+1] - pts[i+1]) * f;
          if (Math.abs(y - lower) < 2) directions.add(vx*dx + vz*dz > 0 ? "north" : "south");
          if (Math.abs(y - deck) < 1) directions.add(vx*bx + vz*bz > 0 ? "outbound" : "inbound");
        }
      }
      results.push({ bridge: bridge.name, clearance, deckAbove: deck-lower, directions: [...directions].sort() });
      if (bridge.name === "Manhattan Bridge") window.crossing = { x, z, dx, dz };
    }
  }
  return results;
}
function stage(direction) {
  const {x,z,dx,dz} = crossing, advance = -34 * direction, side = 2.1 * direction;
  const sx = x + dx*advance - dz*side, sz = z + dz*advance + dx*side;
  c.placeAt(sx, sz, e.world.terrain.heightAt(sx,sz), dx*direction,dz*direction);
}
try {
  await page.until("window.__saad?.earthSide?.tele.landed && __saad.earthSide.ready && __saad.earthSide.car.ready", 100);
  await page.ev("window.e=__saad.earthSide; window.w=e.walk; window.c=e.car");
  const report = await page.ev(`(${inspect})()`);
  assert.equal(report.length, 4);
  for (const r of report) {
    assert.ok(r.clearance >= 4.6, JSON.stringify(r));
    assert.ok(r.deckAbove > 14, JSON.stringify(r));
    assert.deepEqual(r.directions, ["inbound","north","outbound","south"], r.bridge);
  }
  console.table(report);
  await tap("KeyG");
  await page.until('w.state==="walking"', 30);
  await page.ev(`(${stage})(1)`);
  await page.ev(`(()=>{const v=c.fleetCars[0];const p=c.position.clone().set(-1.75,.12,.2).applyQuaternion(v.quaternion).add(v.position);
    p.y+=1e7;const to=v.position.clone();to.y=p.y;w.astro.place(p,to)})()`);
  await page.until('w.prompt?.key==="G"');
  await tap("KeyG");
  await page.until('w.state==="driving"');
  await sleep(500);
  const shot = join(process.env.TEST_OUT ?? tmpdir(), "fdr-underpass.png");
  assert.ok(await page.shot(shot) > 4);
  const progress = "(c.position.x-crossing.x)*crossing.dx + (c.position.z-crossing.z)*crossing.dz";
  for (const dir of [1,-1]) {
    if (dir === -1) await page.ev(`(${stage})(-1)`);
    await page.ev('__saad.input.press("KeyW")');
    await page.until(`(${progress})*${dir} > 32`, 23);
    await page.ev('__saad.input.release("KeyW")');
    assert.ok(await page.ev("c.body.damage<.01 && c.body.grounded>0"));
  }
  assert.deepEqual(page.errors, []);
  console.log("PASS drove the M11 coupe through the Manhattan Bridge underpass in both directions", shot);
} catch (error) {
  console.error(await page.ev('typeof crossing==="undefined"?{}:({crossing,car:c.position.toArray(),damage:c.body.damage,speed:c.body.speed,state:w.state,grounded:c.body.grounded})'));
  throw error;
} finally {
  await page.close();
}
