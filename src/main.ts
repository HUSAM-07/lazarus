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
import { createShipModel, type ShipModel } from "./ship/shipModel";
import { FlightModel } from "./ship/flight";
import { RcsFlight } from "./ship/rcsFlight";
import { createRangerModel } from "./ship/rangerModel";
import type { Craft } from "./ship/craft";
import type { Input as InputT } from "./engine/input";
import type { createAutopilot } from "./dev/autopilot";
import { ChaseCamera } from "./ship/chaseCamera";
import { ShipTilt } from "./ship/tilt";
import { CONVERGENCE, Weapons } from "./ship/weapons";
import { ImpactFX } from "./fx/impacts";
import { createSpaceDust } from "./fx/spaceDust";
import { createPostFX } from "./fx/post";
import { EngineAudio } from "./audio/engineAudio";
import { Hud, type HudState, type ScreenPoint } from "./ui/hud";
import { Menus } from "./ui/menus";
import { LiveReflections } from "./render/reflections";
import { rtUniforms, setOccluders } from "./render/raytrace";
import { MissionRunner } from "./game/missionRunner";
import { MISSIONS, missionById, starsFor, type MissionEnv } from "./game/missions";
import { save, type Settings } from "./game/save";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hud = new Hud();

// Let the loading text paint before the heavy procedural generation runs.
requestAnimationFrame(() => setTimeout(boot, 30));

/**
 * Game modes. Menus (title, mission select, briefing, settings) all happen in
 * "menu" mode with the ship idling on screen behind them.
 */
type Mode = "menu" | "flying" | "paused" | "results";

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

  // --- Lighting: one hard sun (shadowed by ray tracing, see render/raytrace) + earthshine
  const sunLight = new DirectionalLight(0xfff0dd, 3.4);
  sunLight.position.copy(WORLD.sunDirection).multiplyScalar(1000);
  scene.add(sunLight, sunLight.target);
  scene.add(new AmbientLight(0x2a3d66, 0.32));

  // --- World
  const sky = createSky();
  // Static fallback environment (low graphics): the sky baked into a blurred cube.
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
  scene.add(ship.root);
  const flight = new FlightModel();
  const tilt = new ShipTilt();
  const chase = new ChaseCamera(camera);
  camera.position.copy(flight.position).add(new Vector3(0, 60, 140));

  // The Ranger: docking/landing craft. Its own Newtonian RCS physics and model.
  const ranger = new RcsFlight();
  const rangerModel = createRangerModel();
  rangerModel.root.visible = false;
  scene.add(rangerModel.root);
  /** Whatever the player is flying right now. */
  let craft: Craft = flight;
  let model: ShipModel = ship;
  let vehicle: "lazarus" | "ranger" = "lazarus";

  const input = new Input(canvas);
  const audio = new EngineAudio();
  const composer = createPostFX(renderer, scene, camera, sky.sun);
  const reflections = new LiveReflections(renderer, scene, [...ship.hideFromReflections, dust.object]);

  function setVehicle(v: "lazarus" | "ranger") {
    vehicle = v;
    craft = v === "ranger" ? ranger : flight;
    model = v === "ranger" ? rangerModel : ship;
    ship.root.visible = v === "lazarus";
    rangerModel.root.visible = v === "ranger";
    chase.setRig(v);
    reflections.setHidden([...model.hideFromReflections, dust.object]);
  }

  // --- Combat
  const impacts = new ImpactFX(scene);
  let kills = 0;
  const weapons = new Weapons(scene, ship.guns, debris, moonShape, impacts, {
    onFire: () => audio.laser(),
    onHit: (destroyed, target) => {
      hud.hit(destroyed);
      if (destroyed) {
        kills++;
        audio.explosion();
        chase.addShake(0.25);
        if (target) runner.onRockDestroyed(target);
      }
    },
  });

  // --- Missions
  const runner = new MissionRunner();
  const missionEnv: MissionEnv = {
    scene,
    debris,
    moon: moonShape,
    events: {
      step: (message, n) => {
        hud.toast(message);
        audio.chime(n);
      },
      damage: (impact) => damage(impact),
      toast: (title, sub, big) => hud.toast(title, sub ?? "", big),
      sound: (kind) => {
        audio.event(kind);
        // Sparks / regolith dust where the craft touched: the probe tip when docking, under the gear when landing.
        if (kind === "contact" || kind === "touchdown" || kind === "capture") {
          const landing = runner.stage?.readout?.()?.kind === "land";
          const at = landing
            ? craft.position.clone().addScaledVector(craft.position.clone().normalize(), -4)
            : rangerModel.probe.clone().applyQuaternion(ranger.quaternion).add(ranger.position);
          const n = landing ? craft.position.clone().normalize() : craft.forward(new Vector3()).negate();
          impacts.spawn(at, n, kind === "touchdown");
        }
      },
      shake: (amount) => chase.addShake(amount),
      crash: (reason) => crash(reason),
    },
    ranger: { craft: ranger, model: rangerModel },
  };
  runner.onStage = (next) => {
    hud.toast("New objective", next.objective);
    audio.chime(5);
  };

  let mode: Mode = "menu";
  let currentId = "free";
  let hull = 100;
  let lastDamage = -99;
  let lastAlarm = 0;
  let dead = false;
  let endTimer = -1; // countdown from mission end to the results screen
  let lockGrace = 0; // seconds to wait for pointer lock before showing pause
  let devActive = false; // dev: fly without pointer lock
  let demo: (() => void) | null = null;
  let autopilot: ReturnType<typeof createAutopilot> | null = null;
  let warp = 1;
  const shipPrev = new Vector3();

  function applySettings(s: Settings) {
    input.sensitivity = s.sensitivity;
    input.invertY = s.invertY;
    audio.setVolume(s.volume);
    const high = s.quality === "high";
    rtUniforms.rtEnabled.value = high ? 1 : 0;
    reflections.enabled = high;
    ship.setEnvMap(high ? reflections.texture : env.texture, high ? 1 : 0.7);
    rangerModel.setEnvMap(high ? reflections.texture : env.texture, high ? 1 : 0.7);
  }

  function launch(id: string) {
    const def = missionById(id);
    if (!def) return;
    currentId = id;
    setVehicle(def.vehicle ?? "lazarus");
    const spawn = runner.start(def, missionEnv);
    if (runner.stage?.readout?.()?.kind === "land") chase.setRig("lander");
    craft.reset(spawn.position, spawn.lookAt, spawn.velocity);
    if (vehicle === "ranger") {
      ranger.setOrientation(spawn.lookAt.clone().sub(spawn.position), spawn.up ?? new Vector3(0, 1, 0));
      rangerModel.gear = rangerModel.gearTarget = spawn.gear ? 1 : 0;
    }
    shipPrev.copy(craft.position);
    weapons.deployed = def.combat;
    weapons.deployT = def.combat ? 1 : 0;
    weapons.heat = 0;
    weapons.overheated = false;
    weapons.shots = weapons.hits = 0;
    kills = 0;
    hull = 100;
    dead = false;
    endTimer = -1;
    model.root.visible = true;
    camera.position.copy(new Vector3(0, vehicle === "ranger" ? 10 : 30, vehicle === "ranger" ? 50 : 140).applyQuaternion(craft.quaternion).add(craft.position));
    menus.show(null);
    hud.show(true);
    mode = "flying";
    lockGrace = 1.5;
    audio.start();
    input.requestLock();
    hud.toast(def.title, def.id === "free" ? "Free flight" : def.code, true);
  }

  function toMenu() {
    runner.dispose();
    debris.restoreAll();
    input.releaseLock();
    hud.show(false);
    mode = "menu";
    setVehicle("lazarus");
    menus.show("menu");
  }

  const menus = new Menus({
    launch,
    resume: () => {
      menus.show(null);
      mode = "flying";
      lockGrace = 1.5;
      input.requestLock();
    },
    restart: () => launch(currentId),
    abort: toMenu,
    retry: () => launch(currentId),
    next: () => {
      const i = MISSIONS.findIndex((m) => m.id === currentId);
      const next = MISSIONS[i + 1];
      if (next) menus.openBriefing(next);
      else menus.show("missions");
    },
    settingsChanged: applySettings,
  });
  applySettings(save.settings);

  canvas.addEventListener("click", () => {
    if (mode === "flying" && !input.locked) input.requestLock();
  });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
  });

  function finishMission() {
    const def = runner.def!;
    const ok = runner.state === "complete";
    const time = runner.elapsed;
    const stars = ok ? starsFor(time, def.par) : 0;
    const newBest = ok ? save.submit(def.id, time, stars) : false;
    input.releaseLock();
    hud.show(false);
    mode = "results";
    const i = MISSIONS.findIndex((m) => m.id === def.id);
    menus.showResults({
      def,
      ok,
      reason: runner.failReason,
      time,
      stars,
      accuracy: weapons.shots > 0 ? weapons.hits / weapons.shots : null,
      kills,
      newBest,
      hasNext: i >= 0 && i < MISSIONS.length - 1,
    });
  }

  function damage(impact: number) {
    if (impact < 6 || dead) return;
    hull -= (impact - 6) * 0.5;
    lastDamage = time;
    hud.damage();
    chase.addShake(impact / 60);
    audio.impact(impact);
    if (hull > 0) return;
    crash("Hull breach. The ship broke apart.");
  }

  /** Lose the craft: explosion, then fail the mission (or respawn in free flight). */
  function crash(reason: string) {
    if (dead) return;
    hull = 0;
    dead = true;
    model.root.visible = false;
    const up = craft.position.clone().normalize();
    for (let i = 0; i < 3; i++) impacts.spawn(craft.position, up, true);
    audio.explosion();
    chase.addShake(1.2);
    if (runner.isFreeFlight) {
      hud.toast("Hull breach", "Respawning");
      setTimeout(() => mode === "flying" && launch("free"), 2200);
    } else {
      runner.fail(reason);
    }
  }

  if (import.meta.env.DEV) {
    Object.assign(window, {
      __saad: { flight, camera, scene, moonShape, renderer, composer, weapons, debris, runner, menus, input, launch, ship, ranger, rangerModel, chase, get craft() { return craft; } },
    });
    // Dev-only helpers: ?autostart | ?mission=m2, plus &demo &pos=x,y,z &view=1 &cruise
    const params = new URLSearchParams(location.search);
    const mission = params.get("mission") ?? (params.has("autostart") ? "free" : null);
    if (mission) {
      devActive = true;
      requestAnimationFrame(() => launch(mission));
    }
    const pos = params.get("pos");
    if (pos) {
      requestAnimationFrame(() => {
        const [x, y, z] = pos.split(",").map(Number);
        flight.reset(new Vector3(x, y, z), new Vector3(0, 0, 0));
        camera.position.copy(flight.position).add(new Vector3(0, 30, 120));
      });
    }
    for (let i = 0; i < Number(params.get("view") ?? 0); i++) chase.cycleView();
    // ?screen=missions|briefing|settings → open a menu screen directly (screenshots).
    const screen = params.get("screen");
    if (screen) {
      requestAnimationFrame(() => {
        if (screen === "briefing") menus.openBriefing(MISSIONS[Number(params.get("m") ?? 0)]);
        else menus.show(screen as "missions" | "settings");
      });
    }
    warp = Math.max(1, Math.min(20, Number(params.get("warp") ?? 1)));
    if (params.has("autopilot")) import("./dev/autopilot").then((m) => (autopilot = m.createAutopilot(ranger, rangerModel, runner)));
    if (params.has("cruise")) requestAnimationFrame(() => ((weapons.deployed = false), (weapons.deployT = 0)));
    if (params.has("demo")) {
      const straight = params.get("demo") === "fire";
      demo = () => {
        input.fireHeld = true;
        if (straight) return;
        input.stick.x = 0.55;
        input.stick.y = -0.1;
        input.press("KeyD", "KeyW");
      };
    }
  }

  // --- Game loop
  const tmp = new Vector3();
  const tmp2 = new Vector3();
  const worldCenter = new Vector3();
  const wpWorld = new Vector3();
  const aimScreen: ScreenPoint = { x: 0, y: 0 };
  let last = performance.now();
  let time = 0;

  /** World point → screen pixels, or null if behind the camera. */
  const toScreen = (p: Vector3, out: ScreenPoint): ScreenPoint | null => {
    tmp2.copy(p).project(camera);
    if (tmp2.z > 1) return null;
    out.x = (tmp2.x * 0.5 + 0.5) * innerWidth;
    out.y = (-tmp2.y * 0.5 + 0.5) * innerHeight;
    return out;
  };

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); // clamp: no huge jumps after a tab switch
    last = now;
    // Dev ?warp=N: N fixed physics steps per drawn frame, for scripted verification.
    for (let i = 1; i < warp; i++) tick(1 / 60, false);
    tick(dt, true);
    requestAnimationFrame(frame);
  }

  function tick(dt: number, draw: boolean) {
    time += dt;

    debris.update(dt, time);
    debris.group.updateMatrixWorld(true);

    // Pointer lock lost mid-flight (Esc) → pause menu.
    if (mode === "flying" && !devActive && endTimer < 0) {
      if (input.locked) lockGrace = 0;
      else if ((lockGrace -= dt) <= 0) {
        mode = "paused";
        menus.show("pause");
      }
    }
    if (demo) demo();
    const active = mode === "flying" && (input.locked || devActive) && !dead;
    if (mode === "flying") {
      if (input.justPressed("KeyV")) {
        const label = chase.cycleView();
        if (vehicle === "ranger") hud.toast(label);
      }
      if (input.justPressed("KeyM")) audio.toggleMute();
      if (active && input.justPressed("KeyG")) {
        if (vehicle === "lazarus") weapons.toggle();
        else if (!ranger.locked) rangerModel.gearTarget = rangerModel.gearTarget > 0.5 ? 0 : 1;
      }
    }

    let altitude = 0;
    let nearest = Infinity;
    if (active) {
      flight.speedScale = 1 + 0.25 * (1 - weapons.deployT); // folded wings: faster boost
      let controls: InputT = input;
      if (autopilot && vehicle === "ranger") {
        autopilot.step();
        controls = autopilot.input;
      }
      craft.update(dt, controls);

      // Collide with the moon's real surface (same height function as the mesh).
      const d = craft.position.length();
      tmp.copy(craft.position).divideScalar(d);
      const surface = moonShape.surfaceRadius(tmp);
      altitude = d - surface;
      if (vehicle === "ranger") {
        // The Ranger touches down on its gear (game/landing.ts judges that);
        // its hull reaching the ground means it flew in.
        if (d < surface + 1.5) crash("Flew into the Moon.");
      } else if (d < surface + SHIP.radius) {
        worldCenter.set(0, 0, 0);
        damage(craft.resolveSphere(worldCenter, surface));
      }
      nearest = altitude - craft.radius;

      // Debris: test in the debris group's local space (it only rotates).
      const local = debris.group.worldToLocal(tmp.copy(craft.position));
      for (const c of debris.colliders) {
        if (!c.alive) continue;
        const gap = local.distanceTo(c.local) - c.radius - craft.radius;
        if (gap < nearest) nearest = gap;
        if (gap < 0) {
          debris.group.localToWorld(worldCenter.copy(c.local));
          damage(craft.resolveSphere(worldCenter, c.radius));
        }
      }
      craft.resolveSphere(earth.center, earth.radius * 1.01);

      // Hull: slow repair after 5 s without damage; alarm when critical.
      if (time - lastDamage > 5) hull = Math.min(100, hull + 4 * dt);
      if (hull < 30 && !dead && time - lastAlarm > 1.2) {
        lastAlarm = time;
        audio.alarm();
      }
    } else {
      altitude = craft.position.length() - moonShape.surfaceRadius(tmp.copy(craft.position).normalize());
    }

    // Ship visuals.
    const idle = mode !== "flying";
    model.root.position.copy(craft.position);
    if (vehicle === "lazarus") {
      // Physics pose × spring-driven tilt (purely cosmetic).
      tilt.update(active ? dt : 0, flight, ship.root.quaternion);
      ship.update(time, dt, idle ? 0.45 : flight.throttle, flight.boosting, {
        pitch: flight.angular.x / SHIP.pitchRate,
        yaw: flight.angular.y / SHIP.yawRate,
        roll: flight.angular.z / SHIP.rollRate,
        lift: flight.liftInput,
        strafe: flight.strafeInput,
      });
    } else {
      // The Ranger is drawn exactly where the physics says: precision flying needs no lag.
      rangerModel.root.quaternion.copy(ranger.quaternion);
      const fire = active && !ranger.locked;
      rangerModel.setThrusters(fire ? ranger.rcsLinear : tmp.set(0, 0, 0), fire ? ranger.rcsAngular : tmp2.set(0, 0, 0));
      rangerModel.update(time, dt, ranger.throttle, ranger.boosting && fire, { pitch: 0, yaw: 0, roll: 0, lift: 0, strafe: 0 });
      audio.rcs(fire ? ranger.rcsLinear.length() + ranger.rcsAngular.length() * 0.5 : 0);
    }
    const guns = vehicle === "lazarus" && active;
    weapons.update(guns ? dt : 0, guns && (input.fireHeld || input.down("KeyX")), flight);
    impacts.update(mode === "paused" ? 0 : dt);

    // Missions
    if (mode === "flying") {
      runner.update({ dt: active ? dt : 0, time, shipPrev, shipPos: craft.position });
      shipPrev.copy(craft.position);
      if (endTimer < 0 && runner.state !== "active") {
        if (runner.state === "complete") {
          audio.success();
          hud.toast("Mission complete", runner.def?.code, true);
        } else audio.failure();
        endTimer = runner.state === "complete" ? 2.2 : 2.6;
      }
      if (endTimer >= 0 && (endTimer -= dt) <= 0) finishMission();
    }

    if (mode === "flying" || mode === "paused") chase.update(mode === "paused" ? 0 : dt, craft);
    else chase.updateAttract(dt, flight);

    sky.update(camera, time);
    earth.update(time, dt);
    moon.material.userData.uniforms.uTime.value = time;
    dust.update(camera, relativeVelocity(relVel));
    audio.update(mode === "flying" ? craft.throttle : 0, craft.boosting);

    // Ray-traced shadow casters and live reflections for this frame.
    input.endFrame(dt);
    if (!draw) return;
    setOccluders({ position: craft.position, radius: model.shadowRadius }, debris.bigOccluders());
    reflections.update(craft.position);
    if (mode === "flying") hud.update(hudState(altitude, nearest));
    composer.render(dt);
  }

  /** Velocity relative to what you're flying against (the station / the ground) — what the pilot cares about. */
  const relVel = new Vector3();
  const relRef = new Vector3();
  function relativeVelocity(out: Vector3) {
    out.copy(craft.velocity);
    if (vehicle === "ranger" && ranger.reference) out.sub(ranger.reference(relRef));
    return out;
  }

  const wpOut = { x: 0, y: 0, edge: false, angle: 0, dist: 0 };
  const proPt: ScreenPoint = { x: 0, y: 0 };
  const retroPt: ScreenPoint = { x: 0, y: 0 };
  const bracketPts: ScreenPoint[] = Array.from({ length: 12 }, () => ({ x: 0, y: 0 }));

  function hudState(altitude: number, nearest: number): HudState {
    // Reticle: where the two gun streams converge.
    const aimPoint = tmp.copy(craft.position).addScaledVector(craft.forward(tmp2), CONVERGENCE);
    const aim = toScreen(aimPoint, aimScreen);

    // Prograde / retrograde markers: where you're drifting, relative to the target.
    const rv = relativeVelocity(relVel);
    const rs = rv.length();
    let pro: ScreenPoint | null = null;
    let retro: ScreenPoint | null = null;
    if (vehicle === "ranger" && rs > 0.05) {
      pro = toScreen(tmp.copy(camera.position).addScaledVector(rv, 1000 / rs), proPt);
      retro = toScreen(tmp.copy(camera.position).addScaledVector(rv, -1000 / rs), retroPt);
    }

    // Waypoint: on screen → diamond; off screen or behind → arrow on an ellipse.
    let waypoint: HudState["waypoint"] = null;
    if (runner.waypoint(wpWorld, flight.position)) {
      const v = tmp.copy(wpWorld).project(camera);
      const behind = v.z > 1;
      const x = behind ? -v.x : v.x;
      let y = behind ? -v.y : v.y;
      wpOut.dist = wpWorld.distanceTo(craft.position);
      if (!behind && Math.abs(x) < 0.9 && Math.abs(y) < 0.85) {
        wpOut.edge = false;
        wpOut.x = (x * 0.5 + 0.5) * innerWidth;
        wpOut.y = (-y * 0.5 + 0.5) * innerHeight;
      } else {
        if (behind && Math.hypot(x, y) < 0.05) y = -1; // dead astern: point down
        const angle = Math.atan2(-y * innerHeight, x * innerWidth);
        wpOut.edge = true;
        wpOut.angle = angle;
        wpOut.x = innerWidth / 2 + Math.cos(angle) * innerWidth * 0.42;
        wpOut.y = innerHeight / 2 + Math.sin(angle) * innerHeight * 0.36;
      }
      waypoint = wpOut;
    }

    // Brackets around marked targets.
    const brackets: ScreenPoint[] = [];
    const targets = runner.state === "active" ? runner.stage?.targets?.() ?? [] : [];
    for (const t of targets) {
      if (brackets.length >= bracketPts.length) break;
      const p = toScreen(t, bracketPts[brackets.length]);
      if (p) brackets.push(p);
    }

    const def = runner.def;
    const stage = runner.stage;
    let objective: HudState["objective"] = null;
    if (def && !runner.isFreeFlight) {
      const prog = stage?.progress();
      objective = {
        code: `${def.code} · ${def.title}`,
        text: stage?.objective ?? (runner.state === "complete" ? "Mission complete" : runner.failReason),
        progress: prog?.text ?? "",
        step: prog ? Math.floor(prog.value) : 0,
        steps: prog ? Math.min(12, prog.total) : 0,
      };
    }

    return {
      speed: vehicle === "ranger" ? rs : craft.speed,
      throttle: craft.throttle,
      boosting: craft.boosting,
      altitude,
      earthKm: (craft.position.distanceTo(earth.center) - earth.radius) / 1000,
      warning: nearest < 140 && craft.speed > 40 && !dead,
      stick: input.stick,
      aim,
      weapons: weapons.overheated
        ? "overheat"
        : weapons.deployT > 0.97
          ? "armed"
          : weapons.deployT < 0.03 && !weapons.deployed
            ? "cruise"
            : "deploying",
      heat: weapons.heat,
      kills,
      hull,
      time: runner.elapsed,
      objective,
      waypoint,
      brackets,
      vehicle,
      aids:
        vehicle === "ranger"
          ? {
              sas: ranger.sas,
              precision: ranger.precision,
              braking: ranger.braking,
              gear: rangerModel.gearTarget > 0.5,
              rcsFuel: ranger.rcsFuel,
              mainFuel: ranger.mainFuel,
              rollHold: ranger.rollHold,
            }
          : null,
      readout: runner.stage?.readout?.() ?? null,
      pro,
      retro,
    };
  }

  requestAnimationFrame((t) => {
    last = t;
    hud.hideLoading();
    if (mode === "menu" && !devActive && menus.current === null) menus.show("menu");
    frame(t);
  });
}
