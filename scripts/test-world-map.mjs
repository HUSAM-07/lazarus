// The other city on the map: its pin, the world map behind U, and I from there. Both ways.
import assert from "node:assert/strict";
import {join} from "node:path";
import {open,sleep} from "./chrome.mjs";

const base = process.env.GAME_URL ?? "http://localhost:5198", out = process.env.OUT;
const side = async (mission,goal) => {
  const p = await open(base+"/?mission="+mission,{width:1440,height:900,maxSeconds:150});
  const tap = async code => { await p.ev(`i.press("${code}")`); await sleep(140); await p.ev(`i.release("${code}")`); await sleep(260); };
  const text = () => p.ev('document.querySelector(".player-map").innerText');
  const shot = async name => { if(out) await p.shot(join(out,mission+"-"+name+".png")); };
  try {
    await p.until('window.__saad?.earthSide?.active',110);
    await p.ev('window.e=__saad.earthSide;window.i=__saad.input;true');
    if(mission==="intercity"){
      await p.until('e.connection.phase==="climb"',30);
      await tap("KeyI");
      assert.equal(await p.ev("e.connection.phase"),"idle");
      await p.ev('e.air.autopilot="hover"');
    }
    await sleep(2500);
    await shot("1-near");
    let n=0;
    while(!(await text()).includes(goal+" · 11,000 km") && n++<20) await tap("KeyU");
    assert.ok(n<20,goal+" can be chosen with U");
    assert.ok(await p.ev('document.querySelector(".player-map").classList.contains("world")'));
    assert.match(await text(),/I · Fly there/);
    await p.until(`document.querySelector(".hud-prompt").innerText.includes("Fly to ${goal}")`,4);
    await shot("2-world");
    await tap("KeyU");
    assert.equal(await p.ev('document.querySelector(".player-map").classList.contains("world")'),false,"U moves on to the streets again");
    n=0; while(!(await text()).includes("11,000 km") && n++<20) await tap("KeyU");
    await tap("KeyI");
    await p.until('e.connection.phase==="climb"||e.connection.phase==="cruise"',5);
    assert.equal(await p.ev("e.connection.destination"),goal);
    console.log("PASS",goal,"on the map, chosen with U, flown to with I");
  } finally { await p.close(); }
};
const done = await Promise.allSettled([side("intercity","Dubai"),side("dubai","New York")]);
for(const d of done) if(d.status==="rejected") { console.error("FAIL",d.reason); process.exitCode=1; }
