import type { SolidBox } from "../types";
import { HOLD, LINKS, RUNWAY, STANDS, STOP_Z, TAXI, Y, type Kind } from "./plan";
import { SPECS } from "./jets";

type Phase = "parked" | "pushback" | "taxi out" | "holding short" | "takeoff" | "climb" | "circuit" | "approach" | "go-around" | "landing" | "taxi in";
interface Position { x: number; y: number; z: number }
interface Leg {
  phase: Phase;
  x: number; z: number; heading: number; curvature: number;
  length: number; duration: number; startSpeed: number; acceleration: number;
  fromHeight: number; toHeight: number; ease: boolean;
}
const quarter = Math.PI / 2;
const eastTurn = 11600, westTurn = -2500, circuitRadius = 2250;
const touchdown = RUNWAY.x0 + 340, decision = touchdown - 1350;
// Meet the 160 m parabolic flare at the same three-degree descent rate.
const flareLength = 160;
const glide = (x: number) => (touchdown - flareLength / 2 - x) * .052;
const circuitHeight = glide(westTurn);
const activeStands = STANDS.filter(s => s.airline < 0);
export const SERVICES = [
  { kind: "narrow", airline: 1, x: activeStands[0].x, z: STOP_Z, link: 7200 },
  { kind: "wide", airline: 2, x: activeStands[1].x, z: STOP_Z, link: 7500 },
  { kind: "freighter", airline: 3, x: 6090, z: 2420, link: 5800 },
] as const;

class Route {
  readonly legs: Leg[] = [];
  constructor(public x: number, public z: number, public heading: number, public speed: number, public height = 0) {}
  leg(phase: Phase, length: number, endSpeed: number, curvature = 0, height = this.height, ease = false) {
    const duration = 2 * length / (this.speed + endSpeed);
    const leg: Leg = { phase, x: this.x, z: this.z, heading: this.heading, curvature, length, duration,
      startSpeed: this.speed, acceleration: (endSpeed - this.speed) / duration, fromHeight: this.height, toHeight: height, ease };
    this.legs.push(leg);
    const h = this.heading + length * curvature;
    this.x += curvature ? (Math.sin(h) - Math.sin(this.heading)) / curvature : length * Math.cos(h);
    this.z += curvature ? (Math.cos(this.heading) - Math.cos(h)) / curvature : length * Math.sin(h);
    this.heading = h; this.speed = endSpeed; this.height = height;
  }
  turn(phase: Phase, angle: number, radius: number, speed: number) {
    this.leg(phase, Math.abs(angle) * radius, speed, Math.sign(angle) / radius);
  }
}

function schedule(s: typeof SERVICES[number]) {
  const r = new Route(s.x, s.z, quarter, 0);
  const west = LINKS[0], exit = LINKS[LINKS.length - 2], vr = s.kind === "narrow" ? 70 : 78;
  const rotateAt = west + (s.kind === "narrow" ? 1330 : 1590);
  r.leg("pushback", 2510 - 28 - s.z, 2.1);
  r.turn("pushback", -quarter, 28, 0);
  r.heading += Math.PI; // stopped at the end of pushback, nose west
  r.leg("taxi out", r.x - (s.link + 26), 6);
  r.turn("taxi out", -quarter, 26, 6);
  r.leg("taxi out", TAXI.z - 24 - r.z, 6);
  r.turn("taxi out", quarter, 24, 6);
  r.leg("taxi out", r.x - (west + 29), 8);
  r.turn("taxi out", -quarter, 29, 6);
  r.leg("taxi out", RUNWAY.z - HOLD - r.z, 0);
  const hold = r.legs.length;
  r.leg("taxi out", HOLD - 31, 5);
  r.turn("taxi out", -quarter, 31, 7);
  const roll = r.legs.length;
  r.leg("takeoff", rotateAt - r.x, vr);
  r.leg("climb", 400, vr + 6, 0, 28);
  r.leg("climb", eastTurn - r.x, 101, 0, circuitHeight);
  const circuit = r.legs.length;
  r.turn("circuit", Math.PI, circuitRadius, 101);
  r.leg("circuit", eastTurn - westTurn, 91);
  r.turn("circuit", Math.PI, circuitRadius, 82);
  const final = r.legs.length;
  r.leg("approach", decision - westTurn, vr, 0, glide(decision));
  const commit = r.legs.length;
  r.leg("approach", touchdown - flareLength - decision, vr - 2, 0, glide(touchdown - flareLength));
  r.leg("landing", flareLength, vr - 3, 0, 0, true);
  r.leg("landing", exit - 32 - r.x, 9);
  r.turn("taxi in", -quarter, 32, 6);
  r.leg("taxi in", r.z - (TAXI.z + 24), 6);
  r.turn("taxi in", -quarter, 24, 6);
  r.leg("taxi in", r.x - (s.link + 23), 8);
  r.turn("taxi in", quarter, 23, 5);
  r.leg("taxi in", r.z - (2510 + 27), 5);
  r.turn("taxi in", quarter, 27, 5);
  r.leg("taxi in", s.x - 24 - r.x, 5);
  r.turn("taxi in", -quarter, 24, 4);
  r.leg("taxi in", r.z - s.z, 0);
  return { legs: r.legs, hold, roll, circuit, final, commit };
}

export class AirlineJet {
  readonly kind: Kind;
  readonly route: ReturnType<typeof schedule>;
  phase: Phase = "parked";
  x: number; z: number; y = Y;
  angle = quarter; pitch = 0; bank = 0; gear = 1; speed = 0;
  leg = -1; elapsed = 0; rate = 1;
  wait: number;
  missed?: Leg;
  readonly boxes: SolidBox[] = [];
  constructor(readonly service: typeof SERVICES[number], wait: number) {
    this.kind = service.kind;
    this.x = service.x; this.z = service.z; this.wait = wait;
    this.route = schedule(service);
    const boxCount = 10 + 2 * SPECS[this.kind].engines.length;
    for (let i = 0; i < boxCount; i++) this.boxes.push({ x: 0, z: 0, angle: 0, hx: 0, hz: 0, y0: 0, y1: 0 });
  }
  sample(l: Leg, dt: number) {
    const t = this.elapsed, speed = l.startSpeed + l.acceleration * t;
    const d = (l.startSpeed + speed) * .5 * t, u = Math.min(1, d / l.length);
    const h = l.heading + l.curvature * d;
    this.x = l.x + (l.curvature ? (Math.sin(h) - Math.sin(l.heading)) / l.curvature : d * Math.cos(h));
    this.z = l.z + (l.curvature ? (Math.cos(l.heading) - Math.cos(h)) / l.curvature : d * Math.sin(h));
    this.angle = -h + (l.phase === "pushback" ? Math.PI : 0);
    // The last 160 m round out the descent to zero sink at wheel contact.
    this.y = Y + l.fromHeight + (l.toHeight - l.fromHeight) * (l.ease ? u * (2 - u) : u);
    this.speed = speed * this.rate;
    const flying = l.phase === "approach" || l.phase === "circuit" || l.phase === "climb" || l.phase === "go-around";
    const pitch = l.phase === "takeoff" ? .10 * Math.max(0, (u - .86) / .14)
      : l.phase === "landing" ? (l.fromHeight > 0 ? .043 + .04 * u : .083 * Math.max(0, 1 - u * 6))
      : flying ? .043 + Math.max(0, (l.toHeight - l.fromHeight) / l.length) : 0;
    const bank = flying ? Math.atan(speed * speed * l.curvature / 9.81) : 0;
    const gear = l.phase === "circuit" || (l.phase === "climb" || l.phase === "go-around") && this.y > Y + 30 || l.phase === "approach" && this.y > Y + 270 ? 0 : 1;
    this.pitch = toward(this.pitch, pitch, dt * .065);
    this.bank = toward(this.bank, bank, dt * .11);
    this.gear = toward(this.gear, gear, dt * .21);
    this.phase = l.phase;
  }
  /** Same main-wheel rotation centre as the instanced mesh. */
  point(lx: number, ly: number, lz: number, out: Position) {
    const pivot = SPECS[this.kind].gear.main;
    const x = lx + pivot, b = Math.cos(this.bank), s = Math.sin(this.bank), y = ly*b-lz*s, z = ly*s+lz*b;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), xx = x*cp-y*sp-pivot;
    const c = Math.cos(this.angle), a = Math.sin(this.angle);
    out.x = this.x + xx*c+z*a; out.z = this.z - xx*a+z*c; out.y = this.y + x*sp+y*cp;
  }
  updateSolids() {
    const s = SPECS[this.kind], l = s.length;
    const box = (i: number, x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
      this.point(x, y, z, local);
      const b = this.boxes[i];
      b.x = local.x; b.z = local.z; b.hx = hx; b.hz = hz; b.angle = this.angle;
      const half = hy + hx * Math.abs(Math.sin(this.pitch)) + hz * Math.abs(Math.sin(this.bank));
      b.y0 = local.y - half; b.y1 = local.y + half;
    };
    box(0, -l*.46, s.axis, 0, l*.43, s.r, s.r);
    box(1, -l*.89, s.axis+s.fin.h*.48, 0, s.fin.root*.48, s.fin.h*.53, .53);
    box(2, -l*.91, s.axis+s.r*.7, 0, s.tail.root*.43, .42, s.tail.span*.46);
    for (const side of [-1,1]) for (let k = 0; k < 2; k++) {
      const z = (.125 + k*.25) * s.span, chord = s.wing.root * (1 - (k+.5)*.34);
      box(3+(side+1)+k, -s.wing.x-z*s.wing.sweep-chord*.4, s.axis+s.wing.y+z*s.wing.rise, side*z, chord*.48, .45, s.span*.125);
    }
    // Let a player walk under the wing while still meeting a nacelle, strut or tyre.
    const g = s.gear, height = (s.axis - s.r) * .5, extension = this.gear;
    let n = 7;
    for (const side of [-1, 1]) {
      for (const e of s.engines) {
        const station = e.z - s.r * .6;
        const x = s.wing.x + station * s.wing.sweep - e.ahead + e.l * .48;
        const y = s.axis + s.wing.y + station * s.wing.rise - e.r * 1.12 - .25;
        box(n++, -x, y, side * e.z, e.l * .53, e.r, e.r);
      }
      box(n++, -g.main, 4 + (height - 4) * extension, side * g.track * extension,
        g.wheels * g.wheel * extension, height * extension, .75 * extension);
    }
    box(n, -g.main + (g.main - g.nose) * extension, 4 + (height - 4) * extension, 0,
      g.wheel * extension, height * extension, .4 * extension);
  }
}
const local: Position = { x: 0, y: 0, z: 0 };
const toward = (a: number, b: number, step: number) => a + Math.max(-step, Math.min(step, b - a));
const onStrip = (p: Position) => p.y < Y + 32 && Math.abs(p.z - RUNWAY.z) < 78 && p.x > RUNWAY.x0 - 160 && p.x < RUNWAY.x1 + 160;

/** One shared ground movement clearance; arrivals go around if the runway cannot be occupied. */
export class AirfieldOperations {
  readonly jets = SERVICES.map((s,i) => new AirlineJet(s, 34 + i * 36));
  private owner?: AirlineJet;
  constructor() { this.reset(); }
  reset() {
    for (const [i, j] of this.jets.entries()) {
      j.leg = -1; j.missed = undefined; j.wait = 34 + i*36; j.elapsed = 0; j.rate = 1;
      j.pitch = j.bank = j.speed = 0; j.gear = 1; j.angle = quarter;
      j.x = j.service.x; j.z = j.service.z; j.y = Y; j.phase = "parked";
    }
    const [out, incoming] = this.jets;
    this.owner = out;
    out.leg = out.route.roll; out.elapsed = out.route.legs[out.leg].duration * .72;
    out.sample(out.route.legs[out.leg], 0);
    incoming.leg = incoming.route.final; incoming.sample(incoming.route.legs[incoming.leg], 60);
    for (const j of this.jets) j.updateSolids();
  }
  advance(dt: number, player: Position) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    while (dt > 0) {
      const step = Math.min(dt, .25);
      for (const j of this.jets) this.step(j, step, player);
      dt -= step;
    }
    for (const j of this.jets) j.updateSolids();
  }
  private step(j: AirlineJet, dt: number, p: Position) {
    const r = j.route;
    if (j.leg < 0) {
      j.wait -= dt;
      // Reserve the manoeuvring area for an arrival already close to the threshold.
      if (j.wait > 0 || this.owner || this.jets.some(k => k !== j && k.phase === "approach" && k.x > decision - 2500)) return;
      this.owner = j; j.leg = 0; j.elapsed = 0;
    }
    const l = j.missed ?? r.legs[j.leg];
    if (j.leg === r.hold && j.elapsed === 0 && onStrip(p)) { j.phase = "holding short"; j.speed = 0; return; }
    if (!j.missed && j.leg >= r.commit && j.leg <= r.commit + 1 && j.y > Y + 2) {
      if (onStrip(p) || this.owner && this.owner !== j) {
        if (this.owner === j) this.owner = undefined;
        const climb = new Route(j.x,j.z,0,j.speed,j.y-Y);
        climb.leg("go-around",eastTurn-j.x,101,0,circuitHeight);
        j.missed = climb.legs[0]; j.elapsed = 0; j.sample(j.missed,dt);
        return;
      }
      this.owner = j;
    }
    const taxi = l.phase === "pushback" || l.phase === "taxi in" || l.phase === "taxi out";
    const along = l.heading + l.curvature * (l.startSpeed*j.elapsed + .5*l.acceleration*j.elapsed*j.elapsed);
    const dx = p.x-j.x, dz = p.z-j.z, forward = dx*Math.cos(along)+dz*Math.sin(along);
    const vehicleAhead = taxi && p.y < Y+18 && forward > -2 && forward < 22 + j.speed*2 && Math.abs(dx*Math.sin(along)-dz*Math.cos(along)) < SPECS[j.kind].span*.55;
    // Below commitment speed the departure can still brake for an incursion ahead.
    const stopOnRunway = l.phase === "takeoff" && j.speed < 42 && onStrip(p) && dx > -5;
    const blocked = vehicleAhead || stopOnRunway;
    const change = stopOnRunway ? 3 / Math.max(1, l.startSpeed + l.acceleration*j.elapsed) : blocked ? .55 : .33;
    const scale = toward(j.rate, blocked ? 0 : 1, dt * change);
    const requested = dt * (j.rate + scale)*.5;
    const next = j.elapsed + requested, unused = requested > 0 ? dt * Math.max(0, next - l.duration) / requested : 0;
    j.elapsed = Math.min(l.duration, next); j.rate = scale;
    j.sample(l,dt);
    if (this.owner === j && j.phase === "climb" && j.y > Y+68) this.owner = undefined;
    if (j.elapsed < l.duration) return;
    if (j.missed) { j.missed = undefined; j.leg = r.circuit; }
    else j.leg++;
    j.elapsed = 0;
    if (j.leg === r.legs.length) {
      j.leg = -1; j.wait = 100; j.phase = "parked"; j.speed = 0;
      if (this.owner === j) this.owner = undefined;
    }
    if (unused > .000001) this.step(j,unused,p);
  }
  query(x: number, z: number, radius: number, out: SolidBox[], n: number) {
    for (const j of this.jets) {
      const d = radius + SPECS[j.kind].length + 5;
      if ((j.x-x)**2 + (j.z-z)**2 > d*d) continue;
      for (const b of j.boxes) {
        const reach = Math.hypot(b.hx,b.hz) + radius;
        if ((b.x-x)**2 + (b.z-z)**2 <= reach*reach) out[n++] = b;
      }
    }
    return n;
  }
}
