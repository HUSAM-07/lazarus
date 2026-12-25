import { Group, Mesh, MeshBasicMaterial, NoToneMapping, type Object3D, PerspectiveCamera, Quaternion, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import type { NearCar } from "../street";
import { Input } from "../../engine/input";
import { createPostFX } from "../../fx/post";
import { createPerson } from "../../person";
import type { BellyHardware } from "../../ship/gear";
import { CAR_BAY, FIELD } from "../layout";
import { earthUniforms } from "../light/glsl";
import type { EarthFrame } from "../types";
import { EarthWalk } from "../walk";
import { EarthWorld } from "../world";
import { createCar } from "./index";

/**
 * Dev page (not in the build): the car, and the man who walks up to it, in the real light on the real ground.
 *   ?only=light,terrain,airport   parts of the Earth to build · ?q=low · ?ratio=2 · ?play=1 drive it yourself
 * window.__car: at(x, z, yaw) · view(from, to, fov) a free camera in the car's frame, view(null) the game's own ·
 * frame(dt) one frame of the game · run(s, fps, draw) · steer(seconds, options) follow the blue line · bench(n).
 */
const q = new URLSearchParams(location.search), canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
renderer.setPixelRatio(Number(q.get("ratio") ?? 1));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping;
const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.4, 400000), all = ["light", "terrain", "city", "landmarks", "airport", "square", "street", "water", "nature", "clouds"], only = (q.get("only") ?? "light,terrain,airport").split(",");
const quality = q.get("q") === "low" ? "low" : "high", world = new EarthWorld(renderer, camera, quality, new Set(all.filter((n) => !only.includes(n))));
const composer = createPostFX(renderer, world.scene, camera, new Mesh(new SphereGeometry(1), new MeshBasicMaterial()));
composer.setGrade("earth");
composer.setQuality({ msaa: Number(q.get("msaa") ?? 4) });
const input = new Input(canvas), notes: string[] = [], focus = new Vector3(), a = new Vector3(), b = new Vector3(), b4 = new Quaternion(), ahead: NearCar[] = [], hudRoot = document.getElementById("hud")!;
const car = createCar({ renderer, ground: world.ground, solids: world.solids, quality, plan: () => world.city.plan, street: only.includes("street") ? world.street : null, airport: only.includes("airport") ? world.airport : null, hudRoot, toast: (t, s) => notes.push(`${t}: ${s ?? ""}`) });

// A ship that is only a hatch and a ramp, on its pad.
const ship = new Group(), belly = {
  feet: [new Vector3(6, -9, 6), new Vector3(-6, -9, 6), new Vector3(0, -9, -14)], gear: 1, gearTarget: 1, ramp: 0, rampTarget: 0,
  rampFoot: (o: Vector3) => o.set(0, -9, 9), hatch: (o: Vector3) => o.set(0, -6.5, 3),
  rampHeight: (x: number, z: number) => (belly.ramp > 0.98 && Math.abs(x) < 1.4 && z > 2 && z < 9 ? -6.5 - ((z - 3) / 6) * 2.5 : null),
} as unknown as BellyHardware;
const person = createPerson(), quiet = () => {};
const walk = new EarthWalk(world.scene, world.ground, world.solids, ship, belly, person, {
  seat: () => notes.push("seat"), toast: (t, s) => notes.push(`${t}: ${s ?? ""}`), sound: { footstep: quiet, landThud: quiet, breath: quiet, quindar: quiet, flagThud: quiet, rampMotor: quiet },
});

let bare = false, time = 10, free: { from: number[]; to: number[]; fov: number } | null = null;
/** As the game does it: who walks or drives, then the camera, then the world round it, then the picture. */
function frame(dt: number, draw = true) {
  time += dt;
  belly.ramp += Math.sign(belly.rampTarget - belly.ramp) * Math.min(dt, Math.abs(belly.rampTarget - belly.ramp));
  if (walk.active) walk.update(dt, input, time, camera);
  else car.update(dt, null, time);
  if (free) {
    camera.position.copy(car.object.localToWorld(a.fromArray(free.from)));
    camera.fov = free.fov;
    camera.near = 0.07;
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    camera.lookAt(car.object.localToWorld(b.fromArray(free.to)));
  } else if (walk.driving) car.cameraPose(camera, dt);
  else if (walk.onFoot) {
    walk.cameraPose(camera);
    camera.fov = 50;
    camera.near = 0.3;
    camera.updateProjectionMatrix();
  }
  input.endFrame(dt);
  focus.copy(free || !walk.active ? camera.position : walk.position);
  const f: EarthFrame = { time, dt, camera, focus, velocity: walk.velocity, agl: 1, width: canvas.width, height: canvas.height };
  camera.updateMatrixWorld();
  if (!draw) {
    // Nobody looks, but the traffic still drives.
    earthUniforms.eTime.value = time;
    if (only.includes("street")) world.street.update(f);
    return;
  }
  if (!bare) car.beforeRender(camera, dt, walk.onFoot);
  world.light.shadowCaster = q.has("full") ? car.object : car.caster;
  world.light.walker = walk.onFoot ? walk.position : null;
  world.update(f);
  composer.render(dt);
}
function run(seconds: number, fps = 60, draw = false) {
  for (let i = 0; i < seconds * fps; i++) frame(1 / fps, draw);
}
function at(x: number, z: number, yaw: number, y = world.terrain.heightAt(x, z) + 1) {
  car.placeAt(x, z, y, -Math.sin(yaw), -Math.cos(yaw));
  car.update(1 / 60, null, time);
}
const view = (from: number[] | null, to: number[] = [0, 0.6, 0], fov = 35) => void (free = from && { from, to, fov });
/** Put him at the wheel without the walk. */
function board() {
  walk.state = "walking";
  walk.astro.position.copy(car.position).add(a.set(0, 1e7, 0));
  walk.position.copy(car.position);
  world.scene.add(person.root);
  (walk as unknown as { enter(c: null): void }).enter(null);
  run(1.6);
}
/** A patient driver: along the route, at a speed the next bend allows. `max` km/h; stops within 60 m of the end or at `until` metres to go. */
function steer(seconds: number, { max = 130, fps = 60, draw = false, until = 60, grip = 5.5, around = true } = {}) {
  const log = { t: 0, left: 0, knocks: [] as string[], struck: 0, hardest: 0, stops: [] as string[], stood: 0,  streets: [] as string[], top: 0, stuck: 0, passed: 0, where: [0, 0, 0], recovered: 0 }, was = { knocks: car.tele.knocks, struck: car.tele.struck }, body = car.body, route = car.route;
  let still = 0, cool = 0, back = 0, waited = 0, pass = 0, touched = -9, rolling = false;
  for (let i = 0; i < seconds * fps; i++) {
    const p = car.position, v = Math.abs(car.tele.speed), h = car.object.quaternion, look = 6 + v * 0.45;
    let queue = 1e9;
    // The point `look` metres down the line, held to the right-hand lane.
    // Measured along the road, not from the car: aiming from beside the line swings ever wider.
    let left = look, x = route[2] ?? p.x, z = route[3] ?? p.z, tx = x, tz = z, dx = 0, dz = 0, sharp = 1e9, run = 0, px = 0, pz = 0;
    for (let k = 4; k + 1 < route.length; k += 2) {
      const l = Math.hypot(route[k] - x, route[k + 1] - z);
      if (l < 0.5) continue;
      const ux = (route[k] - x) / l, uz = (route[k + 1] - z) / l;
      if (left > 0) (tx = x + ux * Math.min(left, l)), (tz = z + uz * Math.min(left, l)), (dx = ux), (dz = uz), (left -= l);
      if (k > 4) {
        // Speed for a corner of this many degrees, and the room to brake down to it.
        const turn = Math.abs(Math.atan2(px * uz - pz * ux, px * ux + pz * uz)), slow = turn < 0.05 ? 90 : Math.sqrt((grip * 11) / Math.tan(Math.min(turn, 2.8) / 2 + 0.02));
        sharp = Math.min(sharp, Math.sqrt(slow * slow + 2 * 5 * Math.max(0, run - 6)));
      }
      (px = ux), (pz = uz), (run += l), (x = route[k]), (z = route[k + 1]);
      if (run > 320) break;
    }
    const high = car.tele.street === "Queens Expressway" || (body.onDeck && Math.hypot(p.x - FIELD.center.x, p.z - FIELD.center.z) > 1200), side = high ? 5.35 + (pass > 0 ? 3.4 : 0) : Math.hypot(p.x - CAR_BAY.x, p.z - CAR_BAY.z) < 60 ? 0 : car.tele.street === "Gate Road" ? 3.5 : 2.2 + (pass > 0 ? 3.4 : 0); // the middle of the hangar's door
    // Whoever is ahead in this lane: stay a few metres and a second behind.
    if (only.includes("street")) for (let n = world.street.near(p.x, p.z, 60, ahead) - 1; n >= 0; n--) {
      const m = ahead[n];
      a.set(m.x - p.x, 0, m.z - p.z).applyQuaternion(b4.copy(h).invert());
      if (Math.abs(m.y - p.y) < 3 && a.z < 0 && Math.abs(a.x) < 2.3 - a.z * 0.03) queue = Math.min(queue, Math.max(0, (-a.z - m.hx - 5) * 0.45));
    }
    a.set(tx - dz * side - p.x, 0, tz + dx * side - p.z).applyQuaternion(b4.copy(h).invert());
    // Six seconds behind something that doesn't move: round it, a lane to the right.
    waited = v < 0.5 ? waited + 1 / fps : 0;
    pass -= 1 / fps;
    if (around && waited > 6 && pass < -6) (pass = 6), log.passed++;
    if (pass > 0) queue = Math.max(queue, 4);
    const want = Math.min(queue, Math.max(3.5, Math.min(max / 3.6, sharp))), ang = Math.atan2(a.x, -a.z), c = { s: Math.max(-1, Math.min(1, ang * 6)) };
    const held = (code: string, on: boolean) => (on ? input.press(code) : input.release(code));
    // Keys are on or off: a thumb that taps.
    const beat = (i % 6) / 6;
    // Nose against something: back off for two seconds with the wheel the other way, as anybody would.
    if (still > 2.5 && back < -3) (back = 2), log.stuck++;
    back -= 1 / fps;
    if (back > 0) c.s = -c.s;
    held("KeyD", c.s > 0.06 && c.s > beat);
    held("KeyA", c.s < -0.06 && -c.s > beat);
    held("KeyW", back <= 0 && car.tele.speed < want - 0.4);
    held("KeyS", back > 0 || car.tele.speed > want + 1.2);
    const seen = car.tele.knocks, spot = () => `${log.t.toFixed(0)}s ${car.tele.street} ${p.x.toFixed(0)},${p.z.toFixed(0)}`;
    frame(1 / fps, draw);
    log.t += 1 / fps;
    // One collision is many touches: a new one needs two seconds of peace first.
    if (car.tele.knocks > seen) {
      if (log.t - touched > 2) log.knocks.push(`${spot()} at ${(v * 3.6).toFixed(0)} km/h`);
      touched = log.t;
    }
    // A stop is under 2 km/h after having done 10; it ends when the car does 10 again.
    if (v > 2.8) rolling = true;
    else if (rolling && v < 0.55) (rolling = false), log.stops.push(`${spot()}${queue < 1e8 ? " behind a vehicle" : ""}`);
    if (v < 0.55) log.stood += 1 / fps;
    log.top = Math.max(log.top, car.tele.kmh);
    if (car.tele.street !== log.streets[log.streets.length - 1]) log.streets.push(car.tele.street);
    if (v < 0.5 && queue > 3) still += 1 / fps;
    else still = 0;
    cool -= 1 / fps;
    if ((still > 12 || waited > 40) && cool < 0) (log.recovered += 1), (cool = 15), (waited = 0), car.recover(), console.log("recovered at", p.x.toFixed(0), p.y.toFixed(1), p.z.toFixed(0), car.tele.street);
    log.left = car.tele.toGo;
    if (car.tele.toGo >= 0 && car.tele.toGo < until) break;
  }
  input.release("KeyW", "KeyA", "KeyS", "KeyD");
  log.where = [car.position.x, car.position.y, car.position.z].map((n) => +n.toFixed(1));
  log.t = +log.t.toFixed(1);
  log.stood = +log.stood.toFixed(1);
  log.struck = car.tele.struck - was.struck;
  log.hardest = +car.tele.hardest.toFixed(1);
  log.top = Math.round(log.top);
  return log;
}
/** n frames with and without the car, or anything else that can be switched, GPU included: medians (ms). */
function bench(pairs = 120, part: Object3D | ((on: boolean) => void) = car.object) {
  // On and off by turns, frame by frame, the order swapped every pair: whatever else the machine does falls on both alike.
  const gl = renderer.getContext(), px = new Uint8Array(4), empty = () => {}, out: Record<string, number> = {};
  // The car makes itself visible every frame: hide what it is made of, and skip its own passes.
  const show = (o: Object3D | ((on: boolean) => void), on: boolean) => (typeof o === "function" ? o(on) : o === car.object ? ((bare = !on), o.children.forEach((c) => (c.visible = on))) : (o.visible = on));
  const one = (o: Object3D | ((on: boolean) => void), on: boolean) => {
    show(o, on);
    const t0 = performance.now();
    frame(1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    show(o, true);
    return performance.now() - t0;
  };
  for (let i = 0; i < 10; i++) one(part, i % 2 === 0);
  for (const [name, o] of [["cost", part], ["control", empty]] as const) {
    const d: number[] = [];
    for (let i = 0; i < pairs; i++) {
      const first = one(o, i % 2 === 0), second = one(o, i % 2 !== 0);
      d.push(i % 2 === 0 ? first - second : second - first);
    }
    d.sort((x, y) => x - y);
    out[name] = +d[pairs >> 1].toFixed(2);
    // Where the median itself may lie, 19 times in 20.
    out[`${name} from`] = +d[Math.max(0, Math.floor(pairs / 2 - 0.98 * Math.sqrt(pairs)))].toFixed(2);
    out[`${name} to`] = +d[Math.min(pairs - 1, Math.ceil(pairs / 2 + 0.98 * Math.sqrt(pairs)))].toFixed(2);
  }
  return { ...out, px: [canvas.width, canvas.height] };
}
const lab = { car, walk, input, world, camera, renderer, notes, at, view, frame, run, board, steer, bench, ready: false, built: 0, clean: (on: boolean) => (hudRoot.style.display = on ? "none" : "") };
Object.assign(window, { __car: lab });
world.build(true).then(async () => {
  composer.setWorld(world.scene, world.passes);
  const t0 = performance.now();
  let last = t0;
  const slices: number[] = [];
  await car.init(async () => (slices.push(Math.round(performance.now() - last)), await new Promise<void>((r) => setTimeout(r, 0)), void (last = performance.now())));
  Object.assign(lab, { built: { total: Math.round(performance.now() - t0), slices } });
  await person.ready;
  world.scene.add(car.object);
  walk.car = car;
  world.ground.at(FIELD.pad.x, FIELD.pad.z, 100, { y: 0, kind: "ground", normal: a });
  ship.position.set(FIELD.pad.x, world.terrain.heightAt(FIELD.pad.x, FIELD.pad.z) + 9, FIELD.pad.z);
  ship.updateMatrixWorld(true);
  view([-4.4, 1.3, -6.2]);
  for (let i = 0; i < 4; i++) frame(1 / 60);
  lab.ready = true;
  if (!q.has("play")) return;
  view(null);
  walk.exit();
  canvas.addEventListener("click", () => input.requestLock());
  let was = performance.now();
  const loop = (now: number) => (requestAnimationFrame(loop), frame(Math.min(0.1, (now - was) / 1000)), void (was = now));
  requestAnimationFrame(loop);
});
