import { ACESFilmicToneMapping, BoxGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Quaternion, Scene, SphereGeometry, SpotLight, SRGBColorSpace, Vector3, WebGLRenderer, type Object3D } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Interactions, type ControlDef, type PropDef, type V3 } from "../interact";
import { Body, withHandShadow } from "./body";
import { Hands, type HandKeys } from "./index";
import { boxRoom } from "./physics";

/**
 * Dev page (/hands-lab.html, not in the build): a test bench for the hands. A wall with a rail,
 * one of every kind of control, and six stand-in things on Velcro; you float in front of it.
 *   ?ratio=1  ?live=0 (only what scripts ask for is drawn)
 * Keys as aboard: W A S D Space C, mouse (click to lock), F, left / right mouse, R, X, T, Q E, V.
 * window.__hl: see `lab` below. scripts/hands-shots.mjs photographs every action through it.
 */
const q = new URLSearchParams(location.search), canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Number(q.get("ratio") ?? 1));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
const scene = new Scene(), camera = new PerspectiveCamera(62, innerWidth / innerHeight, 0.03, 60), station = new Group();
scene.background = new Color(0x0b0d10);
scene.add(station);
scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
// The bench's own lamps; the body is told of the same ones (it takes no light from the scene).
const key = new DirectionalLight(0xfff4e6, 2.3);
key.position.set(0.5, 2, 1.2);
scene.add(key, key.target, new HemisphereLight(0xdfe6ee, 0x6e6a64, 1.3));

const W = -0.62, OUT: V3 = [0, 0, 1];
const mat = (color: number, rough = 0.6, metal = 0) => withHandShadow(new MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
const M = { wall: mat(0xd9d6cc, 0.8), panel: mat(0xb9bcc0, 0.55, 0.1), dark: mat(0x26282b, 0.5), steel: mat(0xaeb2b6, 0.32, 1), blue: mat(0x2c5fa8, 0.5), red: mat(0xb3261e, 0.45), yellow: mat(0xd8a81a, 0.5), black: mat(0x101113, 0.4), white: mat(0xf2f0ea, 0.6), velcro: mat(0x1d2a4a, 0.95), orange: mat(0xd96a1c, 0.55), foil: mat(0xc9ccd0, 0.28, 1) };
const box = (w: number, h: number, d: number, m: MeshStandardMaterial, at: V3, parent: Object3D = station) => { const o = new Mesh(new BoxGeometry(w, h, d), m); o.position.set(...at); parent.add(o); return o; };
const rod = (a: V3, b: V3, r: number, m: MeshStandardMaterial, parent: Object3D = station, round = true) => {
  const A = new Vector3(...a), B = new Vector3(...b), len = A.distanceTo(B), o = new Mesh(round ? new CapsuleGeometry(r, len, 6, 20) : new CylinderGeometry(r, r, len, 24), m);
  o.position.copy(A).add(B).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), B.sub(A).normalize());
  parent.add(o);
  return o;
};
const label = (text: string, at: V3, w = 0.07) => {
  const c = document.createElement("canvas");
  c.width = 256, (c.height = 64);
  const g = c.getContext("2d")!;
  g.fillStyle = "#e9e6dc", g.fillRect(0, 0, 256, 64), (g.fillStyle = "#15171a"), (g.font = "600 30px Helvetica, Arial"), (g.textAlign = "center"), (g.textBaseline = "middle"), g.fillText(text, 128, 34);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace, (t.anisotropy = 8);
  const o = new Mesh(new BoxGeometry(w, w / 4, 0.0006), withHandShadow(new MeshStandardMaterial({ map: t, roughness: 0.7 })));
  o.position.set(...at);
  station.add(o);
};

// ------------------------------------------------------------------ the room and the bench
const ROOM = [{ min: new Vector3(-1.1, -1.05, W), max: new Vector3(1.1, 1.05, 2.4) }];
box(2.3, 2.2, 0.04, M.wall, [0, 0, W - 0.02]);
box(2.3, 0.04, 3.1, M.wall, [0, -1.07, 0.9]), box(2.3, 0.04, 3.1, M.wall, [0, 1.07, 0.9]), box(0.04, 2.2, 3.1, M.wall, [-1.12, 0, 0.9]), box(0.04, 2.2, 3.1, M.wall, [1.12, 0, 0.9]);
box(1.0, 0.24, 0.006, M.panel, [0.02, 0.06, W + 0.003]);
const pad = { canvas: document.createElement("canvas"), tex: null as CanvasTexture | null, last: null as [number, number] | null };

let things!: Interactions, body!: Body, hands!: Hands;
const made: Object3D[] = [];
const torchLamp = new SpotLight(0xfff0d0, 0, 4, 0.34, 0.5, 1.4);
function bench() {
  for (const o of made) o.removeFromParent();
  made.length = 0;
  things = new Interactions(station);
  const keep = <T extends Object3D>(o: T) => (made.push(o), o);
  const part = (at: V3) => { const g = keep(new Group()); g.position.set(...at); station.add(g); return g; };
  // Rails: one along under the panel, one upright on the right; real ones stand 7 cm off on two posts.
  for (const [a, b] of [[[-0.55, -0.26, W + 0.07], [0.45, -0.26, W + 0.07]], [[0.95, -0.5, W + 0.07], [0.95, 0.5, W + 0.07]], [[-0.9, 0.62, W + 0.07], [0.3, 0.62, W + 0.07]]] as [V3, V3][]) {
    keep(rod(a, b, 0.016, M.blue));
    for (const p of [a, b]) keep(rod(p, [p[0], p[1], W], 0.009, M.steel));
    things.addHold({ a, b, radius: 0.016, out: OUT, id: "bench:rail" });
  }
  const C: ControlDef[] = [];
  // Toggle switch: a bat on a pivot, two positions.
  { const x = -0.34, y = 0.06, g = part([x, y, W + 0.008]);
    keep(box(0.026, 0.034, 0.008, M.steel, [x, y, W + 0.008])); rod([0, 0, 0], [0, 0, 0.02], 0.0032, M.steel, g); label("LAMP", [x, y + 0.04, W + 0.0065], 0.05);
    C.push({ id: "bench:toggle", kind: "toggle", label: "Lamp switch", motion: "turn", pivot: [x, y, W + 0.008], axis: [1, 0, 0], range: [-0.42, 0.42], detents: [-0.42, 0.42], node: g, grip: { shape: "pinch", at: [x, y, W + 0.026], out: OUT, axis: [0, 1, 0], radius: 0.0035 }, onChange: (v) => (key.intensity = v > 0 ? 2.3 : 0.5) }); }
  // Breaker: a rocker pushed over with a fingertip.
  { const x = -0.22, y = 0.06, g = part([x, y, W + 0.01]);
    keep(box(0.03, 0.044, 0.01, M.dark, [x, y, W + 0.008])); box(0.018, 0.034, 0.012, M.black, [0, 0, 0.004], g); box(0.012, 0.006, 0.002, M.white, [0, 0.01, 0.0105], g); label("PUMP A", [x, y + 0.04, W + 0.0065], 0.05);
    C.push({ id: "bench:breaker", kind: "breaker", label: "Pump A breaker", motion: "turn", pivot: [x, y, W + 0.01], axis: [1, 0, 0], range: [-0.2, 0.2], detents: [-0.2, 0.2], value: -0.2, node: g, grip: { shape: "press", at: [x, y - 0.011, W + 0.021], out: OUT } }); }
  // Push button with a guard ring.
  { const x = -0.1, y = 0.06, g = part([x, y, W + 0.012]);
    keep(rod([x, y, W + 0.004], [x, y, W + 0.012], 0.014, M.steel, station, false)); rod([0, 0, -0.004], [0, 0, 0.004], 0.009, M.red, g, false); label("MASTER ALARM", [x, y + 0.04, W + 0.0065], 0.07);
    C.push({ id: "bench:button", kind: "button", label: "Master alarm", motion: "slide", pivot: [x, y, W + 0.016], axis: [0, 0, -1], range: [0, 0.004], spring: 0, node: g, grip: { shape: "press", at: [x, y, W + 0.016], out: OUT } }); }
  // Rotary selector: five clicks.
  { const x = 0.04, y = 0.06, g = part([x, y, W + 0.008]);
    rod([0, 0, 0], [0, 0, 0.016], 0.014, M.black, g, false); box(0.003, 0.012, 0.002, M.white, [0, 0.008, 0.0165], g); label("FAN SPEED", [x, y + 0.04, W + 0.0065], 0.06);
    C.push({ id: "bench:knob", kind: "knob", label: "Fan speed", motion: "turn", pivot: [x, y, W + 0.008], axis: [0, 0, -1], range: [-1.2, 1.2], detents: [-1.2, -0.6, 0, 0.6, 1.2], value: -1.2, node: g, grip: { shape: "turn", at: [x, y, W + 0.024], out: OUT, axis: OUT, radius: 0.014 } }); }
  // Dimmer: no clicks, held and turned.
  { const x = 0.16, y = 0.06, g = part([x, y, W + 0.008]);
    rod([0, 0, 0], [0, 0, 0.018], 0.011, M.steel, g, false); box(0.002, 0.01, 0.002, M.black, [0, 0.006, 0.0185], g); label("DIM", [x, y + 0.04, W + 0.0065], 0.04);
    C.push({ id: "bench:dimmer", kind: "knob", label: "Dimmer", motion: "turn", pivot: [x, y, W + 0.008], axis: [0, 0, -1], range: [-2.3, 2.3], value: 0, node: g, grip: { shape: "turn", at: [x, y, W + 0.026], out: OUT, axis: OUT, radius: 0.011 } }); }
  // Crank: an arm with a handle that spins in the hand (a window shutter's).
  { const x = 0.36, y = 0.04, g = part([x, y, W + 0.012]);
    keep(rod([x, y, W], [x, y, W + 0.02], 0.012, M.steel, station, false)); box(0.075, 0.014, 0.006, M.steel, [0.03, 0, 0.008], g); rod([0.062, 0, 0.012], [0.062, 0, 0.07], 0.011, M.black, g); label("SHUTTER", [x, y + 0.095, W + 0.0065], 0.06);
    C.push({ id: "bench:crank", kind: "crank", label: "Shutter crank", motion: "turn", pivot: [x, y, W + 0.012], axis: [0, 0, -1], range: [0, 18.85], node: g, grip: { shape: "wrap", at: [x + 0.062, y, W + 0.055], out: [0.6, -0.8, 0], axis: OUT, radius: 0.011 } }); }
  // Lever: a hatch handle, a quarter turn.
  { const x = 0.62, y = -0.02, g = part([x, y, W + 0.03]);
    keep(rod([x, y, W], [x, y, W + 0.03], 0.014, M.steel, station, false)); rod([0, 0, 0], [0.13, 0, 0], 0.011, M.yellow, g); label("LATCH", [x, y + 0.05, W + 0.0005], 0.05);
    C.push({ id: "bench:lever", kind: "lever", label: "Hatch handle", motion: "turn", pivot: [x, y, W + 0.03], axis: [0, 0, -1], range: [0, 1.4], detents: [0, 1.4], node: g, grip: { shape: "wrap", at: [x + 0.085, y, W + 0.03], out: OUT, axis: [1, 0, 0], radius: 0.011 } }); }
  // A locker door on a hinge, with a bar for a handle.
  { const x = 0.5, y = -0.62, g = part([x, y, W + 0.012]);
    keep(box(0.34, 0.3, 0.004, M.dark, [x + 0.16, y, W + 0.002])); box(0.32, 0.28, 0.012, M.white, [0.16, 0, 0], g); rod([0.27, -0.06, 0.035], [0.27, 0.06, 0.035], 0.008, M.steel, g); rod([0.27, -0.06, 0.006], [0.27, -0.06, 0.035], 0.005, M.steel, g); rod([0.27, 0.06, 0.006], [0.27, 0.06, 0.035], 0.005, M.steel, g);
    C.push({ id: "bench:door", kind: "door", label: "Locker", motion: "turn", pivot: [x, y, W + 0.012], axis: [0, -1, 0], range: [0, 1.7], detents: [0, 1.45], node: g, grip: { shape: "wrap", at: [x + 0.27, y, W + 0.047], out: OUT, axis: [0, 1, 0], radius: 0.008 }, prompt: (c) => (c.value > 0.5 ? "Close the locker" : "Open the locker") }); }
  // A drawer, and the quarter-turn latch beside it.
  { const x = -0.5, y = -0.6, g = part([x, y, W + 0.006]);
    box(0.3, 0.12, 0.012, M.white, [0, 0, 0], g); box(0.28, 0.1, 0.24, M.panel, [0, 0, -0.126], g); rod([-0.06, 0, 0.034], [0.06, 0, 0.034], 0.007, M.steel, g); rod([-0.06, 0, 0.006], [-0.06, 0, 0.034], 0.005, M.steel, g); rod([0.06, 0, 0.006], [0.06, 0, 0.034], 0.005, M.steel, g);
    C.push({ id: "bench:drawer", kind: "drawer", label: "Drawer", motion: "slide", pivot: [x, y, W], axis: OUT, range: [0, 0.22], detents: [0, 0.2], node: g, grip: { shape: "wrap", at: [x, y, W + 0.04], out: OUT, axis: [1, 0, 0], radius: 0.007 } });
    const lx = x + 0.22, l = part([lx, y, W + 0.006]);
    rod([0, 0, 0], [0, 0, 0.01], 0.012, M.steel, l, false); box(0.034, 0.006, 0.014, M.steel, [0, 0, 0.016], l);
    C.push({ id: "bench:latch", kind: "latch", label: "Rack latch", motion: "turn", pivot: [lx, y, W + 0.006], axis: [0, 0, -1], range: [0, 1.571], detents: [0, 1.571], node: l, grip: { shape: "pinch", at: [lx, y, W + 0.024], out: OUT, axis: [0, 1, 0], radius: 0.003 } }); }
  // A laptop on a shelf: one key and the trackpad are live.
  { const x = -0.72, y = -0.08, z = W + 0.13;
    keep(box(0.3, 0.012, 0.21, M.dark, [x, y - 0.007, z])); keep(box(0.3, 0.2, 0.008, M.dark, [x, y + 0.1, W + 0.02])); keep(box(0.27, 0.17, 0.002, mat(0x2a5d7a, 0.3), [x, y + 0.1, W + 0.0245]));
    for (let i = 0; i < 44; i++) keep(box(0.019, 0.003, 0.016, M.black, [x - 0.125 + (i % 11) * 0.025, y + 0.0005, z - 0.075 + Math.floor(i / 11) * 0.021]));
    const k = part([x + 0.025, y + 0.001, z - 0.012]); box(0.019, 0.003, 0.016, M.orange, [0, 0, 0], k);
    C.push({ id: "bench:key", kind: "key", label: "Laptop: Enter", motion: "slide", pivot: [x + 0.025, y + 0.0025, z - 0.012], axis: [0, -1, 0], range: [0, 0.002], spring: 0, node: k, grip: { shape: "press", at: [x + 0.025, y + 0.0025, z - 0.012], out: [0, 1, 0] } });
    keep(box(0.09, 0.001, 0.055, M.panel, [x, y - 0.0005, z + 0.06]));
    C.push({ id: "bench:trackpad", kind: "trackpad", label: "Trackpad", motion: "slide", pivot: [x, y, z + 0.06], axis: [1, 0, 0], range: [-0.035, 0.035], value: 0, grip: { shape: "press", at: [x, y, z + 0.06], out: [0, 1, 0] } }); }
  // A bolt for the driver, and a pad for the pen.
  { const x = 0.3, y = -0.42, g = part([x, y, W + 0.004]);
    keep(box(0.09, 0.09, 0.004, M.panel, [x, y, W + 0.002])); rod([0, 0, 0], [0, 0, 0.006], 0.008, M.steel, g, false); box(0.011, 0.0016, 0.001, M.black, [0, 0, 0.0065], g);
    C.push({ id: "bench:bolt", kind: "bolt", label: "Panel fastener", motion: "turn", pivot: [x, y, W + 0.004], axis: [0, 0, -1], range: [0, 9.42], node: g, tool: "driver", grip: { shape: "press", at: [x, y, W + 0.0105], out: OUT } });
    pad.canvas.width = 560, (pad.canvas.height = 360);
    const c2 = pad.canvas.getContext("2d")!;
    c2.fillStyle = "#f4f1e6", c2.fillRect(0, 0, 560, 360), (c2.strokeStyle = "#9db4cf"), (c2.lineWidth = 1);
    for (let i = 1; i < 6; i++) c2.beginPath(), c2.moveTo(0, i * 60), c2.lineTo(560, i * 60), c2.stroke();
    pad.tex = new CanvasTexture(pad.canvas), (pad.tex.colorSpace = SRGBColorSpace), (pad.tex.anisotropy = 8), (pad.last = null);
    const px = -0.02, py = -0.48;
    keep(box(0.15, 0.1, 0.006, M.dark, [px, py, W + 0.003])); keep(box(0.14, 0.09, 0.001, withHandShadow(new MeshStandardMaterial({ map: pad.tex, roughness: 0.9 })), [px, py, W + 0.0066]));
    C.push({ id: "bench:pad", kind: "pad", label: "Note pad", motion: "slide", pivot: [px, py, W], axis: [1, 0, 0], range: [0, 0], size: [0.14, 0.09], grip: { shape: "flat", at: [px, py, W + 0.0072], out: OUT, axis: [1, 0, 0] },
      onStroke: (u, v, down) => { const g2 = pad.canvas.getContext("2d")!, p: [number, number] = [u * 560, v * 360]; if (down && pad.last) { g2.strokeStyle = "#1b2a6b"; g2.lineWidth = 2.2; g2.lineCap = "round"; g2.beginPath(); g2.moveTo(...pad.last); g2.lineTo(...p); g2.stroke(); pad.tex!.needsUpdate = true; } pad.last = down ? p : null; } }); }
  for (const c of C) things.addControl(c);

  // Six things on Velcro above the panel. Each one's frame: +z out of the wall when stowed.
  const P: PropDef[] = [], velcro = (x: number, y: number, w: number, h: number) => keep(box(w, h, 0.002, M.velcro, [x, y, W + 0.001]));
  { const n = new Group(); rod([-0.065, 0, 0], [0.03, 0, 0], 0.0155, M.black, n, false); rod([0.03, 0, 0], [0.062, 0, 0], 0.02, M.steel, n, false); const lens = rod([0.0615, 0, 0], [0.063, 0, 0], 0.017, new MeshStandardMaterial({ color: 0x222222, emissive: 0xfff2d0, emissiveIntensity: 0 }), n, false); box(0.012, 0.004, 0.008, M.orange, [0.005, 0.0155, 0], n);
    torchLamp.position.set(0.06, 0, 0), torchLamp.target.position.set(1, 0, 0), n.add(torchLamp, torchLamp.target), (torchLamp.intensity = 0);
    velcro(-0.5, 0.36, 0.14, 0.04);
    P.push({ id: "bench:torch", kind: "torch", label: "torch", node: n, mass: 0.18, solid: [{ type: "capsule", a: [-0.05, 0, 0], b: [0.03, 0, 0], r: 0.0155 }, { type: "capsule", a: [0.035, 0, 0], b: [0.045, 0, 0], r: 0.02 }], grips: [{ shape: "wrap", at: [-0.02, 0, 0], out: [0, 0, 1], axis: [1, 0, 0], radius: 0.0155, flip: false }], home: { at: [-0.5, 0.36, W + 0.0175], kind: "velcro" }, use: "light", aim: [1, 0, 0], tip: [0.005, 0.0155, 0],
      onUse: (on) => { torchLamp.intensity = on ? 60 : 0; (lens.material as MeshStandardMaterial).emissiveIntensity = on ? 6 : 0; } }); }
  { const n = new Group(); box(0.13, 0.085, 0.05, M.black, [0, 0, 0], n); rod([0.0, 0, 0.025], [0.0, 0, 0.075], 0.031, M.dark, n, false); rod([0, 0, 0.0755], [0, 0, 0.077], 0.024, mat(0x1a2030, 0.05, 1), n, false); box(0.035, 0.085, 0.02, M.dark, [-0.05, 0, 0.03], n); rod([-0.05, 0.043, 0.03], [-0.05, 0.048, 0.03], 0.007, M.steel, n, false); box(0.07, 0.048, 0.001, mat(0x23364a, 0.2), [0.012, 0, -0.0256], n);
    velcro(-0.26, 0.36, 0.1, 0.07);
    P.push({ id: "bench:camera", kind: "camera", label: "camera", node: n, mass: 0.95, solid: [{ type: "box", c: [0, 0, 0.002], half: [0.065, 0.0425, 0.027] }, { type: "capsule", a: [0, 0, 0.03], b: [0, 0, 0.046], r: 0.031 }, { type: "box", c: [-0.05, 0, 0.03], half: [0.0175, 0.0425, 0.01] }], grips: [{ shape: "clamp", at: [-0.0485, -0.004, 0.009], out: [-1, 0, 0], axis: [0, 0, -1], radius: 0.036, hand: "R", flip: false }], home: { at: [-0.26, 0.36, W + 0.0265], kind: "velcro" }, use: "shutter", aim: [0, 0, 1], tip: [-0.05, 0.048, 0.03] }); }
  { const n = new Group(); rod([-0.06, 0, 0], [0.05, 0, 0], 0.0048, M.blue, n, false); rod([0.05, 0, 0], [0.066, 0, 0], 0.0026, M.steel, n); rod([-0.066, 0, 0], [-0.06, 0, 0], 0.0052, M.steel, n, false); box(0.04, 0.002, 0.003, M.steel, [-0.035, 0, 0.006], n);
    velcro(-0.05, 0.36, 0.15, 0.02);
    P.push({ id: "bench:pen", kind: "pen", label: "pen", node: n, mass: 0.02, solid: [{ type: "capsule", a: [-0.062, 0, 0], b: [0.062, 0, 0], r: 0.0048 }], grips: [{ shape: "pinch", at: [0.01, 0, 0], out: [0, 0, 1], axis: [0, 1, 0], radius: 0.0048 }, { name: "write", shape: "pen", at: [0.032, 0, 0], out: [0, 0, 1], axis: [1, 0, 0], radius: 0.0048 }], home: { at: [-0.05, 0.36, W + 0.0068], kind: "clip" }, use: "write", aim: [1, 0, 0], tip: [0.0686, 0, 0] }); }
  { const n = new Group(); box(0.085, 0.12, 0.02, M.foil, [0, 0, 0], n); box(0.085, 0.012, 0.004, M.foil, [0, 0.066, 0], n); rod([0.012, 0.06, 0], [0.012, 0.1, 0], 0.0035, M.white, n); box(0.05, 0.04, 0.0004, M.orange, [0, 0, 0.0102], n);
    velcro(0.16, 0.36, 0.07, 0.1);
    P.push({ id: "bench:pouch", kind: "pouch", label: "drink pouch", node: n, mass: 0.23, solid: [{ type: "box", c: [0, 0, 0], half: [0.0425, 0.06, 0.01] }, { type: "capsule", a: [0.012, 0.06, 0], b: [0.012, 0.098, 0], r: 0.0035 }], grips: [{ shape: "clamp", at: [0.02, -0.01, 0], out: [1, 0, 0], axis: [0, 0, 1], radius: 0.0102, flip: false }], home: { at: [0.16, 0.36, W + 0.012], kind: "velcro" }, use: "drink", aim: [0, 1, 0], tip: [0.012, 0.103, 0] }); }
  { const n = new Group(); rod([-0.075, 0, 0], [-0.005, 0, 0], 0.0148, M.red, n); rod([0, 0, 0], [0.085, 0, 0], 0.0035, M.steel, n, false); box(0.004, 0.006, 0.0012, M.steel, [0.087, 0, 0], n);
    velcro(0.38, 0.36, 0.16, 0.035);
    P.push({ id: "bench:driver", kind: "driver", label: "driver", node: n, mass: 0.14, solid: [{ type: "capsule", a: [-0.07, 0, 0], b: [-0.01, 0, 0], r: 0.0148 }, { type: "capsule", a: [0, 0, 0], b: [0.085, 0, 0], r: 0.0035 }], grips: [{ shape: "wrap", at: [-0.04, 0, 0], out: [0, 0, 1], axis: [1, 0, 0], radius: 0.0148, flip: false }], home: { at: [0.38, 0.36, W + 0.0168], kind: "velcro" }, use: "turn", aim: [1, 0, 0], tip: [0.089, 0, 0] }); }
  { const n = new Group(); const s = new Mesh(new SphereGeometry(0.034, 32, 20), M.orange); n.add(s); box(0.03, 0.03, 0.0005, M.white, [0, 0, 0.0338], n);
    velcro(0.62, 0.36, 0.05, 0.05);
    P.push({ id: "bench:sample", kind: "sample", label: "sample ball", node: n, mass: 0.09, solid: [{ type: "sphere", c: [0, 0, 0], r: 0.034 }], grips: [{ shape: "clamp", at: [0, 0, 0], out: [1, 0, 0], axis: [0, 0, 1], radius: 0.034 }], home: { at: [0.62, 0.36, W + 0.036], kind: "velcro" } }); }
  for (const p of P) things.addProp(p), made.push(p.node);
  things.on((e) => log.push(e.type));
  hands = new Hands(body, things, boxRoom(() => ROOM));
  key.intensity = 2.3;
}

// ------------------------------------------------------------------ you
const st = { eye: new Vector3(0, 0, -0.14), yaw: 0, pitch: -0.12, velocity: new Vector3(), moving: false, keys: null as HandKeys | null };
const want = new Vector3(), K: HandKeys = { use: false, useHeld: false, trigger: false, drop: false, toss: false, swap: false, inspect: false, turn: 0 }, held = new Set<string>(), tapped = new Set<string>();
let third = false, time = 0;
const cam = { on: false, pos: new Vector3(), at: new Vector3() };
/** How fast the keys take you (the game's 1.6 m/s; the bench is short, so its pictures of travel use less). */
let pace = 1.6;
/** One step of the lab's own stand-in for crew.ts: the same easing of velocity. */
function step(dt: number) {
  time += dt;
  const f = new Vector3(-Math.sin(st.yaw) * Math.cos(st.pitch), Math.sin(st.pitch), -Math.cos(st.yaw) * Math.cos(st.pitch)), r = new Vector3(Math.cos(st.yaw), 0, -Math.sin(st.yaw));
  const mf = +held.has("KeyW") - +held.has("KeyS"), ms = +held.has("KeyD") - +held.has("KeyA"), mu = +held.has("Space") - +held.has("KeyC");
  want.copy(f).multiplyScalar(mf).addScaledVector(r, ms).addScaledVector(new Vector3(0, 1, 0), mu);
  st.moving = want.lengthSq() > 0;
  if (st.moving) want.normalize().multiplyScalar(held.has("ShiftLeft") ? 2.6 : pace);
  else if (hands.pull(want)) void 0;
  const dv = want.clone().sub(st.velocity), rate = st.moving || hands.approach ? 2.4 : 1.6 * Math.max(0.3, st.velocity.length());
  if (dv.length() > rate * dt) dv.setLength(rate * dt);
  st.velocity.add(dv);
  if (!st.moving && !hands.approach && st.velocity.lengthSq() < 0.0004) st.velocity.set(0, 0, 0);
  for (const ax of ["x", "y", "z"] as const) {
    st.eye[ax] += st.velocity[ax] * dt;
    const lo = ROOM[0].min[ax] + (ax === "z" ? 0.3 : 0.3), hi = ROOM[0].max[ax] - 0.3;
    if (st.eye[ax] < lo || st.eye[ax] > hi) (st.eye[ax] = Math.max(lo, Math.min(hi, st.eye[ax]))), (st.velocity[ax] *= -0.15);
  }
  K.use = tapped.has("KeyF"), (K.useHeld = held.has("KeyF")), (K.trigger = held.has("Mouse0")), (K.drop = tapped.has("Mouse2")), (K.toss = tapped.has("KeyT")), (K.swap = tapped.has("KeyX")), (K.inspect = tapped.has("KeyR")), (K.turn = +held.has("KeyE") - +held.has("KeyQ"));
  tapped.clear();
  st.keys = K;
  hands.update(dt, st);
}
function draw() {
  if (cam.on) camera.position.copy(cam.pos), camera.lookAt(cam.at);
  else if (third) {
    camera.position.set(Math.sin(st.yaw) * 1.6 + 0.5, 0.35, Math.cos(st.yaw) * 1.6).add(st.eye);
    camera.lookAt(st.eye.x, st.eye.y - 0.25, st.eye.z);
  } else {
    camera.position.copy(st.eye);
    camera.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), st.yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), st.pitch));
  }
  body.setFirstPerson(!third && !cam.on);
  body.frame(camera);
  renderer.render(scene, camera);
  const p = hands.prompt();
  document.getElementById("tip")!.textContent = p ? `[${p.key}] ${p.text}` : "";
}

/** What has happened, for scripts that wait for it. */
const log: string[] = [];
const lab = {
  get hands() { return hands; }, get things() { return things; }, get body() { return body; }, st, cam, camera, renderer, scene, ready: false, live: q.get("live") !== "0", step, draw,
  /** Back to the start: everything stowed, you at `eye` looking yaw / pitch. */
  reset(eye: V3 = [0, 0, -0.14], yaw = 0, pitch = -0.12) { bench(); st.eye.set(...eye); st.yaw = yaw; st.pitch = pitch; st.velocity.set(0, 0, 0); held.clear(); tapped.clear(); time = 0; third = false; pace = 1.6; cam.on = false; lab.run(0.5); },
  /** Let time pass at 120 steps a second. */
  run(seconds: number) { for (let i = 0; i < Math.round(seconds * 120); i++) step(1 / 120); },
  /** Let time pass until the hands report an event of this type (touch, control, take, stow, use, grab, release, drop, throw, pass), and `extra` s more. */
  wait(type: string, extra = 0, max = 4) { const n = log.length; let t = 0; while (t < max && !log.slice(n).includes(type)) step(1 / 120), (t += 1 / 120); lab.run(extra); return t < max; },
  /** Until this hand has nothing in progress. */
  idle(max = 4) { let t = 0; while (t < max && (hands.R.busy || hands.L.busy)) step(1 / 120), (t += 1 / 120); return t < max; },
  /** Keys: down("KeyW"), up("KeyW"), tap("KeyF"). Mouse0 / Mouse2 are the buttons. */
  down(...k: string[]) { for (const c of k) held.add(c), tapped.add(c); }, up(...k: string[]) { for (const c of k) held.delete(c); }, tap(k: string) { tapped.add(k); },
  /** Look at a point (station frame). */
  lookAt(x: number, y: number, z: number) { const d = new Vector3(x, y, z).sub(st.eye).normalize(); st.yaw = Math.atan2(-d.x, -d.z); st.pitch = Math.asin(d.y); },
  /** F on a control or prop by id, wherever you look. */
  use(id: string) { const c = things.control(id), p = things.prop(id); return hands.use(c ? { control: c } : p ? { prop: p } : null); },
  third(on: boolean) { third = on; },
  pace(v: number) { pace = v; },
  /** A camera of the lab's own: from, looking at. */
  view(from: V3 | null, at: V3 = [0, 0, 0]) { cam.on = !!from; if (from) cam.pos.set(...from), cam.at.set(...at); },
  show(on: boolean) { body.root.visible = on; },
  /** The first-person hands, sleeves and watch alone (the pilot's own stay hidden): the control for their cost. */
  stretch: () => body.own.stretch(),
  arms(on: boolean) { body.own.group.visible = on; },
  /** Median ms of a frame drawn n times (GPU included). */
  bench(n = 60) { const gl = renderer.getContext(), px = new Uint8Array(4), ms: number[] = []; for (let i = 0; i < n + 10; i++) { const t = performance.now(); step(1 / 60); draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i >= 10) ms.push(performance.now() - t); } ms.sort((a, b) => a - b); return +ms[n >> 1].toFixed(3); },
  /** Milliseconds of script alone for one update of the hands. */
  cpu(n = 600) { const t = performance.now(); for (let i = 0; i < n; i++) step(1 / 120); return +((performance.now() - t) / n).toFixed(4); },
};
Object.assign(window, { __hl: lab });
addEventListener("keydown", (e) => { if (!e.repeat) held.add(e.code), tapped.add(e.code); if (e.code === "KeyV") third = !third; });
addEventListener("keyup", (e) => held.delete(e.code));
canvas.addEventListener("mousedown", (e) => { if (document.pointerLockElement !== canvas) return void canvas.requestPointerLock(); const k = e.button === 0 ? "Mouse0" : "Mouse2"; held.add(k), tapped.add(k); });
addEventListener("mouseup", (e) => held.delete(e.button === 0 ? "Mouse0" : "Mouse2"));
addEventListener("contextmenu", (e) => e.preventDefault());
addEventListener("mousemove", (e) => { if (document.pointerLockElement !== canvas) return; st.yaw -= e.movementX * 0.0024; st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch - e.movementY * 0.0024)); });
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
(async () => {
  body = new Body(station);
  body.light.lamps[0].dir.copy(key.position).normalize();
  await body.ready;
  lab.reset();
  await renderer.compileAsync(scene, camera);
  draw();
  lab.ready = true;
  let last = performance.now();
  const loop = (now: number) => { if (lab.live) { const dt = Math.min(0.05, (now - last) / 1000); for (let i = 0; i < 2; i++) step(dt / 2); draw(); } last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();
