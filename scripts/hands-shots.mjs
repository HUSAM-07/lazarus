// Photograph every hand action on the test bench (/hands-lab.html) from the first-person camera.
//   node scripts/hands-shots.mjs <out-dir> [name-filter] [--big]     (--big: 3024x1890, the size it is judged at)
// Each scene is a list of steps: a string is run in the page (`L` is window.__hl), a number lets that
// many seconds pass, ["name"] takes a picture. Chrome through scripts/chrome.mjs (muted, queued).
import { open } from "./chrome.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

const W = -0.62;
const at = (x, y, z = W) => `L.lookAt(${x},${y},${z})`;
/** Float in front of a place on the wall, at arm's working distance. */
const face = (x, y, d = 0.33, dy = 0.16) => `L.reset([${x},${y + dy},${W + d}]);${at(x, y)}`;
const W8 = (type, extra = 0) => `L.wait('${type}', ${extra})`;
const click = "L.down('Mouse0');L.run(0.05);L.up('Mouse0')";
export const SCENES = {
  rest: [face(0, 0.1, 0.9), 1.5, "L.st.pitch=-0.6", 1, ["rest"], "L.st.pitch=-1.1", 1, ["rest-down"]],
  rail: [face(0, -0.26, 0.4, 0.22), W8("grab", 0.4), ["rail-hold"], "L.view([0.45,-0.1,-0.25],[0,-0.26,-0.5])", ["rail-side"], "L.view(null)"],
  travel: [`L.reset([-1.1,0.44,-0.2],-1.57,0.05);L.pace(0.6)`, 0.6, "L.down('KeyW')", W8("grab", 0.05), ["travel-1"], 0.25, ["travel-2"], W8("grab", 0.05), ["travel-3"], "L.third(true)", ["travel-third"], "L.third(false)", "L.up('KeyW')", 0.5, ["travel-brake"], 1.5, ["travel-rest"]],
  strafe: [face(-0.4, -0.26, 0.4, 0.22) + ";L.pace(0.5)", W8("grab", 0.4), "L.down('KeyD')", W8("grab", 0.05), ["strafe-1"], 0.2, ["strafe-2"], W8("grab", 0.05), ["strafe-3"], "L.third(true)", ["strafe-third"], "L.third(false)", "L.up('KeyD')", 0.4, ["strafe-brake"], 1.5, ["strafe-rest"]],
  toggle: [face(-0.34, 0.06), 0.6, "L.use('bench:toggle')", 0.25, ["toggle-reach"], W8("touch", 0.13), ["toggle-pinch"], W8("control", 0.02), ["toggle-thrown"], "L.idle()", 0.3, ["toggle-after"]],
  breaker: [face(-0.22, 0.06), 0.6, "L.use('bench:breaker')", W8("control"), ["breaker-press"], "L.idle()"],
  button: [face(-0.1, 0.06), 0.6, "L.use('bench:button')", 0.25, ["button-reach"], W8("control"), ["button-press"], "L.idle()"],
  knob: [face(0.04, 0.06), 0.6, "L.use('bench:knob')", W8("touch", 0.13), ["knob-grip"], W8("control", 0.05), ["knob-turned"], "L.idle()"],
  dimmer: [face(0.16, 0.06), 0.6, "L.down('KeyF');L.use('bench:dimmer')", W8("touch", 0.2), "L.down('KeyE')", 0.3, ["dimmer-turning"], 0.45, ["dimmer-regrip"], "L.up('KeyE','KeyF')", "L.idle()"],
  crank: [face(0.4, 0.04), 0.6, "L.down('KeyF');L.use('bench:crank')", W8("touch", 0.2), ["crank-grip"], "L.down('KeyE')", 0.4, ["crank-1"], 0.35, ["crank-2"], 0.35, ["crank-3"], "L.up('KeyE','KeyF')", "L.idle()"],
  lever: [face(0.68, -0.02), 0.6, "L.use('bench:lever')", W8("touch", 0.13), ["lever-grip"], W8("control", 0.05), ["lever-turned"], "L.idle()"],
  door: [face(0.72, -0.62, 0.42), 0.6, "L.use('bench:door')", W8("touch", 0.13), ["door-grip"], 0.6, ["door-swing"], "L.idle()", 0.3, ["door-open"]],
  drawer: [face(-0.4, -0.6, 0.42), 0.6, "L.use('bench:latch')", W8("touch", 0.13), ["latch-pinch"], "L.idle()", "L.use('bench:drawer')", W8("touch", 0.13), ["drawer-grip"], "L.idle()", ["drawer-open"]],
  laptop: [`L.reset([-0.72,0.24,-0.26]);${at(-0.72, -0.08, W + 0.14)}`, 0.6, "L.use('bench:key')", W8("control"), ["key-press"], "L.idle()", "L.down('KeyF');L.use('bench:trackpad')", W8("touch", 0.1), "L.down('KeyE')", 0.3, ["trackpad"], "L.up('KeyE','KeyF')", "L.idle()"],
  torch: [face(-0.5, 0.36), 0.6, "L.use('bench:torch')", 0.25, ["torch-reach"], W8("take", 0), ["torch-take"], "L.idle()", 0.6, ["torch-carry"], click, W8("use", 0.4), at(0.6, -0.6), 0.6, ["torch-on"], "L.tap('KeyR')", 0.9, ["torch-inspect"], "L.down('KeyE')", 0.6, "L.up('KeyE')", ["torch-inspect-turned"]],
  camera: [face(-0.26, 0.36), 0.6, "L.use('bench:camera')", W8("take", 0), ["camera-take"], "L.idle()", 0.6, ["camera-carry"], click, 0.5, ["camera-aim"], W8("use", 0.02), ["camera-shutter"], "L.idle()"],
  pen: [face(-0.05, 0.36), 0.6, "L.use('bench:pen')", W8("take", 0), ["pen-take"], "L.idle()", 0.6, ["pen-carry"], "L.st.eye.set(-0.02,-0.3,-0.26);" + at(-0.02, -0.48), 0.8, "L.down('Mouse0')", W8("use", 1.0), ["pen-write-1"], 2.5, ["pen-write-2"], "L.up('Mouse0')", "L.idle()"],
  pouch: [face(0.16, 0.36), 0.6, "L.use('bench:pouch')", W8("take", 0), ["pouch-take"], "L.idle()", 0.6, ["pouch-carry"], "L.down('Mouse0')", W8("use", 0.3), ["pouch-drink"], "L.up('Mouse0')", "L.idle()"],
  driver: [face(0.38, 0.36), 0.6, "L.use('bench:driver')", W8("take", 0), ["driver-take"], "L.idle()", 0.6, "L.st.eye.set(0.3,-0.26,-0.26);" + at(0.3, -0.42), 0.8, "L.down('Mouse0')", W8("use", 0.25), ["driver-bolt-1"], 0.5, ["driver-bolt-2"], "L.up('Mouse0')", "L.idle()"],
  ball: [face(0.62, 0.36), 0.6, "L.use('bench:sample')", W8("take", 0), ["ball-take"], "L.idle()", 0.6, ["ball-carry"], "L.tap('KeyX')", 0.2, ["ball-pass-1"], W8("pass", 0.1), ["ball-pass-2"], "L.idle()", 0.5, ["ball-other-hand"], "L.tap('Mouse2')", 0.4, ["ball-let-go"], 1.2, ["ball-floating"], "L.use('bench:sample')", "L.wait('pass')", "L.idle()", 0.5, "L.tap('KeyT')", W8("throw", 0.05), ["ball-toss"], 0.6, ["ball-flying"]],
  stow: [face(-0.5, 0.36), 0.6, "L.use('bench:torch')", W8("take"), "L.idle()", 0.8, at(-0.5, 0.36), 0.3, "L.tap('KeyF')", 0.3, ["stow-reach"], W8("stow", 0.05), ["stow-done"], "L.idle()"],
  third: [face(0, -0.26, 0.4, 0.22), W8("grab", 0.4), "L.third(true)", ["third-rail"], "L.third(false);L.use('bench:knob')", W8("touch", 0.13), "L.third(true)", ["third-knob"]],
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2], filter = process.argv[3]?.startsWith("--") ? "" : process.argv[3] ?? "", big = process.argv.includes("--big");
  if (!dir) throw new Error("usage: node scripts/hands-shots.mjs <out-dir> [filter] [--big]");
  mkdirSync(dir, { recursive: true });
  const p = await open(`http://localhost:5198/hands-lab.html?live=0`, { width: big ? 3024 : 1512, height: big ? 1890 : 945, maxSeconds: 420 });
  try {
    await p.until("window.__hl?.ready", 40);
    await p.ev("window.L = window.__hl; 1");
    let worst = 0, seam = 0;
    for (const [name, steps] of Object.entries(SCENES)) {
      if (filter && !filter.split(",").some((f) => name.startsWith(f))) continue;
      for (const s of steps) {
        if (typeof s === "number") await p.ev(`L.run(${s}); 1`);
        else if (typeof s === "string") await p.ev(`${s}; 1`);
        else {
          await p.ev("L.draw(); 1"), await p.shot(`${dir}/${s[0]}.png`);
          // No hold may pull the skin out of shape: an edge at more than four times its length is a spike (2-3 is skin over a bent knuckle).
          const st = await p.ev("JSON.stringify(L.stretch())");
          for (const h of JSON.parse(st)) { worst = Math.max(worst, h.worst); if (h.torn) { writeFileSync(`${dir}/${s[0]}-${h.side}.pose.json`, JSON.stringify(h.pose)); delete h.pose; console.log("TORN", s[0], JSON.stringify(h)); } if (h.gap > 0.05) console.log("SEAM OPEN", s[0], h.side, h.gap, "mm"); seam = Math.max(seam, h.gap); }
        }
      }
      console.log(name, "ok");
    }
    console.log("skin: longest edge against its rest length", worst, "; widest open seam", seam, "mm");
    if (process.argv.includes("--cost")) {
      // The body against a control: the same frames with him drawn and not, turn about (GPU included); and the script alone.
      await p.ev("L.reset([0,-0.04,-0.22]); L.lookAt(0,-0.26,-0.62); L.wait('grab', 0.5); L.use('bench:knob'); L.wait('touch', 0.1); 1");
      const on = [], off = [];
      for (let i = 0; i < 5; i++) {
        on.push(await p.ev("L.show(true), L.bench(90)"));
        off.push(await p.ev("L.show(false), L.bench(90)"));
      }
      await p.ev("L.show(true); 1");
      const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
      // The first-person hands, sleeves and watch alone, against the same frames without them.
      const aOn = [], aOff = [];
      for (let i = 0; i < 7; i++) {
        aOn.push(await p.ev("L.arms(true), L.bench(90)"));
        aOff.push(await p.ev("L.arms(false), L.bench(90)"));
      }
      await p.ev("L.arms(true); 1");
      console.log(`hands and sleeves: with ${med(aOn)} ms, without ${med(aOff)} ms, cost ${(med(aOn) - med(aOff)).toFixed(2)} ms (runs ${aOn} / ${aOff})`);
      console.log(`cost at ${await p.ev("L.renderer.domElement.width + 'x' + L.renderer.domElement.height")}: with ${med(on)} ms, without ${med(off)} ms, body ${(med(on) - med(off)).toFixed(2)} ms (runs ${on} / ${off}); script ${await p.ev("L.cpu()")} ms a frame`);
    }
  } catch (e) {
    console.error(String(e).slice(0, 1500));
  }
  if (p.errors.length) console.log([...new Set(p.errors)].slice(0, 8).join("\n").slice(0, 3000));
  await p.close();
}
