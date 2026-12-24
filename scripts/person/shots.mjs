// Photographs of the pilot: node scripts/person/shots.mjs <folder> <set,set…> [light=earth|studio]
import { open } from "../chrome.mjs";
const [dir, sets = "face,body", light = "earth"] = process.argv.slice(2);
// name: [yaw, height, distance, lens, look-at height, pose?, seconds?, shade?]
const F = 1.665, S = {
  face: { front: [0, F, 0.6, 34, F], three: [0.7, F, 0.6, 34, F], side: [1.57, F, 0.6, 34, F] },
  faceR: { threeR: [-0.7, F, 0.6, 34, F], sideR: [-1.57, F, 0.6, 34, F], backhead: [2.6, F + 0.1, 0.7, 34, F] },
  close: { eyes: [0.25, 1.685, 0.32, 24, 1.68], mouth: [0.3, 1.6, 0.35, 24, 1.61], ear: [1.45, 1.67, 0.4, 24, 1.66], hairline: [0.4, 1.82, 0.5, 26, 1.74] },
  bust: { bust: [0.35, 1.6, 1.5, 30, 1.45] },
  body: { bfront: [0, 1.2, 4, 28, 0.92, { mode: "idle", speed: 0 }, 1.5], bback: [3.14, 1.2, 4, 28, 0.92], bside: [1.57, 1.2, 4, 28, 0.92], bthree: [0.6, 1.2, 4, 28, 0.92] },
  mid: { mid3: [0.5, 1.6, 2.9, 14, 1.6], far13: [0.5, 1.4, 13, 5, 1.2] },
  hands: { hand: [1.2, 0.95, 0.8, 24, 0.82, { mode: "idle", speed: 0 }, 1.5], boots: [0.7, 0.5, 1.2, 26, 0.1] },
  walk: Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`walk${i}`, [1.57, 1.1, 4, 28, 0.92, { mode: "walk", speed: 1.6 }, i ? -(i / 8) : 2]])),
  walkF: Object.fromEntries([0, 2, 4, 6].map((i) => [`walkF${i}`, [0.2, 1.1, 4, 28, 0.92, { mode: "walk", speed: 1.6 }, i ? -(i / 8) : 2]])),
  run: Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [`run${i}`, [1.57, 1.1, 4, 28, 0.92, { mode: "run", speed: 4.4 }, i ? -(i / 8) : 2]])),
  runB: Object.fromEntries([0, 2, 4, 6].map((i) => [`runB${i}`, [2.4, 1.5, 3, 28, 1.1, { mode: "run", speed: 4.4 }, i ? -(i / 8) : 2]])),
  drive: { drive: [0.8, 1.7, 1.9, 34, 1.25, { mode: "drive", speed: 12, steer: 0 }, 1], driveS: [1.57, 1.4, 2.2, 34, 1.1, { mode: "drive", speed: 12, steer: 0 }, 0.2], driveT: [0.4, 1.8, 1.6, 34, 1.3, { mode: "drive", speed: 12, steer: 1.2 }, 1], drive1: [3.0, 1.95, 0.75, 60, 1.35, { mode: "drive", speed: 12, steer: 0.4 }, 1] },
  sit: { sit: [0.7, 1.3, 3, 30, 0.9, { mode: "sit", speed: 0 }, 1], air: [0.9, 1.1, 4, 28, 1, { mode: "air", speed: 2 }, 0.3] },
  shade: { shFace: [0.5, F, 0.6, 34, F, {}, 0, true], shBody: [0.6, 1.2, 4, 28, 0.92, { mode: "idle", speed: 0 }, 0.1, true] },
};
const list = sets.split(",").filter((s) => s !== "bench").flatMap((s) => Object.entries(S[s]));
const p = await open(`http://localhost:5198/person-lab.html?ui=0&live=0&light=${light}`, sets === "bench" ? { width: 3024, height: 1890, maxSeconds: 60 } : { width: 900, height: 1000, maxSeconds: 70 });
try {
  await p.until("window.__lab?.ready", 30);
  await p.ev("__lab.pose({ mode: 'idle', speed: 0, look: { yaw: 0.051, pitch: 0 } }, 2.2)");
  for (const [name, [yaw, h, d, fov, at, pose, sec, shade]] of list) {
    if (shade) await p.ev("for (const k of ['eSunColor', 'eSunHigh']) __lab.uniforms[k].value.multiplyScalar(0)");
    // sec < 0: on by an eighth of a stride, whatever the speed.
    if (pose) await p.ev(sec < 0 ? "for (let i = 0; i < 20; i++) __lab.step(__lab.stride / 160 / __lab.p.speed)" : `__lab.pose(${JSON.stringify(pose)}, ${sec})`);
    await p.ev(`__lab.shot(${yaw}, ${h}, ${d}, ${fov}, ${at})`);
    console.log(name, await p.shot(`${dir}/${name}.png`));
  }
  // What he costs: the same picture with and without him, GPU included, turn and turn about.
  if (sets === "bench") console.log(await p.ev(`(async () => { const L = __lab, r = {}; for (const [n, d] of [["1 m", 1], ["4 m", 4], ["30 m", 30]]) { L.view(0.6, 1.3, d, 40, d < 2 ? 1.5 : 0.95); const on = [], off = [], ref = []; for (let i = 0; i < 4; i++) { L.person.root.visible = true; on.push(L.bench(40)); L.person.root.visible = false; off.push(L.bench(40)); ref.push(L.bench(40)); } L.person.root.visible = true; const m = (a) => Math.min(...a); r[n] = { him: +(m(on) - m(off)).toFixed(2), control: +(m(ref) - m(off)).toFixed(2), frame: m(on) }; } return JSON.stringify(r); })()`));
} catch (e) {
  console.error(String(e).slice(0, 1500));
}
if (p.errors.length) console.log([...new Set(p.errors)].slice(0, 6).join("\n").slice(0, 4000));
await p.close();
