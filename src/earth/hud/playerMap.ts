import { HELICOPTER_SITE } from "../helicopter/site";
import { HELIPAD } from "../square/rooftop";
import { save } from "../../game/save";
import type { Car } from "../car";
import { FIELD, type P2 } from "../layout";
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
    do { this.target = (this.target + 1) % (destinations.length + this.residents.length + 3); }
    while (!this.selectable(this.target, view));
    this.since = 1;
  }

  hide() { this.root.hidden = true; this.since = 1; }

  update(dt: number, view: View, p: P2, heading: number, altitude: number, cafe: P2, car: Car, ship: P2, cafeOpen: boolean, residents: readonly MapResident[] = [], helicopter?: P2, flyingHelicopter = false, roof?: P2) {
    this.residents = residents;
    if (!save.settings.earthMap) { this.hide(); return; }
    this.root.hidden = false;

    if ((this.since += dt) < 0.12) return;
    this.since = 0;
    this.root.style.opacity = String(save.settings.mapOpacity);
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
    g.save();
    g.translate(Math.min(size-5, Math.max(5, x(p))), Math.min(size-5, Math.max(5, y(p))));
    g.rotate(heading);
    g.beginPath(); g.moveTo(0,-6); g.lineTo(4.4,4.4); g.lineTo(0,2.2); g.lineTo(-4.4,4.4); g.closePath();
    g.strokeStyle = "#152a31"; g.lineWidth = 2.4; g.stroke(); g.fillStyle = "#fff"; g.fill();
    g.restore();
    g.fillStyle = "#132329"; g.fillRect(4,4,16,15); g.fillStyle = "#fff"; g.fillText("N",12,11);
  }
}
