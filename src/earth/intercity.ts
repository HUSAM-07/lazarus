import { Quaternion, Vector3 } from "three";
import type { Input } from "../engine/input";
import type { AirFlight } from "./flight";
import type { EarthWorld } from "./world";
import { FIELD } from "./layout";
import { DXB } from "./dubai/sites";
import "./intercity.css";

const radians = Math.PI / 180;
const normal = (longitude: number, latitude: number) => new Vector3(
  Math.cos(latitude*radians) * Math.sin(longitude*radians), Math.sin(latitude*radians),
  Math.cos(latitude*radians) * Math.cos(longitude*radians));
const york = normal(-73.78, 40.64), gulf = normal(55.36, 25.25);
const arc = york.angleTo(gulf), kilometres = 6371 * arc;
const axis = new Vector3().crossVectors(york, gulf).normalize();
const up = new Vector3(0, 1, 0);
const duration = 13;

type Phase = "idle" | "climb" | "cruise" | "approach";
type Notify = (title: string, text?: string, big?: boolean) => void;

/** One atmospheric flight at either end. Only the intercontinental cruise is time-compressed. */
export class IntercityFlight {
  phase: Phase = "idle";
  private eastbound = true;
  private clock = 0;
  private ready = false;
  private generation = 0;
  private chart?: RouteChart;
  private refresh = 0;

  constructor(private world: EarthWorld, private air: AirFlight, private host: HTMLElement,
    private changeRegion: (dubai: boolean) => void, private toast: Notify) {}

  get busy() { return this.phase === "climb" || this.phase === "cruise"; }
  get destination() { return this.world.inDubai ? "New York" : "Dubai"; }

  start() {
    if (this.busy) return;
    this.eastbound = !this.world.inDubai;
    this.phase = "climb";
    this.clock = 0;
    this.ready = !this.eastbound;
    this.air.departing = true;
    this.air.autopilot = "hover";
    this.toast("Departing for " + this.destination, "Automatic climb · I to cancel");
    const request = ++this.generation;
    if (this.eastbound) this.world.prepareDubai().then(() => {
      if (request === this.generation) this.ready = true;
    }).catch(error => {
      if (request !== this.generation) return;
      console.error("Dubai preparation failed", error);
      this.reset();
      this.air.autopilot = "hover";
      this.toast("Holding position", "Destination unavailable · I to retry");
    });
  }

  reset() {
    this.generation++;
    this.phase = "idle";
    this.air.departing = false;
    this.chart?.hide();
  }

  /** Run before physics. During the route chart the local simulation is suspended. */
  tick(dt: number, input: Input) {
    const { air } = this;
    if (this.phase === "approach") {
      if (air.tele.landed) {
        this.toast(this.world.inDubai ? "Dubai International" : "Idlewild Field", "G to step outside · I for the return flight");
        this.phase = "idle";
      } else if (air.autopilot === "off") this.phase = "idle";
    }
    if (this.phase === "climb") {
      if (input.justPressed("KeyI") && this.clock > 0 || air.autopilot !== "hover") {
        this.reset();
        air.autopilot = "off";
        this.toast("Departure cancelled", "Manual control");
        return false;
      }
      this.clock += dt;
      if (air.tele.agl < 120) {
        if (this.clock > 28) {
          this.reset();
          air.autopilot = "hover";
          this.toast("Departure held", "Move to clear airspace and press I");
        }
        return false;
      }
      this.phase = "cruise";
      this.clock = this.refresh = 0;
      air.departing = false;
      this.chart ??= new RouteChart(this.host);
      this.chart.show(this.eastbound);
    }
    if (this.phase !== "cruise") return false;
    if (input.justPressed("KeyI") && this.clock > .25) this.clock = duration;
    this.clock += dt;
    if ((this.refresh -= dt) <= 0) {
      this.refresh = 1 / 30;
      this.chart!.draw(Math.min(1, this.clock / duration));
    }
    if (this.clock < duration || !this.ready) return true;
    this.chart!.hide();
    this.changeRegion(this.eastbound);
    this.phase = "approach";
    const pad = this.eastbound ? DXB : FIELD.pad;
    // Descend past Downtown on the Gulf leg, over Upper Bay on the return.
    const start = this.eastbound ? new Vector3(-1950, 1040, 2250) : new Vector3(-1380, 1250, 4800);
    const heading = Math.atan2(pad.x - start.x, start.z - pad.z);
    const q = new Quaternion().setFromAxisAngle(up, -heading);
    air.gearDown = false;
    air.enter(start, q, new Vector3(0, -9, -146).applyQuaternion(q));
    air.autopilot = "approach";
    input.stick.x = input.stick.y = 0;
    this.toast(this.eastbound ? "Dubai" : "New York", "Automatic approach · P to take control", true);
    return false;
  }
}

/** Orthographic globe, looking down on the midpoint of the great circle. */
class RouteChart {
  private root = document.createElement("section");
  private canvas = document.createElement("canvas");
  private base = document.createElement("canvas");
  private distance = document.createElement("strong");
  private origin = document.createElement("span");
  private arrival = document.createElement("span");
  private direction = true;
  private front = new Vector3().addVectors(york, gulf).normalize();
  private east = new Vector3().crossVectors(up, this.front).normalize();
  private north = new Vector3().crossVectors(this.front, this.east);
  private point = new Vector3();

  constructor(host: HTMLElement) {
    this.root.className = "route-chart";
    this.canvas.width = this.base.width = 1440;
    this.canvas.height = this.base.height = 820;
    const line = document.createElement("div");
    line.append(this.origin, this.distance, this.arrival);
    const hint = document.createElement("p");
    hint.innerHTML = 'Accelerated cruise &nbsp; · &nbsp; <kbd>I</kbd> Skip to approach';
    this.root.append(line, this.canvas, hint);
    host.append(this.root);
    this.paintGlobe();
  }

  private xy(p: Vector3) { return [720 + 545 * p.dot(this.east), 470 - 545 * p.dot(this.north)] as const; }
  private at(t: number) { return this.xy(this.point.copy(york).applyAxisAngle(axis, arc*t)); }

  private paintGlobe() {
    const g = this.base.getContext("2d")!;
    const globe = g.createRadialGradient(985, 290, 40, 720, 470, 545);
    globe.addColorStop(0, "#1b4c67"); globe.addColorStop(.84, "#0a2039");
    globe.addColorStop(.975, "#174c6a"); globe.addColorStop(1, "#76b9dc");
    g.fillStyle = globe;
    g.beginPath(); g.arc(720,470,545,0,Math.PI*2); g.fill(); g.clip();
    // Simplified coastline outlines for the Atlantic, Greenland, Europe and the Gulf.
    const lands = [
      [-125,60,-110,68,-95,72,-82,69,-88,62,-94,58,-85,53,-77,52,-77,62,-68,60,-57,53,-65,47,-60,45,-69,44,-75,39,-79,34,-81,26,-83,29,-91,29,-96,26,-105,36,-117,45],
      [-53,60,-60,65,-52,70,-72,78,-57,82,-32,83,-16,79,-20,70,-40,64],
      [-24,64,-18,67,-13,66,-14,63],
      [-6,50,-5,53,-9,57,-5,59,0,55,2,52],
      [-10,52,-9,55,-6,54,-6,51],
      [-10,36,-9,43,-2,44,-5,48,3,51,9,54,10,57,13,54,21,55,25,59,16,57,12,56,11,60,5,58,5,62,16,68,27,71,42,67,55,70,75,72,95,70,115,57,95,42,84,22,72,19,64,25,57,26,52,27,48,30,50,25,55,24,57,26,60,23,51,16,44,13,36,28,32,31,36,36,28,40,25,37,20,40,13,45,17,40,16,38,12,42,7,44,4,43,1,41,-1,38],
      [-17,17,-10,31,-5,36,11,37,17,32,24,32,32,31,36,21,43,12,51,11,40,-7,34,-21,17,-22,8,-6,9,4,-5,5,-15,12],
    ];
    g.fillStyle = "#356679";
    for (const polygon of lands) {
      g.beginPath();
      for (let i=0; i<polygon.length; i+=2) g.lineTo(...this.xy(normal(polygon[i],polygon[i+1])));
      g.fill();
    }
    g.strokeStyle = "rgba(174,224,245,.22)";
    const grid = (meridian: boolean, fixed: number) => {
      g.beginPath();
      let drawing = false;
      const span = meridian ? 90 : 180;
      for (let j=-span; j<=span; j+=2) {
        const p = meridian ? normal(fixed,j) : normal(j,fixed);
        if (p.dot(this.front) <= 0) { drawing = false; continue; }
        if (drawing) g.lineTo(...this.xy(p)); else g.moveTo(...this.xy(p));
        drawing = true;
      }
      g.stroke();
    };
    for (let i=-180; i<180; i+=15) grid(true, i);
    for (let i=-75; i<=75; i+=15) grid(false, i);
    g.strokeStyle = "#b7ddef"; g.lineWidth = 2.5;
    g.setLineDash([7,9]); g.beginPath();
    for (let i=0; i<=120; i++) g.lineTo(...this.at(i/120));
    g.stroke();
    g.fillStyle="#f1fcff"; g.font='500 27px "PP Frama Text", sans-serif'; g.textAlign="center";
    for (const end of [0,1]) {
      const [x,y] = this.at(end);
      g.beginPath(); g.arc(x,y,8,0,Math.PI*2); g.fill();
      g.fillText(end ? "Dubai" : "New York",x,y+48);
    }
  }

  show(eastbound: boolean) {
    this.direction = eastbound;
    this.origin.textContent = eastbound ? "Idlewild" : "Dubai";
    this.arrival.textContent = eastbound ? "Dubai" : "Idlewild";
    this.root.hidden = false;
    this.draw(0);
  }
  hide() { this.root.hidden = true; }

  draw(progress: number) {
    const g = this.canvas.getContext("2d")!;
    g.clearRect(0,0,this.canvas.width,this.canvas.height);
    g.drawImage(this.base,0,0);
    const t = this.direction ? progress : 1-progress, [x,y] = this.at(t);
    const [nx,ny] = this.at(t+(this.direction ? .001 : -.001));
    g.strokeStyle = g.fillStyle = "#ffcd85"; g.lineWidth = 5;
    g.beginPath(); g.moveTo(...this.at(this.direction ? 0 : 1)); g.lineTo(x,y); g.stroke();
    g.save(); g.translate(x,y); g.rotate(Math.atan2(ny-y,nx-x));
    g.beginPath(); g.moveTo(19,0); g.lineTo(-12,-12); g.lineTo(-6,0); g.lineTo(-12,12); g.fill(); g.restore();
    this.distance.textContent = progress < 1 ? Math.round(kilometres*(1-progress)).toLocaleString("en-US") + " km left" : "Preparing approach";
  }
}
