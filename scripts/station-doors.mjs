// Can every door, drawer and lid aboard be opened AND shut? By the game's own body, hands, walls and solid things: he floats at
// many places round each (a new one for every try), looks at it, and F is pressed; then again, to shut it, first from wherever that
// left him and, if that fails, from as many other places. No browser; about a minute on eight cores.
//   node scripts/station-doors.mjs [part of an id …] [--all]        --all: a line for each, not only for those that fail
import { rolldown } from "rolldown";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { loadModule } from "./props-homes.mjs";

const CELLS = ["pma2", "nod2", "col", "jpm", "lab", "nod1", "nod3", "cup", "airlk", "pma1", "fgb", "sm"], WORKS = new Set(["door", "drawer"]), TRIES = 12, DT = 1 / 60;

if (isMainThread) {
  const t0 = Date.now(), args = process.argv.slice(2), all = args.includes("--all"), only = args.filter((a) => a[0] !== "-");
  const entry = `export { Crew } from "/src/station/crew"; export { Interactions } from "/src/station/interact"; export { Interior } from "/src/station/interior"; export { StationModule } from "/src/station/kit/module"; export { airBoxes } from "/src/station/layout"; export { boxRoom } from "/src/station/hands/physics"; export { oldHolds } from "/src/station/hands/legacy"; export { Object3D, Vector3 } from "three";`;
  const bundle = await rolldown({ input: "entry", logLevel: "silent", plugins: [{ name: "entry", resolveId: (id) => (id === "entry" ? id : id.startsWith("/src/") ? process.cwd() + id + ".ts" : null), load: (id) => (id === "entry" ? entry : null) }] });
  const { output } = await bundle.generate({ format: "esm" }), at = new URL(`../node_modules/.station-doors-${process.pid}.mjs`, import.meta.url);
  writeFileSync(at, output[0].code.replaceAll("import.meta.env", `({ BASE_URL: "/" })`));
  process.on("exit", () => rmSync(at, { force: true }));
  const todo = CELLS.flatMap((c) => loadModule(c).head.nodes.filter((n) => n.id.startsWith(`${c}:`) && WORKS.has(n.kind)).map((n) => n.id)).filter((id) => !only.length || only.some((o) => id.includes(o)));
  const results = new Map(), queue = [...todo], n = Math.min(Math.max(1, availableParallelism() - 2), queue.length);
  await Promise.all(Array.from({ length: n }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { game: at.href } });
    const next = () => (queue.length ? w.postMessage(queue.shift()) : (w.postMessage(null), done()));
    w.on("message", (r) => (r && results.set(r.id, r), next()));
    w.on("error", fail);
  })));
  const bad = [], some = [];
  for (const id of todo) {
    const r = results.get(id), k = !r.opened || !r.shut || !r.seen ? "FAIL" : r.opened < r.of * 0.5 || r.shut < r.opened * 0.5 ? "SOME" : "PASS";
    if (k === "FAIL") bad.push(id);
    if (k === "SOME") some.push(id);
    if (all || k !== "PASS") console.log(k, id.padEnd(24), `${r.label.padEnd(24)} offered ${r.seen}, opens ${r.opened}/${r.of}, shuts ${r.shut}/${r.shutOf}`, k === "PASS" ? "" : r.why);
  }
  const by = (l) => Object.entries(l.reduce((o, id) => ((o[id.split(":")[0]] = (o[id.split(":")[0]] ?? 0) + 1), o), {})).map(([c, k]) => `${k} ${c}`).join(", ") || "none";
  console.log(`${todo.length} doors and drawers: ${todo.length - bad.length} open and shut; ${bad.length} cannot be worked from anywhere (${by(bad)}); ${some.length} only from fewer than half the places (${by(some)}). ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(bad.length ? 1 : 0);
}

// ------------------------------------------------------------------ one of the workers
globalThis.fetch = () => new Promise(() => {}); // his looks are not needed, and never come
const G = await import(workerData.game), V = G.Vector3;
// The interior as interior.ts has it, without anything drawn: all its hatches open, its modules' solid things in place.
const air = Object.create(G.Interior.prototype), root = new G.Object3D(), things = new G.Interactions(root), heads = CELLS.map((c) => loadModule(c).head);
Object.assign(air, { air: G.airBoxes(), doors: new Map(), solids: [], modules: new Map(), items: [], panes: [], root, tmp: new V() });
G.oldHolds(things);
for (const head of heads) {
  const objects = head.nodes.map(() => new G.Object3D()), m = Object.assign(Object.create(G.StationModule.prototype), { asset: { head }, nodes: { objects }, root: new G.Object3D(), follow() {} });
  air.addModule(head.cell, m);
}
air.furnish(things);
const room = G.boxRoom(() => air.air), eye = new V(), p = new V(), g = new V();
let crew;
const grip = (c) => c.carry(g.fromArray(c.def.grip.at));
const face = (c) => { const d = p.subVectors(grip(c), crew.eye(eye)).normalize(); (crew.yaw = Math.atan2(-d.x, -d.z)), (crew.pitch = Math.max(-1.45, Math.min(1.45, Math.asin(d.y)))); };
// Nobody at the keys, but somebody there (without an input the hands neither wait nor give up).
const keys = { look: { x: 0, y: 0 }, fireHeld: false, down: () => false, justPressed: () => false };
const run = (s, c, until) => { for (let t = 0; t < s; t += DT) { if (until?.()) return t; if (c && !c.held) face(c); crew.update(DT, keys, air, false); } return until?.() ? s : -1; };

/** Places his middle can be, from where the thing can be looked at: spread out as far as they go. */
function places(c, front) {
  const at = grip(c).clone(), out = c.turn(new V().fromArray(c.def.grip.out)), found = [], q = new V(), e = new V();
  for (let x = -8; x <= 8; x++) for (let y = -8; y <= 8; y++) for (let z = -8; z <= 8; z++) {
    q.set(at.x + x * 0.13, at.y - 0.42 + y * 0.13, at.z + z * 0.13), e.copy(q).setY(q.y + 0.42).sub(at);
    const d = e.length();
    if (d < 0.3 || d > 1.05 || (front && e.dot(out) < 0.25 * d) || !air.free(q, 0.26) || air.depth(q, 0.18) > 0) continue;
    // Nothing of the walls between his eyes and it (the thing itself may lie a little behind the edge of the air).
    let clear = true;
    for (let k = 0.45; clear && k < 0.9; k += 0.15) clear = air.free(e.clone().multiplyScalar(k).add(at).addScaledVector(out, 0.08), 0) ;
    if (clear) found.push(q.clone());
  }
  if (!found.length) return [];
  // The middling one first, then always the one furthest from all that are taken.
  const mid = found.reduce((a, b) => a.add(b), new V()).multiplyScalar(1 / found.length), take = [found.reduce((a, b) => (a.distanceTo(mid) <= b.distanceTo(mid) ? a : b))], far = found.map((f) => f.distanceTo(take[0]));
  while (take.length < TRIES && take.length < found.length) {
    const i = far.reduce((b, v, j) => (v > far[b] ? j : b), 0);
    take.push(found[i]);
    found.forEach((f, j) => (far[j] = Math.min(far[j], f.distanceTo(found[i]))));
  }
  return take;
}
function stand(at, c) {
  crew.hands.reset(), (crew.hands.refusal = ""), (crew.hands.adrift = []), (crew.stoop = 0), crew.lean?.set(0, 0, 0);
  crew.place(at, new V(0, 0, -1)), face(c);
  run(0.35, c);
}
/** F on it. Null: it went to its next detent; else why not. */
function work(c) {
  const was = c.value, to = c.nextDetent(), h = crew.hands;
  let near = Infinity, blocked = "", said = "";
  if (!h.use({ control: c })) return `refused: ${h.refusal || "?"}`;
  const t = run(7, c, () => {
    const from = Math.min(...["L", "R"].map((s) => h.body.shoulder(s, p).distanceTo(grip(c))));
    if (from < near) (near = from), (blocked = crew.bump || crew.velocity.length() < 0.02 ? hits() : "");
    said ||= h.refusal;
    return (Math.abs(c.value - to) < 1e-4 && !c.held) || (!!said && !c.held);
  });
  if (Math.abs(c.value - to) < 1e-4) return null;
  const why = `${said ? "not near enough" : t < 0 ? "never finished" : "stopped"}, shoulder ${near.toFixed(2)} m off${blocked && `, held by ${blocked}`}${Math.abs(c.value - was) > 1e-4 ? `, ${Math.round((Math.abs(c.value - was) / Math.abs(to - was)) * 100)} % of the way` : ""}`;
  return why;
}
/** What stops him going on towards it: the edge of the air, or a solid thing. */
function hits() {
  const q = crew.position;
  for (const { list } of air.solids) for (const s of list) {
    const d = Math.hypot(Math.max(s[0] - q.x, 0, q.x - s[3]), Math.max(s[1] - q.y, 0, q.y - s[4]), Math.max(s[2] - q.z, 0, q.z - s[5]));
    if (d < 0.2) return `solid ${s.map((v) => v.toFixed(2)).join(" ")}`;
  }
  return "the walls";
}
const most = (l) => { const n = {}; for (const x of l) n[x] = (n[x] ?? 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""; };

parentPort.on("message", (id) => {
  if (id === null) return process.exit(0);
  const c = things.control(id), home = c.value, [a, b] = [home, c.nextDetent()], no = { seen: [], open: [], shut: [] };
  // A man of his own for each, so that the answer does not hang on what was tried before.
  crew?.body.root.removeFromParent();
  crew = new G.Crew(root, things, room);
  let spots = places(c, true);
  if (!spots.length) spots = places(c, false);
  let opened = 0, shut = 0, shutOf = 0, seen = 0;
  for (const s of spots) {
    c.set(a, root, false), (c.held = null);
    stand(s, c);
    const f = crew.hands.focus;
    f?.control === c ? seen++ : no.seen.push(f ? (f.control ?? f.prop).def.id : "nothing");
    const r = work(c);
    if (r) { no.open.push(r); continue; }
    opened++, shutOf++;
    // Let the hands come to rest, and shut it from here.
    run(0.6, c);
    const q = work(c);
    q ? no.shut.push(q) : shut++;
  }
  // Not from where that left him: from anywhere else?
  let elsewhere = 0, of2 = 0;
  if (!shut) {
    c.set(b, root, false);
    for (const s of places(c, false)) {
      c.set(b, root, false), (c.held = null), of2++;
      stand(s, c);
      const q = work(c);
      q ? no.shut.push(q) : elsewhere++;
    }
  }
  c.set(home, root, false);
  const at = c.def.grip.at.map((v) => v.toFixed(2)).join(" ");
  const why = `at ${at} | ${!spots.length ? "nowhere to float in front of it" : [!seen && `F offers ${most(no.seen)} instead`, no.open.length && `open: ${most(no.open)}`, no.shut.length && `shut: ${most(no.shut)}${!shut && of2 ? ` (from other places ${elsewhere}/${of2})` : ""}`].filter(Boolean).join(" | ")}`;
  parentPort.postMessage({ id, label: c.def.label, of: spots.length, seen, opened, shut: shut || elsewhere, shutOf: shut ? shutOf : of2, why });
});
parentPort.postMessage(null);
