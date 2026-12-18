import "./ui/styles.css";
import {
  AmbientLight,
  DirectionalLight,
  NoToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { SHIP, WORLD } from "./config";
import { Input } from "./engine/input";
import { MoonShape, createMoon } from "./world/moon";
import { DebrisField } from "./world/debris";
import { createEarth } from "./world/earth";
import { createSky } from "./world/sky";
import { createShipModel } from "./ship/shipModel";
import { FlightModel } from "./ship/flight";
import { ChaseCamera } from "./ship/chaseCamera";
import { ShipTilt } from "./ship/tilt";
import { CONVERGENCE, Weapons } from "./ship/weapons";
import { ImpactFX } from "./fx/impacts";
import { createSpaceDust } from "./fx/spaceDust";
import { createPostFX } from "./fx/post";
import { EngineAudio } from "./audio/engineAudio";
import { Hud } from "./ui/hud";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hud = new Hud();

// Let the "Shattering the moon…" text paint before the heavy generation runs.
requestAnimationFrame(() => setTimeout(boot, 30));

function boot() {
  // --- Renderer
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false, // MSAA is done by the post-processing composer instead
    powerPreference: "high-performance",
    stencil: false,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping; // tone mapping happens in post

  const scene = new Scene();
  const camera = new PerspectiveCamera(62, innerWidth / innerHeight, 1, WORLD.cameraFar);

  // --- Lighting: one hard sun + a faint blue fill (earthshine)
  const sunLight = new DirectionalLight(0xfff0dd, 3.4);
  sunLight.position.copy(WORLD.sunDirection).multiplyScalar(1000);
  scene.add(sunLight, sunLight.target);
  scene.add(new AmbientLight(0x2a3d66, 0.32));

  // --- World
  const sky = createSky();
  // Bake the sky into a blurred cube map so the ship's metal reflects space.
  const pmrem = new PMREMGenerator(renderer);
  const envScene = new Scene();
  envScene.add(sky.group);
  const env = pmrem.fromScene(envScene, 0.02, 1, WORLD.cameraFar);
  scene.add(sky.group);

  const moonShape = new MoonShape();
  const moon = createMoon(moonShape);
  scene.add(moon.mesh);

  const debris = new DebrisField();
  scene.add(debris.group);

  const earth = createEarth();
  scene.add(earth.group);

  const dust = createSpaceDust();
  scene.add(dust.object);

  // --- Player
  const ship = createShipModel();
  ship.setEnvMap(env.texture);
  scene.add(ship.root);
  const flight = new FlightModel();
  const chase = new ChaseCamera(camera);
  camera.position.copy(flight.position).add(new Vector3(0, 40, 160));

  const input = new Input(canvas);
  const audio = new EngineAudio();
  const tilt = new ShipTilt();
  const impacts = new ImpactFX(scene);
  let kills = 0;
  const weapons = new Weapons(scene, ship.guns, debris, moonShape, impacts, {
    onFire: () => audio.laser(),
    onHit: (destroyed) => {
      hud.hit(destroyed);
      if (destroyed) {
        kills++;
        audio.explosion();
        chase.addShake(0.25);
      }
    },
  });
  const composer = createPostFX(renderer, scene, camera, sky.sun);

  let state: "title" | "flying" = "title";
  /** Dev-only: drive the ship without pointer lock (for automated screenshots). */
  let demo: ((t: number) => void) | null = null;
  hud.onLaunch(() => {
    state = "flying";
    audio.start();
    input.requestLock();
    hud.showFlight();
  });
  canvas.addEventListener("click", () => {
    if (state === "flying" && !input.locked) input.requestLock();
  });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
  });

  if (import.meta.env.DEV) {
    Object.assign(window, { __saad: { flight, camera, scene, moonShape, renderer, composer, weapons, debris } });
    // Dev-only screenshot helpers: ?autostart&pos=x,y,z&view=1&guns
    const params = new URLSearchParams(location.search);
    const pos = params.get("pos");
    if (pos) {
      const [x, y, z] = pos.split(",").map(Number);
      flight.position.set(x, y, z);
      flight.quaternion.setFromUnitVectors(new Vector3(0, 0, -1), flight.position.clone().negate().normalize());
      camera.position.copy(flight.position).add(new Vector3(0, 30, 120));
    }
    for (let i = 0; i < Number(params.get("view") ?? 0); i++) chase.cycleView();
    if (params.has("guns")) {
      weapons.deployed = true;
      weapons.deployT = 1;
    }
    if (params.has("demo")) {
      // ?demo = bank right while strafing and firing; ?demo=fire = fire straight ahead.
      const straight = params.get("demo") === "fire";
      demo = () => {
        input.fireHeld = true;
        if (straight) return;
        input.stick.x = 0.55;
        input.stick.y = -0.1;
        input.press("KeyD", "KeyW");
      };
    }
    if (params.has("autostart")) {
      state = "flying";
      hud.showFlight();
    }
  }

  // --- Game loop
  const tmp = new Vector3();
  const worldCenter = new Vector3();
  const aimPoint = new Vector3();
  const aimScreen = { x: 0, y: 0 };
  let last = performance.now();
  let time = 0;

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); // clamp: no huge jumps after a tab switch
    last = now;
    time += dt;

    debris.update(dt, time);
    debris.group.updateMatrixWorld(true);

    demo?.(time);
    const active = state === "flying" && (input.locked || demo !== null);
    if (state === "flying") {
      if (input.justPressed("KeyV")) chase.cycleView();
      if (input.justPressed("KeyM")) audio.toggleMute();
      if (input.justPressed("KeyG")) weapons.toggle();
    }

    let altitude = 0;
    let nearest = Infinity;
    if (active) {
      flight.update(dt, input);

      // Collide with the moon's real surface (same height function as the mesh).
      const d = flight.position.length();
      tmp.copy(flight.position).divideScalar(d);
      const surface = moonShape.surfaceRadius(tmp);
      altitude = d - surface;
      if (d < surface + SHIP.radius) {
        worldCenter.set(0, 0, 0);
        // Treat the local ground as a sphere of radius `surface` for the bounce.
        const impact = flight.resolveSphere(worldCenter, surface);
        if (impact > 5) {
          chase.addShake(impact / 60);
          audio.impact(impact);
        }
      }
      nearest = altitude - SHIP.radius;

      // Debris: test in the debris group's local space (it only rotates).
      const local = debris.group.worldToLocal(tmp.copy(flight.position));
      for (const c of debris.colliders) {
        if (!c.alive) continue;
        const gap = local.distanceTo(c.local) - c.radius - SHIP.radius;
        if (gap < nearest) nearest = gap;
        if (gap < 0) {
          debris.group.localToWorld(worldCenter.copy(c.local));
          const impact = flight.resolveSphere(worldCenter, c.radius);
          if (impact > 5) {
            chase.addShake(impact / 60);
            audio.impact(impact);
          }
        }
      }
      flight.resolveSphere(earth.center, earth.radius * 1.01);
    } else {
      altitude = flight.position.length() - moonShape.surfaceRadius(tmp.copy(flight.position).normalize());
    }

    // Ship visuals: physics pose × spring-driven tilt (purely cosmetic).
    ship.root.position.copy(flight.position);
    tilt.update(active ? dt : 0, flight, ship.root.quaternion);
    ship.update(time, dt, state === "title" ? 0.25 : flight.throttle, flight.boosting, {
      pitch: flight.angular.x / SHIP.pitchRate,
      yaw: flight.angular.y / SHIP.yawRate,
      roll: flight.angular.z / SHIP.rollRate,
      lift: flight.liftInput,
      strafe: flight.strafeInput,
    });

    // Weapons run after the ship pose is set, so muzzles are in the right place.
    weapons.update(active ? dt : 0, active && (input.fireHeld || input.down("KeyX")), flight);
    impacts.update(active ? dt : 0);

    if (state === "title") chase.updateAttract(dt, flight);
    else chase.update(dt, flight);

    sky.update(camera, time);
    earth.update(time, dt);
    moon.material.userData.uniforms.uTime.value = time;
    dust.update(camera, flight.velocity);
    audio.update(flight.throttle, flight.boosting);

    if (state === "flying") {
      // Project the guns' convergence point to the screen for the reticle.
      aimPoint.copy(flight.position).addScaledVector(flight.forward(tmp), CONVERGENCE).project(camera);
      const aimVisible = aimPoint.z < 1;
      aimScreen.x = (aimPoint.x * 0.5 + 0.5) * innerWidth;
      aimScreen.y = (-aimPoint.y * 0.5 + 0.5) * innerHeight;
      hud.update({
        speed: flight.speed,
        throttle: flight.throttle,
        boosting: flight.boosting,
        altitude,
        earthKm: (flight.position.distanceTo(earth.center) - earth.radius) / 1000,
        warning: nearest < 140 && flight.speed > 40,
        paused: !input.locked,
        stick: input.stick,
        aim: aimVisible ? aimScreen : null,
        weapons: weapons.overheated
          ? "overheat"
          : weapons.deployT > 0.97
            ? "armed"
            : weapons.deployed
              ? "deploying"
              : "stowed",
        heat: weapons.heat,
        kills,
      });
    }

    composer.render(dt);
    input.endFrame(dt);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame((t) => {
    last = t;
    if (state === "title") hud.showTitle();
    else hud.hideLoading();
    frame(t);
  });
}
