import { Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, SphereGeometry, TorusKnotGeometry, Vector3, WebGLRenderer } from "three";
import { createPostFX, type Grade } from "../../fx/post";
import { stationUniforms, withStationLight } from "./light";
import { hatchPose, stationFrame, StationModule } from "./module";

/**
 * Dev page (/kit-lab.html, not in the build): one module alone, through the game's own finishing. ?cell=lab.
 * From a script: `kit.look([x, y, z], [x, y, z], fov)`, `kit.settle()` (all detail there now), `kit.light(lamps, emergency)`, `kit.open(id, value)`, `kit.time(n)`.
 */
const q = new URLSearchParams(location.search), cell = q.get("cell") ?? "lab";
const renderer = new WebGLRenderer({ canvas: document.getElementById("game") as HTMLCanvasElement, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Number(q.get("dpr") ?? Math.min(devicePixelRatio, 2)));
renderer.setSize(innerWidth, innerHeight, false);
const scene = new Scene(), camera = new PerspectiveCamera(Number(q.get("fov") ?? 65), innerWidth / innerHeight, 0.03, 60);
const composer = createPostFX(renderer, scene, camera, new Mesh(new SphereGeometry(0.1), new MeshBasicMaterial()));
composer.setSize(innerWidth, innerHeight, false);
composer.setGrade((q.get("grade") as Grade | null) ?? "indoors");
const kit = { ready: false, module: null as StationModule | null, ms: {} as Record<string, number>, look, hatch, light: (l: number, e: number) => kit.module!.setLight(l, e), open, time, settle: () => (camera.updateMatrixWorld(), stationFrame(kit.module!.root, camera), kit.module!.settle(stationUniforms.sEye.value)), renderer, camera, composer, uniforms: stationUniforms, frames: 0 };
(window as unknown as { kit: typeof kit }).kit = kit;

function look(at: number[], to: number[], fov = 65) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.fromArray(at);
  camera.lookAt(new Vector3().fromArray(to));
}
/** Turn (degrees) or slide (m) a control from its rest. */
function open(id: string, value: number) {
  const m = kit.module!, meta = m.asset.head.nodes.find((n) => n.id === id), o = m.node(id);
  if (!meta || !o) return false;
  const axis = new Vector3(...meta.axis);
  if (meta.motion === "turn") o.rotateOnAxis(axis, (value * Math.PI) / 180);
  else o.translateOnAxis(axis, value);
  m.follow(id, value);
  return true;
}
/** All hatches: 0 shut, 1 open. */
function hatch(t: number) {
  const m = kit.module!;
  for (const n of m.asset.head.nodes) if (n.id.startsWith("hatch:") && !n.in) hatchPose(m.node(n.id)!, n, t);
}
function frame() {
  camera.updateMatrixWorld();
  const m = kit.module;
  if (m) {
    stationFrame(m.root, camera);
    m.update(stationUniforms.sEye.value);
    m.mirror(renderer);
    m.reflectIn(stationUniforms.sEye.value);
  }
  composer.render(1 / 60);
  kit.frames++;
}
/** GPU time of a frame (ms): many frames, then wait for the last pixel. */
async function time(n = 40) {
  const gl = renderer.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  frame(), wait();
  const t = performance.now();
  for (let i = 0; i < n; i++) frame();
  wait();
  return (performance.now() - t) / n;
}
async function start() {
  const t0 = performance.now(), asset = await StationModule.load(cell);
  kit.ms.load = performance.now() - t0;
  let worst = 0, sum = 0, i = 0, t1 = 0;
  const g = StationModule.build(asset, renderer);
  for (;;) { const t = performance.now(), r = g.next(), d = performance.now() - t; sum += d; worst = Math.max(worst, d); if (d > 12) kit.ms[`step${i}`] = Math.round(d); i++; if (r.done) { kit.module = r.value; break; } if (performance.now() - t1 > 8) await new Promise((r) => setTimeout(r)), (t1 = performance.now()); }
  (kit.ms.build = sum), (kit.ms.slice = worst);
  scene.add(kit.module.root);
  hatch(1);
  if (q.has("thing")) {
    // Something that moves, lit as the hands and props are.
    const o = new Mesh(new TorusKnotGeometry(0.06, 0.02, 120, 16), withStationLight(new MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.4 })));
    o.position.set(0.2, -0.1, 8.2);
    kit.module.root.add(o);
  }
  look([0, 0.1, 4.8], [0, -0.05, 11]);
  kit.ready = true;
  if (!q.has("still")) renderer.setAnimationLoop(frame);
}
start().catch((e) => { console.error(e); throw e; });
Object.assign(kit, { frame });
