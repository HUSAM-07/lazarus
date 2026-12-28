import { HELICOPTER_SITE } from "../helicopter/site";
import { HELIPAD } from "../square/rooftop";
import { save } from "../../game/save";
import type { Car } from "../car";
import { FIELD, type P2 } from "../layout";
import type { Neighbours } from "../dubai/neighbours";
import { dubaiTimeLabel } from "../dubai/routines";
import {routePanel} from "../dubai/metroMap";
import {BUGGY_BAY,DESERT_CAMP,DESERT_TRAIL} from "../dubai/desertPlan";
import {DXB_A380_GATE,DXB_GATE_PLAN,DXB_GATE_HALL as H} from "../dubai/gatePlan";
import {quayX,START,END,TURN,marinaVisit} from "../dubai/marinaLayout";
import { COURTS, STORES, DUBAI_SITES, GULF_VISITS } from "../dubai/sites";
import { drawAreaMap, type AreaMap } from "./areaMap";
import { CITIES, ROUTE_LABEL, WorldMap, type City } from "./worldMap";

const quayStops = [
  {name:"Marina Mall terrace",mark:"S",x:quayX(7110)+14,z:7110},
  {name:"Pier 7",mark:"7",x:quayX(7178)+17,z:7178},
  {name:"Mina 07 jetty",mark:"⚓",x:quayX(7010)+1.5,z:7010},
];
// The waterfront visit sits next to the places reachable on foot with U.
const gulfStops = [...DUBAI_SITES, ...COURTS, ...GULF_VISITS.flatMap(v=>v===marinaVisit?[v,...quayStops]:[v])];
const size = 176;
const destinations = ["Café Meridian", "Parked car", "Lazarus", "Idlewild landing pad"] as const;
const letters = ["C", "P", "L", "F"];
/** The other city: far off every local map, so its pin sits on the edge, in the direction it really lies. */
const DUBAI_BEARING = bearing(CITIES.newYork, CITIES.dubai), NEW_YORK_BEARING = bearing(CITIES.dubai, CITIES.newYork) - Math.PI / 4; // Dubai's map runs along its coast
type View = "walking" | "driving" | "flight";
export interface MapResident extends P2 { id: string; name: string; visible: boolean }
const available = (id: number, view: View) => id === 1 ? view !== "driving" : id === 2 ? view !== "flight" : id === 3 ? view === "flight" : true;

/** Which way to set out for `to` (rad clockwise from north). */
function bearing(from: City, to: City) {
  const R = Math.PI / 180, a = from.lat * R, b = to.lat * R, l = (to.lon - from.lon) * R;
  return Math.atan2(Math.sin(l) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(l));
}
const beyond = (p: P2, way: number) => ({ x: p.x + Math.sin(way) * 1e7, z: p.z - Math.cos(way) * 1e7 });

export class PlayerMap {
  /** Is she free to leave for the other city (not in a mission)? */
  mayCross = false;
  /** Climbing out for it now. */
  leaving = false;
  /** The other city is chosen on the map. */
  get crossing() { return this.abroad; }
  private abroad = false;
  private world = new WorldMap();
  private hint = document.createElement("em");
  private root = document.createElement("aside");
  private canvas = document.createElement("canvas");
  private label = document.createElement("span");
  private local = document.createElement("canvas");
  private regional?: AreaMap;
  private approach?: AreaMap;
  private tileRoads?: Car["roads"];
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
  private district = -1;
  private neighbours?: Neighbours;
  private gulfCount = gulfStops.length;
  private carry = -1;
  private lastView?: View;
  private shipPin = { name: "Lazarus", mark: "L", x: 0, z: 0 };

  drivingGoal(ship: P2) {
    this.shipPin.x = ship.x;
    this.shipPin.z = ship.z;
    return gulfStops[this.target] ?? this.shipPin;
  }

  private boating = false;
  private atGates=false;
  private gateIndex=2;
  private lastParked="";
  private coast?: ReturnType<typeof import("../dubai").createDubai>;
  setDubai(map?: HTMLCanvasElement, neighbours?: Neighbours, coast?: PlayerMap["coast"]) {
    this.boating = false;
    this.atGates=false;
    this.gateIndex=2;
    this.coast = coast;
    this.neighbours = neighbours;
    this.root.setAttribute("aria-label", map ? "Dubai navigation" : "Earth navigation");
    this.canvas.removeAttribute("aria-label");
    this.district = this.carry = -1;
    this.gulfCount = gulfStops.length;
    this.gulf = map;
    this.lastView = undefined;
    this.target = 0;
    this.since = 1;
    this.flyingHelicopter = false;
  }

  private selectable(i: number, view: View) {
    if (i === destinations.length + this.residents.length + 3) return true;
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
    this.world.canvas.hidden = this.hint.hidden = true;
    this.root.append(this.canvas, this.world.canvas, this.label, this.hint, key);
    host.append(this.root);
  }

  next(view: View) {
    if (this.gulf) {
      if(this.atGates){this.gateIndex=(this.gateIndex+1)%5;this.since=1;return;}
      const car=this.coast?.patrol;
      if(car?.occupied){
        car.route.select(car.position,1-car.route.target);
        this.since=1;return;
      }
      this.target = (this.target + 1) % this.gulfCount;
      this.since = 1;
      return;
    }
    do { this.target = (this.target + 1) % (destinations.length + this.residents.length + 4); }
    while (!this.selectable(this.target, view));
    this.since = 1;
  }

  /** Too far for a map of the streets: the planet, with the way there on it. */
  private abroadTo(from: City, to: City, aboard: boolean) {
    this.world.draw(from, to);
    this.label.textContent = to.name + " · " + ROUTE_LABEL;
    this.hint.textContent = !this.mayCross ? "Open in Free flight" : this.leaving ? "On the way" : aboard ? "I · Fly there" : "Board Lazarus, then I";
  }

  private show(abroad: boolean) {
    this.abroad = abroad;
    this.root.classList.toggle("world", abroad);
    this.canvas.hidden = abroad;
    this.world.canvas.hidden = this.hint.hidden = !abroad;
  }

  hide() { this.root.hidden = true; this.since = 1; }

  update(dt: number, view: View, p: P2, heading: number, altitude: number, cafe: P2, car: Car, ship: P2, cafeOpen: boolean, residents: readonly MapResident[] = [], helicopter?: P2, flyingHelicopter = false, roof?: P2) {
    // Dynamic destinations follow the residents in the list. When the
    // street simulation arrives mid-flight keep the chosen pin, even if
    // its numeric index has moved.
    if (!this.gulf && this.target >= destinations.length + this.residents.length)
      this.target += residents.length - this.residents.length;
    this.residents = residents;
    if (this.gulf && view !== this.lastView) {
      // On the first frame of ramp descent it is the ship that owns the exit position.
      if (view === "walking" && this.lastView === "flight" && Math.hypot(p.x-ship.x,p.z-ship.z)<140 && !car.suspended && Math.hypot(ship.x-car.position.x,ship.z-car.position.z)<160)
        this.target = gulfStops.length;
      // Direct visits can start walking before there has been a flight frame.
      else if (view === "walking" && (this.lastView === "flight" || this.lastView === undefined)) {
        let closest=120;
        for (let i=0;i<gulfStops.length;i++) {
          const d=Math.hypot(p.x-gulfStops[i].x,p.z-gulfStops[i].z);
          if(d<closest){closest=d;this.target=i;}
        }
      } else if (this.target >= gulfStops.length) this.target = 0;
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
    places.push(roof ?? p);
    const abroadIndex = places.length;
    places.push(beyond(p, DUBAI_BEARING));
    this.show(this.target === abroadIndex);
    if (this.abroad) return this.abroadTo(CITIES.newYork, CITIES.dubai, view === "flight" && !flyingHelicopter);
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
      if (car.roads !== this.tileRoads || tileSpan !== this.span || Math.max(Math.abs(p.x - this.tx), Math.abs(p.z - this.tz)) > metres * 0.48) {
        this.tileRoads = car.roads;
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
      if (rim < 1 && i !== this.target && i !== abroadIndex) continue;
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
      g.fillStyle = "#14242b"; g.fillText(i === abroadIndex ? CITIES.dubai.mark : i === helicopterIndex ? "✦" : i === 0 && !cafeOpen ? "T" : i === cityCarIndex ? "P" : letters[i] ?? residents[i - destinations.length].name.charAt(0), mx, my + .3);
    }
    this.arrow(g, x(p), y(p), heading);
  }

  /** Terminal floor plan follows the same gate centres and doorway as the 3D hall. */
  private concourse(p:P2,heading:number){
    const g=this.canvas.getContext("2d")!, k=(size-16)/(H.x1-H.x0);
    const x=(u:number)=>8+(u-H.x0)*k,y=(z:number)=>42+(z-H.north)*k;
    this.show(false);
    const gate=DXB_GATE_PLAN[this.gateIndex];
    const next=gate?{x:gate.x,z:DXB_A380_GATE.z}:{x:H.entrance,z:H.south};
    const name=gate?gate.id==="A3"?"Gate A3 • A380":gate.id+" • "+gate.city:"Exit • Pickup";
    this.label.textContent=name+" · "+Math.round(Math.hypot(p.x-next.x,p.z-next.z))+" m";
    g.setTransform(2,0,0,2,0,0);g.fillStyle="#112738";g.fillRect(0,0,size,size);
    g.fillStyle="#445765";g.fillRect(8,42,size-16,(H.south-H.north)*k);
    g.fillStyle="#f0f1e6";g.font="600 10px system-ui";g.textAlign="center";
    g.fillText("DXB    /    CONCOURSE  A",size*.5,21);
    for(const [i,a] of DXB_GATE_PLAN.entries()){
      g.fillStyle="#213d50";g.fillRect(x(a.x)-15,42,30,25);
      g.fillStyle=i===this.gateIndex?"#ffcd76":"#e3ece9";
      g.fillText(a.id,x(a.x),39);
      g.fillRect(x(a.x)-5,47,10,3);
    }
    g.fillStyle=gate?"#c8dedf":"#ffcd76";
    g.fillRect(x(H.entrance)-4,y(H.south)-2,8,6);g.fillText("Exit",x(H.entrance),y(H.south)+16);
    g.setLineDash([3,3]);g.strokeStyle="#ffc469";g.lineWidth=1.6;g.beginPath();g.moveTo(x(p.x),y(p.z));
    if(Math.abs(p.x-next.x)>6){g.lineTo(x(p.x),y(-4674));g.lineTo(x(next.x),y(-4674));}
    g.lineTo(x(next.x),y(next.z));g.stroke();g.setLineDash([]);
    this.arrow(g,x(p.x),y(p.z),heading);
  }

  private drawDubai(view: View, p: P2, heading: number, altitude: number, car: Car, ship: P2) {
    const metro=this.coast?.metro;
    if(metro?.active){
      this.atGates=false;this.show(false);
      this.label.textContent=routePanel(this.canvas.getContext("2d")!,size,metro);
      return;
    }
    const indoor=view==="walking"&&p.x>=H.x0&&p.x<=H.x1&&p.z>=H.north&&p.z<=H.south;
    if(indoor){
      if(!this.atGates)this.gateIndex=2;
      this.atGates=true;return this.concourse(p,heading);
    }
    this.atGates=false;
    const launch=this.coast?.launch;
    const boat=launch?.underway ? launch : undefined;
    if (this.boating !== !!boat) {
      this.boating = !!boat;
      if (boat) this.target = boat.nextPort;
    }
    const rover=this.coast?.patrol?.occupied?this.coast.patrol:this.coast?.buggy?.occupied?this.coast.buggy:undefined;
    const trip=rover?.kind==="patrol"?rover.route:undefined;
    const places = boat ? [...boat.ports] : [...gulfStops];
    const area = view === "walking" ? COURTS.findIndex(c => Math.hypot(c.x-p.x,c.z-p.z)<48) : -1;
    if (area >= 0 && this.neighbours) {
      const start = places.length;
      places.push(STORES[area*2], STORES[area*2+1]);
      const delivery = this.neighbours.delivery(area);
      let deliveryPin = start;
      for (const a of this.neighbours.actors) {
        if ((a.i>>1) !== area) continue;
        if (!a.vendor && a.i === delivery) deliveryPin = places.length;
        const shop=STORES[a.i];
        const x=a.visible ? a.x : shop.x;
        const z=a.visible ? a.z : shop.z+(a.vendor?-4.5:5);
        places.push({name:a.name + " · " + a.activity, mark:a.name[0], x, z});
      }
      if (area !== this.district || delivery !== this.carry && delivery >= 0)
        this.target = deliveryPin;
      this.carry = delivery;
    }
    // Keep pin order stable as the player crosses between parked vehicles.
    // Outside a court the first non-landmark pin is always the airport car.
    if (area < 0 && this.district >= 0 && this.target >= gulfStops.length)
      this.target = view === "driving" ? 0 : DUBAI_SITES.length + this.district;
    if (!boat && view !== "driving") {
      for (const v of car.fleetCars) {
        if (v.suspended || v.damage >= 1) continue;
        if (area >= 0 && Math.floor((v.id-1)/2) !== area && Math.hypot(v.x-COURTS[area].x,v.z-COURTS[area].z)>55) continue;
        places.push({name:v.id ? v.name : "Airport GT", mark:"G", x:v.x, z:v.z});
      }
    }
    if (view === "walking" && this.coast) {
      const boat = this.coast.launch?.position, jet = this.coast.airliner?.position;
      if (boat) places.push({name:"Mina 07", mark:"⚓", x:boat.x,z:boat.z});
      if (jet && this.coast.airliner) {
        const a=this.coast.airliner.heading;
        places.push({name:"Emirates A380",mark:"✈",x:jet.x+15*Math.sin(a)+38*Math.cos(a),z:jet.z-15*Math.cos(a)+38*Math.sin(a)});
      }
    }
    if(view==="walking"&&this.coast){
      for(const r of [this.coast.patrol,this.coast.buggy])if(r){
        places.push({name:r.name,mark:r.kind==="patrol"?"P":"B",x:r.position.x,z:r.position.z});
        if(Math.hypot(p.x-r.position.x,p.z-r.position.z)<5&&this.lastParked!==r.name){this.target=places.length-1;this.lastParked=r.name;}
      }
      places.push({name:"Gate A3 • A380",mark:"A",...DXB_A380_GATE});
      if(metro)places.push(metro.closestEntrance(p));
      const worker=this.coast.workday?.target;
      if(worker){
        places.push({name:worker.profile.name,mark:worker.profile.name[0],x:worker.x,z:worker.z});
        this.target=places.length-1;
      }
    }else{this.lastParked="";}
    if (view !== "flight") places.push({ name: "Lazarus", mark: "L", x: ship.x, z: ship.z });
    const abroad = { ...CITIES.newYork, ...beyond(p, NEW_YORK_BEARING) };
    if (!boat) places.push(abroad);
    if(rover){
      const camp={name:"Desert camp",mark:"C",...DESERT_CAMP};
      places.length=0;
      if(trip){
        places.push({name:trip.name,mark:trip.target?"B":"M",x:trip.goal.x,z:trip.goal.z},camp);
        this.target=0;
      }else places.push(camp,{name:"Trailhead",mark:"T",...BUGGY_BAY});
    }
    this.district = area;
    this.gulfCount = places.length;
    if (this.target >= places.length) this.target = 0;
    const goal = places[this.target];
    this.show(goal === abroad);
    if (this.abroad) return this.abroadTo(CITIES.dubai, CITIES.newYork, view === "flight");
    const distance = Math.hypot(goal.x - p.x, goal.z - p.z);
    this.label.textContent = goal.name + " · " + (distance < 1000 ? Math.round(distance) + " m" : (distance / 1000).toFixed(1) + " km");
    const g = this.canvas.getContext("2d")!;
    const overview = !rover && !boat && view === "flight" && (altitude > 180 || distance > 3200);
    const span = rover ? (trip?950:710) : boat ? (distance<210 ? 425 : 1600) : overview ? 15800 : view === "flight" ? 3400 : view === "driving" ? 1050 : area >= 0 ? 62 : 390;
    const k = size / span, mid = size / 2;
    const x = (at: P2) => mid + (at.x - (overview ? 0 : p.x)) * k;
    const y = (at: P2) => mid + (at.z - (overview ? 900 : p.z)) * k;
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.fillStyle = "#16323e";
    g.fillRect(0, 0, size, size);
    const edge = { x: -16000, z: -16000 };
    if (area < 0) {
      g.drawImage(this.gulf!, x(edge), y(edge), 32000*k, 32000*k);
      if (span < 1500 && this.coast?.survey) {
        g.save();g.translate(mid-p.x*k,mid-p.z*k);g.scale(k,k);
        this.coast.survey.draw(g,p.x,p.z,span*.6);
        this.coast.paintHighways(g,p.x,p.z,span*.6);
        g.restore();
      }
      if(!overview && span<=1050 && Math.abs(p.x+555)<620 && p.z>START-530&&p.z<END+530){
        g.save();g.translate(mid-p.x*k,mid-p.z*k);g.scale(k,k);
        g.strokeStyle="#a79479";g.lineWidth=21;g.beginPath();
        for(const z of [START,TURN,END])g.lineTo(quayX(z)+10,z);
        g.stroke();
        g.strokeStyle="#e0d2b6";g.lineWidth=3;g.beginPath();
        for(const z of [START,TURN,END])g.lineTo(quayX(z)+3,z);
        g.moveTo(-591,7010);g.lineTo(quayX(7010)+73,7010);g.stroke();
        g.restore();
      }
      if(metro){
        const cx=overview?0:p.x,cz=overview?900:p.z;
        g.save();g.translate(mid-cx*k,mid-cz*k);g.scale(k,k);
        metro.paint(g,cx,cz,span);
        g.restore();
      }
    }
    else {
      const c = COURTS[area];
      g.fillStyle="#665747"; g.fillRect(x(c)-24*k,y(c)-12*k,48*k,26*k);
      g.fillStyle="#21363c"; g.fillRect(x(c)-18*k,y(c)+14*k,36*k,10*k);
      g.fillStyle="#b69569";
      for (const dx of [-14,0]) g.fillRect(x(c)+dx*k,y(c)-10*k,13.8*k,10*k);
      g.fillStyle="#80ad83";
      for (const dx of [-20,-14,-8,-2,2,8,14,20]) g.fillRect(x(c)+(dx-1)*k,y(c)+11*k,2*k,2*k);
    }
    g.save();
    if(p.x>11900){
      g.strokeStyle="#fff0b6";g.lineWidth=2.5;g.beginPath();
      for(const [u,v] of DESERT_TRAIL){g.lineTo(mid+(u-p.x)*k,mid+(v-p.z)*k);}
      g.stroke();
    }
    g.beginPath(); g.moveTo(x(p),y(p));
    if(trip){
      g.strokeStyle="#91d7ff";g.lineWidth=3;g.lineJoin="round";
      const i=trip.locate(p,true);
      if(i>20)g.setLineDash([3,4]);
      const from=Math.max(0,trip.index-2);
      for(let j=from;j<Math.min(trip.points.length,from+120);j++){
        g.lineTo(x(trip.points[j]),y(trip.points[j]));
      }
    } else if (boat) {
      g.strokeStyle="#ffc878";g.lineWidth=2.1;g.lineJoin="round";
      for (const q of boat.passage(this.target)) g.lineTo(x(q),y(q));
    } else if (view === "driving" && car.route.length >= 4) {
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
      if (site !== goal && (site === COURTS[area] || (overview && COURTS.includes(site)))) continue;
      if(site!==goal && span>500 && quayStops.some(s=>s===site))continue;
      const dx = x(site) - mid, dy = y(site) - mid;
      const rim = Math.min(1, (mid - 8) / Math.max(1, Math.abs(dx), Math.abs(dy)));
      if (rim < 1 && site !== goal && site !== abroad) continue;
      const mx = mid + dx * rim, my = mid + dy * rim;
      g.fillStyle = site === goal ? "#ffca79" : "#c1d9de";
      g.beginPath(); g.arc(mx, my, 7, 0, 2*Math.PI); g.fill();
      g.fillStyle = "#14242b"; g.fillText(site === abroad ? "NY" : site.mark, mx, my + .3);
    }
    this.arrow(g, x(p), y(p), heading);
    if (this.neighbours) {
      const localTime = dubaiTimeLabel(this.neighbours.minuteOfDay) + " Dubai";
      this.canvas.setAttribute("aria-label", localTime);
      g.font = "600 10px system-ui";
      const width = Math.ceil(g.measureText(localTime).width) + 10;
      g.fillStyle = "#132329";
      g.fillRect(size-width-4,4,width,15);
      g.fillStyle = "#fff";
      g.fillText(localTime,size-width/2-4,11);
    }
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
