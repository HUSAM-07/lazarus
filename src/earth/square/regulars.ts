import { fromGrid, GRID, GRID_ANGLE, type P2 } from "../layout";
import type { HeightField } from "../types";
import { PLAZAS } from "./plan";

export type RegularId = "len" | "mara" | "inez" | "jo" | "dev";
interface Point extends P2 { y: number }
export interface SquareActor extends Point {
  id: RegularId;
  name: string;
  activity: string;
  visible: boolean;
  yaw: number;
  walk: number;
  phase: number;
  seed: number;
  /** Role, arm pose and handheld delivery share the pedestrian instance's existing eighth float. */
  hands: number;
}

const ROLES = [
  ["len", "Len", 0, .254], ["mara", "Mara", 1, .467], ["inez", "Inez", 2, .680],
  ["jo", "Jo", 2, .813], ["dev", "Dev", 0, .385],
] as const;
const JOBS = [
  ["sorting papers", "checking the edition"],
  ["pulling espresso", "stacking cups"],
  ["trimming stems", "counting bunches"],
] as const;
const WINDOW = Math.PI + GRID_ANGLE;
const CYCLE = 80, ARRIVAL = 29, DEPARTURE = 44, RETURN = 65;
const START = [17, 3, 43];
const TAU = Math.PI * 2;

/** Ease the first and last step while preserving cruise speed through most of the leg. */
function travel(elapsed: number, duration: number) {
  const ramp = .75, cruise = duration - ramp;
  if (elapsed < ramp) return elapsed * elapsed / (2 * ramp * cruise);
  if (elapsed > duration - ramp) return 1 - (duration - elapsed) ** 2 / (2 * ramp * cruise);
  return (elapsed - ramp / 2) / cruise;
}
function turn(actor: SquareActor, target: number, dt: number) {
  const delta = Math.atan2(Math.sin(target - actor.yaw), Math.cos(target - actor.yaw));
  actor.yaw += Math.sign(delta) * Math.min(Math.abs(delta), dt * 4.4);
}

/** Five permanent identities, three clocks. Their routes stay on the paved side of each plaza. */
export class SquareRegulars {
  readonly actors: SquareActor[];
  onExchange?: (speaker: SquareActor, listener: SquareActor) => void;
  private readonly centres = PLAZAS.map(p => fromGrid(p.s, p.e));
  private readonly clocks = [...START];
  private readonly replyDue = [false, false, false];
  private readonly refresh = [0, 0, 0];
  private readonly shelfOffsets = [0, 0, 0];
  private held?: SquareActor;
  private hold = 0;
  private lookX = 0;
  private lookZ = 0;

  constructor(private height: Pick<HeightField, "heightAt">, enabled: boolean) {
    this.actors = enabled ? ROLES.map(([id, name, , seed]) => ({
      id, name, seed, x: NaN, y: 0, z: NaN, activity: "", visible: true, yaw: WINDOW, phase: 0, walk: 0, hands: 0,
    })) : [];
    this.reset();
  }

  reset() {
    this.release();
    for (let site = 0; this.actors.length && site < PLAZAS.length; site++) {
      this.clocks[site] = START[site];
      this.refresh[site] = 0;
      this.replyDue[site] = false;
      this.sample(site, START[site], true, 1, true);
    }
  }

  nearest(p: Point, radius = 2.8, heading?: P2): SquareActor | undefined {
    let best: SquareActor | undefined, bestScore = Infinity;
    const headingLength = heading ? Math.hypot(heading.x, heading.z) : 0;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.visible || a.id === "mara" || p.y < a.y - .45 || p.y > a.y + 2.8) continue;
      const dx = p.x - a.x, dz = p.z - a.z, d2 = dx * dx + dz * dz;
      if (d2 > radius * radius) continue;
      // Reach the shopkeeper through the window, never through the back or side wall.
      if (i < 3) {
        const c = this.centres[i], along = (p.x - c.x) * GRID.sin - (p.z - c.z) * GRID.cos;
        if (dx * GRID.cos + dz * GRID.sin > -.9 || Math.abs(along) > 1.6) continue;
      }
      const facing = heading && headingLength > .001 && d2 > .0001
        ? -(heading.x * dx + heading.z * dz) / (headingLength * Math.sqrt(d2)) : 0;
      const score = Math.sqrt(d2) - 2.4 * facing;
      if (score < bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  engage(id: RegularId, p: P2, seconds = 5) {
    const a = this.actors.find(actor => actor.id === id);
    if (!a?.visible) return;
    this.held = a;
    this.lookX = p.x;
    this.lookZ = p.z;
    this.hold = seconds;
    this.replyDue[ROLES[this.actors.indexOf(a)][2]] = false;
  }

  release() {
    this.held = undefined;
    this.hold = 0;
  }

  /** Distant routes keep time but sample their position only once per second. */
  update(dt: number, eye: Point, stallOpen?: (site: number) => boolean, footfall?: (x: number, z: number, distance: number) => void) {
    if (!this.actors.length) return;
    if (this.held) {
      this.hold -= dt;
      if (this.hold <= 0) this.release();
    }
    for (let site = 0; site < PLAZAS.length; site++) {
      const shop = this.actors[site], visitor = site === 0 ? this.actors[4] : site === 2 ? this.actors[3] : undefined;
      const open = stallOpen?.(site) ?? true, wasOpen = shop.visible;
      if (!open) {
        this.replyDue[site] = false;
        if (this.held === shop) this.release();
      }
      const chatting = !!this.held && (this.held === shop || this.held === visitor);
      // A delivery continues while its shopkeeper talks to the player.
      const waiting = !!visitor && this.held === visitor;
      const prev = this.clocks[site], t = this.clocks[site] = (prev + (waiting ? 0 : dt)) % CYCLE;
      const c = this.centres[site], dx = c.x - eye.x, dz = c.z - eye.z;
      const near = dx * dx + dz * dz < 170 * 170 && Math.abs(eye.y - shop.y) < 145;
      this.refresh[site] -= dt;
      if (!near && this.refresh[site] > 0 && wasOpen === open) continue;
      this.refresh[site] = 1;
      const prevPhase = visitor?.phase ?? 0;
      this.sample(site, t, open, near ? dt : 1, false);
      if (chatting && this.held) {
        this.held.hands = this.held.hands - this.held.hands % 8 + 5;
        this.held.walk = 0;
        turn(this.held, Math.atan2(this.held.z - this.lookZ, this.lookX - this.held.x), dt);
      }
      if (!near || !visitor || chatting) continue;
      const distance = Math.hypot(eye.x - visitor.x, eye.y - visitor.y - 1, eye.z - visitor.z);
      if (distance < 12 && visitor.walk > .2 && (Math.cos(prevPhase) >= 0) !== (Math.cos(visitor.phase) >= 0))
        footfall?.(visitor.x, visitor.z, distance);
      if (prev < ARRIVAL + 1 && t >= ARRIVAL + 1) {
        this.replyDue[site] = open && distance <= 9;
        if (this.replyDue[site]) this.onExchange?.(shop, visitor);
      }
      if (prev < ARRIVAL + 6 && t >= ARRIVAL + 6) {
        if (this.replyDue[site] && open && distance <= 9) this.onExchange?.(visitor, shop);
        this.replyDue[site] = false;
      }
    }
  }

  private place(a: SquareActor, site: number, e: number, s: number) {
    const c = this.centres[site], x = c.x + e * GRID.cos + s * GRID.sin, z = c.z + e * GRID.sin - s * GRID.cos;
    if (x === a.x && z === a.z) return;
    a.x = x; a.z = z;
    a.y = this.height.heightAt(x, z) + .20;
  }

  private sample(site: number, t: number, open: boolean, dt: number, initial: boolean) {
    const shop = this.actors[site], atWindow = t >= ARRIVAL - 2 && t <= DEPARTURE;
    shop.visible = open;
    // Three work areas within the booths' side walls. Return to the centre to serve.
    const shelf = t < 12 ? -1 : t < 15 ? -1 + travel(t - 12, 3) : t < 48 ? 0 :
      t < 51 ? travel(t - 48, 3) : t < 72 ? 1 : t < 78 ? 1 - 2 * travel(t - 72, 6) : -1;
    const offset = this.shelfOffsets[site], targetOffset = shelf * .8;
    const delta = initial ? targetOffset - offset : this.held === shop ? 0 :
      Math.sign(targetOffset - offset) * Math.min(Math.abs(targetOffset - offset), dt * .45);
    this.shelfOffsets[site] += delta;
    this.place(shop, site, .7, this.shelfOffsets[site]);
    shop.walk = !initial && Math.abs(delta) > .001 ? .25 : 0;
    shop.phase = (t * 1.35) % TAU;
    if (this.held !== shop) shop.activity = atWindow ? "at the window" : JOBS[site][shelf > .48 ? 1 : 0];
    shop.hands = (site + 1) * 8 + (atWindow ? 5 : site === 1 ? 3 : 4);
    if (this.held !== shop) {
      const target = WINDOW + (atWindow ? 0 : shelf * .65);
      if (initial) shop.yaw = target;
      else turn(shop, target, dt);
    }

    if (site === 1) return;
    const isJo = site === 2, visitor = this.actors[isJo ? 3 : 4];
    // Clear of benches and chairs: approach the front from the outer strip at a shallow angle.
    const startS = isJo ? 26 : -21, startE = isJo ? -4.7 : -3.5, endE = -1.35;
    const inbound = t >= 8 && t < ARRIVAL, outbound = t >= DEPARTURE && t < RETURN;
    const u = inbound ? travel(t - 8, ARRIVAL - 8) : outbound ? 1 - travel(t - DEPARTURE, RETURN - DEPARTURE) : t >= ARRIVAL && t < DEPARTURE ? 1 : 0;
    const endS = isJo ? -.58 : .70;
    this.place(visitor, site, startE + (endE - startE) * u, startS + (endS - startS) * u);
    const dx = (endE - startE) * GRID.cos + (endS - startS) * GRID.sin;
    const dz = (endE - startE) * GRID.sin - (endS - startS) * GRID.cos;
    const length = Math.hypot(dx, dz), travelYaw = Math.atan2(-dz, dx);
    const walking = inbound || outbound;
    const atCounter = !walking && u === 1;
    visitor.activity = inbound ? (isJo ? "walking to the flower stand" : "walking to the newsstand") :
      outbound ? (isJo ? "heading back to the theatre" : "heading to the pickup point") :
      open && atCounter ? (isJo ? "at the flower stand" : "at the newsstand") :
      isJo ? "checking the call sheet" : "checking the manifest";
    // The bundle changes hands halfway through the stop; Jo carries her stem back to the theatre.
    const delivered = open && t >= ARRIVAL + 6;
    const carrying = t >= 8 && t < RETURN && (isJo ? delivered : !delivered);
    visitor.hands = (carrying ? 64 : 0) + (isJo ? 4 : 5) * 8 + (walking ? 0 : open && atCounter ? 5 : 1);
    const legTime = inbound ? t - 8 : t - DEPARTURE;
    visitor.walk = walking ? Math.min(1, legTime / .75, (21 - legTime) / .75, length / 21 / 1.1) : 0;
    visitor.phase = ((outbound ? 2 - u : u) * length * TAU / 1.42) % TAU;
    if (this.held !== visitor) {
      const target = walking ? travelYaw + (outbound ? Math.PI : 0) :
        atCounter && open ? Math.atan2(visitor.z - shop.z, shop.x - visitor.x) : travelYaw + .50;
      if (initial) visitor.yaw = target;
      else turn(visitor, target, dt);
    }
  }
}
