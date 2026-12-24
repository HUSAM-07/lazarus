import { AmbientLight, DirectionalLight, Quaternion, Scene, ShaderMaterial, Vector3, type PerspectiveCamera, type Texture, type WebGLRenderer, type WebGLRenderTarget } from "three";
import { Pass } from "postprocessing";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { createAirAudio } from "../audio/air";
import type { Input } from "../engine/input";
import type { EvaHooks } from "../eva/eva";
import { Explosions } from "../fx/explosions";
import { ImpactFX } from "../fx/impacts";
import type { createPostFX } from "../fx/post";
import { rtUniforms } from "../render/raytrace";
import { createPerson, type Person } from "../person";
import type { ChaseCamera } from "../ship/chaseCamera";
import type { ShipModel } from "../ship/shipModel";
import { type Car, createCar } from "./car";
import { TIMES_SQUARE } from "./car/roads";
import { AirFlight, ENTRY, type AirTelemetry } from "./flight";
import { createEntryFx } from "./fx";
import { createAirHud } from "./hud";
import { Ground } from "./ground";
import { EARTH, FIELD } from "./layout";
import type { EarthFrame, GroundKind } from "./types";
import { EarthWalk } from "./walk";
import { EarthWorld } from "./world";

/** What the Earth needs from the game around it. */
export interface EarthHost {
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  composer: ReturnType<typeof createPostFX>;
  /** The space scene, to give back on the way out. */
  space: Scene;
  ship: ShipModel;
  chase: ChaseCamera;
  /** The pilot: sounds, toasts and the seat to come back to. */
  crew: EvaHooks;
  hudRoot: HTMLElement;
  quality: "high" | "low";
  /** The space environment map for the ship, restored on the way out. */
  shipEnv(): { texture: Texture; intensity: number };
  /** The effects bus, once the player's first gesture has started the audio. */
  audioOut(): { ctx: AudioContext; out: AudioNode } | null;
  toast(title: string, text?: string, big?: boolean): void;
  damage(points: number, shake: number): void;
  crash(reason: string): void;
  touchdown(vs: number, kind: GroundKind): void;
  /** Climbed out of the air: put the ship back over the globe. */
  left(): void;
}

/** Seconds the plasma covers the view after the swap, while the first frames upload their textures. */
const REVEAL = 1.6;

/**
 * Everything on the Earth side of the swap: the world (built while you're
 * still in space), the ship's flight in air, the camera's ground, the HUD,
 * the plasma and the wind. The game loop asks it three things: `approach()`
 * while in space, `tick()` and `beforeRender()` while on the Earth.
 */
export class EarthSession {
  readonly world: EarthWorld;
  readonly air: AirFlight;
  readonly tele: AirTelemetry;
  /** Out of the ship: on foot, or at the wheel. */
  readonly walk: EarthWalk;
  /** Waits in the hangar. */
  readonly car: Car;
  /** The pilot without the space suit (the man in the seat keeps his on). */
  readonly pilot: Person;
  active = false;
  private hud: ReturnType<typeof createAirHud>;
  private fx: ReturnType<typeof createEntryFx>;
  private audio: ReturnType<typeof createAirAudio> | null = null;
  private impacts: ImpactFX;
  private explosions: Explosions;
  /** First person: the flight deck is an arm's length away and the mountains 100 km. One depth buffer can't hold both, so the ship gets a scene of its own, drawn last over a cleared depth. */
  private deckScene = new Scene();
  private deckPass: DeckPass;
  private reveal = 0;
  private frame: EarthFrame;
  private hit = Ground.hit();
  private built: Promise<void> | null = null;
  private exiting = false;
  private inCloud = 0;
  /** Away from the ship, its flight instruments stay with it. */
  private hudHidden = false;
  private hudExtra: Parameters<ReturnType<typeof createAirHud>["update"]>[1];
  private side = new Vector3();
  private tmp = new Vector3();
  private q = new Quaternion();
  private spaceMoon = rtUniforms.rtMoon.value.clone();
  private spaceSun = rtUniforms.rtSunDir.value.clone();

  constructor(private host: EarthHost) {
    const { renderer, camera, ship } = host;
    this.world = new EarthWorld(renderer, camera, host.quality);
    this.air = new AirFlight(this.world.ground, this.world.solids, ship.belly!.feet, {
      touchdown: (vs, kind) => {
        host.touchdown(vs, kind);
        if (kind === "water") {
          this.audio?.splash(vs);
          this.fx.splash(vs, this.air.velocity);
        } else {
          this.audio?.touchdown(kind, vs);
          this.fx.touchdown(kind, vs, this.air.velocity);
        }
      },
      crash: (reason) => host.crash(reason),
      damage: (points, shake) => host.damage(points, shake),
      toast: (t, s, b) => host.toast(t, s, b),
      gear: (down) => void (ship.belly!.gearTarget = down ? 1 : 0),
      boom: () => {
        this.audio?.boom();
        host.chase.addShake(0.35);
      },
    });
    this.tele = this.air.tele;
    this.walk = new EarthWalk(this.world.scene, this.world.ground, this.world.solids, ship.root, ship.belly!, (this.pilot = createPerson()), host.crew);
    this.car = createCar({
      renderer, ground: this.world.ground, solids: this.world.solids, quality: host.quality,
      plan: () => this.world.city.plan, street: this.world.street, airport: this.world.airport,
      hudRoot: host.hudRoot, audioOut: () => host.audioOut(), toast: (t, s) => host.toast(t, s),
    });
    this.impacts = new ImpactFX(this.world.scene);
    this.explosions = new Explosions(this.world.scene, EARTH.sun, this.impacts);
    this.fx = createEntryFx(ship.root, { renderer, feet: ship.belly!.feet, low: host.quality === "low" });
    ship.root.add(this.fx.object);
    this.hud = createAirHud(host.hudRoot);
    this.hud.show(false);
    const sun = new DirectionalLight(0xffffff, 1), fill = new AmbientLight(0xffffff, 1);
    this.deckScene.add(sun, sun.target, fill);
    this.deckPass = new DeckPass(this.deckScene, camera, this.world.scene, sun, fill);
    this.hudExtra = { x: 0, z: 0, heading: 0, toField: 0, hull: 100, autopilot: "off", camera, velocity: this.air.velocity };
    this.frame = { time: 0, dt: 0, camera, focus: this.air.position, velocity: this.air.velocity, agl: 0, width: 1, height: 1 };
  }

  /** Start building the world in the background (safe to call every frame). */
  prepare() {
    const breathe = () => new Promise<void>((r) => (this.world.hurry ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
    this.built ??= this.world.build()
      .then(() => this.car.init(breathe)) // needs the city's plan
      .then(() => {
        this.world.scene.add(this.car.object);
        this.walk.car = this.car;
        return this.warm();
      });
    return this.built;
  }

  /** Compile everything the first frame needs, against the buffer it will be drawn to. */
  private async warm() {
    const { renderer, camera, composer, ship } = this.host;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.inputBuffer);
    const jobs = [
      renderer.compileAsync(this.world.scene, camera, this.world.scene),
      this.pilot.ready.then(() => renderer.compileAsync(this.pilot.root, camera, this.world.scene)),
    ];
    // The ship as it will look under this sky: another environment map can mean another program.
    if (this.world.light.env) {
      const env = this.host.shipEnv();
      ship.setEnvMap(this.world.light.env, 1);
      jobs.push(renderer.compileAsync(ship.root, camera, this.world.scene));
      ship.setEnvMap(env.texture, env.intensity);
    }
    jobs.push(this.fx.warm(renderer, camera, this.world.scene) as Promise<never>);
    renderer.setRenderTarget(prev);
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 6000))]);
    this.warmed = true;
  }
  private warmed = false;
  get ready() {
    return this.world.ready && this.warmed;
  }

  /**
   * Falling toward the globe at `fall` m/s, `alt` metres above it: the air starts to glow. Returns true when it's
   * time to swap worlds (the plasma covers the view by then).
   */
  approach(alt: number, fall: number): boolean {
    const near = 1 - smooth(2800, 9500, alt);
    this.tele.heat = near * Math.max(0, Math.min(1, fall / 420));
    this.fx.whiteout = 1 - smooth(2600, 4300, alt);
    if (near > 0) this.prepare();
    // Arrived before the world did: build flat out behind the plasma.
    this.world.hurry = this.fx.whiteout >= 1;
    this.glowing = true;
    return alt < 2650 && this.ready;
  }

  /** The plasma as seen from space, once the camera is placed (it's marched from the camera: a frame late, it swims). */
  glow(dt: number, time: number, velocity: Vector3) {
    if (this.glowing) this.fx.update(this.tele, velocity, this.host.camera, dt, time);
  }
  private glowing = false;

  /** Away from the air again: put the fire out. */
  calm() {
    if (!this.glowing) return;
    this.glowing = false;
    this.tele.heat = this.fx.whiteout = 0;
    this.fx.update(this.tele, this.air.velocity, this.host.camera, 0.016, 0);
    this.fx.reset();
  }

  /** Swap to the Earth. From space: the top of the air, far out at sea. Or anywhere (`at`), for restarts and tests. */
  enter(at?: { position: Vector3; velocity: Vector3; quaternion?: Quaternion; gear?: boolean }) {
    const { composer, ship, chase, camera, hudRoot } = this.host;
    const from = camera.position.clone().sub(ship.root.position).applyQuaternion(this.q.copy(ship.root.quaternion).invert());
    const p = at?.position ?? new Vector3(ENTRY.x, EARTH.entryAltitude, ENTRY.z);
    // From space: up the harbour, between Liberty and Brooklyn. Anywhere else: facing the field.
    const heading = at ? Math.atan2(FIELD.pad.x - p.x, FIELD.pad.z - p.z) + Math.PI : -ENTRY.heading;
    const quat = at?.quaternion ?? new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), at ? 0.05 : 0.35));
    const v = at?.velocity ?? new Vector3(0, -0.075, -1).applyAxisAngle(new Vector3(0, 1, 0), heading).multiplyScalar(ENTRY.speed);
    const belly = ship.belly!;
    belly.gearTarget = at?.gear ? 1 : 0;
    if (at) belly.gear = belly.gearTarget;
    this.air.gearDown = belly.gearTarget > 0.5;
    this.air.autopilot = "off";
    this.air.enter(p, quat, v);

    this.world.scene.add(ship.root);
    ship.root.position.copy(p);
    ship.root.quaternion.copy(quat);
    // The same shot of the ship before and after: the cut is invisible under the plasma.
    if (from.length() < 400) camera.position.copy(from).applyQuaternion(quat).add(p);
    else camera.position.set(0, 24, 106).applyQuaternion(quat).add(p);
    if (this.world.light.env) ship.setEnvMap(this.world.light.env, 1);
    this.world.light.shadowCaster = ship.root;
    composer.setWorld(this.world.scene, [...this.world.passes, this.deckPass, this.fx.pass]);
    this.fx.pass.active = true;
    this.fx.reset();
    composer.setGrade("earth");
    rtUniforms.rtSunDir.value.copy(EARTH.sun);
    chase.flatGround = (q) => this.world.ground.at(q.x, q.z, q.y, this.hit).y;
    chase.follow = 0.75;
    hudRoot.classList.add("on-earth");
    hudRoot.classList.remove("away");
    this.hud.show(true);
    this.hudHidden = false;
    this.reveal = at ? 0.4 : REVEAL;
    this.exiting = false;
    this.world.hurry = false;
    this.active = true;
  }

  /** Give everything back to space. */
  leave() {
    if (!this.active) return;
    const { composer, ship, chase, space, hudRoot, camera } = this.host;
    this.active = false;
    this.walk.reset();
    space.add(ship.root);
    const env = this.host.shipEnv();
    ship.setEnvMap(env.texture, env.intensity);
    this.world.light.shadowCaster = this.world.light.walker = null;
    composer.setWorld(space);
    composer.setGrade("space");
    rtUniforms.rtSunDir.value.copy(this.spaceSun);
    rtUniforms.rtMoon.value.copy(this.spaceMoon);
    chase.flatGround = null;
    chase.follow = 0;
    chase.farNear = 1;
    camera.near = 1;
    hudRoot.classList.remove("on-earth", "away");
    this.hud.show(false);
    this.audio?.stop();
    this.audio = null;
    this.fx.pass.active = false;
    this.glowing = true;
    this.calm();
    this.explosions.clear();
  }

  /** One step on the Earth. `live`: the player is flying (not paused, not dead). */
  tick(dt: number, time: number, input: Input, live: boolean, hull: number) {
    const { air, tele, host } = this;
    const belly = host.ship.belly!;
    air.gearDown = belly.gearTarget > 0.5;
    // Out for a walk: the ship stands on its gear, locked.
    if (this.walk.active) this.walk.update(live ? dt : 0, input, time, host.camera);
    else if (live) {
      air.time = time; // so she floats on the same waves that are drawn
      air.update(dt, input);
      for (let i = 0; i < belly.feet.length; i++) belly.reach(i, air.legReach[i]);
    }
    // Turbulence inside clouds, buffet near the stall and through Mach 1: small, so it reads as air, not as damage.
    const d = this.world.clouds.densityAt?.(air.position.x, air.position.y, air.position.z) ?? 0;
    this.inCloud += (Math.min(1, d * 1.5) - this.inCloud) * (1 - Math.exp(-3 * dt));
    if (live) host.chase.addShake(dt * (this.inCloud * 0.35 * Math.min(1, tele.airspeed / 150) + tele.stall * 0.9 + tele.heat * 0.55));

    if (this.reveal > 0) {
      // The first frames upload textures and geometry: hold the plasma until frames flow again, then part it.
      this.reveal -= Math.min(dt, 1 / 40);
      this.fx.whiteout = smooth(0, 0.9, this.reveal);
      if (this.reveal <= 0) this.fx.whiteout = 0;
    }
    this.impacts.update(dt);
    this.explosions.update(dt, host.camera);

    if (!this.audio) {
      const a = host.audioOut();
      if (a) this.audio = createAirAudio(a.ctx, a.out);
    }
    this.audio?.update(tele, live ? dt : 0);

    const x = this.hudExtra;
    x.x = air.position.x;
    x.z = air.position.z;
    x.heading = tele.heading;
    x.toField = this.toField;
    x.hull = hull;
    x.autopilot = air.autopilot;

    if (live && air.position.y > EARTH.exitAltitude && air.velocity.y > 0 && !this.exiting) {
      this.exiting = true;
      host.left();
    }
  }

  /** Horizontal distance to the landing pad (m). */
  get toField() {
    return Math.hypot(this.air.position.x - FIELD.pad.x, this.air.position.z - FIELD.pad.z);
  }

  /** Metres from the car to Times Square, as the crow flies. */
  get toSquare() {
    return Math.hypot(this.car.position.x - TIMES_SQUARE.x, this.car.position.z - TIMES_SQUARE.z);
  }

  /** After the camera is placed: world detail, light and the near plane follow it. */
  beforeRender(dt: number, time: number, firstPerson: boolean) {
    const { camera, renderer, ship, chase } = this.host;
    const f = this.frame;
    f.time = time;
    f.dt = dt;
    const { walk, car, world } = this, foot = walk.onFoot, wheel = walk.driving, away = foot || wheel;
    world.light.walker = foot ? walk.position : null;
    world.light.shadowCaster = wheel || (foot && car.position.distanceTo(walk.position) < 60) ? car.caster : ship.root;
    f.focus = away ? walk.position : this.air.position;
    f.velocity = away ? walk.velocity : this.air.velocity;
    f.agl = away ? 0 : this.tele.agl;
    f.width = renderer.domElement.width;
    f.height = renderer.domElement.height;
    // High up, nothing is within 20 m of the chase camera: a farther near plane gives the mountains their depth precision back.
    chase.farNear = f.agl > 150 ? 12 : f.agl > 40 ? 4 : 1;
    const home = firstPerson ? this.deckScene : this.world.scene;
    if (ship.root.parent !== home) home.add(ship.root);
    // On the bonnet or in the driver's seat the car goes there too, for the same reason.
    const near = wheel && car.close, garage = near ? this.deckScene : world.scene;
    if (car.object.parent !== garage) garage.add(car.object);
    this.deckPass.enabled = firstPerson || near;
    this.shade();
    car.beforeRender(camera, dt, foot);
    this.world.update(f);
    this.fx.update(this.tele, this.air.velocity, camera, dt, time);
    if (away !== this.hudHidden) {
      this.hud.show(!(this.hudHidden = away));
      this.host.hudRoot.classList.toggle("away", away);
    }
    if (!away) this.hud.update(this.tele, this.hudExtra, dt);
  }

  /**
   * The hull is lit by its own (ray-traced) material, which knows spheres, not mountains. So the slot
   * that holds the Moon in space holds a stand-in here: a sphere up-sun, slid sideways until it hides
   * as much of the sun as the ridge or cloud does.
   */
  private shade() {
    const p = this.air.position, s = EARTH.sun;
    let open = 1;
    for (let i = 1, d = 60; i < 14; i++, d *= 1.5) {
      const above = p.y + s.y * d - this.world.terrain.heightAt(p.x + s.x * d, p.z + s.z * d);
      open = Math.min(open, 0.5 + above / (d * 0.02 + 8));
    }
    open = Math.max(0, Math.min(1, open)) * (1 - 0.75 * this.inCloud);
    this.side.set(-s.z, 0, s.x).normalize();
    // Visibility is smoothstep(−1, 1, clearance ÷ (distance × penumbra)): invert it for the clearance.
    const k = 2000 * rtUniforms.rtPenumbra.value * (open * 2 - 1) * 1.05;
    const c = this.tmp.copy(p).addScaledVector(s, 2000).addScaledVector(this.side, 400 + k);
    rtUniforms.rtMoon.value.set(c.x, c.y, c.z, 400);
  }

  /** The ship is lost: fire, smoke and pieces where it was. */
  explode() {
    const p = this.air.position;
    for (let i = 0; i < 3; i++) this.impacts.spawn(p, this.tmp.set(0, 1, 0), true);
    this.explosions.blast(p, 2.2);
  }
}

/** Draws the ship over the finished landscape with its own near plane. */
class DeckPass extends Pass {
  constructor(
    private deck: Scene,
    private cam: PerspectiveCamera,
    private world: Scene,
    private sun: DirectionalLight,
    private fill: AmbientLight,
  ) {
    super("DeckPass");
    this.needsSwap = false;
    this.enabled = false;
  }

  /**
   * The picture so far, put back under the deck. The clouds write straight into the buffer's texture and leave its
   * multisampled half empty; drawing the ship there would resolve that emptiness over the world. (Reading the
   * texture while drawing into the samples is no feedback loop: they are separate storage until the resolve.)
   */
  private under = new FullScreenQuad(new ShaderMaterial({
    uniforms: { tWorld: { value: null } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: "uniform sampler2D tWorld; void main() { gl_FragColor = texelFetch(tWorld, ivec2(gl_FragCoord.xy), 0); }",
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }));

  render(renderer: WebGLRenderer, inputBuffer: WebGLRenderTarget) {
    for (const l of this.world.children) {
      if (l instanceof DirectionalLight) this.sun.copy(l);
      else if (l instanceof AmbientLight) this.fill.copy(l);
    }
    const near = this.cam.near;
    this.cam.near = 0.08;
    this.cam.updateProjectionMatrix();
    renderer.setRenderTarget(inputBuffer);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    if (inputBuffer.samples > 0) {
      (this.under.material as ShaderMaterial).uniforms.tWorld.value = inputBuffer.texture;
      this.under.render(renderer);
    }
    renderer.clearDepth();
    renderer.render(this.deck, this.cam);
    renderer.autoClear = auto;
    this.cam.near = near;
    this.cam.updateProjectionMatrix();
  }
}

function smooth(a: number, b: number, v: number) {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
