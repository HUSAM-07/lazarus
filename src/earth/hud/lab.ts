import { Euler, Mesh, MeshBasicMaterial, NoToneMapping, PerspectiveCamera, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import "../../ui/styles.css";
import { createPostFX } from "../../fx/post";
import { FX_LAYER } from "../../render/layers";
import { createShipModel } from "../../ship/shipModel";
import type { AirTelemetry } from "../flight/types";
import { createEntryFx } from "../fx";
import { FIELD } from "../layout";
import type { EarthFrame } from "../types";
import { EarthWorld } from "../world";
import { createAirHud } from ".";

/**
 * Dev page (/src/earth/hud/lab.html, not in the build): the air HUD and the
 * entry effects over the real world, flown by scripted telemetry.
 *   ?only=light,terrain  modules to build · ?state=cruise · ?ratio=1 · ?view=x,y,z (camera offset, ship frame) · ?hud=0
 * window.__hud = { set(state), step(seconds), bench(n), hudCost(n), ready }
 */
const q = new URLSearchParams(location.search);
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false });
renderer.setPixelRatio(Number(q.get("ratio") ?? 1));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping;
const camera = new PerspectiveCamera(62, innerWidth / innerHeight, 1, 400000);
camera.layers.enable(FX_LAYER);
const only = (q.get("only") ?? "light,terrain,water").split(",");
const world = new EarthWorld(renderer, camera, "high", new Set(["light", "terrain", "city", "landmarks", "airport", "traffic", "water", "nature", "clouds"].filter((n) => !only.includes(n))));
const composer = createPostFX(renderer, world.scene, camera, new Mesh(new SphereGeometry(1), new MeshBasicMaterial()));
composer.setGrade("earth");
const ship = createShipModel();
world.scene.add(ship.root);
const fx = createEntryFx(ship.root, { renderer, feet: ship.belly!.feet });
ship.root.add(fx.object);
const hud = createAirHud(document.getElementById("hud")!);
hud.show(q.get("hud") !== "0");

const base: AirTelemetry = {
  airspeed: 180, mach: 0.53, asl: 900, agl: 880, vs: 0, aoa: 3.2, slip: 0, g: 1, q: 18000, density: 1.1, heat: 0, skin: 300, stall: 0, hover: 0,
  pitch: 3, bank: 0, heading: 10, flightPath: 0, throttle: 0.55, thrust: 0.4, airbrake: 0, gear: 0, landed: false, afloat: false, surface: "ground", assist: "Flight",
  aim: { yaw: 0.17, pitch: 0 }, set: 180, dodge: 0, touch: null,
};
interface State {
  at: [number, number, number];
  t: Partial<AirTelemetry>;
  autopilot?: string;
  whiteout?: number;
  view?: [number, number, number];
  deploy?: number;
  /** Called half a second before the picture. */
  hit?: () => void;
}
const STATES: Record<string, State> = {
  interface: { at: [-8000, 30000, 75000], t: { airspeed: 1700, mach: 5.6, vs: -130, pitch: 8, aoa: 12, heading: 5, heat: 0.25, skin: 700, throttle: 0, g: 0.4, q: 26000, assist: "Entry" } },
  blackout: { at: [-7600, 27000, 62000], t: { airspeed: 1560, mach: 5.2, vs: -190, pitch: 9, aoa: 16, heading: 4, bank: -14, heat: 1, skin: 1560, throttle: 0, g: 1.4, q: 34000, assist: "Entry" } },
  plasma: { at: [-7600, 27000, 62000], t: { airspeed: 1560, mach: 5.2, vs: -190, pitch: 24, aoa: 32, heading: 4, heat: 1, skin: 1560, throttle: 0, g: 1.4, q: 34000, assist: "Entry" } },
  cooling: { at: [-7000, 17000, 40000], t: { airspeed: 760, mach: 2.5, vs: -160, pitch: -4, aoa: 8, heading: 4, heat: 0.12, skin: 1420, throttle: 0, g: 1.1, assist: "Flight" } },
  arrival: { at: [-3400, 1200, 9500], t: { airspeed: 240, mach: 0.71, vs: -22, pitch: -2, aoa: 3, heading: 8, throttle: 0.35 } },
  cruise: { at: [-3500, 1100, 5200], t: { heading: 28 } },
  turn: { at: [-2300, 700, 4600], t: { bank: 58, g: 4.6, aoa: 10.5, pitch: 6, heading: 340, airspeed: 205, mach: 0.6, vs: 9, throttle: 0.9, thrust: 0.9 } },
  mach1: { at: [-3000, 600, 7000], t: { airspeed: 335, mach: 0.985, pitch: 1.5, aoa: 1.5, heading: 15, throttle: 1, thrust: 1, q: 68000 } },
  contrail: { at: [-3000, 10500, 26000], t: { airspeed: 250, mach: 0.84, pitch: 3, heading: 8, throttle: 0.8 } },
  stall: { at: [-2300, 420, 4300], t: { airspeed: 51, mach: 0.15, pitch: 17, aoa: 21, vs: -11, stall: 0.8, heading: 350, throttle: 0.2, g: 0.8 } },
  approach: { at: [4700, 132, 2820], t: { airspeed: 74, mach: 0.22, pitch: 5, aoa: 7.5, vs: -3.6, heading: 90, gear: 1, airbrake: 0.4, throttle: 0.3, assist: "Approach" }, autopilot: "approach" },
  hover: { at: [FIELD.pad.x + 6, 14 + 31, FIELD.pad.z + 9], t: { airspeed: 2.4, mach: 0.01, pitch: 1, aoa: 0, vs: -1.4, slip: 0, hover: 1, thrust: 0.6, gear: 1, heading: 62, throttle: 0.6, assist: "Hover", surface: "paved" } },
  field: { at: [6300, 40, 2720], t: { airspeed: 3, mach: 0.01, pitch: 1, aoa: 0, vs: -1, hover: 1, thrust: 0.6, gear: 1, heading: 120, throttle: 0.6, assist: "Hover", surface: "ground" } },
  white5: { at: [-7600, 27000, 62000], whiteout: 0.5, t: { airspeed: 1560, mach: 5.2, vs: -190, pitch: 9, aoa: 16, heading: 4, heat: 1, skin: 1560, throttle: 0, q: 34000, assist: "Entry" } },
  white10: { at: [-7600, 27000, 62000], whiteout: 1, t: { airspeed: 1560, mach: 5.2, vs: -190, pitch: 9, aoa: 16, heading: 4, heat: 1, skin: 1560, throttle: 0, q: 34000, assist: "Entry" } },
  touch: { at: [6300, 40, 2720], hit: () => fx.touchdown("paved", 2.5, vel), t: { airspeed: 62, mach: 0.18, vs: 0, pitch: 3, aoa: 4, heading: 90, gear: 1, landed: true, surface: "paved", throttle: 0 } },
  splash: { at: [-2600, 6, 4700], hit: () => fx.splash(4, vel), t: { airspeed: 25, mach: 0.07, vs: 0, pitch: 3, heading: 20, afloat: true, surface: "water", throttle: 0 } },
  sea: { at: [-2600, 26, 4700], t: { airspeed: 5, mach: 0.01, pitch: 1, aoa: 0, vs: -2.2, hover: 1, thrust: 0.6, gear: 1, heading: 20, throttle: 0.6, assist: "Hover", surface: "water" } },
};

const vel = new Vector3(), pos = new Vector3(), look = new Vector3(), up = new Vector3(), off = new Vector3(0, 24, 106), e = new Euler(0, 0, 0, "YXZ");
const extra = { x: 0, z: 0, heading: 0, toField: 0, hull: 100, autopilot: "off", camera, velocity: vel };
const t: AirTelemetry = { ...base };
let state = STATES.cruise, time = 10, ground = 0;
const RAD = Math.PI / 180;
function set(name: string) {
  state = STATES[name];
  Object.assign(t, base, state.t);
  pos.set(...state.at);
  ground = Math.max(0, world.terrain.heightAt(pos.x, pos.z));
  if (state.t.surface === "ground") pos.y = ground + 32;
  if (state === STATES.touch) pos.y = ground + 10.1;
  fx.reset();
  hud.show(false); // ends any title still running
  hud.show(q.get("hud") !== "0");
  if (name === "arrival") hud.title("arrival");
  fx.whiteout = state.whiteout ?? 0;
  ship.belly!.gear = ship.belly!.gearTarget = t.gear;
  ship.guns.setDeploy(q.has("deploy") ? Number(q.get("deploy")) : 0);
  const v = q.get("view")?.split(",").map(Number) ?? state.view ?? [0, 24, 106];
  off.set(v[0], v[1], v[2]);
}
function place(dt: number) {
  const path = Math.asin(Math.max(-1, Math.min(1, t.vs / Math.max(t.airspeed, 0.1)))), h = t.heading * RAD;
  t.flightPath = path / RAD;
  vel.set(Math.sin(h) * Math.cos(path), Math.sin(path), -Math.cos(h) * Math.cos(path)).multiplyScalar(t.airspeed);
  if (state === STATES.hover || state === STATES.sea || state === STATES.field) vel.set(1.3, t.vs, -1.1);
  pos.addScaledVector(vel, dt);
  t.asl = pos.y;
  t.agl = pos.y - (state === STATES.hover ? 14 : ground) - (t.gear > 0.5 ? 10.08 : 4);
  ship.root.position.copy(pos);
  ship.root.quaternion.setFromEuler(e.set(t.pitch * RAD, -h, -t.bank * RAD));
  ship.update(time, dt, t.throttle, false, { pitch: 0, yaw: 0, roll: 0, lift: 0, strafe: 0 });
  camera.fov = 62 + Math.min(1, t.airspeed / 900) * 18;
  camera.updateProjectionMatrix();
  camera.position.copy(off).applyQuaternion(ship.root.quaternion).add(pos);
  look.set(0, 25, -170);
  if (q.has("view")) look.set(0, 0, 0);
  up.set(0, 1, 0).applyQuaternion(ship.root.quaternion);
  camera.up.copy(up);
  camera.lookAt(look.applyQuaternion(ship.root.quaternion).add(pos));
  camera.updateMatrixWorld();
}
function frame(dt: number, render = true) {
  time += dt;
  place(dt);
  const f: EarthFrame = { time, dt, camera, focus: pos, velocity: vel, agl: t.agl, width: canvas.width, height: canvas.height };
  fx.update(t, vel, camera, dt, time);
  if (render) {
    world.update(f);
    composer.render(dt);
  }
  extra.x = pos.x;
  extra.z = pos.z;
  extra.heading = t.heading;
  extra.toField = Math.hypot(pos.x - FIELD.pad.x, pos.z - FIELD.pad.z);
  extra.autopilot = state.autopilot ?? "off";
  hud.update(t, extra, dt);
}
/** Fly for a while (drawing only the end), then the picture is ready. */
function step(seconds: number) {
  for (let i = 0, n = Math.round(seconds * 60); i < n; i++) {
    if (i === n - 30) state.hit?.();
    frame(1 / 60, i > n - 6);
  }
}
function bench(n = 60) {
  const gl = renderer.getContext(), px = new Uint8Array(4), all: number[] = [];
  for (let i = 0; i < n + 10; i++) {
    const t0 = performance.now();
    frame(1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    if (i >= 10) all.push(performance.now() - t0);
  }
  return +all.sort((a, b) => a - b)[n >> 1].toFixed(2);
}
/** Script + style + layout per HUD update (ms): mean over n frames with everything moving. */
function hudCost(n = 400) {
  const el = document.querySelector(".air-hud") as HTMLElement;
  let sum = 0, worst = 0;
  for (let i = 0; i < n; i++) {
    place(1 / 60);
    t.heading = (t.heading + 0.2) % 360;
    extra.heading = t.heading;
    extra.x = pos.x;
    const t0 = performance.now();
    hud.update(t, extra, 1 / 60);
    void el.offsetWidth; // forces what the browser would do before paint
    const d = performance.now() - t0;
    sum += d;
    worst = Math.max(worst, d);
  }
  return { mean: +(sum / n).toFixed(3), worst: +worst.toFixed(2) };
}
const lab = { set, step, frame, bench, hudCost, fx, hud, t, world, renderer, ready: false };
Object.assign(window, { __hud: lab });
void world.build(true).then(async () => {
  if (world.light.env) ship.setEnvMap(world.light.env, 1);
  composer.setWorld(world.scene, [...world.passes, fx.pass]);
  fx.pass.active = true;
  await fx.warm(renderer, camera, world.scene);
  await document.fonts.ready;
  set(q.get("state") ?? "cruise");
  step(0.5);
  lab.ready = true;
  const live = () => {
    if (q.has("live")) frame(1 / 60);
    requestAnimationFrame(live);
  };
  live();
});
