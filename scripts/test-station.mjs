// Aboard Harbor in the real game: float to every module with the keys, look, take a picture, time the frame.
//   node scripts/test-station.mjs [--out dir] [--size 1512x945] [--bench] [cell …]     (no cells: the whole station)
//   node scripts/test-station.mjs --lids [--out dir]         the doors and lids that are hardest to get at, and in and out of a cabin
//   node scripts/test-station.mjs --mission [--out dir]      M-09 from the hatch to the seat, with the keys and the hands
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, sleep } from "./chrome.mjs";
const args = process.argv.slice(2), take = (k, d) => (args.includes(k) ? args.splice(args.indexOf(k), 2)[1] : d);
const out = take("--out", join(tmpdir(), "lazarus-station")), [w, h] = take("--size", "1512x945").split("x").map(Number);
const bench = args.includes("--bench") && args.splice(args.indexOf("--bench"), 1).length > 0;
const mission = args.includes("--mission"), lids = args.includes("--lids");
mkdirSync(out, { recursive: true });
// Where to float, in order, and what to look at there: [name, way points, look at].
const TOUR = [
  ["pma2", [[0, 0, 21.2]], [0, 0, 15]],
  ["nod2", [[0, 0, 16.5]], [0.4, 0, 12]],
  ["col", [[-2, 0, 16.5], [-5, 0, 16.5]], [-9, 0, 16.4]],
  ["jpm", [[0, 0, 16.5], [2, 0, 16.5], [6, 0, 16.5]], [12, 0, 16.6]],
  ["lab", [[0, 0, 16.5], [0, 0, 12.5], [0, 0, 9.8]], [0.2, -0.1, 5]],
  ["nod1", [[0, 0, 4], [0, 0, 0.8]], [-0.6, 0, -3]],
  ["nod3", [[0, 0, 0], [-2, 0, 0], [-4.4, 0, 0]], [-9, -0.2, 0.2]],
  ["cup", [[-6.1, 0, 0], [-6.1, -2.1, 0]], [-6, -3, 0.4]],
  ["airlk", [[-6.1, 0, 0], [-2, 0, 0], [0, 0, 0], [2, 0, 0], [3.9, 0, 0]], [7, 0, 0.1]],
  ["pma1", [[2, 0, 0], [0, 0, 0], [0, 0, -3.8]], [0, 0, -8]],
  ["fgb", [[0, 0, -5], [0, 0, -7.6]], [0, 0, -16]],
  ["sm", [[0, 0, -16.8], [0, 0, -20.5]], [0, 0, -31]],
];
let failed = 0;
const check = (name, ok, info = "") => (console.log(ok ? "PASS" : "FAIL", name, info), ok || failed++);
/** [door or lid, way points]: things stand in front of these, or they swing away from you. */
const HARD = [
  ["nod2:cqL:pc:lid", [[0, 0, 15.2], [-1.1, -0.1, 15.21]]],
  ["nod2:cqR:pc:lid", [[0, 0, 15.2], [1.1, -0.1, 15.21]]],
  ["airlk:D1:door1", [[0, 0, 15.2], [0, 0, 5], [0, 0, 0], [2, 0, 0], [3.75, 0, 0.1]]],
  ["airlk:D1:door2", [[3.75, 0, 0.1]]],
  ["cup:laptop:7:lid", [[2, 0, 0], [0, 0, 0], [-4, 0, 0], [-6.1, 0, 0], [-6.1, -1.9, 0]]],
  ["cup:laptop:8:lid", [[-6.1, -1.9, 0]]],
  ["fgb:p173", [[-6.1, 0, 0], [-4, 0, 0], [0, 0, 0], [0, 0, -4], [0, 0, -6.6]]],
];
async function hardest() {
  await p.ev(`window.__work = async (id) => {
    const a = __saad.aboard, c = a.crew, h = c.hands, k = a.things.control(id), g = c.position.clone(), eye = c.position.clone(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
    if (!k) return "no such door";
    const v0 = k.value;
    let saw = "nothing";
    const aim = () => { k.carry(g.set(...k.def.grip.at)); const d = g.sub(c.eye(eye)).normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(Math.max(-1, Math.min(1, d.y))); };
    for (let t = 0; t < 60; t++) {
      aim();
      await nap(50);
      saw = h.focus?.control?.def.id ?? h.focus?.prop?.def.id ?? "nothing";
      if (saw === id && t > 6) break;
    }
    if (saw !== id) return "in front of you: " + saw;
    __saad.input.press("KeyF"); await nap(110); __saad.input.release("KeyF");
    const [lo, hi] = k.def.range, half = (lo + hi) / 2;
    for (let t = 0; t < 140; t++) { if (!k.held) aim(); await nap(60); if ((v0 > half) !== (k.value > half) && Math.min(Math.abs(k.value - v0 - (hi - lo)), Math.abs(v0 - k.value - (hi - lo)), Math.abs(k.value - k.def.detents[0]), Math.abs(k.value - k.def.detents.at(-1))) < 0.05) return "ok"; }
    return "stayed at " + k.value.toFixed(2) + " of " + k.def.detents.at(-1).toFixed(2) + " rad; " + (h.refusal || "no word") + "; he is at " + c.position.toArray().map((v) => v.toFixed(2));
  }`);
  for (const [id, way] of HARD) {
    for (const q of way) await p.ev(`__float(${JSON.stringify(q)}, 8)`);
    for (const what of ["first F", "second F"]) {
      const r = await p.ev(`__work("${id}")`);
      check(`${id}, ${what}`, r === "ok", r);
      await p.shot(join(out, `lid-${id.replace(/\W+/g, "-")}-${what[0]}.png`));
      await sleep(500);
    }
  }
  // A cabin: in through the open doors, both shut behind him, out again; then nobody gets in.
  for (const q of [[0, 0, -4], [0, 0, 0], [0, 0, 5], [0, 0, 15.2]]) await p.ev(`__float(${JSON.stringify(q)}, 12)`);
  const x = () => p.ev("__saad.aboard.crew.position.x"), leaves = (v) => p.ev(`for (const s of ["L", "R"]) __saad.aboard.things.control("nod2:cqL:door" + s).value = ${v}`);
  await p.ev("__float([-1.24, -0.1, 15.21], 5)");
  check("Cabin: in", (await x()) < -0.88, (await x()).toFixed(2));
  await p.shot(join(out, "cabin-in.png"));
  await leaves(0);
  await sleep(300);
  await p.ev("__float([0, 0, 15.2], 6)");
  check("Cabin: out again with its doors shut", (await x()) > -0.4, (await x()).toFixed(2));
  await p.ev("__float([-1.2, -0.1, 15.21], 4)");
  check("Cabin: shut doors keep him out", (await x()) > -0.85, (await x()).toFixed(2));
  await leaves(2.6);
}
/** M-09, step by step. Every act is F (or a key) on what the hands say is in front of you. */
async function workday() {
  const key = (k, ms = 110) => p.ev(`(async () => { __saad.input.press("${k}"); await new Promise((r) => setTimeout(r, ${ms})); __saad.input.release("${k}"); await new Promise((r) => setTimeout(r, 160)); })()`);
  const go = async (...way) => { let left; for (const q of way) left = await p.ev(`__float(${JSON.stringify(q)})`); return left; };
  const stage = () => p.ev("({ n: __saad.runner.stageIndex ?? __saad.runner.index, text: __saad.runner.stage?.objective ?? null, status: __saad.runner.stage?.progress().text ?? '', state: __saad.runner.state })");
  /** Look at an item (by id or kind@cell), wait till the hands have it, press F. */
  const use = async (what) => {
    const r = await p.ev(`(async () => {
      const a = __saad.aboard, c = a.crew, h = c.hands, [kind, cell] = "${what}".split("@"), it = a.interior.items.find((i) => i.id === "${what}") ?? a.interior.items.find((i) => i.kind === kind && (!cell || i.cell === cell));
      const cam = "${what}" === "camera" && a.things.props.find((q) => q.def.kind === "camera");
      if (!it && !cam) return "no such item";
      const label = () => { const f = h.focus; return f ? ("control" in f ? f.control.def.id : f.prop.def.id) : "nothing"; };
      const at = cam ? cam.position : it.at, eye = c.eye(c.position.clone());
      for (let t = 0; t < 30; t++) {
        const d = at.clone().sub(c.eye(eye)).normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
        await new Promise((r) => setTimeout(r, 50));
        if (cam ? h.focus?.prop === cam : label().endsWith(it.id)) return "ok";
      }
      return "in front of you: " + label() + ", " + at.distanceTo(eye).toFixed(1) + " m away";
    })()`);
    if (r === "ok") await key("KeyF");
    return r;
  };
  const step = async (name, act, until, seconds) => {
    let info = "";
    try { info = await act(); await p.until(until, seconds); } catch (e) { info += " " + String(e).slice(0, 160); }
    const ok = await p.ev(`!!(${until})`), s = await stage();
    check(`M-09: ${name}`, ok, ok ? "" : `${info ?? ""} | now: ${s.text} (${s.status}) ${s.state}`);
    await p.shot(join(out, `m9-${name.replace(/\W+/g, "-")}.png`));
    return ok;
  };
  const pcs = async (rows) => { for (const [k, n] of rows) for (let i = 0; i < n; i++) await key(k, 60); };
  await go([0, 0, 21], [0, 0, 16.5], [0, 0, 12.5]);
  await step("opens the power page in Destiny", async () => {
    const at = await p.ev("__saad.aboard.interior.items.find((i) => i.kind === 'eps' && i.cell === 'lab').at.toArray()");
    await go([0, 0, 11], [0, 0, at[2]], [at[0] * 0.35, at[1] * 0.35, at[2]]);
    return use("eps@lab");
  }, "__saad.aboard.screens.open", 8);
  await step("power is back in Destiny", () => pcs([["KeyS", 4], ["Enter", 1], ["KeyW", 4], ["Enter", 1], ["KeyF", 1]]), "__saad.aboard.systems.rpcm('LA1A3A').input && !__saad.aboard.systems.rpcm('LA1A3A').tripped", 4);
  await sleep(700);
  await step("opens the air page at the scrubber", async () => {
    const at = await p.ev("__saad.aboard.interior.items.find((i) => i.kind === 'cdra' && i.cell === 'lab').at.toArray()");
    await go([0, 0, at[2]], [at[0] * 0.35, at[1] * 0.35, at[2]]);
    return use("cdra@lab");
  }, "__saad.aboard.screens.open", 8);
  await step("CO2 under 4 mmHg", () => pcs([["KeyS", 2], ["KeyD", 1], ["KeyF", 1]]), "/leak/i.test(__saad.runner.stage?.objective ?? '')", 90);
  await step("shuts Zvezda's hatch on the leak", async () => {
    await go([0, 0, 5], [0, 0, 0], [0, 0, -4], [0, 0, -8], [0, 0, -16.2]);
    return use("hatch:sm-fwd");
  }, "/Photograph/.test(__saad.runner.stage?.objective ?? '')", 14);
  await sleep(2600);
  await p.shot(join(out, "m9-hatch-shut.png"));
  await step("photographs the Moon from the Cupola", async () => {
    await go([0, 0, -8], [0, 0, -4], [0, 0, 0], [-2.5, 0, 0], [-6.1, 0, 0], [-6.1, -1.9, 0]);
    const r = await use("camera");
    if (r !== "ok") return `camera: ${r}; window: ${await use("cupola")}`;
    await sleep(2500);
    // Point at the Moon (the middle of the world), as the player would.
    await p.ev("(() => { const c = __saad.aboard.crew, e = c.eye(c.position.clone()), d = __saad.aboard.harbor.root.worldToLocal(e.clone().set(0, 0, 0)).sub(e).normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(d.y); })()");
    await sleep(900);
    await p.shot(join(out, "m9-aims.png"));
    await p.ev("(async () => { __saad.input.fireHeld = true; __saad.input.press('Mouse0'); await new Promise((r) => setTimeout(r, 900)); __saad.input.fireHeld = false; __saad.input.release('Mouse0'); })()");
    return "took the camera";
  }, "__saad.aboard.did.has('photo:moon')", 8);
  await step("back in the seat", async () => {
    await go([-6.1, 0, 0], [-2, 0, 0], [0, 0, 0], [0, 0, 5], [0, 0, 16.5], [0, 0, 21.9]);
    return use("ida");
  }, "__saad.aboard.did.has('egress')", 14);
  await sleep(1500);
  const end = await stage();
  check("M-09: complete", end.state === "complete" || end.state === "success" || end.state === "won" || !end.text, `${end.state} ${end.text ?? ""}`);
}
const p = await open("http://localhost:5198/?bench&mission=m9", { width: w, height: h, maxSeconds: 400 });
try {
  await p.until("window.__saad?.runner.def", 60);
  await sleep(1200);
  await p.ev("__saad.aboard.board()");
  await p.until("__saad.aboard.floating", 60);
  check("Aboard", true);
  // Steer with the keys only: turn to the way point, hold W, and let the walls do what they do.
  await p.ev(`window.__float = async (to, limit = 30) => {
    const s = __saad, c = s.aboard.crew, t0 = performance.now(), d = c.position.clone();
    for (;;) {
      d.set(...to).sub(c.position);
      const far = d.length();
      if (far < 0.3 || performance.now() - t0 > limit * 1000) { s.input.release("KeyW"); return +far.toFixed(2); }
      d.normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(d.y);
      if (far > 0.5 || c.velocity.length() < 0.25) s.input.press("KeyW"); else s.input.release("KeyW");
      await new Promise((r) => setTimeout(r, 30));
    } }`);
  if (mission) await workday();
  else if (lids) await hardest();
  else for (const [name, way, look] of TOUR) {
    // A stopped game would only fail every module in turn: say why, once.
    const f = await p.ev("(async () => { const f = __saad.renderer.info.render.frame; await new Promise((r) => setTimeout(r, 1500)); return __saad.renderer.info.render.frame - f; })()");
    if (f < 5) throw new Error(`the game has stopped (${f} draws in 1.5 s): ${p.errors.slice(0, 3).join(" ")}`);
    let left = 0;
    for (const q of way) left = await p.ev(`__float(${JSON.stringify(q)})`);
    await sleep(500);
    const at = await p.ev(`(() => { const c = __saad.aboard.crew, d = c.position.clone().set(...${JSON.stringify(look)}).sub(c.position).normalize(); c.yaw = Math.atan2(-d.x, -d.z); c.pitch = Math.asin(d.y); return { cell: __saad.aboard.cell, at: c.position.toArray().map((x) => +x.toFixed(2)) }; })()`);
    check(`Floats to ${name}`, left < 0.35 && at.cell === name, `${at.cell} ${at.at} ${left} m left`);
    if (left > 0.35) await p.ev(`__saad.aboard.crew.place(__saad.aboard.crew.position.clone().set(...${JSON.stringify(way.at(-1))}), __saad.aboard.crew.position.clone().set(0, 0, -1))`);
    if (args.length && !args.includes(name)) continue;
    await sleep(900);
    const lum = await p.shot(join(out, name + ".png"));
    check(`${name} is lit`, lum > 8 && lum < 235, `brightness ${lum.toFixed(0)}`);
    if (bench) console.log("  ", name, JSON.stringify(await p.ev("(() => { const b = __bench(90); return { total: b.total, gpu: b['render+gpu'], sim: b.sim, calls: b.calls, tri: b.triangles, textures: b.textures, px: b.px }; })()")));
  }
} catch (e) { check("Tour", false, String(e).slice(0, 600)); await p.shot(join(out, "error.png")).catch(() => 0); }
check("No page errors", !p.errors.length, p.errors.slice(0, 3).join(" ").slice(0, 600));
await p.close();
console.log(failed ? `${failed} failed` : "all passed", out);
process.exit(failed ? 1 : 0);
