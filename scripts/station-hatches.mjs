// F on an open hatch: how soon does it start to shut, and is it shut, from both sides of every one? And open again? The game's own
// aboard.ts, crew and hands among the walls and solid things; no browser, 20 s. Slow: more than 4 s till it moves (he must drift to its frame, push, and back out of its way).   node scripts/station-hatches.mjs
import { rolldown } from "rolldown";
import { rmSync, writeFileSync } from "node:fs";
import { loadModule } from "./props-homes.mjs";

const CELLS = ["pma2", "nod2", "col", "jpm", "lab", "nod1", "nod3", "cup", "airlk", "pma1", "fgb", "sm"], DT = 1 / 60;
const entry = `export { Aboard } from "/src/station/aboard"; export { Crew } from "/src/station/crew"; export { Interactions } from "/src/station/interact"; export { Interior } from "/src/station/interior"; export { StationModule } from "/src/station/kit/module"; export { airBoxes, HATCHES } from "/src/station/layout"; export { oldHolds, oldItems, oldRoom } from "/src/station/hands/legacy"; export { Color, Object3D, Vector3 } from "three";`;
const bundle = await rolldown({ input: "entry", logLevel: "silent", plugins: [{ name: "entry", resolveId: (id) => (id === "entry" ? id : id.startsWith("/src/") ? process.cwd() + id + ".ts" : null), load: (id) => (id === "entry" ? entry : null) }] });
const { output } = await bundle.generate({ format: "esm" }), at = new URL(`../node_modules/.station-hatches-${process.pid}.mjs`, import.meta.url);
writeFileSync(at, output[0].code.replaceAll("import.meta.env", `({ BASE_URL: "/" })`));
globalThis.fetch = () => new Promise(() => {});
const G = await import(at).finally(() => rmSync(at)), V = G.Vector3;

let failed = 0;
const closable = G.HATCHES.filter((h) => h.passage && h.closable), slowest = { start: 0, shut: 0 };
for (const h of closable) for (const side of [-1, 1]) for (const away of [0, 0.5, 0.9]) {
  const root = new G.Object3D(), things = new G.Interactions(root), air = Object.create(G.Interior.prototype), boxes = G.airBoxes();
  Object.assign(air, { boxes, air: boxes, shut: new Set(), doors: new Map(), solids: [], modules: new Map(), items: [], panes: [], root, tmp: new V() });
  G.oldHolds(things);
  for (const c of CELLS) { const head = loadModule(c).head; air.addModule(c, Object.assign(Object.create(G.StationModule.prototype), { asset: { head }, nodes: { objects: head.nodes.map(() => new G.Object3D()) }, root: new G.Object3D(), follow() {} })); }
  // As interior.ts, addDoor and update: 2.4 s from open to shut.
  for (const k of closable) air.doors.set(k.id, { def: k, seconds: 2.4, t: 1, open: true, pose() {} }), air.items.push({ id: `hatch:${k.id}`, kind: "hatch", cell: k.a, label: k.label, at: new V(...k.at) });
  air.setLight = () => {};
  air.update = (dt) => { for (const d of air.doors.values()) d.t += Math.sign(+d.open - d.t) * Math.min(Math.abs(+d.open - d.t), dt / d.seconds); };
  const a = Object.create(G.Aboard.prototype), said = [];
  Object.assign(a, { state: "in", cell: h.a, did: new Set(), things, interior: air, sides: new Map(), shutting: null, bumped: 0, tmp: new V(), tmp2: new V(), q4: new G.Color(), ev: { toast: (t, s) => said.push(t + (s ? ` (${s})` : "")), sound() {} }, screens: { open: false, update() {}, input() {}, show() {} }, systems: { update() {}, lighting: () => ({ level: 1, emergency: 0 }) } });
  a.crew = new G.Crew(root, things, G.oldRoom(air));
  G.oldItems(things, air, (it) => a.use(it), () => false, () => "");
  air.furnish(things);
  // He comes from his side and stops: in the hatchway, half a metre short of it, or nearly a metre.
  const p = new V(...h.at), crew = a.crew, eye = new V(), g = new V(), press = { F: false };
  p[h.axis] += side * 1.0;
  if (h.axis !== "y") p.y -= 0.1;
  const input = { look: { x: 0, y: 0 }, fireHeld: false, down: () => false, justPressed: (k) => k === "KeyF" && press.F };
  const c = things.controls.find((k) => k.def.id.endsWith(`:hatch:${h.id}`));
  const face = () => { const d = c.carry(g.fromArray(c.def.grip.at)).sub(crew.eye(eye)).normalize(); (crew.yaw = Math.atan2(-d.x, -d.z)), (crew.pitch = Math.max(-1.45, Math.min(1.45, Math.asin(d.y)))); };
  crew.place(p, new V(0, 0, -1)), face();
  for (let i = 0; i < 10; i++) a.update(DT, input);
  crew.position[h.axis] = h.at[{ x: 0, y: 1, z: 2 }[h.axis]] + side * away;
  for (let i = 0; i < 20; i++) face(), a.update(DT, input);
  const f = crew.hands.focus?.control, turn = (open) => {
    let start = -1, done = -1;
    for (let t = 0; t < 14 && done < 0; t += DT) {
      press.F = t === 0;
      if (!c.held) face();
      // (Looking at something else at that moment, F would take that: here it is always the hatch.)
      if (press.F) crew.hands.focus = { control: c };
      a.update(DT, input);
      const d = air.doors.get(h.id);
      if (start < 0 && d.open === open) start = t;
      if (d.t === +open) done = t;
    }
    return [start, done];
  };
  const [s, e] = turn(false), end = crew.position[h.axis] - h.at[{ x: 0, y: 1, z: 2 }[h.axis]];
  for (let i = 0; i < 60; i++) a.update(DT, input);
  const [s2, e2] = e < 0 ? [-1, -1] : turn(true), ok = e >= 0 && e2 >= 0 && s < 4 && s2 < 4;
  ok || failed++;
  slowest.start = Math.max(slowest.start, s, s2), slowest.shut = Math.max(slowest.shut, e, e2);
  console.log(ok ? "PASS" : "FAIL", h.id.padEnd(11), `${h.axis}${side < 0 ? "-" : "+"} side, ${away} m off (${(side < 0 ? h.swing < 0 : h.swing > 0) ? "door's" : "far"} side): starts to shut ${s.toFixed(1)} s after F, shut ${e.toFixed(1)}; opens ${s2.toFixed(1)}, open ${e2.toFixed(1)}`, `ends ${end.toFixed(2)}`, f === c ? "" : `offered ${f?.def.id}`, ok ? "" : said.join(" / "));
}
console.log(failed ? `${failed} too slow or stuck` : "every hatch shuts and opens from both sides", `slowest: starts ${slowest.start.toFixed(1)} s, done ${slowest.shut.toFixed(1)} s`);
process.exit(failed ? 1 : 0);
