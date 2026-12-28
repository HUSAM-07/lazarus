import { AmbientLight, DirectionalLight, PointLight, Quaternion, Scene, ShaderMaterial, Vector3, type PerspectiveCamera, type Texture, type WebGLRenderer, type WebGLRenderTarget } from "three";
import { Pass } from "postprocessing";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { StreetAudio } from "../audio/street";
import { createAirAudio } from "../audio/air";
import type { Input } from "../engine/input";
import type { EvaHooks } from "../eva/eva";
import { Explosions } from "../fx/explosions";
import { ImpactFX } from "../fx/impacts";
import type { createPostFX } from "../fx/post";
import { rtUniforms } from "../render/raytrace";
import { createPerson, type Person, type PersonPose } from "../person";
import type { ChaseCamera } from "../ship/chaseCamera";
import type { ShipModel } from "../ship/shipModel";
import { VehicleBay } from "./cargo";
import { type Car, createCar } from "./car";
import { TIMES_SQUARE } from "./car/roads";
import { EarthPulses } from "./flight/pulse";
import { AirFlight, ENTRY, type AirTelemetry } from "./flight";
import { Fragments } from "./fx/fragments";
import { createEntryFx } from "./fx";
import { Helicopter } from "./helicopter";
import { CREW_PULSE_MOUNT } from "./helicopter/operators";
import { PlayerMap, type MapResident } from "./hud/playerMap";
import { passengers as crewStories } from "./helicopter/stories";
import { save } from "../game/save";
import { StreetDialogue } from "./square/dialogue";
import { BARISTA } from "./square/plan";
import { createAirHud } from "./hud";
import { DXB_A380_GATE, DXB_GATE_PLAN } from "./dubai/gatePlan";
import { Ground } from "./ground";
import { EARTH, FIELD, GRID } from "./layout";
import type { EarthFrame, GroundKind } from "./types";
import { EarthWalk } from "./walk";
import { EarthWorld } from "./world";
import { IntercityFlight } from "./intercity";
import { DXB } from "./dubai/sites";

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
  cannon(): void;
  damage(points: number, shake: number): void;
  crash(reason: string): void;
  touchdown(vs: number, kind: GroundKind): void;
  /** Climbed out of the air: put the ship back over the globe. */
  left(): void;
}

/** Seconds the plasma covers the view after the swap, while the first frames upload their textures. */
const MISSILE_MOUNT = new Vector3(.66,1.28,-4.15);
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
  walkStart?: {x:number; z:number; lookX?:number; lookZ?:number; metro?:boolean; workday?:boolean; streetView?:boolean};
  startExcursion?: "airliner" | "launch" | "patrol" | "buggy" | "e11";
  private instruments = document.createElement("div");
  private credit = document.createElement("span");
  readonly connection: IntercityFlight;
  readonly tele: AirTelemetry;
  /** Out of the ship: on foot, or at the wheel. */
  readonly walk: EarthWalk;
  /** Waits in the hangar. */
  readonly car: Car;
  readonly cargo: VehicleBay;
  readonly helicopter: Helicopter;
  startInTransport = false;
  /** One pilot shared by the pressurized flight deck, the street and the driver’s seat. */
  readonly pilot: Person;
  active = false;
  readonly map: PlayerMap;
  private residents: MapResident[] = [];
  private seated: PersonPose = { mode: "sit", speed: 0, phase: 0, turn: 0, steer: 0, look: { yaw: 0, pitch: 0 } };
  private mapAhead = new Vector3();
  private hud: ReturnType<typeof createAirHud>;
  private fx: ReturnType<typeof createEntryFx>;
  private audio: ReturnType<typeof createAirAudio> | null = null;
  private streetAudio?: StreetAudio;
  private audibleSteps = false;
  private workerSteps = new Int32Array(8);
  private passengerSteps = new Int32Array(6);
  private passerby = (x: number, z: number, distance: number) => {
    if (!this.audibleSteps) return;
    const cam = this.host.camera, m = cam.matrixWorld.elements;
    const pan = ((x - cam.position.x) * m[0] + (z - cam.position.z) * m[2]) / Math.max(1, distance);
    this.streetAudio?.step(.48 / (1 + .22 * distance * distance), Math.max(-1, Math.min(1, pan)), true);
  };
  private fragments: Fragments;
  private pulses: EarthPulses<number>;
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

  // Three keys every program by the number of lights. The engine lamp
  // arrives with the ship, after the district has already compiled. Reserve
  // its slot with a dark lamp while the ship is in space or the cockpit pass.
  private readonly engineSlot=new PointLight(0,0,160,2);

  constructor(private host: EarthHost) {
    const { renderer, camera, ship } = host;
    this.world = new EarthWorld(renderer, camera, host.quality, undefined, () => host.composer.inputBuffer);
    this.world.scene.add(this.engineSlot);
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
    this.connection = new IntercityFlight(this.world, this.air, host.chase, host.hudRoot, dubai => {
      this.setDubai(dubai);
      const belly = host.ship.belly!;
      belly.gear = belly.gearTarget = 0;
      this.fx.reset();
    }, host.toast, () => this.prepare());
    this.instruments.className = "gulf-instruments";
    this.credit.className = "gulf-credit";
    this.credit.textContent = "© OpenStreetMap contributors · ODbL";
    this.instruments.hidden = this.credit.hidden = true;
    host.hudRoot.append(this.instruments,this.credit);
    this.map = new PlayerMap(host.hudRoot);
    this.dialogue = new StreetDialogue(host.hudRoot, () => this.streetAudio);
    this.pilot=createPerson({prepareSuit:async model=>{
      if(!this.active)return; // The regular warm-up includes it before arrival.
      // Late first-person sleeves need the same HDR variant as the active scene.
      const previous=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(host.composer.inputBuffer);
        return renderer.compileAsync(model,camera,this.world.scene);
      }finally{renderer.setRenderTarget(previous);}
    }});
    this.walk = new EarthWalk(this.world.scene, this.world.ground, this.world.solids, ship.root, ship.belly!, this.pilot, host.crew);
    this.helicopter = new Helicopter(this.world.scene,this.world.ground,this.world.solids,host.hudRoot,this.pilot,host.audioOut,host.toast,host.quality === "low");
    this.walk.helicopter = this.helicopter;
    this.world.solids.add(this.helicopter);
    this.car = createCar({
      scenery: box => {
        if (this.world.inDubai) return;
        const broken = box.streetProp !== undefined ? this.world.street.breakProp(box.streetProp) : this.world.square.strike(box);
        if (broken) this.fragments.scatter(this.tmp.set(box.x, box.y0 + .4, box.z), false);
      },
      renderer, ground: this.world.ground, solids: this.world.solids, quality: host.quality,
      plan: () => this.world.city.plan, street: this.world.street, airport: this.world.airport,
      sharedScene:this.world.scene, hudRoot: host.hudRoot, sharedMap: true, audioOut: () => host.audioOut(), toast: (t, s) => host.toast(t, s),
    });
    this.cargo = new VehicleBay(ship.root, this.world.ground, this.world.solids, this.world.street,
      (title, text) => host.toast(title, text), seconds => host.crew.sound.rampMotor(seconds));
    const lift = { query: () => 0, deckAt: (x: number, z: number, y: number) => this.cargo.deckAt(x,z,y) };
    this.world.solids.add(lift);
    this.world.gulfSolids.add(lift);
    this.world.gulfSolids.add(this.car.gulfParking);
    this.impacts = new ImpactFX(this.world.scene);
    this.explosions = new Explosions(this.world.scene, EARTH.sun, this.impacts);
    this.fragments = new Fragments(this.world.scene, this.world.ground);
    this.pulses = new EarthPulses(this.world.scene, this.world.ground, this.world.solids, {
      trace: (from, to) => {
        const car = this.car.suspended ? Infinity : this.car.traceShot(from, to), traffic = this.world.inDubai ? undefined : this.world.street.traffic?.traceShot(from, to);
        if (traffic && traffic.t < car) return { fraction: traffic.t, target: traffic.id };
        return Number.isFinite(car) ? { fraction: car, target: -1 } : null;
      },
      fired: (barrel, missile, origin) => {
        if (this.walk.state === "helicopter") {
          if (!missile) this.helicopter.model.pulseCrew.fire(barrel === 0 ? 0 : 1);
          const right = host.camera.matrixWorld.elements;
          this.tmp.copy(origin).sub(host.camera.position);
          const pan = (this.tmp.x * right[0] + this.tmp.y * right[1] + this.tmp.z * right[2]) / Math.max(1, this.tmp.length());
          this.streetAudio?.hawkShot(missile, Math.max(-.75, Math.min(.75, pan)));
        } else {
          ship.guns.fire(barrel);
          host.cannon();
        }
      },
      impact: (point, target, box, burst) => {
        const street = this.world.street;
        let broke = false;
        if (target === -1) broke = this.car.damageBy(.38, point);
        else if (target !== null) broke = street.traffic?.damageBy(target, .38) ?? false;
        else if (box?.streetProp !== undefined) broke = street.breakProp(box.streetProp);
        else if (box?.parkedCar !== undefined) broke = this.world.inDubai ? this.car.gulfParking.damageParked(box.parkedCar,.38) : street.damageParked(box.parkedCar, .38);
        else if (box?.building !== undefined) {
          const city = this.world.city, before = city.damageStage(box.building);
          broke = city.strike(box, burst);
          const stage = city.damageStage(box.building);
          if (stage && stage > before) {
            const floor = this.world.terrain.heightAt(box.x, box.z);
            const height = stage === 3 ? floor : stage === 2 ? floor + .6 * (box.y1 - floor) : point.y;
            this.explosions.buildingDust(stage === 1 ? point.x : box.x, height, stage === 1 ? point.z : box.z,
              Math.max(box.hx, box.hz), stage);
            if (this.walk.state === "helicopter") this.helicopter.damagedBuilding(stage);
          }
        }
        else if (box && !this.world.inDubai) broke = this.world.square.strike(box);
        const water = !box && target === null && point.y <= this.world.ground.waterAt(point.x, point.z) + .12 && this.world.ground.depth(point.x, point.z) > 0;
        const distance = point.distanceTo(host.camera.position);
        if (water) {
          this.fx.waterImpact(point);
          this.streetAudio?.splash(.44 / (1 + distance * .015), false);
        }
        else {
          if (burst || (broke && box?.building !== undefined)) this.explosions.blast(point, broke ? .12 : .055);
          else this.impacts.spawn(point, this.tmp.set(0, 1, 0), true, broke ? 1.5 : .28);
          if (broke) this.fragments.scatter(point, box?.building !== undefined);
          this.streetAudio?.impact(distance, broke || burst);
        }
      },
    });
    this.fx = createEntryFx(ship.root, { renderer, feet: ship.belly!.feet, low: host.quality === "low" });
    ship.root.add(this.fx.object);
    this.hud = createAirHud(host.hudRoot);
    this.hud.show(false);
    const sun = new DirectionalLight(0xffffff, 1), fill = new AmbientLight(0xffffff, 1);
    this.deckScene.add(sun, sun.target, fill);
    this.deckPass = new DeckPass(this.deckScene, camera, this.world.scene, sun, fill);
    this.walk.waterStep = (strength, entry) => this.streetAudio?.splash(strength, entry);
    this.walk.groundStep = (strength, soft) => this.streetAudio?.step(strength, 0, false, soft);
    this.hudExtra = { x: 0, z: 0, heading: 0, toField: 0, hull: 100, autopilot: "off", camera, velocity: this.air.velocity };
    this.frame = { time: 0, dt: 0, camera, focus: this.air.position, velocity: this.air.velocity, agl: 0, width: 1, height: 1 };
  }

  private fleet?:Promise<void>;
  private prepareFleet(){
    return this.fleet ??= this.car.prepareFleet(async()=>{
      if(this.world.hurry) await new Promise<void>(r=>setTimeout(r,0));
      else await new Promise<void>(r=>requestAnimationFrame(()=>r()));
    }).then(()=>{
      this.world.scene.add(this.car.object);
      this.walk.car=this.car;
    });
  }

  /** A direct Gulf start has no prerequisite visit to New York. */
  async prepareDubai(deferTransit=false){
    await this.world.prepareDubai(false,deferTransit);
    // The mesh worker already runs in parallel. Leave the shader queue to
    // the street until it has a frame, then upload one car part per tick.
    if (!this.fleet) requestAnimationFrame(()=>requestAnimationFrame(()=>{
      void this.prepareFleet().catch(error=>console.warn("Car unavailable",error));
    }));
  }

  private pad?: Promise<void>;
  previewField() {
    if (this.built) return this.built;
    return this.pad ??= this.world.prepareField().then(() => this.warm(true));
  }

  /** Start building the world in the background (safe to call every frame). */
  prepare(fromField = false) {
    if(this.built)return this.built;
    const breathe = () => new Promise<void>((r) => (this.world.hurry ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
    const start=fromField ? this.previewField().then(async()=>{
      // Let the first flight frame reach the screen before submitting erosion.
      await new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
    }) : Promise.resolve();
    this.built = start.then(async()=>{
      // The hangar car and the airport roads work immediately. Attach the
      // full route graph and curb fleet as soon as the streets exist.
      const fleet = this.prepareFleet();
      let streets = false;
      const attach = async () => {
        streets = true;
        await fleet;
        await this.car.init(breathe);
      };
      await Promise.all([this.world.build(false, attach), fleet]);
      if (!streets) await attach(); // dev runs with the street module disabled
    })
      .then(() => {
        if (!this.world.inDubai && !this.active) this.helicopter.reset();
        this.helicopter.setDestination(this.world.square.rooftop);
        this.helicopter.passengers.setDestination(this.world.square.rooftop, this.world.street.crosswalks);
        const people = this.world.street.people;
        this.residents=[...(people?.regulars.actors ?? []), ...this.helicopter.passengers.actors.map(a=>({
          id:"passenger-"+a.id, name:crewStories[a.id].name,
          get x(){return a.position.x;}, get z(){return a.position.z;},
          get visible(){return a.phase!=="aboard" && a.phase!=="boarding" && a.phase!=="unloading" && a.phase!=="unavailable";},
        }))];
        if (people) {
          people.stallOpen = i => this.world.square.stallOpen(i);
          people.regulars.onExchange = (a, b) => { if (this.audibleSteps) this.dialogue.exchange(a, b, this.walk); };
        }
        if(this.world.fieldReady && this.active && !this.world.inDubai){
          // Each module was compiled before installation. Warming the entire
          // scene again would interrupt an in-progress flight.
          this.warmed=true;
          return;
        }
        return this.warm();
      });
    return this.built;
  }

  /** Compile everything the first frame needs, against the buffer it will be drawn to. */
  private async warm(fieldOnly = false) {
    const { renderer, camera, composer, ship } = this.host;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(composer.inputBuffer);
    const jobs = [
      renderer.compileAsync(this.world.scene, camera, this.world.scene),
      // The animated pilot preview is already drawable while the full suit streams.
      renderer.compileAsync(this.pilot.root, camera, this.world.scene),
    ];
    // The ship as it will look under this sky: another environment map can mean another program.
    if (this.world.light.env) {
      const env = this.host.shipEnv();
      ship.setEnvMap(this.world.light.env, 1);
      const reserved=this.engineSlot.visible;
      this.engineSlot.visible=false;
      try{ jobs.push(renderer.compileAsync(ship.root, camera, this.world.scene)); }
      finally{
        this.engineSlot.visible=reserved;
        ship.setEnvMap(env.texture, env.intensity);
      }
    }
    jobs.push(this.fx.warm(renderer, camera, this.world.scene) as Promise<never>);
    renderer.setRenderTarget(prev);
    await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 6000))]);
    if (!fieldOnly) this.warmed = true;
  }
  private warmed = false;
  get ready() {
    return this.world.ready && this.warmed;
  }

  /**
   * Falling toward the globe at `fall` m/s, `alt` metres above it: the air starts to glow. Returns true when it's
   * time to swap worlds (the plasma covers the view by then).
   */
  approach(alt: number, fall: number, dubai = false): boolean {
    if (dubai && this.ready && this.gulf === "none") this.prepareGulf();
    const near = 1 - smooth(2800, 9500, alt);
    this.tele.heat = near * Math.max(0, Math.min(1, fall / 420));
    this.fx.whiteout = 1 - smooth(2600, 4300, alt);
    if (near > 0) this.prepare();
    // Arrived before the world did: build flat out behind the plasma.
    this.world.hurry = this.fx.whiteout >= 1;
    this.glowing = true;
    return alt < 2650 && this.ready && (!dubai || this.gulf === "ready");
  }

  /** Dubai and the globe over it, for coming in from space. */
  gulf: "none" | "loading" | "ready" | "failed" = "none";
  private prepareGulf() {
    this.gulf = "loading";
    Promise.all([this.world.prepareCrossing(), this.world.prepareDubai()]).then(() => (this.gulf = "ready"), (error) => {
      console.error("Dubai did not load", error);
      this.gulf = "failed";
      this.host.toast("Dubai unavailable", "Going to New York instead");
    });
  }

  /** From space down to Dubai: the last leg of the flight between the cities, flown for you as far as the landing computer. */
  enterDubai() {
    this.setDubai(true);
    this.enter(this.connection.arrive());
    this.reveal = REVEAL;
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

    this.engineSlot.visible=false;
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
    this.credit.hidden = !this.world.inDubai;
    hudRoot.classList.add("on-earth");
    hudRoot.classList.remove("away");
    this.hud.show(true);
    this.hudHidden = false;
    this.reveal = at?.gear ? 0 : at ? 0.4 : REVEAL;
    this.exiting = false;
    this.world.hurry = false;
    this.active = true;
  }

  private coffee: "new" | "brewing" | "served" = "new";
  private brewTime = 0;
  private dialogue: StreetDialogue;
  get servedCoffee() { return this.coffee === "served"; }

  /** Switch geography as a unit, leaving the pilot, ship and shared renderer in place. */
  setDubai(dubai: boolean) {
    if (dubai === this.world.inDubai) return;
    this.pulses.clear();
    this.fragments.clear();
    this.impacts.clear();
    this.explosions.clear();
    if(!dubai)this.world.dubaiDistrict?.workday?.reset();
    this.world.setDubai(dubai);
    const chart = dubai ? this.world.dubaiMap : undefined;
    this.credit.hidden = !dubai;
    this.map.setDubai(chart, dubai ? this.world.neighbours : undefined, dubai ? this.world.dubaiDistrict : undefined);
    this.car.setDubai(chart, dubai ? this.world.dubaiRoads : undefined);
    this.air.setField(dubai ? DXB : undefined);
    this.hudExtra.dubai = dubai;
    this.walk.helicopter = dubai ? undefined : this.helicopter;
    this.helicopter.model.object.visible = !dubai;
    this.helicopter.passengers.setRegionVisible(!dubai);
    this.dialogue.close();
  }

  counterWaypoint(out: Vector3) {
    if (this.world.inDubai) return false;
    const vendor = this.world.square.vendor;
    if (!this.world.square.cafeOpen || this.walk.state !== "walking" || this.servedCoffee || this.walk.position.distanceToSquared(vendor) > 250 ** 2) return false;
    out.copy(vendor).y += 2;
    return true;
  }

  private visitCounter(dt: number, input: Input) {
    if (!this.world.square.cafeOpen) return;
    if (this.brewTime > 0) {
      this.brewTime = Math.max(0, this.brewTime - dt);
      if (this.brewTime === 0) this.world.square.setCoffeeReady(true);
    }
    if (this.walk.state !== "walking") return;
    const p = this.walk.position, v = this.world.square.vendor;
    // The open window faces the avenue. Nobody orders through the back wall.
    if (Math.abs(p.y - v.y) > 1 || p.distanceToSquared(v) > 2.8 ** 2) return;
    if ((p.x - v.x) * GRID.cos + (p.z - v.z) * GRID.sin > -0.8) return;
    this.walk.prompt = this.coffee === "new" ? ORDER : this.coffee === "served" ? CHAT : this.brewTime > 0 ? BREW : COLLECT;
    if (!input.justPressed("KeyF") || this.dialogue.active) return;
    this.world.street.people?.regulars.engage("mara", p, 3);
    if (this.coffee === "new") {
      this.coffee = "brewing";
      this.streetAudio?.coffee();
      this.brewTime = 3;
      this.dialogue.counter("order", "You came over the bridge? Let me put a coffee on.");
    } else if (this.coffee === "brewing" && this.brewTime === 0) {
      this.coffee = "served";
      this.world.square.setCoffeeReady(false);
      this.dialogue.counter("serve", "Here you go. The red steps are just up the block.");
    } else if (this.coffee === "served") {
      this.dialogue.counter("return", "Back already? Try the flower stall by the steps.");
    }
  }

  /** Give everything back to space. */
  leave(ascent = false) {
    this.world.dubaiDistrict?.motors.stop();
    if (ascent) this.world.dubaiDistrict?.releaseResidents();
    this.startExcursion = undefined;
    this.instruments.hidden = this.credit.hidden = true;
    if (!ascent && this.world.inDubai) {
      this.world.dubaiDistrict?.metro?.reset();
      this.world.dubaiDistrict?.workday?.reset();
      this.world.dubaiDistrict?.patrol?.reset();
      this.world.dubaiDistrict?.buggy?.reset();
      this.world.dubaiDistrict?.launch?.reset();
      this.world.dubaiDistrict?.airliner?.reset();
    }
    this.walkStart = undefined;
    this.startInTransport = false;
    this.connection.reset();
    if (!ascent && this.world.inDubai) {
      if (this.walk.active) this.walk.reset(true);
      if (this.cargo.attached) { this.cargo.reset(); this.air.payloadKg = 0; }
      this.setDubai(false);
      if (!this.active) this.car.reset();
    }
    // Returning to space preserves the physical payload. A new mission starts with the hangar car.
    if (!ascent) {
      this.helicopter.reset();
      this.world.square.rooftop.reset();
      this.dialogue.reset();
      this.world.neighbours?.reset();
      this.car.gulfParking.reset();
    }
    if (!this.active) {
      if (!ascent && this.cargo.attached) { this.cargo.reset(); this.car.reset(); this.air.payloadKg = 0; }
      return;
    }
    const keepCar = ascent && this.cargo.attached;
    if (!keepCar) { this.cargo.reset(); this.air.payloadKg = 0; }
    const { composer, ship, chase, space, hudRoot, camera } = this.host;
    this.active = false;
    this.pulses.clear();
    this.fragments.clear();
    this.impacts.clear();
    if(this.world.ready)this.world.street.resetDamage();
    this.world.square.resetDamage();
    if(this.world.ready)this.world.city.resetDamage();
    this.map.hide();
    this.dialogue.close();
    this.world.street.people?.regulars.reset();
    this.walk.reset(keepCar || this.world.inDubai);
    this.world.airport.resetTraffic();
    if (this.pilot.root.parent === ship.root) this.pilot.root.removeFromParent();
    this.coffee = "new";
    this.world.square.setCoffeeReady(false);
    this.brewTime = 0;
    space.add(ship.root);
    this.engineSlot.visible=true;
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
    hudRoot.classList.remove("on-earth", "away", "walkthrough");
    this.hud.show(false);
    this.streetAudio?.stop();
    this.streetAudio = undefined;
    this.audibleSteps = false;
    this.audio?.stop();
    this.audio = null;
    this.fx.pass.active = false;
    this.glowing = true;
    this.calm();
    this.explosions.clear();
  }

  /** The first frames upload textures and geometry: hold the plasma until frames flow again, then part it. */
  private partPlasma(dt: number) {
    if (this.reveal <= 0) return;
    this.reveal -= Math.min(dt, 1 / 40);
    this.fx.whiteout = this.reveal > 0 ? smooth(0, 0.9, this.reveal) : 0;
  }

  /** One step on the Earth. `live`: the player is flying (not paused, not dead). */
  tick(dt: number, time: number, input: Input, live: boolean, hull: number) {
    const { air, tele, host } = this;
    if (live && this.connection.tick(dt, input)) {
      // Between the cities: only the ship, the air on her and the view.
      host.ship.belly!.gearTarget = 0;
      this.partPlasma(dt);
      this.map.hide();
      this.openAudio();
      this.audio?.update(tele, dt);
      this.streetAudio?.update(0, 0.96, true);
      this.streetAudio?.waterfront(null, false);
      host.chase.addShake(dt * tele.heat * 0.5);
      return;
    }
    const dubai = this.world.inDubai;
    const belly = host.ship.belly!;
    air.gearDown = belly.gearTarget > 0.5;
    // Out for a walk: the ship stands on its gear, locked.
    const roof = this.world.square.rooftop;
    if(!dubai && roof.available && !this.helicopter.cruiseAltitude)this.helicopter.setDestination(roof);
    const ride = !dubai && roof.advance(live ? dt : 0,this.walk.state === "walking" ? this.walk.position : undefined);
    if (ride) {
      // Follow camera smoothing operates in the moving cabin frame, so the eye stays below its ceiling.
      host.camera.position.y += ride;
      this.walk.astro.position.y += ride;
      this.walk.position.y += ride;
    }
    if (!dubai) this.helicopter.passengers.tick(live ? dt : 0,this.walk.state==="walking" ? this.walk.position : undefined);
    const district = dubai ? this.world.dubaiDistrict : undefined;
    const wasRiding = !!this.walk.excursion;
    const canExplore = dubai && (this.walk.state === "walking" || !!district?.metro && this.walk.excursion === district.metro);
    if (canExplore && live && input.justPressed("KeyC")) {
      const cinematic = host.hudRoot.classList.toggle("walkthrough");
      if (cinematic && this.walk.state === "walking") {
        this.walk.astro.firstPerson = true;
        this.walk.astro.camPitch = .04;
      }
    } else if (!canExplore && host.hudRoot.classList.contains("walkthrough")) {
      host.hudRoot.classList.remove("walkthrough");
    }
    if(live)district?.metro?.run(dt,this.walk.active?this.walk.position:air.position);
    district?.workday?.before(dt,this.walk,input,live);
    if (this.walk.active) {
      this.walk.update(live ? dt : 0, input, time, host.camera);
      const regulars = this.world.street.people?.regulars;
      if (live && !dubai) {
        const lift = this.walk.state === "walking" && roof.prompt(this.walk.position);
        if (lift) {
          this.walk.prompt = lift;
          if (input.justPressed("KeyF")) roof.operate(this.walk.position);
        } else this.visitCounter(dt, input);
        const p = this.walk.prompt;
        if (regulars && !lift) this.dialogue.update(dt, input, this.walk, regulars, p === ORDER || p === BREW || p === COLLECT || p === CHAT);
        this.dialogue.passenger(input,this.walk,this.helicopter.passengers);
      }
    }
    else if (live && this.cargo.flightReady) {
      air.time = time; // so she floats on the same waves that are drawn
      if (!(this.walkStart || this.startExcursion || this.startInTransport) || !tele.landed) air.update(dt, input);
      if (this.startExcursion && district && tele.landed) {
        const highway = this.startExcursion === "e11";
        const vehicle = district[this.startExcursion === "e11" ? "patrol" : this.startExcursion];
        this.startExcursion = undefined;
        if (vehicle) this.walk.boardExcursion(vehicle,true);
        if (highway) district.patrol?.startHighway();
      }
      if (this.walkStart && tele.landed) {
        const {x,z,lookX,lookZ,metro,workday,streetView} = this.walkStart;
        this.walkStart = undefined;
        belly.rampTarget = 1;
        if(workday&&district?.workday)district.workday.begin(this.walk);
        else if(metro&&district?.metro)district.metro.enter(this.walk,0);
        else if (lookX !== undefined && lookZ !== undefined) this.walk.startAt(x,z,lookX,lookZ);
        else this.walk.startAt(x-7,z+6.5,x-7,z);
        if(streetView){
          this.walk.astro.firstPerson=true;
          this.walk.astro.camPitch=.035;
          this.pilot.setHeadVisible(false);
        }
      }
      if (this.startInTransport && tele.landed) {
        this.startInTransport = false;
        belly.rampTarget = 1;
        this.walk.boardHelicopter();
      }
      for (let i = 0; i < belly.feet.length; i++) belly.reach(i, air.legReach[i]);
    }
    if (live && !this.walk.active && !this.cargo.flightReady && input.justPressed("Space"))
      host.toast("Vehicle lift interlock", this.cargo.moving ? "Wait for the lift to seal" : "Step outside and secure the car or clear the platform");
    this.cargo.update(live ? dt : 0, this.walk, this.car, input, tele.landed && !tele.afloat && belly.gear > .97);
    air.payloadKg = this.cargo.massKg;
    if (!dubai) this.world.airport.advance(live ? dt : 0, this.walk.active ? this.walk.position : air.position);
    if (live && dubai) this.world.neighbours?.tick(dt, this.walk, input, this.dialogue, this.streetAudio, this.passerby,district?.workday?.minute);
    else this.world.neighbours?.close();
    if (!live || !this.walk.active) this.dialogue.close();
    if (live && district && !wasRiding && this.walk.state === "walking") {
      const p = this.walk.position, shops = district.venues;
      const action = shops?.prompt(p);
      if (action && shops) {
        this.walk.prompt = {key:"F",text:action};
        if (input.justPressed("KeyF")) host.toast(shops.use(p));
      }
      const gate = district.gateBoardingPrompt(p);
      if (gate && district.airliner) {
        this.walk.prompt = {key:"F",text:gate};
        if (input.justPressed("KeyF")) this.walk.boardExcursion(district.airliner,true);
      }
      if(!gate && Math.abs(p.z-DXB_A380_GATE.z)<4 && Math.abs(p.y-DXB_A380_GATE.y)<1.6){
        const desk=DXB_GATE_PLAN.find(d=>d.id!=="A3"&&Math.abs(d.x-p.x)<6);
        if(desk){
          this.walk.prompt={key:"F",text:"Check departure at "+desk.id};
          if(input.justPressed("KeyF")) host.toast(desk.flight+" · "+desk.city,desk.status+" · "+desk.time+" · Your A380 tour boards at A3");
        }
      }
      const available = district.patrol?.prompt(p) ? district.patrol : district.buggy?.prompt(p) ? district.buggy :
        district.airliner?.prompt(p) ? district.airliner : district.launch;
      const board = available?.prompt(p);
      if (board && available) {
        this.walk.prompt = {key:"G",text:board};
        if (input.justPressed("KeyG")) this.walk.boardExcursion(available,false);
      }
      if(this.walk.state==="walking")district.metro?.interact(this.walk,input);
    }
    if(live)district?.workday?.after(this.walk,input);
    const rideVehicle = this.walk.excursion;
    district?.motors.update(rideVehicle && live ? host.audioOut() : null,rideVehicle,rideVehicle === district.airliner);
    this.instruments.hidden = !rideVehicle || !live;
    if (rideVehicle && live) {
      const help = rideVehicle === district?.launch ? "\nW S  Throttle   ·   A D  Steer   ·   Space  Brake   ·   G  Moor   ·   V  View   ·   U  Destination" : "";
      const status = rideVehicle.status + help;
      if (this.instruments.textContent !== status) this.instruments.textContent = status;
    }
    // Turbulence inside clouds, buffet near the stall and through Mach 1: small, so it reads as air, not as damage.
    const d = this.world.clouds.densityAt?.(air.position.x, air.position.y, air.position.z) ?? 0;
    this.inCloud += (Math.min(1, d * 1.5) - this.inCloud) * (1 - Math.exp(-3 * dt));
    if (live) host.chase.addShake(dt * (this.inCloud * 0.35 * Math.min(1, tele.airspeed / 150) + tele.stall * 0.9 + tele.heat * 0.55));

    this.partPlasma(dt);
    const rotorcraft = this.walk.state === "helicopter" ? this.helicopter.flight : null;
    const emitter = rotorcraft ?? air;
    const fire = rotorcraft ? !rotorcraft.grounded && rotorcraft.engineOn : !this.walk.active;
    this.pulses.update(live ? dt : 0, live && fire && !input.freeLook && (input.fireHeld || input.down("KeyX")),
      emitter.position, emitter.quaternion, emitter.velocity, rotorcraft ? CREW_PULSE_MOUNT : undefined,
      !!rotorcraft && live && fire && !input.freeLook && input.justPressed("KeyZ"), MISSILE_MOUNT);
    if (rotorcraft) this.helicopter.missileRecharge = this.pulses.missileRecharge;
    if (live && !dubai) this.world.city.advanceDamage(dt);
    this.fragments.update(live ? dt : 0);
    this.impacts.update(live ? dt : 0);
    this.explosions.update(live ? dt : 0, host.camera);

    this.openAudio();
    this.audio?.update(tele, live ? dt : 0);

    const view = this.walk.driving ? "driving" : this.walk.onFoot ? "walking" : "flight";
    const people = dubai ? undefined : this.world.street.people;
    if (people) people.regularsDt = live ? dt : 0;
    const cam = host.camera, right = cam.matrixWorld.elements;
    this.audio?.airfield.update(this.world.airport.operations.jets, cam, live && !dubai, view === "walking" || (!!rotorcraft && !this.helicopter.inside) || (view === "driving" && this.car.view !== "inside"));
    this.dialogue.locate(cam.position, right[0], right[2]);
    const openBoat = !!rideVehicle && rideVehicle === district?.launch;
    const exposure = view === "walking" || openBoat ? 1 : view === "driving" ? (this.car.view === "inside" ? .28 : .66) : 0;
    this.streetAudio?.waterfront(dubai ? cam : null, live, exposure, district?.workday?.minute ?? this.world.neighbours?.minuteOfDay);
    this.audibleSteps = live && view === "walking";
    if (people && this.streetAudio) people.footfall = this.passerby;
    if (!dubai && this.audibleSteps && this.streetAudio && this.helicopter.passengers.state !== "aboard") {
      for (const actor of this.helicopter.passengers.actors) {
        const step = Math.floor(actor.stride / Math.PI);
        if (step === this.passengerSteps[actor.id]) continue;
        this.passengerSteps[actor.id] = step;
        if (actor.walk > .1 && actor.position.distanceToSquared(cam.position) < 9 ** 2)
          this.passerby(actor.position.x, actor.position.z, actor.position.distanceTo(cam.position));
      }
    }
    if(this.audibleSteps&&district?.workday&&this.streetAudio){
      for(const w of district.workday.workers){
        const step=Math.floor(w.phase/Math.PI);
        if(this.workerSteps[w.id]===step)continue;
        this.workerSteps[w.id]=step;
        if(w.visible&&w.walk>.15&&w.sit<.15){
          const d=Math.hypot(cam.position.x-w.x,cam.position.y-w.y,cam.position.z-w.z);
          if(d<9)this.passerby(w.x,w.z,d);
        }
      }
    }
    const metro=district?.metro;
    if(metro?.active)this.streetAudio?.update(metro.aboard?.38:.61,metro.aboard?.65-.24*metro.doorPosition:.33,live);
    else this.streetAudio?.update(people?.crowdLevel ?? (dubai ? this.world.neighbours?.crowdLevel ?? 0 : 0), view === "walking" ? 0 : view === "driving" && this.car.view !== "inside" ? .35 : .96, live);
    if (live && input.justPressed("KeyJ")) {
      save.settings.earthMap = !save.settings.earthMap;
      save.write();
    }
    if (live && !district?.metro?.active && input.justPressed("KeyU")) this.map.next(view);
    if (dubai && view === "driving") this.car.navigate(this.map.drivingGoal(air.position));
    const ahead = view === "walking" ? this.walk.astro.camHeading : this.mapAhead.set(0, 0, -1).applyQuaternion(view === "driving" ? this.car.quaternion : rotorcraft?.quaternion ?? air.quaternion);
    const listener = view === "walking" ? this.walk.position : view === "driving" ? this.car.position : rideVehicle?.position ?? rotorcraft?.position ?? air.position;
    if (live) this.map.update(dt, view, listener, rideVehicle?.heading ?? Math.atan2(ahead.x, -ahead.z), rideVehicle?.agl ?? rotorcraft?.agl ?? tele.agl, BARISTA, this.car, air.position, this.world.square.cafeOpen, this.residents, this.helicopter.flight.position, !!rotorcraft, roof.available || (!this.world.ready && !roof.center.y) ? roof.center : undefined);
    else this.map.hide();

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

  private openAudio() {
    const a = this.audio ? null : this.host.audioOut();
    if (!a) return;
    this.audio = createAirAudio(a.ctx, a.out);
    this.streetAudio = new StreetAudio(a.ctx, a.out);
  }

  /** Horizontal distance to the landing pad (m). */
  get toField() {
    const pad = this.world.inDubai ? DXB : FIELD.pad;
    return Math.hypot(this.air.position.x - pad.x, this.air.position.z - pad.z);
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
    const { walk, car, world } = this, foot = walk.onFoot, wheel = walk.driving, heli = walk.state === "helicopter", away = foot || wheel || heli || !!walk.excursion;
    world.light.walker = foot ? walk.position : null;
    world.light.shadowCaster = walk.excursion ? (walk.excursion.shadowCaster ?? walk.excursion.group) : heli ? this.helicopter.model.shadowCaster : wheel || (foot && car.position.distanceTo(walk.position) < 60) ? car.caster : ship.root;
    f.focus = away ? walk.position : this.air.position;
    f.velocity = away ? walk.velocity : this.air.velocity;
    f.agl = walk.excursion ? walk.excursion.agl : heli ? this.helicopter.flight.agl : away ? 0 : this.tele.agl;
    f.width = renderer.domElement.width;
    f.height = renderer.domElement.height;
    // High up, nothing is within 20 m of the chase camera: a farther near plane gives the mountains their depth precision back.
    chase.farNear = f.agl > 150 ? 12 : f.agl > 40 ? 4 : 1;
    const crew = ship.crew;
    if (!firstPerson && crew && (!walk.active || walk.state === "exiting")) {
      const body = this.pilot.root, close = camera.position.distanceToSquared(this.air.position) < 80 ** 2;
      if (close) {
        if (body.parent !== ship.root) {
          ship.root.add(body);
          body.position.copy(crew.root.position);
          body.position.y += crew.dims.pelvis - this.pilot.dims.pelvis;
          body.quaternion.identity();
          body.scale.setScalar(1);
          this.pilot.setHeadVisible(true);
          this.pilot.setArms(true);
          this.pilot.reset();
        }
        this.pilot.pose(this.seated, dt);
      }
      if (body.parent === ship.root) body.visible = close;
      crew.root.visible = !close;
    }
    const home = firstPerson ? this.deckScene : this.world.scene;
    if (ship.root.parent !== home) home.add(ship.root);
    this.engineSlot.visible=firstPerson;
    // On the bonnet or in the driver's seat the car goes there too, for the same reason.
    const near = wheel && car.close, garage = near ? this.deckScene : world.scene;
    if (car.ready && car.object.parent !== garage) garage.add(car.object);
    this.deckPass.enabled = firstPerson || near;
    this.shade();
    if (!world.inDubai) this.helicopter.parkedDetail(camera);
    car.beforeRender(camera, dt, foot && !car.suspended);
    const atWaterline = foot ? walk.astro.swimming : !away && this.tele.afloat;
    f.waterline = atWaterline ? world.ground.waterAt(f.focus.x, f.focus.z) : undefined;
    f.waterWakes = this.walk.waterWakes;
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
      const above = p.y + s.y * d - this.world.ground.height.heightAt(p.x + s.x * d, p.z + s.z * d);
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

const ORDER = { key: "F", text: "Order coffee from Mara" };
const BREW = { key: "…", text: "Mara is making your espresso" };
const COLLECT = { key: "F", text: "Take your espresso" };
const CHAT = { key: "F", text: "Talk to Mara" };
