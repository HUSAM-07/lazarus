// Photographs of the things to pick up, as they are drawn in the game. Chrome through scripts/chrome.mjs (muted, queued).
//   node scripts/props-shots.mjs <out-dir> sheet [names] [--full]     alone at 30 cm in Harmony's light (/props-lab.html), front and
//                                                                    back, on two sheets of 3024x1890; --full: each at that size too
//   node scripts/props-shots.mjs <out-dir> game [scenes]              in the real station: in the hand, used, and at home
//   node scripts/props-shots.mjs <out-dir> scenes [wall,drink,write,torch,adrift]
//   node scripts/props-shots.mjs <out-dir> pops                       does anything come late on the way through?
//   node scripts/props-shots.mjs <out-dir> cost                       a frame with them and without, turn about; "both": everything
import { open, sleep } from "./chrome.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

const [dir, what, some] = process.argv.slice(2), names = some && !some.startsWith("--") ? some.split(",") : null, full = process.argv.includes("--full");
if (!what) throw new Error("usage: node scripts/props-shots.mjs <out-dir> sheet|game|scenes|pops|cost|both [names] [--full]");
mkdirSync(dir, { recursive: true });
const W = 3024, H = 1890, small = process.argv.includes("--small"), size = small ? { width: 1512, height: 945 } : { width: W, height: H };

// How each looks best: turned (deg), pitched, rolled; and from behind.
const POSE = {
  camera: [-140, 18, 0, 35, 12], torch: [-35, 18, 12, 140, -20], tablet: [8, 6, 0, 168, 8], cuebook: [10, 8, 0, 165, 10], pen: [12, 25, 20, 190, 25], marker: [12, 20, 20, 190, 20], scissors: [10, 25, 15, 190, 25], driver: [15, 20, 12, 195, 30],
  ratchet: [12, 28, 15, 165, 20], tape: [32, 18, 0, 200, 10], tape2: [32, 18, 0, 200, 10], multimeter: [12, 10, 0, 170, 10], co2meter: [18, 12, 0, 165, 12], curry: [14, 10, 0, 170, 10], shrimp: [14, 14, 0, 170, 10], nuts: [14, 14, 0, 170, 10], drink: [18, 12, 12, 165, 10],
  coffee: [18, 12, 12, 165, 10], tortillas: [18, 14, 0, 170, 10], can: [10, 38, 0, 10, -35], spoon: [15, 30, 18, 190, 25], sample: [14, 12, 0, 170, 10], cargo: [28, 18, 0, 200, 15], towel: [15, 8, 0, 175, 8], headset: [32, 12, 0, 205, 10], glasses: [28, 14, 0, 205, 15],
  plush: [-48, 14, 0, 130, 12], harmonica: [18, 24, 6, 200, 20], photo: [10, 8, 0, 172, 6], bubble: [20, 10, 0, 100, 10],
};

async function sheet() {
  const p = await open("http://localhost:5198/props-lab.html?cell=nod2", { ...size, maxSeconds: full ? 420 : 200 });
  try {
    await p.until("window.pl?.ready", 90);
    for (let i = 0; i < 60; i++) await p.ev(`pl.show("torch", 0.3, 0, 0, 50); pl.frame(); 1`), await sleep(20); // the patterns are made one a frame
    const list = names ?? (await p.ev("pl.names")).filter((n) => !n.startsWith("home-") || names);
    const cols = Math.ceil(Math.sqrt((list.length * 1.25))), rows = Math.ceil(list.length / cols);
    await p.ev(`window.S = [0, 1].map(() => { const c = document.createElement("canvas"); c.width = ${W}; c.height = ${H}; return c; }); 1`);
    for (let i = 0; i < list.length; i++) {
      const n = list[i], [y, x, r, y2, x2] = POSE[n] ?? [20, 15, 0, 200, 15];
      for (const side of [0, 1]) {
        // 30 cm from its nearest part; the picture is cut to what the thing fills.
        const t = await p.ev(`(() => { const b = pl.meshes.get("${n}").geometry.boundingBox, d = b.max.distanceTo(b.min) - 0.12, back = 0.3 + Math.max(0, d * 0.32), fov = 50;
          pl.show("${n}", back, ${side ? y2 : y}, ${side ? x2 : x}, fov, ${side ? 0 : r});
          const src = pl.renderer.domElement, w = ${W} / ${cols}, h = ${H} / ${rows}, need = Math.min(1, Math.max(0.16, (d * 0.86) / (2 * back * Math.tan(fov * Math.PI / 360)))), sh = src.height * need, sw = sh * w / h;
          const g = S[${side}].getContext("2d"); g.imageSmoothingQuality = "high"; pl.frame(); g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, ${i % cols} * w, ${Math.floor(i / cols)} * h, w, h);
          g.fillStyle = "#000a"; g.font = "28px Helvetica"; g.fillText("${n}", ${i % cols} * w + 14, ${Math.floor(i / cols)} * h + 34); return pl.triangles["${n}"]; })()`);
        if (full) await p.shot(`${dir}/${n}${side ? "-back" : ""}.png`);
        void t;
      }
    }
    for (const side of [0, 1]) writeFileSync(`${dir}/sheet${side ? "-back" : ""}.jpg`, Buffer.from((await p.ev(`S[${side}].toDataURL("image/jpeg", 0.92)`)).split(",")[1], "base64"));
    console.log(list.length, "things");
  } catch (e) { console.error(String(e).slice(0, 2500)); }
  if (p.errors.length) console.log([...new Set(p.errors)].slice(0, 6).join("\n").slice(0, 3500));
  await p.close();
}

/** Aboard the real station, with the props as aboard.ts puts them there. */
async function aboard(seconds) {
  const p = await open("http://localhost:5198/?bench&mission=m9", { ...size, maxSeconds: seconds });
  await p.until("window.__saad?.runner.def", 60);
  await sleep(1200);
  // When he is let in, and when the things have their looks: every frame, from the hatch on.
  await p.ev(`(() => { const a = __saad.aboard, t0 = performance.now(); window.T = {}; a.board();
    const f = () => { const q = a.things.prop("prop:camera"), t = Math.round(performance.now() - t0); if (a.floating) T.floating ??= t; if (q) T.stocked ??= t; if (q?.def.node.children.length) T.looks ??= t; T.looks && T.floating || requestAnimationFrame(f); }; f(); return 1; })()`);
  await p.until("__saad.aboard.floating", 90);
  await p.until(`T.looks`, 60);
  console.log("ms after the hatch key:", await p.ev("JSON.stringify(T)"));
  await p.ev(`(async () => {
    const a = __saad.aboard, V = a.crew.position.constructor, { HOPS } = await import("/src/station/props/air.ts");
    window.G = { a, V, prop: (n) => a.things.prop("prop:" + n), log: [],
      /** His eyes at a place (or where they are when his chest is in the nearest free air of that module), looking at a point. */
      place(eye, to, cell) {
        const up = 0.42, r = 0.27, v = new V(...eye); v.y -= up;
        const air = a.interior.air.filter((b) => !b.hatch && (!cell || b.cell === cell)).map((b) => v.clone().max(b.min.clone().addScalar(r)).min(b.max.clone().subScalar(r)));
        air.sort((x, y) => x.distanceTo(v) - y.distanceTo(v)), v.copy(air[0]);
        const d = new V(...to).sub(new V(v.x, v.y + up, v.z)).normalize(); a.crew.place(v, d); },
      before(n, off = 0.42, up = 0.14, side = 0) {
        const p = G.prop(n), h = p.def.home, o = G.homes[n].out, s = [-o[2], 0, o[0]], w = h.at;
        G.place([w[0] + o[0] * off + s[0] * side, w[1] + up, w[2] + o[2] * off + s[2] * side], w, G.homes[n].cell); },
      key(k, on) { dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code: k, bubbles: true })); },
      take(n) { a.crew.hands.use({ prop: G.prop(n) }); }, hand(n) { const p = G.prop(n); return p.hand && a.crew.hands.hand(p.hand); } };
    G.homes = (await import("/src/station/props/defs.ts")).homes, G.hops = HOPS;
    a.things.on((e) => e.prop && G.log.push(e.type + ":" + e.prop.def.id));
    return 1; })()`);
  return p;
}
const USED = { camera: "shutter", torch: "light", tablet: "read", cuebook: "read", drink: "drink", harmonica: "drink", photo: "read", multimeter: "read", co2meter: "read", nuts: "drink", coffee: "drink", bubble: "drink", curry: "drink" };
async function game(p) {
  console.log("odd:", await p.ev(`JSON.stringify(G.a.things.props.filter((q) => q.def.id.startsWith("prop:") && !(q.position.length() < 60 && q.def.node.children.length)).map((q) => q.def.id))`));
  const how = (n) => p.ev(`(() => { const q = G.prop("${n}"), c = G.a.crew, r = (v) => v.toArray().map((x) => +x.toFixed(2)), f = c.hands.focus; return JSON.stringify({ state: q.state, at: r(q.position), home: q.def.home.at.map((x) => +x.toFixed(2)), drawn: q.def.node.visible, meshes: q.def.node.children.length, me: r(c.position), look: [+c.yaw.toFixed(2), +c.pitch.toFixed(2)], cell: G.a.cell, focus: f && (f.prop ?? f.control).def.id, busy: [c.hands.L.busy, c.hands.R.busy], no: c.hands.refusal }); })()`);
  for (const n of names ?? ["camera", "torch", "tablet", "drink", "plush", "driver", "harmonica", "cuebook"]) try {
    // At home, from arm's length; then in the hand; then used, for as long as the button is down (in Harmony, where there is light).
    await p.ev(`(() => { const p = G.prop("${n}"), h = p.def.home; if (p.state === "loose") { p.state = "stowed"; p.position.fromArray(h.at); p.quaternion.fromArray(h.quat); p.sync(); } G.before("${n}", 0.46, 0.1); return 1; })()`);
    await sleep(1200);
    console.log(n, "home", await how(n));
    await p.shot(`${dir}/${n}-home.png`);
    await p.ev(`G.before("${n}", 0.36, 0.14); G.take("${n}"); 1`);
    await p.until(`G.prop("${n}").state === "held"`, 12);
    await p.ev(`G.homes["${n}"].cell === "nod2" || G.place([0.1, 0.05, 17.4], [0.5, 0.1, 14]); 1`);
    await sleep(1800);
    await p.shot(`${dir}/${n}-held.png`);
    await p.ev(`G.hand("${n}").view = "inspect"; 1`);
    await sleep(1500);
    await p.shot(`${dir}/${n}-look.png`);
    await p.ev(`G.hand("${n}").view = "carry"; 1`);
    await sleep(500);
    if (USED[n]) {
      await p.ev(`(() => { const h = G.a.crew.hands, keep = Object.getPrototypeOf(h).keys; h.keys = (k) => keep.call(h, { ...k, trigger: true }); return 1; })()`);
      await sleep(USED[n] === "shutter" ? 420 : 1300);
      await p.shot(`${dir}/${n}-used.png`);
      await p.ev(`delete G.a.crew.hands.keys; 1`);
      await sleep(600);
    }
    await p.ev(`(() => { const h = G.hand("${n}"); if (h) G.a.crew.hands.drop(h); return 1; })()`);
    await sleep(500);
    await p.ev(`(() => { const p = G.prop("${n}"), h = p.def.home; p.state = "stowed"; p.on = false; p.hand = null; p.position.fromArray(h.at); p.quaternion.fromArray(h.quat); p.sync(); return 1; })()`);
    console.log(n, await p.ev("G.log.splice(0).join(' ')"), await p.ev("window.__told ?? ''"));
  } catch (e) { console.log(n, "FAILED", String(e).slice(0, 200), await how(n)), await p.shot(`${dir}/${n}-failed.png`), await p.ev(`delete G.a.crew.hands.keys; 1`); }
}
/** Hold the button down (or let go of it). */
const press = (p, on) => p.ev(on ? `(() => { const h = G.a.crew.hands, keep = Object.getPrototypeOf(h).keys; h.keys = (k) => keep.call(h, { ...k, trigger: true }); return 1; })()` : `delete G.a.crew.hands.keys; 1`);
const pick = async (p, n) => {
  await p.ev(`(() => { const p = G.prop("${n}"), h = p.def.home; if (p.state === "loose") { p.state = "stowed"; p.position.fromArray(h.at); p.quaternion.fromArray(h.quat); p.sync(); } G.before("${n}", 0.36, 0.14); G.take("${n}"); return 1; })()`);
  await p.until(`G.prop("${n}").state === "held"`, 12);
};
/** Little scenes: drinking, writing, the torch in a dark module, something let go, a wall with things at home. */
const SCENES = {
  async wall(p) {
    await p.ev(`G.place([0.05, 0.15, -1.0], [1.05, 0.05, -1.05], "nod1"); 1`);
    await sleep(3000);
    await p.shot(`${dir}/scene-wall.png`);
  },
  async drink(p) {
    await pick(p, "drink");
    await p.ev(`G.place([0.1, 0.15, 0.6], [0.3, 0.1, -1.4], "nod1"); 1`);
    await sleep(1500);
    await press(p, true), await sleep(1500);
    await p.shot(`${dir}/scene-drink.png`);
    await p.ev(`G.a.crew.firstPerson = false; 1`), await sleep(1200);
    await p.shot(`${dir}/scene-drink-behind.png`);
    await p.ev(`G.a.crew.firstPerson = true; 1`), await press(p, false), await sleep(600);
    await p.ev(`G.a.crew.hands.drop(G.hand("drink")); 1`);
  },
  async write(p) {
    await pick(p, "pen");
    await p.ev(`(() => { const h = G.homes.pad.wall; G.place([h[0] + 0.42, h[1] + 0.2, h[2] + 0.05], h, "lab"); return 1; })()`);
    await sleep(1500);
    await press(p, true), await sleep(5500);
    console.log("writing:", await p.ev(`JSON.stringify([G.prop("pen").on, G.a.crew.hands.refusal])`));
    await p.shot(`${dir}/scene-write.png`);
    await sleep(6000), await press(p, false), await sleep(1500);
    await p.shot(`${dir}/scene-written.png`);
    await p.ev(`G.a.crew.hands.drop(G.hand("pen")); 1`);
  },
  async torch(p) {
    await pick(p, "torch");
    // Destiny with its lights' breaker off.
    await p.ev(`G.a.systems.rpcms.find((m) => m.id === "LA1A3A").rpcs[0].on = false; G.place([0.1, 0.05, 11.2], [-0.6, 0.1, 8], "lab"); 1`);
    await sleep(4000);
    await p.shot(`${dir}/scene-dark.png`);
    await press(p, true), await sleep(300), await press(p, false), await sleep(1500);
    await p.shot(`${dir}/scene-torch.png`);
    await p.ev(`G.a.systems.rpcms.find((m) => m.id === "LA1A3A").rpcs[0].on = true; G.a.crew.hands.drop(G.hand("torch")); 1`);
  },
  async adrift(p) {
    await pick(p, "plush");
    await p.ev(`G.place([0.1, 0.05, 17.4], [0.4, -0.1, 14], "nod2"); 1`), await sleep(1800);
    await p.ev(`G.a.crew.hands.drop(G.hand("plush")); 1`);
    const at = () => p.ev(`(() => { const q = G.prop("plush"); return JSON.stringify([q.state, ...q.position.toArray().map((x) => +x.toFixed(3)), +q.velocity.length().toFixed(3), +q.spin.length().toFixed(2)]); })()`);
    for (const s of [0.7, 2.5]) {
      await sleep(s * 1000);
      await p.ev(`(() => { const q = G.prop("plush").position, c = G.a.crew; c.place(c.position.clone(), q.clone().sub(c.position.clone().add(new G.V(0, 0.42, 0))).normalize()); return 1; })()`), await sleep(250);
      console.log("let go:", await at());
      await p.shot(`${dir}/scene-adrift-${s}.png`);
    }
  },
};
/**
 * Does anything come late? Down the whole stack at 1.5 m/s looking about, into Tranquility and back; every frame, what began to be drawn. Its module
 * must not have been drawn before it (that is a pop), or it must be out of the line of sight, or a few pixels small.
 */
async function pops(p) {
  const r = await p.ev(`(async () => {
    const a = G.a, all = a.things.root.getObjectByName("props"), cam = __saad.camera, out = [], was = new Map(), eye = new G.V(), v = new G.V(), was2 = new Map();
    const air = a.interior.air, clear = (q) => { for (let i = 1; i < 60; i++) { v.lerpVectors(eye, q, i / 60); if (!air.some((b) => b.min.x - 0.02 <= v.x && b.max.x + 0.02 >= v.x && b.min.y - 0.02 <= v.y && b.max.y + 0.02 >= v.y && b.min.z - 0.02 <= v.z && b.max.z + 0.02 >= v.z)) return false; } return true; };
    let frames = 0, shows = 0, late = 0;
    // After everything is listed and drawn: what three.js did draw this frame.
    const list = () => a.things.props.filter((q) => q.def.id.startsWith("prop:"));
    const drawn = new Set(); for (const q of list()) { const m = q.def.node.children[0]; m.onBeforeRender = () => drawn.add(q.def.id); }
    const path = [[0, 0, 19], [0, 0, 12], [0, 0, 6], [0, 0, 0], [-3, 0, 0], [-6, 0, 0], [0, 0, 0], [0, 0, -6], [0, 0, -14], [0, 0, -24]];
    let i = 0, at = new G.V(...path[0]), t = 0;
    await new Promise((done) => { let last = performance.now(); const step = () => {
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      // The frame just drawn.
      if (frames++ > 3) for (const q of list()) {
        const id = q.def.id, d = drawn.has(id), cell = a.interior.cellAt(q.position), mod = a.interior.modules.get(cell), here = mod ? mod.root.visible : true;
        if (d && !was.get(id)) {
          shows++;
          eye.copy(a.crew.position).y += 0.42;
          const far = eye.distanceTo(q.position), px = Math.round(q.reach * 2 * ${H} / (2 * far * Math.tan(cam.fov * Math.PI / 360)));
          // In front of him already last frame, in a module that was drawn: then why not till now?
          if (was2.get(id) && clear(q.position)) late++, out.push([id.slice(5), a.cell, +far.toFixed(1) + " m", px + " px"]);
        }
        was.set(id, d);
        v.copy(q.position).applyMatrix4(a.interior.root.matrixWorld).project(cam);
        was2.set(id, here && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98 && v.z < 1);
      }
      drawn.clear();
      t += dt; const to = new G.V(...path[Math.min(i + 1, path.length - 1)]), d = to.clone().sub(at), l = d.length();
      if (l < 0.05) { if (++i >= path.length - 1) return done(); } else at.addScaledVector(d, Math.min(1, 1.5 * dt / l));
      const f = d.normalize(), side = Math.sin(t * 1.3) * 0.9; a.crew.place(at.clone().setY(at.y - 0.42 + 0.42), new G.V(f.x + f.z * side, f.y - 0.1, f.z - f.x * side).normalize());
      requestAnimationFrame(step); }; requestAnimationFrame(step); });
    return JSON.stringify({ frames, shows, late, out });
  })()`);
  console.log("flying through:", r);
}
/** The same view with them and without, turn about, and a control: "with" against "with". */
async function cost(p) {
    await sleep(3000);
    for (const [name, at, to] of [["Unity, 9 at home on two walls", [0, 0.1, 0.9], [0.1, 0, -1.4]], ["Harmony", [0, 0.05, 16.2], [0.3, 0.1, 19]]]) {
      await p.ev(`G.place(${JSON.stringify(at)}, ${JSON.stringify(to)}); 1`);
      await sleep(3500);
      const on = [], off = [], again = []; let calls = [0, 0], tri = [0, 0];
      for (let i = 0; i < 14; i++) for (const [list, show] of i % 2 ? [[again, 1], [off, 0], [on, 1]] : [[on, 1], [off, 0], [again, 1]]) {
        const b = await p.ev(`(() => { const all = G.a.things.root.getObjectByName("props"); all.visible = ${!!show}; for (const q of G.a.things.props) if (q.def.id.startsWith("prop:")) q.def.node.children[0].visible = ${!!show}; const b = __bench(8); all.visible = true; for (const q of G.a.things.props) if (q.def.id.startsWith("prop:")) q.def.node.children[0].visible = true; return { t: b.total.med, calls: b.calls, tri: b.triangles, px: b.px }; })()`);
        list.push(b.t), (calls[show] = b.calls), (tri[show] = b.tri);
      }
      const med = (a) => [...a].sort((x, y) => x - y).slice(5, 9).reduce((x, y) => x + y) / 4, least = (a) => Math.min(...a);
      console.log(name, `with ${med(on).toFixed(2)} ms, with again ${med(again).toFixed(2)}, without ${med(off).toFixed(2)}; at best ${[on, again, off].map((a) => least(a).toFixed(2)).join(" / ")}; draws ${calls[1]} / ${calls[0]}, triangles ${tri[1]} / ${tri[0]}`);
    }
}
if (what === "sheet") await sheet();
else {
  const p = await aboard(what === "both" ? 1100 : 570);
  try {
    if (what === "cost" || what === "both") await cost(p);
    if (what === "pops" || what === "both") await pops(p);
    if (what === "scenes" || what === "both") for (const n of names && what === "scenes" ? names : Object.keys(SCENES)) try { await SCENES[n](p); } catch (e) { console.log(n, "FAILED", String(e).slice(0, 200)), await p.shot(`${dir}/${n}-failed.png`), await press(p, false); }
    if (what === "game" || what === "both") await game(p);
  } catch (e) { console.error(String(e).slice(0, 2500)); }
  if (p.errors.length) console.log([...new Set(p.errors)].slice(0, 6).join("\n").slice(0, 3500));
  await p.close();
}
