// Does a module look the same from afar as it is? In the game, from both sides of every open hatchway and from every module's middle:
// all that is in sight as it is drawn against its finest level; from the middles also each other module at its coarsest; and
// whether the kit knows where the viewer is. Lettering and screens are in the pictures, so what covers them shows up too.
//   node scripts/station/check.mjs [--out dir] [cell …]     (the viewer's modules; none: all)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { open, sleep } from "../chrome.mjs";

/**
 * How large a spot may differ, in blocks of 6 x 6 pixels whose mean colour is off by more than a tenth of white. A share of the picture
 * would let a black laptop pass: at 6 m it is a thousandth of it. Edges move a little everywhere, in thin lines of blocks.
 * What moves by itself is left out: the world past the windows (seesOut() says no, and the game hides it: main.ts) and the viewer's own
 * body, whose hands reach out near a hatchway. Whatever still differs between two pictures of the same is allowed for twice.
 * As it is the largest is 1; with plates that cover their screens (what coarser() in asset.ts guards against) 9 to 41.
 */
const MOST = 6;
const args = process.argv.slice(2), at = args.indexOf("--out"), out = at < 0 ? null : args.splice(at, 2)[1];
if (out) mkdirSync(out, { recursive: true });
let failed = 0;
const p = await open("http://localhost:5198/?bench&mission=m9", { width: 1512, height: 945, maxSeconds: 600 });
try {
  await p.until("window.__saad?.runner.def", 90);
  await sleep(1200);
  await p.ev("__saad.aboard.board(); 1");
  await p.until("__saad.aboard.floating", 90);
  const views = await p.ev(`(async () => {
    const { HATCHES } = await import("/src/station/layout.ts"), A = __saad.aboard, I = A.interior, V = A.crew.position.clone(), only = ${JSON.stringify(args)};
    const mid = (id) => { const [a, b] = I.modules.get(id).asset.head.room; return V.clone().set(a[0] + b[0], a[1] + b[1], a[2] + b[2]).multiplyScalar(0.5); };
    const eye = () => [...I.modules.values()][0].materials[0][0].uniforms.sEye.value;
    const gl = __saad.renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, N = 6, w = Math.floor(W / N), h = Math.floor(H / N), raw = new Uint8Array(W * H * 4);
    // A frame as blocks: thin lines and screws may go, a panel may not.
    const frame = () => {
      __bench(1);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      const o = new Float32Array(w * h * 3);
      for (let y = 0; y < h * N; y++) for (let x = 0; x < w * N; x++) { const i = (y * W + x) * 4, k = ((y / N | 0) * w + (x / N | 0)) * 3; o[k] += raw[i], o[k + 1] += raw[i + 1], o[k + 2] += raw[i + 2]; }
      return o.map((x) => x / (N * N));
    };
    // The largest spot that differs: blocks that touch, less those with hardly a neighbour (an edge that moved).
    const differ = (a, b) => {
      const off = new Uint8Array(w * h), stack = [];
      for (let i = 0; i < w * h; i++) off[i] = +(Math.max(Math.abs(a[i * 3] - b[i * 3]), Math.abs(a[i * 3 + 1] - b[i * 3 + 1]), Math.abs(a[i * 3 + 2] - b[i * 3 + 2])) > 25);
      const core = off.map((x, i) => +(x && i % w > 0 && i % w < w - 1 && off[i - 1] + off[i + 1] + (off[i - w] ?? 0) + (off[i + w] ?? 0) > 2));
      let most = 0;
      for (let i = 0; i < w * h; i++) if (core[i]) {
        let n = 0;
        core[i] = 0, stack.push(i);
        while (stack.length) { const k = stack.pop(); n++; for (const q of [k - 1, k + 1, k - w, k + w]) if (core[q]) core[q] = 0, stack.push(q); }
        most = Math.max(most, n);
      }
      return most;
    };
    I.seesOut = ((sees) => (camera) => (sees.call(I, camera), false))(I.seesOut); // it also tells the kit where the eye is
    A.crew.body.root.visible = false;
    Object.defineProperty([...I.modules.values()][0].materials[0][0].uniforms.hOccAll.value, "w", { get: () => 0, set() {} }); // nor its shade
    const level = (m, k) => { m.coarse = k; m.settle(eye()); };
    const views = [];
    for (const id of I.modules.keys()) if (!only.length || only.includes(id)) {
      const c = mid(id);
      for (const q of HATCHES) {
        const other = q.a === id ? q.b : q.b === id ? q.a : null;
        if (!q.passage || !other || !I.modules.has(other) || other === id) continue;
        const gate = V.clone().set(...q.at), axis = V.clone().set(+(q.axis === "x"), +(q.axis === "y"), +(q.axis === "z")), side = Math.sign(c.clone().sub(gate).dot(axis)) || 1;
        views.push({ id, name: id + " > " + other, from: gate.clone().addScaledVector(axis, side * 1.2).toArray(), to: gate.clone().addScaledVector(axis, -side * 3).toArray() });
        if (c.distanceTo(gate) > 1.8) views.push({ id, far: true, name: id + " middle > " + other, from: c.toArray(), to: gate.toArray() });
      }
    }
    window.__look = (v) => { const a = V.clone().set(...v.from); A.crew.place(a, V.clone().set(...v.to).sub(a).normalize()); A.crew.velocity.set(0, 0, 0); };
    window.__view = (v) => {
      __look(v); for (let i = 0; i < 4; i++) __bench(1);
      const cam = I.root.worldToLocal(__saad.camera.getWorldPosition(V.clone())), lost = +cam.distanceTo(eye()).toFixed(3), cells = [...I.modules].filter(([id]) => I.seen.has(id)), r = {};
      for (const [, m] of cells) level(m, null);
      const as = frame();
      for (const [, m] of cells) level(m, 0);
      const fine = frame(), again = differ(fine, frame());
      r["as drawn"] = differ(as, fine);
      if (v.far) for (const [id, m] of cells) if (id !== v.id) { level(m, 4); r[id] = differ(fine, frame()); level(m, 0); }
      for (const [, m] of cells) m.coarse = null;
      return { lost, again, r };
    };
    window.__only = (id, k) => { for (const [n, m] of I.modules) if (I.seen.has(n)) level(m, id === "as drawn" ? k : n === id ? k : 0); };
    window.__free = () => { for (const m of I.modules.values()) m.coarse = null; };
    return views; })()`);
  for (const v of views) {
    const { lost, again, r } = await p.ev(`__view(${JSON.stringify(v)})`), bad = Object.entries(r).filter(([, x]) => x > MOST + 2 * again), ok = !bad.length && lost < 0.05;
    if (!ok) failed++;
    console.log(ok ? "ok  " : "FAIL", v.name.padEnd(20), `eye off ${lost} m, same twice ${again};`, Object.entries(r).map(([k, x]) => `${k} ${x}`).join(", "));
    if (!ok && out) for (const [id] of bad) for (const [k, name] of [[0, "fine"], [id === "as drawn" ? null : 4, "far"]]) {
      await p.ev(`__look(${JSON.stringify(v)}); __bench(2); __only("${id}", ${k}); 1`);
      await sleep(400);
      await p.shot(join(out, `${v.name} - ${id} ${name}.png`.replaceAll(" > ", "-").replaceAll(" ", "_")));
      await p.ev("__free(); 1");
    }
  }
} catch (e) {
  failed++;
  console.log("FAIL", String(e).slice(0, 700));
}
for (const e of [...new Set(p.errors)].slice(0, 5)) failed++, console.log("FAIL page:", String(e).slice(0, 400));
await p.close();
console.log(failed ? `${failed} failed` : "all the same");
process.exit(failed ? 1 : 0);
