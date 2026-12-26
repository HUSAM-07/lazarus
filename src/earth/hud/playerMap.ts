import { HELICOPTER_SITE } from "../helicopter/site";
import { HELIPAD } from "../square/rooftop";
import { save } from "../../game/save";
import type { Car } from "../car";
import { FIELD, type P2 } from "../layout";
import { DUBAI_SITES } from "../dubai/sites";
import { drawAreaMap, type AreaMap } from "./areaMap";

const size = 176;
const destinations = ["Café Meridian", "Parked car", "Lazarus", "Idlewild landing pad"] as const;
const letters = ["C", "P", "L", "F"];
type View = "walking" | "driving" | "flight";
export interface MapResident extends P2 { id: string; name: string; visible: boolean }
const available = (id: number, view: View) => id === 1 ? view !== "driving" : id === 2 ? view !== "flight" : id === 3 ? view === "flight" : true;

export class PlayerMap {
  private root = document.createElement("aside");
  private canvas = document.createElement("canvas");
  private label = document.createElement("span");
  private local = document.createElement("canvas");
  private regional?: AreaMap;
  private approach?: AreaMap;
  private tx = Infinity;
  private tz = Infinity;
  private span = 0;
  private since = 1;
  private target = 0;
  private cityCar?: P2 & { name: string };
  private carAboard = false;
  private flyingHelicopter = false;
  private helicopter?: P2;
  private roof?: P2;
  private residents: readonly MapResident[] = [];
  private gulf?: HTMLCanvasElement;
  private lastView?: View;
  private shipPin = { name: "Lazarus", mark: "L", x: 0, z: 0 };

  drivingGoal(ship: P2) {
    this.shipPin.x = ship.x;
    this.shipPin.z = ship.z;
    return DUBAI_SITES[this.target] ?? this.shipPin;
  }

  setDubai(map?: HTMLCanvasElement) {
    this.gulf = map;
    this.lastView = undefined;
    this.target = 0;
    this.since = 1;
    this.flyingHelicopter = false;
  }

  private selectable(i: number, view: View) {
    if (i === destinations.length + this.residents.length + 2) return !!this.roof;
    if (i === 2 && this.flyingHelicopter) return true;
    if (i === 1 && this.carAboard) return false;
    if (i < destinations.length) return available(i, view);
    if (i === destinations.length + this.residents.length) return !!this.cityCar && view !== "driving";
    if (i === destinations.length + this.residents.length + 1) return !!this.helicopter;
    const actor = this.residents[i - destinations.length];
    return view === "walking" && actor?.visible && actor.id !== "mara";
  }

  constructor(host: HTMLElement) {
    this.root.className = "player-map";
    this.root.hidden = true;
    this.root.setAttribute("aria-label", "Earth navigation");
    this.canvas.width = this.canvas.height = size * 2;
    this.local.width = this.local.height = 512;
    const key = document.createElement("kbd");
    key.textContent = "U";
    key.title = "Next destination";
    this.root.append(this.canvas, this.label, key);
    host.append(this.root);
  }

  next(view: View) {
    if (this.gulf) {
      this.target = (this.target + 1) % (DUBAI_SITES.length + (view === "walking" ? 2 : 1));
      this.since = 1;
      return;
    }
    do { this.target = (this.target + 1) % (destinations.length + this.residents.length + 3); }
    while (!this.selectable(this.target, view));
    this.since = 1;
  }

  hide() { this.root.hidden = true; this.since = 1; }

  update(dt: number, view: View, p: P2, heading: number, altitude: number, cafe: P2, car: Car, ship: P2, cafeOpen: boolean, residents: readonly MapResident[] = [], helicopter?: P2, flyingHelicopter = false, roof?: P2) {
    this.residents = residents;
    if (this.gulf && view !== this.lastView) {
      // On the first frame of ramp descent it is the ship that owns the exit position.
      if (view === "walking" && this.lastView === "flight" && !car.suspended && Math.hypot(ship.x-car.position.x,ship.z-car.position.z)<160)
        this.target = DUBAI_SITES.length;
      else if (this.target >= DUBAI_SITES.length) this.target = 0;
      this.since = 1;
      this.lastView = view;
    }
    if (!save.settings.earthMap) { this.hide(); return; }
    this.root.hidden = false;

    if ((this.since += dt) < 0.12) return;
    this.since = 0;
    this.root.style.opacity = String(save.settings.mapOpacity);
    if (this.gulf) return this.drawDubai(view, p, heading, altitude, car, ship);
    this.carAboard = car.suspended;
    this.roof = roof;
    if (flyingHelicopter && !this.flyingHelicopter && roof) this.target = destinations.length + this.residents.length + 2;
    this.flyingHelicopter = flyingHelicopter;
    this.helicopter = flyingHelicopter ? undefined : helicopter;
    this.cityCar = view === "driving" ? undefined : car.nearestCityCar(p);
    if (!this.selectable(this.target, view)) this.target = 0;
    const places: P2[] = [cafe, car.position, ship, FIELD.pad, ...residents];
    const cityCarIndex = places.length;
    places.push(this.cityCar ?? p);
    const helicopterIndex = places.length;
    places.push(this.helicopter ?? p);
    const roofIndex = places.length;
    if (roof) places.push(roof);
    const goal = places[this.target];
    const distance = Math.hypot(goal.x - p.x, goal.z - p.z);
    const name = this.target === roofIndex ? "Times Square helipad" : this.target === helicopterIndex ? "Black Hawk" : this.target === 0 && (view === "flight" || !cafeOpen) ? "Times Square" : this.target === cityCarIndex ? this.cityCar!.name : destinations[this.target] ?? residents[this.target - destinations.length].name;
    this.label.textContent = name + " · " + (distance < 1000 ? Math.round(distance) + " m" : (distance / 1000).toFixed(1) + " km");
    const g = this.canvas.getContext("2d")!;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, size, size);
    let cx = p.x, cz = p.z, metres = view === "walking" ? 260 : view === "driving" ? 850 : 1600;
    // Use fixed zoom steps so the street tile can be reused while lining up the wheels.
    const final = !!roof && flyingHelicopter && this.target === roofIndex && distance < 180;
    if (final) metres = distance < 35 ? 96 : distance < 80 ? 180 : 420;
    if (!final && view === "flight" && (altitude > 240 || Math.hypot(p.x - 1500, p.z - 1200) > 9500)) {
      const overview = Math.max(Math.abs(p.x - 1500), Math.abs(p.z - 1200)) > 8900;
      const m = overview ? (this.approach ??= drawAreaMap(0, 14000, 190000, false)) : (this.regional ??= drawAreaMap(1500, 1200, 19000, true));
      cx = m.x; cz = m.z; metres = m.span;
      g.drawImage(m.canvas, 0, 0, size, size);
    } else {
      const tileSpan = metres * 2;
      if (tileSpan !== this.span || Math.max(Math.abs(p.x - this.tx), Math.abs(p.z - this.tz)) > metres * 0.48) {
        this.tx = p.x; this.tz = p.z; this.span = tileSpan;
        car.roads.paint(this.local.getContext("2d")!, this.tx, this.tz, tileSpan);
      }
      const k = this.local.width / tileSpan;
      g.drawImage(this.local, (p.x - this.tx + metres / 2) * k, (p.z - this.tz + metres / 2) * k, metres * k, metres * k, 0, 0, size, size);
    }
    const scale = size / metres, mid = size / 2;
    const x = (at: P2) => mid + (at.x - cx) * scale, y = (at: P2) => mid + (at.z - cz) * scale;
    if (view === "driving" && this.target === 0 && car.route.length >= 4) {
      g.strokeStyle = "#90caff"; g.lineWidth = 2.7; g.lineJoin = "round";
      g.beginPath(); g.moveTo(x(p), y(p));
      for (let i = 2; i < car.route.length; i += 2) g.lineTo(mid + (car.route[i] - cx) * scale, mid + (car.route[i+1] - cz) * scale);
      g.stroke();
    }
    if (roof && flyingHelicopter && this.target === roofIndex) {
      g.save(); g.strokeStyle="#f6c97e"; g.setLineDash([3,3]); g.lineWidth=1.4;
      g.beginPath(); g.moveTo(x({x:HELICOPTER_SITE.apronX,z:HELICOPTER_SITE.apronZ}),y({x:HELICOPTER_SITE.apronX,z:HELICOPTER_SITE.apronZ}));
      g.lineTo(x(roof),y(roof)); g.stroke(); g.restore();
    }
    g.font = "bold 10px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
    for (let n = 1; n <= places.length; n++) {
      const i = (this.target + n) % places.length;
      if (!this.selectable(i, view)) continue;
      let dx = x(places[i]) - mid, dy = y(places[i]) - mid;
      const rim = (mid - 9) / Math.max(1, Math.abs(dx), Math.abs(dy));
      if (rim < 1 && i !== this.target) continue;
      dx *= Math.min(1, rim); dy *= Math.min(1, rim);
      const mx = mid + dx, my = mid + dy;
      g.fillStyle = i === this.target ? "#f0bb73" : "#b5cacc";
      if (i === roofIndex) {
        g.fillStyle = "#113d3d"; g.strokeStyle = i===this.target ? "#ffce78" : "#8ee8c7";
        if (final && distance<35) {
          g.save(); g.translate(mx,my); g.rotate(HELIPAD.heading);
          const r=HELIPAD.radius*scale;
          g.fillStyle="rgba(21,55,55,.65)"; g.lineWidth=1.6;
          g.beginPath(); g.arc(0,0,r,0,2*Math.PI); g.fill(); g.stroke();
          g.beginPath(); g.moveTo(-3,-r+5); g.lineTo(0,-r+1); g.lineTo(3,-r+5); g.stroke();
          g.fillStyle="#fff"; g.fillText("H",0,.3); g.restore(); continue;
        }
        g.lineWidth = 1.6; g.fillRect(mx-6,my-6,12,12); g.strokeRect(mx-6,my-6,12,12);
        g.fillStyle="#fff"; g.fillText("H",mx,my+.3); continue;
      }
      g.beginPath(); g.arc(mx, my, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#14242b"; g.fillText(i === helicopterIndex ? "✦" : i === 0 && !cafeOpen ? "T" : i === cityCarIndex ? "P" : letters[i] ?? residents[i - destinations.length].name.charAt(0), mx, my + .3);
    }
    this.arrow(g, x(p), y(p), heading);
  }

  private drawDubai(view: View, p: P2, heading: number, altitude: number, car: Car, ship: P2) {
    const places = [...DUBAI_SITES];
    if (view !== "driving" && !car.suspended) places.push({ name: "Airport GT", mark: "G", x: car.position.x, z: car.position.z });
    if (view !== "flight") places.push({ name: "Lazarus", mark: "L", x: ship.x, z: ship.z });
    if (this.target >= places.length) this.target = 0;
    const goal = places[this.target];
    const distance = Math.hypot(goal.x - p.x, goal.z - p.z);
    this.label.textContent = goal.name + " · " + (distance < 1000 ? Math.round(distance) + " m" : (distance / 1000).toFixed(1) + " km");
    const g = this.canvas.getContext("2d")!;
    const overview = view === "flight" && (altitude > 180 || distance > 3200);
    const span = overview ? 15800 : view === "flight" ? 3400 : view === "driving" ? 1050 : 390;
    const k = size / span, mid = size / 2;
    const x = (at: P2) => mid + (at.x - (overview ? 0 : p.x)) * k;
    const y = (at: P2) => mid + (at.z - (overview ? 900 : p.z)) * k;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = "#16323e";
    g.fillRect(0, 0, size, size);
    const edge = { x: -10000, z: -10000 };
    g.drawImage(this.gulf!, x(edge), y(edge), 20000*k, 20000*k);
    g.save();
    g.beginPath(); g.moveTo(x(p),y(p));
    if (view === "driving" && car.route.length >= 4) {
      g.strokeStyle = "#91d7ff"; g.lineWidth = 2.8; g.lineJoin = "round";
      for (let i=2; i<car.route.length; i+=2)
        g.lineTo(mid+(car.route[i]-p.x)*k,mid+(car.route[i+1]-p.z)*k);
    } else {
      g.strokeStyle = "#ffce8b"; g.setLineDash([3,4]); g.lineWidth = 1.4;
      g.lineTo(x(goal),y(goal));
    }
    g.stroke();
    g.restore();
    g.font = "bold 10px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = 1; i <= places.length; i++) {
      const site = places[(this.target + i) % places.length];
      const dx = x(site) - mid, dy = y(site) - mid;
      const rim = Math.min(1, (mid - 8) / Math.max(1, Math.abs(dx), Math.abs(dy)));
      if (rim < 1 && site !== goal) continue;
      const mx = mid + dx * rim, my = mid + dy * rim;
      g.fillStyle = site === goal ? "#ffca79" : "#c1d9de";
      g.beginPath(); g.arc(mx, my, 7, 0, 2*Math.PI); g.fill();
      g.fillStyle = "#14242b"; g.fillText(site.mark, mx, my + .3);
    }
    this.arrow(g, x(p), y(p), heading);
  }

  private arrow(g: CanvasRenderingContext2D, px: number, py: number, heading: number) {
    g.save();
    g.translate(Math.min(size-5, Math.max(5, px)), Math.min(size-5, Math.max(5, py)));
    g.rotate(heading);
    g.beginPath(); g.moveTo(0,-6); g.lineTo(4.4,4.4); g.lineTo(0,2.2); g.lineTo(-4.4,4.4); g.closePath();
    g.strokeStyle = "#152a31"; g.lineWidth = 2.4; g.stroke(); g.fillStyle = "#fff"; g.fill();
    g.restore();
    g.fillStyle = "#132329"; g.fillRect(4,4,16,15); g.fillStyle = "#fff"; g.fillText("N",12,11);
  }
}
