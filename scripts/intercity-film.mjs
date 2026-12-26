// The flight between the cities, as the player sees it: a picture every few seconds and the pace of the frames.
// node scripts/intercity-film.mjs <dir> [back] [cockpit] [quick | fast] [seconds between pictures]
// "quick" jumps from moment to moment (under a minute, for looking); "fast" presses I; without them the whole flight is flown and its frames are timed.
import { mkdirSync } from "node:fs";
import { open, sleep } from "./chrome.mjs";
const dir = process.argv[2] ?? "film", back = process.argv.includes("back"), cockpit = process.argv.includes("cockpit"), every = Number(process.argv.at(-1)) || 6;
mkdirSync(dir, { recursive: true });
const url = (process.env.GAME_URL ?? "http://localhost:5199") + (back ? "/?mission=dubai" : "/?mission=intercity");
const p = await open(url, { width: 1440, height: 900, maxSeconds: 330 });
try {
  await p.until("window.__saad?.earthSide?.active", 120);
  await p.ev("window.e=__saad.earthSide;window.i=__saad.input;true");
  if (back) await p.ev("e.connection.start()");
  const t0 = Date.now();
  await p.until('e.connection.phase==="cruise"', 90);
  console.log("left the hover after", ((Date.now() - t0) / 1000).toFixed(1), "s");
  if (cockpit) await p.ev('__saad.chase.togglePerson();true');
  if (process.argv.includes("quick")) {
    await p.ev("e.connection.hurry=true");
    for (const y of [4000, 12000, 19000, 30000]) {
      await p.until(`e.air.position.y>${y}||e.connection.leg!=="up"`, 40);
      await p.shot(`${dir}/up-${y}.png`);
    }
    await p.until('e.connection.leg==="over"', 40);
    await p.ev("e.connection.hurry=false;e.connection.rate=1;true");
    for (const [leg, times] of [["over", [3, 12, 20, 27, 33, 38, 42, 46, 51, 56]], ["down", [4, 12, 18, 23, 28, 34, 42]]])
      for (const t of times) {
        await p.ev(`e.connection.leg="${leg}";e.connection.clock=${t};true`);
        await sleep(leg === "down" ? 1300 : 700);
        await p.shot(`${dir}/${leg}-${String(t).padStart(2, "0")}.png`);
      }
    console.log("errors", p.errors, ((Date.now() - t0) / 1000).toFixed(0) + " s");
  } else {
  // Frame times and the biggest jumps of the camera round the ship, leg by leg.
  await p.ev(`(()=>{
    window.film={};let last=performance.now(),pos=null,dir=null;const V=e.air.position.constructor;
    const f=()=>{const now=performance.now(),c=e.connection,k=c.phase==='cruise'?c.leg:c.phase,s=film[k]??={ms:[],turn:0,shift:0};s.ms.push(now-last);if(now-last>45)(film.slow??=[]).push([k,+(c.clock).toFixed(1),Math.round(e.air.position.y),Math.round(now-last)]);
      const cam=__saad.camera,off=cam.position.clone().sub(e.air.position),d=new V(0,0,-1).applyQuaternion(cam.quaternion),dt=(now-last)/1000;
      if(pos){const w=dir.angleTo(d),m=off.distanceTo(pos);if(w/Math.max(dt,.016)>s.turn)s.turn=w/Math.max(dt,.016);if(m/Math.max(dt,.016)>s.shift)s.shift=m/Math.max(dt,.016);}
      pos=off;dir=d;last=now;requestAnimationFrame(f)};requestAnimationFrame(f);return true})()`);
  if (process.argv.includes("fast")) await p.ev("e.connection.hurry=true");
  for (let n = 0; ; n++) {
    const at = await p.ev("({phase:e.connection.phase,leg:e.connection.leg,t:+(e.connection.clock??0).toFixed(1),y:Math.round(e.air.position.y),v:Math.round(e.air.speed),x:Math.round(e.air.position.x),z:Math.round(e.air.position.z),what:document.querySelector('.route strong')?.textContent,km:document.querySelector('.route-km')?.textContent})");
    const name = `${String(n).padStart(2, "0")}-${at.phase === "cruise" ? at.leg : at.phase}.png`;
    console.log(name, JSON.stringify(at), await p.shot(`${dir}/${name}`));
    if (at.phase !== "cruise") break;
    await sleep(every * 1000);
  }
  await sleep(4000);
  await p.shot(`${dir}/99-approach.png`);
  const film = await p.ev("film");
  console.log("slow frames (leg, clock, height, ms)", JSON.stringify(film.slow ?? []));
  delete film.slow;
  for (const [k, s] of Object.entries(film)) {
    const ms = s.ms.sort((a, b) => a - b);
    console.log(k.padEnd(9), "frames", ms.length, "median", ms[ms.length >> 1].toFixed(1), "p95", ms[Math.floor(ms.length * 0.95)].toFixed(1), "worst", ms.slice(-4).map((x) => Math.round(x)).join(" "), "turn", s.turn.toFixed(2), "rad/s  shift", s.shift.toFixed(0), "m/s");
  }
  console.log("errors", p.errors);
  }
} finally { await p.close(); }
