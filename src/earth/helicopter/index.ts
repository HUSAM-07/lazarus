import { Euler, Quaternion, Vector3, type PerspectiveCamera, type Scene } from "three";
import type { Input } from "../../engine/input";
import { HIPS_UP, type Person, type PersonPose } from "../../person";
import { Ground } from "../ground";
import type { SolidBox, Solids } from "../types";
import { HelicopterFlight } from "./flight";
import { createHelicopterModel } from "./model";
import { HELICOPTER_SITE } from "./site";
import type { Rooftop } from "../square/rooftop";
import { cruiseAltitude, approachCue } from "./route";
import { Passengers } from "./passengers";
import { rotorSound } from "./rotorSound";

const seated: PersonPose = {mode: "sit", speed: 0, phase: 0, turn: 0, steer: 0, look: {yaw: 0,pitch: 0}};
const up = new Vector3(0,1,0);

export class Helicopter {
  readonly flight: HelicopterFlight;
  readonly model: ReturnType<typeof createHelicopterModel>;
  readonly passengers: Passengers;
  private cockpit = false;
  private crewView: -1 | 0 | 1 = 0;
  get inside() { return this.cockpit && this.crewView === 0; }
  missileRecharge = 0;
  private occupied = false;
  private hull: SolidBox = {x:0,z:0,hx:1.08,hz:2.58,y0:0,y1:0,angle:0};
  private eye = new Vector3();
  private gaze = new Euler(0,0,0,"YXZ");
  private head = new Quaternion();
  private lookYaw = 0;
  private lookPitch = 0;
  private target = new Vector3();
  private cameraFresh = true;
  private detailLevel = -1;
  private groundHit = Ground.hit();
  private readout = document.createElement("aside");
  cruiseAltitude = 0;
  private roof?: Rooftop;
  private guidance = document.createElement("span");
  private instruments = document.createElement("strong");
  private controls = document.createElement("span");
  private combat = document.createElement("span");
  private hitTime = 0;
  private hitLabel = "";
  private refresh = 1;
  private sound?: ReturnType<typeof rotorSound>;

  constructor(scene: Scene, private ground: Ground, private solids: Solids, host: HTMLElement, private pilot: Person,
    private audio: () => {ctx: AudioContext; out: AudioNode} | null, private toast: (title: string, text?: string) => void, low = false) {
    this.model = createHelicopterModel(low);
    this.flight = new HelicopterFlight(ground, solids);
    scene.add(this.model.object);
    this.passengers = new Passengers(this.model,scene,ground,solids,low);
    this.readout.className = "rotor-panel";
    this.readout.setAttribute("aria-label", "Helicopter instruments");
    this.guidance.className = "rotor-guidance";
    this.combat.className = "rotor-combat";
    this.readout.append(this.instruments, this.guidance, this.combat, this.controls);
    host.append(this.readout);
    this.reset();
  }

  // The cabin blocks walkers and cars when parked. Its own flight solver sees only the surroundings.
  query(x: number, z: number, r: number, out: SolidBox[]) {
    if (this.occupied || (x-this.hull.x)**2+(z-this.hull.z)**2 > (r+3)**2) return 0;
    out[0] = this.hull;
    return 1;
  }

  setDestination(roof: Rooftop) {
    this.roof = roof;
    if (roof.available) this.cruiseAltitude = cruiseAltitude(this.ground,this.solids,roof.center.y);
  }

  reset() {
    this.leave();
    this.passengers.reset();
    const h = HELICOPTER_SITE;
    this.occupied = true;
    this.flight.place(this.eye.set(h.x,h.y,h.z),h.heading);
    this.pose(0);
    this.occupied = false;
  }
  door(out: Vector3) { return this.model.anchors.door.getWorldPosition(out); }
  near(p: Vector3) { return this.flight.safeExit && this.door(this.eye).distanceToSquared(p) < 2.6 ** 2; }

  board() {
    this.cockpit = this.occupied = true;
    this.crewView = 0;
    this.model.object.visible = true;
    this.passengers.detail(0);
    this.cameraFresh = true; this.lookYaw = this.lookPitch = 0;
    const pilot = this.pilot;
    this.model.anchors.seat.add(pilot.root);
    pilot.root.position.set(0, .08-HIPS_UP, 0);
    pilot.root.quaternion.identity();
    pilot.root.visible = true; pilot.reset(); pilot.setArms(true); pilot.setHeadVisible(false);
    this.readout.hidden = false;
    this.toast("Black Hawk", this.flight.position.distanceToSquared(this.eye.set(HELICOPTER_SITE.x,HELICOPTER_SITE.y,HELICOPTER_SITE.z)) < 30**2 ? "Use the up arrow to roll out through the open hangar door" : "Press R to start the turbine");
  }

  leave() {
    this.occupied = false; this.detailLevel = -1;
    this.crewView = 0; this.hitTime = 0; this.missileRecharge = 0;
    this.model.pulseCrew.reset();
    this.readout.hidden = true;
    this.sound?.stop(); this.sound = undefined;
    if (this.pilot.root.parent === this.model.anchors.seat) {
      this.pilot.root.removeFromParent();
      this.pilot.setHeadVisible(true);
      this.pilot.reset();
    }
  }

  parkedDetail(camera: PerspectiveCamera) {
    this.passengers.groundDetail(camera.position);
    if (this.occupied) return;
    const d = camera.position.distanceTo(this.flight.position);
    const level = d > 1800 ? 0 : d >= 250 ? 1 : d >= 145 ? 2 : d >= 42 ? 3 : 4;
    this.passengers.detail(d);
    if (level === this.detailLevel) return;
    this.detailLevel = level;
    this.model.object.visible = level > 0;
    if (level) this.pose(0,d);
  }

  damagedBuilding(stage: number) {
    this.hitLabel = ["", "Façade scorched", "Upper floors falling", "Building down"][stage];
    this.hitTime = 2.2;
    this.refresh = 1;
  }

  private pose(dt: number, cameraDistance = 0) {
    const f = this.flight, p = f.position;
    this.hull.x = p.x; this.hull.z = p.z; this.hull.angle = -f.heading;
    this.hull.y0 = p.y + .36; this.hull.y1 = p.y + 2.85;
    this.model.update(dt, {x:p.x,y:p.y,z:p.z,quaternion:f.quaternion,rpm:f.rotor,rotorAngle:f.rotorAngle,groundSpeed:f.velocity.x*Math.sin(f.heading)-f.velocity.z*Math.cos(f.heading),grounded:f.grounded,agl:f.agl,cameraDistance});
  }

  update(dt: number, input: Input | null) {
    if (!input || dt <= 0) {
      if (this.sound) { this.sound.stop(); this.sound = undefined; }
      return;
    }
    if (input.justPressed("KeyV")) {
      this.cockpit = !this.inside; this.crewView = 0; this.cameraFresh = true;
      this.pilot.setHeadVisible(!this.inside);
    } else if (input.justPressed("KeyB")) {
      this.crewView = this.crewView === 0 ? -1 : this.crewView === -1 ? 1 : 0;
      this.cameraFresh = true;
      this.pilot.setHeadVisible(!this.inside);
    }
    if (this.inside && input.freeLook) {
      this.lookYaw = Math.max(-1.5,Math.min(1.5,this.lookYaw-input.look.x));
      this.lookPitch = Math.max(-.8,Math.min(.72,this.lookPitch-input.look.y));
    } else {
      const ease = Math.exp(-6*dt);
      this.lookYaw *= ease; this.lookPitch *= ease;
    }
    const f = this.flight;
    if (input.justPressed("KeyY")) this.toast("Black Hawk",this.passengers.toggle(f.safeExit,f.position.y));
    if (!this.passengers.moving) f.update(dt,input);
    this.pose(dt);
    this.pilot.pose(seated,dt);
    if (f.notice) { this.toast("Black Hawk",f.notice); f.notice = ""; }
    this.hitTime = Math.max(0, this.hitTime - dt);
    if ((this.refresh += dt) < .1) return;
    this.refresh = 0;
    if (f.rotor > .005) {
      const bus = this.audio();
      if (!this.sound && bus) this.sound = rotorSound(bus.ctx,bus.out);
      this.sound?.update(f.rotor,f.collective,this.inside);
    } else if (this.sound) { this.sound.stop(); this.sound = undefined; }
    this.guidance.textContent = this.roof?.available ? approachCue(f,this.roof.center,this.cruiseAltitude) : this.roof ? "Times Square helipad unavailable" : "Times Square · preparing approach";
    this.instruments.textContent = `BLACK HAWK    ${Math.round(f.position.y)} m MSL    ${Math.round(f.agl)} m AGL    ${Math.round(Math.hypot(f.velocity.x,f.velocity.z)*3.6)} km/h    ${f.cruiseTrim ? "CRUISE" : f.assist ? "HOVER ASSIST" : "MANUAL"}    ${f.velocity.y.toFixed(1)} m/s ↑    Rotor ${Math.round(f.rotor*100)}%    Collective ${Math.round(f.collective*100)}%`;
    const combatReady = !f.grounded && f.engineOn;
    this.combat.hidden = !combatReady;
    if (combatReady) {
      const side = this.crewView === -1 ? "Port door" : this.crewView === 1 ? "Starboard door" : "Door crew";
      const missile = this.missileRecharge > 0 ? `Missile recharging ${this.missileRecharge.toFixed(1)} s` : "Missile ready";
      this.combat.textContent = side + "   ·   " + missile + (this.hitTime > 0 ? "   ·   " + this.hitLabel : "");
    }
    const trimControl=f.cruiseTrim?"T / S · brake to hover":"T · trim forward cruise";
    this.controls.textContent = f.grounded && !f.engineOn ? "Arrows · ground dolly     R · start outside     G · exit     Y · passengers     V · view     B · door cameras"
      : `Space / C · collective     WASD or mouse · cyclic     Q / E · pedals     ${f.assist && !f.grounded ? trimControl+"     " : ""}H · assist ${f.assist ? "on" : "off"}     V · view     Alt · look     B · door cameras${combatReady ? "     Hold X / click · crew fire     Z · missile" : ""}${f.grounded ? "     R · shut down" : ""}`;
  }

  camera(camera: PerspectiveCamera, dt: number) {
    const f = this.flight;
    if (this.crewView) {
      // A fixed exterior camera frames the near operator and the forward view. The pilot retains flight control.
      this.eye.set(this.crewView * 3.65, 2.32, .75);
      this.target.set(this.crewView * 1.02, 1.74, -1.22);
      this.model.object.localToWorld(this.eye);
      this.model.object.localToWorld(this.target);
      camera.position.copy(this.eye);
      camera.up.copy(up).applyQuaternion(f.quaternion);
      camera.lookAt(this.target);
    } else if (this.inside) {
      this.model.anchors.eye.getWorldPosition(camera.position);
      this.head.setFromEuler(this.gaze.set(this.lookPitch-.10,this.lookYaw,0));
      camera.quaternion.copy(f.quaternion).multiply(this.head);
    } else {
      this.model.anchors.chase.getWorldPosition(this.eye);
      this.eye.y = Math.max(this.eye.y,this.ground.at(this.eye.x,this.eye.z,this.eye.y,this.groundHit).y+1);
      camera.position.lerp(this.eye,this.cameraFresh ? 1 : 1-Math.exp(-7*dt));
      camera.up.copy(up);
      camera.lookAt(this.target.copy(f.position).addScaledVector(up,1.55));
    }
    this.cameraFresh = false;
    const near = this.inside || this.crewView ? .09 : .4;
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  }
}
