// A frame aboard the station, in the real game at a MacBook's 3024x1890, and what its parts cost.
//   node scripts/bench-station.mjs [--only unity,destiny] [--ablate hands,props,room,bloom,msaa,post] [--rounds 8]
// Each ablation is timed turn about with the whole picture ("whole", and "again": the same once more, for the noise).
import { open, sleep } from "./chrome.mjs";
const opt = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const only = opt("--only", "").split(",").filter(Boolean), rounds = Number(opt("--rounds", "8"));
/** Eye, looked-at point (metres, station's own axes). */
const VIEWS = { destiny: [[0, 0.1, 12.6], [0, 0, 4]], unity: [[0, 0.1, 0.9], [0.1, 0, -1.4]], harmony: [[0, 0.05, 16.2], [0.3, 0.1, 19]], tranquility: [[-2.4, 0.1, 0], [-7, 0, 0]], zvezda: [[0, 0.1, -21], [0, 0, -30]] };
/** What each one switches off (js on, js off). */
const PARTS = {
  again: ["", ""],
  hands: ["A.crew.object && (A.crew.object.visible = false); HANDS(false)", "A.crew.object && (A.crew.object.visible = true); HANDS(true)"],
  props: ["PROPS(false)", "PROPS(true)"],
  room: ["A.interior.root.visible = false", "A.interior.root.visible = true"],
  bloom: ["__ablate('bloom', false)", "__ablate('bloom', true)"],
  msaa: ["__ablate('msaa', false)", "__ablate('msaa', true)"],
  half: ["__quality({ ratio: 1 })", "__quality({ ratio: 2 })"],
};
const USUAL = Object.keys(PARTS).slice(1).join(",");
// What lies outside, and the picture's effects: only when asked for by name. "all": nothing drawn, effects alone.
for (const k of ["godrays", "sky", "moon", "earth", "debris", "ship", "dust", "patch", "reflections", "rt", "station"]) PARTS[k] = [`__ablate('${k}', false)`, `__ablate('${k}', true)`];
PARTS.all = ["__saad.scene.visible = false", "__saad.scene.visible = true"];
const parts = ["again", ...opt("--ablate", USUAL).split(",").filter(Boolean)];
const p = await open("http://localhost:5198/?bench&mission=m9", { width: 1512, height: 945, maxSeconds: 260 });
await p.send("Emulation.setDeviceMetricsOverride", { width: 1512, height: 945, deviceScaleFactor: 2, mobile: false });
await p.until("window.__saad?.runner.def", 60);
await sleep(1000);
const t0 = Date.now();
await p.ev("__saad.aboard.board(); 1");
await p.until("__saad.aboard.floating", 90);
console.log(`let in after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await p.ev(`(() => { window.A = __saad.aboard;
  window.PROPS = (on) => { for (const q of A.things.props) if (q.def.id.startsWith("prop:") && q.def.node.children[0]) q.def.node.children[0].visible = on; };
  window.HANDS = (on) => { const h = A.crew.hands, o = h.object ?? h.arms?.object ?? h.root; if (o) o.visible = on; else window.noHands = true; };
  window.LOOK = (eye, to) => { const V = A.crew.position.constructor, e = new V(...eye); e.y -= 0.42; A.crew.place(e, new V(...to).sub(new V(...eye)).normalize()); };
  return 1; })()`);
const mid = (a) => { const s = [...a].sort((x, y) => x - y), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
for (const [name, [eye, to]] of Object.entries(VIEWS)) {
  if (only.length && !only.includes(name)) continue;
  await p.ev(`__quality({ ratio: 2 }); LOOK(${JSON.stringify(eye)}, ${JSON.stringify(to)}); 1`);
  await sleep(2500);
  const t = Object.fromEntries(["whole", ...parts].map((k) => [k, []])); let first;
  for (let i = 0; i < rounds; i++) for (const k of i % 2 ? ["whole", ...parts] : [...parts, "whole"]) {
    const b = await p.ev(`(() => { ${PARTS[k]?.[0] ?? ""}; const b = __bench(6); ${PARTS[k]?.[1] ?? ""}; return b; })()`);
    t[k].push(b.total.med);
    if (k === "whole") first = b;
  }
  const w = mid(t.whole);
  console.log(`${name.padEnd(12)} whole ${w.toFixed(1)} ms (sim ${first.sim.med}, hud ${first.hud.med}; ${first.calls} draws, ${(first.triangles / 1e6).toFixed(2)} M triangles, ${first.px.join("x")}) | without: ${parts.map((k) => `${k} ${(mid(t[k]) - w).toFixed(1)}`).join(", ")}`);
}
if (p.errors.length) console.log([...new Set(p.errors)].slice(0, 4).join("\n").slice(0, 1500));
await p.close();
