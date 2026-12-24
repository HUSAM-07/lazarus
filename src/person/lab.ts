import { AmbientLight, CircleGeometry, DirectionalLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoToneMapping, PerspectiveCamera, PMREMGenerator, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createPostFX } from "../fx/post";
import { createLight, withEarthLight, earthUniforms } from "../earth/light";
import type { EarthFrame } from "../earth/types";
import { createPerson, HIPS_UP, strideAt, type PersonPose } from "./index";

/**
 * Dev page (/person-lab.html, not in the build): the pilot on a turntable under the Earth's own sky.
 *   ?light=earth|studio  ?ui=0  ?ratio=1  ?msaa=4
 * window.__lab = { person, camera, view(yaw, height, dist, fov, lookY), pose(p, seconds), shade(on), bench(n), ready }
 */
const q = new URLSearchParams(location.search), earth = q.get("light") !== "studio";
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Number(q.get("ratio") ?? 1));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping;
const scene = new Scene(), camera = new PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 400000), composer = createPostFX(renderer, scene, camera, new Mesh(new SphereGeometry(1), new MeshBasicMaterial()));
composer.setQuality({ msaa: Number(q.get("msaa") ?? 4) });
const person = createPerson({ earth }), light = createLight();
const ground = new Mesh(new CircleGeometry(60, 48).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: 0x77736c, roughness: 0.95 }));
const wheel = new Mesh(new TorusGeometry(person.wheel.radius, 0.0155, 12, 48), new MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }));
if (earth) withEarthLight(ground.material), withEarthLight(wheel.material);
wheel.visible = false;
// Off the origin, as out on the airfield: float trouble must show here first.
const AT = earth ? new Vector3(2600, 6, 7300) : new Vector3(0, 500, 0); // in space the sun's glare is drawn at the origin
ground.position.copy(AT);
person.root.position.copy(AT);
scene.add(ground, person.root, wheel);
const p: PersonPose = { mode: "idle", speed: 0, phase: 0, turn: 0, steer: 0, look: { yaw: 0, pitch: 0 } };
const cam = { yaw: 0.5, height: 1.2, dist: 4, fov: 30, look: 0.95 }, velocity = new Vector3(), at = new Vector3();
let time = 10;
function step(dt: number) {
  if (dt > 0 && (p.mode === "walk" || p.mode === "run")) {
    p.phase += (p.speed / strideAt(p.speed)) * 2 * Math.PI * dt;
    person.root.rotation.y += p.turn * dt;
    person.root.position.x -= Math.sin(person.root.rotation.y) * p.speed * dt;
    person.root.position.z -= Math.cos(person.root.rotation.y) * p.speed * dt;
  } else if (dt > 0) person.root.rotation.y += p.turn * dt;
  person.pose(p, dt);
}
function draw(dt: number) {
  time += dt;
  const r = person.root.position, seat = p.mode === "drive", w = person.wheel;
  wheel.visible = seat;
  wheel.position.set(w.x, HIPS_UP + w.y, w.z).applyQuaternion(person.root.quaternion).add(r);
  wheel.quaternion.copy(person.root.quaternion);
  wheel.rotateX(-w.rake);
  // yaw 0: his face; the camera goes round to his left.
  const a = person.root.rotation.y * (lab.follow ? 1 : 0) + Math.PI + cam.yaw;
  camera.fov = cam.fov;
  camera.updateProjectionMatrix();
  camera.position.set(r.x + Math.sin(a) * cam.dist, r.y + cam.height, r.z + Math.cos(a) * cam.dist);
  camera.lookAt(at.set(r.x, r.y + cam.look, r.z));
  camera.updateMatrixWorld();
  if (earth) {
    const f: EarthFrame = { time, dt, camera, focus: camera.position, velocity, agl: 2, width: canvas.width, height: canvas.height };
    light.walker = lab.shade ? null : r;
    light.update(f);
    if (light.env) person.setEnvMap(light.env);
  }
  composer.render(dt);
}
const lab = {
  get stride() { return strideAt(p.speed); },
  person, camera, renderer, p, cam, step, draw, uniforms: earthUniforms, ready: false, live: q.get("live") !== "0", follow: true, shade: false,
  view(yaw: number, height: number, dist: number, fov: number, look: number) { Object.assign(cam, { yaw, height, dist, fov, look }); },
  /** Change the pose and let `seconds` go by at 60 a second. */
  pose(next: Partial<PersonPose>, seconds = 0) { Object.assign(p, next); for (let i = 0; i < seconds * 60; i++) step(1 / 60); },
  shot(yaw: number, height: number, dist: number, fov: number, look: number) { lab.view(yaw, height, dist, fov, look); step(0); draw(0); step(0); draw(0); }, // his shadow map is drawn from pose(), for the view before
  bench(n = 120) {
    const gl = renderer.getContext(), px = new Uint8Array(4), ms: number[] = [];
    for (let i = 0; i < n + 20; i++) { const t = performance.now(); step(1 / 60); draw(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i >= 20) ms.push(performance.now() - t); }
    ms.sort((a, b) => a - b);
    return +ms[n >> 1].toFixed(3);
  },
};
Object.assign(window, { __lab: lab });
if (q.get("ui") !== "0") {
  const ui = document.getElementById("ui")!, row = (name: string, el: HTMLElement) => { const l = document.createElement("label"); l.append(name, el); ui.append(l); };
  const mode = document.createElement("select");
  for (const m of ["idle", "walk", "run", "air", "sit", "drive"]) mode.add(new Option(m));
  mode.onchange = () => { p.mode = mode.value as PersonPose["mode"]; p.speed = p.mode === "walk" ? 1.6 : p.mode === "run" ? 4.4 : 0; };
  row("pose", mode);
  const slider = (name: string, o: Record<string, number>, k: string, a: number, b: number) => { const i = document.createElement("input"); Object.assign(i, { type: "range", min: a, max: b, step: (b - a) / 200, value: o[k] }); i.oninput = () => (o[k] = +i.value); row(name, i); };
  const po = p as unknown as Record<string, number>;
  slider("speed", po, "speed", 0, 6); slider("turn", po, "turn", -2, 2); slider("steer", po, "steer", -2, 2); slider("look yaw", p.look, "yaw", -1.3, 1.3); slider("look pitch", p.look, "pitch", -0.7, 0.7);
  slider("round", cam, "yaw", -3.14, 3.14); slider("distance", cam, "dist", 0.35, 16); slider("height", cam, "height", 0.05, 3); slider("look at", cam, "look", 0, 1.8); slider("lens", cam, "fov", 8, 60);
} else document.getElementById("ui")!.remove();
(async () => {
  if (earth) {
    composer.setGrade("earth");
    await light.init({ renderer, scene, quality: "high", breathe: async () => {} } as never);
  } else {
    const key = new DirectionalLight(0xfff2e0, 1.8);
    key.position.set(-3, 3, -4);
    scene.add(key, key.target, new AmbientLight(0x8899bb, 0.06));
    scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.25;
  }
  await person.ready;
  step(1 / 60);
  draw(0);
  lab.ready = true;
  let last = performance.now();
  const loop = (now: number) => { if (lab.live) { step(Math.min(0.05, (now - last) / 1000)); draw(1 / 60); } last = now; requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
})();
