// The things to pick up, without a browser (half a minute).   node scripts/props-test.mjs [name,name]
// For each: its shape's size, fingers that close on it, a home in free air with nothing of the module inside it, and a whole
// round by the real hands: taken from its wall, held, put back exactly where it was.
import { registerHooks } from "node:module";
import { readFileSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
// The game's files import one another without ".ts", and data as modules (the bundler's way); Node wants it said.
registerHooks({
  resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith(".")) try { return next(spec + ".ts", ctx); } catch { return next(spec + "/index.ts", ctx); } throw e; } },
  load(url, ctx, next) { return url.endsWith(".json") ? { format: "module", shortCircuit: true, source: `export default ${readFileSync(new URL(url), "utf8")}` } : next(url, ctx); },
});
const { Matrix4, Object3D, Quaternion, Vector3 } = await import("three");
const [M, A, I, H, L, D, { unpack }, { loadModule, triangles }] = await Promise.all(["../src/station/hands/model.ts", "../src/station/hands/arm.ts", "../src/station/interact.ts", "../src/station/hands/index.ts", "../src/station/layout.ts", "../src/station/props/defs.ts", "../src/station/props/asset.ts", "./props-homes.mjs"].map((f) => import(f)));
let failed = 0, passed = 0;
const t0 = Date.now(), mm = (v) => (v * 1000).toFixed(1) + " mm", only = process.argv[2]?.split(",");
const check = (name, ok, info = "") => (ok ? passed++ : failed++, ok || console.log("FAIL", name, info));

const file = (f) => new URL(`../public/station/${f}`, import.meta.url), raw = gunzipSync(readFileSync(file("props.bin"))), shapes = unpack(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const size = (statSync(file("props.bin")).size + statSync(file("props.webp")).size) / 1e6;
check("files: 2.5 MB together", size <= 2.5, `${size.toFixed(2)} MB`);

/** The rigid part of a shape: its corners (m), every few. */
function corners(s, step = 1) {
  const a = s.geometry.getAttribute("aAt"), out = [];
  for (let i = 0; i < a.count; i += step) if (a.getW(i) < 256) out.push(new Vector3(a.getX(i), a.getY(i), a.getZ(i)).multiplyScalar(s.step).add(s.lo));
  return out;
}
/** A trunk under the eyes, turned with the view: enough for the hands to plan against (as in hands-test.mjs). */
function trunk() {
  const inv = new Quaternion(), Y = new Vector3(0, 1, 0);
  const b = { chestAt: new Vector3(), chestQuat: new Quaternion(), occluders: new Float32Array(64), arms: { L: A.newArm(-1), R: A.newArm(1) },
    place(eye, yaw) { b.chestQuat.setFromAxisAngle(Y, yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.22)); b.chestAt.set(0, -0.38, 0.15).applyAxisAngle(Y, yaw).add(eye); inv.copy(b.chestQuat).invert(); },
    toChest: (p, out) => out.copy(p).sub(b.chestAt).applyQuaternion(inv), fromChest: (p, out) => out.copy(p).applyQuaternion(b.chestQuat).add(b.chestAt),
    shoulder: (side, out) => b.fromChest(out.set(side === "R" ? 0.185 : -0.185, 0.18, 0.007), out),
    reach(side, wrist, quat, dt) { const a = b.arms[side]; A.solveArm(a, b.toChest(wrist, new Vector3()), inv.clone().multiply(quat), dt); return a; },
    wrist(side, pos, quat) { const a = b.arms[side]; b.fromChest(a.wristAt, pos); quat.copy(b.chestQuat).multiply(a.wristQuat); }, fingers() {}, finish() {} };
  return b;
}

const boxes = L.airBoxes(), solids = new Map(), list = Object.entries(D.PROPS).filter(([n]) => !only || only.includes(n));
/** A module's surfaces as points a centimetre apart at most, by 10 cm cells. */
function surface(cell) {
  if (solids.has(cell)) return solids.get(cell);
  const near = new Map(), want = list.filter(([n]) => D.homes[n].cell === cell).map(([n]) => D.homePose(n).at);
  triangles(loadModule(cell), (a, b, c) => {
    if (!want.some((w) => Math.min(...[0, 1].map((k) => Math.max(...[0, 1, 2].map((j) => (k ? w.getComponent(j) - Math.max(a[j], b[j], c[j]) : Math.min(a[j], b[j], c[j]) - w.getComponent(j)))))) > -9 && [0, 1, 2].every((j) => Math.min(a[j], b[j], c[j]) < w.getComponent(j) + 0.32 && Math.max(a[j], b[j], c[j]) > w.getComponent(j) - 0.32))) return;
    const n = Math.min(60, Math.ceil(Math.max(Math.hypot(...a.map((v, j) => v - b[j])), Math.hypot(...a.map((v, j) => v - c[j])), Math.hypot(...b.map((v, j) => v - c[j]))) / 0.01));
    for (let i = 0; i <= n; i++) for (let k = 0; k <= n - i; k++) {
      const p = a.map((v, j) => v + ((b[j] - v) * i + (c[j] - v) * k) / n);
      if (!want.some((w) => Math.hypot(p[0] - w.x, p[1] - w.y, p[2] - w.z) < 0.32)) continue;
      const key = p.map((v) => Math.floor(v * 10)).join();
      (near.get(key) ?? near.set(key, []).get(key)).push(p);
    }
  });
  solids.set(cell, near);
  return near;
}

for (const [name, p] of list) {
  const s = shapes.get(name);
  if (!s) { check(`${name}: has a shape`, false); continue; }
  const tris = s.geometry.index.count / 3;
  check(`${name}: 1,000 to 12,000 triangles`, tris >= 1000 && tris <= 12000, String(tris));
  // What fingers close on is what is seen.
  const field = (v) => I.solidsDistance(p.solid, v.x, v.y, v.z), hard = corners(s), far = Math.max(...hard.map(field));
  const g0 = new Vector3(...p.grips[0].at), near = hard.filter((v) => v.distanceTo(g0) < 0.03), proud = Math.max(0, ...near.map(field));
  check(`${name}: near the hand nothing is seen more than 6 mm outside its solids`, proud < 0.006, mm(proud));
  check(`${name}: nor anything rigid 45 mm outside elsewhere`, far < 0.045, mm(far));

  // Fingers: from the open shape to the thing.
  for (const g of p.grips) {
    const k = M.shapeFor(g.shape, g.radius ?? 0.017), at = new Vector3(...g.at), out = new Vector3(...g.out), axis = g.axis ? new Vector3(...g.axis) : null, pos = new Vector3(), q = new Quaternion(), w = new Vector3(), pose = M.pose();
    let best = null;
    for (const left of g.hand ? [g.hand === "L"] : [false, true]) for (const turn of g.flip === false || !k.anchor.flip ? [0] : [0, Math.PI]) {
      M.wristFor(k.anchor, at, out, axis, turn, left, pos, q);
      const f = (v) => field(w.set(left ? -v.x : v.x, v.y, v.z).applyQuaternion(q).add(pos)), hand = (v) => (v.applyQuaternion(q.clone().invert()), (v.x *= left ? -1 : 1), v);
      if (g.thumb) {
        // On the margin of the face, and every finger that touches behind it.
        const miss = (M.aimThumb(hand(new Vector3(...g.thumb).sub(pos)), hand(axis.clone().negate()), k.shut, k.shut, f), M.pad(k.shut, 0, new Vector3())).distanceTo(hand(new Vector3(...g.thumb).sub(pos)));
        const on = M.close(k.open, k.shut, f, pose, M.PRESS, k.active & 30), front = [1, 2, 3, 4].filter((i) => on & (1 << i)).map((i) => { const v = M.pad(pose, i, new Vector3()); return f(v), w.z - g.at[2]; });
        best = { ok: miss < 0.009 && (on & 6) === 6 && Math.max(...front) < 0.001 && M.deepest(pose, f) > -0.002, touched: on, deep: M.deepest(pose, f), miss, front: Math.max(...front) };
        continue;
      }
      const touched = M.close(k.open, k.shut, f, pose, M.PRESS, k.active), deep = M.deepest(pose, f), need = g.shape === "wrap" ? 31 : g.shape === "clamp" ? 7 : 3;
      const r = { ok: (touched & need) === need && deep > -0.0015, touched, deep };
      if (!best || (r.ok && !best.ok)) best = r;
    }
    check(`${name}: ${g.name ?? "hold"} (${g.shape}): thumb and fingers meet on it, none inside`, best.ok, `fingers ${best.touched.toString(2)}, nearest skin ${mm(best.deep)}${best.miss ? `, thumb off by ${mm(best.miss)}, fingers in front ${mm(best.front)}` : ""}`);
  }

  // Home.
  const home = D.homes[name], { at, quat } = D.homePose(name), inv = quat.clone().invert(), air = boxes.filter((b) => b.cell === home.cell), v = new Vector3();
  check(`${name}: its home is in ${home.cell}'s air`, air.some((b) => b.min.x - 0.4 < at.x && b.max.x + 0.4 > at.x && b.min.y - 0.4 < at.y && b.max.y + 0.4 > at.y && b.min.z - 0.4 < at.z && b.max.z + 0.4 > at.z), at.toArray().map((x) => x.toFixed(2)).join(" "));
  let worst = 1, where = null;
  const grid = surface(home.cell), c = at.toArray().map((x) => Math.floor(x * 10));
  for (let i = -4; i < 5; i++) for (let j = -4; j < 5; j++) for (let k = -4; k < 5; k++) for (const q of grid.get([c[0] + i, c[1] + j, c[2] + k].join()) ?? []) { const d = field(v.set(...q).sub(at).applyQuaternion(inv)); if (d < worst) (worst = d), (where = q); }
  check(`${name}: nothing of the module is inside it at home`, worst > -0.0015, `${mm(worst)} at ${where?.map((x) => x.toFixed(3))}`);
  const outward = new Vector3(...home.out).normalize(), wall = new Vector3(...home.wall), lowest = Math.min(...hard.map((x) => v.copy(x).applyQuaternion(quat).add(at).sub(wall).dot(outward)));
  check(`${name}: it lies on its wall, neither in it nor off it`, lowest > -0.003 && (lowest < 0.004 || home.kind !== "velcro" || !!p.hold), mm(lowest));

  // A whole round with the real hands, floating before it.
  const things = new I.Interactions(new Object3D()), log = [], b = trunk();
  things.on((e) => e.prop && log.push(e.type));
  const { back: _b, hold: _h, adrift: _a, ...def } = p, prop = things.addProp({ ...def, id: name, node: new Object3D(), home: { at: at.toArray(), quat: quat.toArray(), kind: "velcro" } });
  const hands = new H.Hands(b, things, null), look = outward.clone().negate(), eye = at.clone().addScaledVector(outward, 0.34).add(new Vector3(0, 0.14, 0));
  look.copy(at).sub(eye).normalize();
  const st = { eye, yaw: Math.atan2(-look.x, -look.z), pitch: Math.asin(look.y), velocity: new Vector3(), moving: false, keys: null }, run = (n, until) => { for (let i = 0; i < n; i++) { hands.update(1 / 120, st); if (until?.()) return true; } return false; };
  run(30);
  hands.use({ prop });
  const took = run(300, () => log.includes("take"));
  check(`${name}: a hand takes it`, took && prop.state === "held", log.join(" "));
  if (!took) continue;
  run(100);
  hands.stow(hands[prop.hand]);
  const back = run(300, () => log.includes("stow")), off = prop.position.distanceTo(at), turned = prop.quaternion.angleTo(quat);
  check(`${name}: and puts it back where it was`, back && prop.state === "stowed" && off < 1e-4 && turned < 1e-3, `${log.join(" ")} ${mm(off)}`);
}
// Adrift: they start in free air, keep moving, slowly, and are in their module (or its hatchway) four minutes on, though pushed.
{
  const { air } = await import("../src/station/props/air.ts"), { Loose, boxRoom } = await import("../src/station/hands/physics.ts");
  const things = new I.Interactions(new Object3D()), inside = (v, pad = 0) => boxes.find((b) => !b.hatch && b.containsPoint?.(v)) ?? boxes.find((b) => ["x", "y", "z"].every((k) => v[k] >= b.min[k] - pad && v[k] <= b.max[k] + pad));
  const loose = new Loose(things, boxRoom(() => boxes)), items = list.filter(([, p]) => p.adrift).map(([name, { back: _b, hold: _h, adrift, ...def }], i) => {
    const node = new Object3D(); node.position.set(...adrift);
    const prop = things.addProp({ ...def, id: name, node }), cell = inside(prop.position)?.cell;
    check(`${name}: starts adrift in free air`, boxes.some((b) => ["x", "y", "z"].every((k) => prop.position[k] - 0.12 >= b.min[k] && prop.position[k] + 0.12 <= b.max[k])), `${adrift} ${cell}`);
    loose.release(prop, new Vector3(Math.cos(i * 2.4), Math.sin(i * 5), Math.sin(i * 2.4)).multiplyScalar(0.05), new Vector3(0.1, 0.12, 0.05));
    return { name, prop, cell, tether: cell, phase: i * 2.4 };
  });
  let fast = 0, still = 0, n = 0;
  for (let t = 0; t < 240; t += 1 / 60, n++) {
    for (const it of items) (it.cell = inside(it.prop.position)?.cell ?? it.cell), air(it, t, 1 / 60);
    loose.step(1 / 60);
    if (t > 60) for (const it of items) { const v = it.prop.velocity.length(); fast = Math.max(fast, v); if (v < 0.001) still++; }
  }
  for (const it of items) check(`${it.name}: still about after four minutes`, HOPS(it.cell, it.tether) <= 1, `${it.cell}, belongs in ${it.tether}`);
  check("adrift: never faster than 8 cm/s once settled, hardly ever still", fast < 0.08 && still / n / Math.max(1, items.length) < 0.3, `${(fast * 100).toFixed(1)} cm/s, still ${still}`);
  function HOPS(a, b) { return a === b ? 0 : L.HATCHES.some((h) => (h.a === a && h.b === b) || (h.a === b && h.b === a)) ? 1 : 9; }
}
console.log(`${list.length} things, ${passed} checks passed, ${failed} FAILED, in ${((Date.now() - t0) / 1000).toFixed(1)} s; ${size.toFixed(2)} MB`);
process.exit(failed ? 1 : 0);
