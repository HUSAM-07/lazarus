// The hands without a browser: arm solver, grips, loose things. Under a minute.   node scripts/hands-test.mjs
import { registerHooks } from "node:module";
// The game's files import one another without ".ts" (the bundler's way); Node wants it said.
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (spec.startsWith(".")) return next(spec + ".ts", ctx); throw e; } } });
const { Quaternion, Vector3, Object3D } = await import("three");
const M = await import("../src/station/hands/model.ts"), A = await import("../src/station/hands/arm.ts"), P = await import("../src/station/hands/physics.ts"), I = await import("../src/station/interact.ts");
let failed = 0;
const t0 = Date.now(), check = (name, ok, info = "") => (console.log(ok ? "PASS" : "FAIL", name, info), ok || failed++);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mm = (v) => (v * 1000).toFixed(1) + " mm";

// ------------------------------------------------------------------ grips
{
  const out = M.pose();
  for (const r of [0.012, 0.018, 0.025, 0.035]) {
    const s = M.shapeFor("wrap", r), a = s.anchor, bar = { type: "capsule", a: [a.at.x - a.axis.x * 0.2, a.at.y - a.axis.y * 0.2, a.at.z - a.axis.z * 0.2], b: [a.at.x + a.axis.x * 0.2, a.at.y + a.axis.y * 0.2, a.at.z + a.axis.z * 0.2], r };
    const field = (p) => I.solidDistance(bar, p.x, p.y, p.z), touched = M.close(s.open, s.shut, field, out), deep = M.deepest(out, field);
    check(`wrap ${r * 2000} mm bar: every finger closes on it, none goes in`, touched === 31 && deep > -0.001 && deep < 0.0008, `fingers ${touched.toString(2)}, nearest skin ${mm(deep)}`);
    const pads = [1, 2, 3, 4].map((f) => field(M.pad(out, f, new Vector3())));
    check(`wrap ${r * 2000} mm bar: every finger's pad lies on it (within 1 mm)`, pads.every((d) => Math.abs(d) < 0.001), pads.map(mm).join(" "));
    // The thumb goes round the other way and lies on the bar or, round a thin one, on the fingers: its skin on them,
    // though not always by the middle of its pad (it is at the end of its reach).
    const both = (p) => Math.min(field(p), M.fingersDistance(out, p)), skin = M.fingerClearance(out, 0, both) + M.PRESS, tp = both(M.pad(out, 0, new Vector3()));
    check(`wrap ${r * 2000} mm bar: the thumb lies on the bar or the fingers (skin within 0.5 mm, pad's middle within 2 mm; 2.5 round the thickest)`, Math.abs(skin) < 0.0005 && Math.abs(tp) < (r > 0.03 ? 0.0025 : 0.002), `skin ${mm(skin)}, pad ${mm(tp)}`);
    check(`wrap ${r * 2000} mm bar: no finger passes through another (1 mm of give)`, M.fingersApart(out) > -0.001, mm(M.fingersApart(out)));
    check(`wrap ${r * 2000} mm bar: clear of the palm`, field(M.PALM) > -0.003, mm(field(M.PALM)));
    // The open hand must be clear of it: that is how it arrives.
    check(`wrap ${r * 2000} mm bar: open hand is clear`, M.deepest(s.open, field) > -0.001, mm(M.deepest(s.open, field)));
  }
  for (const [shape, r, need] of [["pinch", 0.004, 3], ["pinch", 0.008, 3], ["clamp", 0.012, 7], ["clamp", 0.03, 7], ["pen", 0.005, 3], ["turn", 0.014, 7], ["turn", 0.025, 7]]) {
    const s = M.shapeFor(shape, r), a = s.anchor;
    const solid = shape === "turn" ? { type: "capsule", a: [a.at.x, a.at.y, a.at.z], b: [a.at.x - a.out.x * 0.02, a.at.y - a.out.y * 0.02, a.at.z - a.out.z * 0.02], r }
      : shape === "pen" ? { type: "capsule", a: [a.at.x - a.axis.x * 0.1, a.at.y - a.axis.y * 0.1, a.at.z - a.axis.z * 0.1], b: [a.at.x + a.axis.x * 0.04, a.at.y + a.axis.y * 0.04, a.at.z + a.axis.z * 0.04], r }
      : { type: "sphere", c: [a.at.x, a.at.y, a.at.z], r };
    // What is clamped is flat: a slab through the anchor, 2r thick, 9 cm across.
    const slab = (p) => Math.max(Math.abs((p.x - a.at.x) * a.axis.x + (p.y - a.at.y) * a.axis.y + (p.z - a.at.z) * a.axis.z) - r, Math.hypot(p.x - a.at.x, p.y - a.at.y, p.z - a.at.z) - 0.045);
    const field = shape === "clamp" ? slab : (p) => I.solidDistance(solid, p.x, p.y, p.z), touched = M.close(s.open, s.shut, field, out, M.PRESS, s.active), deep = M.deepest(out, field);
    check(`${shape} ${r * 2000} mm: thumb and finger meet on it`, (touched & need) === need && deep > -0.001, `fingers ${touched.toString(2)}, nearest skin ${mm(deep)}`);
    check(`${shape} ${r * 2000} mm: no finger passes through another (1 mm of give) or into the thing`, M.fingersApart(out) > -0.001 && [0, 1, 2, 3, 4].every((f) => M.fingerClearance(out, f, field) + M.PRESS > -0.001), mm(M.fingersApart(out)));
    const pads = [0, 1, 2, 3, 4].filter((f) => need & (1 << f)).map((f) => field(M.pad(out, f, new Vector3())));
    // Round a knob the fingers stand side by side: each touches with its pad, but not with the pad's middle line.
    if (shape === "turn") check(`${shape} ${r * 2000} mm: thumb's pad lies on it; each finger's skin is on it, the pad's middle within 6 mm (they stand side by side, not through each other)`, Math.abs(pads[0]) < 0.001 && pads.every((d) => Math.abs(d) < 0.006) && [1, 2].every((f) => Math.abs(M.fingerClearance(out, f, field) + M.PRESS) < 0.0005), pads.map(mm).join(" "));
    else check(`${shape} ${r * 2000} mm: their pads lie on it (within 1 mm; a pen's thumb 1.5)`, pads.every((d, i) => Math.abs(d) < (shape === "pen" && !i ? 0.0015 : 0.001)), pads.map(mm).join(" "));
  }
  // Nothing there: the hand closes all the way and no joint passes its limit.
  const s = M.shapeFor("wrap", 0.018); M.close(s.open, s.shut, () => 1, out);
  check("closing on nothing ends shut", [1, 2, 3, 4].every((f) => Math.abs(out[f * 5] - s.shut[f * 5]) < 1e-6));
  // wristFor puts the anchor on the grip, for both hands and both ways round.
  let worst = 0, worstDir = 0;
  for (let i = 0; i < 400; i++) {
    const shape = ["wrap", "clamp", "pinch", "pen", "turn", "press", "flat"][i % 7], sh = M.shapeFor(shape, 0.015), left = i % 2 === 1, turn = i % 3 ? 0 : Math.PI;
    const at = new Vector3(rnd(), rnd(), rnd()), o = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), ax = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5); ax.addScaledVector(o, -ax.dot(o)).normalize();
    const pos = new Vector3(), q = new Quaternion(); M.wristFor(sh.anchor, at, o, ax, turn, left, pos, q);
    const m = left ? -1 : 1, back = new Vector3(sh.anchor.at.x * m, sh.anchor.at.y, sh.anchor.at.z).applyQuaternion(q).add(pos), od = new Vector3(sh.anchor.out.x * m, sh.anchor.out.y, sh.anchor.out.z).applyQuaternion(q);
    worst = Math.max(worst, back.distanceTo(at)); worstDir = Math.max(worstDir, 1 - od.dot(o));
  }
  check("wristFor: anchor lands on the grip, facing out", worst < 1e-6 && worstDir < 1e-6, `${worst.toExponential(1)} m, ${worstDir.toExponential(1)}`);
}

// ------------------------------------------------------------------ arm
{
  const fk = (a) => { const QU = a.clav.clone().multiply(a.shoulder), e = new Vector3(0, -A.UPPER, 0).applyQuaternion(QU).add(a.shoulderAt), QF = QU.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), a.elbow)); return { e, w: new Vector3(0, -A.FORE, 0).applyQuaternion(QF).add(e), q: QF.multiply(a.wrist) }; };
  let posErr = 0, rotErr = 0, n = 0, easy = 0, bend = [9, 0], inTrunk = 0;
  for (let i = 0; i < 3000; i++) {
    const side = i % 2 ? 1 : -1, a = A.newArm(side);
    // In front of the chest, within reach.
    const w = new Vector3(side * (rnd() * 0.42 + 0.03), 0.25 - rnd() * 0.55, -0.12 - rnd() * 0.42), q = new Quaternion().setFromAxisAngle(new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * 1.2);
    // A hand reaching forward: fingers ahead, palm in, then turned about at random.
    q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2));
    A.solveArm(a, w, q);
    const f = fk(a);
    if (a.short === 0) { posErr = Math.max(posErr, f.w.distanceTo(w)); n++; }
    if (a.cost < 1) { rotErr = Math.max(rotErr, 2 * Math.acos(Math.min(1, Math.abs(f.q.dot(q))))); easy++; }
    bend = [Math.min(bend[0], a.elbow), Math.max(bend[1], a.elbow)];
    if (a.elbowAt.y < 0.2 && Math.hypot(a.elbowAt.x, a.elbowAt.z - 0.02) < 0.13) inTrunk++;
    posErr = Math.max(posErr, f.e.distanceTo(a.elbowAt));
  }
  check("arm: the wrist is where it was asked to be", posErr < 1e-5 && n > 2000, `${n} poses within reach, worst ${posErr.toExponential(1)} m`);
  check("arm: the hand faces as asked whenever the wrist can do it", rotErr < 1e-3 && easy > 600, `${easy} within the wrist's range, worst ${rotErr.toExponential(1)} rad`);
  check("arm: the elbow only bends one way, never past 150°", bend[0] >= 0 && bend[1] < 2.62, bend.map((b) => b.toFixed(2)).join(" .. "));
  check("arm: the elbow stays out of the trunk", inTrunk < 30, `${inTrunk} of 3000`);
  // A wrist asked for the impossible is refused, not broken.
  { const a = A.newArm(1), ang = [0, 0, 0]; let over = 0;
    for (let i = 0; i < 500; i++) { A.solveArm(a, new Vector3(0.2, -0.1, -0.35), new Quaternion().setFromAxisAngle(new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), rnd() * 3.1)); A.wristAngles(a.wrist, 1, ang); if (ang[0] < A.WRIST.flex[0] - 1e-3 || ang[0] > A.WRIST.flex[3] + 1e-3 || ang[1] < A.WRIST.radial[0] - 1e-3 || ang[1] > A.WRIST.radial[3] + 1e-3 || ang[2] < A.WRIST.twist[0] - 1e-3 || ang[2] > A.WRIST.twist[3] + 1e-3) over++; }
    check("arm: the wrist never goes past its limits", over === 0, `${over} of 500`); }
  // A hand moved smoothly moves the joints smoothly: no pops.
  { const a = A.newArm(1), q = new Quaternion(), w = new Vector3(); let worst = 0, last = null;
    for (let i = 0; i < 1200; i++) { const t = i / 120; w.set(0.18 + 0.2 * Math.sin(t * 1.3), -0.05 + 0.2 * Math.sin(t * 0.9 + 1), -0.3 + 0.14 * Math.sin(t * 1.7)); q.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2 + 0.5 * Math.sin(t)).premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.7 * Math.sin(t * 0.7)));
      A.solveArm(a, w, q, 1 / 120); const f = fk(a), now = { e: f.e.clone(), q: f.q.clone() };
      if (last && i > 5) worst = Math.max(worst, now.e.distanceTo(last.e) * 120); last = now; }
    check("arm: no pops (elbow under 3 m/s while the hand wanders at under 0.6 m/s)", worst < 3, worst.toFixed(2) + " m/s"); }
  { const easy = A.effort(1, new Vector3(0.2, -0.1, -0.35), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.4)), hard = A.effort(1, new Vector3(0.2, -0.1, -0.35), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -1.6));
    check("arm: effort() tells a comfortable pose from a hand bent back on itself", easy < 0.3 && hard > easy + 1, `${easy.toFixed(2)} against ${hard.toFixed(2)}`); }
}

// ------------------------------------------------------------------ loose things
{
  const box = [{ min: new Vector3(-1, -1, -2), max: new Vector3(1, 1, 2) }], room = P.boxRoom(() => box), root = new Object3D(), things = new I.Interactions(root);
  const mk = (id, solid, mass, at) => { const node = new Object3D(); node.position.set(...at); return things.addProp({ id, kind: id, label: id, node, mass, solid, grips: [{ shape: "wrap", at: [0, 0, 0], out: [1, 0, 0], axis: [0, 1, 0] }] }); };
  const torch = mk("torch", [{ type: "capsule", a: [0, -0.07, 0], b: [0, 0.07, 0], r: 0.016 }], 0.2, [0, 0, 0]), cam = mk("camera", [{ type: "box", c: [0, 0, 0], half: [0.07, 0.045, 0.035] }], 0.9, [0.4, 0.2, 0.5]), ball = mk("ball", [{ type: "sphere", c: [0, 0, 0], r: 0.04 }], 0.05, [-0.5, 0, 1.5]);
  const sim = new P.Loose(things, room);
  // Free flight: momentum and angular momentum are kept (but for the air), and a long thing wobbles.
  sim.release(torch, new Vector3(0.2, 0, 0), new Vector3(0.3, 4, 0.2));
  const L = () => { const q = torch.quaternion, w = torch.spin.clone().applyQuaternion(q.clone().invert()), b = sim.bodies.get(torch); return new Vector3(w.x / b.invI.x, w.y / b.invI.y, w.z / b.invI.z).applyQuaternion(q); };
  const L0 = L(), w0 = torch.spin.clone();
  for (let i = 0; i < 120; i++) sim.step(1 / 120);
  const L1 = L(), keep = L1.clone().multiplyScalar(Math.exp(0.07)).distanceTo(L0) / L0.length();
  check("loose: angular momentum is kept in free flight", keep < 0.01, (keep * 100).toFixed(2) + " %");
  check("loose: a spun torch tumbles (its spin axis wanders)", torch.spin.clone().normalize().dot(w0.clone().normalize()) < 0.9999 && Math.abs(torch.position.x - 0.2 * (1 - Math.exp(-0.1)) / 0.1) < 0.002, `x ${torch.position.x.toFixed(3)}`);
  // Thrown about for a minute: they stay in the room, lose energy, and go to sleep.
  sim.release(torch, new Vector3(0.9, 0.5, -1.2), new Vector3(1, 2, 3)); sim.release(cam, new Vector3(-0.6, 0.3, 0.8), new Vector3(0.5, 0, 1)); sim.release(ball, new Vector3(0.4, -0.7, -1.5), new Vector3());
  const energy = () => things.props.reduce((e, p) => e + 0.5 * p.def.mass * p.velocity.lengthSq(), 0);
  let out = 0, grew = 0, e = energy(), bumps = 0, nan = false; things.on((ev) => ev.type === "bump" && bumps++);
  const t1 = Date.now();
  for (let i = 0; i < 60 * 240; i++) { sim.step(1 / 60); const n = energy(); if (n > e * 1.02 + 1e-6) grew++; e = n; for (const p of things.props) { if (Math.abs(p.position.x) > 1.02 || Math.abs(p.position.y) > 1.02 || Math.abs(p.position.z) > 2.02) out++; if (!Number.isFinite(p.position.x + p.quaternion.w)) nan = true; } }
  const cost = (Date.now() - t1) / (60 * 240);
  check("loose: nothing leaves the room", out === 0 && !nan, `${out} steps outside`);
  check("loose: bounces never add energy", grew < 4, `${grew} steps`);
  check("loose: they bounce, slow down and go to sleep", bumps > 5 && things.props.every((p) => p.asleep), `${bumps} bumps, asleep: ${things.props.map((p) => p.asleep)}`);
  check("loose: cheap (three things, under 0.1 ms a step)", cost < 0.1, cost.toFixed(4) + " ms");
  // A push from a hand wakes a sleeping thing and sends it off.
  ball.position.set(0, 0, 0); ball.asleep = true;
  sim.step(1 / 60, [{ at: new Vector3(-0.05, 0, 0), radius: 0.05, velocity: new Vector3(0.5, 0, 0) }]);
  check("loose: a hand's push sends a thing off", ball.velocity.x > 0.3 && !ball.asleep, ball.velocity.x.toFixed(2) + " m/s");
  // Two things meeting: momentum is kept.
  const a = mk("a", [{ type: "sphere", c: [0, 0, 0], r: 0.05 }], 0.3, [-0.3, 0.5, -1]), b = mk("b", [{ type: "sphere", c: [0, 0, 0], r: 0.05 }], 0.6, [0.3, 0.5, -1]);
  for (const p of [torch, cam, ball]) p.state = "stowed";
  sim.release(a, new Vector3(0.5, 0, 0), new Vector3()); sim.release(b, new Vector3(-0.2, 0, 0), new Vector3());
  const p0 = 0.3 * 0.5 - 0.6 * 0.2; for (let i = 0; i < 90; i++) sim.step(1 / 60);
  const p1 = 0.3 * a.velocity.x + 0.6 * b.velocity.x;
  check("loose: two things bounce off one another, momentum kept", a.velocity.x < 0 && Math.abs(p1 - p0 * Math.exp(-0.15)) < 0.004, `${a.velocity.x.toFixed(2)}, ${b.velocity.x.toFixed(2)} m/s`);
}

// ------------------------------------------------------------------ controls
{
  const root = new Object3D(), things = new I.Interactions(root), node = new Object3D(); node.position.set(1, 0.05, 0); root.add(node);
  let got = null;
  const c = things.addControl({ id: "t", kind: "toggle", label: "Lamp", motion: "turn", pivot: [1, 0, 0], axis: [0, 0, 1], range: [-0.4, 0.4], detents: [-0.4, 0.4], grip: { shape: "pinch", at: [1, 0.05, 0], out: [0, 1, 0], axis: [1, 0, 0] }, node, onChange: (v) => (got = v) });
  check("control: starts on its first detent, node carried there", Math.abs(c.value + 0.4) < 1e-9 && Math.abs(node.position.x - (1 + 0.05 * Math.sin(0.4))) < 1e-6, `${node.position.x.toFixed(4)}`);
  c.set(c.nextDetent(), root, true);
  check("control: next detent, owner told, node follows", got === 0.4 && Math.abs(node.position.x - (1 - 0.05 * Math.sin(0.4))) < 1e-6 && c.nextDetent() === -0.4);
}
// ------------------------------------------------------------------ getting about (the real Hands on a stand-in trunk)
{
  const H = await import("../src/station/hands/index.ts"), Y = new Vector3(0, 1, 0), inv = new Quaternion();
  // A rigid trunk under the eyes, turned with the view: enough for the hands to plan against.
  const b = { chestAt: new Vector3(), chestQuat: new Quaternion(), occluders: new Float32Array(64), arms: { L: A.newArm(-1), R: A.newArm(1) },
    place(eye, yaw) { b.chestQuat.setFromAxisAngle(Y, yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.22)); b.chestAt.set(0, -0.38, 0.15).applyAxisAngle(Y, yaw).add(eye); inv.copy(b.chestQuat).invert(); },
    toChest: (p, out) => out.copy(p).sub(b.chestAt).applyQuaternion(inv), fromChest: (p, out) => out.copy(p).applyQuaternion(b.chestQuat).add(b.chestAt),
    shoulder: (side, out) => b.fromChest(out.set(side === "R" ? 0.185 : -0.185, 0.18, 0.007), out),
    reach(side, wrist, quat, dt) { const a = b.arms[side]; A.solveArm(a, b.toChest(wrist, new Vector3()), inv.clone().multiply(quat), dt); return a; },
    wrist(side, pos, quat) { const a = b.arms[side]; b.fromChest(a.wristAt, pos); quat.copy(b.chestQuat).multiply(a.wristQuat); }, fingers() {}, finish() {} };
  const things = new I.Interactions(new Object3D()), log = [];
  things.addHold({ id: "rail", a: [-1, -0.26, -0.55], b: [6, -0.26, -0.55], radius: 0.016, out: [0, 0, 1] });
  things.on((e) => log.push(e.type + e.hand));
  const hands = new H.Hands(b, things, null), st = { eye: new Vector3(0, -0.04, -0.22), yaw: 0, pitch: 0, velocity: new Vector3(), moving: false, keys: null }, dt = 1 / 120;
  for (let i = 0; i < 150; i++) hands.update(dt, st);
  check("getting about: at rest one hand finds the rail and keeps a light hold", !!hands.R.rail !== !!hands.L.rail && (hands.R.rail ?? hands.L.rail).light, log.join(" "));
  // Sideways along it at the game's speed for 2.5 s, then keys released.
  log.length = 0;
  let on = 0, n = 0, pops = 0, cost = 0;
  const was = { L: new Vector3(), R: new Vector3() }, now = new Vector3(), q = new Quaternion();
  for (let t = 0; t < 5; t += dt, n++) {
    st.moving = t < 2.5;
    const dv = new Vector3(st.moving ? 1.6 : 0, 0, 0).sub(st.velocity), rate = st.moving ? 2.4 : 1.6 * Math.max(0.3, st.velocity.length());
    st.velocity.add(dv.clampLength(0, rate * dt));
    st.eye.addScaledVector(st.velocity, dt);
    const c0 = performance.now();
    hands.update(dt, st);
    cost += performance.now() - c0;
    if (hands.R.rail || hands.L.rail) on++;
    for (const side of ["L", "R"]) { b.wrist(side, now, q); if (n && now.distanceTo(was[side]) / dt > 6) pops++; was[side].copy(now); }
  }
  const grabs = log.filter((e) => e.startsWith("grab")), alternate = grabs.every((g, i) => !i || g !== grabs[i - 1]);
  check("getting about: hand over hand along a rail, the hands taking turns", grabs.length >= 5 && alternate, grabs.join(" "));
  check("getting about: a hand is on the rail most of the way", on / n > 0.6, ((on / n) * 100).toFixed(0) + " %");
  check("getting about: keys released, a hand has caught the rail", !!(hands.R.rail || hands.L.rail) && st.velocity.length() < 0.05, `${st.velocity.length().toFixed(2)} m/s, ${log.slice(-3).join(" ")}`);
  check("getting about: no wrist ever jumps (under 6 m/s)", pops === 0, `${pops} frames`);
  check("getting about: cheap (under 0.5 ms a frame, whatever else the machine is doing)", cost / n < 0.5, (cost / n).toFixed(3) + " ms");
}
console.log(failed ? `${failed} FAILED` : "all passed", `in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
