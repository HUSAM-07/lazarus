// The first-person hands in the real station, not on the test page: aboard in M-09, at rest, on a rail, on a laptop
// key and on a hatch. Pictures into <out-dir>; page errors, torn skin and crossed fingers are printed.
//   node scripts/hands-game.mjs <out-dir> [rest,key,key-close,hatch,camera] [--big]     (parts: all, if none named)
import { open, sleep } from "./chrome.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

const dir = process.argv[2], big = process.argv.includes("--big");
const parts = (process.argv[3] ?? "").startsWith("--") ? [] : (process.argv[3] ?? "").split(",").filter(Boolean), part = (name) => !parts.length || parts.includes(name);
if (!dir) throw new Error("usage: node scripts/hands-game.mjs <out-dir> [--big]");
mkdirSync(dir, { recursive: true });
const p = await open("http://localhost:5198/?bench&mission=m9", { width: big ? 3024 : 1512, height: big ? 1890 : 945, maxSeconds: 700 });
const J = JSON.stringify;
/** Put him at a place looking at a point. */
const put = (at, look) => p.ev(`(() => { const c = __saad.aboard.crew, v = c.position.clone(); c.place(v.clone().set(...${J(at)}), v.clone().set(...${J(look)}).sub(v.clone().set(...${J(at)})).normalize()); c.velocity?.set(0, 0, 0); return 1; })()`);
const look = (at) => p.ev(`(() => { const c = __saad.aboard.crew, e = c.eye(c.position.clone()), d = e.clone().set(...${J(at)}).sub(e).normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); return 1; })()`);
const shot = async (name) => {
  const s = await p.ev(`(() => { const c = __saad.aboard.crew, b = c.body, h = c.hands; return { own: b.own.loaded && !b.own.broken && b.own.group.visible, cell: __saad.aboard.cell, skin: b.own.stretch().map((x) => x.worst + (x.torn ? " TORN " + x.torn : "") + (x.gap > 0.05 ? " SEAM OPEN " + x.gap + " mm" : "")), rail: [!!h.R.rail, !!h.L.rail], busy: [h.R.busy, h.L.busy] }; })()`);
  console.log(name, J(s));
  const torn = JSON.parse(await p.ev(`JSON.stringify(__saad.aboard.crew.body.own.stretch().filter((x) => x.torn))`));
  for (const h of torn) { writeFileSync(`${dir}/${name}-${h.side}.pose.json`, JSON.stringify(h.pose)); console.log("  torn", h.side, h.torn, "worst", h.worst, "at", J(h.at)); }
  await p.shot(`${dir}/${name}.png`);
};
/** The game's own picture (no HUD) at the frame when `when` first holds, and `after` ms later each: taken in the page, so a slow browser does not miss the moment. */
const snap = async (name, when, after = [0], wait = 8) => {
  const got = await p.ev(`new Promise((done) => { const cv = __saad.renderer?.domElement ?? document.querySelector("canvas"), out = [], after = ${J(after)}; let t0 = 0, start = performance.now(); const step = () => { const now = performance.now(); let ok = false; try { ok = !!(${when}); } catch {} if (!t0 && ok) t0 = now; if (t0 && now - t0 >= after[out.length]) out.push(cv.toDataURL("image/jpeg", 0.9)); if (out.length === after.length || now - start > ${wait * 1000}) return done(out); requestAnimationFrame(step); }; requestAnimationFrame(step); })`);
  got.forEach((u, i) => writeFileSync(`${dir}/${name}${after.length > 1 ? "-" + after[i] : ""}.jpg`, Buffer.from(u.split(",")[1], "base64")));
  console.log(name, got.length === after.length ? "taken" : `only ${got.length} of ${after.length}: the moment never came`, got.some((u) => u.length < 60000) ? "(a picture is nearly empty: taken before the frame was drawn?)" : "");
  return got.length;
};
const key = async (code, ms = 80) => { await p.ev(`__saad.input.press("${code}")`); await sleep(ms); await p.ev(`__saad.input.release("${code}")`); };
/** F on an item of the interior (by id or kind@cell), from `back` metres in front of it. */
const use = async (what, back) => {
  const it = await p.ev(`(() => { const a = __saad.aboard, [kind, cell] = "${what}".split("@"), it = a.interior.items.find((i) => i.id === "${what}") ?? a.interior.items.find((i) => i.kind === kind && (!cell || i.cell === cell)); return it ? { at: it.at.toArray(), id: it.id } : null; })()`);
  if (!it) return console.log(what, "no such item"), false;
  const at = it.at, n = Math.hypot(at[0], at[1]) || 1, from = back.length ? back : [at[0] - (at[0] / n) * back, at[1] - (at[1] / n) * back, at[2]];
  await put(from, at);
  for (let t = 0; t < 40; t++) {
    await look(at);
    await sleep(50);
    const f = await p.ev(`(() => { const f = __saad.aboard.crew.hands.focus; return f ? ("control" in f ? f.control.def.id : f.prop.def.id) : ""; })()`);
    if (f.endsWith(it.id)) { await key("KeyF"); return it.id; }
  }
  return console.log(what, "never in front of him:", await p.ev(`(() => { const c = __saad.aboard.crew, f = c.hands.focus; return (f ? ("control" in f ? f.control.def.id : f.prop.def.id) : "nothing") + " in focus, eye " + c.eye(c.position.clone()).toArray().map((x) => x.toFixed(2)) + ", item at ${it.at.map((x) => x.toFixed(2))}, cell " + __saad.aboard.cell; })()`)), false;
};
try {
  await p.until("window.__saad?.runner.def", 60);
  await sleep(1200);
  await p.ev("__saad.aboard.board()");
  await p.until("__saad.aboard.floating", 60);
  // At rest in Destiny, looking down at them.
  if (part("rest")) {
    await put([0, 0, 9.8], [0.05, -1, 9.3]);
    await sleep(2500);
    await shot("lab-rest");
  }
  // A laptop key, from where the game puts you, and with the eye close to it.
  // (The watcher is started before F: the press itself lasts a tenth of a second.)
  const down = `__saad.aboard.things.controls.some((k) => k.held && k.def.kind === "button" && k.value >= k.def.range[1] * 0.8)`;
  for (const [name, what, back] of [["key", "eps@lab", 0.8], ["key-close", "cdra@lab", 0.42]]) {
    if (!part(name)) continue;
    const taken = snap(name, down, [0, 120], 12);
    await sleep(200);
    const ok = await use(what, back);
    await taken;
    if (ok) await shot(`${name}-after`);
    await sleep(1200); await key("Escape"); await sleep(500);
  }
  // A hatch, from Zarya, as scripts/test-station.mjs does: F, he drifts to it, a hand shuts it.
  if (part("hatch")) {
    const c = `__saad.aboard.things.controls.find((k) => k.def.id.endsWith("hatch:sm-fwd"))`;
    await put([0, 0, -16.2], [0, 0, -18]);
    await sleep(300);
    let ok = await use("hatch:sm-fwd", [0, 0, -16.2]);
    if (!ok) { console.log("hatch: F by the hands' own use()"); ok = await p.ev(`(() => { const k = ${c}; return !!k && __saad.aboard.crew.hands.use({ control: k }); })()`); }
    // As asked: 0.3, 0.6 and 0.9 s after F (he is still drifting to it then), and then from the moment the hand is on the frame.
    if (ok) await snap("hatch-F", "true", [300, 600, 900]);
    if (ok) await snap("hatch-touch", `(() => { const k = ${c}; return k && k.held && k.value >= k.def.range[1] * 0.8; })()`, [0, 300, 600, 900], 12);
    console.log("hatch", await p.ev(`(() => { const a = __saad.aboard, h = a.crew.hands, k = ${c}; return JSON.stringify({ at: a.crew.position.toArray().map((x) => +x.toFixed(2)), refusal: h.refusal, pending: !!h.pending, grip: k && k.def.grip.at.map((x) => +x.toFixed(2)), open: a.interior.isOpen("sm-fwd") }); })()`));
    await sleep(3500); await shot("hatch-after");
    console.log("hatch", await p.ev(`JSON.stringify({ at: __saad.aboard.crew.position.toArray().map((x) => +x.toFixed(2)), open: __saad.aboard.interior.isOpen("sm-fwd") })`));
  }
  // The camera in the Cupola: taken, carried low at the right, raised to the eye with the left hand under the lens.
  if (!part("camera")) throw "done";
  await put([-6.1, -1.9, 0], [-6.0, -3, 0.4]);
  await sleep(600);
  const cam = await p.ev(`(async () => { const a = __saad.aboard, c = a.crew, h = c.hands, cam = a.things.props.find((q) => q.def.kind === "camera"); if (!cam) return "no camera"; for (let t = 0; t < 40; t++) { const e = c.eye(c.position.clone()), d = cam.position.clone().sub(e).normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); await new Promise((r) => setTimeout(r, 50)); if (h.focus?.prop === cam) return "ok"; } return "not in front: " + cam.position.distanceTo(c.eye(c.position.clone())).toFixed(2) + " m"; })()`);
  console.log("camera", cam);
  if (cam === "ok") {
    await key("KeyF");
    await sleep(2800);
    await look([-6.1, -3.2, 0.9]);
    await sleep(1000);
    await shot("camera-carry");
    // Looking down a little, to see how it hangs.
    await p.ev(`(() => { __saad.aboard.crew.pitch -= 0.45; return 1; })()`);
    await sleep(700);
    await shot("camera-carry-down");
    await p.ev(`(() => { __saad.aboard.crew.pitch += 0.45; return 1; })()`);
    await sleep(500);
    await p.ev(`(() => { __saad.input.fireHeld = true; __saad.input.press("Mouse0"); return 1; })()`);
    await sleep(600); await shot("camera-aim");
    console.log("camera: left hand", await p.ev(`(() => { const c = __saad.aboard.crew, h = c.hands, cam = h.R.prop, g = cam?.def.support; if (!g) return "no support grip"; const at = cam.position.clone().set(...g.at).applyQuaternion(cam.quaternion).add(cam.position), w = at.clone(); c.body.wrist("L", w, cam.quaternion.clone()); return JSON.stringify({ helping: h.L.helping, wristFromGrip: +w.distanceTo(at).toFixed(3) }); })()`).catch((e) => String(e)));
    await sleep(500); await shot("camera-aim-2");
    await sleep(500); await shot("camera-aim-3");
    await p.ev(`(() => { __saad.input.fireHeld = false; __saad.input.release("Mouse0"); return 1; })()`);
    await sleep(900); await shot("camera-lowered");
  }
} catch (e) {
  if (e !== "done") console.error(String(e).slice(0, 1200));
}
if (p.errors.length) console.log([...new Set(p.errors)].slice(0, 8).join("\n").slice(0, 2500));
await p.close();
