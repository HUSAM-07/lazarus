import { pumpTextures } from "./engine/textureStream";
import { createPerson, type Person } from "./person";
import "./ui/styles.css";
import {
  AmbientLight,
  Color,
  DirectionalLight,
  NoToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Quaternion, Vector3,
  WebGLRenderer,
  Object3D, type Light } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { SHIP, WORLD } from "./config";
import { Input } from "./engine/input";
import { MoonShape, createMoon } from "./world/moon";
import { TerrainPatch } from "./world/terrainPatch";
import { createShardGeometry, DebrisField, type Collider } from "./world/debris";
import { createEarth } from "./world/earth";
import { createSky } from "./world/sky";
import { createShipModel, type ShipModel } from "./ship/shipModel";
import { loadedInertia } from "./ship/cargoInertia";
import { FlightModel } from "./ship/flight";
import { surfaceFrame } from "./ship/earthOrbit";
import { ENTRY } from "./earth/flight/guidance";
import { LAZARUS_SPEC, RcsFlight } from "./ship/rcsFlight";
import { LandingSim } from "./game/landing";
import type { Readout } from "./game/readouts";
import { LunarBase } from "./world/lunarBase";
import { Harbor } from "./world/harbor";
import { HarborDamage } from "./world/harborDamage";
import { MoonScars } from "./world/moonScars";
import { createDockCollar } from "./ship/dockCollar";
import { DockAutopilot, HarborDock, MAX_CLEARANCE_SPEED } from "./game/harborDock";
import { LandingAutopilot } from "./game/landingPilot";
import { ROCK_RANGE, RockAutopilot, RockLanding } from "./game/rockLanding";
import { Eva, type EvaHooks } from "./eva/eva";
import { ContextHud, type ContextState, type KeyHint } from "./ui/contextHud";
import { createRangerModel } from "./ship/rangerModel";
import type { Craft } from "./ship/craft";
import type { Input as InputT } from "./engine/input";
import type { createAutopilot } from "./dev/autopilot";
import { ChaseCamera } from "./ship/chaseCamera";
import { Cockpit } from "./ship/cockpit";
import { seatedPose } from "./eva/suit";
import { ShipTilt } from "./ship/tilt";
import { CONVERGENCE, GROUP_NAMES, Weapons, type WeaponGroup } from "./ship/weapons";
import { ImpactFX } from "./fx/impacts";
import { Chips, panelGeometry } from "./fx/chips";
import { DamageMarks } from "./fx/hullDamage";
import { bakeRockTexture, rockTarget } from "./world/rockTexture";
import { FX_LAYER } from "./render/layers";
import { Explosions } from "./fx/explosions";
import { BLAST_RADIUS, Missiles } from "./ship/missiles";
import { createSpaceDust } from "./fx/spaceDust";
import { createPostFX } from "./fx/post";
import { EffectPass } from "postprocessing";
import { Sound } from "./audio/sound";
import { Hud, type HudState, type ScreenPoint } from "./ui/hud";
import { Menus } from "./ui/menus";
import { AdaptiveResolution } from "./render/adaptive";
import { maxPixelRatio, postQualityFor, type Place } from "./render/resolution";
import { LiveReflections } from "./render/reflections";
import { rtUniforms, setOccluders } from "./render/raytrace";
import { MissionRunner } from "./game/missionRunner";
import { Aboard } from "./station/aboard";
import { NavMap, type MapState } from "./ui/navMap";
import { MISSIONS, missionById, starsFor, type MissionEnv } from "./game/missions";
import { save, type Settings } from "./game/save";
import type { EarthSession } from "./earth/session";
import type { EarthStatus } from "./game/homecoming";
import { EARTH, FIELD } from "./earth/layout";
import {DXB_GATES_SPAWN,DXB_A380_GATE} from "./earth/dubai/gatePlan";
import {startWeather} from "./earth/clouds/prepare";
import {startGrid,releaseGrid,districtCode,startLandmarks} from "./earth/dubai/stream";
import { COURTS, DXB, GULF_VISITS } from "./earth/dubai/sites";

// Discover the flight and district modules while the procedural space menu
// boots. The initial menu gives the player first choice of which city to prepare.
const regionKey="lazarus.last-region";
const connection=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
const mayPrepare=!connection?.saveData;
const fastLink=mayPrepare && !/[23]g/.test(connection?.effectiveType??"");
let lastRegion:string|null=null;
try { lastRegion=localStorage.getItem(regionKey); } catch { /* Storage is optional. */ }
let session:Promise<typeof import("./earth/session")>|undefined;
function earthCode(){
  return session??=import("./earth/session").catch(error=>{session=undefined;throw error;});
}
if(import.meta.env.PROD && mayPrepare && !document.hidden){
  void startWeather();
  void earthCode().catch(()=>{});
  if(lastRegion!=="new-york"){
    void districtCode().catch(()=>{});
    void startGrid();
    if(fastLink && matchMedia("(pointer:fine)").matches)void startLandmarks();
  }
}

const canvas = document.getElementById("game") as HTMLCanvasElement;
const hud = new Hud();

// Let the loading text paint before the heavy procedural generation runs.
requestAnimationFrame(boot);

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
  let quality: "high" | "low" = "high";
  renderer.setPixelRatio(maxPixelRatio(innerWidth, innerHeight, devicePixelRatio, quality));
  // Compile-error checks call getProgramInfoLog after every link, which forces the
  // driver to finish compiling right then (no parallel compile). Dev only.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping; // tone mapping happens in post
  // The rock surface tile is baked on the GPU once, before anything draws.
  bakeRockTexture(renderer);

  const scene = new Scene();
  const camera = new PerspectiveCamera(62, innerWidth / innerHeight, 1, WORLD.cameraFar);
  camera.layers.enable(FX_LAYER); // effects: seen by the player, not by the reflection probe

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
  // The flight deck's fill light. Lit only by space, every face turned from the Sun and the Moon
  // is black and reads as a hole; a soft room stands in for the cabin floodlights.
  const cabinRoom = new RoomEnvironment();
  const cabinEnv = pmrem.fromScene(cabinRoom, 0.04).texture;
  cabinRoom.dispose();
  scene.add(sky.group);

  const moonShape = new MoonShape();
  const moon = createMoon(moonShape);
  scene.add(moon.mesh);
  // 2 m terrain under whoever is near the ground (the whole-Moon mesh has a vertex every ~14 m).
  const terrainPatch = new TerrainPatch(moonShape, moon.material);
  scene.add(terrainPatch.mesh);
  const patchDir = new Vector3();
  const debris = new DebrisField();
  debris.moon = moonShape; // drifting rocks can come down on it
  scene.add(debris.group);
  // Craters dug during play: the shape function, the coarse mesh and the landing patch together.
  const scars = new MoonScars(moonShape, moon.mesh, terrainPatch);
  const earth = createEarth();
  scene.add(earth.group);
  const dust = createSpaceDust();
  scene.add(dust.object);
  // Tranquility Base: the Lazarus's landing site (a world fixture, not a mission prop).
  const base = new LunarBase(moonShape);
  scene.add(base.root);
  // Harbor: the ISS-class station, 5 km out between the Moon and the Earth (free flight and M-08).
  const harbor = new Harbor();
  scene.add(harbor.root);

  // --- Player
  const ship = createShipModel();
  scene.add(ship.root);
  // Docking collar: runs out of the nose when Harbor clears you in.
  const collar = createDockCollar();
  ship.root.add(collar.root);
  const flight = new FlightModel();
  const tilt = new ShipTilt();
  const chase = new ChaseCamera(camera);
  // The Lazarus flight deck (built the first time you look from the seat).
  let cabinPilot: Person | null = null;
  let loadingPilot = false;
  let pilotRetryAt = 0;
  const cockpit = ship.crew ? new Cockpit(chase.cockpitEye, ship.crew) : null;
  if (cockpit) ship.root.add(cockpit.group);
  const cockpitUp = new Vector3();
  const hudRoot = document.getElementById("hud")!;
  // The chase shots never go below the Moon's surface or the pad's deck (far from the Moon: nothing to hit).
  const camGround = new Vector3();
  chase.ground = (p) => {
    const r = p.length();
    if (r > moonShape.radius + 600) return null;
    let g = moonShape.surfaceRadius(camGround.copy(p).divideScalar(r));
    if (base.pad.horizontalDistance(p) <= base.pad.radius) g = Math.max(g, base.pad.center.length());
    return g;
  };
  camera.position.copy(flight.position).add(new Vector3(0, 60, 140));

  // The Ranger: docking/landing craft. Its own Newtonian RCS physics and model.
  const ranger = new RcsFlight();
  const rangerModel = createRangerModel();
  rangerModel.root.visible = false;
  scene.add(rangerModel.root);
  // The Lazarus in precision mode: the Ranger's Newtonian RCS physics, scaled
  // up. It takes over when the gear comes down near the Moon (real 1.62 m/s²
  // gravity, hover jets, B to hold a hover) and hands back when it goes up.
  const lazRcs = new RcsFlight({ ...LAZARUS_SPEC, angAccel: LAZARUS_SPEC.angAccel.clone() });
  function spacePayload(kg: number) {
    const linear = flight.thrustAuthority = SHIP.mass / (SHIP.mass + kg);
    const turn = loadedInertia(0, flight.turnAuthority).divide(loadedInertia(kg, new Vector3()));
    const spec = lazRcs.spec;
    spec.angAccel.copy(LAZARUS_SPEC.angAccel).multiply(turn);
    spec.rcsLateral = LAZARUS_SPEC.rcsLateral * linear;
    spec.rcsUp = LAZARUS_SPEC.rcsUp * linear;
    spec.rcsDown = LAZARUS_SPEC.rcsDown * linear;
    spec.rcsAxial = LAZARUS_SPEC.rcsAxial * linear;
    spec.main = LAZARUS_SPEC.main * linear;
  }
  let lazMode: "flight" | "rcs" = "flight";
  /** Whatever the player is flying right now. */
  let craft: Craft = flight;
  let model: ShipModel = ship;
  let vehicle: "lazarus" | "ranger" = "lazarus";

  const input = new Input(canvas);
  const audio = new Sound();
  audio.listen(camera);
  // Browsers only allow audio after a user gesture: the first click or key starts it (menus get sound too).
  for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => audio.start());
  // Menu feedback: a tick on hover, a click on press (a lower one for "back").
  const uiTarget = (e: Event) => (e.target as HTMLElement).closest?.<HTMLElement>(".screen button:not(:disabled), .screen select, .screen input");
  addEventListener("pointerover", (e) => {
    const el = uiTarget(e);
    if (el && !el.contains(e.relatedTarget as Node)) audio.ui("hover");
  });
  addEventListener("click", (e) => {
    const el = uiTarget(e);
    if (el && el.tagName === "BUTTON") audio.ui(el.dataset.action === "back" ? "back" : "click");
  });
  sky.bake(renderer);
  const composer = createPostFX(renderer, scene, camera, sky.sun);
  /** Both worlds start at the native pixel budget. Adaptive scaling on Earth is a player preference. */
  let place: Place = "space";
  /** Render at this pixel ratio, with post-processing to suit it. */
  const setRatio = (ratio: number) => {
    renderer.setPixelRatio(ratio);
    composer.setSize(innerWidth, innerHeight);
    composer.setQuality(postQualityFor(innerWidth, innerHeight, ratio, place));
  };
  const ratioCeiling = () => maxPixelRatio(innerWidth, innerHeight, devicePixelRatio, quality);
  let adaptiveEarth = save.settings.adaptiveEarth;
  const fitRatio = () => {
    const max = ratioCeiling();
    if (place === "earth" && adaptiveEarth) adaptive.setMax(max, Math.max(.65, max * .6), 19);
    else adaptive.setMax(max);
  };
  const adaptive = new AdaptiveResolution(setRatio, ratioCeiling());
  setRatio(adaptive.ratio);
  // Dev measurements need a fixed resolution.
  const adaptiveOn = !(import.meta.env.DEV && new URLSearchParams(location.search).has("bench"));
  const reflections = new LiveReflections(renderer, scene, [...ship.hideFromReflections, dust.object]);

  function setVehicle(v: "lazarus" | "ranger") {
    vehicle = v;
    lazMode = "flight";
    craft = v === "ranger" ? ranger : flight;
    model = v === "ranger" ? rangerModel : ship;
    ship.root.visible = v === "lazarus";
    rangerModel.root.visible = v === "ranger";
    chase.setRig(v);
    reflections.setHidden([...model.hideFromReflections, dust.object]);
  }

  /** Swap the Lazarus between arcade flight and RCS, carrying the state across. */
  function setLazMode(m: "flight" | "rcs") {
    if (m === lazMode || vehicle !== "lazarus") return;
    const from = m === "rcs" ? flight : lazRcs;
    const to = m === "rcs" ? lazRcs : flight;
    to.position.copy(from.position);
    to.quaternion.copy(from.quaternion);
    to.velocity.copy(from.velocity);
    to.angular.set(0, 0, 0);
    if (m === "rcs") {
      flight.orbit.stop();
      lazRcs.locked = false;
      lazRcs.rollHold = 0;
      lazRcs.sas = "rate";
      lazBinding = null; // always re-point gravity and the brake on the way in
      bindLazRcs();
    }
    lazMode = m;
    craft = to;
    if (m === "rcs" && harborDock.engaged) hud.toast("Docking mode", "Collar out · RCS · B to stop", false);
    else if (m === "rcs" && rockLand.target)
      hud.toast("Landing mode · asteroid", "It drifts and turns · B matches it · Y level hold · P autopilot", false);
    else if (m === "rcs") hud.toast("Landing mode", "Lunar gravity · hover hold · Y level hold · P autopilot", false);
    else if (lazBinding !== "harbor") hud.toast("Flight assist", "Gear up", false); // leaving Harbor, the dock says so itself
    audio.ui("click");
  }
  /**
   * What the Lazarus's RCS flies against: the Moon (gravity, level hold, brake
   * to a hover) when landing, or Harbor (no gravity this far out, brake to
   * the station's rest) when docking. On the Lazarus P is the autopilot for either.
   */
  let lazBinding: "moon" | "rock" | "harbor" | null = null;
  function bindLazRcs() {
    const want = harborDock.engaged ? "harbor" : rockLand.target ? "rock" : "moon";
    if (want === lazBinding) return;
    lazBinding = want;
    // Landing: Q/E roll only while held; level hold only if the pilot asked for it (Y).
    lazRcs.rollDial = want === "harbor";
    if (want === "moon") {
      lazSim.bind();
      lazRcs.upAt = null;
      lazRcs.levelHold = levelPref;
      lazRcs.precisionKey = "KeyH"; // fine control (P is the landing autopilot)
    } else if (want === "rock") {
      rockLand.bind(rockLand.target!); // gravity, brake reference and "up" from the rock
      lazRcs.levelHold = levelPref;
      lazRcs.precisionKey = "KeyH";
    } else {
      lazRcs.upAt = null;
      lazRcs.gravity = null;
      lazRcs.reference = (out) => out.set(0, 0, 0);
      lazRcs.levelHold = false;
      lazRcs.precisionKey = null;
      lazRcs.precision = false; // docking has its own rate limits
      lazRcs.altitude = null;
    }
  }
  /** The RCS craft being flown, if any (the Ranger, or the Lazarus in landing mode). */
  const rcsCraft = () => (vehicle === "ranger" ? ranger : lazMode === "rcs" ? lazRcs : null);
  const landerModel = () => (vehicle === "ranger" ? rangerModel : ship.belly!);
  /** Docking/landing instruments: the mission's, else the Lazarus's own landing display. */
  const currentReadout = (): Readout | null =>
    aboard.inside ? null : vehicle === "lazarus" && harborDock.engaged ? harborDock.read : vehicle === "lazarus" && lazMode === "rcs" && !eva.active ? (lazBinding === "rock" ? rockLand.read : lazSim.read) : runner.stage?.readout?.() ?? null;

  // --- The Earth: its own world (scene, physics, HUD), loaded and built only when you head for it.
  let earthSide: EarthSession | null = null;
  let earthLoading = false;
  const onEarth = () => !!earthSide?.active;
  /** Where on the globe you went in: climbing back out returns you there. */
  const UP = new Vector3(0, 1, 0);
  /** The city picked with U on the way in from space, or null: whichever the ship is nearer. Missions all go to New York. */
  let picked: "New York" | "Dubai" | null = null;
  function boundFor(): "New York" | "Dubai" {
    if (!runner.isFreeFlight || earthSide?.gulf === "failed") return "New York";
    if (earthSide?.cargo.attached) return earthSide.world.inDubai ? "Dubai" : "New York"; // the car stays in its own city
    if (picked) return picked;
    return nearerCity(tmp2.subVectors(craft.position, earth.center));
  }
  const nearerCity = (from: Vector3) => (from.dot(earth.gulf) > from.dot(earth.landing) ? "Dubai" : "New York");
  const cityDir = (city: "New York" | "Dubai") => (city === "Dubai" ? earth.gulf : earth.landing);
  const headedForEarth = () => runner.isFreeFlight && vehicle === "lazarus" && craft === flight && !eva.active && !aboard.inside && craft.position.distanceTo(earth.center) < earth.radius + 75000;
  const entryDir = earth.landing.clone();
  let localFrame = surfaceFrame(entryDir, UP);
  let holdingOrbitEntry = false;
  const earthStatus: EarthStatus = {
    get inside() { return onEarth(); },
    get landing() { return earth.landing; },
    get landed() { return !!earthSide?.active && earthSide.tele.landed; },
    get onField() {
      const p = earthSide?.air.position;
      if (p && earthSide?.world.inDubai) return Math.abs(p.x - DXB.x) < 1900 && Math.abs(p.z + 5000) < 700;
      return !!p && Math.abs(p.x - FIELD.center.x) < FIELD.half.x && Math.abs(p.z - FIELD.center.z) < FIELD.half.z;
    },
    get toField() { return earthSide?.active ? earthSide.toField : Infinity; },
    get agl() { return earthSide?.tele.agl ?? Infinity; },
    get outside() { return !!earthSide?.active && (earthSide.walk.onFoot || earthSide.walk.driving); },
    get drivingHangarCar() { return !!earthSide?.active && earthSide.walk.driving && earthSide.car.vehicleId === 0; },
    hangarCar(out) {
      if (!earthSide?.active) return false;
      const car = earthSide.car, hangar = car.fleetCars[0];
      if (!hangar || (car.vehicleId === 0 && !car.suspended && (earthSide.walk.onFoot || earthSide.walk.driving))) return false;
      out.copy(hangar.position); out.y += 1.7;
      return true;
    },
    get toSquare() { return earthSide?.active ? earthSide.car.distanceToSquare(0) : Infinity; },
    get toDrive() {
      const by = earthSide?.car.vehicleId === 0 ? earthSide.car.tele.toGo : -1;
      return by >= 0 ? by : earthStatus.toSquare;
    },
    target(out, from) {
      if (!onEarth()) {
        // The city you'll arrive over, while this side of the globe shows it; else just the planet: any way in will do.
        out.copy(earth.center);
        const city = cityDir(boundFor());
        const d = out.distanceTo(from), facing = d > 0 ? city.dot(tmp.subVectors(from, out)) / d : 0;
        if (facing > earth.radius / Math.max(d, 1)) out.addScaledVector(city, earth.radius);
        return;
      }
      if (earthSide?.world.inDubai) out.set(DXB.x, DXB.y + 6, DXB.z);
      else out.set(FIELD.pad.x, FIELD.elevation + 6, FIELD.pad.z);
      out.y -= ((out.x - from.x) ** 2 + (out.z - from.z) ** 2) / (2 * EARTH.curveRadius);
    },
  };
  function loadEarth(start:"home"|"field"|"dubai"|"menu"="home") {
    const field=start==="field", directDubai=start==="dubai" || start==="menu";
    if (earthSide) {
      if (!directDubai) void earthSide.prepare(field);
      return;
    }
    if (earthLoading) return;
    earthLoading = true;
    void earthCode().then((m) => {
      earthSide = new m.EarthSession({
        renderer, camera, composer, space: scene, ship, chase, hudRoot, quality, crew: crewHooks,
        shipEnv: () => (quality === "high" ? { texture: reflections.texture, intensity: 1 } : { texture: env.texture, intensity: 0.7 }),
        audioOut: () => audio.effects,
        cannon: () => { audio.cannon("nose"); chase.addShake(.022); },
        toast: (t, sub, big) => hud.toast(t, sub ?? "", big),
        damage: (points, shake) => {
          audio.impact(6 + points);
          hurt(points, shake);
        },
        crash,
        touchdown: (vs, kind) => {
          chase.addShake(Math.min(0.8, vs * 0.12));
          if (kind !== "water") audio.event("touchdown");
        },
        left: leaveForSpace,
      });
      if (!directDubai) void earthSide.prepare(field);
      else if (start==="menu") {
        const world=earthSide.world;
        world.inMenu = mode === "menu" && !homeward;
        void world.prepareSky().catch(()=>{});
        if(mode==="menu" && fastLink){
          if(!lastRegion)void world.prepareHangar().catch(()=>{});
          if(lastRegion!=="new-york")void world.prepareDubai(!lastRegion).catch(()=>{});
        }
      }
      else if (mode === "menu") void earthSide.prepareDubai().catch(() => {}); // retry on click
    }).catch((e) => {
      // Offline, or the site was updated while this page was open and the old files are gone. Keep trying; say so.
      console.error(e);
      hud.toast("No signal from the Earth", "Check your connection, or reload the page", false);
      setTimeout(() => (earthLoading = false), 5000);
    });
  }
  /** Coming at the globe: the air lights up, and at the bottom of it the other world takes over. */
  function approachEarth(dt: number, alt: number) {
    loadEarth();
    tmp.subVectors(craft.position, earth.center).normalize();
    // The planet pulls: inside 20 km you start to fall whether you thrust or not (flight assist would
    // otherwise park the ship in mid-air). A boost the other way still gets you out.
    const pull = Math.min(1, Math.max(0, (20000 - alt) / 10000)) * 620;
    let fall = -craft.velocity.dot(tmp);
    if (!flight.orbit.active && fall < pull) {
      const dv = Math.min(pull - fall, 900 * dt);
      craft.velocity.addScaledVector(tmp, -dv);
      fall += dv;
    }
    const dubai = boundFor() === "Dubai";
    if (earthSide?.approach(alt, fall, dubai)) {
      entryDir.copy(tmp);
      localFrame = surfaceFrame(entryDir, craft.velocity);
      picked = null;
      if (dubai) return goDown("Dubai");
      earthSide.setDubai(false);
      if (flight.orbit.active) {
        const toCity = localFrame.clone().invert();
        goDown({ position: new Vector3(ENTRY.x, EARTH.entryAltitude, ENTRY.z), velocity: craft.velocity.clone().applyQuaternion(toCity), quaternion: toCity.multiply(craft.quaternion) });
      } else goDown();
    } else if (alt < 2600 && flight.orbit.active) {
      // A grazing orbit can climb back out while city assets finish loading. Hold the incoming state
      // under the whiteout, including its downward momentum, until EarthSession takes the controls.
      holdingOrbitEntry = true;
    } else if (alt < 2600) {
      // Down before the world is built: hang in the plasma until it is.
      craft.position.addScaledVector(tmp, 2600 - alt);
      if (fall > 0) craft.velocity.addScaledVector(tmp, fall);
    }
  }
  function goDown(at?: Parameters<EarthSession["enter"]>[0] | "Dubai") {
    holdingOrbitEntry = false;
    flight.orbit.stop();
    setLazMode("flight");
    chase.setRig("lazarus");
    weapons.deployed = false;
    weapons.deployT = 0;
    weapons.update(0, false, flight, null);
    setOccluders({ position: craft.position, radius: 0 }, []);
    if (at === "Dubai") earthSide!.enterDubai();
    else earthSide!.enter(at);
    craft = earthSide!.air;
  }
  function leaveForSpace() {
    spacePayload(earthSide!.cargo.massKg);
    const city = earthSide!.world.inDubai ? "Dubai" : "New York";
    if (nearerCity(entryDir) !== city) {
      // She went in elsewhere, or has crossed to the other city since: come out over the one she is in.
      entryDir.copy(cityDir(city));
      localFrame = surfaceFrame(entryDir, UP);
    }
    const fromAir = runner.isFreeFlight, attitude = localFrame.clone().multiply(craft.quaternion);
    const velocity = fromAir ? craft.velocity.clone().applyQuaternion(localFrame) : entryDir.clone().multiplyScalar(620);
    earthSide!.leave(true);
    flight.reset(earth.center.clone().addScaledVector(entryDir, earth.radius + 21000), earth.center.clone().addScaledVector(entryDir, earth.radius * 4), velocity);
    if (fromAir) flight.quaternion.copy(attitude);
    craft = flight;
    camera.position.set(0, 24, 106).applyQuaternion(flight.quaternion).add(flight.position);
    fade();
    hud.toast("Above the atmosphere", runner.isFreeFlight ? "O to make a circular Earth orbit" : "Back above the Earth", false);
  }
  /** Cut to another place: a quick fade up from black. */
  const fadeEl = document.createElement("div");
  fadeEl.className = "cut";
  document.body.append(fadeEl);
  function fade() {
    fadeEl.getAnimations().forEach((a) => a.cancel());
    fadeEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, easing: "ease-out" });
  }

  // --- Combat
  const impacts = new ImpactFX(scene);
  let kills = 0;
  const weapons = new Weapons(scene, ship.guns, ship.turrets!, debris, moonShape, impacts, {
    onFire: (kind, where) => {
      audio.cannon(kind, where);
      // A small kick per round: felt more than seen.
      chase.addShake(kind === "nose" ? 0.022 : 0.01);
    },
    onHit: (destroyed, target, at, normal, what) => {
      hud.hit(destroyed);
      // Every bolt knocks chips off whatever it hits (a body that breaks throws its own: debris.events).
      if (!destroyed && what !== "harbor") rockChips.spawn(at, normal, null, what === "shard" ? 4 : 3, 22, what === "shard" ? 0.6 : 0.35, 2.5);
      // Sustained fire on one spot of the Moon digs a crater there.
      if (what === "moon") scars.bolt(at);
      if (destroyed) {
        kills++;
        if (target) runner.onRockDestroyed(target);
      }
    },
  });

  // Solid fragments: rock chips (same material as the small rocks, so the
  // same shader) and hull panels torn off in collisions.
  const rockChips = new Chips(scene, createShardGeometry(4242, 1, 0.25), debris.materials[1], 500, new Color(1, 1, 1));
  const hullChips = new Chips(scene, panelGeometry(), ship.hullMaterial!, 80);
  const hullDamage = new DamageMarks(ship.root);
  const chipDir = new Vector3();
  const noDir = new Vector3();
  const shakeAt = (at: Vector3, k: number) => chase.addShake(k / (1 + at.distanceTo(craft.position) / 300));
  /**
   * The debris field reports what breaks, cracks, collides and falls: the
   * chips, dust, flashes and sound for all of it live here, whatever caused it.
   */
  debris.events = {
    onBreak: (at, radius, _pieces, shard) => {
      const n = Math.min(shard ? 40 : 26, Math.round(8 + radius * (shard ? 0.35 : 0.6)));
      rockChips.spawn(at, noDir, null, n, 18 + Math.min(40, radius * (shard ? 0.3 : 1.4)), Math.max(0.6, Math.min(4, radius * (shard ? 0.05 : 0.16))), shard ? 9 : 6);
      if (radius > 9) explosions.rubble(at, radius);
      if (shard) {
        impacts.spawn(at, chipDir.copy(at).sub(craft.position).normalize().negate(), true, 1.5 + radius / 60);
        audio.missileBlast(at);
      } else audio.explosion(at);
      shakeAt(at, shard ? 0.9 : 0.25);
    },
    onCrack: (at, radius) => {
      explosions.rubble(at, radius * 0.45);
      audio.explosion(at);
      shakeAt(at, 0.4);
    },
    onBump: (at, n, speed, size) => {
      rockChips.spawn(at, n, null, Math.min(12, 2 + Math.round(speed * 0.8)), 4 + speed, Math.max(0.4, Math.min(2, size * 0.08)), 5);
      if (speed > 6) explosions.dust(at, n, speed * 0.3);
    },
    onMoonImpact: (at, n, radius, speed) => {
      const r = Math.min(60, radius * 1.4 + speed * 0.3);
      scars.dig(at, r, r * 0.25, Math.min(1, 0.3 + speed / 40));
      explosions.ejecta(at, n, r);
      rockChips.spawn(at, n, null, 20, 10 + speed * 0.5, Math.max(0.8, Math.min(3, radius * 0.12)), 8);
      audio.explosion(at);
      shakeAt(at, 0.6);
    },
  };

  // Missiles: six on the wing pylons (right mouse or Z).
  const explosions = new Explosions(scene, WORLD.sunDirection, impacts);
  const missiles = new Missiles(scene, ship.rack!, debris, moonShape, explosions, {
    onLaunch: (_at, side) => {
      audio.missileLaunch(side);
      chase.addShake(0.06);
    },
    onLock: () => audio.missileLock(),
    onDoors: (side) => audio.bayDoors(side),
    onBlast: (at, killed, on, normal) => {
      audio.missileBlast(at);
      const d = at.distanceTo(craft.position);
      chase.addShake(1.1 / (1 + d / 220));
      for (const c of killed) {
        kills++;
        runner.onRockDestroyed(c);
      }
      if (killed.length) hud.hit(true);
      // On the Moon: a crater, its melt glowing, and the ejecta curtain.
      if (on === "moon") {
        const r = 26 + Math.random() * 8;
        scars.dig(at, r, 7, 1);
        explosions.ejecta(at, normal, r);
        rockChips.spawn(at, normal, null, 18, 40, 1.4, 8);
      }
      // Too close: the blast reaches the hull.
      const reach = BLAST_RADIUS + 35;
      if (d < reach && vehicle === "lazarus") {
        hurt(20 * (1 - d / reach), 0.4);
        hullDamage.add(tmp2.copy(at).sub(craft.position).setLength(12).add(craft.position), 3);
        hullChips.spawn(craft.position, tmp2.copy(craft.position).sub(at).normalize(), craft.velocity, 4, 14, 1);
      }
    },
  });

  // Harbor can be shot: scorch, breaches, power loss, and at the end it breaks apart.
  const harborChips = new Chips(scene, panelGeometry(), harbor.panelMaterial, 160);
  const harborDamage = new HarborDamage(harbor, explosions, harborChips, {
    onStage: (stage) => {
      if (stage === "breach") hud.toast("Harbor", "Hull breach · we're venting · cease fire!");
      else if (stage === "power") {
        hud.toast("Harbor", "Main bus down · station dark · docking refused");
        if (harborDock.engaged && !harborDock.docked) harborDock.reset();
      } else if (stage === "critical") hud.toast("Harbor", "Mayday, mayday · the structure is failing");
      else {
        hud.toast("Harbor destroyed", "", true);
        if (harborDock.engaged) harborDock.reset();
        const id = runner.def?.id;
        if ((id === "m8" || id === "m9") && runner.state === "active") runner.fail("Harbor was destroyed.");
      }
    },
    onExplosion: (at, scale) => {
      audio.missileBlast(at);
      shakeAt(at, scale * 0.9);
    },
  });
  weapons.targets.push(harborDamage);
  missiles.targets.push(harborDamage);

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
          const landing = currentReadout()?.kind === "land";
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
  // The Lazarus's own lander judge: real lunar gravity, lands anywhere level, lifts off again.
  const lazSim = new LandingSim(moonShape, base.pad, lazRcs, ship.belly!, missionEnv.events, {
    g: 1.62,
    bellyY: -4.2,
    padMargin: 22,
    anywhere: true,
    liftOff: true,
    levelHold: true,
  });
  // The pilot's walk: same suit as in the cockpit, out through the belly ramp.
  const crewHooks: EvaHooks = {
    seat: () => ship.seatCrew!(),
    sound: {
      footstep: (s) => audio.footstep(s),
      landThud: (v) => audio.landThud(v),
      breath: (i, e) => audio.breath(i, e),
      quindar: (on) => audio.quindar(on),
      flagThud: (n) => audio.flagThud(n),
      rampMotor: (sec) => audio.rampMotor(sec),
    },
    toast: (t, sub) => hud.toast(t, sub ?? ""),
  };
  const eva = new Eva(scene, moonShape, base, ship.root, ship.belly!, ship.crew!, crewHooks);
  /** Whoever is on foot, on the Moon or on the Earth. */
  const walker = () => (eva.onFoot ? eva.astro : onEarth() && earthSide!.walk.onFoot ? earthSide!.walk.astro : null);
  missionEnv.lazarus = { sim: lazSim, base, eva };
  // Harbor's docking procedure and its autopilot: part of the world (free flight too), not just M-08.
  const harborDock = new HarborDock(harbor, lazRcs, missionEnv.events, () => {
    // Quindar tones: a beep as the loop opens, another as it closes.
    audio.quindar(true);
    setTimeout(() => audio.quindar(false), 1100);
  });
  const dockPilot = new DockAutopilot();
  // The landing autopilot: onto Tranquility Base's pad, from anywhere low over the Moon.
  const landPilot = new LandingAutopilot();
  // Landing on a drifting asteroid: its own judge (relative to the rock) and autopilot.
  const rockLand = new RockLanding(debris, lazRcs, ship.belly!, missionEnv.events);
  const rockPilot = new RockAutopilot();
  /** Level hold in landing mode: the pilot's choice (Y), off unless asked for. */
  let levelPref = false;
  const landedAny = () => lazSim.landed || rockLand.landed;
  const rockVel = new Vector3();
  /** Gear limit speed (m/s): above it the gear stays in its bay. */
  const GEAR_LIMIT = 150;
  // Inside Harbor: built the first time anyone floats through the hatch.
  const aboard = new Aboard(harbor, document.getElementById("hud")!, {
    toast: (t, sub, big) => hud.toast(t, sub ?? "", big),
    sound: (k) => (k === "click" ? audio.ui("click") : audio.event(k)),
    hardware: (kind, strength) => audio.hardware(kind, strength),
    shake: (a) => chase.addShake(a),
  });
  missionEnv.harbor = { dock: harborDock, aboard };
  missionEnv.earth = earthStatus;
  // The map, top right: orbit, the base from above, or Harbor's deck plan.
  const navMap = new NavMap(document.getElementById("hud")!, base, harbor.root.position, moonShape.radius, earth.center, aboard);
  const mapState: MapState = { mode: "orbit", ship: new Vector3(), shipFwd: new Vector3(), shipVel: new Vector3(), walker: null, walkerFwd: null, waypoint: null, altitude: 0 };
  const walkerFwd = new Vector3();
  const context = new ContextHud(document.getElementById("hud")!);
  const evaCam = new PerspectiveCamera(); // a camera, so lookAt() aims its −Z
  /** The camera followed the astronaut last frame (hand-overs to and from the ship's chase camera are cuts). */
  let wasOnFoot = false, portraitActive = false;
  runner.onStage = (next) => {
    if (!next.quiet) hud.toast("New objective", next.objective);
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
    audio.setVolumes({ master: s.volume, sfx: s.sfxVolume, music: s.musicVolume });
    const high = s.quality === "high";
    if (quality !== s.quality || adaptiveEarth !== s.adaptiveEarth) {
      quality = s.quality;
      adaptiveEarth = s.adaptiveEarth;
      fitRatio();
    }
    rtUniforms.rtEnabled.value = high ? 1 : 0;
    reflections.enabled = high;
    if (!onEarth()) ship.setEnvMap(high ? reflections.texture : env.texture, high ? 1 : 0.7);
    cockpit?.setEnvMap(cabinEnv, 0.4);
    rangerModel.setEnvMap(high ? reflections.texture : env.texture, high ? 1 : 0.7);
  }

  const gates={...DXB_GATES_SPAWN, name:"DXB  ·  Concourse A", lookX:DXB_A380_GATE.x,lookZ:DXB_A380_GATE.z};
  const metro={x:DXB.x,z:DXB.z,metro:true,name:"Dubai Metro  ·  Red Line"};
  function gulfVisit(id:string){
    return id==="workday"?{x:DXB.x,z:DXB.z,workday:true,name:"Dubai · Workday"}:id==="metro"?metro:id==="gates"?gates:GULF_VISITS.find(v=>v.id===id);
  }
  // Construct a region on selection, deliberate hover or a return visit.
  let requestedDubai = false;
  function preloadDubai() {
    if (requestedDubai || earthSide?.world.dubaiMap) return;
    requestedDubai = true;
    // The session and district modules are on the critical path. On a slow
    // connection, starting the survey first can starve the session module.
    // District.init starts the large data transfers once the code is ready.
    loadEarth("dubai");
    void districtCode().catch(() => {});
    void startGrid();
  }
  function primeDubai() {
    if (mode !== "menu" || document.hidden || requestedDubai) return;
    preloadDubai();
    if (earthSide) void earthSide.prepareDubai().catch(() => {});
  }
  const dubaiButtons = '.dubai-walks button, [data-action="dubai"]';
  const nyButtons = '[data-action="rooftop"], [data-action="intercity"], [data-mission="m11"]:enabled';
  let hint=0;
  function hintCity(event:Event){
    if(!mayPrepare||mode!=="menu"||!(event.target instanceof Element))return;
    const button=event.target.closest(dubaiButtons+", "+nyButtons);
    if(!button)return;
    clearTimeout(hint);
    hint=window.setTimeout(()=>{
      if(mode!=="menu"||!button.matches(":hover, :focus")||document.hidden)return;
      if(button.matches(nyButtons))loadEarth("field");
      else primeDubai();
    },80);
  }
  // City Lights starts on foot at Idlewild. Prepare just the pad while
  // browsing the campaign. Leave the rest of New York until selection.
  document.querySelector('#menu [data-action="missions"]')?.addEventListener("click",()=>{
    if(fastLink && earthSide)void earthSide.previewField().catch(()=>{});
  });
  for(const type of ["pointerover","focusin"])document.addEventListener(type,hintCity);
  if(fastLink && lastRegion){
    setTimeout(()=>{
      if(document.hidden||mode!=="menu"||earthLoading||earthSide)return;
      if(lastRegion==="dubai")primeDubai();
      else if(lastRegion==="new-york")loadEarth("field");
    },200);
  }

  function launch(id: string) {
    if(earthSide)earthSide.world.inMenu=false;
    terrainPatch.reset();
    // Everything as it was: craters filled, Harbor rebuilt (the debris field restores in runner.start).
    scars.reset();
    harborDamage.restore();
    const rooftopStart = id === "rooftop";
    const visit = gulfVisit(id);
    const intercity = !!visit || ["patrol","buggy","e11"].includes(id) || id === "launch" || id === "airliner" || id === "dubai" || id === "intercity" || id === "burj" || id === "marina";
    const def = missionById(rooftopStart || intercity ? "free" : id);
    if (!def) return;
    earthSide?.leave();
    spacePayload(0);
    const directDubai = intercity && id !== "intercity";
    if (directDubai) {
      earthSide?.world.pauseHangar();
      preloadDubai();
    }
    else {
      earthSide?.world.pauseDubai();
      if(!requestedDubai)releaseGrid();
    }
    try {
      if (directDubai) localStorage.setItem(regionKey, "dubai");
      else if(def.earth || rooftopStart || intercity)localStorage.setItem(regionKey,"new-york");
      else localStorage.removeItem(regionKey);
    } catch { /* Keep playing without a saved preference. */ }
    if (def.earth || rooftopStart || intercity) loadEarth(directDubai?"dubai":rooftopStart || id==="intercity" || id==="m11"?"field":"home");
    homeward = 0;
    holdingOrbitEntry = false;
    entryDir.copy(earth.landing);
    localFrame = surfaceFrame(entryDir, UP);
    picked = null;
    currentId = id;
    setVehicle(def.vehicle ?? "lazarus");
    const spawn = runner.start(def, missionEnv);
    if (runner.stage?.readout?.()?.kind === "land") chase.setRig("lander");
    craft.reset(spawn.position, spawn.lookAt, spawn.velocity);
    if (vehicle === "ranger") {
      ranger.setOrientation(spawn.lookAt.clone().sub(spawn.position), spawn.up ?? new Vector3(0, 1, 0));
      rangerModel.gear = rangerModel.gearTarget = spawn.gear ? 1 : 0;
    } else {
      eva.reset();
      harborDock.reset();
      aboard.reset();
      landPilot.reset(lazRcs);
      rockPilot.set(false, lazRcs);
      rockLand.release();
      collar.extend = collar.target = 0;
      lazRcs.reset(spawn.position, spawn.lookAt, spawn.velocity);
      lazSim.reset();
      const belly = ship.belly!;
      belly.gear = belly.gearTarget = spawn.gear ? 1 : 0;
      belly.ramp = belly.rampTarget = 0;
      weapons.gearDown = !!spawn.gear;
      if (spawn.up) {
        lazRcs.setOrientation(spawn.lookAt.clone().sub(spawn.position), spawn.up);
        flight.quaternion.copy(lazRcs.quaternion);
      }
      if (spawn.docked) {
        harborDock.forceDocked();
        collar.extend = collar.target = 1;
        flight.position.copy(lazRcs.position);
        flight.quaternion.copy(lazRcs.quaternion);
      }
    }
    shipPrev.copy(craft.position);
    weapons.reset(def.combat);
    missiles.reset();
    explosions.clear();
    rockChips.clear();
    hullChips.clear();
    harborChips.clear();
    hullDamage.clear();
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
    audio.launch();
    // This mission's new objects (station, pad, cores…) and the EVA kit compile before the first frame.
    if (!(intercity || rooftopStart || spawn.home)) warm(vehicle === "lazarus" ? [eva.flag.root, collar.root] : []);
    input.requestLock();
    if (id === "burj" || id === "marina") return wakeOnPad(COURTS[id === "burj" ? 0 : 1].name, "F to talk · U for nearby stops · G at a car door");
    if (id === "waterfront") return wakeOnPad("Dubai Marina","C for a clear view · Follow the water to Pier 7 · F at shops");
    if (id === "workday") return wakeOnPad("Dubai  ·  Workday","WASD to walk yourself · Y to follow · [ ] to change commuter");
    if (id === "metro") return wakeOnPad(metro.name,"G to board · F for the airport · V for first person");
    if (id === "gates") return wakeOnPad(gates.name,"Walk to gate A3 · F to board the A380");
    if (id === "patrol" || id === "e11") return wakeOnPad("Nissan Patrol", "WASD to drive · T for cruise assist · V for driver view");
    if (id === "buggy") return wakeOnPad("Dune buggy","Follow the flags · V for driver view · R to recover");
    if (visit) return wakeOnPad(visit.name,"WASD to walk · F to interact · U for nearby stops");
    if (id === "launch") return wakeOnPad("Dubai Marina","W to cast off · A / D to steer · G to moor");
    if (id === "airliner") return wakeOnPad("Emirates A380","T for assisted takeoff · W for manual throttle");
    if (id === "dubai") return wakeOnPad("Dubai", "U to explore · P to land at DXB · I for New York");
    if (id === "intercity") return wakeOnPad("New York to Dubai", "Departure from Idlewild");
    if (rooftopStart) return wakeOnPad("Times Square rooftop flight","Idlewild hangar",true);
    if (spawn.home) return wakeOnPad(def.title, def.code);
    hud.toast(def.title, def.id === "free" ? "Free flight" : def.code, true);
  }

  function overDubai() {
    const position = new Vector3(-1520, 525, 990);
    // Keep the spire just clear of the ship's silhouette in the default chase camera.
    const quaternion = new Quaternion().setFromAxisAngle(UP, Math.atan2(position.x, position.z) + .25);
    goDown({ position, quaternion, velocity: new Vector3() });
  }

  /** Wait for the selected Earth region before starting the flight clock. */
  let homeward = 0;
  function wakeOnPad(title: string, code: string, rooftopStart = false) {
    const court = currentId === "burj" ? COURTS[0] : currentId === "marina" ? COURTS[1] : undefined;
    const visit = gulfVisit(currentId);
    const ride = currentId === "patrol" || currentId === "buggy" || currentId === "e11" || currentId === "launch" || currentId === "airliner" ? currentId : undefined;
    const turn = (homeward = ++wakes), dubai = currentId === "dubai" || !!court || !!visit || !!ride;
    mode = "paused";
    hud.show(false);
    fadeEl.classList.add("wait");
    const t0 = performance.now();
    let gulfReady = false;
    const step = () => {
      if (homeward !== turn) return; // another mission, or back to the menu
      const airfield=rooftopStart || currentId==="intercity" || currentId==="m11";
      loadEarth(dubai?"dubai":airfield?"field":"home"); // again after a failed download
      const w = earthSide?.world;
      if (w) w.hurry = true;
      const status=dubai?"Dubai · Preparing the Gulf coast":airfield?"New York · Preparing Idlewild":`New York · ${Math.round((w?.progress??0)*100)} %`;
      fadeEl.textContent = status+(performance.now()-t0>20000?" · Esc for the menu":"");
      if (!earthSide || (!dubai && !earthSide.ready && !(airfield && w?.fieldReady))) return void setTimeout(step, 12);
      if (dubai && !gulfReady) {
        // Only spawn points on a route need the transit simulation up front.
        const route=currentId==="metro" || currentId==="workday" || ride==="e11" || ride==="patrol";
        void earthSide.prepareDubai(!route).then(() => {gulfReady=true;step();}).catch(error => {
          if (homeward !== turn) return;
          console.error(error);
          toMenu();
          hud.toast("Dubai unavailable", "Select Explore Dubai to retry");
        });
        return;
      }
      homeward = 0;
      fadeEl.classList.remove("wait");
      fadeEl.textContent = "";
      // Nose to the hangar, feet on the concrete.
      const feet = Math.min(...ship.belly!.feet.map((f) => f.y));
      if (dubai) {
        earthSide.setDubai(true);
        if (court || visit || ride) {
          goDown({position:new Vector3(DXB.x, DXB.y-feet+.05, DXB.z), velocity:new Vector3(), quaternion:new Quaternion(), gear:true});
          earthSide.air.settleOnPad();
          earthSide.walkStart = visit ?? court;
          earthSide.startExcursion = ride;
        } else overDubai();
      } else goDown({ position: new Vector3(FIELD.pad.x, FIELD.elevation - feet + 0.05, FIELD.pad.z), velocity: new Vector3(), quaternion: new Quaternion().setFromAxisAngle(UP, Math.PI / 2), gear: true });
      if(rooftopStart || currentId==="m11")earthSide.air.settleOnPad();
      earthSide.startInTransport = rooftopStart;
      shipPrev.copy(craft.position);
      mode = "flying";
      lockGrace = 1.5;
      hud.show(true);
      input.requestLock();
      // Direct starts cut straight to the rendered view. Only actual
      // orbital transitions need the longer whiteout and fade.
      fadeEl.getAnimations().forEach(a => a.cancel());
      wasOnFoot = portraitActive = false;
      arriving = true;
      if (currentId === "intercity") earthSide.connection.start();
      else hud.toast(title, code, true);
    };
    step();
  }
  let arriving = false;
  let wakes = 0;
  addEventListener("keydown", (e) => {
    if (homeward && e.code === "Escape") toMenu();
  });

  function toMenu() {
    homeward = 0;
    arriving=false;
    if(earthSide)earthSide.world.hurry=false;
    fadeEl.classList.remove("wait");
    fadeEl.textContent = "";
    earthSide?.leave();
    spacePayload(0);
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
      if (currentId === "m11" && runner.state === "complete" && onEarth()) {
        currentId = "free";
        runner.start(missionById("free")!, missionEnv);
        endTimer = -1;
        menus.show(null);
        hud.show(true);
        mode = "flying";
        lockGrace = 1.5;
        input.requestLock();
        hud.toast("Café Meridian", "Park, press G to get out, and meet Mara at the striped coffee counter.");
        return;
      }
      const i = MISSIONS.findIndex((m) => m.id === currentId);
      const next = MISSIONS[i + 1];
      if (next) menus.openBriefing(next);
      else menus.show("missions");
    },
    settingsChanged: applySettings,
    briefing: (id) => void (missionById(id)?.earth && loadEarth(id==="m11"?"field":"home")), // the world builds while you read
  });
  applySettings(save.settings);

  canvas.addEventListener("click", () => {
    if (mode === "flying" && !input.locked) input.requestLock();
  });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    fitRatio();
  });

  function finishMission() {
    const def = runner.def!;
    const ok = runner.state === "complete";
    const time = runner.elapsed;
    // A dock or landing the autopilot flew (any part of) earns one star: the stars are for flying it yourself.
    const assisted = ok && ((def.id === "m8" && harborDock.assisted) || (def.id === "m7" && landPilot.assisted));
    const stars = ok ? (assisted ? 1 : starsFor(time, def.par)) : 0;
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
      note: assisted ? `Autopilot-assisted ${def.id === "m8" ? "dock" : "landing"}: one star. Fly it yourself for three.` : undefined,
    });
  }

  /** Mission-scripted hits (Ranger docking / landing): impact speed in m/s. */
  function damage(impact: number) {
    if (impact < 6 || dead) return;
    audio.impact(impact);
    hurt((impact - 6) * 0.5, impact / 60);
  }

  function hurt(points: number, shake: number) {
    if (points <= 0 || dead) return;
    hull -= points;
    lastDamage = time;
    hud.damage();
    chase.addShake(shake);
    if (hull > 0) return;
    crash("Hull breach. The ship broke apart.");
  }

  let lastScrapeFx = 0;
  /**
   * The Lazarus hit something (the Moon, or a rock when `rock` is set) at `vn`
   * m/s into its surface. Damage follows the energy of the hit, so it grows
   * with the square of the speed: brushing a rock at 10 m/s scuffs the paint,
   * ramming one at 60 is half the hull. Then everything a real impact makes:
   * sparks, rock chips and dust from the surface, panels off the hull, and
   * small rocks break if hit hard enough.
   */
  function collide(vn: number, rock: Collider | null) {
    if (vn <= 0 || dead) return;
    const at = flight.contact;
    const n = flight.contactNormal;
    const energy = Math.max(0, vn * vn - 36) / 72 + (vn > 3 ? flight.scrape * 0.03 : 0);
    if (vn > 3 || flight.scrape > 15) {
      audio.impact(Math.max(vn, flight.scrape * 0.4));
      if (time - lastScrapeFx > 0.06) {
        lastScrapeFx = time;
        impacts.spawn(at, n, vn > 25);
        rockChips.spawn(at, n, null, Math.min(18, 2 + Math.round(vn * 0.35)), 5 + vn * 0.6, 0.45 + Math.min(1.2, vn * 0.02), 4);
        explosions.dust(at, n, 1 + vn * 0.15);
      }
    }
    if (energy > 1) hullDamage.add(at, 1.2 + Math.min(3.5, energy * 0.18));
    if (energy > 2.5) hullChips.spawn(at, n, craft.velocity, Math.min(12, 1 + Math.round(energy * 0.4)), 6 + vn * 0.4, 1 + Math.min(1, energy * 0.03), 6);
    hurt(energy, Math.min(1.2, vn / 50));
    // Rocks break when rammed hard enough; shards take a dent.
    if (rock && vn > 18 && debris.damage(rock, Math.ceil(vn / 12), debris.group.worldToLocal(chipDir.copy(at)))) {
      kills++;
      runner.onRockDestroyed(rock);
    }
  }

  /** Lose the craft: explosion, then fail the mission (or respawn in free flight). */
  function crash(reason: string) {
    if (dead) return;
    if (import.meta.env.DEV) (window as unknown as { __lastCrash: string }).__lastCrash = reason; // test scripts read why
    hull = 0;
    dead = true;
    model.root.visible = false;
    const up = craft.position.clone().normalize();
    if (onEarth()) earthSide!.explode();
    else for (let i = 0; i < 3; i++) impacts.spawn(craft.position, up, true);
    audio.explosion();
    chase.addShake(1.2);
    if (runner.isFreeFlight && onEarth()) {
      hud.toast("Ship lost", reason);
      setTimeout(() => mode === "flying" && onEarth() && respawnInAir(), 2600);
    } else if (runner.isFreeFlight) {
      hud.toast("Hull breach", "Respawning");
      setTimeout(() => mode === "flying" && launch("free"), 2200);
    } else {
      runner.fail(reason);
    }
  }

  /** Free flight on the Earth starts again in the air off the coast, not back at the Moon. */
  function respawnInAir() {
    hull = 100;
    dead = false;
    hullDamage.clear();
    ship.root.visible = true;
    earthSide!.connection.reset();
    if (earthSide!.world.inDubai) overDubai();
    else goDown({ position: new Vector3(-9500, 3200, 15000), velocity: new Vector3(40, 0, -230) });
    fade();
  }

  if (import.meta.env.DEV) {
    Object.assign(window, {
      __saad: { get earthSide() { return earthSide; }, earth, loadEarth, goDown, terrainPatch, lazRcs, lazSim, eva, base, harbor, harborDock, aboard, dockPilot, landPilot, collar, get lazMode() { return lazMode; }, flight, camera, scene, moonShape, renderer, composer, weapons, debris, runner, menus, input, launch, ship, ranger, rangerModel, chase, audio, sky, reflections, adaptive, missiles, explosions, rockTarget, impacts, rockChips, hullChips, hullDamage, harborDamage, scars, rockLand, rockPilot, get lazBinding() { return lazBinding; }, get craft() { return craft; } },
    });
    // Dev-only helpers: ?autostart | ?mission=m2, plus &demo &pos=x,y,z &view=1 &cruise
    const params = new URLSearchParams(location.search);
    const mission = params.get("mission") ?? (params.has("autostart") ? "free" : null);
    if (mission) {
      devActive = true;
      requestAnimationFrame(() => launch(mission));
    }
    // ?earth=x,y,z,speed,gear: start on the Earth, flying north (y may be 0 for "on the ground here").
    const down = params.get("earth");
    if (down !== null) {
      const [x, y, z, v, gear] = down.split(",").map(Number);
      const wait = () => {
        loadEarth();
        if (earthSide) earthSide.world.hurry = true;
        if (!earthSide?.ready || mode !== "flying") return void setTimeout(wait, 50);
        goDown(down ? { position: new Vector3(x, y, z), velocity: new Vector3(0, 0, -(v || 0)), gear: !!gear } : undefined);
      };
      wait();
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
    // ?bench: window.__bench(n) runs n frames back to back and times each phase (GPU included, via a blocking readPixels).
    Object.assign(window, {
      __bench: (n = 240) => {
        const gl = renderer.getContext();
        const px = new Uint8Array(4);
        const names = ["sim", "shadows", "reflections", "hud", "render+gpu"];
        const rows: number[][] = [];
        renderer.info.autoReset = false;
        for (let i = 0; i < n + 30; i++) {
          renderer.info.reset();
          const t: number[] = [performance.now()];
          tick(1 / 60, false);
          t.push(performance.now());
          render(1 / 60, t);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          t.push(performance.now());
          if (i >= 30) rows.push(t.slice(1).map((x, k) => x - t[k]));
        }
        const stat = (xs: number[]) => {
          const a = [...xs].sort((p, q) => p - q);
          return { med: +a[a.length >> 1].toFixed(2), p95: +a[Math.floor(a.length * 0.95)].toFixed(2) };
        };
        const out: Record<string, unknown> = {};
        names.forEach((nm, k) => (out[nm] = stat(rows.map((r) => r[k]))));
        out.total = stat(rows.map((r) => r.reduce((p, q) => p + q, 0)));
        const info = renderer.info;
        info.autoReset = true;
        out.calls = info.render.calls;
        out.triangles = info.render.triangles;
        out.programs = info.programs?.length;
        out.geometries = info.memory.geometries;
        out.textures = info.memory.textures;
        out.px = [renderer.domElement.width, renderer.domElement.height];
        return out;
      },
    });
    // ?bench: __quality({ ratio, msaa, godRaysScale }) tries a render-quality combination live.
    Object.assign(window, {
      __quality: (q: { ratio?: number; msaa?: number; godRaysScale?: number }) => {
        if (q.ratio !== undefined) {
          renderer.setPixelRatio(q.ratio);
          composer.setSize(innerWidth, innerHeight);
        }
        composer.setQuality(q);
      },
    });
    // ?bench: window.__ablate(name, on) switches one cost centre on/off, to find what the GPU time is spent on.
    const ablated = new Set<string>();
    Object.assign(window, {
      __ablate: (name: string, on: boolean) => {
        if (on) ablated.delete(name);
        else ablated.add(name);
        const vis: Record<string, { visible: boolean }> = { moon: moon.mesh, earth: earth.group, sky: sky.group, debris: debris.group, ship: model.root, dust: dust.object, patch: terrainPatch.mesh };
        if (vis[name]) vis[name].visible = on;
        if (name === "msaa") composer.multisampling = on ? 4 : 0;
        if (name === "rt") rtUniforms.rtEnabled.value = on ? 1 : 0;
        if (name === "reflections") reflections.enabled = on;
        if (name === "godrays" || name === "bloom") {
          const fx = composer.fx;
          composer.removePass(fx.pass);
          fx.pass = new EffectPass(camera, ...[ablated.has("godrays") ? null : fx.godRays, ablated.has("bloom") ? null : fx.bloom, fx.tone, fx.vignette].filter((e) => e !== null));
          composer.addPass(fx.pass);
        }
        if (name === "station") scene.traverse((o) => o.userData.station && (o.visible = on));
      },
    });
    // ?bench: __compare(apply, revert) renders the same frame twice (no time passes) and diffs the pixels.
    Object.assign(window, {
      __compare: (apply: () => void, revert: () => void) => {
        const grab = () => {
          composer.render(0);
          const c = document.createElement("canvas");
          c.width = canvas.width;
          c.height = canvas.height;
          const g = c.getContext("2d")!;
          g.drawImage(canvas, 0, 0);
          return g.getImageData(0, 0, c.width, c.height).data;
        };
        const a = grab();
        apply();
        const b = grab();
        revert();
        let sum = 0, max = 0, over2 = 0;
        for (let i = 0; i < a.length; i += 4) {
          for (let k = 0; k < 3; k++) {
            const d = Math.abs(a[i + k] - b[i + k]);
            sum += d;
            if (d > max) max = d;
            if (d > 2) over2++;
          }
        }
        const n = (a.length / 4) * 3;
        return { meanAbs: +(sum / n).toFixed(3), max, pctOver2: +((over2 / n) * 100).toFixed(3) };
      },
      __skyCompare: () => {
        const baked = sky.backdrop.material;
        return (window as unknown as { __compare: (a: () => void, b: () => void) => unknown }).__compare(
          () => (sky.backdrop.material = sky.procedural!),
          () => (sky.backdrop.material = baked),
        );
      },
    });
    if (params.has("audiocheck")) import("./dev/audioCheck").then((m) => Object.assign(window, { __audioCheck: m.audioCheck }));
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
  const ZERO = new Vector3();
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

  /**
   * Shader warm-up. three compiles a material's shader the first time it is
   * drawn, synchronously, which freezes that frame for 50–120 ms (the station
   * alone has a dozen materials). compileAsync builds every program up front
   * using KHR_parallel_shader_compile, so the driver compiles off the main
   * thread; meanwhile the loop simply holds the last frame. It is pointed at
   * the composer's HDR buffer because the program variant depends on the
   * render target (tone mapping, colour space): compiling against the screen
   * would build the wrong ones. Hidden objects are briefly shown so they count.
   */
  let warming = 0;
  function warm(hidden: Object3D[] = []) {
    const shown = hidden.filter((o) => !o.visible);
    for (const o of shown) o.visible = true;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.inputBuffer);
    const compiled = renderer.compileAsync(scene, camera, scene);
    renderer.setRenderTarget(prev);
    for (const o of shown) o.visible = false;
    warming++;
    const done = () => void (warming = Math.max(0, warming - 1));
    // Never hold the game for more than 1.5 s, whatever the driver does.
    Promise.race([compiled, new Promise((r) => setTimeout(r, 1500))]).then(done, done);
  }
  // Keep the menu interactive while the shared sky and the city compile.
  // The opening artwork is already cached by the landing page. Don't run a
  // six-sided orbit reflection and full post stack for a quick city pick.
  let opening = import.meta.env.PROD, openingArt = opening;
  if (opening) {
    void composer.prepareFinishingPasses().catch(()=>{}); // can still link on first draw
    canvas.classList.add("opening");
    setTimeout(() => {
      opening = false;
      if (mode === "menu" && !homeward) warm([rangerModel.root]);
    }, 1250);
  } else warm([rangerModel.root]);
  // Both destinations use the same atmosphere and animated player. Let
  // their preparation overlap the very first menu frames.
  if(import.meta.env.PROD && mayPrepare && !document.hidden && matchMedia("(pointer:fine)").matches) {
    if(lastRegion==="new-york" && fastLink)loadEarth("field");
    else loadEarth("menu");
  }

  /** Dev: CPU-side frames over 34 ms (two missed vsyncs), with what was happening: shader compiles show up here. */
  const hitches: [string, number][] = [];
  if (import.meta.env.DEV) Object.assign(window, { __hitches: hitches });
  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000); // clamp: no huge jumps after a tab switch
    pumpTextures(renderer);
    // The Idlewild loading screen is opaque. Give the GPU to the terrain bake until the pad is ready.
    if (homeward) {
      last = now;
      input.endFrame(dt);
      return void requestAnimationFrame(frame);
    }
    if (adaptiveOn && (place === "space" || (adaptiveEarth && mode === "flying")) && warming === 0 && warp === 1) adaptive.sample(now - last);
    last = now;
    if (!onEarth() && (warming > 0 || (opening && mode === "menu"))) return void requestAnimationFrame(frame);
    const t0 = import.meta.env.DEV ? performance.now() : 0;
    if (onEarth() !== (place === "earth")) {
      place = onEarth() ? "earth" : "space";
      fitRatio();
    }
    // Dev ?warp=N: N fixed physics steps per drawn frame, for scripted verification.
    for (let i = 1; i < warp; i++) tick(1 / 60, false);
    tick(dt, true);
    if (import.meta.env.DEV) {
      const d = performance.now() - t0;
      if (d > 34) hitches.push([`${mode}:${runner.def?.id ?? "-"}@${time.toFixed(1)}`, Math.round(d)]);
    }
    requestAnimationFrame(frame);
  }

  function tick(dt: number, draw: boolean) {
    time += dt;

    if (!onEarth()) {
      debris.update(dt, time);
      debris.group.updateMatrixWorld(true);
    }

    // Pointer lock lost mid-flight (Esc) → pause menu.
    if (mode === "flying" && !devActive && endTimer < 0) {
      if (input.locked) lockGrace = 0;
      else if ((lockGrace -= dt) <= 0) {
        mode = "paused";
        menus.show("pause");
      }
    }
    if (demo) demo();
    // Dev: a per-frame hook for scripted test pilots (they drive `input` like a player).
    if (import.meta.env.DEV) (window as unknown as { __devTick?: (dt: number) => void }).__devTick?.(dt);
    const active = mode === "flying" && (input.locked || devActive) && !dead;
    if (mode === "flying") {
      // V: first ↔ third person (ship, moonwalk or station). N: the next third-person shot.
      const driving = onEarth() && (earthSide!.walk.driving || !!earthSide!.walk.excursion || earthSide!.walk.state === "helicopter"); // ground vehicles and the H4 own their cameras
      if (input.justPressed("KeyV") && !aboard.inside && !driving) {
        const a = walker();
        if (a) {
          a.firstPerson = !a.firstPerson;
          a.camPitch = a.firstPerson ? 0.08 : 0.32;
          hud.toast(a.firstPerson ? "First person" : "Third person");
        } else hud.toast(chase.firstPerson ? "Third person" : "First person", chase.togglePerson());
      }
      if (input.justPressed("KeyN") && !walker() && !aboard.inside && !driving) hud.toast("Third person", chase.cycleView());
      if (input.justPressed("KeyM")) audio.toggleMute();
      if (onEarth()) earthKeys(active);
      else spaceKeys(active);
    }
    if (onEarth()) return earthTick(dt, draw, active);
    spaceTick(dt, draw, active);
  }

  function spaceKeys(active: boolean) {
      if (active && runner.isFreeFlight && vehicle === "lazarus" && craft === flight && !harborDock.engaged && !eva.active && !aboard.inside) {
        if (input.justPressed("KeyO")) {
          if (flight.orbit.active) {
            flight.orbit.stop();
            holdingOrbitEntry = false;
            hud.toast("Orbital flight released", "Flight assist active", false);
          } else if (flight.orbit.start(flight.position, flight.velocity, flight.forward(tmp), flight.thrustAuthority)) {
            hud.toast("Orbital insertion burn", "Building tangential speed · use thrust to take over", false);
          } else hud.toast("Orbit insertion unavailable", "Approach to 4.3–52 km above Earth with room to slow down", false);
        }
        if (input.justPressed("KeyU") && headedForEarth()) {
          if (earthSide?.cargo.attached) hud.toast("Car aboard", `Unload it in ${boundFor()} before changing cities`);
          else {
            if (earthSide?.gulf === "failed") earthSide.gulf = "none";
            picked = boundFor() === "Dubai" ? "New York" : "Dubai";
            hud.toast(picked, "Dive into the atmosphere to go there");
          }
        }
        if (input.justPressed("KeyB") && flight.orbit.deorbit())
          hud.toast("Retrograde burn", "Lowering periapsis into the atmosphere", false);
      }
      if (input.justPressed("Tab")) navMap.toggle();
      for (const n of [1, 2, 3] as WeaponGroup[]) {
        if (active && vehicle === "lazarus" && input.justPressed(`Digit${n}`) && weapons.group !== n) {
          weapons.group = n;
          hud.toast(GROUP_NAMES[n], n === 1 ? "Nose cannons on the reticle" : n === 2 ? "Turrets pick their own targets" : "Every gun on the reticle or lock");
          audio.ui("click");
        }
      }
      // L: landing gear (and, near the Moon, landing mode). Not while sitting on it.
      // L: the landing gear, and only the gear. Landing mode follows by itself if there's something to land on.
      if (active && vehicle === "lazarus" && input.justPressed("KeyL") && landedAny() && !eva.active) hud.toast("Gear stays down on the ground", "Hold Space to lift off first");
      else if (active && vehicle === "lazarus" && input.justPressed("KeyL") && !eva.active) {
        const belly = ship.belly!;
        if (belly.gearTarget < 0.5 && craft.speed > GEAR_LIMIT) hud.toast("Too fast for the gear", `Slow below ${GEAR_LIMIT} m/s`);
        else {
          belly.gearTarget = belly.gearTarget > 0.5 ? 0 : 1;
          weapons.gearDown = belly.gearTarget > 0.5;
          if (belly.gearTarget > 0.5 && !harborDock.engaged) {
            const alt = craft.position.length() - moonShape.surfaceRadius(tmp.copy(craft.position).normalize());
            if (alt >= 3000 && !rockLand.nearest(craft.position)) hud.toast("Gear down", "Nothing to land on within reach · flying as usual · guns safe", false);
          }
          audio.ui("click");
        }
      }
      // Y: level hold in landing mode (the horizon on the Moon, the ground under you on a rock).
      if (active && vehicle === "lazarus" && input.justPressed("KeyY") && lazMode === "rcs" && lazBinding !== "harbor" && !landedAny()) {
        levelPref = !levelPref;
        lazRcs.levelHold = levelPref;
        hud.toast(levelPref ? "Level hold on" : "Level hold off", levelPref ? (lazBinding === "rock" ? "Held square to the rock's surface" : "Held level with the horizon") : "Attitude is all yours", false);
        audio.ui("click");
      }
      // K: call Harbor (clearance), abort, or undock. P (docking): the autopilot.
      if (active && vehicle === "lazarus" && input.justPressed("KeyK") && !eva.active && !lazSim.landed) {
        if (aboard.inside) hud.toast("Crew aboard Harbor", "Float back to the IDA hatch first");
        else harborDock.request();
      }
      if (active && vehicle === "lazarus" && harborDock.engaged && input.justPressed("KeyP")) {
        harborDock.setAutopilot(!harborDock.autopilot);
        if (harborDock.autopilot) input.stick.x = input.stick.y = 0;
        hud.toast(harborDock.autopilot ? "Docking autopilot" : "Manual control", harborDock.autopilot ? "Flying the procedure · any input takes over" : "");
        audio.ui("click");
      }
      // P: the autopilot for wherever you are. Near a big asteroid: match it and set down on it.
      // Low over the Moon: gear down, landing mode, onto the base pad. Docking has its own (above).
      if (active && vehicle === "lazarus" && !harborDock.engaged && !landedAny() && !eva.active && input.justPressed("KeyP")) {
        const alt = craft.position.length() - moonShape.surfaceRadius(tmp.copy(craft.position).normalize());
        const rock = rockLand.nearest(craft.position);
        if (landPilot.engaged || rockPilot.engaged) {
          landPilot.set(false, lazRcs);
          rockPilot.set(false, lazRcs);
          hud.toast("Manual control", "Autopilot off");
        } else if (rock && rock.gap < alt) {
          ship.belly!.gearTarget = 1;
          weapons.gearDown = true;
          rockPilot.set(true, lazRcs);
          input.stick.x = input.stick.y = 0;
          hud.toast("Asteroid autopilot", "Matching its drift · setting down under you · any input takes over");
        } else if (alt < 2900) {
          ship.belly!.gearTarget = 1;
          weapons.gearDown = true;
          landPilot.set(true, lazRcs);
          input.stick.x = input.stick.y = 0;
          hud.toast("Landing autopilot", "Flying to Tranquility Base · any input takes over");
        } else hud.toast("Autopilot", "Nothing to land on here · under 3 km over the Moon, near a big asteroid, or call Harbor (K)");
        audio.ui("click");
      }
      if (active && input.justPressed("KeyG")) {
        if (vehicle === "lazarus") {
          // Down and settled: G opens the ramp and you climb out. On foot, the EVA handles G.
          if (rockLand.landed) hud.toast("No EVA on a drifting rock", "Nothing to tether to · land on the Moon to walk");
          else if (lazSim.landed) {
            if (lazSim.settle > 1 && !eva.active) eva.exit();
          } else if (harborDock.docked) aboard.board();
          else weapons.toggle();
        }
        else if (!ranger.locked) rangerModel.gearTarget = rangerModel.gearTarget > 0.5 ? 0 : 1;
      }
  }

  function spaceTick(dt: number, draw: boolean, active: boolean) {
    // Aboard Harbor: the crew member moves; the ship stays on the hooks.
    if (aboard.inside) aboard.update(active ? dt : 0, active ? input : null);
    else if (harborDock.engaged) aboard.expect(harborDock.docked);

    let altitude = 0;
    let nearest = Infinity;
    if (active && eva.active) {
      // On foot: the ship sits locked on its gear; the astronaut moves.
      eva.update(dt, input, time);
      altitude = craft.position.length() - moonShape.surfaceRadius(tmp.copy(craft.position).normalize());
    } else if (active) {
      flight.speedScale = 1 + 0.25 * (1 - weapons.deployT); // folded wings: faster boost
      // Clear space opens the boost up (the Earth is 118 km away): the more room there is in every direction,
      // the faster it runs, so it eases off by itself as anything gets near.
      const room = Math.min(lastAltitude, lastNearest, craft.position.distanceTo(harbor.root.position) - 300, craft.position.distanceTo(earth.center) - earth.radius);
      flight.boostCap = Math.max(SHIP.maxBoostSpeed, Math.min(4500, room * 0.35));
      let controls: InputT = input;
      if (autopilot && vehicle === "ranger") {
        autopilot.step();
        controls = autopilot.input;
      }
      // Landing mode engages with the gear coming down under 3 km (and stays to 3.6 km); docking mode with Harbor's clearance.
      if (vehicle === "lazarus") {
        const alt = craft.position.length() - moonShape.surfaceRadius(tmp.copy(craft.position).normalize());
        const down = ship.belly!.gearTarget > 0.5;
        // What we'd land on: a big asteroid if its surface is nearer than the Moon's (gear down only).
        if (!rockLand.landed && !harborDock.engaged) {
          // Stay with the rock we're flying relative to while it's alive, in range and nearer than
          // the Moon (its gap measured on the real mesh); only then look for another.
          const cur = rockLand.target;
          let rock: typeof cur = null;
          if (down && cur && cur.alive && rockLand.read.alt < ROCK_RANGE * 1.25 && rockLand.read.alt < alt) rock = cur;
          else if (down) {
            const near = rockLand.nearest(craft.position);
            rock = near && near.gap < alt ? near.c : null;
          }
          if (rock !== rockLand.target) {
            if (rock) rockLand.target = rock;
            else rockLand.release();
            lazBinding = null; // re-point gravity, brake and "up"
          }
        }
        setLazMode(harborDock.engaged || landedAny() || rockLand.target || (down && alt < (lazMode === "rcs" ? 3600 : 3000)) ? "rcs" : "flight");
        if (lazMode === "rcs") bindLazRcs();
        if (harborDock.autopilot) {
          if (DockAutopilot.override(input)) {
            harborDock.setAutopilot(false);
            hud.toast("Manual control", "Autopilot off");
          } else dockPilot.step(harborDock, lazRcs);
        }
        if (rockPilot.engaged) {
          if (lazBinding !== "rock" || rockLand.landed || lazMode !== "rcs") rockPilot.set(false, lazRcs);
          else if (DockAutopilot.override(input)) {
            rockPilot.set(false, lazRcs);
            hud.toast("Manual control", "Autopilot off");
          } else rockPilot.step(rockLand, lazRcs);
        }
        if (landPilot.engaged) {
          if (harborDock.engaged || lazSim.landed || lazMode !== "rcs" || lazBinding !== "moon") landPilot.set(false, lazRcs);
          else if (DockAutopilot.override(input)) {
            landPilot.set(false, lazRcs);
            hud.toast("Manual control", "Autopilot off");
          } else landPilot.step(lazSim, lazRcs, moonShape);
        }
      }
      const wasInserting = flight.orbit.phase === "insertion";
      if (!aboard.inside && !holdingOrbitEntry) craft.update(dt, controls);
      if (wasInserting && flight.orbit.phase === "coast") hud.toast("Orbital coast", "B deorbit  ·  O flight assist", false);
      if (vehicle === "lazarus") harborDock.update(dt, craft);
      if (vehicle === "lazarus" && lazMode === "rcs") {
        if (lazBinding === "rock") rockLand.update(dt);
        else if (!harborDock.engaged) lazSim.update({ dt, time, shipPrev, shipPos: craft.position });
        // Mirror into the arcade model so everything that reads it (guns, missiles, menus) stays in step.
        flight.position.copy(lazRcs.position);
        flight.quaternion.copy(lazRcs.quaternion);
        flight.velocity.copy(lazRcs.velocity);
      }

      // Collide with the moon's real surface (same height function as the mesh).
      const d = craft.position.length();
      tmp.copy(craft.position).divideScalar(d);
      const surface = moonShape.surfaceRadius(tmp);
      altitude = d - surface;
      if (vehicle === "ranger") {
        // The Ranger touches down on its gear (game/landing.ts judges that);
        // its hull reaching the ground means it flew in.
        if (d < surface + 1.5) crash("Flew into the Moon.");
      } else if (lazMode === "rcs") {
        // On the gear: the landing judge handles contact; only the hull ploughing in is fatal.
        if (d < surface + 1) crash("Flew into the Moon.");
      } else if (d < surface + SHIP.radius) {
        worldCenter.set(0, 0, 0);
        collide(craft.resolveSphere(worldCenter, surface), null);
      }
      nearest = altitude - craft.radius;

      // Debris: test in the debris group's local space (it only rotates).
      const local = debris.group.worldToLocal(tmp.copy(craft.position));
      for (const c of debris.colliders) {
        if (!c.alive) continue;
        // Parked on a rock: riding it, not flying into its neighbours.
        if (rockLand.landed) break;
        // The rock we're landing on: its own judge handles contact, on the real surface.
        if (c === rockLand.target && lazMode === "rcs") continue;
        // Pieces still flying apart from a break: they separate before they can hit anything.
        if (debris.fresh(c)) continue;
        const gap = local.distanceTo(c.local) - c.radius - craft.radius;
        if (gap < nearest) nearest = gap;
        if (gap < 0) {
          debris.group.localToWorld(worldCenter.copy(c.local));
          // The rocks drift with the field: what hurts is the closing speed, not the ship's own.
          debris.velocityAt(c, rockVel);
          craft.velocity.sub(rockVel);
          const vn = craft.resolveSphere(worldCenter, c.radius);
          craft.velocity.add(rockVel);
          if (craft === flight) collide(vn, c);
          else damage(vn);
        }
      }
      const earthAlt = craft.position.distanceTo(earth.center) - earth.radius;
      if (vehicle === "lazarus" && earthAlt < 75000) {
        approachEarth(dt, earthAlt);
        if (onEarth()) return void input.endFrame(dt);
      } else {
        if (flight.orbit.active) flight.orbit.stop();
        earthSide?.calm();
        craft.resolveSphere(earth.center, earth.radius * 1.3);
      }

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
    if (vehicle === "lazarus" && lazMode === "rcs") {
      // Precision flying: drawn exactly where the physics says, jets shown as lean.
      ship.root.quaternion.copy(lazRcs.quaternion);
      const r = lazRcs.locked ? ZERO : lazRcs.rcsLinear;
      const w = lazRcs.locked ? ZERO : lazRcs.rcsAngular;
      ship.update(time, dt, idle ? 0.45 : lazRcs.throttle, lazRcs.boosting, { pitch: w.x * 0.4, yaw: w.y * 0.4, roll: w.z * 0.4, lift: r.y, strafe: r.x });
    } else if (vehicle === "lazarus") {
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
    }
    base.update(time, lazSim.landed);
    harbor.update(time, mode === "paused" ? 0 : dt, camera.position);
    collar.target = vehicle === "lazarus" && harborDock.engaged ? 1 : 0;
    collar.update(mode === "paused" ? 0 : dt);
    const guns = vehicle === "lazarus" && active && lazMode === "flight";
    weapons.update(guns ? dt : 0, guns && (input.fireHeld || input.down("KeyX")), flight, missiles.lockPosition());
    impacts.update(mode === "paused" ? 0 : dt);
    rockChips.update(mode === "paused" ? 0 : dt);
    hullChips.update(mode === "paused" ? 0 : dt);
    harborChips.update(mode === "paused" ? 0 : dt);
    harborDamage.update(mode === "paused" ? 0 : dt);
    scars.update(mode === "paused" ? 0 : dt);
    if (guns && (input.justPressed("Mouse2") || input.justPressed("KeyZ"))) missiles.trigger();
    missiles.update(mode === "paused" ? 0 : dt, flight, camera, guns);

    missionTick(dt, active);

    if (aboard.floating && mode !== "menu") {
      aboard.cameraPose(camera);
      wasOnFoot = true; // back in the seat: cut, don't glide
    } else if (eva.onFoot && mode !== "menu") {
      // EVA camera: orbit the astronaut. Cut in from the chase camera (a glide from behind the
      // ship to under its belly would pass through the hull), then ease between EVA shots.
      eva.cameraPose(evaCam);
      // Indoors the walls are a metre away: a near plane for rooms, not for landscapes.
      followOnFoot(dt, eva.inHab ? 0.05 : 1);
    } else if (mode === "flying" || mode === "paused") {
      // Alt + mouse: look around the cockpit, or swing the chase shot around the ship.
      if (input.freeLook && mode === "flying") chase.lookAround(input.look.x, input.look.y);
      // Back aboard: cut straight to the chase position (a large step settles its springs).
      chase.update(mode === "paused" ? 0 : wasOnFoot ? 10 : dt, craft);
      wasOnFoot = false;
    }
    else chase.updateAttract(dt, flight);
    seatView();
    devPhoto();

    explosions.update(mode === "paused" ? 0 : dt, camera);
    sky.update(camera, time);
    earth.update(time, dt);
    moon.material.userData.uniforms.uTime.value = time;
    {
      const walker = eva.onFoot;
      const focus = walker ? eva.astro.position : craft.position;
      const v = walker ? eva.astro.velocity : craft.velocity;
      patchDir.copy(focus).normalize();
      const alt = focus.length() - moonShape.surfaceRadius(patchDir);
      const hs = Math.sqrt(Math.max(0, v.lengthSq() - v.dot(patchDir) ** 2));
      terrainPatch.update(focus, alt, hs, mode === "paused" ? 1 : 2);
    }
    dust.update(camera, relativeVelocity(relVel));
    soundFrame(dt, active, nearest);

    input.endFrame(dt);
    lastAltitude = altitude;
    lastNearest = nearest;
    if (draw) render(dt);
  }

  /** Ease the camera to `evaCam` (a cut on the first frame outside). */
  function followOnFoot(dt: number, near: number, fov = camera.fov) {
    const k = mode === "paused" ? 0 : wasOnFoot ? 1 - Math.exp(-7 * dt) : 1;
    wasOnFoot = true;
    camera.position.lerp(evaCam.position, k);
    camera.quaternion.slerp(evaCam.quaternion, k);
    camera.up.copy(evaCam.up);
    if (camera.near !== near || camera.fov !== fov) {
      camera.near = near;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  /** The mission's own clock and rules, wherever it's flown. */
  function missionTick(dt: number, active: boolean) {
    if (mode !== "flying") return;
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

  /** What's drawn of the pilot and the flight deck, for the current point of view. */
  function seatView() {
    // First person: hide the pilot in the seat (the camera is their head), or the helmet on foot.
    if (ship.crew) {
      const seated = !eva.active && !(onEarth() && earthSide!.walk.active);
      // First person in the Lazarus: the detailed flight deck, and the pilot's own body in it
      // (arms on the controls, knees, boots) with the head hidden (the camera is their eyes).
      const deck = seated && vehicle === "lazarus" && chase.firstPerson && mode !== "menu" && !aboard.inside;
      if (cockpit) {
        if (!deck && cockpit.active) seatedPose(ship.crew);
        cockpit.setActive(deck);
        // The flight deck's own screens show what the HTML panels would: hide those.
        hudRoot.classList.toggle("cockpit", deck);
        ship.flightDeck!(deck);
      }
      // Home, he takes the suit off and walks out as himself: nobody is left in the seat.
      const out = onEarth() && earthSide!.walk;
      ship.crew.root.visible = !out || !out.active || out.state === "exiting";
      ship.crew.bones.neck.visible = !walker()?.firstPerson && !deck;
    }
  }

  function devPhoto() {
    // Dev: __photo(azimuth°, elevation°, distance) parks the camera around the craft, in its own frame.
    if (import.meta.env.DEV && photoLocal) {
      // __photoLocal([x,y,z], [tx,ty,tz]): camera and target in the craft's own frame.
      const [pp, tt] = photoLocal;
      camera.position.set(pp[0], pp[1], pp[2]).applyQuaternion(craft.quaternion).add(craft.position);
      camera.up.set(0, 1, 0).applyQuaternion(craft.quaternion);
      camera.lookAt(tmp.set(tt[0], tt[1], tt[2]).applyQuaternion(craft.quaternion).add(craft.position));
    } else if (import.meta.env.DEV && photo) {
      const [az, el, d] = photo.map((v, i) => (i < 2 ? (v * Math.PI) / 180 : v));
      tmp.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(d).applyQuaternion(craft.quaternion);
      camera.position.copy(craft.position).add(tmp);
      camera.up.set(0, 1, 0).applyQuaternion(craft.quaternion);
      camera.lookAt(craft.position);
    }
  }

  function soundFrame(dt: number, active: boolean, nearest: number) {
    const rcs = rcsCraft();
    const jets = !!rcs && active && !rcs.locked;
    const lm = landerModel();
    audio.frame({
      dt,
      mode,
      active,
      vehicle,
      listener: aboard.inside ? "station" : eva.active || (onEarth() && earthSide!.walk.active) ? "outside" : "cockpit",
      throttle: craft.throttle,
      boosting: craft.boosting,
      manoeuvre: vehicle === "lazarus" && active ? Math.hypot(flight.strafeInput, flight.liftInput) : 0,
      rcs: !!rcs,
      rcsLinear: jets ? rcs.rcsLinear : ZERO,
      rcsAngular: jets ? rcs.rcsAngular : ZERO,
      turnRate: craft.angular.length(),
      rcsFuel: rcs?.rcsFuel ?? 1,
      mainFuel: rcs?.mainFuel ?? 1,
      gear: lm.gear,
      gearTarget: lm.gearTarget,
      deploy: weapons.deployT,
      overheated: weapons.overheated,
      readout: (mode === "flying" && currentReadout()) || undefined,
      hull,
      nearest,
      speed: rcs ? relativeVelocity(relVel).length() : craft.speed,
      mission: !runner.isFreeFlight,
    });
  }

  function earthKeys(active: boolean) {
    if (!active) return;
    const { air, tele, walk } = earthSide!;
    if (walk.active) return; // on foot: the walk has the keys
    const { connection, cargo } = earthSide!;
    if (connection.phase === "cruise") return;
    if (input.justPressed("KeyI") && !connection.busy) {
      if (!runner.isFreeFlight) hud.toast("Intercity flight", "Available in Free flight after the mission");
      else if (!cargo.flightReady || cargo.attached) hud.toast("Departure held", "Unload the car and seal the lift before changing cities");
      else connection.start();
      return;
    }
    if (input.justPressed("KeyG") && !connection.busy) {
      if (tele.afloat) walk.exit(true);
      else if (!tele.landed) hud.toast("Not up here", "Land or settle on water to step outside");
      else walk.exit();
    }
    if (input.justPressed("KeyL") && !connection.busy) {
      const belly = ship.belly!;
      if (tele.landed && belly.gearTarget > 0.5) hud.toast("Gear stays down on the ground", "Hold Space to lift off first");
      else if (belly.gearTarget < 0.5 && tele.airspeed > GEAR_LIMIT) hud.toast("Too fast for the gear", `Slow below ${GEAR_LIMIT} m/s`);
      else belly.gearTarget = belly.gearTarget > 0.5 ? 0 : 1;
      audio.ui("click");
    }
    if (input.justPressed("KeyP") && connection.busy) air.autopilot = "off";
    else if (input.justPressed("KeyP") && !tele.landed) {
      input.stick.x = input.stick.y = 0;
      if (air.autopilot === "off") hud.toast("Landing", `${air.land()} · any input takes over`);
      else {
        air.autopilot = "off";
        hud.toast("Manual control", "Autopilot off");
      }
      audio.ui("click");
    } else if (air.autopilot !== "off" && (input.down(...FLY_KEYS) || (!input.freeLook && Math.hypot(input.look.x, input.look.y) > 0.05) || Math.hypot(input.pad.x, input.pad.y) > .2)) {
      air.autopilot = "off";
      hud.toast("Manual control", "Autopilot off");
    }
  }

  /** Any of these takes the ship back from the autopilot in the air (a nudge of the mouse doesn't). */
  const FLY_KEYS = ["KeyW", "KeyS", "KeyA", "KeyD", "KeyQ", "KeyE", "KeyB", "KeyT", "Space", "KeyC", "ShiftLeft", "ShiftRight", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

  /** One step on the Earth: the session flies, the game keeps score. */
  function earthTick(dt: number, draw: boolean, active: boolean) {
    const e = earthSide!;
    const sim = mode === "paused" ? 0 : dt;
    e.tick(sim, time, input, active, hull);
    if (!onEarth()) return void input.endFrame(dt); // climbed out
    if (active) {
      if (time - lastDamage > 5) hull = Math.min(100, hull + 4 * dt);
      if (hull < 30 && !dead && time - lastAlarm > 1.2) {
        lastAlarm = time;
        audio.alarm();
      }
    }
    const { air, tele } = e;
    ship.root.position.copy(air.position);
    ship.root.quaternion.copy(air.quaternion);
    ship.update(time, dt, air.throttle, air.boosting, {
      pitch: air.angular.x / SHIP.pitchRate,
      yaw: air.angular.y / SHIP.yawRate,
      roll: air.angular.z / SHIP.rollRate,
      lift: Math.max(air.liftInput, tele.hover),
      strafe: air.strafeInput,
    });
    collar.target = 0;
    collar.update(sim);
    hullChips.update(sim);
    missionTick(dt, active);
    // The mouse on foot or at the wheel isn't a hand on the ship's stick: she'd start turning as you take off.
    if (e.walk.driving || e.walk.onFoot) input.stick.x = input.stick.y = 0;
    if (e.walk.excursion && mode !== "menu") {
      e.walk.excursion.camera(camera,sim);
      wasOnFoot = true;
    } else if (e.walk.state === "helicopter" && mode !== "menu") {
      e.helicopter.camera(camera,sim);
      wasOnFoot = true;
    } else if (e.walk.driving && mode !== "menu") {
      e.car.cameraPose(camera, sim);
      wasOnFoot = true; // stepping out eases, it doesn't cut
    } else if (e.walk.onFoot && mode !== "menu") {
      const speaker = e.world.inDubai ? e.world.neighbours?.speaker : undefined;
      const portrait = e.world.inDubai && input.down("KeyP") ? e.walk.portraitPose(evaCam, speaker) : undefined;
      if (portrait === undefined) e.walk.cameraPose(evaCam, speaker);
      // Cut across the character on entry and release. Track directly while
      // held so a turn or a sprint can't carry the walker through the lens.
      if (portraitActive || portrait !== undefined) wasOnFoot = false;
      portraitActive = portrait !== undefined;
      // Match the over-shoulder framing to the actual distance after wall clipping.
      let lens = 50;
      if (e.world.inDubai && wasOnFoot && !e.walk.astro.firstPerson) {
        if (speaker && Math.hypot(speaker.x-e.walk.position.x, speaker.z-e.walk.position.z) > .55) {
          const distance = Math.hypot(speaker.x-evaCam.position.x, speaker.z-evaCam.position.z);
          lens = Math.min(50, Math.max(15, 2 * Math.atan(.46 / distance) * 180 / Math.PI));
        }
        if (Math.abs(camera.fov - lens) > .04)
          lens += (camera.fov - lens) * Math.exp(-6 * dt);
      }
      followOnFoot(dt, e.walk.astro.firstPerson && e.walk.astro.swimming ? .05 : .3, portrait ?? lens);
    } else if (mode === "flying" || mode === "paused") {
      if (input.freeLook && mode === "flying") chase.lookAround(input.look.x, input.look.y);
      chase.update(mode === "paused" ? 0 : wasOnFoot ? 10 : dt, air);
      wasOnFoot = false;
    } else chase.updateAttract(dt, air);
    seatView();
    devPhoto();
    soundFrame(dt, active, Infinity);
    input.endFrame(dt);
    lastAltitude = tele.agl;
    lastNearest = Infinity;
    if (draw) render(dt);
  }

  let photo: number[] | null = null;
  let photoLocal: [number[], number[]] | null = null;
  if (import.meta.env.DEV)
    Object.assign(window, {
      __photo: (az: number, el: number, d: number) => ((photo = [az, el, d]), (photoLocal = null)),
      __photoLocal: (p: number[], t: number[]) => (photoLocal = [p, t]),
    });
  let lastAltitude = 0;
  let lastNearest = Infinity;
  /** Draw one frame: ray-traced shadow casters, live reflections, HUD, then the post-processed scene. */
  function render(dt: number, timing?: number[]) {
    hullDamage.update(dt);
    const down = onEarth();
    if (!down) setOccluders({ position: craft.position, radius: model.shadowRadius }, debris.bigOccluders());
    timing?.push(performance.now());
    if (!down && !aboard.floating) reflections.update(craft.position); // from inside nobody sees the hull shine
    timing?.push(performance.now());
    if (mode === "flying") {
      const hs = hudState(lastAltitude, lastNearest);
      hud.update(hs);
      if (cockpit?.active) {
        const near = craft.position.length() < moonShape.radius + 20000;
        cockpit.update(dt, { hud: hs, craft, up: down ? UP : near ? cockpitUp.copy(craft.position).normalize() : null, gear: ship.belly?.gear ?? 1, head: chase.headTurn, stick: input.stick });
      }
      context.update(contextState(lastAltitude));
    }
    if (cockpit?.active && !down && !loadingPilot && !cabinPilot && time >= pilotRetryAt) {
      loadingPilot = true;
      const pilot = createPerson({ earth: false });
      void pilot.ready.then(() => {
        pilot.setEnvMap(cabinEnv);
        cabinPilot = pilot;
      }).catch(() => {
        pilot.dispose();
        pilotRetryAt = time + 60;
      }).finally(() => { loadingPilot = false; });
    }
    cockpit?.seatPilot(cockpit.active ? (down ? earthSide!.pilot : cabinPilot) : null, dt, chase.headTurn);
    if (mode === "flying" && !down) {
      const m = mapState;
      m.mode = aboard.floating ? "station" : eva.active || lazSim.landed || lastAltitude < 4000 ? "surface" : "orbit";
      m.ship.copy(craft.position);
      craft.forward(m.shipFwd);
      m.shipVel.copy(craft.velocity);
      m.walker = eva.onFoot ? eva.astro.position : null;
      m.walkerFwd = eva.onFoot ? camera.getWorldDirection(walkerFwd) : null;
      m.altitude = lastAltitude;
      navMap.update(dt, m);
    }
    timing?.push(performance.now());
    if (down) earthSide!.beforeRender(dt, time, !!cockpit?.active);
    else {
      earthSide?.glow(dt, time, craft.velocity);
      composer.setIndoors(aboard.floating || eva.inHab);
    }
    const unseen = !down && aboard.floating && !aboard.interior.seesOut(camera) ? outside() : null;
    composer.render(dt);
    if (openingArt) {
      canvas.classList.remove("opening");
      openingArt = false;
    }
    if (down && arriving) {
      arriving = false;
      performance.mark("earth:first-render");
    }
    if (unseen) for (const o of unseen) o.visible = true;
  }

  /** Aboard with no window in the picture: hides all that is outside (and returns it, to show again). */
  function outside() {
    const hide = [...scene.children.filter((o) => o !== harbor.root), ...harbor.root.children.filter((o) => o !== aboard.interior.root)].filter((o) => o.visible && !(o as Light).isLight);
    for (const o of hide) o.visible = false;
    return hide;
  }

  /** Velocity relative to what you're flying against (the station / the ground) — what the pilot cares about. */
  const relVel = new Vector3();
  const relRef = new Vector3();
  function relativeVelocity(out: Vector3) {
    out.copy(craft.velocity);
    const rcs = rcsCraft();
    if (rcs?.reference) out.sub(rcs.reference(relRef));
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
    const rcs = rcsCraft();
    if ((rcs || flight.orbit.active) && rs > 0.05) {
      pro = toScreen(tmp.copy(camera.position).addScaledVector(rv, 1000 / rs), proPt);
      retro = toScreen(tmp.copy(camera.position).addScaledVector(rv, -1000 / rs), retroPt);
    }

    // Waypoint: on screen → diamond; off screen or behind → arrow on an ellipse.
    let waypoint: HudState["waypoint"] = null;
    const from = aboard.floating ? camera.position : eva.onFoot ? eva.astro.position : earthStatus.outside ? earthSide!.walk.position : craft.position;
    let wp = runner.waypoint(wpWorld, from);
    if (!wp && onEarth() && runner.isFreeFlight) wp = earthSide!.counterWaypoint(wpWorld);
    if (!wp && vehicle === "lazarus" && harborDock.engaged && !harborDock.docked) wp = !!harborDock.waypoint(wpWorld);
    markCities();
    if (!wp && (onEarth() ? !earthStatus.landed : headedForEarth())) {
      earthStatus.target(wpWorld, from);
      wp = true;
    }
    mapState.waypoint = wp ? wpWorld : null;
    if (wp) {
      const v = tmp.copy(wpWorld).project(camera);
      const behind = v.z > 1;
      const x = behind ? -v.x : v.x;
      let y = behind ? -v.y : v.y;
      wpOut.dist = wpWorld.distanceTo(from);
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

    const earthAltitude = craft.position.distanceTo(earth.center) - earth.radius;
    return {
      speed: rcs ? rs : craft.speed,
      throttle: craft.throttle,
      boosting: craft.boosting,
      altitude: flight.orbit.active ? earthAltitude : altitude,
      altitudeBody: flight.orbit.active ? "Earth" : "Moon",
      otherBodyKm: (flight.orbit.active ? altitude : earthAltitude) / 1000,
      warning: nearest < 140 && craft.speed > 40 && !dead,
      stick: input.stick,
      aim,
      group: GROUP_NAMES[weapons.group],
      groupIndex: weapons.group,
      weapons: weapons.groupOverheated
        ? "overheat"
        : weapons.deployT > 0.97
          ? "armed"
          : weapons.deployT < 0.03 && !weapons.deployed
            ? "cruise"
            : "deploying",
      heat: weapons.groupHeat,
      kills,
      hull,
      time: runner.elapsed,
      objective,
      waypoint,
      brackets,
      vehicle,
      rcs: !!rcs,
      aids: rcs
        ? {
            sas: rcs.sas,
            precision: rcs.precision,
            braking: rcs.braking,
            gear: landerModel().gearTarget > 0.5,
            gearKey: rcs === lazRcs ? "L" : "G", // the Lazarus's G is the guns
            rcsFuel: rcs.rcsFuel,
            mainFuel: rcs.mainFuel,
            rollHold: rcs.rollHold,
            autopilot: rcs !== lazRcs ? null : harborDock.engaged ? harborDock.autopilot : landPilot.engaged,
          }
        : null,
      readout: currentReadout(),
      pro,
      retro,
      missiles: vehicle === "lazarus" ? missileHud() : null,
    };
  }

  // ---------------------------------------------------------------- context
  const KEYS: Record<string, KeyHint[]> = {
    flight: [["W S", "Thrust"], ["A D", "Strafe"], ["Space C", "Lift"], ["Q E", "Roll"], ["Shift", "Boost"], ["LMB", "Fire"], ["RMB", "Missile"], ["1 2 3", "Gun group"], ["G", "Wings"], ["L", "Gear · land"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    lander: [["W S A D", "Translate"], ["Space C", "Up · down"], ["Mouse", "Pitch · yaw"], ["Q E", "Roll"], ["B", "Brake drift"], ["Y", "Level hold"], ["H", "Fine control"], ["P", "Autopilot"], ["Shift W", "Main engine"], ["L", "Gear up"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    orbit: [["W S", "Thrust"], ["A D", "Strafe"], ["Q E", "Roll"], ["Space C", "Up · down"], ["B", "Deorbit burn"], ["O", "Flight assist"], ["V", "1st · 3rd person"]],
    rockLanded: [["Space", "Lift off (hold)"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    landed: [["Space", "Lift off (hold)"], ["G", "Climb out"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    eva: [["W A S D", "Walk"], ["Shift", "Lope"], ["Space", "Jump"], ["Mouse", "Look"], ["F", "Plant flag"], ["G", "Board (at ramp)"], ["V", "1st · 3rd person"]],
    dock: [["W S A D", "Translate"], ["Space C", "Up · down"], ["Mouse", "Pitch · yaw"], ["Q E", "Roll"], ["B", "Brake"], ["P", "Autopilot"], ["K", "Abort"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    docked: [["G", "Board Harbor"], ["K", "Undock"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    station: [["W A S D", "Float"], ["Space C", "Up · down"], ["Shift", "Faster"], ["Mouse", "Look"], ["F", "Take · use"], ["V", "1st · 3rd person"]],
    stationHeld: [["Click", "Use it"], ["R", "Look closer"], ["Q E", "Turn it"], ["X", "Other hand"], ["T", "Toss"], ["Right click", "Let go"], ["F", "Put back"]],
    ranger: [["W S A D", "Translate"], ["Space C", "Up · down"], ["Mouse", "Pitch · yaw"], ["Q E", "Roll rate"], ["B", "Brake"], ["T", "SAS"], ["P", "Fine"], ["G", "Gear"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    air: [["Mouse", "Pitch · bank"], ["W S", "Throttle"], ["Shift", "Afterburner"], ["Space C", "Jets up · down"], ["A D", "Turn · sidestep"], ["Q E", "Bank · raw roll"], ["B", "Brake to hover"], ["Click · X", "Fire nose guns"], ["J", "Show map"], ["U", "Next destination"], ["I", "New York · Dubai"], ["L", "Gear"], ["P", "Autopilot"], ["T", "Assist"], ["V", "1st · 3rd person"], ["Alt", "Look around"]],
    walk: [["W A S D", "Walk"], ["Shift", "Run"], ["Space", "Jump"], ["Mouse", "Look"], ["F", "Talk · use"], ["G", "Drive · board"], ["J", "Show map"], ["U", "Next destination"], ["V", "1st · 3rd person"]],
    swim: [["W A S D", "Swim"], ["Shift", "Faster stroke"], ["Mouse", "Look"], ["V", "1st · 3rd person"]],
    airLanded: [["Space", "Lift off (hold)"], ["I", "New York · Dubai"], ["G", "Step outside"], ["W S", "Taxi · brakes"], ["V", "1st · 3rd person"], ["Alt", "Look around"], ["N", "Shot"]],
    none: [],
  };
  /** Both cities on the globe, by name, while you are on your way to it. */
  const cityMarks = (["New York", "Dubai"] as const).map((name) => {
    const el = document.createElement("div");
    el.className = "city-mark";
    el.textContent = name;
    el.hidden = true;
    hudRoot.append(el);
    return { name, el, at: { x: 0, y: 0 } as ScreenPoint };
  });
  function markCities() {
    const on = !onEarth() && headedForEarth(), goal = on ? boundFor() : null;
    for (const { name, el, at } of cityMarks) {
      const dir = cityDir(name);
      wpWorld.subVectors(camera.position, earth.center);
      // On this side of the globe, and not right on its edge.
      const seen = on && wpWorld.dot(dir) > earth.radius * 1.03 && !!toScreen(wpWorld.copy(earth.center).addScaledVector(dir, earth.radius), at);
      el.hidden = !seen;
      if (!seen) continue;
      el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      el.classList.toggle("on", name === goal);
    }
  }
  KEYS.dubaiWalk = [...KEYS.walk, ["P", "Hold for close-up · 3rd person"], ["C", "Cinematic view"]];
  const ctxState: ContextState = { keys: [], prompt: null, suit: null, station: false };
  function contextState(altitude: number): ContextState {
    if (earthSide) (earthSide.map.mayCross = runner.isFreeFlight), (earthSide.map.leaving = earthSide.connection.phase === "climb");
    ctxState.suit = eva.onFoot ? eva.telemetry : null;
    ctxState.station = aboard.inside;
    ctxState.prompt = null;
    if (dead) ctxState.keys = KEYS.none;
    else if (onEarth()) {
      const walk = earthSide!.walk;
      const climbing = walk.state === "ladderUp" || walk.state === "ladderDown";
      const onFootKeys = climbing ? KEYS.none : walk.astro.swimming ? KEYS.swim : earthSide!.world.inDubai ? KEYS.dubaiWalk : KEYS.walk;
      ctxState.keys = walk.active ? (walk.onFoot ? onFootKeys : KEYS.none) : earthStatus.landed ? KEYS.airLanded : KEYS.air;
      if (walk.active) ctxState.prompt = walk.prompt;
      else if (earthSide!.connection.phase === "climb") ctxState.prompt = { key: "I", text: "Cancel climb to " + earthSide!.connection.destination };
      else if (earthSide!.connection.phase === "approach") ctxState.prompt = { key: "P", text: "Take control · automatic landing engaged" };
      else if (earthSide!.map.crossing && runner.isFreeFlight) ctxState.prompt = { key: "I", text: "Fly to " + earthSide!.connection.destination };
      else if (earthStatus.landed || earthSide!.tele.afloat) ctxState.prompt = { key: "Space", text: (earthSide!.tele.afloat ? "Hold to lift off  ·  G  water ladder" : "Hold to lift off  ·  G  step outside") + (runner.isFreeFlight ? "  ·  I  fly to " + earthSide!.connection.destination : "") };
    }
    else if (aboard.inside) {
      ctxState.keys = aboard.floating ? (aboard.holding ? KEYS.stationHeld : KEYS.station) : KEYS.none;
      ctxState.prompt = aboard.prompt();
    }
    else if (vehicle === "ranger") ctxState.keys = KEYS.ranger;
    else if (harborDock.engaged) {
      ctxState.keys = harborDock.docked ? KEYS.docked : KEYS.dock;
      if (harborDock.docked) ctxState.prompt = { key: "G", text: "Float into Harbor  ·  K  undock" };
      else if (harborDock.phase === "toA" && !harborDock.autopilot) ctxState.prompt = { key: "P", text: "Docking autopilot" };
    }
    else if (eva.active) {
      ctxState.keys = eva.onFoot ? KEYS.eva : KEYS.none;
      ctxState.prompt = eva.prompt;
    } else if (rockLand.landed) {
      ctxState.keys = KEYS.rockLanded;
      if (rockLand.settle > 1) ctxState.prompt = { key: "Space", text: "Hold to lift off the rock" };
    } else if (lazSim.landed) {
      ctxState.keys = KEYS.landed;
      // Both ways out are on screen: up (hold Space) or outside (G).
      if (lazSim.settle > 1) ctxState.prompt = { key: "Space", text: "Hold to lift off  ·  G  climb out onto the Moon" };
    } else if (lazMode === "rcs") {
      ctxState.keys = KEYS.lander;
      if (!landPilot.engaged && runner.def?.id === "m7") ctxState.prompt = { key: "P", text: "Landing autopilot" };
    }
    else {
      ctxState.keys = KEYS.flight;
      const city = headedForEarth() ? { key: "U", text: `Go to ${boundFor() === "Dubai" ? "New York" : "Dubai"} instead` } : undefined;
      if (flight.orbit.active) {
        ctxState.keys = KEYS.orbit;
        const phase = flight.orbit.phase === "insertion" ? "Insertion burn" : flight.orbit.phase === "deorbit" ? "Retrograde burn" : "Orbital coast";
        ctxState.prompt = { key: "O", text: `${phase} · periapsis ${(flight.orbit.periapsis(craft.position, craft.velocity)/1000).toFixed(1)} km · release`, secondary: city };
      } else if (runner.isFreeFlight && flight.orbit.available(craft.position, craft.velocity, flight.thrustAuthority))
        ctxState.prompt = city ? { ...city, secondary: { key: "O", text: "Circularize Earth orbit" } } : { key: "O", text: "Circularize Earth orbit" };
      else if (city) ctxState.prompt = city;
      else if (altitude < 2600 && ship.belly!.gearTarget < 0.5) ctxState.prompt = { key: "L", text: "Gear down · landing mode  ·  P autopilot" };
      else if (harborDock.inEllipsoid && !harborDock.inKeepOut && harbor.powered)
        ctxState.prompt = craft.speed > MAX_CLEARANCE_SPEED ? { key: "S", text: `Slow below ${MAX_CLEARANCE_SPEED} m/s to call Harbor` } : { key: "K", text: "Call Harbor for docking clearance" };
    }
    return ctxState;
  }

  const lockPt = { x: 0, y: 0, t: 0, locked: false };
  const missileState = { loaded: missiles.loaded, reload: 0, lock: null as typeof lockPt | null };
  function missileHud() {
    missileState.reload = missiles.reload;
    const at = missiles.lockPosition();
    const p = at && toScreen(at, lockPt);
    if (p) {
      lockPt.t = missiles.lockT;
      lockPt.locked = missiles.locked;
    }
    missileState.lock = p ? lockPt : null;
    return missileState;
  }

  requestAnimationFrame((t) => {
    last = t;
    hud.hideLoading();
    if (mode === "menu" && !devActive && menus.current === null) {
      menus.show("menu");
      performance.mark("menu:interactive");
    }
    // Paint the working controls before the first reflection probe and
    // composite pass. A direct Earth start can skip the orbit frame.
    requestAnimationFrame(frame);
  });
}
