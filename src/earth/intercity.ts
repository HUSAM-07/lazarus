import { Quaternion, Vector3 } from "three";
import type { Input } from "../engine/input";
import type { ChaseCamera } from "../ship/chaseCamera";
import { PLACES } from "./crossing/geography";
import { ARC, DUBAI, NEW_YORK, ROUTE_KM, Under } from "./crossing/globe";
import { attitude, Climb, CLIMB, CROSS, Cruise, DESCENT, Descent, smooth, type Pose } from "./crossing/path";
import type { AirFlight } from "./flight";
import type { SolidBox } from "./types";
import type { EarthWorld } from "./world";
import "./intercity.css";

/** idle; climb: up through the hover to clear air; cruise: the arc over the planet, flown for you; approach: the landing computer. */
type Phase = "idle" | "climb" | "cruise" | "approach";
type Leg = "up" | "over" | "down";
type Notify = (title: string, text?: string, big?: boolean) => void;

/**
 * New York to Dubai and back in one unbroken shot: up out of the city till the sky is black, over the Atlantic and Europe with
 * the planet turning quickly beneath, and down through the fire on to the other city. There is no cut. Each city keeps its own
 * flat map; above 15 km the real globe is faded in over it, and while nothing else shows the maps are exchanged.
 */
export class IntercityFlight {
  phase: Phase = "idle";
  /** Where in the arc, while the phase is "cruise". */
  leg: Leg = "up";
  private eastbound = true;
  private clock = 0;
  private ready = false;
  private generation = 0;
  private waited = false;
  private swapped = false;
  private hurry = false;
  private rate = 1;
  private up?: Climb;
  private over?: Cruise;
  private down?: Descent;
  private under = new Under();
  private caption?: Caption;
  private near: SolidBox[] = [];
  private nudge = { x: 0, y: 0 };
  private hand = new Quaternion();
  private pose: Pose = { position: new Vector3(), velocity: new Vector3(), quaternion: new Quaternion() };

  constructor(private world: EarthWorld, private air: AirFlight, private chase: ChaseCamera, private host: HTMLElement,
    private changeRegion: (dubai: boolean) => void, private toast: Notify, private prepareHome?: () => Promise<void>) {}

  get busy() { return this.phase === "climb" || this.phase === "cruise"; }
  get destination() { return this.world.inDubai ? "New York" : "Dubai"; }

  start() {
    if (this.busy) return;
    this.eastbound = !this.world.inDubai;
    this.phase = "climb";
    this.clock = 0;
    this.ready = this.waited = false;
    this.air.departing = true;
    this.air.autopilot = "hover";
    this.toast("Departing for " + this.destination, "Automatic climb · I to cancel");
    const request = ++this.generation;
    // Everything is loaded before she leaves the hover: nothing can fail, or stutter, half way over.
    Promise.all([this.world.prepareCrossing(), this.eastbound ? this.world.prepareDubai() : this.prepareHome?.()]).then(() => {
      if (request === this.generation) this.ready = true;
    }).catch((error) => {
      if (request !== this.generation) return;
      console.error("Intercity preparation failed", error);
      this.reset();
      this.air.autopilot = "hover";
      this.toast("Holding position", "Destination unavailable · I to retry");
    });
  }

  /** Dubai from space: the last leg alone. The pose to enter the region with, high over the Gulf. */
  arrive() {
    this.reset();
    this.eastbound = this.swapped = true;
    this.begin();
    this.leg = "down";
    this.caption!.show(true, true);
    this.down!.step(0, this.pose);
    return { position: this.pose.position.clone(), velocity: this.pose.velocity.clone(), quaternion: this.pose.quaternion.clone() };
  }

  reset() {
    this.generation++;
    this.phase = "idle";
    this.air.departing = false;
    this.release();
  }

  private release() {
    this.world.lift(this.under, 0);
    this.chase.film.weight = this.chase.film.yaw = 0;
    this.caption?.hide();
    this.host.classList.remove("crossing");
  }

  /** Clear of everything standing near her? */
  private clear() {
    const p = this.air.position, n = this.air.tele.agl < 120 ? -1 : this.world.solids.query(p.x, p.z, 260, this.near);
    if (n < 0) return false;
    for (let i = 0; i < n; i++) if (this.near[i].y1 + 60 > p.y) return false;
    return true;
  }

  /** Run before the flight model, which rests while this returns true. */
  tick(dt: number, input: Input) {
    const { air } = this;
    if (this.phase === "approach") {
      if (air.tele.landed) {
        this.toast(this.world.inDubai ? "Dubai International" : "Idlewild Field", "G to step outside · I for the return flight");
        this.phase = "idle";
      } else if (air.autopilot === "off") this.phase = "idle";
    }
    if (this.phase === "climb") {
      if ((input.justPressed("KeyI") && this.clock > 0) || air.autopilot !== "hover") {
        this.reset();
        air.autopilot = "off";
        this.toast("Departure cancelled", "Manual control");
        return false;
      }
      this.clock += dt;
      if (!this.clear() || !this.ready) {
        if (this.clock > 28 && !this.ready && !this.waited) (this.waited = true), this.toast("Still climbing", "Waiting for " + this.destination + " to load");
        // High enough: stop rising and wait.
        air.departing = air.tele.agl < 1100;
        if (this.clock > 45 && this.ready) {
          this.reset();
          air.autopilot = "hover";
          this.toast("Departure held", "Move to clear airspace and press I");
        }
        return false;
      }
      this.begin();
    }
    if (this.phase !== "cruise") return false;
    if (input.justPressed("KeyI") && !this.hurry) (this.hurry = true), this.caption!.fast();
    this.fly(dt, input);
    return this.phase === ("cruise" as Phase);
  }

  private begin() {
    const { air, pose } = this;
    this.phase = "cruise";
    this.leg = "up";
    this.clock = 0;
    this.rate = 1;
    this.swapped = this.hurry = false;
    this.nudge.x = this.nudge.y = 0;
    air.departing = false;
    pose.position.copy(air.position);
    pose.velocity.copy(air.velocity);
    pose.quaternion.copy(air.quaternion);
    this.up = new Climb(this.eastbound ? NEW_YORK : DUBAI, this.eastbound ? 1 : -1, pose);
    this.down = new Descent(this.eastbound, this.eastbound ? 1 : -1);
    this.caption ??= new Caption(this.host);
    this.caption.show(this.eastbound);
    this.host.classList.add("crossing");
  }

  private fly(dt: number, input: Input) {
    const { air, pose, under, chase } = this, way = this.eastbound ? 1 : -1, from = this.eastbound ? NEW_YORK : DUBAI, to = this.eastbound ? DUBAI : NEW_YORK;
    // In a hurry the middle runs faster; the way down is always flown as it is.
    this.rate += ((this.hurry && this.leg !== "down" ? 6 : 1) - this.rate) * (1 - Math.exp(-2.2 * dt));
    if (this.leg === "over" && this.clock > CROSS - 7) this.rate = Math.min(this.rate, Math.max(1, (CROSS - this.clock) * 0.9));
    const step = dt * this.rate;
    this.clock += step;
    let done = false, way01 = 0, thrust = 0, heat = 0;
    if (this.leg === "up") {
      done = this.up!.step(this.clock, step, pose);
      from.under(pose.position.x, pose.position.z, under);
      thrust = smooth(0, 2, this.clock) * (1 - smooth(CLIMB - 9, CLIMB - 2, this.clock));
      way01 = this.eastbound ? under.a / ARC : 1 - under.a / ARC;
      this.world.lift(under, smooth(14500, 25000, pose.position.y));
      if (done) {
        const end = to.under(this.down!.start.x, this.down!.start.z, new Under());
        this.over = new Cruise(way, under, end, this.down!.heading);
      }
    } else if (this.leg === "over") {
      done = this.over!.step(this.clock, under, pose);
      way01 = this.over!.progress;
      this.world.lift(under, 1);
      if (!this.swapped && this.clock > CROSS * 0.3) {
        // Only the globe is in sight. She goes from the top of one map to the top of the other, and the camera with her.
        this.swapped = true;
        this.changeRegion(this.eastbound);
        pose.position.copy(this.down!.start);
      }
      if (this.swapped) this.world.unveil();
    } else {
      done = this.down!.step(this.clock, pose);
      to.under(pose.position.x, pose.position.z, under);
      way01 = this.eastbound ? under.a / ARC : 1 - under.a / ARC;
      this.world.lift(under, smooth(14500, 25000, pose.position.y));
      heat = smooth(32500, 28500, pose.position.y) * smooth(13000, 20000, pose.position.y);
    }

    // A light hand on the stick still moves her: she leans and dips with it and comes back.
    const ease = 1 - Math.exp(-2.5 * dt), free = this.leg === "down" ? smooth(0, 14, DESCENT - this.clock) : smooth(0, 5, this.leg === "up" ? this.clock : 9);
    this.nudge.x += (input.stick.x - this.nudge.x) * ease;
    this.nudge.y += (input.stick.y - this.nudge.y) * ease;
    if (!input.freeLook) (input.stick.x *= Math.exp(-0.9 * dt)), (input.stick.y *= Math.exp(-0.9 * dt));
    pose.quaternion.multiply(attitude(this.hand, this.nudge.x * 0.12 * free, -this.nudge.y * 0.16 * free, this.nudge.x * 0.6 * free));
    air.carry(pose.position, pose.quaternion, pose.velocity, dt, thrust, heat);
    this.shoot(chase);
    this.caption!.draw(Math.max(0, Math.min(1, way01)), pose.position.y, this.leg);

    if (!done) return;
    this.clock = 0;
    if (this.leg === "up") this.leg = "over";
    else if (this.leg === "over") {
      this.leg = "down";
      this.rate = 1;
      this.swapped = true;
    } else {
      air.handOver();
      air.autopilot = "approach";
      this.phase = "approach";
      input.stick.x = input.stick.y = 0;
      this.release();
      this.toast(this.eastbound ? "Dubai" : "New York", "Automatic approach · P to take control", true);
    }
  }

  /**
   * The camera goes once round her during the flight, in one slow move: from behind on the way up, ahead of her looking back as the
   * city falls away, along her side over the ocean, and behind her again before the other coast comes up.
   */
  private shoot({ film }: ChaseCamera) {
    const t = this.clock, up = this.leg === "up", over = this.leg === "over";
    const back = 2.55, u = over ? smooth(0.02, 0.8, t / CROSS) : 0;
    film.yaw = up ? back * smooth(4, 26, t) : over ? back + (2 * Math.PI - back) * u : 0;
    film.pitch = up ? -0.62 + 0.42 * smooth(20, CLIMB, t) : over ? -0.2 + 0.07 * Math.sin(Math.PI * u) : -0.2;
    film.weight = up ? smooth(4, 13, t) : over ? 1 : 1 - smooth(DESCENT * 0.12, DESCENT * 0.5, t);
    film.reach = 1 + 0.25 * (up ? smooth(10, 26, t) : over ? 1 - 0.6 * u : 0.4 * (1 - smooth(0, 20, t)));
  }
}

/** The strip along the bottom: from, to, how far, and what is underneath. */
class Caption {
  private root = document.createElement("section");
  private place = document.createElement("strong");
  private from = document.createElement("span");
  private to = document.createElement("span");
  private left = document.createElement("span");
  private line = document.createElement("i");
  private hint = document.createElement("p");
  private way = document.createElement("div");
  private eastbound = true;
  private shown = "";
  private km = -1;

  constructor(host: HTMLElement) {
    this.root.className = "route";
    this.root.hidden = true;
    const { way } = this, track = document.createElement("div");
    way.className = "route-way";
    track.className = "route-line";
    track.append(this.line);
    this.left.className = "route-km";
    way.append(this.from, track, this.to, this.left);
    this.root.append(this.place, way, this.hint);
    host.append(this.root);
  }

  show(eastbound: boolean, fromSpace = false) {
    this.way.hidden = this.hint.hidden = fromSpace;
    this.eastbound = eastbound;
    this.from.textContent = eastbound ? "New York" : "Dubai";
    this.to.textContent = eastbound ? "Dubai" : "New York";
    this.hint.innerHTML = "<kbd>V</kbd> Cockpit &nbsp; <kbd>Alt</kbd> Look around &nbsp; <kbd>I</kbd> Fly faster";
    this.shown = this.place.textContent = "";
    this.km = -1;
    this.root.hidden = false;
  }
  fast() { this.hint.innerHTML = "Flying faster"; }
  hide() { this.root.hidden = true; }

  draw(done: number, height: number, leg: Leg) {
    this.line.style.transform = `scaleX(${done.toFixed(4)})`;
    const km = Math.round((ROUTE_KM * (1 - done)) / 10) * 10;
    if (km !== this.km) this.left.textContent = (this.km = km) < 60 && leg === "down" ? "Arriving" : `${km.toLocaleString("en-US")} km to go`;
    const a = this.eastbound ? done : 1 - done;
    let name = height < 14000 ? (leg === "up") === this.eastbound ? "New York" : "Dubai" : "";
    if (!name) for (const [from, place] of PLACES) if (a >= from) name = place;
    if (name === this.shown) return;
    this.shown = this.place.textContent = name;
    this.place.getAnimations().forEach((x) => x.cancel());
    this.place.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: "ease-out" });
  }
}
