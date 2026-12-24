import { Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, SphereGeometry, Vector3, WebGLRenderer, type Texture } from "three";
import { createPostFX } from "../../fx/post";
import { detailTexture } from "../kit/detail";
import { stationUniforms } from "../kit/light";
import { hatchPose, stationFrame, StationModule } from "../kit/module";
import { propFiles } from "./asset";
import { propMaterial } from "./material";

/**
 * Dev page (/props-lab.html, not in the build): the props' shapes alone in a module's light, through the game's own finishing.
 * ?cell=nod2. From a script: `pl.show(name, distance, yaw, pitch)`, `pl.sheet([names], columns)`, `pl.time(n)`.
 */
const q = new URLSearchParams(location.search), cell = q.get("cell") ?? "nod2", at = (q.get("at") ?? "0.1,0,17.2").split(",").map(Number);
const renderer = new WebGLRenderer({ canvas: document.getElementById("game") as HTMLCanvasElement, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);
const scene = new Scene(), camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.03, 60);
const composer = createPostFX(renderer, scene, camera, new Mesh(new SphereGeometry(0.1), new MeshBasicMaterial()));
composer.setSize(innerWidth, innerHeight, false);
composer.setGrade("indoors");
const meshes = new Map<string, Mesh & { material: ReturnType<typeof propMaterial> }>();
const pl = { ready: false, names: [] as string[], meshes, show, look, time, frame, renderer, triangles: {} as Record<string, number> };
(window as unknown as { pl: typeof pl }).pl = pl;
let module: StationModule | null = null;

function frame() {
  camera.updateMatrixWorld();
  if (module) stationFrame(module.root, camera), module.update(stationUniforms.sEye.value), module.mirror(renderer), module.reflectIn(stationUniforms.sEye.value);
  composer.render(1 / 60);
}
/** One prop, its middle straight ahead at a distance (m), turned (degrees). */
function show(name: string, distance = 0.3, yaw = 0, pitch = 0, fov = 50, roll = 0) {
  for (const [k, m] of meshes) m.visible = k === name;
  const m = meshes.get(name)!, c: Vector3 = m.geometry.boundingBox!.getCenter(new Vector3());
  look([at[0], at[1], at[2] + distance], at, fov);
  m.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), (pitch * Math.PI) / 180).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (yaw * Math.PI) / 180)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (roll * Math.PI) / 180));
  m.position.fromArray(at).sub(c.applyQuaternion(m.quaternion));
  for (let i = 0; i < 3; i++) frame();
}
function look(p: number[], to: number[], fov = 50) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.fromArray(p);
  camera.lookAt(new Vector3().fromArray(to));
}
/** A frame's time (ms) on the graphics card: many, then wait for the last pixel. */
function time(n = 40) {
  const gl = renderer.getContext(), px = new Uint8Array(4), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  frame(), wait();
  const t = performance.now();
  for (let i = 0; i < n; i++) frame();
  wait();
  return (performance.now() - t) / n;
}
async function start() {
  const [asset, files] = await Promise.all([StationModule.load(cell), propFiles()]);
  for (const g = StationModule.build(asset, renderer); ; await new Promise((r) => setTimeout(r))) { const r = g.next(); if (r.done) { module = r.value; break; } }
  scene.add(module.root);
  for (const n of module.asset.head.nodes) if (n.id.startsWith("hatch:") && !n.in) hatchPose(module.node(n.id)!, n, 1);
  let detail!: Texture;
  for (const g = detailTexture(renderer); ; ) { const r = g.next(); if (r.done) { detail = r.value; break; } }
  for (const [name, s] of files.shapes) {
    const m = new Mesh(s.geometry, propMaterial(detail, files.sheet, s.lo, s.step, s.clear));
    if (name === "multimeter") m.material.own.pLcd.value.set(0.06, 0.019, 4, 1), m.material.own.pDigits.value.set(2, 8, 0, 4);
    if (name === "co2meter") m.material.own.pLcd.value.set(0.036, 0.021, 2, 0), m.material.own.pDigits.value.set(2, 1, 10, 10);
    if (name === "bubble") m.material.own.pWave.value.set(0.04, -0.05, 0.01);
    m.visible = false;
    pl.triangles[name] = s.geometry.index!.count / 3;
    meshes.set(name, m), module.root.add(m);
  }
  pl.names = [...meshes.keys()];
  show(pl.names[0]);
  pl.ready = true;
  if (q.has("live")) renderer.setAnimationLoop(frame);
}
start().catch((e) => { console.error(e); throw e; });
