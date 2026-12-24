// Can each thing be taken from its home? By the game's own body and hands, among the module's own solid things: he floats up
// before it, a little to every side, and F is pressed (a few seconds, no browser).   node scripts/props-reach.mjs [name,name]
import { rolldown } from "rolldown";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadModule } from "./props-homes.mjs";

const only = process.argv[2]?.split(","), entry = `export * from "/src/station/crew"; export * from "/src/station/interact"; export { airBoxes } from "/src/station/layout"; export { boxRoom } from "/src/station/hands/physics"; export { homes, homePose, PROPS } from "/src/station/props/defs"; export { Object3D, Vector3 } from "three";`;
const bundle = await rolldown({ input: "entry", logLevel: "silent", plugins: [{ name: "entry", resolveId: (id) => (id === "entry" ? id : id.startsWith("/src/") ? process.cwd() + id + ".ts" : null), load: (id) => (id === "entry" ? entry : null) }] });
const { output } = await bundle.generate({ format: "esm" }), at = new URL(`../node_modules/.props-reach-${process.pid}.mjs`, import.meta.url);
writeFileSync(at, output[0].code.replaceAll("import.meta.env", `({ BASE_URL: "/" })`));
globalThis.fetch = () => new Promise(() => {}); // his looks are not needed, and never come
const G = await import(at).finally(() => rmSync(at));

const boxes = G.airBoxes(), V = G.Vector3, inside = (b, p, r) => ["x", "y", "z"].every((k) => p[k] - r >= b.min[k] && p[k] + r <= b.max[k]);
let bad = 0;
for (const [name, info] of Object.entries(G.PROPS)) {
  if (only && !only.includes(name)) continue;
  const home = G.homes[name], { at: spot, quat } = G.homePose(name), solids = loadModule(home.cell).head.solids, out = new V(...home.out), side = new V(-out.z, 0, out.x);
  // As interior.ts has it.
  const air = {
    air: boxes, isOpen: () => true, free: (p, r) => boxes.some((b) => inside(b, p, r)),
    depth(p, r) {
      let most = 0;
      for (const [x0, y0, z0, x1, y1, z1] of solids) {
        const d = Math.hypot(Math.max(x0 - p.x, 0, p.x - x1), Math.max(y0 - p.y, 0, p.y - y1), Math.max(z0 - p.z, 0, p.z - z1));
        most = Math.max(most, d > 0 ? r - d : r + Math.min(p.x - x0, x1 - p.x, p.y - y0, y1 - p.y, p.z - z0, z1 - p.z));
      }
      return most;
    },
  };
  const tries = [], room = G.boxRoom(() => boxes);
  for (const [off, up, across] of [[0.7, 0.14, 0], [0.55, 0.14, 0], [0.42, 0.14, 0], [0.6, 0.3, 0], [0.6, -0.1, 0], [0.6, 0.14, 0.25], [0.6, 0.14, -0.25], [0.9, 0.1, 0]]) {
    const things = new G.Interactions(new G.Object3D()), { back: _b, hold: _h, adrift: _a, ...def } = info, prop = things.addProp({ ...def, id: name, node: new G.Object3D(), home: { at: spot.toArray(), quat: quat.toArray(), kind: "velcro" } });
    const crew = new G.Crew(new G.Object3D(), things, room), eye = spot.clone().addScaledVector(out, off).addScaledVector(side, across), p = new V();
    eye.y += up;
    p.copy(eye).setY(eye.y - 0.42);
    const b = boxes.find((q) => q.cell === home.cell && !q.hatch && inside(q, spot, -0.4));
    p.clamp(b.min.clone().addScalar(0.27), b.max.clone().subScalar(0.27));
    crew.place(p, spot.clone().sub(p.clone().setY(p.y + 0.42)).normalize());
    for (let i = 0; i < 20; i++) crew.update(1 / 60, null, air, false);
    crew.hands.use({ prop });
    let t = 0;
    for (; t < 4 && prop.state !== "held"; t += 1 / 60) crew.update(1 / 60, null, air, false);
    tries.push(prop.state === "held" ? t.toFixed(1) : `-(${p.toArray().map((v) => v.toFixed(2))} > ${crew.position.toArray().map((v) => v.toFixed(2))}, ${crew.body.shoulder("R", new V()).add(crew.body.shoulder("L", p)).multiplyScalar(0.5).distanceTo(spot).toFixed(3)})`);
  }
  const got = tries.filter((t) => t[0] !== "-").length, ok = got >= 6;
  ok || bad++;
  console.log(ok ? "PASS" : "FAIL", name.padEnd(11), `${got} of ${tries.length}`, ok ? `${Math.max(...tries.filter((t) => t[0] !== "-"))} s at most` : tries.join(" "));
}
console.log(bad ? `${bad} out of reach` : "all can be taken");
process.exit(bad ? 1 : 0);
