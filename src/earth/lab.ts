import { Mesh, MeshBasicMaterial, NoToneMapping, PerspectiveCamera, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { createPostFX } from "../fx/post";
import type { EarthFrame } from "./types";
import { EarthWorld } from "./world";

/**
 * Dev page (/earth-lab.html, not in the build): the Earth without the game.
 *   ?cam=x,y,z&look=x,y,z   where from, where to (metres; y may be "g+30": 30 m above the ground)
 *   ?only=terrain,light     build just these modules · ?skip=clouds  leave these out
 *   ?ratio=1.78 ?fov=62 ?msaa=4 ?t=12 (start time) ?q=low
 * window.__lab = { world, camera, renderer, composer, view(cam, look), frame(dt), bench(n), ready }
 */
const q = new URLSearchParams(location.search);
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
renderer.setPixelRatio(Number(q.get("ratio") ?? 1));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping;
const camera = new PerspectiveCamera(Number(q.get("fov") ?? 62), innerWidth / innerHeight, 1, 400000);
const all = ["light", "terrain", "city", "landmarks", "airport", "square", "street", "water", "nature", "clouds"];
const only = q.get("only")?.split(",");
const skip = new Set(only ? all.filter((n) => !only.includes(n)) : (q.get("skip")?.split(",") ?? []));
const world = new EarthWorld(renderer, camera, q.get("q") === "low" ? "low" : "high", skip);
const composer = createPostFX(renderer, world.scene, camera, new Mesh(new SphereGeometry(1), new MeshBasicMaterial()));
composer.setGrade("earth");
composer.setQuality({ msaa: Number(q.get("msaa") ?? 4) });

const focus = new Vector3(), velocity = new Vector3(), look = new Vector3();
let time = Number(q.get("t") ?? 10);
const point = (s: string, out: Vector3) => {
  const [x, y, z] = s.split(",");
  const h = y.startsWith("g") ? Math.max(0, world.terrain.heightAt(+x, +z)) + Number(y.slice(1) || 0) : +y;
  return out.set(+x, h, +z);
};
function view(cam: string, at: string) {
  point(cam, camera.position);
  camera.lookAt(point(at, look));
  camera.updateMatrixWorld();
  focus.copy(camera.position);
}
function frame(dt: number) {
  time += dt;
  const f: EarthFrame = {
    time, dt, camera, focus, velocity,
    agl: camera.position.y - Math.max(0, world.terrain.heightAt(camera.position.x, camera.position.z)),
    width: canvas.width, height: canvas.height,
  };
  world.update(f);
  composer.render(dt);
}
/** n frames back to back, GPU included: median and p95 ms, draw calls, triangles. */
function bench(n = 120) {
  const gl = renderer.getContext(), px = new Uint8Array(4), cpu: number[] = [], all: number[] = [];
  renderer.info.autoReset = false;
  for (let i = 0; i < n + 20; i++) {
    renderer.info.reset();
    const t0 = performance.now();
    frame(1 / 60);
    const t1 = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (i >= 20) cpu.push(t1 - t0), all.push(performance.now() - t0);
  }
  renderer.info.autoReset = true;
  const pick = (a: number[], p: number) => +[...a].sort((x, y) => x - y)[Math.floor(a.length * p)].toFixed(2);
  return {
    total: { med: pick(all, 0.5), p95: pick(all, 0.95) }, cpu: { med: pick(cpu, 0.5), p95: pick(cpu, 0.95) },
    calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, px: [canvas.width, canvas.height],
  };
}
const lab = { world, camera, renderer, composer, view, frame, bench, ready: false, live: q.has("live") };
Object.assign(window, { __lab: lab });
world.build(true).then(() => {
  composer.setWorld(world.scene, world.passes);
  view(q.get("cam") ?? "-2500,700,5200", q.get("look") ?? "600,120,-900");
  for (let i = 0; i < 4; i++) frame(1 / 60);
  lab.ready = true;
  const loop = () => {
    if (lab.live) frame(1 / 60);
    requestAnimationFrame(loop);
  };
  loop();
});
